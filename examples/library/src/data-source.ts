import 'reflect-metadata';
import { DataSource } from 'typeorm';
import * as entities from './entities';
import { SnakeNamingStrategy } from './naming-strategy';

/**
 * The same file the TypeORM CLI reads with -d. typeorm-mcp reads it too, but
 * never calls initialize(), so these credentials are never used by it and
 * never written to the snapshot.
 */
export const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST ?? 'localhost',
  port: Number(process.env.DB_PORT ?? 5432),
  username: process.env.DB_USER ?? 'library',
  password: process.env.DB_PASSWORD ?? 'library-secret',
  database: process.env.DB_NAME ?? 'library',
  entities: Object.values(entities).filter((e) => typeof e === 'function'),
  namingStrategy: new SnakeNamingStrategy(),
  uuidExtension: 'pgcrypto',
  synchronize: false,
});

export default AppDataSource;
