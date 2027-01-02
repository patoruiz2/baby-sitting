import type { GenerarId } from "../../../platform/ids";
import type { Reloj } from "../../../platform/reloj";
import type {
  CategoriaNota,
  ContenidoBiberon,
  ContenidoPanal,
  DatosEvento,
  FilaEvento,
  IntensidadSintoma,
  LadoPecho,
  LugarSueño,
  MetodoTemperatura,
  Mutacion,
  SubtipoEvento,
  TipoEvento,
  UnidadDosis,
} from "../../../platform/servidor";
import { momentoLocal } from "../../../shared/lib/tiempo";
import type { ContextoLocal, RepositorioEventos } from "../data/repositorio-eventos";
import type { PuenteRutina } from "./puente-rutina";
import {
  ErrorEvento,
  truncarAMinuto,
  validarHora,
  validarNota,
} from "./validacion";

/** Última configuración usada para el registro rápido de cada tipo. */
export type ConfiguracionToma =
  | { subtipo: "pecho"; lado: LadoPecho }
  | { subtipo: "biberón"; volumen_ml: number; contenido: ContenidoBiberon };
export type ConfiguracionPanal = { contenido: ContenidoPanal };

/** Configuración de un registro de Salud según el subtipo elegido. */
export type ConfiguracionSalud =
  | { subtipo: "medicación"; nombre: string; dosis: number; unidad: UnidadDosis; via?: string }
  | { subtipo: "temperatura"; valor_c: number; metodo?: MetodoTemperatura }
  | { subtipo: "síntoma"; descripcion: string; intensidad?: IntensidadSintoma };

/** Crecimiento: al menos uno de los tres valores, con un decimal cada uno. */
export type ConfiguracionCrecimiento = {
  peso_kg?: number;
  talla_cm?: number;
  perimetro_cm?: number;
};

/** Nota: texto ≤ 250 y categoría del catálogo cerrado. */
export type ConfiguracionNota = { texto: string; categoria: CategoriaNota };

/** Parche de corrección en el lugar: solo los campos que cambian.
 * Nunca incluye id, tipo, subtipo, registrado_por ni creado_en (inmutables). */
export interface ParcheCorreccion {
  ocurridoEn?: Date;
  terminaEn?: Date | null;
  datos?: Partial<DatosEvento>;
  nota?: string | null;
}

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
  /** Nota libre opcional (hasta 250); no aplica a las Nota, cuyo texto vive en `datos`. */
  nota?: string | null;
}

export interface DependenciasEventos {
  repositorio: RepositorioEventos;
  reloj: Reloj;
  generarId: GenerarId;
  /** Tras una escritura local: se dispara el sync sin bloquear la UI. */
  alEscribir?: () => void;
  /**
   * Puente con la rutina (ticket-05, D2): emparejamiento automático al crear,
   * desvinculación al anular/deshacer y reemparejamiento al corregir la hora.
   * Opcional: sin rutina inyectada, los eventos funcionan solos.
   */
  rutina?: PuenteRutina;
}

type DatosSueño = { lugar?: LugarSueño; fin_estimado: boolean };

/** Datos canónicos de Salud según el subtipo; los opcionales ausentes no entran. */
function datosDeSalud(config: ConfiguracionSalud): DatosEvento {
  switch (config.subtipo) {
    case "medicación":
      return {
        nombre: config.nombre,
        dosis: config.dosis,
        unidad: config.unidad,
        ...(config.via !== undefined ? { via: config.via } : {}),
      };
    case "temperatura":
      return {
        valor_c: config.valor_c,
        ...(config.metodo !== undefined ? { metodo: config.metodo } : {}),
      };
    case "síntoma":
      return {
        descripcion: config.descripcion,
        ...(config.intensidad !== undefined ? { intensidad: config.intensidad } : {}),
      };
  }
}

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

  /**
   * Escritura de un evento nuevo: guarda y, si hay puente con la rutina
   * (ticket-05), le pasa el evento para el emparejamiento automático (D8).
   * El puente nunca escribe eventos: solo enlaza pasos del día.
   */
  async function escribirNuevoEvento(evento: FilaEvento, mutaciones: Mutacion[]) {
    await escribirYNotificar([evento], mutaciones);
    await deps.rutina?.emparejarEvento(evento);
  }

  function nuevaFila(
    contexto: ContextoLocal,
    instante: Date,
    campos: { tipo: TipoEvento; subtipo: SubtipoEvento; datos: DatosEvento; nota?: string | null },
  ): FilaEvento {
    const iso = instante.toISOString();
    return {
      id: generarId(),
      hogar_id: contexto.hogarId,
      bebe_id: contexto.bebeId,
      tipo: campos.tipo,
      subtipo: campos.subtipo,
      datos: campos.datos,
      ocurrido_en: iso,
      termina_en: null,
      nota: campos.nota ?? null,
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
    campos: { tipo: TipoEvento; subtipo: SubtipoEvento; datos: DatosEvento; nota?: string | null },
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

  /**
   * Anulación: es final. La fila queda con `anulado_en`/`anulado_por`
   * (tombstone), se oculta de las vistas y se sincroniza como tal; no se
   * borra ni se puede corregir después. Revierte el efecto automático de
   * un sueño cerrado por otro (lo vuelve a abrir).
   */
  async function anularEvento(eventoId: string): Promise<void> {
    const [contexto, filas] = await Promise.all([contextoObligatorio(), repositorio.listar()]);
    const iso = reloj.ahora().toISOString();
    const evento = filas.find((e) => e.id === eventoId);
    if (!evento || evento.anulado_en !== null) return;

    const actualizaciones: FilaEvento[] = [
      {
        ...evento,
        anulado_en: iso,
        anulado_por: contexto.usuarioId,
        actualizado_en: iso,
      },
    ];
    const mutaciones: Mutacion[] = [
      {
        id: generarId(),
        tipo: "anular_evento",
        hogar_id: contexto.hogarId,
        evento_id: evento.id,
        anulado_en: iso,
        anulado_por: contexto.usuarioId,
      },
    ];
    // Si este sueño cerró a otro al iniciarse (fin estimado a su hora),
    // la anulación lo vuelve a abrir limpiando el fin estimado.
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
    await escribirYNotificar(actualizaciones, mutaciones);
    // Ticket-05 (rutina): al anularse (o deshacerse, que delega acá), el paso
    // del día vinculado se desvincula; el evento vuelve a quedar libre para
    // otro emparejamiento.
    await deps.rutina?.desvincularPorEvento(evento.id);
  }

  /**
   * Corrección en el lugar: parche de `ocurrido_en`, `termina_en`, `datos`
   * o `nota`. `id`, `tipo`, `subtipo`, `registrado_por` y `creado_en` son
   * inmutables: cambiar tipo o subtipo exige anular y crear otro. No se
   * guarda el valor anterior; la fila queda marcada como editada.
   *
   * Ticket-05: si se corrige `ocurrido_en` de un evento vinculado a un paso
   * del día, el puente reempareja: dentro de la tolerancia el vínculo se
   * mantiene (`null`); fuera, se desvincula y se devuelve el desvío en
   * minutos (con signo) para que la UI avise al guardar.
   */
  async function corregirEvento(eventoId: string, parche: ParcheCorreccion): Promise<number | null> {
    const [contexto, filas] = await Promise.all([contextoObligatorio(), repositorio.listar()]);
    const evento = filas.find((e) => e.id === eventoId);
    if (!evento) throw new Error("El evento ya no existe en este dispositivo.");
    if (evento.anulado_en !== null) {
      throw new ErrorEvento(
        "evento-anulado",
        "No se puede corregir un evento que ya está anulado.",
      );
    }
    if (parche.nota !== undefined) validarNota(parche.nota);
    if (parche.ocurridoEn !== undefined) validarHora(parche.ocurridoEn, reloj.ahora());

    const datosFusionados =
      parche.datos !== undefined
        ? ({ ...evento.datos, ...parche.datos } as DatosEvento)
        : evento.datos;
    if (evento.tipo === "crecimiento") {
      const c = datosFusionados as ConfiguracionCrecimiento;
      if (c.peso_kg === undefined && c.talla_cm === undefined && c.perimetro_cm === undefined) {
        throw new ErrorEvento(
          "crecimiento-vacio",
          "Ingresá al menos un valor: peso, talla o perímetro.",
        );
      }
    }

    const iso = reloj.ahora().toISOString();
    const corregido: FilaEvento = {
      ...evento,
      ...(parche.ocurridoEn !== undefined
        ? { ocurrido_en: truncarAMinuto(parche.ocurridoEn).toISOString() }
        : {}),
      ...(parche.terminaEn !== undefined
        ? {
            termina_en:
              parche.terminaEn === null ? null : truncarAMinuto(parche.terminaEn).toISOString(),
          }
        : {}),
      datos: datosFusionados,
      ...(parche.nota !== undefined ? { nota: parche.nota } : {}),
      editado_en: iso,
      editado_por: contexto.usuarioId,
      actualizado_en: iso,
    };
    // Invariante de ticket-03: un sueno abierto no puede convivir con otro.
    if (corregido.tipo === "sueño" && corregido.termina_en === null) {
      const hayOtroAbierto = filas.some(
        (e) =>
          e.id !== corregido.id &&
          e.hogar_id === corregido.hogar_id &&
          e.bebe_id === corregido.bebe_id &&
          e.tipo === "sueño" &&
          e.termina_en === null &&
          e.anulado_en === null,
      );
      if (hayOtroAbierto) {
        throw new ErrorEvento(
          "sueno-abierto",
          "Ya hay otro sueño en curso para este bebé. Cerralo primero o dejá este sueño cerrado.",
        );
      }
    }

    const mutacion: Mutacion = {
      id: generarId(),
      tipo: "corregir_evento",
      hogar_id: contexto.hogarId,
      evento_id: evento.id,
      ...(parche.ocurridoEn !== undefined ? { ocurrido_en: corregido.ocurrido_en } : {}),
      ...(parche.terminaEn !== undefined ? { termina_en: corregido.termina_en } : {}),
      ...(parche.datos !== undefined ? { datos: parche.datos } : {}),
      ...(parche.nota !== undefined ? { nota: parche.nota } : {}),
      editado_en: iso,
      editado_por: contexto.usuarioId,
    };
    await escribirYNotificar([corregido], [mutacion]);
    // Ticket-05: solo una corrección de hora puede mover un vínculo de rutina.
    if (parche.ocurridoEn === undefined) return null;
    return (
      (await deps.rutina?.reemparejarPorCorreccion(
        corregido,
        new Date(corregido.ocurrido_en),
      )) ?? null
    );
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
      await escribirNuevoEvento(evento, mutaciones);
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
      await escribirNuevoEvento(evento, mutaciones);
      return { evento, fueCierre: false };
    },

    /** Salud: medicación, temperatura o síntoma según el subtipo elegido. */
    async registrarSalud(
      config: ConfiguracionSalud,
      opciones: OpcionesRegistro = {},
    ): Promise<Registrado> {
      validarNota(opciones.nota);
      const contexto = await contextoObligatorio();
      const instante = opciones.ocurridoEn ?? reloj.ahora();
      validarHora(instante, reloj.ahora());
      const { evento, mutaciones } = crearEvento(contexto, truncarAMinuto(instante), {
        tipo: "salud",
        subtipo: config.subtipo,
        datos: datosDeSalud(config),
        nota: opciones.nota,
      });
      await escribirNuevoEvento(evento, mutaciones);
      return { evento, fueCierre: false };
    },

    /** Crecimiento: al menos uno de peso, talla o perímetro. */
    async registrarCrecimiento(
      config: ConfiguracionCrecimiento,
      opciones: OpcionesRegistro = {},
    ): Promise<Registrado> {
      const { peso_kg, talla_cm, perimetro_cm } = config;
      if (peso_kg === undefined && talla_cm === undefined && perimetro_cm === undefined) {
        throw new ErrorEvento(
          "crecimiento-vacio",
          "Ingresá al menos un valor: peso, talla o perímetro.",
        );
      }
      validarNota(opciones.nota);
      const contexto = await contextoObligatorio();
      const instante = opciones.ocurridoEn ?? reloj.ahora();
      validarHora(instante, reloj.ahora());
      const datos: DatosEvento = {
        ...(peso_kg !== undefined ? { peso_kg } : {}),
        ...(talla_cm !== undefined ? { talla_cm } : {}),
        ...(perimetro_cm !== undefined ? { perimetro_cm } : {}),
      };
      const { evento, mutaciones } = crearEvento(contexto, truncarAMinuto(instante), {
        tipo: "crecimiento",
        subtipo: null,
        datos,
        nota: opciones.nota,
      });
      await escribirNuevoEvento(evento, mutaciones);
      return { evento, fueCierre: false };
    },

    /** Nota: texto ≤ 250 caracteres y categoría del catálogo. */
    async registrarNota(
      config: ConfiguracionNota,
      opciones: OpcionesRegistro = {},
    ): Promise<Registrado> {
      validarNota(config.texto);
      if (config.texto.trim() === "") {
        throw new ErrorEvento("datos-invalidos", "La nota no puede estar vacía.");
      }
      const contexto = await contextoObligatorio();
      const instante = opciones.ocurridoEn ?? reloj.ahora();
      validarHora(instante, reloj.ahora());
      const { evento, mutaciones } = crearEvento(contexto, truncarAMinuto(instante), {
        tipo: "nota",
        subtipo: null,
        datos: { texto: config.texto.trim(), categoria: config.categoria },
      });
      await escribirNuevoEvento(evento, mutaciones);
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
      await escribirNuevoEvento(evento, mutaciones);
      return { evento, fueCierre: false };
    },

    /**
     * Deshace la última acción de registro rápido: anula el evento creado con
     * tombstone y revierte sus efectos automáticos (reabre el sueño que había
     * cerrado). Ticket-05: al delegar en `anularEvento`, también desvincula
     * el paso del día que el evento hubiera emparejado.
     */
    async deshacer(registro: Registrado): Promise<void> {
      if (registro.fueCierre) {
        // Deshacer "se despertó": el sueño vuelve a quedar abierto, salvo que
        // ya haya otro sueño en curso (invariantes: un solo sueño abierto).
        const contexto = await contextoObligatorio();
        const filas = await repositorio.listar();
        const cerrado = filas.find((e) => e.id === registro.evento.id);
        if (!cerrado || cerrado.anulado_en !== null || suenoAbierto(filas)) return;
        const iso = reloj.ahora().toISOString();
        await escribirYNotificar(
          [
            {
              ...cerrado,
              termina_en: null,
              datos: { ...(cerrado.datos as DatosSueño), fin_estimado: false },
              actualizado_en: iso,
            },
          ],
          [
            {
              id: generarId(),
              tipo: "reabrir_sueno",
              hogar_id: contexto.hogarId,
              evento_id: cerrado.id,
            },
          ],
        );
        return;
      }
      await anularEvento(registro.evento.id);
    },

    anularEvento,

    corregirEvento,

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