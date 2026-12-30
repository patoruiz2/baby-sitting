import { describe, expect, it } from "vitest";
import { crearAplicacion } from "../src/aplicacion/aplicacion.js";
import { ErrorDominio } from "../src/dominio/errores.js";

function appConReloj(ahoraIso: string) {
  let n = 0;
  const app = crearAplicacion({
    reloj: { ahora: () => new Date(ahoraIso) },
    generarId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  });
  app.crearHogar({ id: "hogar-1", zonaHoraria: "America/Argentina/Buenos_Aires" });
  return app;
}

describe("Tarea", () => {
  it("sin fecha vive en la Bandeja; con fecha de hoy o vencida, en Para hoy", () => {
    const app = appConReloj("2026-01-15T09:00:00-03:00");
    const bandeja = app.crearTarea({ hogarId: "hogar-1", titulo: "Sacar el pañal del bolso" });
    const hoy = app.crearTarea({ hogarId: "hogar-1", titulo: "Comprar pañales", fecha: "2026-01-15" });
    app.crearTarea({ hogarId: "hogar-1", titulo: "Llamar al pediatra", fecha: "2026-01-14" });
    app.crearTarea({ hogarId: "hogar-1", titulo: "Futura", fecha: "2026-01-20" });

    expect(bandeja.fecha).toBeNull();
    expect(bandeja.completadaPor).toBeNull();
    expect("responsable" in bandeja).toBe(false);
    expect("turnoId" in bandeja).toBe(false);
    expect(app.listarBandeja("hogar-1").map((t) => t.id)).toEqual([bandeja.id]);

    const paraHoy = app.listarParaHoy("hogar-1");
    expect(paraHoy.map((t) => t.titulo)).toEqual(["Comprar pañales", "Llamar al pediatra"]);
    expect(app.esVencida(paraHoy[1]!)).toBe(true);
    expect(app.esVencida(hoy)).toBe(false);
    // la vencida no se reprograma sola: su fecha sigue siendo la original
    expect(app.listarParaHoy("hogar-1")[1]?.fecha).toBe("2026-01-14");
  });

  it("cualquiera la completa y queda quién y cuándo, sin crear un evento ni pedir turno", () => {
    const app = appConReloj("2026-01-15T09:00:00-03:00"); // sin ningún turno cargado
    const tarea = app.crearTarea({ hogarId: "hogar-1", titulo: "Lavar mamaderas", fecha: "2026-01-15" });
    const completa = app.completarTarea({ tareaId: tarea.id, por: "c2" });
    expect(completa.completadaPor).toBe("c2");
    expect(completa.completadaEn).toBe("2026-01-15T12:00:00.000Z");
    expect(app.listarParaHoy("hogar-1")).toHaveLength(0);
    expect(app.listarEventos({ hogarId: "hogar-1", bebeId: "bebe-1" })).toHaveLength(0);
    expect(() => app.completarTarea({ tareaId: tarea.id, por: "c1" })).toThrowError(ErrorDominio);
  });

  it("una tarea eliminada sale de las listas pero el registro conserva el tombstone", () => {
    const app = appConReloj("2026-01-15T09:00:00-03:00");
    const tarea = app.crearTarea({ hogarId: "hogar-1", titulo: "Ya no hace falta" });
    const eliminada = app.eliminarTarea(tarea.id);
    expect(eliminada.eliminadoEn).not.toBeNull();
    expect(app.listarBandeja("hogar-1")).toHaveLength(0);
    expect(() => app.crearTarea({ hogarId: "hogar-1", titulo: "  " })).toThrowError(ErrorDominio);
  });
});
