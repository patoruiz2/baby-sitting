import {
  crearModuloHogar,
  crearRepositorioHogarDexie,
  type DependenciasHogar,
} from "../features/hogar";
import { BaseLocal } from "../platform/base-local";

export function crearServicios({
  nombreBase,
  ...deps
}: Omit<DependenciasHogar, "repositorio"> & { nombreBase?: string }) {
  const base = new BaseLocal(nombreBase);
  return {
    hogar: crearModuloHogar({ ...deps, repositorio: crearRepositorioHogarDexie(base) }),
  };
}

export type Servicios = ReturnType<typeof crearServicios>;
