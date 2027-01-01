/** Reglas de tiempo de los eventos: precisión de minuto y margen de reloj. */

/** Margen tolerado entre el reloj del dispositivo y el servidor: 5 minutos. */
export const MARGEN_RELOJ_MS = 5 * 60 * 1000;

export type CodigoErrorEvento = "hora-futura";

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