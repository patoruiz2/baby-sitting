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

/** Tolerancias de un paso de rutina, en minutos (default 60). */
export type ToleranciaRutina = 30 | 60 | 90;

/**
 * Estado derivado de un paso del día (ticket-05, D5): no se almacena como
 * columna, se deriva en lectura de (`evento_id`, `no_ocurrio_en`,
 * `hora + tolerancia` contra el reloj y la zona del hogar).
 * - `esperando`: ahora < instante del paso + tolerancia, sin evento ni marca.
 * - `cumplido`: `evento_id` apunta a un evento no anulado.
 * - `no ocurrió`: hay marca `no_ocurrio_en` (manual).
 * - `sin registro`: venció `hora + tolerancia` sin evento ni marca.
 */
export type EstadoPaso = "esperando" | "cumplido" | "sin registro" | "no ocurrió";

/** Fila de rutina: plantilla de pasos para un conjunto de días de la semana. */
export interface FilaRutina extends MetadatosSync {
  id: string;
  hogar_id: string;
  bebe_id: string;
  /** Nombre visible opcional (p. ej. "Semana", "Finde"). */
  nombre: string | null;
  /** Días ISO 1 (lunes) a 7 (domingo), sin repetidos; un día pertenece a
   *  lo sumo una rutina por bebé (lo validan UI y servidor). */
  dias_semana: number[];
  /** Tombstone de borrado lógico: las plantillas se borran, no se destruyen. */
  eliminado_en: string | null;
  eliminado_por: string | null;
}

/** Paso de plantilla: describe qué se espera, no un hecho. */
export interface FilaPasoPlantilla extends MetadatosSync {
  id: string;
  rutina_id: string;
  hogar_id: string;
  bebe_id: string;
  /** Tipo de evento esperado. */
  tipo: TipoEvento;
  /** Subtipo esperado opcional; si está, el emparejamiento exige coincidir. */
  subtipo_esperado: SubtipoEvento;
  /** Hora local de reloj de pared (`HH:MM`), sin zona: el instante se deriva
   *  con la fecha + la zona horaria del hogar (un cambio de zona o DST la
   *  reinterpretan de forma coherente). */
  hora: string;
  /** Duración informativa opcional, en minutos. */
  duracion_min: number | null;
  /** Etiqueta libre opcional. */
  etiqueta: string | null;
  /** Orden dentro de la rutina. */
  orden: number;
  tolerancia_min: ToleranciaRutina;
  /** Aviso opt-in por paso (el envío vive en la feature notificaciones). */
  avisar: boolean;
  eliminado_en: string | null;
  eliminado_por: string | null;
}

/** Marcador de día: existe aunque el día haya quedado sin pasos; prueba de
 *  que la fecha ya fue abierta y la plantilla posterior no la reescribe.
 *  Se crea una sola vez (idempotente), pero viaja con secuencia como el
 *  resto del canal para que el pull incremental lo entregue. */
export interface FilaMarcadorDia extends MetadatosSync {
  hogar_id: string;
  bebe_id: string;
  /** Fecha local `AAAA-MM-DD` (el día corta a la medianoche local del hogar). */
  fecha: string;
}

/** Paso del día: snapshot materializado de un paso de plantilla. El vínculo
 *  vive acá (`evento_id`); el evento nunca guarda `paso_id`. */
export interface FilaPasoDia extends MetadatosSync {
  id: string;
  hogar_id: string;
  bebe_id: string;
  fecha: string;
  /** Identificador del paso de plantilla de origen (clave de idempotencia
   *  junto con `(hogar, bebé, fecha)`). */
  clave_origen: string;
  tipo: TipoEvento;
  subtipo_esperado: SubtipoEvento;
  hora: string;
  duracion_min: number | null;
  etiqueta: string | null;
  orden: number;
  tolerancia_min: ToleranciaRutina;
  avisar: boolean;
  /** Evento vinculado a lo sumo a un paso; null = sin vínculo. */
  evento_id: string | null;
  /** Marca manual "no ocurrió" (distinta de "sin registro"). */
  no_ocurrio_en: string | null;
  no_ocurrio_por: string | null;
}

export interface RespuestaPullEventos {
  version_esquema: number;
  cursor: number;
  eventos: FilaEvento[];
  /** Secciones de rutina del mismo canal y cursor (ticket-05, D1). El
   *  cliente las aplica después de los eventos: los vínculos `evento_id`
   *  llegan después que los eventos que referencian. */
  rutinas: FilaRutina[];
  pasos_plantilla: FilaPasoPlantilla[];
  marcadores_dia: FilaMarcadorDia[];
  pasos_dia: FilaPasoDia[];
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
    }
  // --- Rutina (ticket-05): plantillas, materialización y estados del paso.
  /** Alta de una rutina; `dias_semana` ISO 1-7 sin repetidos ni solapamiento
   *  por bebé (el servidor lo valida con un trigger). */
  | {
      id: string;
      tipo: "crear_rutina";
      hogar_id: string;
      rutina: FilaRutina;
    }
  /** Edición de la plantilla (nombre y días); nunca reescribe pasos del día
   *  ya materializados: solo afecta fechas futuras no abiertas. */
  | {
      id: string;
      tipo: "actualizar_rutina";
      hogar_id: string;
      rutina_id: string;
      nombre: string | null;
      dias_semana: number[];
    }
  | {
      id: string;
      tipo: "eliminar_rutina";
      hogar_id: string;
      rutina_id: string;
      eliminado_en: string;
      eliminado_por: string;
    }
  | {
      id: string;
      tipo: "crear_paso_plantilla";
      hogar_id: string;
      paso: FilaPasoPlantilla;
    }
  /** Parche de un paso de plantilla: solo los campos presentes. El tipo se
   *  parchea como `tipo_evento` porque `tipo` ya es el discriminador. */
  | {
      id: string;
      tipo: "actualizar_paso_plantilla";
      hogar_id: string;
      paso_id: string;
      tipo_evento?: TipoEvento;
      subtipo_esperado?: SubtipoEvento | null;
      hora?: string;
      duracion_min?: number | null;
      etiqueta?: string | null;
      orden?: number;
      tolerancia_min?: ToleranciaRutina;
      avisar?: boolean;
    }
  | {
      id: string;
      tipo: "eliminar_paso_plantilla";
      hogar_id: string;
      paso_id: string;
      eliminado_en: string;
      eliminado_por: string;
    }
  /** Materialización idempotente de una fecha: el servidor inserta el
   *  marcador y los pasos con snapshot (`on conflict do nothing` por
   *  `(hogar, bebé, fecha, clave_origen)`) y devuelve las filas canónicas.
   *  `bebe_id` va explícito porque el marcador se crea aunque la fecha
   *  materialice sin pasos (p. ej. una rutina aún sin pasos). */
  | {
      id: string;
      tipo: "materializar_dia";
      hogar_id: string;
      bebe_id: string;
      fecha: string;
      pasos: FilaPasoDia[];
    }
  /** Vincula o desvincula (`evento_id: null`) un paso del día. El servidor
   *  rechaza un evento ya vinculado a otro paso y un evento anulado. Al
   *  vincular un evento real se limpia una marca `no ocurrió` previa: el
   *  hecho registrado manda sobre la marca manual. */
  | {
      id: string;
      tipo: "vincular_paso_dia";
      hogar_id: string;
      paso_dia_id: string;
      evento_id: string | null;
    }
  /** Marca o limpia ("no ocurrió" manual; null limpia para el deshacer). */
  | {
      id: string;
      tipo: "marcar_no_ocurrio";
      hogar_id: string;
      paso_dia_id: string;
      no_ocurrio_en: string | null;
      no_ocurrio_por: string | null;
    }
  /** "Aplicar a este día": parchea los pasos de hoy sin evento vinculado ni
   *  marca con los campos actuales de la plantilla; no elimina pasos de
   *  plantillas borradas (D4). También asegura el marcador del día. */
  | {
      id: string;
      tipo: "aplicar_plantilla_a_dia";
      hogar_id: string;
      bebe_id: string;
      fecha: string;
      pasos: FilaPasoDia[];
    };

export interface ResultadoMutacion {
  id: string;
  estado: "aceptada" | "rechazada";
  /** Fila canónica devuelta por el servidor cuando la mutación fue aceptada. */
  evento?: FilaEvento;
  /** Filas canónicas de rutina (aceptadas o ya existentes en un reintento). */
  rutinas?: FilaRutina[];
  pasos_plantilla?: FilaPasoPlantilla[];
  marcadores_dia?: FilaMarcadorDia[];
  pasos_dia?: FilaPasoDia[];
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
