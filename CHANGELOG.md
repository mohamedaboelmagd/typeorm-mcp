# Changelog

## 0.1.0 (unreleased)

- `typeorm-mcp snapshot`: builds TypeORM entity metadata from a data-source file without connecting
  and writes `typeorm-schema.json` (no credentials or data).
- `exportSchema(dataSource)`: the same from code, for NestJS and custom setups.
- `typeorm-mcp serve`: MCP server on stdio with `list_entities`, `describe_entity` and
  `relation_path`, reading only the snapshot.
- `list`, `describe` and `path` commands with the same answers in the terminal.
- Snapshot and `describe_entity` cover closure-table trees (with the closure table's foreign keys),
  single-table inheritance children and their discriminator values, and `@VirtualColumn`
  properties, which are marked as not being table columns.
- Benchmark harness with a sample library schema and ten report questions (`basic` and `hard`
  sets); results in `bench/RESULTS.md`.
- Junction table columns now reference their own side (`book_genres.books_id -> Book.id`), not the
  far entity.
