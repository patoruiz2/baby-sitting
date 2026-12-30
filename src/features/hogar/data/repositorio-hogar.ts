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

export interface RepositorioHogar {
  leerHogar(): Promise<Hogar | null>;
  /** Reemplaza la réplica local completa del hogar. */
  guardarHogar(hogar: Hogar): Promise<void>;
}
