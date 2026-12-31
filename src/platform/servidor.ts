/** Contrato entre el dispositivo y el servidor. Las filas usan la forma canónica del servidor. */

export const RUTA_RECUPERACION = "/recuperar-contrasena";

interface MetadatosSync {
  creado_en: string;
  actualizado_en: string;
  secuencia: number;
}

export interface FilaHogar extends MetadatosSync {
  id: string;
  zona_horaria: string;
  administrador_id: string;
  version_contenido: number;
  eliminado_en: string | null;
}

export interface FilaMembresia extends MetadatosSync {
  id: string;
  hogar_id: string;
  usuario_id: string;
  nombre_visible: string;
  rol: "administrador" | "cuidador";
  estado: "invitado" | "activo" | "revocado";
}

export interface FilaBebe extends MetadatosSync {
  id: string;
  hogar_id: string;
  nombre: string;
  fecha_nacimiento: string;
  eliminado_en: string | null;
}

export interface RespuestaPull {
  version_esquema: number;
  cursor: number;
  hogares: FilaHogar[];
  membresias: FilaMembresia[];
  bebes: FilaBebe[];
}

export interface Credenciales {
  email: string;
  contrasena: string;
}

export interface PedidoAlta extends Credenciales {
  hogarId: string;
  membresiaId: string;
  bebeId: string;
  nombreCuidador: string;
  nombreBebe: string;
  fechaNacimiento: string;
  zonaHoraria: string;
}

export interface Sesion {
  usuarioId: string;
}

export type CodigoErrorServidor =
  | "sin-conexion"
  | "alta-cerrada"
  | "datos-invalidos"
  | "contrasena-repetida"
  | "credenciales-invalidas"
  | "enlace-invalido"
  | "sin-membresia"
  | "demasiados-intentos"
  | "error-servidor";

export class ErrorServidor extends Error {
  readonly codigo: CodigoErrorServidor;

  constructor(codigo: CodigoErrorServidor) {
    super(codigo);
    this.name = "ErrorServidor";
    this.codigo = codigo;
  }
}

export interface Servidor {
  altaDisponible(): Promise<boolean>;
  /** Crea la cuenta, el hogar, la membresía de administrador y el bebé en una sola operación. */
  darDeAlta(pedido: PedidoAlta): Promise<void>;
  ingresar(credenciales: Credenciales): Promise<Sesion>;
  sesionActual(): Promise<Sesion | null>;
  pedirRecuperacion(email: string): Promise<void>;
  /** Consulta si el enlace de recuperación sigue vigente, sin consumirlo. */
  enlaceVigente(token: string): Promise<boolean>;
  /** Consume el enlace de recuperación y fija la contraseña nueva. */
  restablecerContrasena(token: string, contrasena: string): Promise<Sesion>;
  /** Devuelve el estado completo del hogar del cuidador con sesión. */
  pull(): Promise<RespuestaPull>;
}
