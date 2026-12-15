/**
 * The typeorm-schema.json format.
 *
 * A snapshot holds TypeORM *metadata only*: entity names, tables, columns,
 * relations, keys and indexes. It never holds connection options,
 * credentials or rows.
 */

export const SNAPSHOT_FORMAT = 'typeorm-mcp-snapshot' as const;
export const SNAPSHOT_FORMAT_VERSION = 1 as const;

export type RelationKind =
  | 'many-to-one'
  | 'one-to-many'
  | 'one-to-one'
  | 'many-to-many';

export interface SchemaSnapshot {
  format: typeof SNAPSHOT_FORMAT;
  formatVersion: typeof SNAPSHOT_FORMAT_VERSION;
  /** ISO timestamp of when the snapshot was generated. */
  generatedAt: string;
  generator: { name: 'typeorm-mcp'; version: string };
  /** TypeORM version that built the metadata, when it could be detected. */
  typeormVersion?: string;
  /** TypeORM driver type, e.g. "postgres" or "mysql". */
  databaseType: string;
  /** How the snapshot was produced. */
  source: 'data-source-file' | 'programmatic';
  entities: EntitySnapshot[];
}

export interface EntitySnapshot {
  /** Entity name as TypeORM knows it (class name or EntitySchema name). */
  name: string;
  tableName: string;
  schema?: string;
  database?: string;
  /** TypeORM table type: regular, view, junction, entity-child, closure, closure-junction. */
  tableType: string;
  /** True for many-to-many junction tables that TypeORM generates. */
  isJunction: boolean;
  /** Primary key, as database column names. */
  primaryKey: string[];
  columns: ColumnSnapshot[];
  relations: RelationSnapshot[];
  indices: IndexSnapshot[];
  uniques: UniqueSnapshot[];
  /** Database name of the @DeleteDateColumn, when the entity is soft-deletable. */
  softDeleteColumn?: string;
  inheritance?: {
    pattern?: string;
    parent?: string;
    discriminatorColumn?: string;
    discriminatorValue?: string;
  };
  tree?: string;
  /** For a closure-table tree: the table TypeORM keeps every ancestor/descendant pair in. */
  closureTable?: {
    table: string;
    ancestorColumns: JoinColumnPair[];
    descendantColumns: JoinColumnPair[];
  };
  /** SQL of a view entity, when it was given as a string. */
  viewExpression?: string;
}

export interface ColumnSnapshot {
  /** Property path on the entity, e.g. "title" or "address.city" for embeddeds. */
  propertyPath: string;
  databaseName: string;
  /** Database type as the driver normalizes it, e.g. "integer", "varchar". */
  type: string;
  nullable: boolean;
  primary: boolean;
  generated?: string;
  length?: string;
  precision?: number;
  scale?: number;
  array?: boolean;
  enum?: Array<string | number>;
  default?: string;
  unique?: boolean;
  /** createDate, updateDate, deleteDate or version. */
  special?: 'createDate' | 'updateDate' | 'deleteDate' | 'version';
  comment?: string;
  /** @VirtualColumn: filled by a query when TypeORM loads the entity; not a column in the table. */
  virtual?: boolean;
  /** Set for foreign-key columns. */
  references?: { entity: string; column: string; relation?: string };
}

export interface JoinColumnPair {
  /** Column on the table that holds the foreign key. */
  column: string;
  /** Column it points to. */
  referencedColumn: string;
}

export interface RelationSnapshot {
  propertyName: string;
  kind: RelationKind;
  /** Name of the entity on the other side. */
  target: string;
  /** Property on the other side, when the relation is bidirectional. */
  inverseProperty?: string;
  /** True when this side holds the foreign key (or the junction definition). */
  owner: boolean;
  /** For the owning side of many-to-one / one-to-one: can the FK be NULL? */
  nullable: boolean;
  /**
   * Foreign key columns. For many-to-one / one-to-one they live on the owning
   * table. Empty for many-to-many (see `junction`).
   */
  joinColumns: JoinColumnPair[];
  junction?: {
    table: string;
    entity: string;
    /** Junction columns pointing to the owning entity. */
    ownerColumns: JoinColumnPair[];
    /** Junction columns pointing to the inverse entity. */
    inverseColumns: JoinColumnPair[];
  };
  onDelete?: string;
  eager?: boolean;
  lazy?: boolean;
}

export interface IndexSnapshot {
  name?: string;
  columns: string[];
  unique: boolean;
  where?: string;
}

export interface UniqueSnapshot {
  name?: string;
  columns: string[];
}
