import type {
  FilaMarcadorDia,
  FilaPasoDia,
  FilaPasoPlantilla,
  FilaRutina,
  Mutacion,
} from "../../../platform/servidor";

/** Contexto local necesario para escribir rutina en la réplica. */
export interface ContextoRutina {
  hogarId: string;
  bebeId: string;
  usuarioId: string;
  zonaHoraria: string;
}

/** Filas de rutina a aplicar localmente en una escritura. */
export interface FilasRutina {
  rutinas?: FilaRutina[];
  pasos_plantilla?: FilaPasoPlantilla[];
  marcadores_dia?: FilaMarcadorDia[];
  pasos_dia?: FilaPasoDia[];
}

export interface RepositorioRutina {
  /** Hogar, bebé y cuidador de la réplica local; null si aún no hay hogar abierto. */
  contexto(): Promise<ContextoRutina | null>;
  rutinas(): Promise<FilaRutina[]>;
  pasosPlantilla(): Promise<FilaPasoPlantilla[]>;
  /** Marcadores de fecha abierta, en orden `(hogar, bebé, fecha)`. */
  marcadores(): Promise<FilaMarcadorDia[]>;
  pasosDia(): Promise<FilaPasoDia[]>;
  /**
   * Aplica filas nuevas o actualizadas y encola sus mutaciones en el outbox,
   * de forma atómica: escribir sin red deja la intención lista para el sync.
   */
  escribir(filas: FilasRutina, mutaciones: Mutacion[], fecha: string): Promise<void>;
}