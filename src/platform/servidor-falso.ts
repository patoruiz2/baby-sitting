import {
  ErrorServidor,
  type RespuestaPull,
  type Servidor,
  type Sesion,
} from "./servidor";

/** Servidor en memoria para pruebas. Cada `conectar()` es un dispositivo con su propia sesión. */
export function crearServidorFalso() {
  const cuentas = new Map<string, { usuarioId: string; contrasena: string }>();
  let estado: RespuestaPull | null = null;
  const meta = (secuencia: number) => ({
    creado_en: "2026-12-31T01:30:00.000Z",
    actualizado_en: "2026-12-31T01:30:00.000Z",
    secuencia,
  });

  const enviados = new Map<string, string>();
  let envios = 0;
  let enLinea = true;
  let cortarTrasAlta = false;

  function conectar(): Servidor {
    let sesion: Sesion | null = null;
    const conexion: Servidor = {
      async altaDisponible() {
        return estado === null;
      },
      async darDeAlta(p) {
        if (estado) throw new ErrorServidor("alta-cerrada");
        const usuarioId = "10000000-0000-4000-8000-000000000001";
        cuentas.set(p.email, { usuarioId, contrasena: p.contrasena });
        estado = {
          version_esquema: 1,
          cursor: 3,
          hogares: [
            {
              id: p.hogarId,
              zona_horaria: p.zonaHoraria,
              administrador_id: usuarioId,
              version_contenido: 0,
              eliminado_en: null,
              ...meta(1),
            },
          ],
          membresias: [
            {
              id: p.membresiaId,
              hogar_id: p.hogarId,
              usuario_id: usuarioId,
              nombre_visible: p.nombreCuidador,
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
    desconectar: () => void (enLinea = false),
    cortarDespuesDelAlta: () => void (cortarTrasAlta = true),
    reconectar: () => void (enLinea = true),
  };
}
