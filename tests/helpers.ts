import { crearAplicacion } from "../src/aplicacion/aplicacion.js";

export const ZONA = "America/Argentina/Buenos_Aires"; // UTC-3, sin horario de verano

/** Ámbito del hogar de prueba: un hogar registrado y un bebé. */
export const ambito = { hogarId: "hogar-1", bebeId: "bebe-1" } as const;

export function appConReloj(ahoraIso: string) {
  let n = 0;
  const app = crearAplicacion({
    reloj: { ahora: () => new Date(ahoraIso) },
    generarId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  });
  app.crearHogar({ id: ambito.hogarId, zonaHoraria: ZONA });
  return app;
}

export type AplicacionDePrueba = ReturnType<typeof appConReloj>;
