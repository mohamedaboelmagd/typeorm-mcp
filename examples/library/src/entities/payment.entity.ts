import { Column, Entity, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Fine } from './fine.entity';
import { Member } from './member.entity';

export enum PaymentMethod {
  CASH = 'cash',
  CARD = 'card',
  ONLINE = 'online',
}

/**
 * Money received from a member. A fine can be paid in several instalments.
 * Payments with no fine are membership fees.
 */
@Entity('payments')
export class Payment {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Member, { nullable: false })
  member: Member;

  @ManyToOne(() => Fine, { nullable: true })
  fine: Fine | null;

  @Column({ type: 'numeric', precision: 10, scale: 2 })
  amount: string;

  @Column({ type: 'enum', enum: PaymentMethod })
  method: PaymentMethod;

  @Column({ type: 'timestamptz' })
  paidAt: Date;
}
