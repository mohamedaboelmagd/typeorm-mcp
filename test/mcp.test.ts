import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer, SchemaSnapshot, writeSnapshot } from '../src';
import { librarySnapshot } from './helpers';

const text = (r: any) => r.content.map((c: any) => c.text).join('\n');

let dir: string;
let file: string;
let snapshot: SchemaSnapshot;

beforeAll(async () => {
  snapshot = await librarySnapshot();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'typeorm-mcp-'));
  file = writeSnapshot(snapshot, path.join(dir, 'typeorm-schema.json'));
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

async function connect(server = createServer({ snapshotPath: file })) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0.0.0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

describe('MCP server', () => {
  it('exposes the three read-only tools', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['describe_entity', 'list_entities', 'relation_path']);
    expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
    const relationPath = tools.find((t) => t.name === 'relation_path')!;
    expect(Object.keys(relationPath.inputSchema.properties ?? {})).toEqual(['from', 'to', 'maxDepth', 'maxPaths', 'via']);
  });

  it('answers list_entities, describe_entity and relation_path', async () => {
    const client = await connect();
    expect(text(await client.callTool({ name: 'list_entities', arguments: {} }))).toContain('Snapshot: 21 entities, postgres');
    expect(text(await client.callTool({ name: 'describe_entity', arguments: { entity: 'loans' } }))).toContain('returned_at timestamp with time zone : NULL');
    const paths = text(await client.callTool({ name: 'relation_path', arguments: { from: 'Fine', to: 'Library', maxPaths: 2 } }));
    expect(paths).toContain('Path 1: Fine -> Loan -> Copy -> Library');
  });

  it('returns tool errors, not crashes, for unknown entities', async () => {
    const client = await connect();
    const r: any = await client.callTool({ name: 'describe_entity', arguments: { entity: 'Spaceship' } });
    expect(r.isError).toBe(true);
    expect(text(r)).toContain('No entity or table named "Spaceship"');
  });

  it('picks up a regenerated snapshot without a restart', async () => {
    const client = await connect();
    expect(text(await client.callTool({ name: 'list_entities', arguments: {} }))).toContain('21 entities');
    const smaller = { ...snapshot, entities: snapshot.entities.filter((e) => e.name !== 'Review') };
    writeSnapshot(smaller, file);
    const future = new Date(Date.now() + 5_000);
    fs.utimesSync(file, future, future);
    expect(text(await client.callTool({ name: 'list_entities', arguments: {} }))).toContain('20 entities');
    writeSnapshot(snapshot, file);
  });

  it('flags an old snapshot', async () => {
    const old = { ...snapshot, generatedAt: '2020-01-01T00:00:00.000Z' };
    const client = await connect(createServer({ snapshot: old }));
    expect(text(await client.callTool({ name: 'list_entities', arguments: {} }))).toContain('regenerate it');
  });
});

describe('CLI over stdio', () => {
  const cli = path.join(__dirname, '..', 'dist', 'cli', 'index.js');
  it.skipIf(!fs.existsSync(cli))('serves the snapshot to a real MCP client', async () => {
    const transport = new StdioClientTransport({ command: process.execPath, args: [cli, 'serve', '--snapshot', file], stderr: 'pipe' });
    const client = new Client({ name: 'stdio-test', version: '0.0.0' });
    await client.connect(transport);
    const r = await client.callTool({ name: 'relation_path', arguments: { from: 'Book', to: 'Author' } });
    expect(text(r)).toContain('INNER JOIN "book_authors" "book_authors" ON "book_authors"."books_id" = "book"."id"');
    await client.close();
  });
});
