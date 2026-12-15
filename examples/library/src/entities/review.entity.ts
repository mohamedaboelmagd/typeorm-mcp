import { Check, Column, CreateDateColumn, DeleteDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { Book } from './book.entity';
import { Member } from './member.entity';

@Entity('reviews')
@Unique(['member', 'book'])
@Check(`"rating" BETWEEN 1 AND 5`)
export class Review {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Member, { nullable: false })
  member: Member;

  @ManyToOne(() => Book, (book) => book.reviews, { nullable: false })
  book: Book;

  @Column({ type: 'smallint' })
  rating: number;

  @Column({ type: 'text', nullable: true })
  body: string | null;

  @CreateDateColumn()
  createdAt: Date;

  /** Hidden by a moderator. */
  @DeleteDateColumn()
  deletedAt: Date | null;
}
