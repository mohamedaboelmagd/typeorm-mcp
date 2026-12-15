#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { snapshotFromDataSourceFile } from '../index';
import { renderEntity, renderEntityList, renderRelationPaths } from '../core/format';
import { DEFAULT_SNAPSHOT_FILE, readSnapshot, writeSnapshot } from '../core/snapshot-file';
import { GENERATOR_VERSION } from '../core/version';
import { createServer } from '../mcp/server';

const HELP = `typeorm-mcp ${GENERATOR_VERSION}

Give AI coding agents an accurate map of your TypeORM entities and how they join.

Usage:
  typeorm-mcp snapshot -d <data-source file> [-o ${DEFAULT_SNAPSHOT_FILE}] [--export <name>] [-r <module>]
      Builds the snapshot from entity metadata. Does not connect to the database.
  typeorm-mcp serve [-s ${DEFAULT_SNAPSHOT_FILE}]
      Starts the MCP server on stdio. It reads only the snapshot file.
  typeorm-mcp list [filter] [-s file]
  typeorm-mcp describe <entity> [-s file]
  typeorm-mcp path <from> <to> [--max-depth 4] [--max-paths 3] [--via <entity>] [-s file]
      The same answers the MCP tools give, in your terminal.

Options:
  -d, --data-source  File that exports your DataSource (.ts needs ts-node in the project)
  -o, --output       Snapshot file to write (default ${DEFAULT_SNAPSHOT_FILE})
  -s, --snapshot     Snapshot file to read (default ${DEFAULT_SNAPSHOT_FILE})
  -e, --export       Name of the export that holds the DataSource (default: auto-detect)
  -r, --require      Module to load first, e.g. tsconfig-paths/register (repeatable)
  -h, --help         Show this help
  -v, --version      Show the version
`;

interface Parsed {
  positional: string[];
  flags: Record<string, string[]>;
}

const ALIASES: Record<string, string> = {
  d: 'data-source',
  o: 'output',
  s: 'snapshot',
  e: 'export',
  r: 'require',
  h: 'help',
  v: 'version',
};
const BOOLEAN = new Set(['help', 'version']);

function parse(argv: string[]): Parsed {
  const out: Parsed = { positional: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('-') && arg !== '-') {
      let [key, value] = arg.replace(/^-+/, '').split(/=(.*)/s, 2);
      key = ALIASES[key] ?? key;
      if (!BOOLEAN.has(key) && value === undefined) value = argv[++i];
      if (!BOOLEAN.has(key) && value === undefined) throw new Error(`Missing value for --${key}`);
      (out.flags[key] ??= []).push(value ?? 'true');
    } else {
      out.positional.push(arg);
    }
  }
  return out;
}

const flag = (p: Parsed, name: string) => p.flags[name]?.at(-1);
const num = (p: Parsed, name: string) => {
  const v = flag(p, name);
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isInteger(n)) throw new Error(`--${name} must be a whole number`);
  return n;
};

async function main(argv: string[]): Promise<number> {
  const p = parse(argv);
  const [command, ...rest] = p.positional;
  if (flag(p, 'version')) {
    console.log(GENERATOR_VERSION);
    return 0;
  }
  if (!command || flag(p, 'help') || command === 'help') {
    console.log(HELP);
    return command || flag(p, 'help') ? 0 : 1;
  }
  const snapshotFile = flag(p, 'snapshot') ?? DEFAULT_SNAPSHOT_FILE;

  switch (command) {
    case 'snapshot': {
      const file = flag(p, 'data-source');
      if (!file) throw new Error('snapshot needs --data-source <file>');
      const started = Date.now();
      const snapshot = await snapshotFromDataSourceFile(file, {
        exportName: flag(p, 'export'),
        require: p.flags.require,
      });
      const written = writeSnapshot(snapshot, flag(p, 'output') ?? DEFAULT_SNAPSHOT_FILE);
      const entities = snapshot.entities.filter((e) => !e.isJunction).length;
      const junctions = snapshot.entities.length - entities;
      console.error(
        `typeorm-mcp: wrote ${written} (${entities} entities, ${junctions} junction tables, ${snapshot.databaseType}` +
          `${snapshot.typeormVersion ? `, TypeORM ${snapshot.typeormVersion}` : ''}) in ${Date.now() - started} ms. No database connection was opened.`,
      );
      return 0;
    }
    case 'serve': {
      readSnapshot(snapshotFile); // fail fast with a clear message
      const server = createServer({ snapshotPath: snapshotFile });
      await server.connect(new StdioServerTransport());
      console.error(`typeorm-mcp: serving ${snapshotFile} over stdio`);
      return -1; // keep running
    }
    case 'list':
      console.log(renderEntityList(readSnapshot(snapshotFile), rest[0]));
      return 0;
    case 'describe':
      if (!rest[0]) throw new Error('describe needs an entity name');
      console.log(renderEntity(readSnapshot(snapshotFile), rest[0]));
      return 0;
    case 'path':
      if (rest.length < 2) throw new Error('path needs <from> <to>');
      console.log(
        renderRelationPaths(readSnapshot(snapshotFile), {
          from: rest[0],
          to: rest[1],
          maxDepth: num(p, 'max-depth'),
          maxPaths: num(p, 'max-paths'),
          via: flag(p, 'via'),
        }),
      );
      return 0;
    default:
      throw new Error(`Unknown command "${command}". Run typeorm-mcp --help.`);
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    // serve keeps the process alive; snapshot may leave handles (driver pools are never opened, but project code might).
    if (code >= 0) process.exit(code);
  },
  (error: Error) => {
    console.error(`typeorm-mcp: ${error.message.replace(/^typeorm-mcp: /, '')}`);
    process.exit(1);
  },
);
