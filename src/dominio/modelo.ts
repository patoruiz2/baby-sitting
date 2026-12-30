import { falloValidacion } from "./errores.js";
import type { FechaLocal, HoraLocal } from "./tiempo.js";

/**
 * Modelo de dominio del ticket 01 (evento, rutina, turno, tarea) con el
 * vocabulario de GLOSSARY.md. Los instantes se guardan como ISO UTC;
 * las fechas/horas locales como "AAAA-MM-DD" / "HH:MM" en la zona del hogar.
 */

export interface Hogar {
  id: string;
  zonaHoraria: string; // IANA
}

export interface Bebe {
  id: string;
  hogarId: string;
  nombre: string;
  fechaNacimiento: FechaLocal;
}

// ---------------------------------------------------------------- Evento

export type TipoEvento = "toma" | "pañal" | "sueño" | "salud" | "crecimiento" | "nota";

export type SubtipoEvento =
  | "pecho" | "biberón" // toma
  | "medicación" | "temperatura" | "síntoma" // salud
  | null;

export type Lado = "izq" | "der" | "ambos";

export interface DatosTomaPecho { lado: Lado }
export interface DatosTomaBiberon { volumenMl: number; contenido: "leche_materna" | "fórmula" }
export interface DatosPañal { contenido: "pis" | "popo" | "ambos" }
export interface DatosSueño { lugar?: "cuna" | "coche" | "pecho" | "otro"; finEstimado: boolean }
export interface DatosSaludMedicacion {
  nombre: string; dosis: number; unidad: "mg" | "ml" | "gotas"; vía?: string;
}
export interface DatosSaludTemperatura {
  valorC: number; método?: "axilar" | "rectal" | "ótico" | "frontal";
}
export interface DatosSaludSintoma {
  descripción: string; intensidad?: "leve" | "moderada" | "fuerte";
}
export interface DatosCrecimiento { pesoKg?: number; tallaCm?: number; perimetroCm?: number }
export interface DatosNota { texto: string; categoría: "hito" | "vacuna" | "otro" }

export type DatosEvento =
  | DatosTomaPecho | DatosTomaBiberon | DatosPañal | DatosSueño
  | DatosSaludMedicacion | DatosSaludTemperatura | DatosSaludSintoma
  | DatosCrecimiento | DatosNota;

export interface Evento {
  id: string;
  hogarId: string;
  bebeId: string;
  tipo: TipoEvento;
  subtipo: SubtipoEvento;
  ocurridoEn: string; // ISO UTC, precisión de minuto
  terminaEn: string | null; // solo intervalos (sueño, toma de pecho)
  datos: DatosEvento;
  nota: string | null; // máx. 500
  registradoPor: string;
  creadoEn: string;
  editadoEn: string | null;
  editadoPor: string | null;
  anuladoEn: string | null;
  anuladoPor: string | null;
}

// ---------------------------------------------------------------- Rutina

export type DiaSemana = 1 | 2 | 3 | 4 | 5 | 6 | 7; // lunes … domingo
export type ToleranciaMinutos = 30 | 60 | 90;

export interface Rutina {
  id: string;
  hogarId: string;
  bebeId: string;
  nombre: string | null;
  diasSemana: DiaSemana[];
  eliminadaEn: string | null;
}

export interface Paso {
  id: string;
  rutinaId: string;
  tipoEsperado: TipoEvento;
  subtipoEsperado: SubtipoEvento;
  horaLocal: HoraLocal;
  duraciónInformativaMin: number | null;
  etiqueta: string | null;
  orden: number;
  tolerancia: ToleranciaMinutos;
  avisar: boolean;
  eliminadoEn: string | null;
}

export interface PasoDelDia {
  id: string;
  hogarId: string;
  bebeId: string;
  fecha: FechaLocal;
  /** Paso de plantilla de origen; null si lo agregó una excepción de fecha. */
  claveOrigen: string;
  // snapshot de los campos del paso al materializar
  tipoEsperado: TipoEvento;
  subtipoEsperado: SubtipoEvento;
  horaLocal: HoraLocal;
  duraciónInformativaMin: number | null;
  etiqueta: string | null;
  orden: number;
  tolerancia: ToleranciaMinutos;
  avisar: boolean;
  eventoId: string | null;
  noOcurrioEn: string | null;
  noOcurrioPor: string | null;
  creadoEn: string;
}

export interface MarcadorDiaRutina {
  id: string;
  hogarId: string;
  bebeId: string;
  fecha: FechaLocal;
  creadoEn: string;
}

export type EstadoPasoDelDia = "esperando" | "cumplido" | "sin registro" | "no ocurrió";

// ---------------------------------------------------------------- Turnos

export interface Bloque {
  id: string;
  hogarId: string;
  bebeId: string;
  diaAncla: DiaSemana;
  inicioLocal: HoraLocal;
  finLocal: HoraLocal; // si es <= inicio, cae al día siguiente
  responsables: string[]; // conjunto vacío = sin guardia; dos = ambos
  eliminadoEn: string | null;
}

export interface Turno {
  id: string;
  hogarId: string;
  bebeId: string;
  fechaAncla: FechaLocal;
  bloqueId: string | null;
  inicio: string; // ISO UTC
  fin: string; // ISO UTC
  responsables: string[]; // vacío = sin guardia; dos = ambos (un solo turno)
  nota: string | null; // máx. 500
  origen: "plantilla" | "excepción";
  anuladoEn: string | null;
  anuladoPor: string | null;
  creadoEn: string;
}

export interface MarcadorFechaTurnos {
  id: string;
  hogarId: string;
  bebeId: string;
  fechaAncla: FechaLocal;
  creadoEn: string;
}

// ---------------------------------------------------------------- Tarea

export interface Tarea {
  id: string;
  hogarId: string;
  titulo: string;
  nota: string | null;
  fecha: FechaLocal | null; // null = Bandeja
  completadaEn: string | null;
  completadaPor: string | null;
  eliminadoEn: string | null;
  creadoEn: string;
}

// ------------------------------------------------------- validación de datos

function esNumeroConUnDecimal(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && Math.abs(n * 10 - Math.round(n * 10)) < 1e-9;
}
function esEnteroPositivo(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n > 0;
}
function esTextoNoVacio(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}
function unoDe<V>(v: unknown, valores: readonly V[]): v is V {
  return valores.includes(v as V);
}

export function validarDatosEvento(
  tipo: TipoEvento, subtipo: SubtipoEvento, datos: DatosEvento,
): void {
  const d = datos as unknown as Record<string, unknown>;
  const falla = (msg: string) => { throw falloValidacion(msg); };

  switch (tipo) {
    case "toma":
      if (subtipo === "pecho") {
        if (!unoDe(d.lado, ["izq", "der", "ambos"] as const)) falla("la toma de pecho lleva lado: izq, der o ambos");
      } else if (subtipo === "biberón") {
        if (!esEnteroPositivo(d.volumenMl)) falla("el biberón lleva volumen_ml entero > 0");
        if (!unoDe(d.contenido, ["leche_materna", "fórmula"] as const)) falla("contenido del biberón inválido");
      } else falla("la toma lleva subtipo pecho o biberón");
      break;
    case "pañal":
      if (subtipo !== null) falla("el pañal no lleva subtipo");
      if (!unoDe(d.contenido, ["pis", "popo", "ambos"] as const)) falla("el pañal lleva contenido: pis, popo o ambos");
      break;
    case "sueño":
      if (subtipo !== null) falla("el sueño no lleva subtipo");
      if (d.lugar !== undefined && !unoDe(d.lugar, ["cuna", "coche", "pecho", "otro"] as const)) falla("lugar del sueño inválido");
      if (typeof d.finEstimado !== "boolean") falla("el sueño lleva fin_estimado booleano");
      break;
    case "salud":
      if (subtipo === "medicación") {
        if (!esTextoNoVacio(d.nombre)) falla("la medicación lleva nombre");
        if (!(typeof d.dosis === "number" && Number.isFinite(d.dosis) && d.dosis > 0)) falla("la medicación lleva dosis > 0");
        if (!unoDe(d.unidad, ["mg", "ml", "gotas"] as const)) falla("unidad de medicación inválida");
      } else if (subtipo === "temperatura") {
        if (!esNumeroConUnDecimal(d.valorC)) falla("la temperatura lleva valor_c con un decimal");
        if (d.método !== undefined && !unoDe(d.método, ["axilar", "rectal", "ótico", "frontal"] as const)) falla("método de temperatura inválido");
      } else if (subtipo === "síntoma") {
        if (!esTextoNoVacio(d.descripción)) falla("el síntoma lleva descripción");
        if (d.intensidad !== undefined && !unoDe(d.intensidad, ["leve", "moderada", "fuerte"] as const)) falla("intensidad inválida");
      } else falla("salud lleva subtipo medicación, temperatura o síntoma");
      break;
    case "crecimiento": {
      if (subtipo !== null) falla("el crecimiento no lleva subtipo");
      const alguno = ["pesoKg", "tallaCm", "perimetroCm"].some((k) => d[k] !== undefined);
      if (!alguno) falla("el crecimiento lleva al menos uno de peso, talla o perímetro");
      for (const k of ["pesoKg", "tallaCm", "perimetroCm"]) {
        if (d[k] !== undefined && !(esNumeroConUnDecimal(d[k]) && (d[k] as number) > 0)) {
          falla(`${k} lleva un decimal mayor que cero`);
        }
      }
      break;
    }
    case "nota":
      if (subtipo !== null) falla("la nota no lleva subtipo");
      if (!esTextoNoVacio(d.texto)) falla("la nota lleva texto");
      if (!unoDe(d.categoría, ["hito", "vacuna", "otro"] as const)) falla("categoría de nota inválida");
      break;
    default:
      falla(`tipo de evento fuera del catálogo cerrado: ${String(tipo)}`);
  }
}

export function validarNotaLibre(nota: string | null | undefined): string | null {
  if (nota === undefined || nota === null) return null;
  if (typeof nota !== "string" || [...nota].length > 500) {
    throw falloValidacion("la nota puede tener hasta 500 caracteres");
  }
  return nota;
}
