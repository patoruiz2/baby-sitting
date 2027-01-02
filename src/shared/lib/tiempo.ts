export interface MomentoLocal {
  /** `AAAA-MM-DD` */
  fecha: string;
  /** `HH:MM` en 24 horas */
  hora: string;
}

/** El formateador de fechas se arma una vez; reconstruirlo por llamada es caro. */
const formateadorFecha = new Intl.DateTimeFormat("es-AR", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "long",
});

export function esZonaHoraria(zona: string): boolean {
  if (!/^(UTC|[A-Za-z]+(\/[A-Za-z0-9_+-]+)+)$/.test(zona)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zona });
    return true;
  } catch {
    return false;
  }
}

export function zonasHorarias(): string[] {
  return Intl.supportedValuesOf("timeZone");
}

export function momentoLocal(instante: Date, zonaHoraria: string): MomentoLocal {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: zonaHoraria,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instante);
  // Con las partes pedidas arriba, year/month/day/hour/minute siempre están.
  const p = (tipo: string) => partes.find((x) => x.type === tipo)?.value ?? "";
  return {
    fecha: `${p("year")}-${p("month")}-${p("day")}`,
    hora: `${p("hour")}:${p("minute")}`,
  };
}

export function esFechaLocal(fecha: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false;
  const d = new Date(`${fecha}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(fecha);
}

/** Formatea una fecha de calendario, que no depende de ninguna zona horaria. */
export function formatearFecha(fecha: string): string {
  return formateadorFecha.format(new Date(`${fecha}T00:00:00Z`));
}

/** Duración legible en español rioplatense: "45 min", "2 h", "2 h 15 min". */
export function duracionCorta(minutos: number): string {
  const total = Math.max(0, Math.round(minutos));
  const horas = Math.floor(total / 60);
  const minutosResto = total % 60;
  if (horas === 0) return `${minutosResto} min`;
  if (minutosResto === 0) return `${horas} h`;
  return `${horas} h ${minutosResto} min`;
}

/** Desplazamiento (ms) de una zona horaria respecto de UTC en un instante. */
function desplazamientoMs(instante: Date, zonaHoraria: string): number {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: zonaHoraria,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instante);
  const p = (tipo: string) => partes.find((x) => x.type === tipo)?.value ?? "00";
  const muro = Date.UTC(
    Number(p("year")),
    Number(p("month")) - 1,
    Number(p("day")),
    Number(p("hour")),
    Number(p("minute")),
    Number(p("second")),
  );
  return muro - instante.getTime();
}

/**
 * Reconstruye el instante UTC a partir de una fecha y hora locales de una zona
 * horaria (`AAAA-MM-DD` + `HH:MM`). Inverso de `momentoLocal`, con un paso de
 * corrección para el desplazamiento (suficiente salvo bordes de cambio de hora).
 */
export function fechaHoraAInstante(fecha: string, hora: string, zonaHoraria: string): Date {
  const comoUtc = new Date(`${fecha}T${hora}:00Z`);
  return new Date(comoUtc.getTime() - desplazamientoMs(comoUtc, zonaHoraria));
}
