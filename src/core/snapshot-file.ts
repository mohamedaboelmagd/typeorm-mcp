import * as fs from 'node:fs';
import * as path from 'node:path';
import { SchemaSnapshot, SNAPSHOT_FORMAT, SNAPSHOT_FORMAT_VERSION } from './types';

export const DEFAULT_SNAPSHOT_FILE = 'typeorm-schema.json';

export function writeSnapshot(snapshot: SchemaSnapshot, file: string): string {
  const absolute = path.resolve(file);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  return absolute;
}

export function parseSnapshot(text: string, origin = 'snapshot'): SchemaSnapshot {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(`typeorm-mcp: ${origin} is not valid JSON (${(error as Error).message})`);
  }
  if (!data || data.format !== SNAPSHOT_FORMAT) {
    throw new Error(`typeorm-mcp: ${origin} is not a typeorm-mcp snapshot (missing "format": "${SNAPSHOT_FORMAT}").`);
  }
  if (data.formatVersion !== SNAPSHOT_FORMAT_VERSION) {
    throw new Error(
      `typeorm-mcp: ${origin} uses snapshot format ${data.formatVersion}; this version reads format ${SNAPSHOT_FORMAT_VERSION}. Regenerate it with "typeorm-mcp snapshot".`,
    );
  }
  if (!Array.isArray(data.entities)) {
    throw new Error(`typeorm-mcp: ${origin} has no "entities" array.`);
  }
  return data as SchemaSnapshot;
}

export function readSnapshot(file: string): SchemaSnapshot {
  const absolute = path.resolve(file);
  if (!fs.existsSync(absolute)) {
    throw new Error(
      `typeorm-mcp: snapshot not found at ${absolute}. Create it with "npx typeorm-mcp snapshot -d <data-source file>".`,
    );
  }
  return parseSnapshot(fs.readFileSync(absolute, 'utf8'), absolute);
}

/** Age of a snapshot in whole days, from its generatedAt. */
export function snapshotAgeDays(snapshot: SchemaSnapshot, now = new Date()): number {
  const t = Date.parse(snapshot.generatedAt);
  if (Number.isNaN(t)) return 0;
  return Math.floor((now.getTime() - t) / 86_400_000);
}
