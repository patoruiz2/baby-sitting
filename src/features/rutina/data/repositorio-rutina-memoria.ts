import type {
  FilaMarcadorDia,
  FilaPasoDia,
  FilaPasoPlantilla,
  FilaRutina,
  Mutacion,
} from "../../../platform/servidor";
import type { ContextoRutina, FilasRutina, RepositorioRutina } from "./repositorio-rutina";

export interface RepositorioRutinaMemoria extends RepositorioRutina {
  /** Inspección para pruebas: filas por tabla y mutaciones encoladas. */
  filas(): {
    rutinas: FilaRutina[];
    pasos_plantilla: FilaPasoPlantilla[];
    marcadores_dia: FilaMarcadorDia[];
    pasos_dia: FilaPasoDia[];
  };
  encoladas(): Mutacion[];
  /** Siembra directa para armar estados iniciales de las pruebas. */
  sembrar(filas: FilasRutina): void;
}

/** Repositorio en memoria para las pruebas de aplicación (seam principal). */
export function crearRepositorioRutinaEnMemoria(
  contextoInicial: ContextoRutina | null = null,
): RepositorioRutinaMemoria {
  let contexto = contextoInicial;
  const rutinas = new Map<string, FilaRutina>();
  const pasosPlantilla = new Map<string, FilaPasoPlantilla>();
  const marcadores = new Map<string, FilaMarcadorDia>();
  const pasosDia = new Map<string, FilaPasoDia>();
  const encoladas: Mutacion[] = [];
  const claveMarcador = (m: FilaMarcadorDia) => `${m.hogar_id}|${m.bebe_id}|${m.fecha}`;

  return {
    contexto: async () => contexto,
    rutinas: async () => [...rutinas.values()],
    pasosPlantilla: async () => [...pasosPlantilla.values()],
    marcadores: async () => [...marcadores.values()],
    pasosDia: async () => [...pasosDia.values()],
    async escribir(filas: FilasRutina, mutaciones) {
      for (const fila of filas.rutinas ?? []) rutinas.set(fila.id, fila);
      for (const fila of filas.pasos_plantilla ?? []) {
        pasosPlantilla.set(fila.id, fila);
      }
      for (const fila of filas.marcadores_dia ?? []) {
        marcadores.set(claveMarcador(fila), fila);
      }
      for (const fila of filas.pasos_dia ?? []) pasosDia.set(fila.id, fila);
      encoladas.push(...mutaciones);
    },
    filas: () => ({
      rutinas: [...rutinas.values()],
      pasos_plantilla: [...pasosPlantilla.values()],
      marcadores_dia: [...marcadores.values()],
      pasos_dia: [...pasosDia.values()],
    }),
    encoladas: () => [...encoladas],
    sembrar(filas: FilasRutina) {
      for (const fila of filas.rutinas ?? []) rutinas.set(fila.id, fila);
      for (const fila of filas.pasos_plantilla ?? []) {
        pasosPlantilla.set(fila.id, fila);
      }
      for (const fila of filas.marcadores_dia ?? []) {
        marcadores.set(claveMarcador(fila), fila);
      }
      for (const fila of filas.pasos_dia ?? []) pasosDia.set(fila.id, fila);
    },
  };
}