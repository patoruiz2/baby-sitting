import type { EstadoPaso, FilaPasoDia, SubtipoEvento, TipoEvento } from "../../../platform/servidor";

/**
 * Textos de los pasos del día para la vista "Hoy" (ticket-05, commit 6).
 * La feature eventos no importa la rutina: estas etiquetas son su propia
 * copia del vocabulario visible (las de plantilla viven en `texto-rutina`).
 */

/** Etiquetas de los tipos de paso; coinciden con las de la cronología. */
export const ETIQUETAS_TIPO_PASO: Record<TipoEvento, string> = {
  toma: "Toma",
  "pañal": "Pañal",
  sueño: "Sueño",
  salud: "Salud",
  crecimiento: "Crecimiento",
  nota: "Nota",
};

const ETIQUETAS_SUBTIPO_PASO: Record<string, string> = {
  pecho: "Pecho",
  "biberón": "Biberón",
  "medicación": "Medicación",
  temperatura: "Temperatura",
  síntoma: "Síntoma",
};

/** Texto corto de un paso pendiente: tipo (+ subtipo esperado) + etiqueta. */
export function describirPaso(paso: FilaPasoDia): string {
  let texto = ETIQUETAS_TIPO_PASO[paso.tipo];
  if (paso.subtipo_esperado) {
    const subtipo: SubtipoEvento = paso.subtipo_esperado;
    texto += ` · ${ETIQUETAS_SUBTIPO_PASO[subtipo] ?? subtipo}`;
  }
  if (paso.etiqueta) texto += ` · ${paso.etiqueta}`;
  return texto;
}

/** Chip de estado para la cronología; null si no hace falta (esperando). */
export function chipEstadoPaso(estado: EstadoPaso): string | null {
  switch (estado) {
    case "sin registro":
      return "Sin registro";
    case "no ocurrió":
      return "No ocurrió";
    default:
      return null;
  }
}