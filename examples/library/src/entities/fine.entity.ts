import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Loan } from './loan.entity';

export enum FineReason {
  OVERDUE = 'overdue',
  DAMAGE = 'damage',
  LOST = 'lost',
}

@Entity('fines')
export class Fine {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Loan, (loan) => loan.fines, { nullable: false })
  loan: Loan;

  @Column({ type: 'numeric', precision: 10, scale: 2 })
  amount: string;

  @Column({ type: 'enum', enum: FineReason })
  reason: FineReason;

  @Column({ type: 'timestamptz' })
  issuedAt: Date;

  @Column({ default: false })
  waived: boolean;
}
