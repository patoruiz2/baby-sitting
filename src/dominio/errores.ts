export type CodigoErrorDominio =
  | "validacion"
  | "no-encontrado"
  | "conflicto"
  | "invariante";

export class ErrorDominio extends Error {
  readonly codigo: CodigoErrorDominio;
  constructor(codigo: CodigoErrorDominio, mensaje: string) {
    super(mensaje);
    this.name = "ErrorDominio";
    this.codigo = codigo;
  }
}

export function falloValidacion(mensaje: string): ErrorDominio {
  return new ErrorDominio("validacion", mensaje);
}
export function noEncontrado(mensaje: string): ErrorDominio {
  return new ErrorDominio("no-encontrado", mensaje);
}
export function conflicto(mensaje: string): ErrorDominio {
  return new ErrorDominio("conflicto", mensaje);
}
export function invariante(mensaje: string): ErrorDominio {
  return new ErrorDominio("invariante", mensaje);
}
