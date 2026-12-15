// A fresh in-memory Postgres (PGlite) loaded with the library schema and seed.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function openDatabase() {
  const db = await PGlite.create();
  await db.exec(readFileSync(path.join(here, 'db', 'schema.sql'), 'utf8'));
  await db.exec(readFileSync(path.join(here, 'db', 'seed.sql'), 'utf8'));
  return db;
}

/** Runs one query inside a transaction that is always rolled back. */
export async function runReadOnly(db, sql) {
  await db.exec('BEGIN READ ONLY');
  try {
    const result = await db.query(sql, [], { rowMode: 'array' });
    return result.rows;
  } finally {
    await db.exec('ROLLBACK');
  }
}

/**
 * Turns rows into a sorted list of strings so two results can be compared
 * regardless of row order, column names or column order. Numbers are compared
 * at 2 decimals.
 */
export function canonical(rows) {
  const norm = (v) => {
    if (v === null || v === undefined) return 'NULL';
    if (typeof v === 'bigint') v = Number(v);
    if (typeof v === 'number') return v.toFixed(2);
    if (v instanceof Date) return v.toISOString();
    const s = String(v).trim();
    return /^-?\d+(\.\d+)?$/.test(s) ? Number(s).toFixed(2) : s;
  };
  return rows.map((r) => r.map(norm).sort().join(' | ')).sort();
}

export function sameResult(a, b) {
  const x = canonical(a);
  const y = canonical(b);
  return x.length === y.length && x.every((v, i) => v === y[i]);
}
