import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import type { DataSourceLike } from './build-snapshot';

const REFUSE_CONNECT =
  'typeorm-mcp refused to open a database connection while building the snapshot. ' +
  'Snapshots are built from entity metadata only.';

/**
 * Builds the entity metadata of a DataSource WITHOUT connecting to the
 * database.
 *
 * `DataSource.initialize()` connects first (driver.connect()) and only then
 * builds metadata. This calls the metadata step on its own. The method is
 * `protected` in TypeORM's typings but public at runtime in 0.3.x and 1.x.
 *
 * As a second guard, every way to open a connection on this DataSource is
 * replaced with a function that throws, and the options that change the
 * database on initialize are switched off.
 */
export async function buildMetadataOffline<T extends DataSourceLike>(dataSource: T): Promise<T> {
  const ds = dataSource as any;
  if (ds.isInitialized) {
    // Already connected by the application: its metadata is ready.
    return dataSource;
  }
  if (typeof ds.buildMetadatas !== 'function') {
    throw new Error(
      'typeorm-mcp: this TypeORM version has no DataSource.buildMetadatas(). ' +
        'Use the programmatic export (exportSchema) from your running application instead.',
    );
  }

  // Remember what we replace so the DataSource is left as we found it.
  const saved: Array<[any, string, unknown, boolean]> = [];
  const replace = (target: any, key: string, value: unknown) => {
    if (!target) return;
    saved.push([target, key, target[key], Object.prototype.hasOwnProperty.call(target, key)]);
    target[key] = value;
  };

  const refuse = () => Promise.reject(new Error(REFUSE_CONNECT));
  replace(ds.options, 'synchronize', false);
  replace(ds.options, 'migrationsRun', false);
  replace(ds.options, 'dropSchema', false);
  for (const key of ['initialize', 'connect', 'synchronize', 'runMigrations', 'dropDatabase']) {
    replace(ds, key, refuse);
  }
  replace(ds.driver, 'connect', refuse);
  replace(ds.driver, 'afterConnect', refuse);

  try {
    await ds.buildMetadatas();
  } finally {
    for (const [target, key, value, wasOwn] of saved.reverse()) {
      if (!wasOwn) {
        delete target[key];
      } else {
        target[key] = value;
      }
    }
  }
  return dataSource;
}

export interface LoadDataSourceOptions {
  /** Name of the export that holds the DataSource. Default: auto-detect. */
  exportName?: string;
  /** Modules to require first, e.g. "tsconfig-paths/register". */
  require?: string[];
}

/**
 * Loads a DataSource from a file the way the TypeORM CLI does: the file
 * exports a DataSource instance (default export or a named one).
 *
 * Importing the file runs the project's own code (entity files, dotenv, ...),
 * so only point this at a project you trust.
 */
export async function loadDataSourceFile(
  file: string,
  options: LoadDataSourceOptions = {},
): Promise<DataSourceLike> {
  const absolute = path.resolve(file);
  if (!fs.existsSync(absolute)) {
    throw new Error(`typeorm-mcp: data source file not found: ${absolute}`);
  }
  const projectRequire = createRequire(absolute);

  for (const mod of options.require ?? []) {
    projectRequire(mod);
  }

  if (/\.(c|m)?ts$/.test(absolute)) registerTypeScript(absolute, projectRequire);

  let mod: any;
  if (absolute.endsWith('.mjs')) {
    mod = await dynamicImport(pathToFileURL(absolute).href);
  } else {
    try {
      mod = projectRequire(absolute);
    } catch (error: any) {
      if (error?.code === 'ERR_REQUIRE_ESM' || error?.code === 'ERR_REQUIRE_ASYNC_MODULE') {
        mod = await dynamicImport(pathToFileURL(absolute).href);
      } else {
        throw error;
      }
    }
  }

  const dataSource = await pickDataSource(mod, options.exportName);
  if (!dataSource) {
    const names = mod && typeof mod === 'object' ? Object.keys(mod).join(', ') : typeof mod;
    throw new Error(
      `typeorm-mcp: no DataSource export found in ${file} (exports: ${names || 'none'}). ` +
        'Export a DataSource instance (default or named) or pass --export <name>.',
    );
  }
  return dataSource;
}

function isDataSource(value: unknown): value is DataSourceLike {
  const v = value as any;
  return Boolean(
    v &&
      typeof v === 'object' &&
      v.options &&
      typeof v.options.type === 'string' &&
      ('entityMetadatas' in v || typeof v.buildMetadatas === 'function'),
  );
}

async function pickDataSource(mod: any, exportName?: string): Promise<DataSourceLike | undefined> {
  if (exportName) {
    const value = await mod?.[exportName];
    return isDataSource(value) ? value : undefined;
  }
  if (isDataSource(mod)) return mod;
  const candidates: unknown[] = [];
  if (mod && typeof mod === 'object') {
    if ('default' in mod) candidates.push(mod.default, mod.default?.default);
    candidates.push(...Object.values(mod));
  }
  for (const candidate of candidates) {
    const value = await candidate;
    if (isDataSource(value)) return value;
  }
  return undefined;
}

function registerTypeScript(file: string, projectRequire: NodeJS.Require): void {
  const g = process as any;
  if (g[Symbol.for('ts-node.register.instance')] || process.execArgv.some((a) => /tsx|ts-node|swc/.test(a))) {
    return; // a TypeScript loader is already active
  }
  try {
    const tsNode = projectRequire('ts-node');
    tsNode.register({
      transpileOnly: true,
      projectSearchDir: path.dirname(file),
      compilerOptions: { module: 'commonjs', moduleResolution: 'node' },
    });
    return;
  } catch (error: any) {
    if (error?.code !== 'MODULE_NOT_FOUND') throw error;
  }
  try {
    projectRequire('@swc-node/register');
    return;
  } catch (error: any) {
    if (error?.code !== 'MODULE_NOT_FOUND') throw error;
  }
  throw new Error(
    'typeorm-mcp: to read a .ts data source, install ts-node (or @swc-node/register) in your project, ' +
      'or point --data-source at the compiled .js file. ' +
      'TypeORM needs emitDecoratorMetadata, which loaders built on esbuild (tsx) do not emit.',
  );
}

// Keeps a real dynamic import() in CommonJS output.
const dynamicImport = new Function('specifier', 'return import(specifier)') as (
  specifier: string,
) => Promise<any>;
