// Plain JavaScript EntitySchema fixture on the MySQL driver.
const { DataSource, EntitySchema } = require('typeorm');

const Category = new EntitySchema({
  name: 'Category',
  tableName: 'categories',
  columns: { id: { type: Number, primary: true, generated: true }, name: { type: String, length: 50 } },
});

const Product = new EntitySchema({
  name: 'Product',
  tableName: 'products',
  columns: {
    id: { type: Number, primary: true, generated: true },
    title: { type: String },
    price: { type: 'decimal', precision: 10, scale: 2 },
    archivedAt: { type: 'datetime', nullable: true, deleteDate: true },
  },
  relations: {
    category: { type: 'many-to-one', target: 'Category', nullable: true, joinColumn: { name: 'category_id' } },
    tags: { type: 'many-to-many', target: 'Tag', joinTable: { name: 'product_tags' } },
  },
});

const Tag = new EntitySchema({
  name: 'Tag',
  tableName: 'tags',
  columns: { id: { type: Number, primary: true, generated: true }, label: { type: String, unique: true } },
});

module.exports.shopDataSource = new DataSource({
  type: 'mysql',
  host: '10.255.255.1',
  port: 3306,
  username: 'shop',
  password: 'mysql-secret-value',
  database: 'shop',
  entities: [Category, Product, Tag],
  synchronize: true,
  dropSchema: true,
});
