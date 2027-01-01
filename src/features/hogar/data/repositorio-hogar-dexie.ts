import type { BaseLocal } from "../../../platform/base-local";
import { exigirHogar, hogarDeReplica, type RepositorioHogar } from "./repositorio-hogar";

export function crearRepositorioHogarDexie(base: BaseLocal): RepositorioHogar {
  const tablas = [base.hogares, base.membresias, base.bebes];

  return {
    leerHogar: () =>
      base.transaction("r", [...tablas, base.sync], async () => {
        const sync = await base.sync.get("actual");
        if (!sync || sync.clave !== "actual") return null;
        const [hogares, membresias, bebes] = await Promise.all([
          base.hogares.toArray(),
          base.membresias.toArray(),
          base.bebes.toArray(),
        ]);
        return hogarDeReplica({ cursor: sync.cursor, hogares, membresias, bebes }, sync.usuarioId);
      }),

    async guardarReplica(replica, usuarioId) {
      const hogar = exigirHogar(replica, usuarioId);
      await base.transaction("rw", [...tablas, base.sync], async () => {
        await Promise.all(tablas.map((t) => t.clear()));
        // Solo se reemplaza la fila del hogar: el cursor de eventos es propio del sync.
        await base.sync.delete("actual");
        await base.hogares.bulkPut(replica.hogares);
        await base.membresias.bulkPut(replica.membresias);
        await base.bebes.bulkPut(replica.bebes);
        await base.sync.put({ clave: "actual", usuarioId, cursor: replica.cursor });
      });
      return hogar;
    },
  };
}
