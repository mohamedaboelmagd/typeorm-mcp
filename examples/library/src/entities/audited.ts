import { CreateDateColumn, ManyToOne } from 'typeorm';
import { Staff } from './staff.entity';

/** Shared by entities that record who created them. Not an entity itself. */
export abstract class Audited {
  @CreateDateColumn()
  createdAt: Date;

  @ManyToOne(() => Staff, { nullable: true })
  createdBy: Staff | null;
}
