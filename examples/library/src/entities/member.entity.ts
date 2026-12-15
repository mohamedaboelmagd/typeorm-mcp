import { Column, CreateDateColumn, DeleteDateColumn, Entity, JoinColumn, ManyToOne, OneToMany, OneToOne, PrimaryGeneratedColumn } from 'typeorm';
import { ContactInfo } from './address';
import { Library } from './library.entity';
import { Loan } from './loan.entity';
import { MemberPreference } from './member-preference.entity';

export enum MemberStatus {
  ACTIVE = 'active',
  SUSPENDED = 'suspended',
  EXPIRED = 'expired',
}

@Entity('members')
export class Member {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 12, unique: true })
  cardNumber: string;

  /** Legacy column name kept from the old system. */
  @Column({ name: 'display_name', length: 160 })
  fullName: string;

  @Column({ length: 254, unique: true })
  email: string;

  /** The library where the member signed up. */
  @ManyToOne(() => Library, { nullable: true })
  homeLibrary: Library | null;

  @ManyToOne(() => Member, { nullable: true })
  @JoinColumn({ name: 'referrer_card', referencedColumnName: 'cardNumber' })
  referredBy: Member | null;

  @Column(() => ContactInfo, { prefix: 'contact' })
  contact: ContactInfo;

  @Column({ type: 'enum', enum: MemberStatus, default: MemberStatus.ACTIVE })
  status: MemberStatus;

  @CreateDateColumn()
  joinedAt: Date;

  @DeleteDateColumn()
  deletedAt: Date | null;

  @OneToMany(() => Loan, (loan) => loan.member)
  loans: Loan[];

  @OneToOne(() => MemberPreference, (pref) => pref.member)
  preference: MemberPreference | null;
}
