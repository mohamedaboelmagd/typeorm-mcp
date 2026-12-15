import { beforeAll, describe, expect, it } from 'vitest';
import { buildGraph, findPaths, renderEntity, renderEntityList, renderRelationPaths, RelationGraph, SchemaSnapshot } from '../src';
import { librarySnapshot } from './helpers';

let snapshot: SchemaSnapshot;
let graph: RelationGraph;
beforeAll(async () => {
  snapshot = await librarySnapshot();
  graph = buildGraph(snapshot);
});

const names = (r: ReturnType<typeof findPaths>) => r.paths.map((p) => p.edges.map((e) => e.relationId).join(' > '));

describe('findPaths', () => {
  it('returns every meaningful route, shortest and safest first', () => {
    const r = findPaths(graph, 'Loan', 'Library', { maxPaths: 10 });
    expect(r.totalFound).toBeGreaterThanOrEqual(3);
    expect(names(r).slice(0, 4)).toEqual([
      'Loan.copy > Copy.library',
      'Loan.issuedBy > Staff.library',
      'Loan.member > Member.homeLibrary',
      'Loan.returnedTo > Staff.library',
    ]);
  });

  it('marks fan-out and nullable steps', () => {
    const r = findPaths(graph, 'Library', 'Fine');
    const [first] = r.paths;
    expect(first.entities).toEqual(['Library', 'Copy', 'Loan', 'Fine']);
    expect(first.edges.map((e) => e.fanOut)).toEqual([true, true, true]);
    const viaMember = findPaths(graph, 'Member', 'Library').paths[0];
    expect(viaMember.edges[0]).toMatchObject({ property: 'homeLibrary', nullableFk: true, fanOut: false });
  });

  it('folds junction tables into many-to-many steps, in both directions', () => {
    const r = findPaths(graph, 'Genre', 'Author');
    expect(r.paths[0].entities).toEqual(['Genre', 'Book', 'Author']);
    const [genreToBook] = r.paths[0].edges;
    expect(genreToBook.property).toBeUndefined(); // Book.genres has no inverse side
    expect(genreToBook.join).toMatchObject({ type: 'junction', table: 'book_genres' });
    expect(r.paths.every((p) => !p.entities.includes('book_authors'))).toBe(true);
  });

  it('filters by an entity the path must go through', () => {
    const r = findPaths(graph, 'Loan', 'Library', { via: 'Member' });
    expect(r.paths.length).toBeGreaterThan(0);
    expect(r.paths.every((p) => p.entities.includes('Member'))).toBe(true);
  });

  it('lists self references for from === to', () => {
    expect(names(findPaths(graph, 'Staff', 'Staff'))).toEqual(['Staff.manager', 'Staff.manager']);
    expect(findPaths(graph, 'Staff', 'Staff').paths.map((p) => p.edges[0].property)).toEqual(['manager', 'reports']);
  });

  it('respects maxDepth', () => {
    expect(findPaths(graph, 'Publisher', 'Fine', { maxDepth: 3 }).paths).toHaveLength(0);
    expect(findPaths(graph, 'Publisher', 'Fine', { maxDepth: 4 }).paths[0].entities).toEqual([
      'Publisher',
      'Book',
      'Copy',
      'Loan',
      'Fine',
    ]);
  });
});

describe('renderRelationPaths', () => {
  it('prints SQL with the real column names, a QueryBuilder chain and warnings', () => {
    const text = renderRelationPaths(snapshot, { from: 'Copy', to: 'Shelf', maxPaths: 1 });
    expect(text).toContain('INNER JOIN "shelves" "shelf" ON "shelf"."library_id" = "copy"."shelf_library_id" AND "shelf"."code" = "copy"."shelf_code"');
    expect(text).toContain('.innerJoin("copy.shelf", "shelf")');
    expect(text).toContain('nullable foreign key');
    expect(text).toContain('joins on 2 columns');
  });

  it('warns about soft-deleted tables and row multiplication', () => {
    const text = renderRelationPaths(snapshot, { from: 'Member', to: 'Review', maxPaths: 1 });
    expect(text).toContain('members.deleted_at IS NULL');
    expect(text).toContain('reviews.deleted_at IS NULL');
    expect(text).toContain('one-to-many');
    expect(text).toContain('no relation property for Member -> Review');
  });

  it('accepts table names and suggests close names', () => {
    expect(renderRelationPaths(snapshot, { from: 'loans', to: 'libraries', maxPaths: 1 })).toContain('Path 1: Loan -> Copy -> Library');
    expect(() => renderRelationPaths(snapshot, { from: 'Lone', to: 'Library' })).toThrow(/Did you mean: .*Loan/);
  });

  it('quotes identifiers for mysql with backticks', () => {
    const mysql = { ...snapshot, databaseType: 'mysql' };
    expect(renderRelationPaths(mysql, { from: 'Loan', to: 'Copy', maxPaths: 1 })).toContain('INNER JOIN `copies` `copy` ON `copy`.`id` = `loan`.`copy_id`');
  });
});

describe('renderEntity and renderEntityList', () => {
  it('describes columns, relations and foreign keys pointing in', () => {
    const text = renderEntity(snapshot, 'Member');
    expect(text).toContain('display_name character varying(160) : NOT NULL, (property fullName)');
    expect(text).toContain('Soft delete: deleted_at');
    expect(text).toContain('Payment.member (one-to-many from here) ON payments.member_id = members.id');
  });

  it('lists entities with their links and junction tables', () => {
    const text = renderEntityList(snapshot);
    expect(text).toContain('Loan (loans): 8 cols; -> Copy, Member, Staff x2; <- Fine');
    expect(text).toContain('Junction tables: book_authors, book_genres');
    expect(renderEntityList(snapshot, 'pay')).toContain('Payment (payments)');
  });
});

describe('describe output for TypeORM-specific mappings', () => {
  it('flags virtual columns so they are not used in SQL', () => {
    const text = renderEntity(snapshot, 'Library');
    expect(text).toMatch(/copy_count integer : virtual.*not a column in the table/);
  });

  it('lists single-table subtypes with their discriminator values', () => {
    const text = renderEntity(snapshot, 'Program');
    expect(text).toContain("Workshop (kind = 'Workshop')");
    expect(text).toContain("ReadingClub (kind = 'club')");
  });

  it('names the closure table of a closure-table tree', () => {
    const text = renderEntity(snapshot, 'Subject');
    expect(text).toContain('Closure table: subjects_closure');
    expect(text).toContain('subjects_closure.id_descendant -> subjects.id');
  });

  it('shows a parent relation once, not again for every subtype', () => {
    const lib = renderEntity(snapshot, 'Library');
    expect(lib).toContain('Program.host');
    expect(lib).not.toContain('Workshop.host');
    const list = renderEntityList(snapshot);
    expect(list).toMatch(/Library \(libraries\): .*Program x2/);
    expect(list).not.toMatch(/Library \(libraries\): .*Workshop/);
  });
});
