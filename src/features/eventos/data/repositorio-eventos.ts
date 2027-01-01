import type { FilaEvento, Mutacion } from "../../../platform/servidor";

/** Contexto local necesario para escribir eventos en la réplica. */
export interface ContextoLocal {
  hogarId: string;
  bebeId: string;
  usuarioId: string;
  zonaHoraria: string;
}

export interface RepositorioEventos {
  /** Hogar, bebé y cuidador de la réplica local; null si aún no hay hogar abierto. */
  contexto(): Promise<ContextoLocal | null>;
  /** Todos los eventos locales (incluye provisionales y anulados), en orden de `ocurrido_en`. */
  listar(): Promise<FilaEvento[]>;
  /**
   * Aplica filas nuevas o actualizadas y encola sus mutaciones en el outbox,
   * de forma atómica: escribir sin red deja la intención lista para el sync.
   */
  escribir(filas: FilaEvento[], mutaciones: Mutacion[], fecha: string): Promise<void>;
}