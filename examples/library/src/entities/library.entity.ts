import { Column, Entity, OneToMany, PrimaryGeneratedColumn, VirtualColumn } from 'typeorm';
import { PostalAddress } from './address';
import { Copy } from './copy.entity';
import { Shelf } from './shelf.entity';
import { Staff } from './staff.entity';

/** A library location in the city network. */
@Entity('libraries')
export class Library {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 120 })
  name: string;

  @Column({ length: 80 })
  city: string;

  @Column({ type: 'date' })
  openedOn: string;

  @Column(() => PostalAddress, { prefix: 'postal' })
  postal: PostalAddress;

  @VirtualColumn({
    type: 'int',
    query: (alias) => `SELECT COUNT(*) FROM "copies" c WHERE c."owner_library_id" = ${alias}."id"`,
  })
  copyCount: number;

  @OneToMany(() => Shelf, (shelf) => shelf.library)
  shelves: Shelf[];

  @OneToMany(() => Copy, (copy) => copy.library)
  copies: Copy[];

  @OneToMany(() => Staff, (staff) => staff.library)
  staff: Staff[];
}
