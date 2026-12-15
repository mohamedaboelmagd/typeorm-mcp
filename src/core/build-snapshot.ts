import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  ColumnSnapshot,
  EntitySnapshot,
  JoinColumnPair,
  RelationKind,
  RelationSnapshot,
  SchemaSnapshot,
  SNAPSHOT_FORMAT,
  SNAPSHOT_FORMAT_VERSION,
} from './types';
import { GENERATOR_VERSION } from './version';

/**
 * The part of a TypeORM DataSource this package reads. Typed structurally so
 * that the package works with TypeORM 0.3.x and 1.x without importing it.
 */
export interface DataSourceLike {
  options: { type: string; [key: string]: unknown };
  isInitialized?: boolean;
  entityMetadatas: any[];
  driver: any;
}

export interface CreateSnapshotOptions {
  source?: SchemaSnapshot['source'];
  /** Overrides the detected TypeORM version. */
  typeormVersion?: string;
  /** Fixed timestamp, mainly for tests and reproducible snapshots. */
  generatedAt?: Date;
}

/**
 * Turns the entity metadata of a DataSource into a snapshot.
 * The DataSource must already have its metadata built: either it is
 * initialized, or `buildMetadatas()` ran (see `buildMetadataOffline`).
 */
export function createSnapshot(
  dataSource: DataSourceLike,
  options: CreateSnapshotOptions = {},
): SchemaSnapshot {
  const metadatas = dataSource.entityMetadatas ?? [];
  if (metadatas.length === 0) {
    throw new Error(
      'typeorm-mcp: the DataSource has no entity metadata. Check the "entities" option, ' +
        'or build the metadata first (initialize() or typeorm-mcp snapshot).',
    );
  }
  const driver = dataSource.driver;

  const entities = metadatas
    .map((m) => entityFromMetadata(m, driver))
    .sort((a, b) => a.name.localeCompare(b.name));
  linkClosureColumns(entities);

  return {
    format: SNAPSHOT_FORMAT,
    formatVersion: SNAPSHOT_FORMAT_VERSION,
    generatedAt: (options.generatedAt ?? new Date()).toISOString(),
    generator: { name: 'typeorm-mcp', version: GENERATOR_VERSION },
    typeormVersion: options.typeormVersion ?? detectTypeormVersion(dataSource),
    databaseType: String(dataSource.options.type),
    source: options.source ?? 'programmatic',
    entities,
  };
}

function entityFromMetadata(m: any, driver: any): EntitySnapshot {
  const columns: ColumnSnapshot[] = m.columns.map((c: any) => columnFromMetadata(c, m, driver));
  const relations: RelationSnapshot[] = m.relations.map((r: any) => relationFromMetadata(r));
  const deleteDate = m.deleteDateColumn?.databaseName;

  const entity: EntitySnapshot = {
    name: m.name,
    tableName: m.tableName,
    tableType: m.tableType,
    isJunction: Boolean(m.isJunction),
    primaryKey: m.primaryColumns.map((c: any) => c.databaseName),
    columns,
    relations,
    indices: (m.indices ?? []).map((i: any) => ({
      name: i.name,
      columns: i.columns.map((c: any) => c.databaseName),
      unique: Boolean(i.isUnique),
      ...(i.where ? { where: String(i.where) } : {}),
    })),
    uniques: (m.uniques ?? []).map((u: any) => ({
      name: u.name,
      columns: u.columns.map((c: any) => c.databaseName),
    })),
  };
  if (m.schema) entity.schema = m.schema;
  if (m.database) entity.database = m.database;
  if (deleteDate) entity.softDeleteColumn = deleteDate;
  if (m.inheritancePattern || m.parentEntityMetadata || m.discriminatorColumn) {
    entity.inheritance = clean({
      pattern: m.inheritancePattern,
      parent: m.parentEntityMetadata?.name,
      discriminatorColumn: m.discriminatorColumn?.databaseName,
      discriminatorValue:
        m.discriminatorValue !== undefined ? String(m.discriminatorValue) : undefined,
    });
  }
  if (m.treeType) entity.tree = m.treeType;
  const closure = m.closureJunctionTable;
  if (closure) {
    const pk = m.primaryColumns.map((c: any) => c.databaseName);
    const withPk = (cols: any[]) =>
      (cols ?? []).map((c: any, i: number) => ({
        column: c.databaseName,
        referencedColumn: c.referencedColumn?.databaseName ?? pk[i] ?? '',
      }));
    entity.closureTable = {
      table: closure.tableName,
      ancestorColumns: withPk(closure.ancestorColumns),
      descendantColumns: withPk(closure.descendantColumns),
    };
  }
  if (typeof m.expression === 'string') entity.viewExpression = m.expression;
  return entity;
}

/** Closure-table columns carry no relation in TypeORM; point them at the tree entity. */
function linkClosureColumns(entities: EntitySnapshot[]): void {
  for (const tree of entities) {
    const ct = tree.closureTable;
    if (!ct) continue;
    const junction = entities.find((e) => e.tableName === ct.table && e.schema === tree.schema);
    if (!junction) continue;
    for (const [pairs, role] of [[ct.ancestorColumns, 'ancestor'], [ct.descendantColumns, 'descendant']] as const) {
      for (const p of pairs) {
        const col = junction.columns.find((c) => c.databaseName === p.column);
        if (col && !col.references) col.references = { entity: tree.name, column: p.referencedColumn, relation: role };
      }
    }
  }
}

function columnFromMetadata(c: any, m: any, driver: any): ColumnSnapshot {
  const col: ColumnSnapshot = {
    propertyPath: c.propertyPath,
    databaseName: c.databaseName,
    type: normalizeType(c, driver),
    nullable: Boolean(c.isNullable),
    primary: Boolean(c.isPrimary),
  };
  if (c.isGenerated) col.generated = c.generationStrategy ?? 'generated';
  if (c.length !== undefined && c.length !== '') col.length = String(c.length);
  if (typeof c.precision === 'number') col.precision = c.precision;
  if (typeof c.scale === 'number') col.scale = c.scale;
  if (c.isArray) col.array = true;
  if (Array.isArray(c.enum) && c.enum.length) col.enum = [...c.enum];
  const def = describeDefault(c.default);
  if (def !== undefined) col.default = def;
  const isUnique = (m.uniques ?? []).some(
    (u: any) => u.columns.length === 1 && u.columns[0] === c,
  ) || (m.indices ?? []).some(
    (i: any) => i.isUnique && i.columns.length === 1 && i.columns[0] === c,
  );
  if (isUnique) col.unique = true;
  if (c.isCreateDate) col.special = 'createDate';
  else if (c.isUpdateDate) col.special = 'updateDate';
  else if (c.isDeleteDate) col.special = 'deleteDate';
  else if (c.isVersion) col.special = 'version';
  if (c.comment) col.comment = String(c.comment);
  if (c.isVirtualProperty) col.virtual = true;
  if (c.relationMetadata && c.referencedColumn) {
    // In a junction table both columns carry the owning many-to-many relation,
    // whose inverse entity is the far side; each column's referenced column
    // knows which entity it really points to.
    const isJunctionColumn = Boolean(c.entityMetadata?.isJunction);
    col.references = {
      entity: isJunctionColumn
        ? c.referencedColumn.entityMetadata.name
        : c.relationMetadata.inverseEntityMetadata.name,
      column: c.referencedColumn.databaseName,
      relation: c.relationMetadata.propertyPath,
    };
  }
  return col;
}

function relationFromMetadata(r: any): RelationSnapshot {
  const kind = r.relationType as RelationKind;
  const rel: RelationSnapshot = {
    propertyName: r.propertyPath ?? r.propertyName,
    kind,
    target: r.inverseEntityMetadata.name,
    owner: Boolean(r.isOwning),
    nullable: Boolean(r.isNullable),
    joinColumns: [],
  };
  const inverse = r.inverseRelation?.propertyPath ?? r.inverseSidePropertyPath;
  if (inverse) rel.inverseProperty = inverse;

  if (kind === 'many-to-many') {
    const ownerSide = r.isOwning ? r : r.inverseRelation;
    if (ownerSide?.junctionEntityMetadata) {
      rel.junction = {
        table: ownerSide.junctionEntityMetadata.tableName,
        entity: ownerSide.junctionEntityMetadata.name,
        ownerColumns: pairs(ownerSide.joinColumns),
        inverseColumns: pairs(ownerSide.inverseJoinColumns),
      };
    }
  } else if (r.isOwning) {
    rel.joinColumns = pairs(r.joinColumns);
  } else if (r.inverseRelation) {
    // one-to-many / inverse one-to-one: the FK lives on the other table.
    rel.joinColumns = pairs(r.inverseRelation.joinColumns);
  }
  if (r.onDelete) rel.onDelete = r.onDelete;
  if (r.isEager) rel.eager = true;
  if (r.isLazy) rel.lazy = true;
  return rel;
}

function pairs(columns: any[] | undefined): JoinColumnPair[] {
  return (columns ?? []).map((c) => ({
    column: c.databaseName,
    referencedColumn: c.referencedColumn?.databaseName ?? '',
  }));
}

function normalizeType(c: any, driver: any): string {
  try {
    const t = driver?.normalizeType?.(c);
    if (typeof t === 'string' && t) return t;
  } catch {
    // fall through
  }
  const raw = c.type;
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'function' && raw.name) return raw.name.toLowerCase();
  return 'unknown';
}

function describeDefault(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'function') {
    try {
      return String((value as () => unknown)());
    } catch {
      return 'function';
    }
  }
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return 'object';
    }
  }
  return String(value);
}

function clean<T extends Record<string, unknown>>(obj: T): T {
  for (const key of Object.keys(obj)) if (obj[key] === undefined) delete obj[key];
  return obj;
}

/**
 * Finds the TypeORM version the DataSource came from by walking up from the
 * module that defines the DataSource class. TypeORM 1.x does not export its
 * package.json, so this reads it from disk.
 */
export function detectTypeormVersion(dataSource?: unknown): string | undefined {
  const candidates: string[] = [];
  const ctor = (dataSource as any)?.constructor;
  if (ctor) {
    for (const m of Object.values(require.cache)) {
      if (m && m.exports && (m.exports === ctor || m.exports?.DataSource === ctor)) {
        candidates.push(m.filename);
      }
    }
  }
  try {
    candidates.push(require.resolve('typeorm', { paths: [process.cwd()] }));
  } catch {
    // not resolvable from cwd
  }
  for (const file of candidates) {
    let dir = path.dirname(file);
    for (let i = 0; i < 6; i++) {
      const pkg = path.join(dir, 'package.json');
      if (fs.existsSync(pkg)) {
        try {
          const json = JSON.parse(fs.readFileSync(pkg, 'utf8'));
          if (json.name === 'typeorm' && json.version) return json.version;
        } catch {
          // ignore unreadable package.json
        }
      }
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return undefined;
}
