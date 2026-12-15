// Snapshot for a NestJS app without starting Nest or connecting to the database.
//
// Move the options you pass to TypeOrmModule.forRoot() into a plain object
// (here: typeorm.config.ts) so both Nest and this script use the same entities
// and naming strategy:
//
//   // typeorm.config.ts
//   export const typeOrmOptions: DataSourceOptions = {
//     type: 'postgres',
//     url: process.env.DATABASE_URL,
//     entities: [__dirname + '/**/*.entity{.ts,.js}'],
//     namingStrategy: new SnakeNamingStrategy(),
//   };
//
//   // app.module.ts
//   TypeOrmModule.forRoot(typeOrmOptions)
//
// Then run: npx ts-node scripts/export-schema.ts
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { exportSchema } from 'typeorm-mcp';
import { typeOrmOptions } from '../src/typeorm.config';

async function main() {
  const dataSource = new DataSource(typeOrmOptions);
  // Never connects: typeorm-mcp builds the metadata offline.
  const snapshot = await exportSchema(dataSource, { output: 'typeorm-schema.json' });
  console.log(`typeorm-schema.json: ${snapshot.entities.length} entities`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
