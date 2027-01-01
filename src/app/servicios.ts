import { crearModuloEventos, crearRepositorioEventosDexie } from "../features/eventos";
import {
  crearModuloHogar,
  crearRepositorioHogarDexie,
  type DependenciasHogar,
} from "../features/hogar";
import { BaseLocal } from "../platform/base-local";
import { crearMotorSincronizacion } from "../platform/sincronizacion";

export function crearServicios({
  nombreBase,
  ...deps
}: Omit<DependenciasHogar, "repositorio"> & { nombreBase?: string }) {
  const base = new BaseLocal(nombreBase);
  // El sync de eventos usa su propio cursor; el motor se dispara al escribir.
  const motor = crearMotorSincronizacion({
    base,
    servidor: deps.servidor,
    reloj: deps.reloj,
  });
  return {
    hogar: crearModuloHogar({ ...deps, repositorio: crearRepositorioHogarDexie(base) }),
    eventos: crearModuloEventos({
      repositorio: crearRepositorioEventosDexie(base),
      reloj: deps.reloj,
      generarId: deps.generarId,
      alEscribir: () => void motor.sincronizar(),
    }),
    motor,
    reloj: deps.reloj,
  };
}

export type Servicios = ReturnType<typeof crearServicios>;