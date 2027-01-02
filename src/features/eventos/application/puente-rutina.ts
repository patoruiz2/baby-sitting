import type { FilaEvento } from "../../../platform/servidor";

/**
 * Puente entre la feature eventos y la rutina (ticket-05, D2): el puerto se
 * define acá y lo implementa la feature rutina, inyectada desde
 * `src/app/servicios.ts`. Eventos nunca importa el módulo rutina: así cada
 * feature depende de un contrato y no del otro.
 */
export interface PuenteRutina {
  /**
   * Emparejamiento automático al crearse un evento (D8): si hay un único paso
   * del día candidato (mismo tipo, subtipo esperado si lo define, dentro de
   * ±tolerancia), lo vincula. 0 o 2+ candidatos no eligen ninguno.
   */
  emparejarEvento(evento: FilaEvento): Promise<void>;
  /** Desvincula el paso del día al anularse o deshacerse un evento. */
  desvincularPorEvento(eventoId: string): Promise<void>;
  /**
   * Reemparejamiento tras corregir la hora de un evento vinculado: dentro de
   * la tolerancia el vínculo se mantiene (`null`); fuera, se desvincula y se
   * devuelve el desvío en minutos (con signo) para que la UI avise al guardar.
   */
  reemparejarPorCorreccion(evento: FilaEvento, nuevaHora: Date): Promise<number | null>;
}