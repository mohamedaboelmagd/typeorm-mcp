import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Library } from './library.entity';

/** A shelf is identified by its library and a code printed on it, e.g. (3, 'B-12'). */
@Entity('shelves')
export class Shelf {
  @PrimaryColumn()
  libraryId: number;

  @PrimaryColumn({ length: 16 })
  code: string;

  @Column({ type: 'smallint', default: 0 })
  floor: number;

  @ManyToOne(() => Library, (library) => library.shelves, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'library_id' })
  library: Library;
}
