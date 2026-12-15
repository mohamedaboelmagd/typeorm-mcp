import { buildGraph, Edge, findPaths, FindPathsOptions, RelationGraph, RelationPath } from './graph';
import type { ColumnSnapshot, EntitySnapshot, SchemaSnapshot } from './types';

/**
 * Text renderers used by the MCP tools and the CLI. Plain, compact text reads
 * well for both people and agents and costs fewer tokens than raw JSON.
 */

export class EntityNotFoundError extends Error {}

export function resolveEntity(snapshot: SchemaSnapshot, name: string): EntitySnapshot {
  const wanted = name.trim();
  const lower = wanted.toLowerCase();
  const byExact = snapshot.entities.find((e) => e.name === wanted);
  if (byExact) return byExact;
  const byName = snapshot.entities.find((e) => e.name.toLowerCase() === lower);
  if (byName) return byName;
  const byTable = snapshot.entities.find(
    (e) => e.tableName.toLowerCase() === lower || `${e.schema ?? ''}.${e.tableName}`.toLowerCase() === lower,
  );
  if (byTable) return byTable;
  const suggestions = suggest(snapshot, wanted);
  throw new EntityNotFoundError(
    `No entity or table named "${wanted}".` +
      (suggestions.length ? ` Did you mean: ${suggestions.join(', ')}?` : ' Call list_entities to see them all.'),
  );
}

function suggest(snapshot: SchemaSnapshot, wanted: string): string[] {
  const lower = wanted.toLowerCase();
  return snapshot.entities
    .filter((e) => !e.isJunction)
    .map((e) => {
      const n = e.name.toLowerCase();
      const t = e.tableName.toLowerCase();
      const d = Math.min(distance(n, lower), distance(t, lower));
      const contains = n.includes(lower) || lower.includes(n) || t.includes(lower) || lower.includes(t);
      return { name: e.name, rank: contains ? 0 : d };
    })
    .filter((x) => x.rank <= 2)
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
    .slice(0, 5)
    .map((x) => x.name);
}

function distance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}

// ---------------------------------------------------------------- list

export function renderSnapshotHeader(snapshot: SchemaSnapshot): string {
  const count = snapshot.entities.filter((e) => !e.isJunction).length;
  const orm = snapshot.typeormVersion ? `, TypeORM ${snapshot.typeormVersion}` : '';
  return `Snapshot: ${count} entities, ${snapshot.databaseType}${orm}, generated ${snapshot.generatedAt}`;
}

export function renderEntityList(snapshot: SchemaSnapshot, filter?: string): string {
  const graph = buildGraph(snapshot);
  const f = filter?.trim().toLowerCase();
  const entities = snapshot.entities.filter(
    (e) => !e.isJunction && (!f || e.name.toLowerCase().includes(f) || e.tableName.toLowerCase().includes(f)),
  );
  const lines = [renderSnapshotHeader(snapshot), ''];
  if (entities.length === 0) {
    lines.push(f ? `No entity matches "${filter}".` : 'No entities.');
    return lines.join('\n');
  }
  lines.push('Entity (table): columns; -> joins to (many-to-one / one-to-one / many-to-many); <- joined from (one-to-many)');
  for (const e of entities) {
    const out: string[] = [];
    const incoming: string[] = [];
    for (const edge of graph.edges.get(e.name) ?? []) {
      if (!edge.relationId.startsWith(`${e.name}.`) && isInheritedCopy(snapshot, edge.relationId)) continue;
      if (edge.kind === 'one-to-many') incoming.push(edge.to);
      else out.push(edge.kind === 'many-to-many' ? `${edge.to}(M:N)` : edge.to);
    }
    const flags = [e.softDeleteColumn ? 'soft-delete' : '', e.tableType !== 'regular' ? e.tableType : '']
      .filter(Boolean)
      .join(', ');
    lines.push(
      `${e.name} (${qualified(e)}): ${e.columns.length} cols` +
        (flags ? ` [${flags}]` : '') +
        (out.length ? `; -> ${countList(out)}` : '') +
        (incoming.length ? `; <- ${countList(incoming)}` : ''),
    );
  }
  const junctions = snapshot.entities.filter((e) => e.isJunction && (!f || e.tableName.toLowerCase().includes(f)));
  if (junctions.length) lines.push('', `Junction tables: ${junctions.map((j) => j.tableName).join(', ')}`);
  return lines.join('\n');
}

/**
 * True when a relation belongs to a single-table-inheritance child and is the
 * parent's relation repeated, so lists can name it once (on the parent).
 */
function isInheritedCopy(snapshot: SchemaSnapshot, relationId: string): boolean {
  const dot = relationId.indexOf('.');
  const owner = snapshot.entities.find((x) => x.name === relationId.slice(0, dot));
  const parentName = owner?.inheritance?.parent;
  if (!parentName) return false;
  const parent = snapshot.entities.find((x) => x.name === parentName);
  const prop = relationId.slice(dot + 1);
  return Boolean(parent?.relations.some((r) => r.propertyName === prop));
}

function countList(names: string[]): string {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts].map(([n, c]) => (c > 1 ? `${n} x${c}` : n)).join(', ');
}

function qualified(e: EntitySnapshot): string {
  return e.schema ? `${e.schema}.${e.tableName}` : e.tableName;
}

// ---------------------------------------------------------------- describe

export function renderEntity(snapshot: SchemaSnapshot, name: string): string {
  const e = resolveEntity(snapshot, name);
  const graph = buildGraph(snapshot);
  const lines: string[] = [];
  lines.push(`${e.name} -> table ${qualified(e)} (${snapshot.databaseType}${e.tableType !== 'regular' ? `, ${e.tableType}` : ''})`);
  lines.push(`Primary key: ${e.primaryKey.join(', ') || '(none)'}`);
  if (e.softDeleteColumn) {
    lines.push(`Soft delete: ${e.softDeleteColumn} (live rows have ${e.softDeleteColumn} IS NULL; raw SQL must filter it)`);
  }
  if (e.inheritance) {
    const i = e.inheritance;
    lines.push(
      `Inheritance: ${[i.pattern, i.parent && `child of ${i.parent}`, i.discriminatorColumn && `discriminator ${i.discriminatorColumn}${i.discriminatorValue ? ` = '${i.discriminatorValue}'` : ''}`]
        .filter(Boolean)
        .join(', ')}`,
    );
  }
  const subtypes = snapshot.entities.filter((x) => x.inheritance?.parent === e.name);
  if (subtypes.length && e.inheritance?.discriminatorColumn) {
    const col = e.inheritance.discriminatorColumn;
    lines.push(
      `Subtypes stored in the same table: ${subtypes
        .map((s) => `${s.name} (${col} = '${s.inheritance?.discriminatorValue ?? s.name}')`)
        .join(', ')}`,
    );
  }
  if (e.tree) lines.push(`Tree: ${e.tree}`);
  if (e.closureTable) {
    const ct = e.closureTable;
    const side = (pairs: typeof ct.ancestorColumns) =>
      pairs.map((p) => `${ct.table}.${p.column} -> ${e.tableName}.${p.referencedColumn}`).join(', ');
    lines.push(
      `Closure table: ${ct.table}. Ancestor ${side(ct.ancestorColumns)}; descendant ${side(ct.descendantColumns)}. ` +
        `Every node also has a row with itself as its own ancestor, so joining on the ancestor column includes the node itself.`,
    );
  }
  if (e.tableType === 'closure-junction') {
    const tree = snapshot.entities.find((x) => x.closureTable?.table === e.tableName);
    if (tree) lines.push(`Closure table of ${tree.name}: one row per ancestor/descendant pair, including each node with itself.`);
  }
  if (e.viewExpression) lines.push(`View SQL: ${e.viewExpression.replace(/\s+/g, ' ').trim()}`);

  lines.push('', 'Columns:');
  for (const c of e.columns) lines.push(`  ${renderColumn(c)}`);

  const relLines: string[] = [];
  for (const r of e.relations) {
    let how = '';
    if (r.kind === 'many-to-many' && r.junction) {
      const target = graph.entities.get(r.target);
      const mine = r.owner ? r.junction.ownerColumns : r.junction.inverseColumns;
      const theirs = r.owner ? r.junction.inverseColumns : r.junction.ownerColumns;
      how = `via ${r.junction.table} (${mine.map((p) => `${p.column} -> ${e.tableName}.${p.referencedColumn}`).join(', ')}; ${theirs
        .map((p) => `${p.column} -> ${target?.tableName ?? r.target}.${p.referencedColumn}`)
        .join(', ')})`;
    } else if (r.joinColumns.length) {
      const target = graph.entities.get(r.target);
      const fkTable = r.owner ? e.tableName : target?.tableName ?? r.target;
      const refTable = r.owner ? target?.tableName ?? r.target : e.tableName;
      how = `ON ${r.joinColumns.map((p) => `${fkTable}.${p.column} = ${refTable}.${p.referencedColumn}`).join(' AND ')}`;
    }
    const flags = [
      r.owner && r.kind !== 'many-to-many' ? (r.nullable ? 'nullable FK' : 'required') : '',
      r.inverseProperty ? `inverse ${r.target}.${r.inverseProperty}` : '',
      r.onDelete ? `onDelete ${r.onDelete}` : '',
      r.eager ? 'eager' : '',
      r.lazy ? 'lazy' : '',
    ].filter(Boolean);
    relLines.push(`  ${r.propertyName}: ${r.kind} -> ${r.target} ${how}${flags.length ? ` [${flags.join(', ')}]` : ''}`.trimEnd());
  }
  if (relLines.length) lines.push('', 'Relations:', ...relLines);

  // Foreign keys from other entities that this entity has no property for.
  const unnamed = (graph.edges.get(e.name) ?? []).filter(
    (edge) => !edge.property && edge.to !== e.name && !isInheritedCopy(snapshot, edge.relationId),
  );
  if (unnamed.length) {
    lines.push('', `Referenced by (no property on ${e.name}; join with a condition):`);
    for (const edge of unnamed) lines.push(`  ${edge.relationId} (${edge.kind} from here) ${joinConditionText(graph, edge)}`);
  }

  const idx = e.indices.map(
    (i) => `  ${i.unique ? 'UNIQUE ' : ''}${i.name ?? ''}(${i.columns.join(', ')})${i.where ? ` WHERE ${i.where}` : ''}`,
  );
  const uq = e.uniques.filter((u) => u.columns.length > 1).map((u) => `  UNIQUE ${u.name ?? ''}(${u.columns.join(', ')})`);
  if (idx.length || uq.length) lines.push('', 'Indexes and unique constraints:', ...idx, ...uq);
  return lines.join('\n');
}

function renderColumn(c: ColumnSnapshot): string {
  const type = `${c.type}${c.length ? `(${c.length})` : c.precision !== undefined ? `(${c.precision}${c.scale !== undefined ? `,${c.scale}` : ''})` : ''}${c.array ? '[]' : ''}`;
  const parts = [`${c.databaseName} ${type}`];
  if (c.virtual) return `${c.databaseName} ${type} : virtual, (property ${c.propertyPath}) - computed by a query when TypeORM loads the entity, not a column in the table; don't use it in SQL`;
  if (c.primary) parts.push('PK');
  parts.push(c.nullable ? 'NULL' : 'NOT NULL');
  if (c.generated) parts.push(`generated ${c.generated}`);
  if (c.unique) parts.push('unique');
  if (c.special) parts.push(c.special);
  if (c.default !== undefined) parts.push(`default ${c.default}`);
  if (c.enum) parts.push(`enum ${c.enum.join('|')}`);
  if (c.references) {
    parts.push(`FK -> ${c.references.entity}.${c.references.column}`);
    if (c.references.relation) parts.push(`(relation ${c.references.relation})`);
  } else if (c.propertyPath !== c.databaseName) {
    parts.push(`(property ${c.propertyPath})`);
  }
  return parts.join(', ').replace(', ', ' : ');
}

function joinConditionText(graph: RelationGraph, edge: Edge): string {
  const from = graph.entities.get(edge.from)!;
  const to = graph.entities.get(edge.to)!;
  if (edge.join.type === 'junction') {
    return `via ${edge.join.table}`;
  }
  const fkTable = edge.join.fkSide === 'from' ? from.tableName : to.tableName;
  const refTable = edge.join.fkSide === 'from' ? to.tableName : from.tableName;
  return `ON ${edge.join.columns.map((p) => `${fkTable}.${p.column} = ${refTable}.${p.referencedColumn}`).join(' AND ')}`;
}

// ---------------------------------------------------------------- relation_path

export interface RelationPathRequest extends FindPathsOptions {
  from: string;
  to: string;
}

export function renderRelationPaths(snapshot: SchemaSnapshot, request: RelationPathRequest): string {
  const from = resolveEntity(snapshot, request.from);
  const to = resolveEntity(snapshot, request.to);
  let via: string | undefined;
  if (request.via) via = resolveEntity(snapshot, request.via).name;
  const graph = buildGraph(snapshot);
  const maxDepth = Math.min(Math.max(request.maxDepth ?? 4, 1), 8);
  const result = findPaths(graph, from.name, to.name, { ...request, maxDepth, via });

  if (result.paths.length === 0) {
    return (
      `No join path from ${from.name} to ${to.name}${via ? ` through ${via}` : ''} within ${maxDepth} joins.` +
      (maxDepth < 8 ? ' Try a larger maxDepth.' : '')
    );
  }

  const lines: string[] = [];
  const shown = result.paths.length;
  if (result.totalFound > 1) {
    lines.push(
      `${result.totalFound} join paths from ${from.name} to ${to.name} within ${maxDepth} joins${shown < result.totalFound ? ` (showing ${shown}, shortest first)` : ''}. ` +
        'They can mean different things: pick the one that matches the question, not just the shortest.',
    );
  } else {
    lines.push(`1 join path from ${from.name} to ${to.name} within ${maxDepth} joins.`);
  }
  if (result.truncated) lines.push('The search stopped early on this large graph; lower maxDepth or set via for a complete answer.');

  result.paths.forEach((path, i) => {
    lines.push('', ...renderPath(graph, path, i + 1));
  });
  return lines.join('\n');
}

function renderPath(graph: RelationGraph, path: RelationPath, index: number): string[] {
  const snapshot = graph.snapshot;
  const q = quoter(snapshot.databaseType);
  const aliases = new Map<number, string>();
  const used = new Set<string>();
  const aliasFor = (i: number, entity: EntitySnapshot) => {
    if (!aliases.has(i)) {
      const base = entity.name.charAt(0).toLowerCase() + entity.name.slice(1);
      let alias = base;
      let n = 2;
      while (used.has(alias)) alias = `${base}${n++}`;
      used.add(alias);
      aliases.set(i, alias);
    }
    return aliases.get(i)!;
  };
  const table = (e: EntitySnapshot | { tableName: string; schema?: string }) =>
    (e.schema ? `${q(e.schema)}.` : '') + q(e.tableName);

  const start = graph.entities.get(path.entities[0])!;
  const steps = path.edges.map((edge) => `${edge.from}.${edge.property ?? `(${edge.relationId})`}`);
  const lines = [`Path ${index}: ${path.entities.join(' -> ')} (${path.edges.length} join${path.edges.length === 1 ? '' : 's'}; via ${steps.join(', ')})`];

  // SQL
  const sql = [`FROM ${table(start)} ${q(aliasFor(0, start))}`];
  path.edges.forEach((edge, i) => {
    const fromE = graph.entities.get(edge.from)!;
    const toE = graph.entities.get(edge.to)!;
    const a = aliasFor(i, fromE);
    const b = aliasFor(i + 1, toE);
    if (edge.join.type === 'junction') {
      let j = edge.join.table;
      let n = 2;
      while (used.has(j)) j = `${edge.join.table}${n++}`;
      used.add(j);
      const jt = { tableName: edge.join.table, schema: fromE.schema };
      sql.push(
        `INNER JOIN ${table(jt)} ${q(j)} ON ${edge.join.fromColumns.map((p) => `${q(j)}.${q(p.column)} = ${q(a)}.${q(p.referencedColumn)}`).join(' AND ')}`,
      );
      sql.push(
        `INNER JOIN ${table(toE)} ${q(b)} ON ${edge.join.toColumns.map((p) => `${q(b)}.${q(p.referencedColumn)} = ${q(j)}.${q(p.column)}`).join(' AND ')}`,
      );
    } else {
      const cond = edge.join.columns.map((p) =>
        edge.join.type === 'fk' && edge.join.fkSide === 'from'
          ? `${q(b)}.${q(p.referencedColumn)} = ${q(a)}.${q(p.column)}`
          : `${q(b)}.${q(p.column)} = ${q(a)}.${q(p.referencedColumn)}`,
      );
      sql.push(`INNER JOIN ${table(toE)} ${q(b)} ON ${cond.join(' AND ')}`);
    }
  });
  lines.push(`  SQL (${snapshot.databaseType}):`, ...sql.map((s) => `    ${s}`));

  // QueryBuilder, when every step has a property to join through.
  if (path.edges.every((e) => e.property)) {
    const qb = [`.createQueryBuilder(${start.name}, "${aliasFor(0, start)}")`];
    path.edges.forEach((edge, i) => {
      qb.push(`.innerJoin("${aliases.get(i)}.${edge.property}", "${aliases.get(i + 1)}")`);
    });
    lines.push('  TypeORM QueryBuilder:', ...qb.map((s) => `    ${s}`));
  } else {
    const missing = path.edges.filter((e) => !e.property).map((e) => `${e.from} -> ${e.to}`);
    lines.push(`  TypeORM QueryBuilder: no relation property for ${missing.join(', ')}; join that step with an explicit ON condition (as in the SQL).`);
  }

  const warnings = pathWarnings(graph, path);
  if (warnings.length) lines.push('  Watch out:', ...warnings.map((w) => `    - ${w}`));
  return lines;
}

function pathWarnings(graph: RelationGraph, path: RelationPath): string[] {
  const out: string[] = [];
  for (const edge of path.edges) {
    const step = edge.property ? `${edge.from}.${edge.property}` : `${edge.from} -> ${edge.to}`;
    if (edge.fanOut) {
      out.push(
        `${step} is ${edge.kind}: each ${edge.from} row repeats once per ${edge.to}. SUM/COUNT over earlier tables will be multiplied; use COUNT(DISTINCT ...), EXISTS, or aggregate in a subquery. INNER JOIN also drops ${edge.from} rows that have no ${edge.to}.`,
      );
    }
    if (edge.nullableFk) {
      out.push(`${step} is a nullable foreign key: INNER JOIN drops ${edge.from} rows where it is NULL; use LEFT JOIN to keep them.`);
    }
    if (edge.join.type === 'fk' && edge.join.columns.length > 1) {
      out.push(`${step} joins on ${edge.join.columns.length} columns (${edge.join.columns.map((c) => c.column).join(', ')}): use all of them in the ON clause.`);
    } else if (edge.join.type === 'junction' && (edge.join.fromColumns.length > 1 || edge.join.toColumns.length > 1)) {
      out.push(`${step} goes through a junction table with a composite key: use every junction column in the ON clauses.`);
    }
  }
  for (const name of path.entities) {
    const e = graph.entities.get(name);
    if (e?.softDeleteColumn) {
      out.push(`${e.name} is soft-deletable: add ${e.tableName}.${e.softDeleteColumn} IS NULL in raw SQL (TypeORM find() adds it for you).`);
    }
  }
  return [...new Set(out)];
}

function quoter(databaseType: string): (identifier: string) => string {
  if (['mysql', 'mariadb', 'aurora-mysql'].includes(databaseType)) return (id) => `\`${id}\``;
  if (databaseType === 'mssql') return (id) => `[${id}]`;
  return (id) => `"${id}"`;
}
