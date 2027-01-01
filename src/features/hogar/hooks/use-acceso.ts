import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { mensajeDeError, mensajeEnlaceInvalido } from "../application/errores";
import {
  type Credenciales,
  type DatosAlta,
  type DatosInvitacion,
  type EstadoAcceso,
  type Hogar,
  type ModuloHogar,
} from "../application/hogar";

export type { Hogar, ModuloHogar };

export type VistaAcceso =
  | EstadoAcceso
  | { tipo: "cargando" }
  | { tipo: "recuperacion" }
  | { tipo: "nueva-contrasena"; token: string; vencido?: string }
  | { tipo: "aceptar-invitacion"; token: string; datos?: DatosInvitacion }
  | { tipo: "error"; mensaje: string };

export const ContextoHogar = createContext<ModuloHogar | null>(null);

export function useModuloHogar(): ModuloHogar {
  const modulo = useContext(ContextoHogar);
  if (!modulo) throw new Error("Falta AccesoHogar");
  return modulo;
}

export type Acceso = ReturnType<typeof useAcceso>;

/**
 * Limpia los tokens de la query de la URL al entrar al hogar: un enlace de
 * aceptación o de recuperación ya fue consumido, y recargar la página no
 * debía volver a pedirlo.
 */
function limpiarTokensDeLaUrl() {
  const url = new URL(window.location.href);
  url.searchParams.delete("token_hash");
  url.searchParams.delete("invitacion");
  const limpio = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState(null, "", limpio);
}

export function useAcceso(
  modulo: ModuloHogar,
  tokenRecuperacion: string | null,
  tokenInvitacion: string | null = null,
) {
  const [vista, setVista] = useState<VistaAcceso>({ tipo: "cargando" });
  const [intento, setIntento] = useState(tokenRecuperacion || tokenInvitacion ? 0 : 1);

  useEffect(() => {
    if (vista.tipo !== "hogar") return;
    limpiarTokensDeLaUrl();
  }, [vista.tipo]);

  useEffect(() => {
    let vigente = true;
    if (intento === 0 && tokenInvitacion) {
      const token = tokenInvitacion;
      modulo.datosDeInvitacion(token).then(
        async (datos) => {
          if (!vigente) return;
          if (datos) {
            setVista({ tipo: "aceptar-invitacion", token, datos });
            return;
          }
          // El enlace ya fue consumido (¿recarga con el enlace viejo?): si la
          // sesión ya tiene hogar, se entra directo; si no, el aviso vencido.
          try {
            const estado = await modulo.abrir();
            if (vigente) {
              setVista(
                estado.tipo === "hogar" ? estado : { tipo: "aceptar-invitacion", token },
              );
            }
          } catch (e) {
            if (vigente) setVista({ tipo: "error", mensaje: mensajeDeError(e) });
          }
        },
        (e) => vigente && setVista({ tipo: "error", mensaje: mensajeDeError(e) }),
      );
      return () => {
        vigente = false;
      };
    }
    if (intento === 0 && tokenRecuperacion) {
      modulo.enlaceVigente(tokenRecuperacion).then((valido) => {
        if (!vigente) return;
        setVista({
          tipo: "nueva-contrasena",
          token: tokenRecuperacion,
          vencido: valido ? undefined : mensajeEnlaceInvalido,
        });
      });
      return () => {
        vigente = false;
      };
    }
    modulo.abrir().then(
      (estado) => vigente && setVista(estado),
      (e) => vigente && setVista({ tipo: "error", mensaje: mensajeDeError(e) }),
    );
    return () => {
      vigente = false;
    };
  }, [modulo, intento, tokenRecuperacion, tokenInvitacion]);

  const reintentar = useCallback(() => {
    setVista({ tipo: "cargando" });
    // Con un token de invitación pendiente, se vuelve a consultar la invitación
    // (sin token, el efecto cae en abrir(): ingreso/alta/hogar).
    setIntento((n) => (tokenInvitacion ? 0 : n + 1));
  }, [tokenInvitacion]);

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
    aceptarInvitacion: async (token: string, contrasena: string, nombre: string) =>
      entrar(await modulo.aceptarInvitacion(token, contrasena, nombre)),
  };
}
