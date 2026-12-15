// Runs the benchmark: each task is given to a coding agent (Claude Code in
// print mode) in three scenarios, and the raw answers are saved for check.mjs.
//
//   source  the agent sees only the entity source code (examples/library/src)
//   json    the agent sees only typeorm-schema.json
//   mcp     the agent sees nothing but the typeorm-mcp server
//
// Usage:
//   node bench/run.mjs [--scenario source,json,mcp] [--runs 3] [--model <id>]
//                      [--max-turns 20] [--set basic|hard] [--task t1-copies-on-loan] [--dry-run]
//   node bench/run.mjs --fake reference|trap   (no agent; tests check.mjs)
//
// Every real run calls the `claude` CLI and uses your own Claude plan or API
// key. Nothing is executed against a database here: the agent only writes SQL.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const example = path.join(root, 'examples', 'library');
const cli = path.join(root, 'dist', 'cli', 'index.js');

const args = parseArgs(process.argv.slice(2));
const scenarios = (args.scenario ?? 'source,json,mcp').split(',');
const runs = Number(args.runs ?? 3);
const maxTurns = Number(args['max-turns'] ?? 20);
const { tasks: allTasks } = JSON.parse(readFileSync(path.join(here, 'tasks.json'), 'utf8'));
const inSet = args.set ? allTasks.filter((t) => args.set.split(',').includes(t.set)) : allTasks;
if (args.set && inSet.length === 0) fail(`no tasks in set "${args.set}"`);
const tasks = args.task ? inSet.filter((t) => args.task.split(',').includes(t.id)) : inSet;

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outDir = path.join(here, 'results', args.fake ? `fake-${args.fake}` : stamp);
// Outside the repo, so the agent can't wander into the reference answers or
// the other scenarios' files, and no project CLAUDE.md is picked up.
const workRoot = path.join(os.tmpdir(), 'typeorm-mcp-bench');

for (const s of scenarios) {
  if (!['source', 'json', 'mcp'].includes(s)) fail(`unknown scenario "${s}"`);
}
if (!args.fake && scenarios.includes('mcp') && !existsSync(cli)) fail('run "npm run build" first');
if (!existsSync(path.join(example, 'typeorm-schema.json'))) fail('run "npm run example:snapshot" first');

mkdirSync(outDir, { recursive: true });
writeFileSync(
  path.join(outDir, 'run.json'),
  JSON.stringify({ startedAt: new Date().toISOString(), scenarios, runs, maxTurns, model: args.model ?? null, fake: args.fake ?? null, tasks: tasks.map((t) => t.id) }, null, 2),
);

for (const scenario of scenarios) {
  const workdir = prepareWorkdir(scenario);
  for (const task of tasks) {
    for (let run = 1; run <= runs; run++) {
      const file = path.join(outDir, scenario, `${task.id}.${run}.json`);
      mkdirSync(path.dirname(file), { recursive: true });
      const prompt = buildPrompt(task, scenario);
      if (args.fake) {
        writeFileSync(file, JSON.stringify(fakeResult(task, args.fake), null, 2));
        continue;
      }
      const command = claudeArgs(prompt, scenario, workdir);
      if (args['dry-run']) {
        console.log(`[${scenario}] ${task.id} #${run}\n  cd ${workdir}\n  claude ${command.map(quote).join(' ')}\n`);
        continue;
      }
      process.stderr.write(`[${scenario}] ${task.id} #${run} ... `);
      const started = Date.now();
      const { code, stdout, stderr } = await exec('claude', command, workdir);
      let parsed = null;
      try {
        parsed = JSON.parse(stdout);
      } catch {
        // keep the raw output below
      }
      writeFileSync(
        file,
        JSON.stringify({ scenario, task: task.id, run, exitCode: code, wallMs: Date.now() - started, output: parsed, raw: parsed ? undefined : stdout, stderr: stderr.slice(-4000) }, null, 2),
      );
      process.stderr.write(`${code === 0 ? 'done' : `exit ${code}`} in ${Math.round((Date.now() - started) / 1000)} s\n`);
    }
  }
}
console.log(`results in ${path.relative(process.cwd(), outDir)}`);
if (!args['dry-run']) console.log(`next: node bench/check.mjs ${path.relative(process.cwd(), outDir)}`);

function prepareWorkdir(scenario) {
  const dir = path.join(workRoot, scenario);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  if (scenario === 'source') {
    cpSync(path.join(example, 'src'), path.join(dir, 'src'), { recursive: true });
  } else if (scenario === 'json') {
    cpSync(path.join(example, 'typeorm-schema.json'), path.join(dir, 'typeorm-schema.json'));
  } else {
    // The snapshot lives outside the workdir, and the agent gets no file tools,
    // so the MCP server is its only view of the schema.
    writeFileSync(
      path.join(dir, '.mcp.json'),
      JSON.stringify({ mcpServers: { typeorm: { command: process.execPath, args: [cli, 'serve', '-s', path.join(example, 'typeorm-schema.json')] } } }, null, 2),
    );
  }
  return dir;
}

function buildPrompt(task, scenario) {
  const where = {
    source: 'The TypeORM entity source code of the application is in ./src.',
    json: 'A snapshot of the TypeORM entity metadata of the application is in ./typeorm-schema.json.',
    mcp: 'The "typeorm" MCP server describes the TypeORM entities of the application.',
  }[scenario];
  return [
    `You are helping on a TypeORM application backed by PostgreSQL. ${where}`,
    'You cannot connect to the database. Use only what is available to you to learn the schema.',
    '',
    `Question: ${task.question}`,
    '',
    'Write one PostgreSQL query that answers it. End your answer with that query in a single ```sql code block.',
  ].join('\n');
}

function claudeArgs(prompt, scenario, workdir) {
  const base = ['-p', prompt, '--output-format', 'json', '--max-turns', String(maxTurns), '--no-session-persistence', '--permission-mode', 'default'];
  if (args.model) base.push('--model', args.model);
  const blocked = ['Bash', 'Write', 'Edit', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Task', 'Agent'];
  if (scenario === 'mcp') {
    return [...base, '--mcp-config', path.join(workdir, '.mcp.json'), '--strict-mcp-config', '--allowedTools', 'mcp__typeorm__list_entities', 'mcp__typeorm__describe_entity', 'mcp__typeorm__relation_path', '--disallowedTools', ...blocked, 'Read', 'Glob', 'Grep'];
  }
  // Empty MCP config, so servers from the user's own settings don't join in.
  const emptyMcp = path.join(workdir, '..', 'empty-mcp.json');
  writeFileSync(emptyMcp, '{"mcpServers":{}}');
  return [...base, '--mcp-config', emptyMcp, '--strict-mcp-config', '--allowedTools', 'Read', 'Glob', 'Grep', '--disallowedTools', ...blocked];
}

function fakeResult(task, kind) {
  const sql = kind === 'trap' ? Object.values(task.traps ?? {})[0] ?? 'SELECT 1' : task.reference;
  return { scenario: 'fake', task: task.id, run: 1, exitCode: 0, wallMs: 0, output: { result: `Here is the query:\n\n\`\`\`sql\n${sql}\n\`\`\``, num_turns: 1, duration_ms: 0, total_cost_usd: 0, usage: { input_tokens: 0, output_tokens: 0 } } };
}

function exec(command, argv, cwd) {
  return new Promise((resolve) => {
    const child = spawn(command, argv, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    const timer = setTimeout(() => child.kill('SIGTERM'), 10 * 60 * 1000);
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: `${stderr}\n${err.message}` });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else out[key] = argv[++i];
  }
  return out;
}

function quote(s) {
  return /^[\w./=:-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
