import type { BaseLocal } from "../../../platform/base-local";
import type { Bebe, Cuidador, RepositorioHogar } from "./repositorio-hogar";

interface FilaHogarLocal {
  id: string;
  zonaHoraria: string;
  cuidadorId: string;
}

export function crearRepositorioHogarDexie(base: BaseLocal): RepositorioHogar {
  const hogares = base.table<FilaHogarLocal, string>("hogares");
  const cuidadores = base.table<Cuidador & { hogarId: string }, string>("cuidadores");
  const bebes = base.table<Bebe & { hogarId: string }, string>("bebes");
  const tablas = [hogares, cuidadores, bebes];

  return {
    leerHogar: () =>
      base.transaction("r", tablas, async () => {
        const hogar = await hogares.toCollection().first();
        if (!hogar) return null;
        const lista = (await cuidadores.where("hogarId").equals(hogar.id).toArray()).map(
          ({ id, nombre, rol }) => ({ id, nombre, rol }),
        );
        const cuidador = lista.find((c) => c.id === hogar.cuidadorId);
        const bebe = await bebes.where("hogarId").equals(hogar.id).first();
        if (!cuidador || !bebe) return null;
        return {
          id: hogar.id,
          zonaHoraria: hogar.zonaHoraria,
          cuidador,
          cuidadores: lista,
          bebe: { id: bebe.id, nombre: bebe.nombre, fechaNacimiento: bebe.fechaNacimiento },
        };
      }),

    guardarHogar: (hogar) =>
      base.transaction("rw", tablas, async () => {
        await Promise.all(tablas.map((t) => t.clear()));
        await hogares.put({
          id: hogar.id,
          zonaHoraria: hogar.zonaHoraria,
          cuidadorId: hogar.cuidador.id,
        });
        await cuidadores.bulkPut(hogar.cuidadores.map((c) => ({ ...c, hogarId: hogar.id })));
        await bebes.put({ ...hogar.bebe, hogarId: hogar.id });
      }),
  };
}
