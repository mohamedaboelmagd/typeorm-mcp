import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { describe, expect, it } from 'vitest';
import { buildMetadataOffline, exportSchema, loadDataSourceFile, readSnapshot, snapshotFromDataSourceFile } from '../src';
import { EXAMPLE_DATA_SOURCE, librarySnapshot } from './helpers';

const fixture = (name: string) => path.join(__dirname, 'fixtures', name);

describe('snapshot from a TypeScript decorator project (postgres)', () => {
  it('builds metadata without opening a connection', async () => {
    const ds: any = await loadDataSourceFile(EXAMPLE_DATA_SOURCE);
    const connect = ds.driver.connect;
    let connectCalls = 0;
    ds.driver.connect = async () => {
      connectCalls++;
      throw new Error('should not connect');
    };
    await buildMetadataOffline(ds);
    expect(connectCalls).toBe(0);
    expect(ds.isInitialized).toBe(false);
    expect(ds.entityMetadatas.length).toBeGreaterThan(10);
    // The guards are removed afterwards; our spy is back in place.
    expect(typeof ds.initialize).toBe('function');
    expect(Object.prototype.hasOwnProperty.call(ds, 'initialize')).toBe(false);
    ds.driver.connect = connect;
  });

  it('records real database names from the naming strategy and explicit names', async () => {
    const s = await librarySnapshot();
    const member = s.entities.find((e) => e.name === 'Member')!;
    expect(member.tableName).toBe('members');
    expect(member.columns.find((c) => c.propertyPath === 'fullName')!.databaseName).toBe('display_name');
    expect(member.columns.find((c) => c.propertyPath === 'cardNumber')).toMatchObject({ databaseName: 'card_number', unique: true });
    expect(member.softDeleteColumn).toBe('deleted_at');
    const home = member.columns.find((c) => c.databaseName === 'home_library_id')!;
    expect(home).toMatchObject({ nullable: true, references: { entity: 'Library', column: 'id', relation: 'homeLibrary' } });
  });

  it('captures composite join columns, junction tables, enums and uuid keys', async () => {
    const s = await librarySnapshot();
    const copy = s.entities.find((e) => e.name === 'Copy')!;
    const shelf = copy.relations.find((r) => r.propertyName === 'shelf')!;
    expect(shelf).toMatchObject({ kind: 'many-to-one', owner: true, nullable: true, target: 'Shelf' });
    expect(shelf.joinColumns).toEqual([
      { column: 'shelf_library_id', referencedColumn: 'library_id' },
      { column: 'shelf_code', referencedColumn: 'code' },
    ]);
    expect(copy.columns.find((c) => c.databaseName === 'condition')!.enum).toEqual(['new', 'good', 'worn', 'damaged']);
    expect(copy.relations.find((r) => r.propertyName === 'library')!.joinColumns).toEqual([
      { column: 'owner_library_id', referencedColumn: 'id' },
    ]);

    const book = s.entities.find((e) => e.name === 'Book')!;
    const authors = book.relations.find((r) => r.propertyName === 'authors')!;
    expect(authors.junction).toEqual({
      table: 'book_authors',
      entity: 'book_authors',
      ownerColumns: [{ column: 'books_id', referencedColumn: 'id' }],
      inverseColumns: [{ column: 'authors_id', referencedColumn: 'id' }],
    });
    const inverse = s.entities.find((e) => e.name === 'Author')!.relations.find((r) => r.propertyName === 'books')!;
    expect(inverse).toMatchObject({ owner: false, inverseProperty: 'authors', junction: authors.junction });
    expect(s.entities.find((e) => e.tableName === 'book_authors')!.isJunction).toBe(true);
    // Each junction column points at its own side, not both at the far side.
    for (const [table, ownerCol, farCol, far] of [
      ['book_authors', 'books_id', 'authors_id', 'Author'],
      ['book_genres', 'books_id', 'genres_id', 'Genre'],
    ]) {
      const cols = s.entities.find((e) => e.tableName === table)!.columns;
      expect(cols.find((c) => c.databaseName === ownerCol)!.references).toMatchObject({ entity: 'Book', column: 'id' });
      expect(cols.find((c) => c.databaseName === farCol)!.references).toMatchObject({ entity: far, column: 'id' });
    }

    const author = s.entities.find((e) => e.name === 'Author')!;
    expect(author.columns.find((c) => c.databaseName === 'id')).toMatchObject({ type: 'uuid', generated: 'uuid' });

    const loans = copy.relations.find((r) => r.propertyName === 'loans')!;
    expect(loans).toMatchObject({ kind: 'one-to-many', owner: false, joinColumns: [{ column: 'copy_id', referencedColumn: 'id' }] });
  });

  it('records embeddeds, virtual columns, inheritance and closure trees', async () => {
    const s = await librarySnapshot();
    const byName = (n: string) => s.entities.find((e) => e.name === n)!;

    const library = byName('Library');
    expect(library.columns.find((c) => c.propertyPath === 'postal.city')).toMatchObject({ databaseName: 'postal_city' });
    expect(library.columns.find((c) => c.propertyPath === 'copyCount')).toMatchObject({ virtual: true });
    expect(library.columns.filter((c) => c.virtual)).toHaveLength(1);

    const member = byName('Member');
    expect(member.columns.find((c) => c.databaseName === 'referrer_card')!.references).toMatchObject({ entity: 'Member', column: 'card_number' });
    expect(member.columns.find((c) => c.propertyPath === 'contact.city')!.databaseName).toBe('contact_city');

    expect(byName('Program').inheritance).toMatchObject({ pattern: 'STI', discriminatorColumn: 'kind' });
    expect(byName('Workshop').inheritance).toMatchObject({ parent: 'Program', discriminatorValue: 'Workshop' });
    expect(byName('ReadingClub').inheritance).toMatchObject({ discriminatorValue: 'club' });
    expect(byName('Workshop').tableName).toBe('programs');
    // prefix: false embedded
    expect(byName('Program').columns.find((c) => c.propertyPath === 'venue.room')!.databaseName).toBe('room');

    const subject = byName('Subject');
    expect(subject.tree).toBe('closure-table');
    expect(subject.closureTable).toEqual({
      table: 'subjects_closure',
      ancestorColumns: [{ column: 'id_ancestor', referencedColumn: 'id' }],
      descendantColumns: [{ column: 'id_descendant', referencedColumn: 'id' }],
    });
    const closure = s.entities.find((e) => e.tableName === 'subjects_closure')!;
    expect(closure.columns.find((c) => c.databaseName === 'id_descendant')!.references).toMatchObject({ entity: 'Subject', relation: 'descendant' });
  });

  it('never writes connection options or credentials', async () => {
    const s = await librarySnapshot();
    const text = JSON.stringify(s);
    for (const secret of ['library-secret', 'localhost', '5432', 'password', 'username', '"host":', '"port":']) {
      expect(text).not.toContain(secret);
    }
    expect(s).toMatchObject({ format: 'typeorm-mcp-snapshot', formatVersion: 1, databaseType: 'postgres', source: 'data-source-file' });
    expect(s.typeormVersion).toMatch(/^\d+\.\d+\.\d+/);
  });
});

describe('snapshot from a JavaScript EntitySchema project (mysql)', () => {
  it('works on the mysql driver and ignores synchronize/dropSchema', async () => {
    const s = await snapshotFromDataSourceFile(fixture('entity-schema.mysql.js'));
    expect(s.databaseType).toBe('mysql');
    const product = s.entities.find((e) => e.name === 'Product')!;
    expect(product.softDeleteColumn).toBe('archivedAt');
    expect(product.columns.find((c) => c.databaseName === 'price')).toMatchObject({ type: 'decimal', precision: 10, scale: 2 });
    expect(product.relations.find((r) => r.propertyName === 'category')!.joinColumns).toEqual([
      { column: 'category_id', referencedColumn: 'id' },
    ]);
    expect(product.relations.find((r) => r.propertyName === 'tags')!.junction!.table).toBe('product_tags');
    expect(JSON.stringify(s)).not.toContain('mysql-secret-value');
  });

  it('finds a named export with --export', async () => {
    const ds = await loadDataSourceFile(fixture('entity-schema.mysql.js'), { exportName: 'shopDataSource' });
    expect(ds.options.type).toBe('mysql');
  });

  it('explains when a file exports no DataSource', async () => {
    await expect(loadDataSourceFile(fixture('no-export.js'))).rejects.toThrow(/no DataSource export found/);
  });
});

describe('programmatic export', () => {
  it('writes the snapshot file and leaves the DataSource usable', async () => {
    const ds: any = await loadDataSourceFile(fixture('entity-schema.mysql.js'));
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'typeorm-mcp-')), 'schema.json');
    const snapshot = await exportSchema(ds, { output: out });
    expect(snapshot.source).toBe('programmatic');
    expect(readSnapshot(out).entities.length).toBe(snapshot.entities.length);
    expect(ds.options.synchronize).toBe(true); // restored after the build
    expect(Object.prototype.hasOwnProperty.call(ds, 'initialize')).toBe(false);
  });
});
