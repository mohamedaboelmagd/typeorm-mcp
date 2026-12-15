// Scores a results folder from run.mjs. Each answer's last ```sql block runs
// read-only against the seeded library database (PGlite, in memory) and its
// rows are compared with the reference query's rows.
//
//   node bench/check.mjs bench/results/<run>      writes report.md in that folder
//
// An answer is correct only when it returns the same rows as the reference
// (row order, column names and column order are ignored; numbers at 2 decimals).
import { readdirSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { openDatabase, runReadOnly, sameResult } from './db.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(process.argv[2] ?? latestResults());
if (!existsSync(dir)) {
  console.error(`no results folder at ${dir}`);
  process.exit(1);
}
const { tasks } = JSON.parse(readFileSync(path.join(here, 'tasks.json'), 'utf8'));
const byId = new Map(tasks.map((t) => [t.id, t]));

const db = await openDatabase();
const expected = new Map();
// A task can list other readings of its question that also count as correct
// (for example, whether soft-deleted members still count).
for (const t of tasks) {
  const accepted = [await runReadOnly(db, t.reference)];
  for (const sql of Object.values(t.alsoAccepted ?? {})) accepted.push(await runReadOnly(db, sql));
  expected.set(t.id, accepted);
}

const rows = [];
for (const scenario of readdirSync(dir).filter((d) => statSync(path.join(dir, d)).isDirectory()).sort()) {
  for (const file of readdirSync(path.join(dir, scenario)).filter((f) => f.endsWith('.json')).sort()) {
    const data = JSON.parse(readFileSync(path.join(dir, scenario, file), 'utf8'));
    const taskId = data.task ?? file.split('.')[0];
    const task = byId.get(taskId);
    if (!task) continue;
    const out = data.output ?? {};
    const text = typeof out.result === 'string' ? out.result : '';
    const sql = lastSqlBlock(text);
    let outcome;
    let detail = '';
    if (data.exitCode !== 0 && !text) {
      outcome = 'agent failed';
      detail = (data.stderr ?? '').trim().split('\n').pop() ?? '';
    } else if (!sql) {
      outcome = 'no SQL';
    } else {
      try {
        const got = await runReadOnly(db, sql);
        outcome = expected.get(taskId).some((rows) => sameResult(rows, got)) ? 'correct' : 'wrong rows';
        if (outcome === 'wrong rows') detail = `${got.length} rows, expected ${expected.get(taskId).length}`;
      } catch (err) {
        outcome = classify(err);
        detail = String(err.message ?? err).split('\n')[0];
      }
    }
    const usage = out.usage ?? {};
    rows.push({
      scenario,
      task: taskId,
      run: data.run,
      outcome,
      detail,
      turns: out.num_turns ?? null,
      inputTokens: (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0),
      outputTokens: usage.output_tokens ?? 0,
      ms: out.duration_ms ?? data.wallMs ?? null,
      cost: out.total_cost_usd ?? null,
    });
  }
}
await db.close();

const report = render(rows);
writeFileSync(path.join(dir, 'report.md'), report);
writeFileSync(path.join(dir, 'scores.json'), JSON.stringify(rows, null, 2));
console.log(report);

function lastSqlBlock(text) {
  const blocks = [...text.matchAll(/```sql\s*\n([\s\S]*?)```/gi)].map((m) => m[1].trim());
  const sql = blocks.pop();
  return sql ? sql.replace(/;\s*$/, '') : null;
}

function classify(err) {
  const code = err.code ?? '';
  if (code === '42703') return 'unknown column';
  if (code === '42P01') return 'unknown table';
  if (code === '42601') return 'syntax error';
  if (code === '42803' || code === '42702') return 'invalid query';
  if (code === '25006') return 'tried to write';
  return 'SQL error';
}

function median(values) {
  const v = values.filter((x) => typeof x === 'number').sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

function render(results) {
  const scenarios = [...new Set(results.map((r) => r.scenario))];
  const lines = [`# Benchmark results`, '', `Folder: ${path.relative(process.cwd(), dir) || '.'}`, ''];
  lines.push('| Scenario | Correct | Unknown column/table | Other wrong | Median turns | Median input tokens | Median output tokens | Median seconds | Total cost (USD) |');
  lines.push('|---|---|---|---|---|---|---|---|---|');
  for (const s of scenarios) {
    const rs = results.filter((r) => r.scenario === s);
    const correct = rs.filter((r) => r.outcome === 'correct').length;
    const missing = rs.filter((r) => r.outcome === 'unknown column' || r.outcome === 'unknown table').length;
    const cost = rs.reduce((a, r) => a + (r.cost ?? 0), 0);
    const sec = median(rs.map((r) => (r.ms == null ? null : r.ms / 1000)));
    lines.push(`| ${s} | ${correct}/${rs.length} | ${missing} | ${rs.length - correct - missing} | ${fmt(median(rs.map((r) => r.turns)))} | ${fmt(median(rs.map((r) => r.inputTokens)))} | ${fmt(median(rs.map((r) => r.outputTokens)))} | ${fmt(sec)} | ${cost.toFixed(2)} |`);
  }
  lines.push('', '## Correct answers per task', '');
  lines.push(`| Task | ${scenarios.join(' | ')} |`);
  lines.push(`|---|${scenarios.map(() => '---').join('|')}|`);
  for (const t of tasks) {
    const cells = scenarios.map((s) => {
      const rs = results.filter((r) => r.scenario === s && r.task === t.id);
      return rs.length ? `${rs.filter((r) => r.outcome === 'correct').length}/${rs.length}` : '-';
    });
    lines.push(`| ${t.id} | ${cells.join(' | ')} |`);
  }
  const misses = results.filter((r) => r.outcome !== 'correct');
  if (misses.length) {
    lines.push('', '## Answers that missed', '');
    for (const r of misses) lines.push(`- ${r.scenario} / ${r.task} #${r.run}: ${r.outcome}${r.detail ? ` (${r.detail})` : ''}`);
  }
  return lines.join('\n') + '\n';
}

function fmt(n) {
  if (n == null) return '-';
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function latestResults() {
  const base = path.join(here, 'results');
  const dirs = existsSync(base) ? readdirSync(base).filter((d) => !d.startsWith('fake-')).sort() : [];
  if (!dirs.length) {
    console.error('usage: node bench/check.mjs <results folder>');
    process.exit(1);
  }
  return path.join(base, dirs.pop());
}
