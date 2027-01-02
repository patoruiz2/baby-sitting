import Dexie from "dexie";
import type {
  FilaBebe,
  FilaEvento,
  FilaHogar,
  FilaMarcadorDia,
  FilaMembresia,
  FilaPasoDia,
  FilaPasoPlantilla,
  FilaRutina,
  Mutacion,
} from "./servidor";

export interface EstadoSync {
  clave: "actual";
  usuarioId: string;
  cursor: number;
}

/** Cursor del pull incremental de eventos, independiente del del hogar. */
export interface CursorEventos {
  clave: "eventos";
  cursor: number;
}

/** Fila del outbox: una intención tipada pendiente de viajar al servidor. */
export interface FilaOutbox {
  /** Id de mutación, estable entre reintentos. */
  id: string;
  mutacion: Mutacion;
  estado: "pendiente" | "enviada" | "rechazada";
  intentos: number;
  /** Fecha ISO de cuando se encoló la intención. */
  fecha: string;
  motivo?: string;
}

/** Réplica local del hogar en IndexedDB, con las filas canónicas. Solo los repositorios la usan. */
export class BaseLocal extends Dexie {
  hogares!: Dexie.Table<FilaHogar, string>;
  membresias!: Dexie.Table<FilaMembresia, string>;
  bebes!: Dexie.Table<FilaBebe, string>;
  eventos!: Dexie.Table<FilaEvento, string>;
  rutinas!: Dexie.Table<FilaRutina, string>;
  pasos_plantilla!: Dexie.Table<FilaPasoPlantilla, string>;
  /** Clave compuesta `(hogar_id, bebe_id, fecha)`: un marcador por fecha abierta. */
  marcadores_dia!: Dexie.Table<FilaMarcadorDia, [string, string, string]>;
  pasos_dia!: Dexie.Table<FilaPasoDia, string>;
  outbox!: Dexie.Table<FilaOutbox, string>;
  sync!: Dexie.Table<EstadoSync | CursorEventos, string>;

  constructor(nombre = "cuidado-bebe") {
    super(nombre);
    this.version(1).stores({
      hogares: "id",
      membresias: "id, hogar_id",
      bebes: "id, hogar_id",
      sync: "clave",
    });
    this.version(2).stores({
      eventos: "id, hogar_id, bebe_id, tipo, ocurrido_en",
      outbox: "id, estado, fecha",
    });
    this.version(3).stores({
      // Rutina (ticket-05): plantillas, pasos del día materializados y
      // marcadores de fecha abierta. `pasos_dia` indexa `evento_id` para el
      // desvinculo al anular/corregir y la unicidad lógica de vínculo.
      rutinas: "id, hogar_id, bebe_id",
      pasos_plantilla: "id, rutina_id, hogar_id, bebe_id",
      marcadores_dia: "[hogar_id+bebe_id+fecha]",
      pasos_dia: "id, [hogar_id+bebe_id+fecha], clave_origen, evento_id",
    });
  }
}