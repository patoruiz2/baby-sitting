import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { mensajeDeError } from "../application/errores";
import {
  type Credenciales,
  type DatosAlta,
  type EstadoAcceso,
  type Hogar,
  type ModuloHogar,
} from "../application/hogar";

export type { Hogar, ModuloHogar };

export type VistaAcceso =
  | EstadoAcceso
  | { tipo: "cargando" }
  | { tipo: "recuperacion" }
  | { tipo: "nueva-contrasena"; token: string }
  | { tipo: "error"; mensaje: string };

export const ContextoHogar = createContext<ModuloHogar | null>(null);

export function useModuloHogar(): ModuloHogar {
  const modulo = useContext(ContextoHogar);
  if (!modulo) throw new Error("Falta AccesoHogar");
  return modulo;
}

export type Acceso = ReturnType<typeof useAcceso>;

export function useAcceso(modulo: ModuloHogar, tokenRecuperacion: string | null) {
  const [vista, setVista] = useState<VistaAcceso>(
    tokenRecuperacion ? { tipo: "nueva-contrasena", token: tokenRecuperacion } : { tipo: "cargando" },
  );
  const [intento, setIntento] = useState(tokenRecuperacion ? 0 : 1);

  useEffect(() => {
    if (intento === 0) return;
    let vigente = true;
    modulo.abrir().then(
      (estado) => vigente && setVista(estado),
      (e) => vigente && setVista({ tipo: "error", mensaje: mensajeDeError(e) }),
    );
    return () => {
      vigente = false;
    };
  }, [modulo, intento]);

  const reintentar = useCallback(() => {
    setVista({ tipo: "cargando" });
    setIntento((n) => n + 1);
  }, []);

  const entrar = (hogar: Hogar) => setVista({ tipo: "hogar", hogar });

  return {
    vista,
    reintentar,
    irAIngreso: () => setVista({ tipo: "ingreso" }),
    irARecuperacion: () => setVista({ tipo: "recuperacion" }),
    fundarHogar: async (datos: DatosAlta) => entrar(await modulo.fundarHogar(datos)),
    ingresar: async (c: Credenciales) => entrar(await modulo.ingresar(c)),
    pedirRecuperacion: modulo.pedirRecuperacion,
    restablecerContrasena: async (token: string, contrasena: string) =>
      entrar(await modulo.restablecerContrasena(token, contrasena)),
  };
}
