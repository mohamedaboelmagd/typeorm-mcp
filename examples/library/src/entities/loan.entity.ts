import { Column, Entity, Index, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { Copy } from './copy.entity';
import { Fine } from './fine.entity';
import { Member } from './member.entity';
import { Staff } from './staff.entity';

@Entity('loans')
@Index(['member', 'returnedAt'])
export class Loan {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Copy, (copy) => copy.loans, { nullable: false })
  copy: Copy;

  @ManyToOne(() => Member, (member) => member.loans, { nullable: false })
  member: Member;

  /** Staff member at the desk where the loan was made. */
  @ManyToOne(() => Staff, { nullable: false })
  issuedBy: Staff;

  /** Staff member who checked the copy back in; NULL until it is returned. */
  @ManyToOne(() => Staff, { nullable: true })
  returnedTo: Staff | null;

  @Column({ type: 'timestamptz' })
  loanedAt: Date;

  @Column({ type: 'timestamptz' })
  dueAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  returnedAt: Date | null;

  @OneToMany(() => Fine, (fine) => fine.loan)
  fines: Fine[];
}
