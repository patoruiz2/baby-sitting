import { esFechaLocal, esZonaHoraria, momentoLocal } from "../../../shared/lib/tiempo";
import type { DatosAlta } from "./hogar";

export const LARGO_MINIMO_CONTRASENA = 8;
export const LARGO_MAXIMO_NOMBRE = 80;

export type ErroresPorCampo = Partial<Record<keyof DatosAlta | "nombreInvitado", string>>;

export class ErrorValidacion extends Error {
  readonly codigo = "datos-invalidos";
  readonly campo: keyof DatosAlta | "nombreInvitado";
  readonly errores: ErroresPorCampo;

  constructor(
    campo: keyof DatosAlta | "nombreInvitado",
    mensaje: string,
    errores: ErroresPorCampo = { [campo]: mensaje },
  ) {
    super(mensaje);
    this.name = "ErrorValidacion";
    this.campo = campo;
    this.errores = errores;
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

function validarNombre(
  campo: "nombreCuidador" | "nombreBebe" | "nombreInvitado",
  valor: string,
): string {
  const nombre = valor.trim();
  if (!nombre) throw new ErrorValidacion(campo, "Completá este nombre.");
  if (nombre.length > LARGO_MAXIMO_NOMBRE) {
    throw new ErrorValidacion(campo, `Usá hasta ${LARGO_MAXIMO_NOMBRE} caracteres.`);
  }
  return nombre;
}

function validarNacimiento({ fechaNacimiento, zonaHoraria }: DatosAlta, ahora: Date): string {
  if (!esFechaLocal(fechaNacimiento)) {
    throw new ErrorValidacion("fechaNacimiento", "Elegí la fecha de nacimiento.");
  }
  if (esZonaHoraria(zonaHoraria) && fechaNacimiento > momentoLocal(ahora, zonaHoraria).fecha) {
    throw new ErrorValidacion("fechaNacimiento", "La fecha de nacimiento no puede ser futura.");
  }
  return fechaNacimiento;
}

function validarZona(zona: string): string {
  if (!esZonaHoraria(zona)) throw new ErrorValidacion("zonaHoraria", "Elegí una zona horaria válida.");
  return zona;
}

/** El nombre que el invitado escribe al aceptar: mismo criterio que los otros. */
export function validarNombreInvitado(valor: string): string {
  return validarNombre("nombreInvitado", valor);
}

/** Valida todos los campos y, si alguno falla, informa todos los errores juntos. */
export function validarAlta(datos: DatosAlta, ahora: Date): DatosAlta {
  const fallas: ErrorValidacion[] = [];
  const revisar = (validar: () => string) => {
    try {
      return validar();
    } catch (e) {
      if (!(e instanceof ErrorValidacion)) throw e;
      fallas.push(e);
      return "";
    }
  };
  const validos: DatosAlta = {
    email: revisar(() => validarEmail(datos.email)),
    contrasena: revisar(() => validarContrasena(datos.contrasena)),
    nombreCuidador: revisar(() => validarNombre("nombreCuidador", datos.nombreCuidador)),
    nombreBebe: revisar(() => validarNombre("nombreBebe", datos.nombreBebe)),
    fechaNacimiento: revisar(() => validarNacimiento(datos, ahora)),
    zonaHoraria: revisar(() => validarZona(datos.zonaHoraria)),
  };
  const [primera] = fallas;
  if (primera) {
    throw new ErrorValidacion(
      primera.campo,
      primera.message,
      Object.fromEntries(fallas.map((f) => [f.campo, f.message])),
    );
  }
  return validos;
}
