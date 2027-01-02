/** Reglas de tiempo y de datos de las rutinas (ticket-05). */

import type {
  FilaRutina,
  SubtipoEvento,
  ToleranciaRutina,
  TipoEvento,
} from "../../../platform/servidor";
import { esFechaLocal } from "../../../shared/lib/tiempo";

/** Máximo del nombre visible de una rutina. */
export const NOMBRE_MAX = 80;

/** Tolerancias válidas de un paso, en minutos (default 60). */
export const TOLERANCIAS: readonly ToleranciaRutina[] = [30, 60, 90];

export type CodigoErrorRutina =
  | "dias-invalidos"
  | "dias-solapados"
  | "nombre-muy-largo"
  | "hora-invalida"
  | "paso-invalido"
  | "tolerancia-invalida"
  | "duracion-invalida"
  | "etiqueta-muy-larga"
  | "orden-invalido"
  | "fecha-invalida"
  | "rutina-inexistente";

export class ErrorRutina extends Error {
  readonly codigo: CodigoErrorRutina;

  constructor(codigo: CodigoErrorRutina, mensaje: string) {
    super(mensaje);
    this.name = "ErrorRutina";
    this.codigo = codigo;
  }
}

/**
 * Día ISO de una fecha local (`AAAA-MM-DD`): 1 (lunes) a 7 (domingo).
 * Se evalúa al mediodía UTC para que el día del calendario no dependa de la
 * zona horaria del dispositivo.
 */
export function diaISO(fecha: string): number {
  const d = new Date(`${fecha}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new ErrorRutina("dias-invalidos", "Fecha inválida.");
  // getUTCDay: 0 (domingo) a 6 (sábado) → ISO: 7 (domingo), 1 (lunes) a 6 (sábado).
  return ((d.getUTCDay() + 6) % 7) + 1;
}

/** Valida el conjunto de días: 1-7, sin repetidos, al menos uno (D6). */
export function validarDias(dias: number[]): void {
  if (dias.length === 0) {
    throw new ErrorRutina("dias-invalidos", "La rutina necesita al menos un día.");
  }
  const unicos = new Set(dias);
  if (dias.some((d) => !Number.isInteger(d) || d < 1 || d > 7) || unicos.size !== dias.length) {
    throw new ErrorRutina(
      "dias-invalidos",
      "Los días deben ser del 1 (lunes) al 7 (domingo), sin repetidos.",
    );
  }
}

/** Solapamiento: un día pertenece a lo sumo a una rutina por bebé (criterio 1).
 * Compara contra las demás rutinas activas; la propia rutina se excluye. */
export function validarSinSolaparse(
  bebeId: string,
  dias: number[],
  otras: FilaRutina[],
  propiaId: string | null = null,
): void {
  const diasBuscados = new Set(dias);
  const pisa = otras.some(
    (r) =>
      r.bebe_id === bebeId &&
      r.id !== propiaId &&
      r.eliminado_en === null &&
      r.dias_semana.some((d) => diasBuscados.has(d)),
  );
  if (pisa) {
    throw new ErrorRutina(
      "dias-solapados",
      "Esos días ya pertenecen a otra rutina del mismo bebé.",
    );
  }
}

/** Valida el nombre opcional: hasta 80 caracteres. */
export function validarNombre(nombre: string | null): void {
  if (nombre !== null && nombre.length > NOMBRE_MAX) {
    throw new ErrorRutina("nombre-muy-largo", "El nombre no puede superar los 80 caracteres.");
  }
}

/** `hora` es reloj de pared local `HH:MM` (D6). */
export function validarHora(hora: string): void {
  if (!/^[0-9]{2}:[0-9]{2}$/.test(hora)) {
    throw new ErrorRutina("hora-invalida", "La hora debe tener el formato HH:MM.");
  }
  const [h, m] = hora.split(":").map(Number);
  if (h! > 23 || m! > 59) {
    throw new ErrorRutina("hora-invalida", "La hora debe tener el formato HH:MM.");
  }
}

export function validarTolerancia(tolerancia: number): void {
  if (!TOLERANCIAS.includes(tolerancia as ToleranciaRutina)) {
    throw new ErrorRutina("tolerancia-invalida", "La tolerancia debe ser 30, 60 o 90 minutos.");
  }
}

/** La duración informativa es opcional; si está, debe ser positiva. */
export function validarDuracion(duracion: number | null): void {
  if (duracion !== null && (!Number.isInteger(duracion) || duracion <= 0)) {
    throw new ErrorRutina("duracion-invalida", "La duración debe ser un número de minutos positivo.");
  }
}

export function validarEtiqueta(etiqueta: string | null): void {
  if (etiqueta !== null && etiqueta.length > NOMBRE_MAX) {
    throw new ErrorRutina("etiqueta-muy-larga", "La etiqueta no puede superar los 80 caracteres.");
  }
}

/** El orden dentro de la rutina es un entero no negativo. */
export function validarOrden(orden: number): void {
  if (!Number.isInteger(orden) || orden < 0) {
    throw new ErrorRutina("orden-invalido", "El orden debe ser un número entero no negativo.");
  }
}

/** Fecha local `AAAA-MM-DD` (el día corta a la medianoche local del hogar). */
export function validarFechaLocal(fecha: string): void {
  if (!esFechaLocal(fecha)) {
    throw new ErrorRutina("fecha-invalida", "La fecha debe tener el formato AAAA-MM-DD.");
  }
}

/** Consistencia del subtipo esperado con el tipo (D3, mismo criterio que los
 *  eventos y el check del servidor): el subtipo es opcional — null significa
 *  "basta el tipo" para el emparejamiento — y si se define debe corresponder
 *  al tipo: solo toma y salud tienen subtipos. */
export function validarSubtipo(tipo: TipoEvento, subtipo: SubtipoEvento): void {
  const valido =
    subtipo === null ||
    (tipo === "toma" && (subtipo === "pecho" || subtipo === "biberón")) ||
    (tipo === "salud" &&
      (subtipo === "medicación" || subtipo === "temperatura" || subtipo === "síntoma"));
  if (!valido) {
    throw new ErrorRutina(
      "paso-invalido",
      "El subtipo esperado no corresponde al tipo de paso.",
    );
  }
}

/** Valida todos los campos de un paso de plantilla (alta o parche completo). */
export function validarCamposPaso(campos: {
  tipo: TipoEvento;
  subtipo_esperado: SubtipoEvento;
  hora: string;
  duracion_min: number | null;
  etiqueta: string | null;
  orden: number;
  tolerancia_min: number;
}): void {
  validarSubtipo(campos.tipo, campos.subtipo_esperado);
  validarHora(campos.hora);
  validarDuracion(campos.duracion_min);
  validarEtiqueta(campos.etiqueta);
  validarOrden(campos.orden);
  validarTolerancia(campos.tolerancia_min);
}