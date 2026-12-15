import { Column, DeleteDateColumn, Entity, JoinColumn, JoinTable, ManyToMany, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { Author } from './author.entity';
import { Copy } from './copy.entity';
import { Genre } from './genre.entity';
import { Publisher } from './publisher.entity';
import { Review } from './review.entity';
import { Subject } from './subject.entity';

/** A title in the catalogue. Physical items are Copies. */
@Entity('books')
export class Book {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 13, unique: true })
  isbn: string;

  @Column({ length: 300 })
  title: string;

  @Column({ type: 'smallint', nullable: true })
  publishedYear: number | null;

  @ManyToOne(() => Publisher, (publisher) => publisher.books, { nullable: true })
  publisher: Publisher | null;

  @ManyToOne(() => Subject, { nullable: true })
  @JoinColumn({ name: 'subject_ref' })
  subject: Subject | null;

  @ManyToMany(() => Author, (author) => author.books)
  @JoinTable({ name: 'book_authors' })
  authors: Author[];

  @ManyToMany(() => Genre)
  @JoinTable({ name: 'book_genres' })
  genres: Genre[];

  @OneToMany(() => Copy, (copy) => copy.book)
  copies: Copy[];

  @OneToMany(() => Review, (review) => review.book)
  reviews: Review[];

  /** Withdrawn from the catalogue. */
  @DeleteDateColumn()
  withdrawnAt: Date | null;
}
