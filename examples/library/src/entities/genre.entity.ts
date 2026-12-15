import { Column, Entity, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';

/** Genres form a tree: "Science Fiction" sits under "Fiction". */
@Entity('genres')
export class Genre {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 80, unique: true })
  name: string;

  @ManyToOne(() => Genre, (genre) => genre.children, { nullable: true })
  parent: Genre | null;

  @OneToMany(() => Genre, (genre) => genre.parent)
  children: Genre[];
}
