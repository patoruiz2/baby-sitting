import { conflicto, falloValidacion, invariante, noEncontrado } from "../dominio/errores.js";
import {
  validarDatosEvento, validarNotaLibre,
  type CambiosEvento, type CamposDelPaso, type DatosEvento, type DatosSueño, type DiaSemana,
  type EntradaPaso, type EstadoPasoDelDia, type Evento, type ExcepcionDeFecha, type Hogar,
  type Bloque, type MarcadorDiaRutina, type MarcadorFechaTurnos, type Paso, type PasoDelDia,
  type Rutina, type Tarea, type Turno,
  type SubtipoEvento, type TipoEvento, type ToleranciaMinutos,
} from "../dominio/modelo.js";
import {
  diaDeSemana, exigirFechaLocal, exigirHoraLocal, fechaLocalDe,
  instanteDesdeLocal, minutosDelDia, parsearInstante, sumarDias, truncarAMinuto,
  type FechaLocal, type HoraLocal, type Reloj,
} from "../dominio/tiempo.js";

/**
 * Puerto de persistencia del seam principal (spec, Testing Decisions §1):
 * los casos de uso operan sobre colecciones de dominio, nunca sobre una
 * base concreta. El adaptador de este ticket es en memoria; Dexie/Supabase
 * (tickets posteriores) implementan este mismo contrato detrás de la frontera.
 */
export interface RepositorioDominio {
  hogares: Map<string, Hogar>;
  eventos: Map<string, Evento>;
  rutinas: Map<string, Rutina>;
  pasos: Map<string, Paso>;
  marcadoresDia: Map<string, MarcadorDiaRutina>;
  pasosDia: Map<string, PasoDelDia>;
  excepciones: Map<string, ExcepcionDeFecha>;
  tareas: Map<string, Tarea>;
  bloques: Map<string, Bloque>;
  turnos: Map<string, Turno>;
  marcadoresTurnos: Map<string, MarcadorFechaTurnos>;
}

export function crearRepositorioEnMemoria(): RepositorioDominio {
  return {
    hogares: new Map(), eventos: new Map(), rutinas: new Map(), pasos: new Map(),
    marcadoresDia: new Map(), pasosDia: new Map(), excepciones: new Map(),
    tareas: new Map(), bloques: new Map(), turnos: new Map(), marcadoresTurnos: new Map(),
  };
}

export interface Dependencias {
  reloj: Reloj;
  generarId: () => string;
  /** Sin dependencia inyectada se usa un repositorio en memoria nuevo. */
  repositorio?: RepositorioDominio;
}

export interface EntradaRegistrarEvento {
  hogarId: string;
  bebeId: string;
  tipo: TipoEvento;
  subtipo?: SubtipoEvento;
  ocurridoEn: string;
  terminaEn?: string | null;
  datos: DatosEvento;
  nota?: string | null;
  registradoPor: string;
}

const MARGEN_FUTURO_MS = 5 * 60_000;
const VERSION_DATOS_EVENTO = 1;
const TIPOS_EVENTO: readonly string[] = ["toma", "pañal", "sueño", "salud", "crecimiento", "nota"];
const SUBTIPOS_POR_TIPO: Record<string, readonly (SubtipoEvento | null)[]> = {
  toma: ["pecho", "biberón"],
  salud: ["medicación", "temperatura", "síntoma"],
  pañal: [null], sueño: [null], crecimiento: [null], nota: [null],
};

/**
 * Seam principal (spec, Testing Decisions): casos de uso del dominio con
 * repositorio, reloj e ids como dependencias inyectables.
 */
export function crearAplicacion(deps: Dependencias) {
  const {
    hogares, eventos, rutinas, pasos, marcadoresDia, pasosDia, excepciones,
    tareas, bloques, turnos, marcadoresTurnos,
  } = deps.repositorio ?? crearRepositorioEnMemoria();
  // Sueño que un alta de sueño cerró automáticamente, por evento que lo cerró:
  // es el rastro que "Deshacer" necesita para revertir el cierre.
  const cierresDeSueñoPorEvento = new Map<string, string>();

  const clonar = <T>(v: T): T => structuredClone(v);
  const ahoraIso = () => deps.reloj.ahora().toISOString();

  function instanteValido(valor: string, campo: string): Date {
    return truncarAMinuto(parsearInstante(valor, campo));
  }
  function zonaDe(hogarId: string): string | null {
    return hogares.get(hogarId)?.zonaHoraria ?? null;
  }
  function zonaExigida(hogarId: string): string {
    const zona = zonaDe(hogarId);
    if (!zona) throw noEncontrado(`no hay un hogar registrado con id ${hogarId}`);
    return zona;
  }
  function exigirNoFutura(instante: Date): void {
    if (instante.getTime() > deps.reloj.ahora().getTime() + MARGEN_FUTURO_MS) {
      throw falloValidacion("no se aceptan eventos con hora futura (margen de 5 minutos)");
    }
  }
  function validarTolerancia(tolerancia: ToleranciaMinutos | undefined): void {
    if (tolerancia !== undefined && ![30, 60, 90].includes(tolerancia)) {
      throw falloValidacion("la tolerancia del paso es 30, 60 o 90 minutos");
    }
  }
  function esSueñoAbierto(e: Evento): boolean {
    return e.tipo === "sueño" && e.terminaEn === null && e.anuladoEn === null;
  }
  function camposDesdeEntrada(entrada: EntradaPaso, ordenPorDefecto = 0): CamposDelPaso {
    return {
      tipoEsperado: entrada.tipoEsperado,
      subtipoEsperado: entrada.subtipoEsperado ?? null,
      horaLocal: entrada.horaLocal,
      duraciónInformativaMin: entrada.duraciónInformativaMin ?? null,
      etiqueta: entrada.etiqueta ?? null,
      orden: entrada.orden ?? ordenPorDefecto,
      tolerancia: entrada.tolerancia ?? 60,
      avisar: entrada.avisar ?? false,
    };
  }
  /** Un bloque cruza la medianoche si su fin cae a medianoche o antes de su inicio. */
  function cruzaMedianoche(horaInicio: HoraLocal, horaFin: HoraLocal): boolean {
    return minutosDelDia(horaFin) <= minutosDelDia(horaInicio);
  }

  // ---------------------------------------------------------------- Hogar

  function crearHogar(entrada: { id?: string; zonaHoraria: string }): Hogar {
    try {
      // Intl valida la zona IANA
      new Intl.DateTimeFormat("en", { timeZone: entrada.zonaHoraria }).format(new Date());
    } catch {
      throw falloValidacion(`zona horaria inválida: ${entrada.zonaHoraria}`);
    }
    const hogar: Hogar = { id: entrada.id ?? deps.generarId(), zonaHoraria: entrada.zonaHoraria };
    if (hogares.has(hogar.id)) {
      throw conflicto(`ya existe un hogar registrado con id ${hogar.id}: su zona horaria no se pisa en silencio`);
    }
    hogares.set(hogar.id, hogar);
    return clonar(hogar);
  }

  // ---------------------------------------------------------------- Eventos

  function registrarEvento(entrada: EntradaRegistrarEvento): Evento {
    if (!entrada.registradoPor?.trim()) throw falloValidacion("registrado_por es obligatorio");
    zonaExigida(entrada.hogarId);
    const subtipo: SubtipoEvento = entrada.subtipo ?? null;
    validarDatosEvento(entrada.tipo, subtipo, entrada.datos);
    const nota = validarNotaLibre(entrada.nota);

    const ocurrido = instanteValido(entrada.ocurridoEn, "ocurrido_en");
    exigirNoFutura(ocurrido);
    const termina = entrada.terminaEn ? instanteValido(entrada.terminaEn, "termina_en") : null;
    if (termina && termina.getTime() < ocurrido.getTime()) {
      throw falloValidacion("termina_en no puede ser anterior a ocurrido_en");
    }
    const esIntervalo = entrada.tipo === "sueño" || subtipo === "pecho";
    if (termina && !esIntervalo) throw falloValidacion("solo el sueño y la toma de pecho llevan fin");

    // Un solo sueño abierto por bebé: el anterior se cierra en este inicio
    // y queda como "fin estimado" (operación atómica en el caso de uso).
    const eventoId = deps.generarId();
    if (entrada.tipo === "sueño") {
      const abierto = [...eventos.values()].find(
        (e) => e.hogarId === entrada.hogarId && e.bebeId === entrada.bebeId && esSueñoAbierto(e),
      );
      if (abierto && ocurrido.toISOString() < abierto.ocurridoEn) {
        // Un sueño abierto nuevo antes del que ya está abierto daría dos sueños abiertos;
        // uno ya cerrado en el pasado, en cambio, no cierra al actual.
        if (termina === null) {
          throw conflicto("el bebé ya tiene un sueño abierto que empezó después de este inicio");
        }
      } else if (abierto) {
        abierto.terminaEn = ocurrido.toISOString();
        abierto.datos = { ...(abierto.datos as DatosSueño), finEstimado: true };
        cierresDeSueñoPorEvento.set(eventoId, abierto.id);
      }
    }

    const evento: Evento = {
      id: eventoId,
      hogarId: entrada.hogarId,
      bebeId: entrada.bebeId,
      tipo: entrada.tipo,
      subtipo,
      ocurridoEn: ocurrido.toISOString(),
      terminaEn: termina ? termina.toISOString() : null,
      datos: clonar(entrada.datos),
      datosVersion: VERSION_DATOS_EVENTO,
      nota,
      registradoPor: entrada.registradoPor,
      creadoEn: ahoraIso(),
      editadoEn: null,
      editadoPor: null,
      anuladoEn: null,
      anuladoPor: null,
    };
    eventos.set(evento.id, evento);
    vincularAutomaticamente(evento);
    return clonar(evento);
  }

  function obtenerEvento(id: string): Evento {
    const evento = eventos.get(id);
    if (!evento) throw noEncontrado(`no existe el evento ${id}`);
    return evento;
  }

  function sueñoAbierto(filtro: { hogarId: string; bebeId: string }): Evento | null {
    const abierto = [...eventos.values()].find(
      (e) => e.hogarId === filtro.hogarId && e.bebeId === filtro.bebeId && esSueñoAbierto(e),
    );
    return abierto ? clonar(abierto) : null;
  }

  function listarEventos(filtro: {
    hogarId: string; bebeId: string; incluirAnulados?: boolean;
  }): Evento[] {
    return [...eventos.values()]
      .filter((e) => e.hogarId === filtro.hogarId && e.bebeId === filtro.bebeId)
      .filter((e) => filtro.incluirAnulados || e.anuladoEn === null)
      .sort((a, b) => a.ocurridoEn.localeCompare(b.ocurridoEn))
      .map(clonar);
  }

  function corregirEvento(args: {
    eventoId: string; por: string; cambios: CambiosEvento;
  }): Evento {
    // Defensa en runtime: ni con un cast se puede cambiar la identidad.
    const cambios = args.cambios as CambiosEvento & Record<string, unknown>;
    for (const campo of ["tipo", "subtipo", "registradoPor", "creadoEn", "id", "hogarId", "bebeId", "datosVersion"]) {
      if (campo in cambios) throw invariante(`el campo ${campo} de un evento no cambia`);
    }
    const evento = obtenerEvento(args.eventoId);
    if (evento.anuladoEn) throw invariante("un evento anulado no se puede corregir");

    // Se calcula y valida el estado final completo antes de mutar nada:
    // una corrección inválida no deja el evento a medio cambiar.
    const ocurridoFinal = cambios.ocurridoEn !== undefined
      ? instanteValido(cambios.ocurridoEn, "ocurrido_en") : new Date(evento.ocurridoEn);
    exigirNoFutura(ocurridoFinal);
    const terminaFinal = cambios.terminaEn !== undefined
      ? (cambios.terminaEn === null ? null : instanteValido(cambios.terminaEn, "termina_en"))
      : (evento.terminaEn ? new Date(evento.terminaEn) : null);
    const esIntervalo = evento.tipo === "sueño" || evento.subtipo === "pecho";
    if (terminaFinal && !esIntervalo) throw falloValidacion("solo el sueño y la toma de pecho llevan fin");
    if (terminaFinal && terminaFinal.getTime() < ocurridoFinal.getTime()) {
      throw falloValidacion("termina_en no puede ser anterior a ocurrido_en");
    }
    if (evento.tipo === "sueño" && terminaFinal === null && evento.terminaEn !== null) {
      const otroAbierto = [...eventos.values()].some(
        (e) => e.id !== evento.id && e.hogarId === evento.hogarId && e.bebeId === evento.bebeId && esSueñoAbierto(e),
      );
      if (otroAbierto) throw invariante("no puede haber dos sueños abiertos para el mismo bebé");
    }
    if (cambios.datos !== undefined) validarDatosEvento(evento.tipo, evento.subtipo, cambios.datos);
    const notaFinal = cambios.nota !== undefined ? validarNotaLibre(cambios.nota) : evento.nota;

    const cambioDeHora = cambios.ocurridoEn !== undefined;
    evento.ocurridoEn = ocurridoFinal.toISOString();
    evento.terminaEn = terminaFinal ? terminaFinal.toISOString() : null;
    if (cambios.datos !== undefined) evento.datos = clonar(cambios.datos);
    evento.nota = notaFinal;
    evento.editadoEn = ahoraIso();
    evento.editadoPor = args.por;
    // Editar la hora fuera de la ventana del paso desvincula el cumplimiento.
    if (cambioDeHora) {
      const vinculado = [...pasosDia.values()].find((p) => p.eventoId === evento.id);
      const zona = zonaDe(evento.hogarId);
      if (vinculado && zona && !dentroDeVentana(vinculado, ocurridoFinal, zona)) {
        vinculado.eventoId = null;
      }
    }
    return clonar(evento);
  }

  function anularEvento(args: { eventoId: string; por: string }): Evento {
    const evento = obtenerEvento(args.eventoId);
    if (evento.anuladoEn) throw invariante("la anulación es final: el evento ya está anulado");
    evento.anuladoEn = ahoraIso();
    evento.anuladoPor = args.por;
    desvincularEvento(evento.id);
    return clonar(evento);
  }

  /**
   * "Deshacer" del registro rápido (spec, Eventos): anula el evento recién
   * creado y revierte sus efectos automáticos — desvincula el paso y, si al
   * crearlo cerró un sueño anterior, lo vuelve a abrir limpiando el fin estimado.
   */
  function deshacerEvento(args: { eventoId: string; por: string }): Evento {
    const anulado = anularEvento(args);
    const cerradoId = cierresDeSueñoPorEvento.get(args.eventoId);
    cierresDeSueñoPorEvento.delete(args.eventoId);
    if (cerradoId) {
      const previo = eventos.get(cerradoId);
      const hayOtroAbierto = [...eventos.values()].some(
        (e) => e.id !== cerradoId && e.hogarId === anulado.hogarId && e.bebeId === anulado.bebeId && esSueñoAbierto(e),
      );
      if (previo && !previo.anuladoEn && previo.terminaEn === anulado.ocurridoEn && !hayOtroAbierto) {
        previo.terminaEn = null;
        previo.datos = { ...(previo.datos as DatosSueño), finEstimado: false };
      }
    }
    return anulado;
  }

  // ---------------------------------------------------------------- Rutina

  function crearRutina(entrada: {
    hogarId: string; bebeId: string; diasSemana: DiaSemana[]; nombre?: string | null;
  }): Rutina {
    const rutina: Rutina = {
      id: deps.generarId(), hogarId: entrada.hogarId, bebeId: entrada.bebeId,
      nombre: entrada.nombre ?? null,
      diasSemana: validarDiasDeRutina(entrada.hogarId, entrada.bebeId, entrada.diasSemana, null),
      eliminadaEn: null,
    };
    rutinas.set(rutina.id, rutina);
    return clonar(rutina);
  }

  function validarDiasDeRutina(
    hogarId: string, bebeId: string, diasSemana: DiaSemana[], excluirRutinaId: string | null,
  ): DiaSemana[] {
    if (!Array.isArray(diasSemana) || diasSemana.length === 0) {
      throw falloValidacion("la rutina necesita al menos un día de la semana");
    }
    const vistos = new Set<number>();
    for (const d of diasSemana) {
      if (!Number.isInteger(d) || d < 1 || d > 7) throw falloValidacion(`día de semana inválido: ${String(d)}`);
      if (vistos.has(d)) throw falloValidacion("los días de la semana no se pueden repetir");
      vistos.add(d);
    }
    for (const otra of rutinas.values()) {
      if (otra.eliminadaEn || otra.id === excluirRutinaId || otra.hogarId !== hogarId || otra.bebeId !== bebeId) continue;
      if (otra.diasSemana.some((d) => vistos.has(d))) {
        throw conflicto("un día de la semana ya pertenece a otra rutina de este bebé");
      }
    }
    return [...diasSemana].sort((a, b) => a - b);
  }

  function editarRutina(rutinaId: string, cambios: {
    diasSemana?: DiaSemana[]; nombre?: string | null;
  }): Rutina {
    const rutina = obtenerRutina(rutinaId);
    if (cambios.diasSemana !== undefined) {
      rutina.diasSemana = validarDiasDeRutina(rutina.hogarId, rutina.bebeId, cambios.diasSemana, rutina.id);
    }
    if ("nombre" in cambios) rutina.nombre = cambios.nombre ?? null;
    return clonar(rutina);
  }

  function validarEntradaPaso(entrada: EntradaPaso): void {
    if (!TIPOS_EVENTO.includes(entrada.tipoEsperado)) {
      throw falloValidacion(`tipo esperado fuera del catálogo: ${String(entrada.tipoEsperado)}`);
    }
    const subtipo = entrada.subtipoEsperado ?? null;
    if (subtipo !== null && !(SUBTIPOS_POR_TIPO[entrada.tipoEsperado] ?? []).includes(subtipo)) {
      throw falloValidacion(`el subtipo ${String(subtipo)} no corresponde a ${entrada.tipoEsperado}`);
    }
    exigirHoraLocal(entrada.horaLocal, "hora del paso");
    validarTolerancia(entrada.tolerancia);
    if (entrada.duraciónInformativaMin != null &&
      (!Number.isInteger(entrada.duraciónInformativaMin) || entrada.duraciónInformativaMin <= 0)) {
      throw falloValidacion("la duración informativa debe ser un entero de minutos > 0");
    }
  }

  function obtenerRutina(id: string): Rutina {
    const rutina = rutinas.get(id);
    if (!rutina || rutina.eliminadaEn) throw noEncontrado(`no existe la rutina ${id}`);
    return rutina;
  }

  function agregarPaso(entrada: EntradaPaso & { rutinaId: string }): Paso {
    const rutina = obtenerRutina(entrada.rutinaId);
    validarEntradaPaso(entrada);
    const paso: Paso = {
      id: deps.generarId(), rutinaId: rutina.id,
      ...camposDesdeEntrada(entrada, (pasosDeRutina(rutina.id).length + 1) * 10),
      eliminadoEn: null,
    };
    pasos.set(paso.id, paso);
    return clonar(paso);
  }

  function pasosDeRutina(rutinaId: string): Paso[] {
    return [...pasos.values()]
      .filter((p) => p.rutinaId === rutinaId && p.eliminadoEn === null)
      .sort((a, b) => a.orden - b.orden);
  }

  function obtenerPaso(id: string): Paso {
    const paso = pasos.get(id);
    if (!paso || paso.eliminadoEn) throw noEncontrado(`no existe el paso ${id}`);
    return paso;
  }

  function editarPaso(pasoId: string, cambios: Partial<EntradaPaso>): Paso {
    const paso = obtenerPaso(pasoId);
    // Semántica por presencia de clave: un `null` explícito limpia el campo
    // opcional; ausente significa "no tocar". Así se puede cambiar el tipo
    // junto con su subtipo (p. ej. toma/pecho → pañal con subtipoEsperado: null).
    const fusionado: EntradaPaso = {
      tipoEsperado: "tipoEsperado" in cambios ? cambios.tipoEsperado! : paso.tipoEsperado,
      subtipoEsperado: "subtipoEsperado" in cambios ? cambios.subtipoEsperado : paso.subtipoEsperado,
      horaLocal: "horaLocal" in cambios ? cambios.horaLocal! : paso.horaLocal,
      duraciónInformativaMin: "duraciónInformativaMin" in cambios
        ? cambios.duraciónInformativaMin : paso.duraciónInformativaMin,
      etiqueta: "etiqueta" in cambios ? cambios.etiqueta : paso.etiqueta,
      orden: "orden" in cambios ? cambios.orden : paso.orden,
      tolerancia: "tolerancia" in cambios ? cambios.tolerancia : paso.tolerancia,
      avisar: "avisar" in cambios ? cambios.avisar : paso.avisar,
    };
    validarEntradaPaso(fusionado);
    Object.assign(paso, camposDesdeEntrada(fusionado, paso.orden));
    return clonar(paso);
  }

  function eliminarPaso(pasoId: string): Paso {
    const paso = obtenerPaso(pasoId);
    paso.eliminadoEn = ahoraIso();
    return clonar(paso);
  }

  function eliminarRutina(rutinaId: string): Rutina {
    const rutina = obtenerRutina(rutinaId);
    rutina.eliminadaEn = ahoraIso();
    return clonar(rutina);
  }

  // ---- Excepciones de fecha y materialización

  function guardarExcepcionDeFecha(entrada: {
    hogarId: string; bebeId: string; fecha: FechaLocal;
    saltarPasoIds?: string[];
    cambiosPorPaso?: Record<string, { horaLocal?: HoraLocal; tolerancia?: ToleranciaMinutos }>;
    pasosAgregados?: EntradaPaso[];
    rutinaAlternativaId?: string | null;
  }): ExcepcionDeFecha {
    exigirFechaLocal(entrada.fecha);
    zonaExigida(entrada.hogarId);
    if (entrada.rutinaAlternativaId) {
      const alternativa = rutinas.get(entrada.rutinaAlternativaId);
      if (!alternativa || alternativa.eliminadaEn) {
        throw noEncontrado(`no existe la rutina alternativa ${entrada.rutinaAlternativaId}`);
      }
      if (alternativa.hogarId !== entrada.hogarId || alternativa.bebeId !== entrada.bebeId) {
        throw invariante("la rutina alternativa es de otro hogar o bebé");
      }
    }
    for (const agregado of entrada.pasosAgregados ?? []) validarEntradaPaso(agregado);
    for (const cambio of Object.values(entrada.cambiosPorPaso ?? {})) {
      if (cambio.horaLocal !== undefined) exigirHoraLocal(cambio.horaLocal, "hora del paso");
      validarTolerancia(cambio.tolerancia);
    }
    // Identidad estable: una excepción por (hogar, bebé, fecha); volver a
    // guardarla actualiza la misma y aplicar dos veces es idempotente.
    const existente = excepcionPara(entrada.hogarId, entrada.bebeId, entrada.fecha);
    const excepcion: ExcepcionDeFecha = {
      id: existente?.id ?? deps.generarId(), hogarId: entrada.hogarId, bebeId: entrada.bebeId,
      fecha: entrada.fecha,
      saltarPasoIds: entrada.saltarPasoIds ?? [],
      cambiosPorPaso: entrada.cambiosPorPaso ?? {},
      pasosAgregados: (entrada.pasosAgregados ?? []).map((p) => ({ ...p, id: deps.generarId() })),
      rutinaAlternativaId: entrada.rutinaAlternativaId ?? null,
    };
    excepciones.set(excepcion.id, excepcion);
    return clonar(excepcion);
  }

  function excepcionPara(hogarId: string, bebeId: string, fecha: FechaLocal): ExcepcionDeFecha | null {
    return [...excepciones.values()].find(
      (e) => e.hogarId === hogarId && e.bebeId === bebeId && e.fecha === fecha,
    ) ?? null;
  }

  function claveDia(hogarId: string, bebeId: string, fecha: string): string {
    return `${hogarId}|${bebeId}|${fecha}`;
  }

  function pasosDelDiaDe(hogarId: string, bebeId: string, fecha: string): PasoDelDia[] {
    return [...pasosDia.values()]
      .filter((p) => p.hogarId === hogarId && p.bebeId === bebeId && p.fecha === fecha)
      .sort((a, b) => a.orden - b.orden);
  }

  function crearPasoDelDia(
    hogarId: string, bebeId: string, fecha: FechaLocal, claveOrigen: string, campos: CamposDelPaso,
  ): PasoDelDia {
    return {
      id: deps.generarId(), hogarId, bebeId, fecha, claveOrigen, ...campos,
      eventoId: null, noOcurrioEn: null, noOcurrioPor: null, creadoEn: ahoraIso(),
    };
  }

  function materializarDia(entrada: { hogarId: string; bebeId: string; fecha: FechaLocal }): PasoDelDia[] {
    exigirFechaLocal(entrada.fecha);
    const clave = claveDia(entrada.hogarId, entrada.bebeId, entrada.fecha);
    if (marcadoresDia.has(clave)) return clonar(pasosDelDiaDe(entrada.hogarId, entrada.bebeId, entrada.fecha));

    const marcador: MarcadorDiaRutina = {
      id: deps.generarId(), hogarId: entrada.hogarId, bebeId: entrada.bebeId,
      fecha: entrada.fecha, creadoEn: ahoraIso(),
    };
    marcadoresDia.set(clave, marcador);

    const exc = excepcionPara(entrada.hogarId, entrada.bebeId, entrada.fecha);
    let rutina: Rutina | null = null;
    if (exc?.rutinaAlternativaId) {
      const alternativa = rutinas.get(exc.rutinaAlternativaId);
      rutina = alternativa && !alternativa.eliminadaEn
        && alternativa.hogarId === entrada.hogarId && alternativa.bebeId === entrada.bebeId
        ? alternativa : null;
    }
    if (!rutina && !exc?.rutinaAlternativaId) {
      const dia = diaDeSemana(entrada.fecha);
      rutina = [...rutinas.values()].find(
        (r) => !r.eliminadaEn && r.hogarId === entrada.hogarId && r.bebeId === entrada.bebeId
          && r.diasSemana.includes(dia),
      ) ?? null;
    }

    if (rutina) {
      for (const paso of pasosDeRutina(rutina.id)) {
        if (exc?.saltarPasoIds.includes(paso.id)) continue;
        const cambio = exc?.cambiosPorPaso[paso.id];
        const delDia = crearPasoDelDia(entrada.hogarId, entrada.bebeId, entrada.fecha, paso.id, paso);
        if (cambio?.horaLocal) delDia.horaLocal = cambio.horaLocal;
        if (cambio?.tolerancia) delDia.tolerancia = cambio.tolerancia;
        pasosDia.set(delDia.id, delDia);
      }
    }
    for (const agregado of exc?.pasosAgregados ?? []) {
      const delDia = crearPasoDelDia(
        entrada.hogarId, entrada.bebeId, entrada.fecha, agregado.id, camposDesdeEntrada(agregado),
      );
      pasosDia.set(delDia.id, delDia);
    }
    return clonar(pasosDelDiaDe(entrada.hogarId, entrada.bebeId, entrada.fecha));
  }

  /**
   * Alinea un día ya materializado con una plantilla, tocando solo pasos sin
   * cumplir y sin «no ocurrió»: los cumplidos quedan como están aunque la
   * plantilla ya no los tenga. Es el "aplicar a este día" / rutina alternativa.
   */
  function sincronizarDiaConPlantilla(args: {
    hogarId: string; bebeId: string; fecha: FechaLocal; rutinaId: string;
    saltarPasoIds?: string[];
    cambiosPorPaso?: ExcepcionDeFecha["cambiosPorPaso"];
    pasosAgregados?: ExcepcionDeFecha["pasosAgregados"];
  }): PasoDelDia[] {
    const deseados = pasosDeRutina(args.rutinaId)
      .filter((p) => !(args.saltarPasoIds ?? []).includes(p.id));
    const idsDeseados = new Set(deseados.map((p) => p.id));
    for (const delDia of pasosDelDiaDe(args.hogarId, args.bebeId, args.fecha)) {
      const editable = delDia.eventoId === null && delDia.noOcurrioEn === null;
      if (!editable) continue;
      if (!idsDeseados.has(delDia.claveOrigen)
        && !(args.pasosAgregados ?? []).some((a) => a.id === delDia.claveOrigen)) {
        pasosDia.delete(delDia.id);
      }
    }
    const existentes = new Map(
      pasosDelDiaDe(args.hogarId, args.bebeId, args.fecha).map((p) => [p.claveOrigen, p]),
    );
    for (const paso of deseados) {
      const cambio = args.cambiosPorPaso?.[paso.id];
      const actual = existentes.get(paso.id);
      if (actual && actual.eventoId === null && actual.noOcurrioEn === null) {
        Object.assign(actual, camposDesdeEntrada(paso, paso.orden));
        if (cambio?.horaLocal) actual.horaLocal = cambio.horaLocal;
        if (cambio?.tolerancia) actual.tolerancia = cambio.tolerancia;
      } else if (!actual) {
        const delDia = crearPasoDelDia(args.hogarId, args.bebeId, args.fecha, paso.id, paso);
        if (cambio?.horaLocal) delDia.horaLocal = cambio.horaLocal;
        if (cambio?.tolerancia) delDia.tolerancia = cambio.tolerancia;
        pasosDia.set(delDia.id, delDia);
      }
    }
    for (const agregado of args.pasosAgregados ?? []) {
      const ya = [...pasosDia.values()].some(
        (p) => p.hogarId === args.hogarId && p.bebeId === args.bebeId && p.claveOrigen === agregado.id,
      );
      if (ya) continue;
      const delDia = crearPasoDelDia(
        args.hogarId, args.bebeId, args.fecha, agregado.id, camposDesdeEntrada(agregado),
      );
      pasosDia.set(delDia.id, delDia);
    }
    return clonar(pasosDelDiaDe(args.hogarId, args.bebeId, args.fecha));
  }

  function aplicarExcepcionADiaMaterializado(excepcionId: string): PasoDelDia[] {
    const exc = excepciones.get(excepcionId);
    if (!exc) throw noEncontrado(`no existe la excepción de fecha ${excepcionId}`);
    if (!marcadoresDia.has(claveDia(exc.hogarId, exc.bebeId, exc.fecha))) {
      return materializarDia({ hogarId: exc.hogarId, bebeId: exc.bebeId, fecha: exc.fecha });
    }
    if (exc.rutinaAlternativaId) {
      return sincronizarDiaConPlantilla({
        hogarId: exc.hogarId, bebeId: exc.bebeId, fecha: exc.fecha,
        rutinaId: exc.rutinaAlternativaId,
        saltarPasoIds: exc.saltarPasoIds, cambiosPorPaso: exc.cambiosPorPaso,
        pasosAgregados: exc.pasosAgregados,
      });
    }
    for (const delDia of pasosDelDiaDe(exc.hogarId, exc.bebeId, exc.fecha)) {
      const editable = delDia.eventoId === null && delDia.noOcurrioEn === null;
      if (!editable) continue;
      if (exc.saltarPasoIds.includes(delDia.claveOrigen)) { pasosDia.delete(delDia.id); continue; }
      const cambio = exc.cambiosPorPaso[delDia.claveOrigen];
      if (cambio?.horaLocal) delDia.horaLocal = cambio.horaLocal;
      if (cambio?.tolerancia) delDia.tolerancia = cambio.tolerancia;
    }
    for (const agregado of exc.pasosAgregados) {
      const ya = [...pasosDia.values()].some(
        (p) => p.hogarId === exc.hogarId && p.bebeId === exc.bebeId && p.claveOrigen === agregado.id,
      );
      if (ya) continue;
      const delDia = crearPasoDelDia(
        exc.hogarId, exc.bebeId, exc.fecha, agregado.id, camposDesdeEntrada(agregado),
      );
      pasosDia.set(delDia.id, delDia);
    }
    return clonar(pasosDelDiaDe(exc.hogarId, exc.bebeId, exc.fecha));
  }

  /** "Aplicar a este día": trae la plantilla vigente a un día ya abierto, sin tocar lo cumplido. */
  function aplicarPlantillaDeRutinaAlDia(args: {
    hogarId: string; bebeId: string; fecha: FechaLocal; rutinaId: string;
  }): PasoDelDia[] {
    const rutina = obtenerRutina(args.rutinaId);
    if (rutina.hogarId !== args.hogarId || rutina.bebeId !== args.bebeId) {
      throw invariante("la rutina es de otro hogar o bebé");
    }
    if (!marcadoresDia.has(claveDia(args.hogarId, args.bebeId, args.fecha))) {
      materializarDia({ hogarId: args.hogarId, bebeId: args.bebeId, fecha: args.fecha });
    }
    return sincronizarDiaConPlantilla({ ...args });
  }

  function listarPasosDelDia(filtro: { hogarId: string; bebeId: string; fecha: FechaLocal }): PasoDelDia[] {
    return clonar(pasosDelDiaDe(filtro.hogarId, filtro.bebeId, filtro.fecha));
  }

  // ---- Emparejamiento paso ↔ evento (el vínculo vive en el paso del día)

  function ventanaDe(pasoDia: PasoDelDia, zona: string): { desde: Date; hasta: Date } {
    const inicio = instanteDesdeLocal(pasoDia.fecha, pasoDia.horaLocal, zona);
    return { desde: new Date(inicio.getTime() - pasoDia.tolerancia * 60_000), hasta: new Date(inicio.getTime() + pasoDia.tolerancia * 60_000) };
  }
  function dentroDeVentana(pasoDia: PasoDelDia, instante: Date, zona: string): boolean {
    const { desde, hasta } = ventanaDe(pasoDia, zona);
    return instante >= desde && instante <= hasta;
  }

  function candidatosParaVincular(eventoId: string): PasoDelDia[] {
    const evento = obtenerEvento(eventoId);
    const zona = zonaDe(evento.hogarId);
    if (!zona || evento.anuladoEn) return [];
    const fecha = fechaLocalDe(new Date(evento.ocurridoEn), zona);
    const ocurrido = new Date(evento.ocurridoEn);
    // La ventana puede cruzar la medianoche: se miran también los pasos del
    // día anterior (23:30 + tolerancia) y del siguiente (00:30 − tolerancia).
    const fechas = [sumarDias(fecha, -1), fecha, sumarDias(fecha, 1)];
    return clonar(fechas.flatMap((f) => pasosDelDiaDe(evento.hogarId, evento.bebeId, f)).filter((p) =>
      p.eventoId === null && p.noOcurrioEn === null
      && p.tipoEsperado === evento.tipo
      && (p.subtipoEsperado === null || p.subtipoEsperado === evento.subtipo)
      && dentroDeVentana(p, ocurrido, zona),
    ));
  }

  function vincularAutomaticamente(evento: Evento): void {
    const candidatos = candidatosParaVincular(evento.id);
    if (candidatos.length === 1) {
      const delDia = pasosDia.get(candidatos[0]!.id);
      if (delDia) delDia.eventoId = evento.id;
    }
    // 0 candidatos: evento espontáneo. 2+: no se adivina; se pregunta a mano.
  }

  function obtenerPasoDelDia(id: string): PasoDelDia {
    const pasoDia = pasosDia.get(id);
    if (!pasoDia) throw noEncontrado(`no existe el paso del día ${id}`);
    return pasoDia;
  }

  function desvincularEvento(eventoId: string): void {
    for (const p of pasosDia.values()) if (p.eventoId === eventoId) p.eventoId = null;
  }

  function vincularEventoConPaso(args: { eventoId: string; pasoDiaId: string }): PasoDelDia {
    const evento = obtenerEvento(args.eventoId);
    const pasoDia = obtenerPasoDelDia(args.pasoDiaId);
    if (evento.anuladoEn) throw invariante("un evento anulado no puede cumplir un paso");
    if (pasoDia.noOcurrioEn) throw invariante("el paso ya está marcado «no ocurrió»");
    if (evento.hogarId !== pasoDia.hogarId || evento.bebeId !== pasoDia.bebeId) {
      throw invariante("el evento y el paso son de distinto hogar o bebé");
    }
    if (pasoDia.tipoEsperado !== evento.tipo
      || (pasoDia.subtipoEsperado !== null && pasoDia.subtipoEsperado !== evento.subtipo)) {
      throw invariante("el evento no es del tipo que espera el paso");
    }
    const zona = zonaDe(evento.hogarId);
    if (zona) {
      const fechaEvento = fechaLocalDe(new Date(evento.ocurridoEn), zona);
      const dias = [sumarDias(pasoDia.fecha, -1), pasoDia.fecha, sumarDias(pasoDia.fecha, 1)];
      if (!dias.includes(fechaEvento)) {
        throw invariante("el evento está a más de un día del paso del día");
      }
    }
    if (pasoDia.eventoId && pasoDia.eventoId !== evento.id) throw conflicto("el paso ya tiene un evento");
    const otroPaso = [...pasosDia.values()].find((p) => p.eventoId === evento.id && p.id !== pasoDia.id);
    if (otroPaso) throw conflicto("el evento ya cumple otro paso");
    pasoDia.eventoId = evento.id;
    return clonar(pasoDia);
  }

  function marcarNoOcurrio(args: { pasoDiaId: string; por: string }): PasoDelDia {
    const pasoDia = obtenerPasoDelDia(args.pasoDiaId);
    if (pasoDia.eventoId) throw invariante("un paso cumplido no se puede marcar «no ocurrió»");
    pasoDia.noOcurrioEn = ahoraIso();
    pasoDia.noOcurrioPor = args.por;
    return clonar(pasoDia);
  }

  function estadoPasoDelDia(pasoDiaId: string): EstadoPasoDelDia {
    const pasoDia = obtenerPasoDelDia(pasoDiaId);
    if (pasoDia.eventoId) return "cumplido";
    if (pasoDia.noOcurrioEn) return "no ocurrió";
    const zona = zonaExigida(pasoDia.hogarId);
    const { hasta } = ventanaDe(pasoDia, zona);
    return deps.reloj.ahora().getTime() > hasta.getTime() ? "sin registro" : "esperando";
  }

  // ---------------------------------------------------------------- Tareas

  function crearTarea(entrada: {
    hogarId: string; titulo: string; nota?: string | null; fecha?: FechaLocal | null;
  }): Tarea {
    if (!entrada.titulo?.trim()) throw falloValidacion("la tarea lleva un título");
    const tarea: Tarea = {
      id: deps.generarId(), hogarId: entrada.hogarId, titulo: entrada.titulo.trim(),
      // La nota de la tarea no tiene tope en el spec (el de 500 es de evento y turno).
      nota: entrada.nota ?? null,
      fecha: entrada.fecha ? exigirFechaLocal(entrada.fecha) : null,
      completadaEn: null, completadaPor: null, eliminadoEn: null, creadoEn: ahoraIso(),
    };
    tareas.set(tarea.id, tarea);
    return clonar(tarea);
  }

  function obtenerTarea(id: string): Tarea {
    const tarea = tareas.get(id);
    if (!tarea || tarea.eliminadoEn) throw noEncontrado(`no existe la tarea ${id}`);
    return tarea;
  }

  function tareasActivas(hogarId: string): Tarea[] {
    return [...tareas.values()]
      .filter((t) => t.hogarId === hogarId && t.eliminadoEn === null && t.completadaEn === null)
      .sort((a, b) => a.creadoEn.localeCompare(b.creadoEn));
  }

  function hoyDelHogar(hogarId: string): FechaLocal {
    return fechaLocalDe(deps.reloj.ahora(), zonaExigida(hogarId));
  }

  function listarBandeja(hogarId: string): Tarea[] {
    return clonar(tareasActivas(hogarId).filter((t) => t.fecha === null));
  }

  function listarParaHoy(hogarId: string): Tarea[] {
    const hoy = hoyDelHogar(hogarId);
    return clonar(tareasActivas(hogarId).filter((t) => t.fecha !== null && t.fecha <= hoy));
  }

  function esVencida(tarea: Tarea): boolean {
    // Derivada al leer: completar o mirar nunca reprograma la fecha original.
    return tarea.completadaEn === null && tarea.eliminadoEn === null
      && tarea.fecha !== null && tarea.fecha < hoyDelHogar(tarea.hogarId);
  }

  function completarTarea(args: { tareaId: string; por: string }): Tarea {
    const tarea = obtenerTarea(args.tareaId);
    if (tarea.completadaEn) throw invariante("la tarea ya está completada");
    tarea.completadaEn = ahoraIso();
    tarea.completadaPor = args.por;
    return clonar(tarea);
  }

  function eliminarTarea(tareaId: string): Tarea {
    const tarea = obtenerTarea(tareaId);
    tarea.eliminadoEn = ahoraIso();
    return clonar(tarea);
  }

  // ---------------------------------------------------------------- Turnos

  function validarResponsables(responsables: string[]): string[] {
    if (new Set(responsables).size !== responsables.length) {
      throw falloValidacion("los responsables de un bloque no se pueden repetir");
    }
    if (responsables.length > 2) throw falloValidacion("un turno tiene como máximo a los dos cuidadores");
    if (responsables.some((r) => !r?.trim())) throw falloValidacion("responsable inválido");
    return [...responsables];
  }

  /** Intervalo de un bloque en minutos de la semana (lunes 00:00 = 0); puede pasar de 10080 si cruza al lunes siguiente. */
  function intervaloSemanal(b: { diaAncla: DiaSemana; inicioLocal: HoraLocal; finLocal: HoraLocal }): { desde: number; hasta: number } {
    const desde = (b.diaAncla - 1) * 1440 + minutosDelDia(b.inicioLocal);
    const duracion = cruzaMedianoche(b.inicioLocal, b.finLocal)
      ? minutosDelDia(b.finLocal) + 1440 - minutosDelDia(b.inicioLocal)
      : minutosDelDia(b.finLocal) - minutosDelDia(b.inicioLocal);
    return { desde, hasta: desde + duracion };
  }

  function bloquesSeSolapan(a: Parameters<typeof intervaloSemanal>[0], b: Parameters<typeof intervaloSemanal>[0]): boolean {
    const ia = intervaloSemanal(a);
    const ib = intervaloSemanal(b);
    // La semana es circular: la noche del domingo puede solapar la madrugada del lunes.
    return [-10080, 0, 10080].some((desplazo) => ia.desde < ib.hasta + desplazo && ib.desde + desplazo < ia.hasta);
  }

  function validarBloqueSinSolapar(
    candidato: Parameters<typeof intervaloSemanal>[0] & { hogarId: string; bebeId: string },
    excluirId: string | null,
  ): void {
    if (candidato.inicioLocal === candidato.finLocal) {
      throw falloValidacion("el fin del bloque no puede ser igual a su inicio");
    }
    for (const otro of bloques.values()) {
      if (otro.eliminadoEn || otro.id === excluirId || otro.hogarId !== candidato.hogarId || otro.bebeId !== candidato.bebeId) continue;
      if (bloquesSeSolapan(candidato, otro)) {
        throw conflicto("el bloque se solaparía con otro bloque de la plantilla semanal");
      }
    }
  }

  function crearBloque(entrada: {
    hogarId: string; bebeId: string; diaAncla: DiaSemana;
    inicioLocal: HoraLocal; finLocal: HoraLocal; responsables?: string[];
  }): Bloque {
    if (!Number.isInteger(entrada.diaAncla) || entrada.diaAncla < 1 || entrada.diaAncla > 7) {
      throw falloValidacion(`día ancla inválido: ${String(entrada.diaAncla)}`);
    }
    exigirHoraLocal(entrada.inicioLocal, "inicio del bloque");
    exigirHoraLocal(entrada.finLocal, "fin del bloque");
    zonaExigida(entrada.hogarId);
    validarBloqueSinSolapar(entrada, null);
    const bloque: Bloque = {
      id: deps.generarId(), hogarId: entrada.hogarId, bebeId: entrada.bebeId,
      diaAncla: entrada.diaAncla, inicioLocal: entrada.inicioLocal, finLocal: entrada.finLocal,
      responsables: validarResponsables(entrada.responsables ?? []), eliminadoEn: null,
    };
    bloques.set(bloque.id, bloque);
    return clonar(bloque);
  }

  function obtenerBloque(id: string): Bloque {
    const bloque = bloques.get(id);
    if (!bloque) throw noEncontrado(`no existe el bloque ${id}`);
    return clonar(bloque);
  }

  function obtenerBloqueActivo(id: string): Bloque {
    const bloque = obtenerBloque(id);
    if (bloque.eliminadoEn) throw noEncontrado(`no existe el bloque ${id}`);
    return bloque;
  }

  function editarBloque(bloqueId: string, cambios: {
    diaAncla?: DiaSemana; inicioLocal?: HoraLocal; finLocal?: HoraLocal; responsables?: string[];
  }): Bloque {
    // obtenerBloque devuelve una copia: se trabaja sobre el almacenado.
    const almacenado = bloques.get(bloqueId);
    if (!almacenado || almacenado.eliminadoEn) throw noEncontrado(`no existe el bloque ${bloqueId}`);
    const fusionado = {
      hogarId: almacenado.hogarId, bebeId: almacenado.bebeId,
      diaAncla: cambios.diaAncla ?? almacenado.diaAncla,
      inicioLocal: cambios.inicioLocal ?? almacenado.inicioLocal,
      finLocal: cambios.finLocal ?? almacenado.finLocal,
    };
    if (!Number.isInteger(fusionado.diaAncla) || fusionado.diaAncla < 1 || fusionado.diaAncla > 7) {
      throw falloValidacion(`día ancla inválido: ${String(fusionado.diaAncla)}`);
    }
    exigirHoraLocal(fusionado.inicioLocal, "inicio del bloque");
    exigirHoraLocal(fusionado.finLocal, "fin del bloque");
    validarBloqueSinSolapar(fusionado, bloqueId);
    almacenado.diaAncla = fusionado.diaAncla;
    almacenado.inicioLocal = fusionado.inicioLocal;
    almacenado.finLocal = fusionado.finLocal;
    if (cambios.responsables !== undefined) almacenado.responsables = validarResponsables(cambios.responsables);
    return clonar(almacenado);
  }

  function eliminarBloque(bloqueId: string): Bloque {
    const bloque = bloques.get(bloqueId);
    if (!bloque || bloque.eliminadoEn) throw noEncontrado(`no existe el bloque ${bloqueId}`);
    bloque.eliminadoEn = ahoraIso();
    return clonar(bloque);
  }

  function bloquesActivos(hogarId: string, bebeId: string): Bloque[] {
    return [...bloques.values()]
      .filter((b) => b.hogarId === hogarId && b.bebeId === bebeId && b.eliminadoEn === null);
  }

  function crearPlantillaDeTurnosPorDefecto(entrada: { hogarId: string; bebeId: string }): Bloque[] {
    const horarios: [HoraLocal, HoraLocal][] = [["21:00", "08:00"], ["08:00", "14:00"], ["14:00", "21:00"]];
    const yaExiste = (dia: DiaSemana, inicioLocal: HoraLocal, finLocal: HoraLocal) =>
      bloquesActivos(entrada.hogarId, entrada.bebeId).some(
        (b) => b.diaAncla === dia && b.inicioLocal === inicioLocal && b.finLocal === finLocal,
      );
    for (const dia of [1, 2, 3, 4, 5, 6, 7] as const) {
      for (const [inicioLocal, finLocal] of horarios) {
        if (yaExiste(dia, inicioLocal, finLocal)) continue; // completa una plantilla parcial sin duplicar
        crearBloque({ ...entrada, diaAncla: dia, inicioLocal, finLocal, responsables: [] });
      }
    }
    return clonar(bloquesActivos(entrada.hogarId, entrada.bebeId)
      .sort((a, b) => a.diaAncla - b.diaAncla || a.inicioLocal.localeCompare(b.inicioLocal)));
  }

  function intervaloDeBloque(bloque: Bloque, fechaAncla: FechaLocal, zona: string): { inicio: Date; fin: Date } {
    const inicio = instanteDesdeLocal(fechaAncla, bloque.inicioLocal, zona);
    const cruza = cruzaMedianoche(bloque.inicioLocal, bloque.finLocal);
    const fin = instanteDesdeLocal(cruza ? sumarDias(fechaAncla, 1) : fechaAncla, bloque.finLocal, zona);
    return { inicio, fin };
  }

  function solapan(a: { inicio: string; fin: string }, b: { inicio: string; fin: string }): boolean {
    return a.inicio < b.fin && b.inicio < a.fin;
  }

  function turnoPorClaveNatural(hogarId: string, bebeId: string, fechaAncla: FechaLocal, bloqueId: string): Turno | undefined {
    return [...turnos.values()].find(
      (t) => t.hogarId === hogarId && t.bebeId === bebeId && t.fechaAncla === fechaAncla && t.bloqueId === bloqueId,
    );
  }

  function materializarTurnos(entrada: { hogarId: string; bebeId: string; fechaAncla: FechaLocal }): Turno[] {
    exigirFechaLocal(entrada.fechaAncla, "fecha ancla");
    const zona = zonaExigida(entrada.hogarId);
    const clave = claveDia(entrada.hogarId, entrada.bebeId, entrada.fechaAncla);
    const diaPrevio = sumarDias(entrada.fechaAncla, -1);

    const candidatos: { fechaAncla: FechaLocal; bloque: Bloque; inicio: Date; fin: Date }[] = [];
    const agregarCandidatos = (fechaAncla: FechaLocal, soloCruzaMedianoche: boolean) => {
      for (const bloque of bloquesActivos(entrada.hogarId, entrada.bebeId)) {
        if (bloque.diaAncla !== diaDeSemana(fechaAncla)) continue;
        const cruza = cruzaMedianoche(bloque.inicioLocal, bloque.finLocal);
        if (soloCruzaMedianoche && !cruza) continue;
        if (turnoPorClaveNatural(entrada.hogarId, entrada.bebeId, fechaAncla, bloque.id)) continue;
        const { inicio, fin } = intervaloDeBloque(bloque, fechaAncla, zona);
        candidatos.push({ fechaAncla, bloque, inicio, fin });
      }
    };
    agregarCandidatos(diaPrevio, true); // la noche del día anterior que cruza esta fecha
    const yaMaterializada = marcadoresTurnos.has(clave);
    if (!yaMaterializada) agregarCandidatos(entrada.fechaAncla, false);

    // Nada se inserta si algo se solapa (si no, dos teléfonos convergerían en datos inválidos).
    const activos = [...turnos.values()].filter(
      (t) => t.hogarId === entrada.hogarId && t.bebeId === entrada.bebeId && t.anuladoEn === null,
    );
    const nuevos = candidatos.map((c) => ({
      inicio: c.inicio.toISOString(), fin: c.fin.toISOString(), c,
    }));
    for (const [i, n] of nuevos.entries()) {
      const entreCandidatos = nuevos.slice(i + 1).some((o) => solapan(n, o));
      if (activos.some((t) => solapan(n, t)) || entreCandidatos) {
        throw conflicto("un turno materializado se solaparía con otro turno activo del mismo bebé");
      }
    }

    for (const { c, inicio, fin } of nuevos) {
      const turno: Turno = {
        id: deps.generarId(), hogarId: entrada.hogarId, bebeId: entrada.bebeId,
        fechaAncla: c.fechaAncla, bloqueId: c.bloque.id, inicio, fin,
        responsables: [...c.bloque.responsables], nota: null, origen: "plantilla",
        anuladoEn: null, anuladoPor: null, creadoEn: ahoraIso(),
      };
      turnos.set(turno.id, turno);
    }
    if (!yaMaterializada) {
      marcadoresTurnos.set(clave, {
        id: deps.generarId(), hogarId: entrada.hogarId, bebeId: entrada.bebeId,
        fechaAncla: entrada.fechaAncla, creadoEn: ahoraIso(),
      });
    }

    const esCruceDelDiaPrevio = (t: Turno): boolean => {
      if (t.fechaAncla !== diaPrevio || t.bloqueId === null) return false;
      const bloque = bloques.get(t.bloqueId);
      return bloque !== undefined && cruzaMedianoche(bloque.inicioLocal, bloque.finLocal);
    };
    const delDia = [...turnos.values()].filter(
      (t) => t.hogarId === entrada.hogarId && t.bebeId === entrada.bebeId
        && (t.fechaAncla === entrada.fechaAncla || esCruceDelDiaPrevio(t)),
    ).sort((a, b) => a.inicio.localeCompare(b.inicio));
    return clonar(delDia);
  }

  function listarTurnos(filtro: {
    hogarId: string; bebeId: string; fechaAncla: FechaLocal; incluirAnulados?: boolean;
  }): Turno[] {
    return clonar([...turnos.values()]
      .filter((t) => t.hogarId === filtro.hogarId && t.bebeId === filtro.bebeId && t.fechaAncla === filtro.fechaAncla)
      .filter((t) => filtro.incluirAnulados || t.anuladoEn === null)
      .sort((a, b) => a.inicio.localeCompare(b.inicio)));
  }

  function obtenerTurno(id: string): Turno {
    const turno = turnos.get(id);
    if (!turno) throw noEncontrado(`no existe el turno ${id}`);
    return turno;
  }

  /** Guardia derivada del turno que cubre el instante, para un hogar y un bebé. */
  function guardiaEn(args: { hogarId: string; bebeId: string; instante: string }): string[] {
    const instante = parsearInstante(args.instante, "instante").toISOString();
    const turno = [...turnos.values()].find(
      (t) => t.hogarId === args.hogarId && t.bebeId === args.bebeId
        && t.anuladoEn === null && t.inicio <= instante && instante < t.fin,
    );
    return turno ? [...turno.responsables] : [];
  }

  /**
   * Edición directa de un turno materializado: nota, y como mucho achicar el
   * conjunto de responsables sacándose uno mismo. Asignarle el turno a la
   * otra persona o mover su horario requiere una solicitud de cambio
   * (ticket 03); acá se rechaza para no establecer el bypass.
   */
  function editarTurno(args: {
    turnoId: string; responsables?: string[]; nota?: string | null;
    inicio?: string; fin?: string;
  }): Turno {
    const turno = obtenerTurno(args.turnoId);
    if (turno.anuladoEn) throw invariante("un turno anulado no se puede editar");
    for (const campo of ["inicio", "fin"] as const) {
      if ((args as Record<string, unknown>)[campo] !== undefined) {
        throw invariante("mover el horario de un turno requiere una solicitud de cambio aceptada");
      }
    }
    if (args.nota !== undefined) validarNotaLibre(args.nota);
    if (args.responsables !== undefined) {
      const nuevos = validarResponsables(args.responsables);
      if (nuevos.some((r) => !turno.responsables.includes(r))) {
        throw invariante("asignarle el turno a la otra persona requiere una solicitud de cambio aceptada");
      }
      turno.responsables = nuevos;
    }
    if (args.nota !== undefined) turno.nota = validarNotaLibre(args.nota);
    turno.origen = "excepción";
    return clonar(turno);
  }

  /**
   * "Aplicar la plantilla a esta semana" (explícito): solo toca turnos de
   * origen plantilla, con inicio futuro y sin solicitud pendiente (las
   * solicitudes llegan con el ticket 03); no toca excepciones ni ya iniciados.
   */
  function aplicarPlantillaDeTurnos(args: {
    hogarId: string; bebeId: string; desdeFecha: FechaLocal; hastaFecha: FechaLocal;
  }): Turno[] {
    exigirFechaLocal(args.desdeFecha, "desde");
    exigirFechaLocal(args.hastaFecha, "hasta");
    if (args.hastaFecha < args.desdeFecha) throw falloValidacion("el rango de fechas está invertido");
    const zona = zonaExigida(args.hogarId);
    const ahora = deps.reloj.ahora().toISOString();

    const planes: { turno: Turno; inicio: string; fin: string; responsables: string[] }[] = [];
    for (const turno of turnos.values()) {
      if (turno.hogarId !== args.hogarId || turno.bebeId !== args.bebeId) continue;
      if (turno.anuladoEn || turno.origen !== "plantilla") continue;
      if (turno.fechaAncla < args.desdeFecha || turno.fechaAncla > args.hastaFecha) continue;
      if (turno.inicio <= ahora) continue;
      const bloque = turno.bloqueId ? bloques.get(turno.bloqueId) : undefined;
      if (!bloque || bloque.eliminadoEn) continue;
      const { inicio, fin } = intervaloDeBloque(bloque, turno.fechaAncla, zona);
      planes.push({ turno, inicio: inicio.toISOString(), fin: fin.toISOString(), responsables: [...bloque.responsables] });
    }
    const idsEnPlanes = new Set(planes.map((p) => p.turno.id));
    for (const plan of planes) {
      for (const otro of turnos.values()) {
        if (otro.id === plan.turno.id || otro.anuladoEn) continue;
        if (otro.hogarId !== args.hogarId || otro.bebeId !== args.bebeId) continue;
        const intervaloOtro = idsEnPlanes.has(otro.id)
          ? planes.find((p) => p.turno.id === otro.id)!
          : { inicio: otro.inicio, fin: otro.fin };
        if (solapan({ inicio: plan.inicio, fin: plan.fin }, intervaloOtro)) {
          throw conflicto("aplicar la plantilla solaparía turnos activos: no se aplica nada");
        }
      }
    }
    for (const plan of planes) {
      plan.turno.inicio = plan.inicio;
      plan.turno.fin = plan.fin;
      plan.turno.responsables = plan.responsables;
    }
    return clonar(planes.map((p) => p.turno));
  }

  function anularTurno(args: { turnoId: string; por: string }): Turno {
    const turno = obtenerTurno(args.turnoId);
    if (turno.anuladoEn) throw invariante("el turno ya está anulado");
    turno.anuladoEn = ahoraIso();
    turno.anuladoPor = args.por;
    return clonar(turno);
  }

  function soltarTurno(args: { turnoId: string; por: string }): Turno {
    const turno = obtenerTurno(args.turnoId);
    if (turno.anuladoEn) throw invariante("un turno anulado no se puede soltar");
    if (!turno.responsables.includes(args.por)) {
      throw invariante("solo puede soltar el turno quien está de guardia en él");
    }
    turno.responsables = turno.responsables.filter((r) => r !== args.por);
    turno.origen = "excepción";
    return clonar(turno);
  }

  return {
    crearHogar,
    crearBloque, obtenerBloque, editarBloque, eliminarBloque, crearPlantillaDeTurnosPorDefecto,
    materializarTurnos, listarTurnos, guardiaEn, editarTurno, anularTurno, soltarTurno,
    aplicarPlantillaDeTurnos,
    crearTarea, listarBandeja, listarParaHoy, esVencida, completarTarea, eliminarTarea,
    registrarEvento, corregirEvento, anularEvento, deshacerEvento, listarEventos, sueñoAbierto,
    crearRutina, editarRutina, agregarPaso, editarPaso, eliminarPaso, eliminarRutina,
    guardarExcepcionDeFecha, materializarDia, aplicarExcepcionADiaMaterializado,
    aplicarPlantillaDeRutinaAlDia,
    listarPasosDelDia, estadoPasoDelDia, marcarNoOcurrio,
    candidatosParaVincular, vincularEventoConPaso,
  };
}
