import { esFechaLocal, esZonaHoraria, momentoLocal } from "../../../shared/lib/tiempo";
import type { DatosAlta } from "./hogar";

export const LARGO_MINIMO_CONTRASENA = 8;
export const LARGO_MAXIMO_NOMBRE = 80;

export class ErrorValidacion extends Error {
  readonly codigo = "datos-invalidos";
  readonly campo: keyof DatosAlta;

  constructor(campo: keyof DatosAlta, mensaje: string) {
    super(mensaje);
    this.name = "ErrorValidacion";
    this.campo = campo;
  }
}

export function validarEmail(valor: string): string {
  const email = valor.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ErrorValidacion("email", "Revisá el email.");
  }
  return email;
}

export function validarContrasena(valor: string): string {
  if (valor.length < LARGO_MINIMO_CONTRASENA) {
    throw new ErrorValidacion(
      "contrasena",
      `La contraseña necesita al menos ${LARGO_MINIMO_CONTRASENA} caracteres.`,
    );
  }
  return valor;
}

function validarNombre(campo: "nombreCuidador" | "nombreBebe", valor: string): string {
  const nombre = valor.trim();
  if (!nombre) throw new ErrorValidacion(campo, "Completá este nombre.");
  if (nombre.length > LARGO_MAXIMO_NOMBRE) {
    throw new ErrorValidacion(campo, `Usá hasta ${LARGO_MAXIMO_NOMBRE} caracteres.`);
  }
  return nombre;
}

export function validarAlta(datos: DatosAlta, ahora: Date): DatosAlta {
  const email = validarEmail(datos.email);
  const contrasena = validarContrasena(datos.contrasena);
  const nombreCuidador = validarNombre("nombreCuidador", datos.nombreCuidador);
  const nombreBebe = validarNombre("nombreBebe", datos.nombreBebe);
  if (!esZonaHoraria(datos.zonaHoraria)) {
    throw new ErrorValidacion("zonaHoraria", "Elegí una zona horaria válida.");
  }
  if (!esFechaLocal(datos.fechaNacimiento)) {
    throw new ErrorValidacion("fechaNacimiento", "Elegí la fecha de nacimiento.");
  }
  if (datos.fechaNacimiento > momentoLocal(ahora, datos.zonaHoraria).fecha) {
    throw new ErrorValidacion("fechaNacimiento", "La fecha de nacimiento no puede ser futura.");
  }
  return { ...datos, email, contrasena, nombreCuidador, nombreBebe };
}
