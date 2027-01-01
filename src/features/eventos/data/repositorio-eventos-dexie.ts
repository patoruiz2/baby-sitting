import type { BaseLocal } from "../../../platform/base-local";
import type { ContextoLocal, RepositorioEventos } from "./repositorio-eventos";

export function crearRepositorioEventosDexie(base: BaseLocal): RepositorioEventos {
  return {
    async contexto(): Promise<ContextoLocal | null> {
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

    listar: () => base.eventos.orderBy("ocurrido_en").toArray(),

    async escribir(filas, mutaciones, fecha) {
      await base.transaction("rw", [base.eventos, base.outbox], async () => {
        await base.eventos.bulkPut(filas);
        await base.outbox.bulkPut(
          mutaciones.map((mutacion) => ({
            id: mutacion.id,
            mutacion,
            estado: "pendiente" as const,
            intentos: 0,
            fecha,
          })),
        );
      });
    },
  };
}