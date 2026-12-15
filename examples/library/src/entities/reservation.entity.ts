import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Book } from './book.entity';
import { Library } from './library.entity';
import { Member } from './member.entity';

export enum ReservationStatus {
  WAITING = 'waiting',
  READY = 'ready',
  COLLECTED = 'collected',
  CANCELLED = 'cancelled',
}

/** A hold on a title (not a specific copy). */
@Entity('reservations')
export class Reservation {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Member, { nullable: false })
  member: Member;

  @ManyToOne(() => Book, { nullable: false })
  book: Book;

  /** NULL means "any library". */
  @ManyToOne(() => Library, { nullable: true })
  pickupLibrary: Library | null;

  @Column({ type: 'enum', enum: ReservationStatus, default: ReservationStatus.WAITING })
  status: ReservationStatus;

  @CreateDateColumn()
  createdAt: Date;
}
