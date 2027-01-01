import { createClient, FunctionsHttpError, isAuthRetryableFetchError } from "@supabase/supabase-js";
import {
  ErrorServidor,
  RUTA_RECUPERACION,
  type CodigoErrorServidor,
  type DatosInvitacion,
  type InvitacionPendiente,
  type Mutacion,
  type RespuestaPull,
  type RespuestaPullEventos,
  type ResultadoMutacion,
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
  const respuesta = e.context as Response;
  const cuerpo = (await respuesta.json().catch(() => null)) as { error?: unknown } | null;
  const codigos: Record<string, CodigoErrorServidor> = {
    alta_cerrada: "alta-cerrada",
    datos_invalidos: "datos-invalidos",
    sin_permisos: "sin-permisos",
    no_sesion: "sin-permisos",
    invitacion_repetida: "invitacion-repetida",
    invitacion_inexistente: "invitacion-inexistente",
    miembro_activo: "miembro-activo",
  };
  const codigo = typeof cuerpo?.error === "string" ? codigos[cuerpo.error] : undefined;
  if (codigo) return new ErrorServidor(codigo);
  const status = respuesta.status;
  if (status === 409) return new ErrorServidor("alta-cerrada");
  if (status === 400) return new ErrorServidor("datos-invalidos");
  return new ErrorServidor(status >= 500 ? "error-servidor" : "datos-invalidos");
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

  async function funcionInvitacion(body: { accion: "pedir" | "reenviar" | "revocar"; email: string }) {
    const { error } = await cliente.functions.invoke("invitacion", { method: "POST", body });
    if (error) throw await errorDeFuncion(error);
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

    async invitar(email) {
      await funcionInvitacion({ accion: "pedir", email });
    },

    async reenviar(email) {
      await funcionInvitacion({ accion: "reenviar", email });
    },

    async revocar(email) {
      await funcionInvitacion({ accion: "revocar", email });
    },

    async invitacionesPendientes() {
      const { data, error, status } = await cliente.rpc("invitaciones_pendientes");
      if (error) {
        if (status === 0) throw new ErrorServidor("sin-conexion");
        throw new ErrorServidor("error-servidor");
      }
      return data as InvitacionPendiente[];
    },

    async datosDeInvitacion(token) {
      const { data, error, status } = await cliente.rpc("invitacion_invitado", { token });
      if (error) {
        if (status === 0) throw new ErrorServidor("sin-conexion");
        throw new ErrorServidor("error-servidor");
      }
      return (data as DatosInvitacion | null) ?? null;
    },

    async aceptarInvitacion(token, contrasena, nombre) {
      // GoTrue ignora la contraseña en la verificación de invitación: se fija con
      // la sesión que abre el enlace, como en la recuperación. Se verifica siempre
      // (sin cache): un segundo accept con el mismo token debe fallar.
      const { error } = await cliente.auth.verifyOtp({ token_hash: token, type: "invite" });
      if (error) throw errorDeAuth(error, "enlace-invalido");
      const { error: errorContrasena } = await cliente.auth.updateUser({ password: contrasena });
      if (errorContrasena) throw errorDeAuth(errorContrasena);
      const { error: errorAceptar } = await cliente.rpc("aceptar_invitacion", { nombre });
      if (errorAceptar) {
        throw new ErrorServidor(
          errorAceptar.message.includes("sin_invitacion") ? "sin-invitacion" : "error-servidor",
        );
      }
      const { data } = await cliente.auth.getSession();
      return { usuarioId: data.session!.user.id };
    },

    async pullEventos(cursor) {
      const { data, error, status } = await cliente.rpc("pull_eventos", { p_cursor: cursor });
      if (error) {
        if (status === 0) throw new ErrorServidor("sin-conexion");
        throw new ErrorServidor(error.message === "sin_membresia" ? "sin-membresia" : "error-servidor");
      }
      return data as RespuestaPullEventos;
    },

    async pushEventos(mutaciones: Mutacion[]) {
      const { data, error, status } = await cliente.rpc("push_eventos", { mutaciones });
      if (error) {
        if (status === 0) throw new ErrorServidor("sin-conexion");
        throw new ErrorServidor("error-servidor");
      }
      return data as ResultadoMutacion[];
    },
  };
}
