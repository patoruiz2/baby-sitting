import { ErrorServidor, type FilaMembresia, type RespuestaPull } from "../../../platform/servidor";

export interface Cuidador {
  id: string;
  nombre: string;
  rol: "administrador" | "cuidador";
}

export interface Bebe {
  id: string;
  nombre: string;
  /** Fecha local `AAAA-MM-DD`. */
  fechaNacimiento: string;
}

/** El hogar visto por el cuidador que usa este dispositivo. */
export interface Hogar {
  id: string;
  zonaHoraria: string;
  cuidador: Cuidador;
  cuidadores: Cuidador[];
  bebe: Bebe;
}

export type ReplicaHogar = Pick<RespuestaPull, "cursor" | "hogares" | "membresias" | "bebes">;

export interface RepositorioHogar {
  leerHogar(): Promise<Hogar | null>;
  /** Reemplaza la réplica local completa y devuelve el hogar resultante. */
  guardarReplica(replica: ReplicaHogar, usuarioId: string): Promise<Hogar>;
}

const aCuidador = (m: FilaMembresia): Cuidador => ({ id: m.id, nombre: m.nombre_visible ?? "", rol: m.rol });
const porSecuencia = (a: { secuencia: number }, b: { secuencia: number }) => a.secuencia - b.secuencia;

export function hogarDeReplica(replica: ReplicaHogar, usuarioId: string): Hogar | null {
  const fila = replica.hogares.find((h) => !h.eliminado_en);
  if (!fila) return null;
  const activos = replica.membresias
    .filter((m) => m.hogar_id === fila.id && m.estado === "activo" && m.nombre_visible)
    .sort(porSecuencia);
  const propia = activos.find((m) => m.usuario_id === usuarioId);
  const bebe = replica.bebes
    .filter((b) => b.hogar_id === fila.id && !b.eliminado_en)
    .sort(porSecuencia)[0];
  if (!propia || !bebe) return null;
  return {
    id: fila.id,
    zonaHoraria: fila.zona_horaria,
    cuidador: aCuidador(propia),
    cuidadores: activos.map(aCuidador),
    bebe: { id: bebe.id, nombre: bebe.nombre, fechaNacimiento: bebe.fecha_nacimiento },
  };
}

export function exigirHogar(replica: ReplicaHogar, usuarioId: string): Hogar {
  const hogar = hogarDeReplica(replica, usuarioId);
  if (!hogar) throw new ErrorServidor("sin-membresia");
  return hogar;
}
