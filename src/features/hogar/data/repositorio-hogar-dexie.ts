import type { BaseLocal } from "../../../platform/base-local";
import { exigirHogar, hogarDeReplica, type RepositorioHogar } from "./repositorio-hogar";

export function crearRepositorioHogarDexie(base: BaseLocal): RepositorioHogar {
  const tablas = [base.hogares, base.membresias, base.bebes, base.sync];

  return {
    leerHogar: () =>
      base.transaction("r", tablas, async () => {
        const sync = await base.sync.get("actual");
        if (!sync) return null;
        const [hogares, membresias, bebes] = await Promise.all([
          base.hogares.toArray(),
          base.membresias.toArray(),
          base.bebes.toArray(),
        ]);
        return hogarDeReplica({ cursor: sync.cursor, hogares, membresias, bebes }, sync.usuarioId);
      }),

    async guardarReplica(replica, usuarioId) {
      const hogar = exigirHogar(replica, usuarioId);
      await base.transaction("rw", tablas, async () => {
        await Promise.all(tablas.map((t) => t.clear()));
        await base.hogares.bulkPut(replica.hogares);
        await base.membresias.bulkPut(replica.membresias);
        await base.bebes.bulkPut(replica.bebes);
        await base.sync.put({ clave: "actual", usuarioId, cursor: replica.cursor });
      });
      return hogar;
    },
  };
}
