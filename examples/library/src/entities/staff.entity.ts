import { Column, Entity, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { Library } from './library.entity';

export enum StaffRole {
  LIBRARIAN = 'librarian',
  ASSISTANT = 'assistant',
  MANAGER = 'manager',
}

@Entity('staff')
export class Staff {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 160 })
  fullName: string;

  @Column({ type: 'enum', enum: StaffRole })
  role: StaffRole;

  /** The library this person works at. */
  @ManyToOne(() => Library, (library) => library.staff, { nullable: false })
  library: Library;

  @ManyToOne(() => Staff, (staff) => staff.reports, { nullable: true })
  manager: Staff | null;

  @OneToMany(() => Staff, (staff) => staff.manager)
  reports: Staff[];
}
