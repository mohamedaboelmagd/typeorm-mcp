import * as fs from 'node:fs';
import * as path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { renderEntity, renderEntityList, renderRelationPaths } from '../core/format';
import { readSnapshot, snapshotAgeDays } from '../core/snapshot-file';
import type { SchemaSnapshot } from '../core/types';
import { GENERATOR_VERSION } from '../core/version';

export interface ServerOptions {
  /** Path to typeorm-schema.json. Re-read whenever the file changes. */
  snapshotPath?: string;
  /** A snapshot object, instead of a file (tests, embedding). */
  snapshot?: SchemaSnapshot;
  /** Warn in tool output when the snapshot is older than this many days. Default 14. */
  staleAfterDays?: number;
}

/**
 * The MCP server reads one snapshot file and nothing else: no database
 * connection, no credentials, no import of project code.
 */
export function createServer(options: ServerOptions): McpServer {
  if (!options.snapshot && !options.snapshotPath) {
    throw new Error('typeorm-mcp: createServer needs snapshotPath or snapshot.');
  }
  const staleAfter = options.staleAfterDays ?? 14;
  let cached: { snapshot: SchemaSnapshot; mtimeMs: number } | undefined;

  const load = (): SchemaSnapshot => {
    if (options.snapshot) return options.snapshot;
    const file = path.resolve(options.snapshotPath!);
    const mtimeMs = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? -1;
    if (!cached || cached.mtimeMs !== mtimeMs) {
      cached = { snapshot: readSnapshot(file), mtimeMs };
    }
    return cached.snapshot;
  };

  const run = (render: (s: SchemaSnapshot) => string) => {
    try {
      const snapshot = load();
      let text = render(snapshot);
      const age = snapshotAgeDays(snapshot);
      if (age >= staleAfter) {
        text += `\n\nNote: this snapshot is ${age} days old (generated ${snapshot.generatedAt}). If entities changed since, regenerate it with "npx typeorm-mcp snapshot".`;
      }
      return { content: [{ type: 'text' as const, text }] };
    } catch (error) {
      return { content: [{ type: 'text' as const, text: (error as Error).message }], isError: true };
    }
  };

  const server = new McpServer({ name: 'typeorm-mcp', version: GENERATOR_VERSION });

  server.registerTool(
    'list_entities',
    {
      title: 'List TypeORM entities',
      description:
        "Lists the project's TypeORM entities with their table names, column counts, soft-delete flags and which entities each one joins to. " +
        'Call this first to learn the data model before writing a query, a migration or a repository method.',
      inputSchema: {
        filter: z.string().optional().describe('Only entities whose name or table contains this text.'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ filter }) => run((s) => renderEntityList(s, filter)),
  );

  server.registerTool(
    'describe_entity',
    {
      title: 'Describe a TypeORM entity',
      description:
        'Shows one entity in full: table, primary key, every column with its real database name, type and nullability, foreign keys, ' +
        'relations with their exact join conditions, foreign keys from other entities that have no property here, indexes, and the soft-delete column. ' +
        'Use it to get column names right instead of guessing them from property names.',
      inputSchema: {
        entity: z.string().describe('Entity name (e.g. "Loan") or table name (e.g. "loans").'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ entity }) => run((s) => renderEntity(s, entity)),
  );

  server.registerTool(
    'relation_path',
    {
      title: 'Find how two TypeORM entities join',
      description:
        'Finds every way to join entity `from` to entity `to` through relations (up to maxDepth joins), shortest first, with ready SQL JOINs, ' +
        'a TypeORM QueryBuilder chain, and warnings: one-to-many steps that multiply rows (and break SUM/COUNT), nullable foreign keys that INNER JOIN drops, ' +
        'composite join columns and soft-deleted tables. When several paths exist they can mean different things; choose by the business question. ' +
        'Use this before writing any query that joins more than one table.',
      inputSchema: {
        from: z.string().describe('Starting entity or table name.'),
        to: z.string().describe('Target entity or table name.'),
        maxDepth: z.number().int().min(1).max(8).optional().describe('Most joins in a path. Default 4.'),
        maxPaths: z.number().int().min(1).max(10).optional().describe('How many paths to return. Default 3.'),
        via: z.string().optional().describe('Only paths that pass through this entity.'),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args) => run((s) => renderRelationPaths(s, args)),
  );

  return server;
}
