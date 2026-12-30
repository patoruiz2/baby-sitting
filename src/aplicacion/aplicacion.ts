import { conflicto, falloValidacion, invariante, noEncontrado } from "../dominio/errores.js";
import {
  validarDatosEvento, validarNotaLibre,
  type DatosEvento, type DiaSemana, type EstadoPasoDelDia, type Evento, type Hogar,
  type Bloque, type MarcadorDiaRutina, type MarcadorFechaTurnos, type Paso, type PasoDelDia,
  type Rutina, type Tarea, type Turno,
  type SubtipoEvento, type TipoEvento, type ToleranciaMinutos,
} from "../dominio/modelo.js";
import {
  diaDeSemana, exigirFechaLocal, exigirHoraLocal, fechaLocalDe,
  instanteDesdeLocal, minutosDelDia, parsearInstante, sumarDias, truncarAMinuto,
  type FechaLocal, type HoraLocal, type Reloj,
} from "../dominio/tiempo.js";

export interface Dependencias {
  reloj: Reloj;
  generarId: () => string;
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

export interface EntradaPaso {
  tipoEsperado: TipoEvento;
  subtipoEsperado?: SubtipoEvento;
  horaLocal: HoraLocal;
  duraciónInformativaMin?: number | null;
  etiqueta?: string | null;
  orden?: number;
  tolerancia?: ToleranciaMinutos;
  avisar?: boolean;
}

interface PasoAgregadoExcepcion extends EntradaPaso { id: string }

interface ExcepcionDeFecha {
  id: string;
  hogarId: string;
  bebeId: string;
  fecha: FechaLocal;
  saltarPasoIds: string[];
  cambiosPorPaso: Record<string, { horaLocal?: HoraLocal; tolerancia?: ToleranciaMinutos }>;
  pasosAgregados: PasoAgregadoExcepcion[];
  rutinaAlternativaId: string | null;
}

const MARGEN_FUTURO_MS = 5 * 60_000;
const TIPOS_EVENTO: readonly string[] = ["toma", "pañal", "sueño", "salud", "crecimiento", "nota"];
const SUBTIPOS_POR_TIPO: Record<string, readonly (SubtipoEvento | null)[]> = {
  toma: ["pecho", "biberón"],
  salud: ["medicación", "temperatura", "síntoma"],
  pañal: [null], sueño: [null], crecimiento: [null], nota: [null],
};

/**
 * Seam principal (spec, Testing Decisions): casos de uso del dominio con
 * reloj e ids inyectables y repositorio en memoria. La persistencia real
 * (Dexie/Supabase) se enchufa detrás de esta misma frontera.
 */
export function crearAplicacion(deps: Dependencias) {
  const hogares = new Map<string, Hogar>();
  const eventos = new Map<string, Evento>();
  const rutinas = new Map<string, Rutina>();
  const pasos = new Map<string, Paso>();
  const marcadoresDia = new Map<string, MarcadorDiaRutina>();
  const pasosDia = new Map<string, PasoDelDia>();
  const excepciones = new Map<string, ExcepcionDeFecha>();
  const tareas = new Map<string, Tarea>();
  const bloques = new Map<string, Bloque>();
  const turnos = new Map<string, Turno>();
  const marcadoresTurnos = new Map<string, MarcadorFechaTurnos>();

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

  // ---------------------------------------------------------------- Hogar

  function crearHogar(entrada: { id?: string; zonaHoraria: string }): Hogar {
    try {
      // Intl valida la zona IANA
      new Intl.DateTimeFormat("en", { timeZone: entrada.zonaHoraria }).format(new Date());
    } catch {
      throw falloValidacion(`zona horaria inválida: ${entrada.zonaHoraria}`);
    }
    const hogar: Hogar = { id: entrada.id ?? deps.generarId(), zonaHoraria: entrada.zonaHoraria };
    hogares.set(hogar.id, hogar);
    return clonar(hogar);
  }

  // ---------------------------------------------------------------- Eventos

  function registrarEvento(entrada: EntradaRegistrarEvento): Evento {
    if (!entrada.registradoPor?.trim()) throw falloValidacion("registrado_por es obligatorio");
    const subtipo: SubtipoEvento = entrada.subtipo ?? null;
    validarDatosEvento(entrada.tipo, subtipo, entrada.datos);
    const nota = validarNotaLibre(entrada.nota);

    const ocurrido = instanteValido(entrada.ocurridoEn, "ocurrido_en");
    if (ocurrido.getTime() > deps.reloj.ahora().getTime() + MARGEN_FUTURO_MS) {
      throw falloValidacion("no se aceptan eventos con hora futura (margen de 5 minutos)");
    }
    const termina = entrada.terminaEn ? instanteValido(entrada.terminaEn, "termina_en") : null;
    if (termina && termina.getTime() < ocurrido.getTime()) {
      throw falloValidacion("termina_en no puede ser anterior a ocurrido_en");
    }
    const esIntervalo = entrada.tipo === "sueño" || subtipo === "pecho";
    if (termina && !esIntervalo) throw falloValidacion("solo el sueño y la toma de pecho llevan fin");

    // Un solo sueño abierto por bebé: el anterior se cierra en este inicio
    // y queda como "fin estimado" (operación atómica en el caso de uso).
    if (entrada.tipo === "sueño") {
      const abierto = [...eventos.values()].find(
        (e) => e.bebeId === entrada.bebeId && e.tipo === "sueño" && e.terminaEn === null && e.anuladoEn === null,
      );
      if (abierto && ocurrido.toISOString() < abierto.ocurridoEn) {
        // Un sueño abierto nuevo antes del que ya está abierto daría dos sueños abiertos;
        // uno ya cerrado en el pasado, en cambio, no cierra al actual.
        if (termina === null) {
          throw conflicto("el bebé ya tiene un sueño abierto que empezó después de este inicio");
        }
      } else if (abierto) {
        abierto.terminaEn = ocurrido.toISOString();
        abierto.datos = { ...(abierto.datos as { lugar?: string }), finEstimado: true } as Evento["datos"];
      }
    }

    const evento: Evento = {
      id: deps.generarId(),
      hogarId: entrada.hogarId,
      bebeId: entrada.bebeId,
      tipo: entrada.tipo,
      subtipo,
      ocurridoEn: ocurrido.toISOString(),
      terminaEn: termina ? termina.toISOString() : null,
      datos: clonar(entrada.datos),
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

  function sueñoAbierto(bebeId: string): Evento | null {
    const abierto = [...eventos.values()].find(
      (e) => e.bebeId === bebeId && e.tipo === "sueño" && e.terminaEn === null && e.anuladoEn === null,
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

  interface CambiosEvento {
    ocurridoEn?: string;
    terminaEn?: string | null;
    datos?: DatosEvento;
    nota?: string | null;
  }

  function corregirEvento(args: {
    eventoId: string; por: string; cambios: CambiosEvento;
  }): Evento {
    // Defensa en runtime: ni con un cast se puede cambiar la identidad.
    const cambios = args.cambios as CambiosEvento & Record<string, unknown>;
    for (const campo of ["tipo", "subtipo", "registradoPor", "creadoEn", "id", "hogarId", "bebeId"]) {
      if (campo in cambios) throw invariante(`el campo ${campo} de un evento no cambia`);
    }
    const evento = obtenerEvento(args.eventoId);
    if (evento.anuladoEn) throw invariante("un evento anulado no se puede corregir");
    // Validaciones del estado final antes de mutar nada.
    const esIntervalo = evento.tipo === "sueño" || evento.subtipo === "pecho";
    if (cambios.terminaEn !== undefined && cambios.terminaEn !== null && !esIntervalo) {
      throw falloValidacion("solo el sueño y la toma de pecho llevan fin");
    }
    if (evento.tipo === "sueño" && cambios.terminaEn === null && evento.terminaEn !== null) {
      const otroAbierto = [...eventos.values()].some(
        (e) => e.id !== evento.id && e.bebeId === evento.bebeId && e.tipo === "sueño"
          && e.terminaEn === null && e.anuladoEn === null,
      );
      if (otroAbierto) throw invariante("no puede haber dos sueños abiertos para el mismo bebé");
    }
    let cambioDeHora = false;
    if (cambios.ocurridoEn !== undefined) {
      const ocurrido = instanteValido(cambios.ocurridoEn, "ocurrido_en");
      if (ocurrido.getTime() > deps.reloj.ahora().getTime() + MARGEN_FUTURO_MS) {
        throw falloValidacion("no se aceptan eventos con hora futura (margen de 5 minutos)");
      }
      evento.ocurridoEn = ocurrido.toISOString();
      cambioDeHora = true;
    }
    if (cambios.terminaEn !== undefined) {
      evento.terminaEn = cambios.terminaEn === null
        ? null : instanteValido(cambios.terminaEn, "termina_en").toISOString();
    }
    if (cambios.datos !== undefined) {
      validarDatosEvento(evento.tipo, evento.subtipo, cambios.datos);
      evento.datos = clonar(cambios.datos);
    }
    if (cambios.nota !== undefined) evento.nota = validarNotaLibre(cambios.nota);
    evento.editadoEn = ahoraIso();
    evento.editadoPor = args.por;
    // Editar la hora fuera de la ventana del paso desvincula el cumplimiento.
    if (cambioDeHora) {
      const vinculado = [...pasosDia.values()].find((p) => p.eventoId === evento.id);
      const zona = zonaDe(evento.hogarId);
      if (vinculado && zona && !dentroDeVentana(vinculado, new Date(evento.ocurridoEn), zona)) {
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

  // ---------------------------------------------------------------- Rutina

  function crearRutina(entrada: {
    hogarId: string; bebeId: string; diasSemana: DiaSemana[]; nombre?: string | null;
  }): Rutina {
    if (!Array.isArray(entrada.diasSemana) || entrada.diasSemana.length === 0) {
      throw falloValidacion("la rutina necesita al menos un día de la semana");
    }
    const vistos = new Set<number>();
    for (const d of entrada.diasSemana) {
      if (!Number.isInteger(d) || d < 1 || d > 7) throw falloValidacion(`día de semana inválido: ${String(d)}`);
      if (vistos.has(d)) throw falloValidacion("los días de la semana no se pueden repetir");
      vistos.add(d);
    }
    for (const otra of rutinas.values()) {
      if (otra.eliminadaEn || otra.hogarId !== entrada.hogarId || otra.bebeId !== entrada.bebeId) continue;
      const choca = otra.diasSemana.some((d) => vistos.has(d));
      if (choca) throw conflicto("un día de la semana ya pertenece a otra rutina de este bebé");
    }
    const rutina: Rutina = {
      id: deps.generarId(), hogarId: entrada.hogarId, bebeId: entrada.bebeId,
      nombre: entrada.nombre ?? null,
      diasSemana: [...entrada.diasSemana].sort((a, b) => a - b),
      eliminadaEn: null,
    };
    rutinas.set(rutina.id, rutina);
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
    if (entrada.tolerancia !== undefined && ![30, 60, 90].includes(entrada.tolerancia)) {
      throw falloValidacion("la tolerancia del paso es 30, 60 o 90 minutos");
    }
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
    const orden = entrada.orden ?? (pasosDeRutina(rutina.id).length + 1) * 10;
    const paso: Paso = {
      id: deps.generarId(), rutinaId: rutina.id,
      tipoEsperado: entrada.tipoEsperado, subtipoEsperado: entrada.subtipoEsperado ?? null,
      horaLocal: entrada.horaLocal,
      duraciónInformativaMin: entrada.duraciónInformativaMin ?? null,
      etiqueta: entrada.etiqueta ?? null, orden,
      tolerancia: entrada.tolerancia ?? 60, avisar: entrada.avisar ?? false,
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
    const fusionado: EntradaPaso = {
      tipoEsperado: cambios.tipoEsperado ?? paso.tipoEsperado,
      subtipoEsperado: cambios.subtipoEsperado ?? paso.subtipoEsperado,
      horaLocal: cambios.horaLocal ?? paso.horaLocal,
      duraciónInformativaMin: cambios.duraciónInformativaMin ?? paso.duraciónInformativaMin,
      etiqueta: cambios.etiqueta ?? paso.etiqueta,
      orden: cambios.orden ?? paso.orden,
      tolerancia: cambios.tolerancia ?? paso.tolerancia,
      avisar: cambios.avisar ?? paso.avisar,
    };
    validarEntradaPaso(fusionado);
    Object.assign(paso, {
      tipoEsperado: fusionado.tipoEsperado, subtipoEsperado: fusionado.subtipoEsperado ?? null,
      horaLocal: fusionado.horaLocal, duraciónInformativaMin: fusionado.duraciónInformativaMin ?? null,
      etiqueta: fusionado.etiqueta ?? null, orden: fusionado.orden ?? paso.orden,
      tolerancia: fusionado.tolerancia ?? 60, avisar: fusionado.avisar ?? false,
    });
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
    if (entrada.rutinaAlternativaId && !rutinas.has(entrada.rutinaAlternativaId)) {
      throw noEncontrado(`no existe la rutina alternativa ${entrada.rutinaAlternativaId}`);
    }
    for (const agregado of entrada.pasosAgregados ?? []) validarEntradaPaso(agregado);
    for (const cambio of Object.values(entrada.cambiosPorPaso ?? {})) {
      if (cambio.horaLocal !== undefined) exigirHoraLocal(cambio.horaLocal, "hora del paso");
      if (cambio.tolerancia !== undefined && ![30, 60, 90].includes(cambio.tolerancia)) {
        throw falloValidacion("la tolerancia del paso es 30, 60 o 90 minutos");
      }
    }
    const excepcion: ExcepcionDeFecha = {
      id: deps.generarId(), hogarId: entrada.hogarId, bebeId: entrada.bebeId,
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

  function claveMarcador(hogarId: string, bebeId: string, fecha: string): string {
    return `${hogarId}|${bebeId}|${fecha}`;
  }

  function pasosDelDiaDe(hogarId: string, bebeId: string, fecha: string): PasoDelDia[] {
    return [...pasosDia.values()]
      .filter((p) => p.hogarId === hogarId && p.bebeId === bebeId && p.fecha === fecha)
      .sort((a, b) => a.orden - b.orden);
  }

  function materializarDia(entrada: { hogarId: string; bebeId: string; fecha: FechaLocal }): PasoDelDia[] {
    exigirFechaLocal(entrada.fecha);
    const clave = claveMarcador(entrada.hogarId, entrada.bebeId, entrada.fecha);
    if (marcadoresDia.has(clave)) return clonar(pasosDelDiaDe(entrada.hogarId, entrada.bebeId, entrada.fecha));

    const marcador: MarcadorDiaRutina = {
      id: deps.generarId(), hogarId: entrada.hogarId, bebeId: entrada.bebeId,
      fecha: entrada.fecha, creadoEn: ahoraIso(),
    };
    marcadoresDia.set(clave, marcador);

    const exc = excepcionPara(entrada.hogarId, entrada.bebeId, entrada.fecha);
    let rutina: Rutina | null = null;
    if (exc?.rutinaAlternativaId) rutina = rutinas.get(exc.rutinaAlternativaId) ?? null;
    if (!rutina && !exc?.rutinaAlternativaId) {
      const dia = diaDeSemana(entrada.fecha);
      rutina = [...rutinas.values()].find(
        (r) => !r.eliminadaEn && r.hogarId === entrada.hogarId && r.bebeId === entrada.bebeId
          && r.diasSemana.includes(dia as DiaSemana),
      ) ?? null;
    }

    const snapshot = (entradaPaso: EntradaPaso, claveOrigen: string): PasoDelDia => ({
      id: deps.generarId(), hogarId: entrada.hogarId, bebeId: entrada.bebeId, fecha: entrada.fecha,
      claveOrigen,
      tipoEsperado: entradaPaso.tipoEsperado,
      subtipoEsperado: entradaPaso.subtipoEsperado ?? null,
      horaLocal: entradaPaso.horaLocal,
      duraciónInformativaMin: entradaPaso.duraciónInformativaMin ?? null,
      etiqueta: entradaPaso.etiqueta ?? null,
      orden: entradaPaso.orden ?? 0,
      tolerancia: entradaPaso.tolerancia ?? 60,
      avisar: entradaPaso.avisar ?? false,
      eventoId: null, noOcurrioEn: null, noOcurrioPor: null, creadoEn: ahoraIso(),
    });

    if (rutina) {
      for (const paso of pasosDeRutina(rutina.id)) {
        if (exc?.saltarPasoIds.includes(paso.id)) continue;
        const cambio = exc?.cambiosPorPaso[paso.id];
        const delDia = snapshot(paso, paso.id);
        if (cambio?.horaLocal) delDia.horaLocal = cambio.horaLocal;
        if (cambio?.tolerancia) delDia.tolerancia = cambio.tolerancia;
        pasosDia.set(delDia.id, delDia);
      }
    }
    for (const agregado of exc?.pasosAgregados ?? []) {
      const delDia = snapshot(agregado, agregado.id);
      pasosDia.set(delDia.id, delDia);
    }
    return clonar(pasosDelDiaDe(entrada.hogarId, entrada.bebeId, entrada.fecha));
  }

  function aplicarExcepcionADiaMaterializado(excepcionId: string): PasoDelDia[] {
    const exc = excepciones.get(excepcionId);
    if (!exc) throw noEncontrado(`no existe la excepción de fecha ${excepcionId}`);
    if (!marcadoresDia.has(claveMarcador(exc.hogarId, exc.bebeId, exc.fecha))) {
      return materializarDia({ hogarId: exc.hogarId, bebeId: exc.bebeId, fecha: exc.fecha });
    }
    for (const delDia of pasosDelDiaDe(exc.hogarId, exc.bebeId, exc.fecha)) {
      const tocable = delDia.eventoId === null && delDia.noOcurrioEn === null;
      if (!tocable) continue;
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
      const delDia: PasoDelDia = {
        id: deps.generarId(), hogarId: exc.hogarId, bebeId: exc.bebeId, fecha: exc.fecha,
        claveOrigen: agregado.id, tipoEsperado: agregado.tipoEsperado,
        subtipoEsperado: agregado.subtipoEsperado ?? null, horaLocal: agregado.horaLocal,
        duraciónInformativaMin: agregado.duraciónInformativaMin ?? null,
        etiqueta: agregado.etiqueta ?? null, orden: agregado.orden ?? 0,
        tolerancia: agregado.tolerancia ?? 60, avisar: agregado.avisar ?? false,
        eventoId: null, noOcurrioEn: null, noOcurrioPor: null, creadoEn: ahoraIso(),
      };
      pasosDia.set(delDia.id, delDia);
    }
    return clonar(pasosDelDiaDe(exc.hogarId, exc.bebeId, exc.fecha));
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
    return clonar(pasosDelDiaDe(evento.hogarId, evento.bebeId, fecha).filter((p) =>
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
    const zona = zonaDe(evento.hogarId);
    if (zona && fechaLocalDe(new Date(evento.ocurridoEn), zona) !== pasoDia.fecha) {
      throw invariante("el evento es de otro día que el paso del día");
    }
    if (pasoDia.eventoId && pasoDia.eventoId !== evento.id) throw conflicto("el paso ya tiene un evento");
    const otroPaso = [...pasosDia.values()].find((p) => p.eventoId === evento.id && p.id !== pasoDia.id);
    if (otroPaso) throw conflicto("el evento ya cumple otro paso");
    pasoDia.eventoId = evento.id;
    return clonar(pasoDia);
  }

  function desvincularEventoDePaso(eventoId: string): void {
    obtenerEvento(eventoId);
    desvincularEvento(eventoId);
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
      nota: validarNotaLibre(entrada.nota),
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

  function crearBloque(entrada: {
    hogarId: string; bebeId: string; diaAncla: DiaSemana;
    inicioLocal: HoraLocal; finLocal: HoraLocal; responsables?: string[];
  }): Bloque {
    if (!Number.isInteger(entrada.diaAncla) || entrada.diaAncla < 1 || entrada.diaAncla > 7) {
      throw falloValidacion(`día ancla inválido: ${String(entrada.diaAncla)}`);
    }
    exigirHoraLocal(entrada.inicioLocal, "inicio del bloque");
    exigirHoraLocal(entrada.finLocal, "fin del bloque");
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

  function bloquesActivos(hogarId: string, bebeId: string): Bloque[] {
    return [...bloques.values()]
      .filter((b) => b.hogarId === hogarId && b.bebeId === bebeId && b.eliminadoEn === null);
  }

  function crearPlantillaDeTurnosPorDefecto(entrada: { hogarId: string; bebeId: string }): Bloque[] {
    const existentes = bloquesActivos(entrada.hogarId, entrada.bebeId);
    if (existentes.length > 0) return clonar(existentes);
    const franjas: [HoraLocal, HoraLocal][] = [["21:00", "08:00"], ["08:00", "14:00"], ["14:00", "21:00"]];
    const creados: Bloque[] = [];
    for (let dia = 1; dia <= 7; dia++) {
      for (const [inicioLocal, finLocal] of franjas) {
        creados.push(crearBloque({ ...entrada, diaAncla: dia as DiaSemana, inicioLocal, finLocal, responsables: [] }));
      }
    }
    return clonar(creados);
  }

  function intervaloDeBloque(bloque: Bloque, fechaAncla: FechaLocal, zona: string): { inicio: Date; fin: Date } {
    const inicio = instanteDesdeLocal(fechaAncla, bloque.inicioLocal, zona);
    const cruza = minutosDelDia(bloque.finLocal) <= minutosDelDia(bloque.inicioLocal);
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
    const clave = claveMarcador(entrada.hogarId, entrada.bebeId, entrada.fechaAncla);
    const diaPrevio = sumarDias(entrada.fechaAncla, -1);

    const candidatos: { fechaAncla: FechaLocal; bloque: Bloque; inicio: Date; fin: Date }[] = [];
    const agregarCandidatos = (fechaAncla: FechaLocal, soloCruzaMedianoche: boolean) => {
      for (const bloque of bloquesActivos(entrada.hogarId, entrada.bebeId)) {
        if (bloque.diaAncla !== diaDeSemana(fechaAncla)) continue;
        const cruza = minutosDelDia(bloque.finLocal) <= minutosDelDia(bloque.inicioLocal);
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

    const delDia = [...turnos.values()].filter(
      (t) => t.hogarId === entrada.hogarId && t.bebeId === entrada.bebeId
        && (t.fechaAncla === entrada.fechaAncla
          || (t.fechaAncla === diaPrevio && t.bloqueId !== null
            && (bloques.get(t.bloqueId)?.finLocal ?? "99:99") <= (bloques.get(t.bloqueId)?.inicioLocal ?? "00:00"))),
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

  function guardiaEn(instanteIso: string, bebeId?: string): string[] {
    const instante = parsearInstante(instanteIso, "instante").toISOString();
    const cubriendo = [...turnos.values()].filter(
      (t) => t.anuladoEn === null && t.inicio <= instante && instante < t.fin
        && (bebeId === undefined || t.bebeId === bebeId),
    );
    if (bebesCubiertos(cubriendo).length > 1) {
      throw invariante("hay varios bebés con guardia en ese instante: indicá el bebé");
    }
    const turno = cubriendo[0];
    return turno ? [...turno.responsables] : [];
  }
  function bebesCubiertos(lista: Turno[]): string[] {
    return [...new Set(lista.map((t) => t.bebeId))];
  }

  function editarTurno(args: {
    turnoId: string; responsables?: string[]; inicio?: string; fin?: string; nota?: string | null;
  }): Turno {
    if (args.nota !== undefined) validarNotaLibre(args.nota);
    const turno = obtenerTurno(args.turnoId);
    if (turno.anuladoEn) throw invariante("un turno anulado no se puede editar");
    const inicio = args.inicio ? parsearInstante(args.inicio, "inicio").toISOString() : turno.inicio;
    const fin = args.fin ? parsearInstante(args.fin, "fin").toISOString() : turno.fin;
    if (fin <= inicio) throw falloValidacion("el fin del turno debe ser posterior al inicio");
    const choca = [...turnos.values()].some(
      (t) => t.id !== turno.id && t.hogarId === turno.hogarId && t.bebeId === turno.bebeId
        && t.anuladoEn === null && solapan({ inicio, fin }, t),
    );
    if (choca) throw conflicto("el cambio solaparía otro turno activo del mismo bebé");
    if (args.responsables !== undefined) turno.responsables = validarResponsables(args.responsables);
    turno.inicio = inicio;
    turno.fin = fin;
    if (args.nota !== undefined) turno.nota = validarNotaLibre(args.nota);
    turno.origen = "excepción";
    return clonar(turno);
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
    crearBloque, obtenerBloque, crearPlantillaDeTurnosPorDefecto,
    materializarTurnos, listarTurnos, guardiaEn, editarTurno, anularTurno, soltarTurno,
    crearTarea, listarBandeja, listarParaHoy, esVencida, completarTarea, eliminarTarea,
    registrarEvento, corregirEvento, anularEvento, listarEventos, sueñoAbierto,
    crearRutina, agregarPaso, editarPaso, eliminarPaso, eliminarRutina,
    guardarExcepcionDeFecha, materializarDia, aplicarExcepcionADiaMaterializado,
    listarPasosDelDia, estadoPasoDelDia, marcarNoOcurrio,
    candidatosParaVincular, vincularEventoConPaso, desvincularEventoDePaso,
  };
}
