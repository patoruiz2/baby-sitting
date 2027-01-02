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
  /** Nombre visible; null en la invitación todavía no aceptada. */
  nombre_visible: string | null;
  /** Email del invitado, cargado al crearse la invitación. */
  email: string | null;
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

/** Lo mínimo que ve el invitado antes de aceptar: ni por UI ni por API, nada más. */
export interface DatosInvitacion {
  bebe: string | null;
  invitado_por: string | null;
}

/** Fila de membresía pendiente de aceptar, para la gestión del administrador. */
export interface InvitacionPendiente {
  id: string;
  email: string | null;
  /** Siempre "invitado": la RPC solo lista filas pendientes. */
  estado: "invitado";
}

/** Eventos y sync: contrato del pull incremental y del push de mutaciones. */

export type TipoEvento = "toma" | "pañal" | "sueño" | "salud" | "crecimiento" | "nota";
export type SubtipoToma = "pecho" | "biberón";
/** Subtipos de Salud; el resto de los tipos no tienen subtipo. */
export type SubtipoSalud = "medicación" | "temperatura" | "síntoma";
export type SubtipoEvento = SubtipoToma | SubtipoSalud | null;
export type LadoPecho = "izq" | "der" | "ambos";
export type ContenidoBiberon = "leche_materna" | "fórmula";
export type ContenidoPanal = "pis" | "popo" | "ambos";
export type LugarSueño = "cuna" | "coche" | "pecho" | "otro";
export type UnidadDosis = "mg" | "ml" | "gotas";
export type MetodoTemperatura = "axilar" | "rectal" | "ótico" | "frontal";
export type IntensidadSintoma = "leve" | "moderada" | "fuerte";
export type CategoriaNota = "hito" | "vacuna" | "otro";

/** `datos` versionado por tipo/subtipo, con la forma canónica del spec.
 * Las claves internas van sin acentos; los acentos del spec son de UI (D8). */
export type DatosEvento =
  | { lado: LadoPecho }
  | { volumen_ml: number; contenido: ContenidoBiberon }
  | { contenido: ContenidoPanal }
  | { lugar?: LugarSueño; fin_estimado: boolean }
  /** Salud/medicación: `via` opcional, texto libre corto. */
  | { nombre: string; dosis: number; unidad: UnidadDosis; via?: string }
  /** Salud/temperatura: un decimal en °C. */
  | { valor_c: number; metodo?: MetodoTemperatura }
  /** Salud/síntoma. */
  | { descripcion: string; intensidad?: IntensidadSintoma }
  /** Crecimiento: al menos uno de los tres. */
  | { peso_kg?: number; talla_cm?: number; perimetro_cm?: number }
  /** Nota: texto ≤ 250 y categoría. */
  | { texto: string; categoria: CategoriaNota };

export interface FilaEvento extends MetadatosSync {
  id: string;
  hogar_id: string;
  bebe_id: string;
  tipo: TipoEvento;
  subtipo: SubtipoEvento;
  /** Hora real con precisión de minuto, en UTC (ISO 8601). */
  ocurrido_en: string;
  /** Solo intervalos; null = fin abierto (sueño en curso o sin duración). */
  termina_en: string | null;
  datos: DatosEvento;
  nota: string | null;
  registrado_por: string;
  /** Hora del dispositivo que editó: marca de auditoría aproximada (puede haber
   * skew de reloj). El orden válido es `secuencia`/`actualizado_en`, del servidor. */
  editado_en: string | null;
  editado_por: string | null;
  /** Ídem: hora del dispositivo que anuló; la anulación es final. */
  anulado_en: string | null;
  anulado_por: string | null;
}

export interface RespuestaPullEventos {
  version_esquema: number;
  cursor: number;
  eventos: FilaEvento[];
}

/** Intenciones tipadas del outbox; el servidor las aplica en el push.
 * El orden de aplicación lo fija el servidor (`secuencia`/`actualizado_en`);
 * `editado_en`/`anulado_en` llevan la hora del dispositivo como marca de
 * auditoría aproximada (posible skew de reloj), nunca para ordenar. */
export type Mutacion =
  | { id: string; tipo: "crear_evento"; hogar_id: string; evento: FilaEvento }
  | {
      id: string;
      tipo: "cerrar_sueno";
      hogar_id: string;
      evento_id: string;
      termina_en: string;
      fin_estimado: boolean;
    }
  | {
      id: string;
      tipo: "anular_evento";
      hogar_id: string;
      evento_id: string;
      anulado_en: string;
      anulado_por: string;
    }
  | { id: string; tipo: "reabrir_sueno"; hogar_id: string; evento_id: string }
  /** Parche de corrección: solo los campos presentes; nunca tipo/subtipo/autoría. */
  | {
      id: string;
      tipo: "corregir_evento";
      hogar_id: string;
      evento_id: string;
      ocurrido_en?: string;
      termina_en?: string | null;
      datos?: Partial<DatosEvento>;
      nota?: string | null;
      editado_en: string;
      editado_por: string;
    };

export interface ResultadoMutacion {
  id: string;
  estado: "aceptada" | "rechazada";
  /** Fila canónica devuelta por el servidor cuando la mutación fue aceptada. */
  evento?: FilaEvento;
  motivo?: string;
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
  | "sin-permisos"
  | "invitacion-repetida"
  | "invitacion-inexistente"
  | "miembro-activo"
  | "sin-invitacion"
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
  /** El administrador invita por email al segundo cuidador (Edge Function con service role). */
  invitar(email: string): Promise<void>;
  /** Reenvía el email de la invitación pendiente. */
  reenviar(email: string): Promise<void>;
  /** Invalida la invitación pendiente; si la cuenta la creó la invitación, se borra. */
  revocar(email: string): Promise<void>;
  /** Invitaciones pendientes del hogar que administra, para la gestión del administrador. */
  invitacionesPendientes(): Promise<InvitacionPendiente[]>;
  /** Datos mínimos del invitado a partir del token del enlace; null si no hay invitación. */
  datosDeInvitacion(token: string): Promise<DatosInvitacion | null>;
  /** Acepta la invitación: define la contraseña, activa la membresía y registra el nombre. */
  aceptarInvitacion(token: string, contrasena: string, nombre: string): Promise<Sesion>;
  /** Pull de eventos: sin cursor (0) snapshot completo; con cursor, cambios incluyendo tombstones. */
  pullEventos(cursor: number): Promise<RespuestaPullEventos>;
  /** Push de mutaciones tipadas del outbox; cada una se resuelve de forma idempotente. */
  pushEventos(mutaciones: Mutacion[]): Promise<ResultadoMutacion[]>;
}
