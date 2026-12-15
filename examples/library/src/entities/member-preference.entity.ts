import { Column, Entity, JoinColumn, ManyToOne, OneToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Library } from './library.entity';
import { Member } from './member.entity';

@Entity('member_preferences')
export class MemberPreference {
  @PrimaryGeneratedColumn()
  id: number;

  @OneToOne(() => Member, (member) => member.preference, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn()
  member: Member;

  @Column({ default: true })
  newsletter: boolean;

  /** Where the member prefers to pick up reservations. */
  @ManyToOne(() => Library, { nullable: true })
  preferredLibrary: Library | null;
}
