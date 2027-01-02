/** Reglas de tiempo y de datos de los eventos. */

/** Margen tolerado entre el reloj del dispositivo y el servidor: 5 minutos. */
export const MARGEN_RELOJ_MS = 5 * 60 * 1000;

/** Máximo de la nota libre y del texto de una Nota (D4 del ticket-04). */
export const NOTA_MAX = 250;

export type CodigoErrorEvento =
  | "hora-futura"
  | "datos-invalidos"
  | "nota-muy-larga"
  | "crecimiento-vacio"
  | "evento-anulado"
  | "sueno-abierto";

export class ErrorEvento extends Error {
  readonly codigo: CodigoErrorEvento;

  constructor(codigo: CodigoErrorEvento, mensaje: string) {
    super(mensaje);
    this.name = "ErrorEvento";
    this.codigo = codigo;
  }
}

/** `ocurrido_en` tiene precisión de minuto: se trunca, no se redondea. */
export function truncarAMinuto(instante: Date): Date {
  return new Date(Math.floor(instante.getTime() / 60_000) * 60_000);
}

/** No se aceptan eventos con hora futura más allá del margen de reloj. */
export function validarHora(ocurridoEn: Date, ahora: Date): void {
  if (ocurridoEn.getTime() > ahora.getTime() + MARGEN_RELOJ_MS) {
    throw new ErrorEvento("hora-futura", "La hora del evento no puede ser futura.");
  }
}

/**
 * Parsea un número con coma o punto decimal ("37,5" → 37.5). Acepta como máximo
 * `decimales` decimales; rechaza vacío, más decimales de los permitidos, texto
 * no numérico y fuera de rango. Devuelve el número canónico o null si no es válido.
 */
export function parsearNumero(texto: string, min: number, max: number, decimales = 1): number | null {
  const limpio = texto.trim().replace(",", ".");
  const patron = decimales === 0 ? /^\d{1,4}$/ : new RegExp(`^\\d{1,3}(\\.\\d{1,${decimales}})?$`);
  if (limpio === "" || !patron.test(limpio)) return null;
  const valor = Number(limpio);
  if (!Number.isFinite(valor) || valor < min || valor > max) return null;
  return valor;
}

/** Valida la nota libre: hasta 250 caracteres (D4). */
export function validarNota(nota: string | null | undefined): void {
  if (nota !== null && nota !== undefined && nota.length > NOTA_MAX) {
    throw new ErrorEvento("nota-muy-larga", "La nota no puede superar los 250 caracteres.");
  }
}
