import { Column } from 'typeorm';

export class PostalAddress {
  @Column({ type: 'varchar', length: 120, nullable: true })
  street: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  city: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  postcode: string | null;
}

export class ContactInfo {
  @Column({ type: 'varchar', length: 20, nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  city: string | null;
}

export class Venue {
  @Column({ length: 40 })
  room: string;

  @Column({ type: 'smallint' })
  seats: number;
}
