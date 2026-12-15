import { Column, CreateDateColumn, Entity, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { Member } from './member.entity';
import { Program } from './program.entity';

export enum RegistrationStatus {
  BOOKED = 'booked',
  WAITLISTED = 'waitlisted',
  ATTENDED = 'attended',
  NO_SHOW = 'no_show',
  CANCELLED = 'cancelled',
}

@Entity('program_registrations')
@Unique(['program', 'member'])
export class Registration {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => Program, (program) => program.registrations, { nullable: false })
  program: Program;

  @ManyToOne(() => Member, { nullable: false })
  member: Member;

  @Column({ type: 'enum', enum: RegistrationStatus, default: RegistrationStatus.BOOKED })
  status: RegistrationStatus;

  @CreateDateColumn()
  registeredAt: Date;
}
