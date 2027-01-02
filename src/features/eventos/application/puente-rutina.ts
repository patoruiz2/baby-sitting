import type { EstadoPaso, FilaEvento, FilaPasoDia } from "../../../platform/servidor";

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

/** Un paso del día con su estado derivado (D5), para la vista "Hoy". */
export interface PasoDelDiaVista {
  paso: FilaPasoDia;
  estado: EstadoPaso;
  /** Instante esperado en UTC: fecha + hora local + zona del hogar. */
  instante: Date;
  /** Fin de la ventana de tolerancia en UTC: instante + tolerancia. */
  limite: Date;
}

/** Estado de una fecha completa: pasos, "Ahora toca" y avance (D5). */
export interface EstadoDelDiaVista {
  fecha: string;
  /** Pasos del día en orden de la plantilla. */
  pasos: PasoDelDiaVista[];
  /** El próximo paso pendiente; null si no queda ninguno. */
  proximo: PasoDelDiaVista | null;
  cumplidos: number;
  total: number;
}

/**
 * Lado de lectura de la rutina para la vista "Hoy" (ticket-05, commit 6):
 * materializar al abrir la fecha (D8), leer el estado derivado y las acciones
 * de la alerta "Sin registro" (D7). Lo implementa el módulo rutina y se
 * inyecta desde el composition root; la vista nunca lo importa directamente.
 */
export interface PuenteRutinaUI {
  /** Abre una fecha: materializa el día si hace falta y devuelve su estado. */
  materializarFecha(fecha: string): Promise<EstadoDelDiaVista>;
  /** Estado del día con los estados derivados en lectura (D5). */
  estadoDelDia(fecha: string): Promise<EstadoDelDiaVista>;
  /** Marca "No ocurrió" (D7); reversible con `deshacerNoOcurrio`. */
  marcarNoOcurrio(pasoId: string): Promise<void>;
  /** Deshacer de "No ocurrió": limpia la marca. */
  deshacerNoOcurrio(pasoId: string): Promise<void>;
  /**
   * Vinculación manual desde la alerta "Sin registro": el evento lo creó la
   * feature eventos con la hora real actual; la rutina solo enlaza.
   */
  vincularManual(pasoId: string, eventoId: string): Promise<void>;
  /** Se suscribe a los cambios locales para recargar la vista. */
  observarCambios(fn: () => void): () => void;
}