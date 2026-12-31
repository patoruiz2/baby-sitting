import {
  ErrorServidor,
  type RespuestaPull,
  type Servidor,
  type Sesion,
} from "./servidor";

/** Servidor en memoria para pruebas. Cada `conectar()` es un dispositivo con su propia sesión. */
export function crearServidorFalso() {
  const administradorId = "10000000-0000-4000-8000-000000000001";
  const cuentas = new Map<string, { usuarioId: string; contrasena: string }>();
  let estado: RespuestaPull | null = null;
  const meta = (secuencia: number) => ({
    creado_en: "2026-12-31T01:30:00.000Z",
    actualizado_en: "2026-12-31T01:30:00.000Z",
    secuencia,
  });

  const enviados = new Map<string, string>();
  const pendientes = new Map<string, string>();
  let envios = 0;
  let enLinea = true;
  let cortarTrasAlta = false;

  /** El estado del hogar ya fundado; los métodos de invitación solo se usan después del alta. */
  function hogarFundado(): RespuestaPull {
    if (!estado) throw new ErrorServidor("sin-membresia");
    return estado;
  }

  function conectar(): Servidor {
    let sesion: Sesion | null = null;
    const conexion: Servidor = {
      async altaDisponible() {
        return estado === null;
      },
      async darDeAlta(p) {
        if (estado) throw new ErrorServidor("alta-cerrada");
        cuentas.set(p.email, { usuarioId: administradorId, contrasena: p.contrasena });
        estado = {
          version_esquema: 1,
          cursor: 3,
          hogares: [
            {
              id: p.hogarId,
              zona_horaria: p.zonaHoraria,
              administrador_id: administradorId,
              version_contenido: 0,
              eliminado_en: null,
              ...meta(1),
            },
          ],
          membresias: [
            {
              id: p.membresiaId,
              hogar_id: p.hogarId,
              usuario_id: administradorId,
              nombre_visible: p.nombreCuidador,
              email: p.email,
              rol: "administrador",
              estado: "activo",
              ...meta(2),
            },
          ],
          bebes: [
            {
              id: p.bebeId,
              hogar_id: p.hogarId,
              nombre: p.nombreBebe,
              fecha_nacimiento: p.fechaNacimiento,
              eliminado_en: null,
              ...meta(3),
            },
          ],
        };
        if (cortarTrasAlta) {
          cortarTrasAlta = false;
          enLinea = false;
        }
      },
      async ingresar({ email, contrasena }) {
        const cuenta = cuentas.get(email);
        if (!cuenta || cuenta.contrasena !== contrasena) {
          throw new ErrorServidor("credenciales-invalidas");
        }
        sesion = { usuarioId: cuenta.usuarioId };
        return sesion;
      },
      async sesionActual() {
        return sesion;
      },
      async pedirRecuperacion(email) {
        if (cuentas.has(email)) enviados.set(email, `token-${++envios}`);
      },
      async enlaceVigente(token) {
        return [...enviados.values()].includes(token);
      },
      async restablecerContrasena(token, contrasena) {
        const email = [...enviados].find(([, t]) => t === token)?.[0];
        const cuenta = email && cuentas.get(email);
        if (!email || !cuenta) throw new ErrorServidor("enlace-invalido");
        if (cuenta.contrasena === contrasena) throw new ErrorServidor("contrasena-repetida");
        enviados.delete(email);
        cuenta.contrasena = contrasena;
        sesion = { usuarioId: cuenta.usuarioId };
        return sesion;
      },
      async pull() {
        if (!sesion || !estado) throw new ErrorServidor("sin-membresia");
        return structuredClone(estado);
      },
      async invitar(email) {
        if (sesion?.usuarioId !== administradorId) throw new ErrorServidor("sin-permisos");
        if (pendientes.has(email)) throw new ErrorServidor("invitacion-repetida");
        const hogar = hogarFundado();
        const token = `invitacion-${++envios}`;
        pendientes.set(email, token);
        hogar.membresias.push({
          id: `30000000-0000-4000-8000-00000000000${pendientes.size}`,
          hogar_id: hogar.hogares[0]!.id,
          usuario_id: `20000000-0000-4000-8000-00000000000${pendientes.size}`,
          nombre_visible: null,
          email,
          rol: "cuidador",
          estado: "invitado",
          ...meta(4),
        });
      },
      async reenviar(email) {
        if (sesion?.usuarioId !== administradorId) throw new ErrorServidor("sin-permisos");
        if (!pendientes.has(email)) throw new ErrorServidor("invitacion-inexistente");
        pendientes.set(email, `invitacion-${++envios}`);
      },
      async revocar(email) {
        if (sesion?.usuarioId !== administradorId) throw new ErrorServidor("sin-permisos");
        if (!pendientes.delete(email)) throw new ErrorServidor("invitacion-inexistente");
        const i = hogarFundado().membresias.findIndex(
          (m) => m.email === email && m.estado === "invitado",
        );
        if (i >= 0) hogarFundado().membresias.splice(i, 1);
      },
      async invitacionesPendientes() {
        if (sesion?.usuarioId !== administradorId) throw new ErrorServidor("sin-permisos");
        return hogarFundado()
          .membresias.filter((m) => m.estado === "invitado")
          .map((m) => ({ id: m.id, email: m.email, estado: "invitado" as const }));
      },
      async datosDeInvitacion(token) {
        const email = [...pendientes].find(([, t]) => t === token)?.[0];
        if (!email) return null;
        const hogar = hogarFundado();
        return {
          bebe: hogar.bebes[0]?.nombre ?? null,
          invitado_por: hogar.membresias[0]?.nombre_visible ?? null,
        };
      },
      async aceptarInvitacion(token, contrasena, nombre) {
        const email = [...pendientes].find(([, t]) => t === token)?.[0];
        if (!email) throw new ErrorServidor("enlace-invalido");
        const hogar = hogarFundado();
        const fila = hogar.membresias.find(
          (m) => m.email === email && m.estado === "invitado",
        );
        if (!fila) throw new ErrorServidor("enlace-invalido");
        pendientes.delete(email);
        cuentas.set(email, { usuarioId: fila.usuario_id, contrasena });
        fila.estado = "activo";
        fila.nombre_visible = nombre;
        sesion = { usuarioId: fila.usuario_id };
        return sesion;
      },
    };
    const conRed = { ...conexion } as Record<string, (...a: unknown[]) => unknown>;
    for (const [nombre, operacion] of Object.entries(conRed)) {
      if (nombre === "sesionActual") continue;
      conRed[nombre] = async (...a) => {
        if (!enLinea) throw new ErrorServidor("sin-conexion");
        return operacion(...a);
      };
    }
    return conRed as unknown as Servidor;
  }

  return {
    conectar,
    tokenEnviadoA: (email: string) => enviados.get(email),
    tokenDeInvitacion: (email: string) => pendientes.get(email),
    desconectar: () => void (enLinea = false),
    cortarDespuesDelAlta: () => void (cortarTrasAlta = true),
    reconectar: () => void (enLinea = true),
  };
}