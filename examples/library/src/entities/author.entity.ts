import { Column, Entity, ManyToMany, PrimaryGeneratedColumn } from 'typeorm';
import { Book } from './book.entity';

@Entity('authors')
export class Author {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 160 })
  fullName: string;

  @Column({ type: 'smallint', nullable: true })
  bornYear: number | null;

  @ManyToMany(() => Book, (book) => book.authors)
  books: Book[];
}
