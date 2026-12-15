import * as path from 'node:path';
import { snapshotFromDataSourceFile } from '../src';
import type { SchemaSnapshot } from '../src';

export const EXAMPLE_DATA_SOURCE = path.join(__dirname, '..', 'examples', 'library', 'src', 'data-source.ts');

let cached: Promise<SchemaSnapshot> | undefined;

/** The library example's snapshot, built once per test file. */
export function librarySnapshot(): Promise<SchemaSnapshot> {
  cached ??= snapshotFromDataSourceFile(EXAMPLE_DATA_SOURCE, { generatedAt: new Date('2026-12-15T00:00:00Z') });
  return cached;
}
