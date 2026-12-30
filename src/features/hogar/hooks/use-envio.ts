import { useState, type FormEvent } from "react";
import { campoDeError, codigoDeError, mensajeDeError } from "../application/hogar";

export interface ErrorEnvio {
  mensaje: string;
  campo?: string;
  codigo?: string;
}

export function useEnvio(accion: (datos: (campo: string) => string) => Promise<void>) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<ErrorEnvio | null>(null);

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (enviando) return;
    const datos = new FormData(e.currentTarget);
    setEnviando(true);
    setError(null);
    try {
      await accion((campo) => String(datos.get(campo) ?? ""));
    } catch (err) {
      setError({ mensaje: mensajeDeError(err), campo: campoDeError(err), codigo: codigoDeError(err) });
    } finally {
      setEnviando(false);
    }
  }

  return {
    enviar,
    enviando,
    error,
    errorDe: (campo: string) => (error?.campo === campo ? error.mensaje : undefined),
    errorGeneral: error && !error.campo ? error.mensaje : undefined,
  };
}
