// Checks the benchmark itself: every reference query runs, returns rows, and
// every known trap query gives a different answer on the seed data.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { openDatabase, runReadOnly, sameResult } from './db.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const { tasks } = JSON.parse(readFileSync(path.join(here, 'tasks.json'), 'utf8'));
const db = await openDatabase();
let failed = 0;
for (const task of tasks) {
  const expected = await runReadOnly(db, task.reference);
  console.log(`${task.id}: reference returns ${expected.length} rows`);
  if (expected.length === 0) failed++;
  const accepted = [expected];
  for (const [name, sql] of Object.entries(task.alsoAccepted ?? {})) {
    const rows = await runReadOnly(db, sql);
    console.log(`  also accepted "${name}": ${rows.length} rows`);
    accepted.push(rows);
  }
  for (const [name, sql] of Object.entries(task.traps ?? {})) {
    const got = await runReadOnly(db, sql);
    const differs = !accepted.some((rows) => sameResult(rows, got));
    console.log(`  trap "${name}": ${got.length} rows, ${differs ? 'differs (good)' : 'SAME AS REFERENCE (trap not caught)'}`);
    if (!differs) failed++;
  }
}
await db.close();
if (failed) {
  console.error(`${failed} problem(s)`);
  process.exit(1);
}
console.log('benchmark self-test passed');
