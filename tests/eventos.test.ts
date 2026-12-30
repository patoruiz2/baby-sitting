import { describe, expect, it } from "vitest";
import { crearAplicacion } from "../src/aplicacion/aplicacion.js";
import { ErrorDominio } from "../src/dominio/errores.js";

const ZONA = "America/Argentina/Buenos_Aires";

function appConReloj(ahoraIso: string) {
  let n = 0;
  return crearAplicacion({
    reloj: { ahora: () => new Date(ahoraIso) },
    generarId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  });
}

const base = {
  hogarId: "hogar-1",
  bebeId: "bebe-1",
  zonaHoraria: ZONA,
} as const;

describe("Evento — registro", () => {
  it("registra una toma de pecho firmada por quien la cargó, sin turno asociado", () => {
    const app = appConReloj("2026-01-15T12:00:00-03:00");
    const evento = app.registrarEvento({
      ...base,
      tipo: "toma",
      subtipo: "pecho",
      ocurridoEn: "2026-01-15T11:58:34-03:00",
      datos: { lado: "izq" },
      registradoPor: "cuidadora-1",
    });
    expect(evento.tipo).toBe("toma");
    expect(evento.registradoPor).toBe("cuidadora-1");
    // precisión de minuto: se truncan los segundos
    expect(evento.ocurridoEn).toBe("2026-01-15T14:58:00.000Z");
    expect(evento.anuladoEn).toBeNull();
    expect(evento.editadoEn).toBeNull();
    // el evento no guarda turno ni paso del día en su identidad
    expect("turnoId" in evento).toBe(false);
  });

  it("rechaza una hora futura fuera del margen de cinco minutos y acepta dentro del margen", () => {
    const app = appConReloj("2026-01-15T12:00:00-03:00");
    expect(() =>
      app.registrarEvento({
        ...base, tipo: "pañal", ocurridoEn: "2026-01-15T12:06:00-03:00",
        datos: { contenido: "pis" }, registradoPor: "c1",
      }),
    ).toThrowError(ErrorDominio);
    const dentroDelMargen = app.registrarEvento({
      ...base, tipo: "pañal", ocurridoEn: "2026-01-15T12:04:00-03:00",
      datos: { contenido: "pis" }, registradoPor: "c1",
    });
    expect(dentroDelMargen.tipo).toBe("pañal");
  });

  it("rechaza tipo/subtipo y datos fuera del catálogo cerrado", () => {
    const app = appConReloj("2026-01-15T12:00:00-03:00");
    expect(() =>
      app.registrarEvento({
        // @ts-expect-error el catálogo es cerrado a propósito
        ...base, tipo: "comida", ocurridoEn: "2026-01-15T11:00:00-03:00",
        datos: {}, registradoPor: "c1",
      }),
    ).toThrowError(ErrorDominio);
    expect(() =>
      app.registrarEvento({
        ...base, tipo: "toma", subtipo: "biberón", ocurridoEn: "2026-01-15T11:00:00-03:00",
        datos: { volumenMl: 0, contenido: "leche_materna" }, registradoPor: "c1",
      }),
    ).toThrowError(ErrorDominio);
    expect(() =>
      app.registrarEvento({
        ...base, tipo: "crecimiento", ocurridoEn: "2026-01-15T11:00:00-03:00",
        datos: {}, registradoPor: "c1",
      }),
    ).toThrowError(ErrorDominio);
  });

  it("al iniciar un sueño con otro abierto, cierra el anterior como fin estimado", () => {
    const app = appConReloj("2026-01-15T15:00:00-03:00");
    const primero = app.registrarEvento({
      ...base, tipo: "sueño", ocurridoEn: "2026-01-15T13:00:00-03:00",
      datos: { lugar: "cuna", finEstimado: false }, registradoPor: "c1",
    });
    const segundo = app.registrarEvento({
      ...base, tipo: "sueño", ocurridoEn: "2026-01-15T14:30:00-03:00",
      datos: { finEstimado: false }, registradoPor: "c2",
    });
    const lista = app.listarEventos({ hogarId: "hogar-1", bebeId: "bebe-1" });
    const anterior = lista.find((e) => e.id === primero.id)!;
    expect(anterior.terminaEn).toBe("2026-01-15T17:30:00.000Z"); // 14:30 -03:00
    expect(anterior.datos).toMatchObject({ finEstimado: true });
    expect(segundo.terminaEn).toBeNull();
    expect(app.sueñoAbierto("bebe-1")?.id).toBe(segundo.id);
    expect(primero.terminaEn).toBeNull(); // no muta lo ya devuelto
  });

  it("corregir deja rastro y no permite cambiar tipo, subtipo ni autoría", () => {
    const app = appConReloj("2026-01-15T12:00:00-03:00");
    const evento = app.registrarEvento({
      ...base, tipo: "toma", subtipo: "biberón", ocurridoEn: "2026-01-15T11:00:00-03:00",
      datos: { volumenMl: 120, contenido: "fórmula" }, registradoPor: "c1",
    });
    const corregido = app.corregirEvento({
      eventoId: evento.id, por: "c2",
      cambios: {
        datos: { volumenMl: 150, contenido: "fórmula" },
        nota: "era 150",
      },
    });
    expect(corregido.datos).toMatchObject({ volumenMl: 150 });
    expect(corregido.editadoPor).toBe("c2");
    expect(corregido.editadoEn).not.toBeNull();
    expect(corregido.registradoPor).toBe("c1");
    expect(corregido.tipo).toBe("toma");
    expect(() =>
      app.corregirEvento({
        eventoId: evento.id, por: "c2",
        // @ts-expect-error tipo es inmutable
        cambios: { tipo: "pañal" },
      }),
    ).toThrowError(ErrorDominio);
    expect(() =>
      app.corregirEvento({
        eventoId: evento.id, por: "c2",
        // @ts-expect-error registrado_por es inmutable
        cambios: { registradoPor: "c9" },
      }),
    ).toThrowError(ErrorDominio);
  });

  it("anular es final, oculta el evento de las vistas y no se puede corregir ni re-anular", () => {
    const app = appConReloj("2026-01-15T12:00:00-03:00");
    const evento = app.registrarEvento({
      ...base, tipo: "pañal", ocurridoEn: "2026-01-15T11:00:00-03:00",
      datos: { contenido: "ambos" }, registradoPor: "c1",
    });
    const anulado = app.anularEvento({ eventoId: evento.id, por: "c2" });
    expect(anulado.anuladoPor).toBe("c2");
    expect(anulado.anuladoEn).not.toBeNull();
    expect(app.listarEventos({ hogarId: "hogar-1", bebeId: "bebe-1" })).toHaveLength(0);
    expect(app.listarEventos({ hogarId: "hogar-1", bebeId: "bebe-1", incluirAnulados: true }))
      .toHaveLength(1);
    expect(() => app.anularEvento({ eventoId: evento.id, por: "c2" })).toThrowError(ErrorDominio);
    expect(() =>
      app.corregirEvento({ eventoId: evento.id, por: "c1", cambios: { nota: "tarde" } }),
    ).toThrowError(ErrorDominio);
  });

  it("no puede haber dos sueños abiertos: corregir un sueño ya cerrado para reabrirlo se rechaza si hay otro abierto", () => {
    const app = appConReloj("2026-01-15T15:00:00-03:00");
    const cerrado = app.registrarEvento({
      ...base, tipo: "sueño", ocurridoEn: "2026-01-15T10:00:00-03:00",
      terminaEn: "2026-01-15T11:00:00-03:00", datos: { finEstimado: false }, registradoPor: "c1",
    });
    app.registrarEvento({
      ...base, tipo: "sueño", ocurridoEn: "2026-01-15T14:00:00-03:00",
      datos: { finEstimado: false }, registradoPor: "c1",
    });
    expect(() =>
      app.corregirEvento({ eventoId: cerrado.id, por: "c1", cambios: { terminaEn: null } }),
    ).toThrowError(ErrorDominio);
  });

  it("corregir no le pone fin a un evento puntual ni valores negativos al crecimiento", () => {
    const app = appConReloj("2026-01-15T12:00:00-03:00");
    const pañal = app.registrarEvento({
      ...base, tipo: "pañal", ocurridoEn: "2026-01-15T11:00:00-03:00",
      datos: { contenido: "pis" }, registradoPor: "c1",
    });
    expect(() =>
      app.corregirEvento({
        eventoId: pañal.id, por: "c1", cambios: { terminaEn: "2026-01-15T11:30:00-03:00" },
      }),
    ).toThrowError(ErrorDominio);
    expect(() =>
      app.registrarEvento({
        ...base, tipo: "crecimiento", ocurridoEn: "2026-01-15T11:00:00-03:00",
        datos: { pesoKg: -3 }, registradoPor: "c1",
      }),
    ).toThrowError(ErrorDominio);
  });

  it("rechaza una nota de más de 500 caracteres", () => {
    const app = appConReloj("2026-01-15T12:00:00-03:00");
    expect(() =>
      app.registrarEvento({
        ...base, tipo: "pañal", ocurridoEn: "2026-01-15T11:00:00-03:00",
        datos: { contenido: "popo" }, nota: "x".repeat(501), registradoPor: "c1",
      }),
    ).toThrowError(ErrorDominio);
  });
});
