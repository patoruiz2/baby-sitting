import type { GenerarId } from "../../../platform/ids";
import type { Reloj } from "../../../platform/reloj";
import type {
  ContenidoBiberon,
  ContenidoPanal,
  DatosEvento,
  FilaEvento,
  LadoPecho,
  LugarSueño,
  Mutacion,
  TipoEvento,
  SubtipoToma,
} from "../../../platform/servidor";
import { momentoLocal } from "../../../shared/lib/tiempo";
import type { ContextoLocal, RepositorioEventos } from "../data/repositorio-eventos";
import { truncarAMinuto, validarHora } from "./validacion";

/** Última configuración usada para el registro rápido de cada tipo. */
export type ConfiguracionToma =
  | { subtipo: "pecho"; lado: LadoPecho }
  | { subtipo: "biberón"; volumen_ml: number; contenido: ContenidoBiberon };
export type ConfiguracionPanal = { contenido: ContenidoPanal };

/** Resultado de una acción de registro, para el aviso con "Deshacer". */
export interface Registrado {
  evento: FilaEvento;
  /** true si la acción cerró un sueño abierto ("se despertó"). */
  fueCierre: boolean;
}

export interface EstadoHoy {
  /** Sueño en curso (abierto), si lo hay. */
  durmiendo: FilaEvento | null;
  ultimaToma: FilaEvento | null;
  ultimoPanal: FilaEvento | null;
  /** Minutos de sueño empezados hoy; los abiertos cuentan hasta ahora. */
  minutosSuenoHoy: number;
  /** Eventos de hoy (no anulados), en orden ascendente de hora. */
  eventosHoy: FilaEvento[];
}

/** Hora explícita opcional: el registro rápido siempre usa la actual. */
export interface OpcionesRegistro {
  ocurridoEn?: Date;
}

export interface DependenciasEventos {
  repositorio: RepositorioEventos;
  reloj: Reloj;
  generarId: GenerarId;
  /** Tras una escritura local: se dispara el sync sin bloquear la UI. */
  alEscribir?: () => void;
}

type DatosSueño = { lugar?: LugarSueño; fin_estimado: boolean };

export function crearModuloEventos(deps: DependenciasEventos) {
  const { repositorio, reloj, generarId } = deps;
  const observadores = new Set<() => void>();

  const notificar = () => {
    for (const fn of observadores) fn();
  };

  function ahora(): Date {
    return reloj.ahora();
  }

  async function contextoObligatorio(): Promise<ContextoLocal> {
    const contexto = await repositorio.contexto();
    if (!contexto) throw new Error("No hay un hogar abierto en este dispositivo.");
    return contexto;
  }

  async function escribirYNotificar(filas: FilaEvento[], mutaciones: Mutacion[]) {
    await repositorio.escribir(filas, mutaciones, reloj.ahora().toISOString());
    notificar();
    deps.alEscribir?.();
  }

  function nuevaFila(
    contexto: ContextoLocal,
    instante: Date,
    campos: { tipo: TipoEvento; subtipo: SubtipoToma | null; datos: DatosEvento },
  ): FilaEvento {
    const iso = instante.toISOString();
    return {
      id: generarId(),
      hogar_id: contexto.hogarId,
      bebe_id: contexto.bebeId,
      ...campos,
      ocurrido_en: iso,
      termina_en: null,
      nota: null,
      registrado_por: contexto.usuarioId,
      editado_en: null,
      editado_por: null,
      anulado_en: null,
      anulado_por: null,
      creado_en: iso,
      actualizado_en: iso,
      // Provisional: el servidor fija la secuencia al aceptarla.
      secuencia: 0,
    };
  }

  function crearEvento(
    contexto: ContextoLocal,
    instante: Date,
    campos: { tipo: TipoEvento; subtipo: SubtipoToma | null; datos: DatosEvento },
  ): { evento: FilaEvento; mutaciones: Mutacion[] } {
    const evento = nuevaFila(contexto, instante, campos);
    const mutacion: Mutacion = {
      id: generarId(),
      tipo: "crear_evento",
      hogar_id: contexto.hogarId,
      evento,
    };
    return { evento, mutaciones: [mutacion] };
  }

  /** El sueño abierto más reciente, si lo hay (a lo sumo uno por bebé). */
  function suenoAbierto(eventos: FilaEvento[]): FilaEvento | null {
    const abiertos = eventos.filter(
      (e) => e.tipo === "sueño" && e.termina_en === null && e.anulado_en === null,
    );
    return abiertos.length > 0 ? abiertos[abiertos.length - 1]! : null;
  }

  function ultimoDe(eventos: FilaEvento[], tipo: TipoEvento): FilaEvento | null {
    const delTipo = eventos.filter((e) => e.tipo === tipo && e.anulado_en === null);
    return delTipo.length > 0 ? delTipo[delTipo.length - 1]! : null;
  }

  function configuracionDeToma(fila: FilaEvento): ConfiguracionToma {
    if (fila.subtipo === "pecho") {
      return { subtipo: "pecho", lado: (fila.datos as { lado: LadoPecho }).lado };
    }
    const { volumen_ml, contenido } = fila.datos as {
      volumen_ml: number;
      contenido: ContenidoBiberon;
    };
    return { subtipo: "biberón", volumen_ml, contenido };
  }

  return {
    ahora,

    /** Estado de "Hoy": héroe, fichas y línea cronológica del día en la zona del hogar. */
    async estadoHoy(): Promise<EstadoHoy> {
      const vacio: EstadoHoy = {
        durmiendo: null,
        ultimaToma: null,
        ultimoPanal: null,
        minutosSuenoHoy: 0,
        eventosHoy: [],
      };
      const contexto = await repositorio.contexto();
      if (!contexto) return vacio;
      const activos = (await repositorio.listar()).filter((e) => e.anulado_en === null);
      const instante = reloj.ahora();
      const fechaHoy = momentoLocal(instante, contexto.zonaHoraria).fecha;
      const enLaZona = (iso: string) =>
        momentoLocal(new Date(iso), contexto.zonaHoraria).fecha === fechaHoy;
      const deHoy = activos.filter((e) => enLaZona(e.ocurrido_en));
      const minutosSuenoHoy = deHoy
        .filter((e) => e.tipo === "sueño")
        .reduce((total, e) => {
          const fin = e.termina_en ? new Date(e.termina_en).getTime() : instante.getTime();
          return total + Math.max(0, Math.round((fin - new Date(e.ocurrido_en).getTime()) / 60_000));
        }, 0);
      return {
        durmiendo: suenoAbierto(activos),
        ultimaToma: ultimoDe(deHoy, "toma"),
        ultimoPanal: ultimoDe(deHoy, "pañal"),
        minutosSuenoHoy,
        eventosHoy: deHoy,
      };
    },

    /** Última configuración usada por tipo; undefined si no hay antecedente. */
    async ultimaConfiguracion(): Promise<{
      toma?: ConfiguracionToma;
      panal?: ConfiguracionPanal;
    }> {
      const activos = (await repositorio.listar()).filter((e) => e.anulado_en === null);
      const ultimaToma = ultimoDe(activos, "toma");
      const ultimoPanal = ultimoDe(activos, "pañal");
      return {
        toma: ultimaToma ? configuracionDeToma(ultimaToma) : undefined,
        panal: ultimoPanal
          ? { contenido: (ultimoPanal.datos as { contenido: ContenidoPanal }).contenido }
          : undefined,
      };
    },

    async registrarToma(
      config: ConfiguracionToma,
      opciones: OpcionesRegistro = {},
    ): Promise<Registrado> {
      const contexto = await contextoObligatorio();
      const instante = opciones.ocurridoEn ?? reloj.ahora();
      validarHora(instante, reloj.ahora());
      const { evento, mutaciones } = crearEvento(contexto, truncarAMinuto(instante), {
        tipo: "toma",
        subtipo: config.subtipo,
        datos:
          config.subtipo === "pecho"
            ? { lado: config.lado }
            : { volumen_ml: config.volumen_ml, contenido: config.contenido },
      });
      await escribirYNotificar([evento], mutaciones);
      return { evento, fueCierre: false };
    },

    async registrarPanal(
      config: ConfiguracionPanal,
      opciones: OpcionesRegistro = {},
    ): Promise<Registrado> {
      const contexto = await contextoObligatorio();
      const instante = opciones.ocurridoEn ?? reloj.ahora();
      validarHora(instante, reloj.ahora());
      const { evento, mutaciones } = crearEvento(contexto, truncarAMinuto(instante), {
        tipo: "pañal",
        subtipo: null,
        datos: { contenido: config.contenido },
      });
      await escribirYNotificar([evento], mutaciones);
      return { evento, fueCierre: false };
    },

    /** Sueño alterna: inicia si no hay abierto y lo cierra si lo hay. */
    async alternarSueno(opciones: OpcionesRegistro = {}): Promise<Registrado> {
      const contexto = await contextoObligatorio();
      const instanteReloj = opciones.ocurridoEn ?? reloj.ahora();
      validarHora(instanteReloj, reloj.ahora());
      const instante = truncarAMinuto(instanteReloj);
      const abierto = suenoAbierto(await repositorio.listar());
      if (abierto) {
        // "Se despertó": fin observado, no estimado.
        const cerrada: FilaEvento = {
          ...abierto,
          termina_en: instante.toISOString(),
          datos: { ...(abierto.datos as DatosSueño), fin_estimado: false },
          actualizado_en: instante.toISOString(),
        };
        const mutacion: Mutacion = {
          id: generarId(),
          tipo: "cerrar_sueno",
          hogar_id: contexto.hogarId,
          evento_id: abierto.id,
          termina_en: cerrada.termina_en!,
          fin_estimado: false,
        };
        await escribirYNotificar([cerrada], [mutacion]);
        return { evento: cerrada, fueCierre: true };
      }
      const { evento, mutaciones } = crearEvento(contexto, instante, {
        tipo: "sueño",
        subtipo: null,
        datos: { fin_estimado: false },
      });
      await escribirYNotificar([evento], mutaciones);
      return { evento, fueCierre: false };
    },

    /**
     * Deshace la última acción de registro rápido: anula el evento creado con
     * tombstone y revierte sus efectos automáticos (reabre el sueño que había
     * cerrado). El desvinculo con pasos del día es no-op hasta la rutina.
     */
    async deshacer(registro: Registrado): Promise<void> {
      const contexto = await contextoObligatorio();
      const iso = reloj.ahora().toISOString();
      const filas = await repositorio.listar();
      const actualizaciones: FilaEvento[] = [];
      const mutaciones: Mutacion[] = [];

      if (registro.fueCierre) {
        // Deshacer "se despertó": el sueño vuelve a quedar abierto, salvo que
        // ya haya otro sueño en curso (invariantes: un solo sueño abierto).
        const cerrado = filas.find((e) => e.id === registro.evento.id);
        if (!cerrado || cerrado.anulado_en !== null || suenoAbierto(filas)) return;
        actualizaciones.push({
          ...cerrado,
          termina_en: null,
          datos: { ...(cerrado.datos as DatosSueño), fin_estimado: false },
          actualizado_en: iso,
        });
        mutaciones.push({
          id: generarId(),
          tipo: "reabrir_sueno",
          hogar_id: contexto.hogarId,
          evento_id: cerrado.id,
        });
      } else {
        const evento = filas.find((e) => e.id === registro.evento.id);
        if (!evento || evento.anulado_en !== null) return;
        actualizaciones.push({
          ...evento,
          anulado_en: iso,
          anulado_por: contexto.usuarioId,
          actualizado_en: iso,
        });
        mutaciones.push({
          id: generarId(),
          tipo: "anular_evento",
          hogar_id: contexto.hogarId,
          evento_id: evento.id,
          anulado_en: iso,
          anulado_por: contexto.usuarioId,
        });
        // Si este sueño cerró a otro al iniciarse (fin estimado a su hora),
        // el deshacer lo vuelve a abrir limpiando el fin estimado.
        if (evento.tipo === "sueño") {
          const previo = filas.find(
            (e) =>
              e.tipo === "sueño" &&
              e.anulado_en === null &&
              e.termina_en === evento.ocurrido_en &&
              (e.datos as DatosSueño).fin_estimado === true,
          );
          if (previo) {
            actualizaciones.push({
              ...previo,
              termina_en: null,
              datos: { ...(previo.datos as DatosSueño), fin_estimado: false },
              actualizado_en: iso,
            });
            mutaciones.push({
              id: generarId(),
              tipo: "reabrir_sueno",
              hogar_id: contexto.hogarId,
              evento_id: previo.id,
            });
          }
        }
        // Ticket 05 (rutina): desvincular el paso del día queda como no-op.
      }

      await escribirYNotificar(actualizaciones, mutaciones);
    },

    /** Se suscribe a los cambios locales para recargar la vista. */
    observarCambios(fn: () => void): () => void {
      observadores.add(fn);
      return () => {
        observadores.delete(fn);
      };
    },
  };
}

export type ModuloEventos = ReturnType<typeof crearModuloEventos>;