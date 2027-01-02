import type {
  FilaRutina,
  SubtipoEvento,
  ToleranciaRutina,
  TipoEvento,
} from "../../../platform/servidor";

/** Días ISO (1 = lunes … 7 = domingo) con sus etiquetas de UI. */
export const DIAS: Array<{ iso: number; corto: string; nombre: string }> = [
  { iso: 1, corto: "L", nombre: "Lunes" },
  { iso: 2, corto: "M", nombre: "Martes" },
  { iso: 3, corto: "M", nombre: "Miércoles" },
  { iso: 4, corto: "J", nombre: "Jueves" },
  { iso: 5, corto: "V", nombre: "Viernes" },
  { iso: 6, corto: "S", nombre: "Sábado" },
  { iso: 7, corto: "D", nombre: "Domingo" },
];

export function nombreDia(iso: number): string {
  return DIAS.find((d) => d.iso === iso)?.nombre ?? `Día ${iso}`;
}

/** Nombre visible de una rutina; el nombre es opcional. */
export function nombreRutina(rutina: FilaRutina): string {
  return rutina.nombre ?? "Rutina sin nombre";
}

/** Etiquetas de los tipos de paso; coinciden con las de la cronología. */
export const ETIQUETAS_TIPO: Record<TipoEvento, string> = {
  toma: "Toma",
  "pañal": "Pañal",
  sueño: "Sueño",
  salud: "Salud",
  crecimiento: "Crecimiento",
  nota: "Nota",
};

/** Subtipos que tienen tipo de paso; el resto solo admite null (D3). */
export const SUBTIPOS_POR_TIPO: Partial<Record<TipoEvento, NonNullable<SubtipoEvento>[]>> = {
  toma: ["pecho", "biberón"],
  salud: ["medicación", "temperatura", "síntoma"],
};

export const ETIQUETAS_SUBTIPO: Record<string, string> = {
  pecho: "Pecho",
  "biberón": "Biberón",
  "medicación": "Medicación",
  temperatura: "Temperatura",
  síntoma: "Síntoma",
};

export const TOLERANCIAS_OPCIONES: ToleranciaRutina[] = [30, 60, 90];