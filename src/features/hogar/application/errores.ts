import { ErrorServidor, type CodigoErrorServidor } from "../../../platform/servidor";
import { ErrorValidacion } from "./validacion";

const mensajes: Record<CodigoErrorServidor, string> = {
  "sin-conexion": "No hay conexión. Revisá tu red y probá de nuevo.",
  "alta-cerrada": "Este hogar ya fue creado. Ingresá con tu cuenta.",
  "datos-invalidos": "Revisá los datos e intentá de nuevo.",
  "contrasena-repetida": "Elegí una contraseña distinta de la anterior.",
  "credenciales-invalidas": "El email o la contraseña no coinciden.",
  "enlace-invalido": "El enlace venció o ya se usó. Pedí uno nuevo.",
  "sin-membresia": "Tu cuenta no tiene acceso a ningún hogar.",
  "demasiados-intentos": "Demasiados intentos. Esperá un momento y probá de nuevo.",
  "sin-permisos": "Solo el administrador puede gestionar las invitaciones.",
  "invitacion-repetida": "Ya hay una invitación pendiente para ese email.",
  "invitacion-inexistente": "No hay invitación pendiente para ese email.",
  "miembro-activo": "Ese email ya es parte del hogar.",
  "sin-invitacion": "La invitación venció o ya se usó. Pedí una nueva.",
  "error-servidor": "Algo salió mal. Probá de nuevo en un rato.",
};

export const mensajeEnlaceInvalido = mensajes["enlace-invalido"];

export function mensajeDeError(e: unknown): string {
  if (e instanceof ErrorValidacion) return e.message;
  return mensajes[e instanceof ErrorServidor ? e.codigo : "error-servidor"];
}

export function erroresPorCampo(e: unknown): Record<string, string | undefined> | undefined {
  return e instanceof ErrorValidacion ? { ...e.errores } : undefined;
}

export function codigoDeError(e: unknown): CodigoErrorServidor | undefined {
  return e instanceof ErrorServidor ? e.codigo : undefined;
}
