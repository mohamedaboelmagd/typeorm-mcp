import { Column, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { Book } from './book.entity';

@Entity('publishers')
export class Publisher {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 160 })
  name: string;

  @Column({ type: 'varchar', length: 2, nullable: true, comment: 'ISO 3166-1 alpha-2' })
  country: string | null;

  @OneToMany(() => Book, (book) => book.publisher)
  books: Book[];
}
