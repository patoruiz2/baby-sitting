import { falloValidacion } from "./errores.js";

/** Reloj inyectable: único lugar del que sale "ahora" (spec, Testing Decisions). */
export interface Reloj {
  ahora(): Date;
}

export const relojDelSistema: Reloj = { ahora: () => new Date() };

export type FechaLocal = string; // "AAAA-MM-DD"
export type HoraLocal = string; // "HH:MM"

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

export function esFechaLocal(valor: string): boolean {
  if (!RE_FECHA.test(valor)) return false;
  const d = new Date(`${valor}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === valor;
}

export function esHoraLocal(valor: string): boolean {
  return RE_HORA.test(valor);
}

export function exigirFechaLocal(valor: string, campo = "fecha"): FechaLocal {
  if (!esFechaLocal(valor)) throw falloValidacion(`${campo} debe ser AAAA-MM-DD válido`);
  return valor;
}

export function exigirHoraLocal(valor: string, campo = "hora"): HoraLocal {
  if (!esHoraLocal(valor)) throw falloValidacion(`${campo} debe ser HH:MM válido`);
  return valor;
}

/** Día de la semana 1–7 (lunes=1 … domingo=7), calculado sobre la fecha local. */
export function diaDeSemana(fecha: FechaLocal): number {
  const d = new Date(`${fecha}T00:00:00.000Z`);
  const dia = d.getUTCDay(); // 0 domingo
  return dia === 0 ? 7 : dia;
}

export function sumarDias(fecha: FechaLocal, dias: number): FechaLocal {
  const d = new Date(`${fecha}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Fecha local (AAAA-MM-DD) de un instante en una zona horaria IANA. */
export function fechaLocalDe(instante: Date, zonaHoraria: string): FechaLocal {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: zonaHoraria, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(instante);
  const valor = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? "";
  return `${valor("year")}-${valor("month")}-${valor("day")}`;
}

function offsetDeZona(instante: Date, zonaHoraria: string): number {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: zonaHoraria, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(instante);
  const v = (t: string) => Number(partes.find((p) => p.type === t)?.value);
  const comoUtc = Date.UTC(v("year")!, v("month")! - 1, v("day")!, v("hour")!, v("minute")!, v("second")!);
  return comoUtc - Math.floor(instante.getTime() / 1000) * 1000;
}

/** Instante UTC que corresponde a una fecha+hora local en la zona del hogar. */
export function instanteDesdeLocal(fecha: FechaLocal, hora: HoraLocal, zonaHoraria: string): Date {
  const [y, m, d] = fecha.split("-").map(Number);
  const [hh, mm] = hora.split(":").map(Number);
  const comoUtc = Date.UTC(y!, m! - 1, d!, hh!, mm!, 0);
  // Dos pasadas alcanzan incluso cerca de un cambio de horario.
  let instante = comoUtc;
  for (let i = 0; i < 2; i++) {
    instante = comoUtc - offsetDeZona(new Date(instante), zonaHoraria);
  }
  return new Date(instante);
}

/** Minutos desde medianoche local de una "HH:MM". */
export function minutosDelDia(hora: HoraLocal): number {
  const [h, m] = hora.split(":").map(Number);
  return h! * 60 + m!;
}

/** Precisión de minuto: trunca segundos y milisegundos (spec: `ocurrido_en`). */
export function truncarAMinuto(instante: Date): Date {
  const d = new Date(instante.getTime());
  d.setUTCSeconds(0, 0);
  return d;
}

export function parsearInstante(valor: string, campo: string): Date {
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) throw falloValidacion(`${campo} debe ser una fecha/hora válida`);
  return d;
}
