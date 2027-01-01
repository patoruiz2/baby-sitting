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
  function pullFundado(): RespuestaPull {
    if (!estado) throw new ErrorServidor("sin-membresia");
    return estado;
  }

  /** La clave del mapa cuyo valor es `token`; undefined si el token no está en el mapa. */
  function claveDeToken(mapa: Map<string, string>, token: string) {
    return [...mapa.entries()].find(([, t]) => t === token)?.[0];
  }

  function conectar(): Servidor {
    let sesion: Sesion | null = null;

    /** Exige la sesión del administrador en los métodos de invitación. */
    function exigirAdministrador() {
      if (sesion?.usuarioId !== administradorId) throw new ErrorServidor("sin-permisos");
    }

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
              // El administrador no necesita email en su fila: la EF de fundación
              // crea la cuenta pero no lo escribe en la membresía (como el servidor real).
              email: null,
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
        exigirAdministrador();
        if (pendientes.has(email)) throw new ErrorServidor("invitacion-repetida");
        const hogar = pullFundado();
        // Ya es miembro activo del hogar (aceptó una invitación anterior).
        if (
          hogar.membresias.some(
            (m) => m.email === email && m.estado === "activo",
          )
        ) {
          throw new ErrorServidor("miembro-activo");
        }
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
        exigirAdministrador();
        if (!pendientes.has(email)) throw new ErrorServidor("invitacion-inexistente");
        pendientes.set(email, `invitacion-${++envios}`);
      },
      async revocar(email) {
        exigirAdministrador();
        if (!pendientes.delete(email)) throw new ErrorServidor("invitacion-inexistente");
        const i = pullFundado().membresias.findIndex(
          (m) => m.email === email && m.estado === "invitado",
        );
        if (i >= 0) pullFundado().membresias.splice(i, 1);
      },
      async invitacionesPendientes() {
        exigirAdministrador();
        return pullFundado()
          .membresias.filter((m) => m.estado === "invitado")
          .map((m) => ({ id: m.id, email: m.email, estado: "invitado" as const }));
      },
      async datosDeInvitacion(token) {
        const email = claveDeToken(pendientes, token);
        if (!email) return null;
        const hogar = pullFundado();
        // La fila 0 es la del administrador (creada en el alta).
        return {
          bebe: hogar.bebes[0]?.nombre ?? null,
          invitado_por: hogar.membresias[0]?.nombre_visible ?? null,
        };
      },
      async aceptarInvitacion(token, contrasena, nombre) {
        const email = claveDeToken(pendientes, token);
        if (!email) throw new ErrorServidor("enlace-invalido");
        const hogar = pullFundado();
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