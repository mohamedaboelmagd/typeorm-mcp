import { Column, Entity, PrimaryGeneratedColumn, Tree, TreeChildren, TreeParent } from 'typeorm';

/** Subject headings used to file books, nested to any depth. */
@Entity('subjects')
@Tree('closure-table')
export class Subject {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 80 })
  label: string;

  @TreeParent()
  parent: Subject | null;

  @TreeChildren()
  children: Subject[];
}
