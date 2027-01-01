import type { FilaEvento, Mutacion } from "../../../platform/servidor";
import type { ContextoLocal, RepositorioEventos } from "./repositorio-eventos";

export interface RepositorioEventosMemoria extends RepositorioEventos {
  /** Inspección para pruebas: filas locales, mutaciones encoladas y contexto. */
  filas(): FilaEvento[];
  encoladas(): Mutacion[];
}

/** Repositorio en memoria para las pruebas de aplicación (seam principal). */
export function crearRepositorioEventosEnMemoria(
  contextoInicial: ContextoLocal | null = null,
): RepositorioEventosMemoria {
  let contexto = contextoInicial;
  const filas = new Map<string, FilaEvento>();
  const encoladas: Mutacion[] = [];
  return {
    contexto: async () => contexto,
    listar: async () =>
      [...filas.values()].sort((a, b) => a.ocurrido_en.localeCompare(b.ocurrido_en)),
    async escribir(nuevas, mutaciones) {
      for (const fila of nuevas) filas.set(fila.id, fila);
      encoladas.push(...mutaciones);
    },
    filas: () => [...filas.values()],
    encoladas: () => [...encoladas],
  };
}