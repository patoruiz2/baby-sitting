/** Fuente de la hora actual; los casos de uso la reciben inyectada. */
export interface Reloj {
  ahora(): Date;
}

export const relojDelSistema: Reloj = { ahora: () => new Date() };

/** Zona horaria IANA detectada en el dispositivo. */
export function zonaHorariaDelDispositivo(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}
