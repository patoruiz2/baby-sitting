import type { Hogar, RepositorioHogar } from "./repositorio-hogar";

export function crearRepositorioHogarEnMemoria(): RepositorioHogar {
  let guardado: Hogar | null = null;
  return {
    async leerHogar() {
      return guardado && structuredClone(guardado);
    },
    async guardarHogar(hogar) {
      guardado = structuredClone(hogar);
    },
  };
}
