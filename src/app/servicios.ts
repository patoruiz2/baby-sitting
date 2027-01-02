import {
  crearModuloEventos,
  crearRepositorioEventosDexie,
  type PuenteRutina,
} from "../features/eventos";
import {
  crearModuloHogar,
  crearRepositorioHogarDexie,
  type DependenciasHogar,
} from "../features/hogar";
import {
  crearModuloRutina,
  crearRepositorioRutinaDexie,
  type ModuloRutina,
} from "../features/rutina";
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
  const repositorioEventos = crearRepositorioEventosDexie(base);
  // Eventos y rutina se referencian mutuamente (eventos → puente → rutina;
  // rutina → lector de eventos). El composition root resuelve el ciclo con un
  // cierre ligado tarde: el puente se construye ahora y el módulo llega después.
  let moduloRutina: ModuloRutina;
  const puenteRutina: PuenteRutina = {
    emparejarEvento: (evento) => moduloRutina.emparejarEvento(evento),
    desvincularPorEvento: (eventoId) => moduloRutina.desvincularPorEvento(eventoId),
    reemparejarPorCorreccion: (evento, nuevaHora) =>
      moduloRutina.reemparejarPorCorreccion(evento, nuevaHora),
  };
  const eventos = crearModuloEventos({
    repositorio: repositorioEventos,
    reloj: deps.reloj,
    generarId: deps.generarId,
    alEscribir: () => void motor.sincronizar(),
    rutina: puenteRutina,
  });
  // El lector de eventos de la rutina es el mismo repositorio de la réplica.
  moduloRutina = crearModuloRutina({
    repositorio: crearRepositorioRutinaDexie(base),
    reloj: deps.reloj,
    generarId: deps.generarId,
    eventos: repositorioEventos,
    alEscribir: () => void motor.sincronizar(),
  });
  return {
    hogar: crearModuloHogar({ ...deps, repositorio: crearRepositorioHogarDexie(base) }),
    eventos,
    rutina: moduloRutina,
    motor,
    reloj: deps.reloj,
  };
}

export type Servicios = ReturnType<typeof crearServicios>;