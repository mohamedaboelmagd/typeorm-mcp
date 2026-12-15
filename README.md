# typeorm-mcp

> Give AI coding agents an accurate map of your TypeORM entities and how they join, from an offline
> schema snapshot. No database connection, no credentials, no SQL execution.

[![license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![node](https://img.shields.io/badge/node-%E2%89%A520-brightgreen)
![typeorm](https://img.shields.io/badge/typeorm-0.3.17%2B%20%7C%201.x-orange)

```bash
npx typeorm-mcp snapshot -d ./src/data-source.ts      # writes typeorm-schema.json, never connects
claude mcp add typeorm -- npx -y typeorm-mcp serve    # or any MCP client, see below
```

Then ask your agent something like *"which joins get me from a loan to its library?"*. It calls
`relation_path` and gets every real route, with the column names your naming strategy produced:

```text
9 join paths from Loan to Library within 4 joins (showing 3, shortest first). They can mean
different things: pick the one that matches the question, not just the shortest.

Path 1: Loan -> Copy -> Library (2 joins; via Loan.copy, Copy.library)
  SQL (postgres):
    FROM "loans" "loan"
    INNER JOIN "copies" "copy" ON "copy"."id" = "loan"."copy_id"
    INNER JOIN "libraries" "library" ON "library"."id" = "copy"."owner_library_id"
  TypeORM QueryBuilder:
    .createQueryBuilder(Loan, "loan")
    .innerJoin("loan.copy", "copy")
    .innerJoin("copy.library", "library")

Path 2: Loan -> Staff -> Library (2 joins; via Loan.issuedBy, Staff.library)
  ...

Path 3: Loan -> Member -> Library (2 joins; via Loan.member, Member.homeLibrary)
  ...
  Watch out:
    - Member.homeLibrary is a nullable foreign key: INNER JOIN drops Member rows where it is NULL;
      use LEFT JOIN to keep them.
    - Member is soft-deletable: add members.deleted_at IS NULL in raw SQL (TypeORM find() adds it
      for you).
```

## The problem

Ask an agent to write a report query on a real TypeORM codebase and it reads a few `*.entity.ts`
files, then guesses:

- **Column names.** `@JoinColumn({ name: 'owner_library_id' })`, a custom `NamingStrategy`, a
  `@Column({ name: 'display_name' })` on a property called `fullName`. The decorator says one
  thing, the table says another.
- **Which route.** A loan reaches a library through the copy's owner, the staff member at the desk
  and the member's home library. All three are valid SQL; only one answers the question.
- **Junction tables.** `@JoinTable()` without options produces `book_authors(books_id, authors_id)`.
  The entity files never spell that out.
- **What silently changes the result.** A nullable foreign key under an `INNER JOIN`, a one-to-many
  that multiplies rows before a `SUM`, a soft-delete column that `find()` filters and raw SQL does
  not.

TypeORM already resolves all of this when it builds its entity metadata. typeorm-mcp builds that
metadata **without connecting**, saves it as JSON, and serves it to agents over MCP.

## How it works

1. **`snapshot`** loads the file that exports your `DataSource` and calls TypeORM's own
   `buildMetadatas()`, the step `initialize()` runs after it connects. Before that it turns off
   `synchronize`, `migrationsRun` and `dropSchema` and replaces every method that could open a
   connection with one that throws. So the snapshot works with no database running, and a
   misconfigured data source cannot touch one.
2. The result is `typeorm-schema.json`: entities, tables, columns as the database sees them,
   relations with their join columns, junction tables, indices, unique constraints, soft-delete
   columns, inheritance and trees. It holds **no credentials, hosts or row data**, so you can commit
   it and review it in pull requests.
3. **`serve`** is an MCP server on stdio that reads only that JSON. It never imports your code and
   never sees a database. It reloads the file when it changes and says so when the snapshot is
   older than 14 days.

## Install and snapshot

```bash
npm i -D typeorm-mcp
npx typeorm-mcp snapshot -d ./src/data-source.ts
```

- `.ts` data sources load through your project's `ts-node` (or `@swc-node/register`), because
  TypeORM decorators need `emitDecoratorMetadata`; `tsx` and esbuild don't emit it. `.js`, `.cjs`
  and `.mjs` files load directly.
- The DataSource is found automatically (named export, default export, or the module itself).
  Use `--export AppDataSource` to pick one, and `-r tsconfig-paths/register` to load a module first.
- Re-run it when your entities change, e.g. in a `postbuild` or pre-commit hook.

### NestJS

Most Nest projects already keep a `data-source.ts` for the migration CLI. Point `snapshot` at it and
you are done. If your entities and options only live inside the Nest app, export from code:

```ts
// scripts/export-schema.ts
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { exportSchema } from 'typeorm-mcp';
import { AppModule } from '../src/app.module';

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  await exportSchema(app.get(DataSource), { output: 'typeorm-schema.json' });
  await app.close();
}
main();
```

This starts your app the usual way, so `TypeOrmModule` connects as it always does; `exportSchema`
itself only reads the metadata. To skip the connection, build a `DataSource` from the same options
outside Nest, as in [examples/nestjs](examples/nestjs).

## Connect your agent

The server reads `typeorm-schema.json` from the folder the client starts it in. Pass
`-s /absolute/path/typeorm-schema.json` if your client starts it somewhere else.

**Claude Code**

```bash
claude mcp add typeorm -- npx -y typeorm-mcp serve
```

**Cursor** (`.cursor/mcp.json`) and other clients that use the same format

```json
{
  "mcpServers": {
    "typeorm": { "command": "npx", "args": ["-y", "typeorm-mcp", "serve"] }
  }
}
```

**Codex CLI** (`~/.codex/config.toml`)

```toml
[mcp_servers.typeorm]
command = "npx"
args = ["-y", "typeorm-mcp", "serve", "-s", "/absolute/path/to/typeorm-schema.json"]
```

## Tools

All three are read-only.

| Tool | What it answers |
|---|---|
| `list_entities` | Every entity with its table, column count, outgoing and incoming relations, and junction tables. Optional `filter`. |
| `describe_entity` | One entity: table, primary key, columns with database names and types, foreign keys, relations with their `ON` conditions, entities that point at it, indices, soft delete, inheritance. Accepts entity or table names and suggests close matches. |
| `relation_path` | Join paths between two entities, shortest first: SQL `JOIN`s with real column names (Postgres, MySQL or SQL Server quoting), the matching QueryBuilder chain, and warnings for row duplication, nullable foreign keys, composite join columns and soft deletes. Options `maxDepth` (1-8), `maxPaths` (1-10), `via`. |

The same answers are in your terminal:

```bash
npx typeorm-mcp list
npx typeorm-mcp describe Member
npx typeorm-mcp path Library Fine --via Member
```

## Benchmark

[bench/](bench) has a made-up library schema (21 entities, composite keys, a custom naming
strategy, junction tables, soft deletes, a closure-table tree, single-table inheritance, embedded
and virtual columns), a seeded in-memory Postgres (PGlite) and ten report questions with reference
SQL. Each question is given to an agent in three setups: entity source code only,
`typeorm-schema.json` only, and the MCP server only. An answer counts as correct when its SQL
returns exactly the reference rows.

Results so far (90 runs on Claude Opus 5.5, five basic and five harder tasks): all three setups
answered every question correctly, so these tasks don't separate them on accuracy. The difference
was effort: a median of 1 to 2 tool calls with the snapshot or the MCP tools, against 11 file reads
and about twice the time with the source code. On the larger schema the snapshot file cost about
30k more input tokens per question than the MCP tools. Details and caveats are in
[bench/RESULTS.md](bench/RESULTS.md). Run it yourself with `npm run bench:run`; see
[bench/README.md](bench/README.md).

## Compatibility

- TypeORM 0.3.17 and later, and 1.x. Tested on 0.3.17, 0.3.31 and 1.1.4.
- Decorator entities and `EntitySchema`. Postgres, MySQL/MariaDB and SQL Server quoting in SQL output;
  other drivers get standard double quotes.
- Node 20 or later.

## Safety

- `snapshot` runs your data-source file, and with it whatever that file imports. Use it on code you
  trust, the same as running your app.
- It never opens a connection. If something in your setup tries to, the snapshot fails with an
  error instead.
- `serve` reads one JSON file and has no tool that writes, runs SQL or reaches the network.

## Not in v0.1

Running queries, comparing the snapshot with a live database, migration analysis, multi-tenant
guards and editor extensions. Issues and ideas are welcome.

## License

[MIT](LICENSE)
