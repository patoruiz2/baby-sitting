import type { BaseLocal } from "../../../platform/base-local";
import type { ContextoRutina, FilasRutina, RepositorioRutina } from "./repositorio-rutina";

export function crearRepositorioRutinaDexie(base: BaseLocal): RepositorioRutina {
  return {
    async contexto(): Promise<ContextoRutina | null> {
      const sync = await base.sync.get("actual");
      if (!sync || sync.clave !== "actual") return null;
      const [hogares, bebes] = await Promise.all([base.hogares.toArray(), base.bebes.toArray()]);
      const hogar = hogares.find((h) => !h.eliminado_en);
      const bebe = bebes.find((b) => b.hogar_id === hogar?.id && !b.eliminado_en);
      if (!hogar || !bebe) return null;
      return {
        hogarId: hogar.id,
        bebeId: bebe.id,
        usuarioId: sync.usuarioId,
        zonaHoraria: hogar.zona_horaria,
      };
    },

    rutinas: () => base.rutinas.toArray(),
    pasosPlantilla: () => base.pasos_plantilla.toArray(),
    marcadores: () => base.marcadores_dia.toArray(),
    pasosDia: () => base.pasos_dia.toArray(),

    async escribir(filas: FilasRutina, mutaciones, fecha) {
      await base.transaction(
        "rw",
        [
          base.rutinas,
          base.pasos_plantilla,
          base.marcadores_dia,
          base.pasos_dia,
          base.outbox,
        ],
        async () => {
          if (filas.rutinas?.length) await base.rutinas.bulkPut(filas.rutinas);
          if (filas.pasos_plantilla?.length) {
            await base.pasos_plantilla.bulkPut(filas.pasos_plantilla);
          }
          if (filas.marcadores_dia?.length) {
            await base.marcadores_dia.bulkPut(filas.marcadores_dia);
          }
          if (filas.pasos_dia?.length) await base.pasos_dia.bulkPut(filas.pasos_dia);
          await base.outbox.bulkPut(
            mutaciones.map((mutacion) => ({
              id: mutacion.id,
              mutacion,
              estado: "pendiente" as const,
              intentos: 0,
              fecha,
            })),
          );
        },
      );
    },
  };
}