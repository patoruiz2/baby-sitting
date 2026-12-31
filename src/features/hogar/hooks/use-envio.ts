import { useState, type FormEvent } from "react";
import { codigoDeError, erroresPorCampo, mensajeDeError } from "../application/errores";

interface ErrorEnvio {
  mensaje: string;
  campos?: Record<string, string | undefined>;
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
      setError({ mensaje: mensajeDeError(err), campos: erroresPorCampo(err), codigo: codigoDeError(err) });
    } finally {
      setEnviando(false);
    }
  }

  function onChange(e: FormEvent<HTMLFormElement>) {
    const campo = (e.target as HTMLInputElement).name;
    if (error?.campos?.[campo]) setError({ ...error, campos: { ...error.campos, [campo]: undefined } });
  }

  return {
    formulario: { onSubmit, onChange, noValidate: true, className: "flex flex-col gap-4" },
    enviando,
    codigoError: error?.codigo,
    errorDe: (campo: string) => error?.campos?.[campo],
    errorGeneral: error && !error.campos ? error.mensaje : undefined,
  };
}
