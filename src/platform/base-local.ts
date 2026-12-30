import Dexie from "dexie";
import type { FilaBebe, FilaHogar, FilaMembresia } from "./servidor";

export interface EstadoSync {
  clave: "actual";
  usuarioId: string;
  cursor: number;
}

/** Réplica local del hogar en IndexedDB, con las filas canónicas. Solo los repositorios la usan. */
export class BaseLocal extends Dexie {
  hogares!: Dexie.Table<FilaHogar, string>;
  membresias!: Dexie.Table<FilaMembresia, string>;
  bebes!: Dexie.Table<FilaBebe, string>;
  sync!: Dexie.Table<EstadoSync, string>;

  constructor(nombre = "cuidado-bebe") {
    super(nombre);
    this.version(1).stores({
      hogares: "id",
      membresias: "id, hogar_id",
      bebes: "id, hogar_id",
      sync: "clave",
    });
  }
}
