import { useState, type FormEvent } from "react";
import { campoDeError, codigoDeError, mensajeDeError } from "../application/errores";

interface ErrorEnvio {
  mensaje: string;
  campo?: string;
  codigo?: string;
}

export function useEnvio(accion: (valor: (campo: string) => string) => Promise<void>) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<ErrorEnvio | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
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

  function onChange(e: FormEvent<HTMLFormElement>) {
    if (error?.campo && (e.target as HTMLInputElement).name === error.campo) setError(null);
  }

  return {
    formulario: { onSubmit, onChange, noValidate: true, className: "flex flex-col gap-4" },
    enviando,
    codigoError: error?.codigo,
    errorDe: (campo: string) => (error?.campo === campo ? error.mensaje : undefined),
    errorGeneral: error && !error.campo ? error.mensaje : undefined,
  };
}
