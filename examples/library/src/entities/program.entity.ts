import { ChildEntity, Column, Entity, ManyToOne, OneToMany, PrimaryGeneratedColumn, TableInheritance } from 'typeorm';
import { Venue } from './address';
import { Audited } from './audited';
import { Author } from './author.entity';
import { Book } from './book.entity';
import { Library } from './library.entity';
import { Registration } from './registration.entity';

export enum ProgramStatus {
  SCHEDULED = 'scheduled',
  DONE = 'done',
  CANCELLED = 'cancelled',
}

@Entity('programs')
@TableInheritance({ column: { type: 'varchar', length: 20, name: 'kind' } })
export class Program extends Audited {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 160 })
  title: string;

  @ManyToOne(() => Library, { nullable: false })
  host: Library;

  @ManyToOne(() => Library, { nullable: true })
  partner: Library | null;

  @Column({ type: 'timestamptz' })
  startsAt: Date;

  @Column(() => Venue, { prefix: false })
  venue: Venue;

  @Column({ type: 'enum', enum: ProgramStatus, default: ProgramStatus.SCHEDULED })
  status: ProgramStatus;

  @OneToMany(() => Registration, (registration) => registration.program)
  registrations: Registration[];
}

@ChildEntity()
export class Workshop extends Program {
  @Column({ type: 'numeric', precision: 8, scale: 2, nullable: true })
  materialsFee: string | null;
}

@ChildEntity('club')
export class ReadingClub extends Program {
  @ManyToOne(() => Book, { nullable: true })
  currentBook: Book | null;
}

@ChildEntity()
export class AuthorTalk extends Program {
  @ManyToOne(() => Author, { nullable: true })
  speaker: Author | null;
}
