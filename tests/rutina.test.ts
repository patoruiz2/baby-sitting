import { describe, expect, it } from "vitest";
import { ErrorDominio } from "../src/dominio/errores.js";
import { ambito as ctx, appConReloj, type AplicacionDePrueba } from "./helpers.js";

function rutinaConTomaDeLas19(app: AplicacionDePrueba) {
  const rutina = app.crearRutina({ ...ctx, diasSemana: [1, 2, 3, 4, 5, 6, 7], nombre: "Todos los días" });
  const paso = app.agregarPaso({
    rutinaId: rutina.id, tipoEsperado: "toma", subtipoEsperado: "pecho", horaLocal: "19:00",
  });
  return { rutina, paso };
}

describe("Rutina", () => {
  it("un día de la semana pertenece a lo sumo a una rutina por bebé", () => {
    const app = appConReloj("2026-01-15T09:00:00-03:00");
    app.crearRutina({ ...ctx, diasSemana: [1, 2, 3, 4, 5] });
    expect(() => app.crearRutina({ ...ctx, diasSemana: [5, 6] })).toThrowError(ErrorDominio);
    expect(() => app.crearRutina({ ...ctx, diasSemana: [1, 1] })).toThrowError(ErrorDominio);
    expect(() => app.crearRutina({ ...ctx, diasSemana: [8 as never] })).toThrowError(ErrorDominio);
  });

  it("el paso por defecto tiene tolerancia de 60 minutos y no avisa", () => {
    const app = appConReloj("2026-01-15T09:00:00-03:00");
    const { paso } = rutinaConTomaDeLas19(app);
    expect(paso.tolerancia).toBe(60);
    expect(paso.avisar).toBe(false);
    expect(() =>
      app.agregarPaso({ rutinaId: paso.rutinaId, tipoEsperado: "toma", horaLocal: "25:00" }),
    ).toThrowError(ErrorDominio);
  });

  it("materializar congela un snapshot: editar la plantilla no reescribe el día abierto", () => {
    const app = appConReloj("2026-01-15T09:00:00-03:00");
    const { paso } = rutinaConTomaDeLas19(app);
    const delDia = app.materializarDia({ ...ctx, fecha: "2026-01-15" }); // jueves
    expect(delDia).toHaveLength(1);
    app.editarPaso(paso.id, { horaLocal: "20:30", etiqueta: "última toma" });
    const otraVez = app.materializarDia({ ...ctx, fecha: "2026-01-15" });
    expect(otraVez.map((p) => p.id)).toEqual(delDia.map((p) => p.id)); // idempotente
    expect(otraVez[0]?.horaLocal).toBe("19:00");
    const mañana = app.materializarDia({ ...ctx, fecha: "2026-01-16" });
    expect(mañana[0]?.horaLocal).toBe("20:30"); // el futuro sí usa la plantilla nueva
  });

  it("un jueves sin rutina materializa igual: queda marcador y cero pasos", () => {
    const app = appConReloj("2026-01-15T09:00:00-03:00");
    const vacio = app.materializarDia({ ...ctx, fecha: "2026-01-15" });
    expect(vacio).toEqual([]);
    app.crearRutina({ ...ctx, diasSemana: [4] });
    // el marcador impide que la rutina nueva reescriba ese día ya abierto
    expect(app.materializarDia({ ...ctx, fecha: "2026-01-15" })).toEqual([]);
  });

  it("el estado se deriva: esperando → sin registro tras vencer, y no ocurrió solo a mano", () => {
    const antes = appConReloj("2026-01-15T19:30:00-03:00");
    const { paso } = rutinaConTomaDeLas19(antes);
    const [d] = antes.materializarDia({ ...ctx, fecha: "2026-01-15" });
    expect(antes.estadoPasoDelDia(d!.id)).toBe("esperando"); // 19:30 < 19:00+60

    const despues = appConReloj("2026-01-15T20:01:00-03:00");
    const r2 = despues.crearRutina({ ...ctx, diasSemana: [4] });
    despues.agregarPaso({ rutinaId: r2.id, tipoEsperado: "toma", subtipoEsperado: "pecho", horaLocal: "19:00" });
    const [d2] = despues.materializarDia({ ...ctx, fecha: "2026-01-15" });
    expect(despues.estadoPasoDelDia(d2!.id)).toBe("sin registro");
    despues.marcarNoOcurrio({ pasoDiaId: d2!.id, por: "c1" });
    expect(despues.estadoPasoDelDia(d2!.id)).toBe("no ocurrió");
    expect(paso).toBeTruthy();
  });

  it("un evento único en ventana se vincula solo; con dos candidatos no adivina", () => {
    const app = appConReloj("2026-01-15T19:25:00-03:00");
    const rutina = app.crearRutina({ ...ctx, diasSemana: [4] });
    app.agregarPaso({ rutinaId: rutina.id, tipoEsperado: "toma", subtipoEsperado: "pecho", horaLocal: "19:00" });
    app.agregarPaso({ rutinaId: rutina.id, tipoEsperado: "toma", subtipoEsperado: "pecho", horaLocal: "19:30" });
    const pasos = app.materializarDia({ ...ctx, fecha: "2026-01-15" });

    const evento = app.registrarEvento({
      ...ctx, tipo: "toma", subtipo: "pecho", ocurridoEn: "2026-01-15T19:15:00-03:00",
      datos: { lado: "ambos" }, registradoPor: "c1",
    });
    // 19:15 está dentro de la tolerancia de ambos pasos: no se elige ninguno
    expect(app.listarPasosDelDia({ ...ctx, fecha: "2026-01-15" }).every((p) => p.eventoId === null)).toBe(true);
    expect(app.candidatosParaVincular(evento.id).map((p) => p.id).sort())
      .toEqual(pasos.map((p) => p.id).sort());

    // vínculo manual resuelve la ambigüedad
    app.vincularEventoConPaso({ eventoId: evento.id, pasoDiaId: pasos[0]!.id });
    expect(app.estadoPasoDelDia(pasos[0]!.id)).toBe("cumplido");
    // un evento no puede cumplir dos pasos ni un paso ya cumplido aceptar otro
    const otro = app.registrarEvento({
      ...ctx, tipo: "toma", subtipo: "pecho", ocurridoEn: "2026-01-15T19:20:00-03:00",
      datos: { lado: "izq" }, registradoPor: "c1",
    });
    expect(() => app.vincularEventoConPaso({ eventoId: otro.id, pasoDiaId: pasos[0]!.id }))
      .toThrowError(ErrorDominio);
    expect(() => app.vincularEventoConPaso({ eventoId: evento.id, pasoDiaId: pasos[1]!.id }))
      .toThrowError(ErrorDominio);
  });

  it("un único candidato dentro de la ventana se vincula automáticamente y en silencio", () => {
    const app = appConReloj("2026-01-15T19:05:00-03:00");
    rutinaConTomaDeLas19(app);
    const [d] = app.materializarDia({ ...ctx, fecha: "2026-01-15" });
    app.registrarEvento({
      ...ctx, tipo: "toma", subtipo: "pecho", ocurridoEn: "2026-01-15T19:05:00-03:00",
      datos: { lado: "der" }, registradoPor: "c1",
    });
    expect(app.estadoPasoDelDia(d!.id)).toBe("cumplido");
  });

  it("anular el evento desvincula el paso; corregir la hora fuera de tolerancia también", () => {
    const app = appConReloj("2026-01-15T19:05:00-03:00");
    rutinaConTomaDeLas19(app);
    const [d] = app.materializarDia({ ...ctx, fecha: "2026-01-15" });
    const evento = app.registrarEvento({
      ...ctx, tipo: "toma", subtipo: "pecho", ocurridoEn: "2026-01-15T19:05:00-03:00",
      datos: { lado: "der" }, registradoPor: "c1",
    });
    expect(app.estadoPasoDelDia(d!.id)).toBe("cumplido");

    app.corregirEvento({ eventoId: evento.id, por: "c1", cambios: { ocurridoEn: "2026-01-15T10:00:00-03:00" } });
    expect(app.listarPasosDelDia({ ...ctx, fecha: "2026-01-15" })[0]?.eventoId).toBeNull();

    // se vuelve a vincular a mano (fuera de ventana) y al anular se desvincula
    app.vincularEventoConPaso({ eventoId: evento.id, pasoDiaId: d!.id });
    app.anularEvento({ eventoId: evento.id, por: "c1" });
    expect(app.listarPasosDelDia({ ...ctx, fecha: "2026-01-15" })[0]?.eventoId).toBeNull();
  });

  it("editar un paso puede limpiar opcionales y cambiar tipo y subtipo juntos", () => {
    const app = appConReloj("2026-01-15T09:00:00-03:00");
    const { paso } = rutinaConTomaDeLas19(app);
    app.editarPaso(paso.id, { etiqueta: "última toma del día" });
    expect(app.editarPaso(paso.id, { etiqueta: null }).etiqueta).toBeNull();
    const cambiado = app.editarPaso(paso.id, { tipoEsperado: "pañal", subtipoEsperado: null });
    expect(cambiado.tipoEsperado).toBe("pañal");
    expect(cambiado.subtipoEsperado).toBeNull();
  });

  it("el emparejamiento cruza la medianoche: un paso de las 23:30 se cumple con un evento de las 00:15", () => {
    const app = appConReloj("2026-01-16T00:20:00-03:00");
    const rutina = app.crearRutina({ ...ctx, diasSemana: [4] });
    app.agregarPaso({
      rutinaId: rutina.id, tipoEsperado: "toma", subtipoEsperado: "pecho",
      horaLocal: "23:30", tolerancia: 90,
    });
    const [pasoDia] = app.materializarDia({ ...ctx, fecha: "2026-01-15" });
    app.registrarEvento({
      ...ctx, tipo: "toma", subtipo: "pecho", ocurridoEn: "2026-01-16T00:15:00-03:00",
      datos: { lado: "izq" }, registradoPor: "c1",
    });
    expect(app.estadoPasoDelDia(pasoDia!.id)).toBe("cumplido");
  });

  it("vincular a mano exige el tipo esperado por el paso", () => {
    const app = appConReloj("2026-01-15T19:05:00-03:00");
    rutinaConTomaDeLas19(app);
    const [pasoDia] = app.materializarDia({ ...ctx, fecha: "2026-01-15" });
    const pañal = app.registrarEvento({
      ...ctx, tipo: "pañal", ocurridoEn: "2026-01-15T19:05:00-03:00",
      datos: { contenido: "pis" }, registradoPor: "c1",
    });
    expect(() => app.vincularEventoConPaso({ eventoId: pañal.id, pasoDiaId: pasoDia!.id }))
      .toThrowError(ErrorDominio);
  });

  it("editar la rutina respeta la propiedad exclusiva de los días", () => {
    const app = appConReloj("2026-01-15T09:00:00-03:00");
    const semana = app.crearRutina({ ...ctx, diasSemana: [1, 2, 3, 4, 5] });
    app.crearRutina({ ...ctx, diasSemana: [6, 7] });
    expect(() => app.editarRutina(semana.id, { diasSemana: [6] })).toThrowError(ErrorDominio);
    expect(app.editarRutina(semana.id, { nombre: "Semana" }).nombre).toBe("Semana");
    expect(app.editarRutina(semana.id, { diasSemana: [1, 2, 3, 4, 5] }).diasSemana).toEqual([1, 2, 3, 4, 5]);
  });

  it("\"aplicar a este día\" trae la plantilla vigente sin tocar pasos cumplidos", () => {
    const app = appConReloj("2026-01-15T19:05:00-03:00");
    const { paso, rutina } = rutinaConTomaDeLas19(app);
    app.materializarDia({ ...ctx, fecha: "2026-01-15" });
    app.editarPaso(paso.id, { horaLocal: "20:30" });
    const aplicados = app.aplicarPlantillaDeRutinaAlDia({ ...ctx, fecha: "2026-01-15", rutinaId: rutina.id });
    expect(aplicados[0]?.horaLocal).toBe("20:30");
  });

  it("la excepción de fecha tiene identidad estable: guardarla dos veces la actualiza, no la duplica", () => {
    const app = appConReloj("2026-01-15T09:00:00-03:00");
    const { paso } = rutinaConTomaDeLas19(app);
    const primera = app.guardarExcepcionDeFecha({ ...ctx, fecha: "2026-01-16", saltarPasoIds: [] });
    const segunda = app.guardarExcepcionDeFecha({ ...ctx, fecha: "2026-01-16", saltarPasoIds: [paso.id] });
    expect(segunda.id).toBe(primera.id);
    expect(app.materializarDia({ ...ctx, fecha: "2026-01-16" })).toHaveLength(0);

    const ajena = app.crearRutina({ hogarId: "hogar-1", bebeId: "otro-bebé", diasSemana: [6] });
    expect(() =>
      app.guardarExcepcionDeFecha({ ...ctx, fecha: "2026-01-17", rutinaAlternativaId: ajena.id }),
    ).toThrowError(ErrorDominio);
  });

  it("la excepción de fecha saltea un paso al materializar y no toca uno ya cumplido", () => {
    const app = appConReloj("2026-01-15T19:05:00-03:00");
    const { paso } = rutinaConTomaDeLas19(app);
    const exc = app.guardarExcepcionDeFecha({
      ...ctx, fecha: "2026-01-16", saltarPasoIds: [paso.id],
    });
    void exc;
    expect(app.materializarDia({ ...ctx, fecha: "2026-01-16" })).toHaveLength(0);

    // aplicada sobre un día ya materializado: parchea solo lo no cumplido
    const [d] = app.materializarDia({ ...ctx, fecha: "2026-01-15" });
    app.registrarEvento({
      ...ctx, tipo: "toma", subtipo: "pecho", ocurridoEn: "2026-01-15T19:05:00-03:00",
      datos: { lado: "izq" }, registradoPor: "c1",
    });
    const exc2 = app.guardarExcepcionDeFecha({ ...ctx, fecha: "2026-01-15", saltarPasoIds: [paso.id] });
    app.aplicarExcepcionADiaMaterializado(exc2.id);
    expect(app.listarPasosDelDia({ ...ctx, fecha: "2026-01-15" }).map((p) => p.id)).toEqual([d!.id]);
    expect(app.estadoPasoDelDia(d!.id)).toBe("cumplido");
  });
});
