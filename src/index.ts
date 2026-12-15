import { buildMetadataOffline, loadDataSourceFile, LoadDataSourceOptions } from './core/offline';
import { createSnapshot, CreateSnapshotOptions, DataSourceLike } from './core/build-snapshot';
import { DEFAULT_SNAPSHOT_FILE, writeSnapshot } from './core/snapshot-file';
import type { SchemaSnapshot } from './core/types';

export * from './core/types';
export { createSnapshot, detectTypeormVersion } from './core/build-snapshot';
export type { DataSourceLike, CreateSnapshotOptions } from './core/build-snapshot';
export { buildMetadataOffline, loadDataSourceFile } from './core/offline';
export type { LoadDataSourceOptions } from './core/offline';
export { readSnapshot, writeSnapshot, parseSnapshot, DEFAULT_SNAPSHOT_FILE } from './core/snapshot-file';
export { buildGraph, findPaths } from './core/graph';
export type { Edge, RelationGraph, RelationPath, FindPathsOptions, FindPathsResult } from './core/graph';
export { renderEntityList, renderEntity, renderRelationPaths, resolveEntity, EntityNotFoundError } from './core/format';
export { createServer } from './mcp/server';

export interface ExportSchemaOptions extends Omit<CreateSnapshotOptions, 'source'> {
  /** Where to write the snapshot. Default: ./typeorm-schema.json. Pass false to skip writing. */
  output?: string | false;
}

/**
 * Exports a snapshot from a DataSource inside your own application, for
 * example a NestJS app that builds its DataSource with forRootAsync:
 *
 *   const app = await NestFactory.createApplicationContext(AppModule);
 *   await exportSchema(app.get(DataSource), { output: './typeorm-schema.json' });
 *
 * An initialized DataSource is read as is. One that is not initialized gets
 * its metadata built without connecting to the database.
 */
export async function exportSchema(
  dataSource: DataSourceLike,
  options: ExportSchemaOptions = {},
): Promise<SchemaSnapshot> {
  await buildMetadataOffline(dataSource);
  const { output = DEFAULT_SNAPSHOT_FILE, ...rest } = options;
  const snapshot = createSnapshot(dataSource, { ...rest, source: 'programmatic' });
  if (output !== false) writeSnapshot(snapshot, output);
  return snapshot;
}

/**
 * Loads a DataSource file (like the TypeORM CLI's -d option), builds its
 * metadata without a database connection and returns the snapshot.
 */
export async function snapshotFromDataSourceFile(
  file: string,
  options: LoadDataSourceOptions & Omit<CreateSnapshotOptions, 'source'> = {},
): Promise<SchemaSnapshot> {
  const dataSource = await loadDataSourceFile(file, options);
  await buildMetadataOffline(dataSource);
  return createSnapshot(dataSource, { ...options, source: 'data-source-file' });
}
