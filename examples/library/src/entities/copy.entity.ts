import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { Book } from './book.entity';
import { Library } from './library.entity';
import { Loan } from './loan.entity';
import { Shelf } from './shelf.entity';

export enum CopyCondition {
  NEW = 'new',
  GOOD = 'good',
  WORN = 'worn',
  DAMAGED = 'damaged',
}

/** One physical item. It belongs to the library that owns it, wherever it is now. */
@Entity('copies')
@Index(['library', 'condition'])
export class Copy {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 20, unique: true })
  barcode: string;

  @ManyToOne(() => Book, (book) => book.copies, { nullable: false })
  book: Book;

  /** The owning library. */
  @ManyToOne(() => Library, (library) => library.copies, { nullable: false })
  @JoinColumn({ name: 'owner_library_id' })
  library: Library;

  /** Where it is shelved; NULL while in transit or in repair. */
  @ManyToOne(() => Shelf, { nullable: true })
  @JoinColumn([
    { name: 'shelf_library_id', referencedColumnName: 'libraryId' },
    { name: 'shelf_code', referencedColumnName: 'code' },
  ])
  shelf: Shelf | null;

  @Column({ type: 'enum', enum: CopyCondition, default: CopyCondition.GOOD })
  condition: CopyCondition;

  @CreateDateColumn()
  acquiredAt: Date;

  @OneToMany(() => Loan, (loan) => loan.copy)
  loans: Loan[];
}
