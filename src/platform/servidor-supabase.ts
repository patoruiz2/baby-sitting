import { createClient, FunctionsHttpError, isAuthRetryableFetchError } from "@supabase/supabase-js";
import {
  ErrorServidor,
  RUTA_RECUPERACION,
  type CodigoErrorServidor,
  type RespuestaPull,
  type Servidor,
} from "./servidor";

interface Opciones {
  url: string;
  clavePublica: string;
  origen: string;
  persistirSesion?: boolean;
}

interface ErrorAuth {
  code?: string;
  status?: number;
}

function errorDeAuth(e: ErrorAuth, porDefecto: CodigoErrorServidor = "error-servidor") {
  if (isAuthRetryableFetchError(e)) return new ErrorServidor("sin-conexion");
  if (e.status === 429) return new ErrorServidor("demasiados-intentos");
  switch (e.code) {
    case "invalid_credentials":
      return new ErrorServidor("credenciales-invalidas");
    case "otp_expired":
      return new ErrorServidor("enlace-invalido");
    case "same_password":
      return new ErrorServidor("contrasena-repetida");
    case "weak_password":
    case "validation_failed":
      return new ErrorServidor("datos-invalidos");
    default:
      return new ErrorServidor((e.status ?? 500) >= 500 ? "error-servidor" : porDefecto);
  }
}

async function errorDeFuncion(e: unknown) {
  if (!(e instanceof FunctionsHttpError)) return new ErrorServidor("sin-conexion");
  const status = (e.context as Response).status;
  if (status === 409) return new ErrorServidor("alta-cerrada");
  if (status === 400) return new ErrorServidor("datos-invalidos");
  return new ErrorServidor("error-servidor");
}

export function crearServidorSupabase({ url, clavePublica, origen, persistirSesion = true }: Opciones): Servidor {
  const cliente = createClient(url, clavePublica, {
    auth: { persistSession: persistirSesion, autoRefreshToken: persistirSesion, detectSessionInUrl: false },
  });
  // El enlace se consume una sola vez; si guardar la contraseña falla, se reintenta sin volver a consumirlo.
  let tokenConsumido: string | null = null;

  async function alta<T>(opciones: { method: "GET" | "POST"; body?: object }): Promise<T> {
    const { data, error } = await cliente.functions.invoke<T>("bootstrap-hogar", opciones);
    if (error) throw await errorDeFuncion(error);
    return data!;
  }

  return {
    async altaDisponible() {
      return (await alta<{ disponible: boolean }>({ method: "GET" })).disponible;
    },

    async darDeAlta(pedido) {
      await alta({ method: "POST", body: pedido });
    },

    async ingresar({ email, contrasena }) {
      const { data, error } = await cliente.auth.signInWithPassword({ email, password: contrasena });
      if (error) throw errorDeAuth(error);
      return { usuarioId: data.user.id };
    },

    async sesionActual() {
      const { data, error } = await cliente.auth.getSession();
      if (error && isAuthRetryableFetchError(error)) throw new ErrorServidor("sin-conexion");
      return data.session ? { usuarioId: data.session.user.id } : null;
    },

    async pedirRecuperacion(email) {
      const { error } = await cliente.auth.resetPasswordForEmail(email, {
        redirectTo: origen + RUTA_RECUPERACION,
      });
      if (error) throw errorDeAuth(error);
    },

    async enlaceVigente(token) {
      if (tokenConsumido === token) return true;
      const { data, error, status } = await cliente.rpc("enlace_recuperacion_vigente", { token });
      if (error) throw new ErrorServidor(status === 0 ? "sin-conexion" : "error-servidor");
      return data === true;
    },

    async restablecerContrasena(token, contrasena) {
      if (tokenConsumido !== token) {
        const { error } = await cliente.auth.verifyOtp({ token_hash: token, type: "recovery" });
        if (error) throw errorDeAuth(error, "enlace-invalido");
        tokenConsumido = token;
      }
      const { data, error } = await cliente.auth.updateUser({ password: contrasena });
      if (error) throw errorDeAuth(error);
      return { usuarioId: data.user.id };
    },

    async pull() {
      const { data, error, status } = await cliente.rpc("pull_hogar");
      if (error) {
        if (status === 0) throw new ErrorServidor("sin-conexion");
        throw new ErrorServidor(error.message === "sin_membresia" ? "sin-membresia" : "error-servidor");
      }
      return data as RespuestaPull;
    },
  };
}
