import Dexie from "dexie";

/** Réplica local del hogar en IndexedDB. Solo los repositorios la usan. */
export function abrirBaseLocal(nombre = "cuidado-bebe"): BaseLocal {
  const base = new Dexie(nombre);
  base.version(1).stores({
    hogares: "id",
    cuidadores: "id, hogarId",
    bebes: "id, hogarId",
  });
  return base;
}

export type BaseLocal = Dexie;
