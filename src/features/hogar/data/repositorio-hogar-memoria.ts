import { exigirHogar, hogarDeReplica, type ReplicaHogar, type RepositorioHogar } from "./repositorio-hogar";

export function crearRepositorioHogarEnMemoria(): RepositorioHogar {
  let guardado: { replica: ReplicaHogar; usuarioId: string } | null = null;
  return {
    async leerHogar() {
      return guardado && hogarDeReplica(guardado.replica, guardado.usuarioId);
    },
    async guardarReplica(replica, usuarioId) {
      const hogar = exigirHogar(replica, usuarioId);
      guardado = { replica: structuredClone(replica), usuarioId };
      return hogar;
    },
  };
}
