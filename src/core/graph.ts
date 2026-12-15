import type { EntitySnapshot, JoinColumnPair, RelationKind, SchemaSnapshot } from './types';

/**
 * One way to step from one entity to another.
 *
 * Every foreign key (and every many-to-many junction) gives two edges, one
 * per direction. An edge carries the TypeORM property you would join through
 * on the "from" side, when that side declares one.
 */
export interface Edge {
  from: string;
  to: string;
  /** Relation kind as seen from `from`. */
  kind: RelationKind;
  /** Property on `from` to join through in TypeORM, if declared. */
  property?: string;
  /** The owning relation this edge comes from, as "Entity.property". */
  relationId: string;
  /** SQL join conditions. */
  join:
    | { type: 'fk'; fkTable: string; fkEntity: string; columns: JoinColumnPair[]; fkSide: 'from' | 'to' }
    | {
        type: 'junction';
        table: string;
        /** Junction columns pointing to `from`. */
        fromColumns: JoinColumnPair[];
        /** Junction columns pointing to `to`. */
        toColumns: JoinColumnPair[];
      };
  /** Stepping this way can return several `to` rows per `from` row. */
  fanOut: boolean;
  /** The foreign key can be NULL, so an INNER JOIN can drop `from` rows. */
  nullableFk: boolean;
  /** Stepping this way, a `from` row may have no `to` row at all. */
  optional: boolean;
}

export interface RelationGraph {
  snapshot: SchemaSnapshot;
  entities: Map<string, EntitySnapshot>;
  edges: Map<string, Edge[]>;
}

export function buildGraph(snapshot: SchemaSnapshot): RelationGraph {
  const entities = new Map<string, EntitySnapshot>();
  for (const e of snapshot.entities) entities.set(e.name, e);
  const edges = new Map<string, Edge[]>();
  const add = (edge: Edge) => {
    if (!edges.has(edge.from)) edges.set(edge.from, []);
    edges.get(edge.from)!.push(edge);
  };

  for (const entity of snapshot.entities) {
    for (const rel of entity.relations) {
      if (!rel.owner) continue;
      const target = entities.get(rel.target);
      if (!target) continue;
      const relationId = `${entity.name}.${rel.propertyName}`;
      const inverse = rel.inverseProperty;

      if (rel.kind === 'many-to-many') {
        if (!rel.junction) continue;
        const j = rel.junction;
        add({
          from: entity.name,
          to: target.name,
          kind: 'many-to-many',
          property: rel.propertyName,
          relationId,
          join: { type: 'junction', table: j.table, fromColumns: j.ownerColumns, toColumns: j.inverseColumns },
          fanOut: true,
          nullableFk: false,
          optional: true,
        });
        add({
          from: target.name,
          to: entity.name,
          kind: 'many-to-many',
          property: inverse,
          relationId,
          join: { type: 'junction', table: j.table, fromColumns: j.inverseColumns, toColumns: j.ownerColumns },
          fanOut: true,
          nullableFk: false,
          optional: true,
        });
        continue;
      }

      if (rel.joinColumns.length === 0) continue;
      const isOneToOne = rel.kind === 'one-to-one';
      // Owner -> target: follow the FK.
      add({
        from: entity.name,
        to: target.name,
        kind: isOneToOne ? 'one-to-one' : 'many-to-one',
        property: rel.propertyName,
        relationId,
        join: { type: 'fk', fkTable: entity.tableName, fkEntity: entity.name, columns: rel.joinColumns, fkSide: 'from' },
        fanOut: false,
        nullableFk: rel.nullable,
        optional: rel.nullable,
      });
      // Target -> owner: reverse the FK.
      add({
        from: target.name,
        to: entity.name,
        kind: isOneToOne ? 'one-to-one' : 'one-to-many',
        property: inverse,
        relationId,
        join: { type: 'fk', fkTable: entity.tableName, fkEntity: entity.name, columns: rel.joinColumns, fkSide: 'to' },
        fanOut: !isOneToOne,
        nullableFk: false,
        optional: true,
      });
    }
  }
  return { snapshot, entities, edges };
}

export interface RelationPath {
  entities: string[];
  edges: Edge[];
}

export interface FindPathsOptions {
  /** Longest path to consider, in joins. Default 4, at most 8. */
  maxDepth?: number;
  /** How many paths to return. Default 3. */
  maxPaths?: number;
  /** Only keep paths that pass through this entity. */
  via?: string;
}

export interface FindPathsResult {
  paths: RelationPath[];
  /** All simple paths found within maxDepth (before maxPaths cut). */
  totalFound: number;
  /** True when the search stopped early because the graph is large. */
  truncated: boolean;
}

const SEARCH_BUDGET = 50_000;

/**
 * Finds the ways to join `from` to `to`: every simple path (no entity
 * visited twice) up to maxDepth joins, shortest first. Among equal lengths,
 * paths whose steps all have a relation property come first, then those
 * with fewer row-multiplying and optional steps.
 * Junction tables are folded into their many-to-many edge.
 */
export function findPaths(graph: RelationGraph, from: string, to: string, options: FindPathsOptions = {}): FindPathsResult {
  const maxDepth = Math.min(Math.max(options.maxDepth ?? 4, 1), 8);
  const maxPaths = Math.max(options.maxPaths ?? 3, 1);
  const found: RelationPath[] = [];
  let budget = SEARCH_BUDGET;
  let truncated = false;

  if (from === to) {
    // Self-references, e.g. Staff.manager -> Staff.
    for (const edge of graph.edges.get(from) ?? []) {
      if (edge.to === from) found.push({ entities: [from, from], edges: [edge] });
    }
  } else {
    const visited = new Set<string>([from]);
    const stack: Edge[] = [];
    const walk = (node: string) => {
      if (budget-- <= 0) {
        truncated = true;
        return;
      }
      if (stack.length >= maxDepth) return;
      for (const edge of graph.edges.get(node) ?? []) {
        if (truncated) return;
        if (edge.to === edge.from) continue;
        if (edge.to === to) {
          const edges = [...stack, edge];
          found.push({ entities: [from, ...edges.map((e) => e.to)], edges });
          continue;
        }
        if (visited.has(edge.to)) continue;
        const target = graph.entities.get(edge.to);
        if (!target || target.isJunction) continue;
        visited.add(edge.to);
        stack.push(edge);
        walk(edge.to);
        stack.pop();
        visited.delete(edge.to);
      }
    };
    walk(from);
  }

  let paths = found;
  if (options.via) paths = paths.filter((p) => p.entities.slice(1, -1).includes(options.via!));
  paths.sort(comparePaths);
  return { paths: paths.slice(0, maxPaths), totalFound: paths.length, truncated };
}

function score(p: RelationPath): [number, number, number, number] {
  return [
    p.edges.length,
    // Steps the model declares a property for are the ones developers navigate.
    p.edges.filter((e) => !e.property).length,
    p.edges.filter((e) => e.fanOut).length,
    p.edges.filter((e) => e.optional).length,
  ];
}

function comparePaths(a: RelationPath, b: RelationPath): number {
  const sa = score(a);
  const sb = score(b);
  for (let i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return sa[i] - sb[i];
  return a.entities.join('>').localeCompare(b.entities.join('>'));
}
