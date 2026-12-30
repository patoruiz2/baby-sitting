import { describe, expect, it } from "vitest";
import { ErrorDominio } from "../src/dominio/errores.js";
import { ambito as ctx, appConReloj } from "./helpers.js";
// 2026-01-15 es jueves (día ancla 4)

describe("Turnos", () => {
  it("la plantilla por defecto cubre la semana con noche, mañana y tarde sin guardia", () => {
    const app = appConReloj("2026-01-15T09:00:00-03:00");
    const bloques = app.crearPlantillaDeTurnosPorDefecto(ctx);
    expect(bloques).toHaveLength(21); // 7 días × 3 bloques
    expect(bloques.every((b) => b.responsables.length === 0)).toBe(true);
    const nocheJueves = bloques.find((b) => b.diaAncla === 4 && b.inicioLocal === "21:00")!;
    expect(nocheJueves.finLocal).toBe("08:00");
  });

  it("la noche se ancla al día en que empieza y cruza la medianoche", () => {
    const app = appConReloj("2026-01-15T09:00:00-03:00");
    app.crearBloque({ ...ctx, diaAncla: 4, inicioLocal: "21:00", finLocal: "08:00", responsables: ["c1"] });
    const [turno] = app.materializarTurnos({ ...ctx, fechaAncla: "2026-01-15" });
    expect(turno?.fechaAncla).toBe("2026-01-15");
    expect(turno?.inicio).toBe("2026-01-16T00:00:00.000Z"); // jueves 21:00 -03:00
    expect(turno?.fin).toBe("2026-01-16T11:00:00.000Z"); // viernes 08:00 -03:00
    expect(turno?.responsables).toEqual(["c1"]);
    expect(app.guardiaEn({ ...ctx, instante: "2026-01-16T05:00:00.000Z" })).toEqual(["c1"]); // viernes 02:00 local
    expect(app.guardiaEn({ ...ctx, instante: "2026-01-15T12:00:00.000Z" })).toEqual([]);
  });

  it("materializar es idempotente y al abrir una fecha trae la noche del día anterior", () => {
    const app = appConReloj("2026-01-15T09:00:00-03:00");
    app.crearBloque({ ...ctx, diaAncla: 3, inicioLocal: "21:00", finLocal: "08:00", responsables: ["c2"] }); // miércoles
    app.crearBloque({ ...ctx, diaAncla: 4, inicioLocal: "08:00", finLocal: "14:00", responsables: ["c1"] }); // jueves

    const delJueves = app.materializarTurnos({ ...ctx, fechaAncla: "2026-01-15" });
    expect(delJueves.map((t) => t.fechaAncla).sort()).toEqual(["2026-01-14", "2026-01-15"]);
    expect(app.guardiaEn({ ...ctx, instante: "2026-01-15T08:00:00.000Z" })).toEqual(["c2"]); // jueves 05:00, noche del miércoles

    const otraVez = app.materializarTurnos({ ...ctx, fechaAncla: "2026-01-15" });
    expect(otraVez.map((t) => t.id).sort()).toEqual(delJueves.map((t) => t.id).sort());

    // traer la noche del miércoles no quemó el marcador del miércoles
    const delMiercoles = app.materializarTurnos({ ...ctx, fechaAncla: "2026-01-14" });
    expect(delMiercoles.some((t) => t.fechaAncla === "2026-01-14")).toBe(true);
  });

  it("dos turnos activos del mismo bebé no se solapan; «ambos» es un solo turno", () => {
    const app = appConReloj("2026-01-15T09:00:00-03:00");
    app.crearBloque({ ...ctx, diaAncla: 4, inicioLocal: "08:00", finLocal: "14:00", responsables: ["c1", "c2"] });
    // el solapamiento se rechaza al crear el bloque, no recién al abrir el día
    expect(() =>
      app.crearBloque({ ...ctx, diaAncla: 4, inicioLocal: "13:00", finLocal: "21:00", responsables: ["c2"] }),
    ).toThrowError(ErrorDominio);
    app.materializarTurnos({ ...ctx, fechaAncla: "2026-01-15" });
    expect(app.listarTurnos({ ...ctx, fechaAncla: "2026-01-15" })).toHaveLength(1);

    const app2 = appConReloj("2026-01-15T09:00:00-03:00");
    app2.crearBloque({ ...ctx, diaAncla: 4, inicioLocal: "08:00", finLocal: "14:00", responsables: ["c1", "c2"] });
    const [turno] = app2.materializarTurnos({ ...ctx, fechaAncla: "2026-01-15" });
    expect(turno?.responsables).toEqual(["c1", "c2"]); // un turno, dos responsables
    expect(app2.guardiaEn({ ...ctx, instante: "2026-01-15T13:00:00.000Z" })).toEqual(["c1", "c2"]);
    expect(() =>
      app2.crearBloque({ ...ctx, diaAncla: 4, inicioLocal: "08:00", finLocal: "14:00", responsables: ["c1", "c1"] }),
    ).toThrowError(ErrorDominio);
  });

  it("editar un turno materializado crea una excepción y no toca la plantilla; anularlo deja la plantilla intacta", () => {
    const app = appConReloj("2026-01-15T09:00:00-03:00");
    const bloque = app.crearBloque({ ...ctx, diaAncla: 4, inicioLocal: "08:00", finLocal: "14:00", responsables: ["c1"] });
    const [turno] = app.materializarTurnos({ ...ctx, fechaAncla: "2026-01-15" });

    const editado = app.editarTurno({ turnoId: turno!.id, nota: "sale más temprano" });
    expect(editado.origen).toBe("excepción");
    expect(app.obtenerBloque(bloque.id).responsables).toEqual(["c1"]);
    // asignarle el turno a la otra persona no es una edición directa: es una solicitud (ticket 03)
    expect(() =>
      app.editarTurno({ turnoId: turno!.id, responsables: ["c2"] }),
    ).toThrowError(ErrorDominio);
    expect(() =>
      app.editarTurno({ turnoId: turno!.id, inicio: "2026-01-15T12:00:00.000Z" }),
    ).toThrowError(ErrorDominio);

    const anulado = app.anularTurno({ turnoId: turno!.id, por: "c1" });
    expect(anulado.anuladoPor).toBe("c1");
    expect(app.guardiaEn({ ...ctx, instante: "2026-01-15T13:00:00.000Z" })).toEqual([]);
    expect(app.obtenerBloque(bloque.id).eliminadoEn).toBeNull();
    expect(() =>
      app.editarTurno({ turnoId: turno!.id, nota: "x".repeat(501) }),
    ).toThrowError(ErrorDominio);
  });

  it("soltar un turno deja sin guardia de inmediato, sin tocar eventos ni tareas", () => {
    const app = appConReloj("2026-01-15T09:00:00-03:00");
    app.crearBloque({ ...ctx, diaAncla: 4, inicioLocal: "08:00", finLocal: "14:00", responsables: ["c1", "c2"] });
    const [turno] = app.materializarTurnos({ ...ctx, fechaAncla: "2026-01-15" });
    const evento = app.registrarEvento({
      ...ctx, tipo: "pañal", ocurridoEn: "2026-01-15T08:30:00-03:00",
      datos: { contenido: "pis" }, registradoPor: "c1",
    });
    const tarea = app.crearTarea({ hogarId: "hogar-1", titulo: "Lavar ropa", fecha: "2026-01-15" });

    const trasSoltar = app.soltarTurno({ turnoId: turno!.id, por: "c1" });
    expect(trasSoltar.responsables).toEqual(["c2"]);
    expect(app.listarEventos(ctx).find((e) => e.id === evento.id)?.registradoPor).toBe("c1");
    expect(app.listarParaHoy("hogar-1").find((t) => t.id === tarea.id)).toBeTruthy();
    expect(() => app.soltarTurno({ turnoId: turno!.id, por: "c1" })).toThrowError(ErrorDominio);
  });

  it("la plantilla se edita y se borra con lógica: no afecta turnos ya materializados", () => {
    const app = appConReloj("2026-01-15T07:00:00-03:00");
    const bloque = app.crearBloque({ ...ctx, diaAncla: 4, inicioLocal: "08:00", finLocal: "14:00", responsables: ["c1"] });
    const [turno] = app.materializarTurnos({ ...ctx, fechaAncla: "2026-01-15" });
    app.editarBloque(bloque.id, { responsables: ["c2"] });
    expect(app.listarTurnos({ ...ctx, fechaAncla: "2026-01-15" })[0]?.responsables).toEqual(turno?.responsables);
    app.eliminarBloque(bloque.id);
    expect(app.materializarTurnos({ ...ctx, fechaAncla: "2026-01-22" })).toBeTruthy();
    expect(() => app.crearBloque({ ...ctx, diaAncla: 4, inicioLocal: "08:00", finLocal: "08:00" }))
      .toThrowError(ErrorDominio); // fin igual a inicio no es un bloque de 24 h
    expect(() => app.crearBloque({ ...ctx, diaAncla: 7, inicioLocal: "21:00", finLocal: "08:00" }))
      .not.toThrow();
    expect(() => app.crearBloque({ ...ctx, diaAncla: 1, inicioLocal: "00:00", finLocal: "06:00" }))
      .toThrowError(ErrorDominio); // la noche del domingo ya cubre la madrugada del lunes
  });

  it("\"aplicar la plantilla\" solo toca turnos de plantilla con inicio futuro", () => {
    const app = appConReloj("2026-01-14T09:00:00-03:00"); // miércoles 09:00 local
    const bloqueMiercoles = app.crearBloque({ ...ctx, diaAncla: 3, inicioLocal: "08:00", finLocal: "14:00", responsables: ["c1"] });
    const bloqueJueves = app.crearBloque({ ...ctx, diaAncla: 4, inicioLocal: "08:00", finLocal: "14:00", responsables: ["c1"] });
    app.materializarTurnos({ ...ctx, fechaAncla: "2026-01-14" });
    app.materializarTurnos({ ...ctx, fechaAncla: "2026-01-15" });
    app.editarBloque(bloqueMiercoles.id, { responsables: ["c2"] });
    app.editarBloque(bloqueJueves.id, { responsables: ["c2"] });

    const aplicados = app.aplicarPlantillaDeTurnos({ ...ctx, desdeFecha: "2026-01-12", hastaFecha: "2026-01-18" });
    expect(aplicados.map((t) => t.fechaAncla)).toEqual(["2026-01-15"]); // el del miércoles ya empezó
    expect(aplicados[0]?.responsables).toEqual(["c2"]);
    expect(aplicados[0]?.origen).toBe("plantilla");
    expect(app.listarTurnos({ ...ctx, fechaAncla: "2026-01-14" })[0]?.responsables).toEqual(["c1"]);
  });
});
