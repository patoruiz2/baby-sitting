import { describe, expect, it } from "vitest";
import type { FilaEvento } from "../../../platform/servidor";
import { crearRepositorioEventosEnMemoria } from "../data/repositorio-eventos-memoria";
import { crearModuloEventos } from "./eventos";
import { ErrorEvento } from "./validacion";

const CONTEXTO = {
  hogarId: "hogar-1",
  bebeId: "bebe-1",
  usuarioId: "ana-1",
  zonaHoraria: "America/Argentina/Buenos_Aires",
};

const TOMA_PECHO = { subtipo: "pecho", lado: "der" } as const;
const TOMA_BIBERON = { subtipo: "biberón", volumen_ml: 90, contenido: "fórmula" } as const;

/** Reloj controlado: arranca en un instante y se puede avanzar o fijar. */
function crearReloj(inicio: string) {
  let instante = new Date(inicio);
  return {
    reloj: { ahora: () => instante },
    avanzar: (ms: number) => void (instante = new Date(instante.getTime() + ms)),
  };
}

function crearDispositivo(inicio = "2026-12-30T14:00:00Z") {
  const { reloj, avanzar } = crearReloj(inicio);
  let n = 0;
  const repositorio = crearRepositorioEventosEnMemoria(CONTEXTO);
  const modulo = crearModuloEventos({
    repositorio,
    reloj,
    generarId: () => `evento-${String(++n).padStart(4, "0")}`,
  });
  return { modulo, repositorio, avanzar };
}

function filaEvento(
  parcial: Partial<FilaEvento> & Pick<FilaEvento, "id" | "tipo" | "ocurrido_en">,
): FilaEvento {
  return {
    hogar_id: CONTEXTO.hogarId,
    bebe_id: CONTEXTO.bebeId,
    subtipo: null,
    termina_en: null,
    datos: { fin_estimado: false },
    nota: null,
    registrado_por: CONTEXTO.usuarioId,
    editado_en: null,
    editado_por: null,
    anulado_en: null,
    anulado_por: null,
    creado_en: parcial.ocurrido_en,
    actualizado_en: parcial.ocurrido_en,
    secuencia: 1,
    ...parcial,
  };
}

describe("defaults del registro rápido", () => {
  it("sin antecedente no hay nada que repetir", async () => {
    const { modulo } = crearDispositivo();
    expect(await modulo.ultimaConfiguracion()).toEqual({ toma: undefined, panal: undefined });
  });

  it("la toma repite el último subtipo y sus campos", async () => {
    const { modulo } = crearDispositivo();
    await modulo.registrarToma(TOMA_PECHO);
    expect((await modulo.ultimaConfiguracion()).toma).toEqual(TOMA_PECHO);

    await modulo.registrarToma(TOMA_BIBERON);
    expect((await modulo.ultimaConfiguracion()).toma).toEqual(TOMA_BIBERON);
  });

  it("el pañal repite el último contenido", async () => {
    const { modulo } = crearDispositivo();
    expect((await modulo.ultimaConfiguracion()).panal).toBeUndefined();
    await modulo.registrarPanal({ contenido: "popo" });
    expect((await modulo.ultimaConfiguracion()).panal).toEqual({ contenido: "popo" });
  });

  it("ocurrido_en tiene precisión de minuto (se trunca, no se redondea)", async () => {
    const { modulo, repositorio } = crearDispositivo("2026-12-30T14:00:45.321Z");
    const { evento } = await modulo.registrarToma(TOMA_PECHO);
    expect(evento.ocurrido_en).toBe("2026-12-30T14:00:00.000Z");
    expect((await repositorio.listar())[0]!.ocurrido_en).toBe(evento.ocurrido_en);
  });
});

describe("alternancia de sueño", () => {
  it("inicia el sueño si no hay ninguno abierto", async () => {
    const { modulo } = crearDispositivo();
    const inicio = await modulo.alternarSueno();
    expect(inicio.fueCierre).toBe(false);
    expect(inicio.evento.tipo).toBe("sueño");
    expect(inicio.evento.termina_en).toBeNull();

    const estado = await modulo.estadoHoy();
    expect(estado.durmiendo?.id).toBe(inicio.evento.id);
  });

  it("cierra el sueño abierto con fin observado", async () => {
    const { modulo, avanzar } = crearDispositivo("2026-12-30T14:00:00Z");
    await modulo.alternarSueno();
    avanzar(45 * 60_000);
    const cierre = await modulo.alternarSueno();

    expect(cierre.fueCierre).toBe(true);
    expect(cierre.evento.termina_en).toBe("2026-12-30T14:45:00.000Z");
    expect(cierre.evento.datos).toMatchObject({ fin_estimado: false });
    expect((await modulo.estadoHoy()).durmiendo).toBeNull();
  });

  it("nunca deja dos sueños abiertos", async () => {
    const { modulo, repositorio } = crearDispositivo();
    await modulo.alternarSueno();
    await modulo.alternarSueno();
    const abiertos = (await repositorio.listar()).filter(
      (e) => e.tipo === "sueño" && e.termina_en === null,
    );
    expect(abiertos).toHaveLength(0);
  });

  it("acumula el sueño de hoy contando el abierto hasta ahora", async () => {
    const { modulo, avanzar } = crearDispositivo("2026-12-30T14:00:00Z");
    await modulo.alternarSueno(); // S1 a las 14:00
    avanzar(30 * 60_000);
    await modulo.alternarSueno(); // S1 cerrada: 30 min
    await modulo.alternarSueno(); // S2 abierta a las 14:30
    avanzar(20 * 60_000);
    // S2 abierta cuenta 20 min hasta el reloj actual (14:50).
    expect((await modulo.estadoHoy()).minutosSuenoHoy).toBe(50);
  });
});

describe("validación de hora", () => {
  it("rechaza una hora futura más allá del margen de reloj de cinco minutos", async () => {
    const { modulo } = crearDispositivo("2026-12-30T14:00:00Z");
    const futuro = new Date("2026-12-30T14:06:00Z");
    await expect(modulo.registrarToma(TOMA_PECHO, { ocurridoEn: futuro })).rejects.toMatchObject({
      name: "ErrorEvento",
      codigo: "hora-futura",
    });
    await expect(modulo.registrarPanal({ contenido: "pis" }, { ocurridoEn: futuro })).rejects
      .toMatchObject({ codigo: "hora-futura" });
    await expect(modulo.alternarSueno({ ocurridoEn: futuro })).rejects.toMatchObject({
      codigo: "hora-futura",
    });
    expect(ErrorEvento.name).toBe("ErrorEvento");
  });

  it("acepta una hora dentro del margen de reloj", async () => {
    const { modulo } = crearDispositivo("2026-12-30T14:00:00Z");
    const dentroDelMargen = new Date("2026-12-30T14:04:30Z");
    const { evento } = await modulo.registrarToma(TOMA_PECHO, { ocurridoEn: dentroDelMargen });
    expect(evento.ocurrido_en).toBe("2026-12-30T14:04:00.000Z");
  });
});

describe("deshacer", () => {
  it("anula la toma con tombstone y saca el evento de hoy", async () => {
    const { modulo, repositorio, avanzar } = crearDispositivo();
    const registro = await modulo.registrarToma(TOMA_PECHO);
    avanzar(60_000);
    await modulo.deshacer(registro);

    const fila = (await repositorio.listar()).find((e) => e.id === registro.evento.id)!;
    expect(fila.anulado_en).toBe("2026-12-30T14:01:00.000Z");
    expect(fila.anulado_por).toBe(CONTEXTO.usuarioId);
    expect((await modulo.estadoHoy()).eventosHoy).toHaveLength(0);
    expect(repositorio.encoladas().at(-1)).toMatchObject({ tipo: "anular_evento" });
  });

  it("deshacer un cierre de sueño lo vuelve a abrir", async () => {
    const { modulo, avanzar } = crearDispositivo("2026-12-30T14:00:00Z");
    await modulo.alternarSueno();
    avanzar(30 * 60_000);
    const cierre = await modulo.alternarSueno();
    await modulo.deshacer(cierre);

    const estado = await modulo.estadoHoy();
    expect(estado.durmiendo?.id).toBe(cierre.evento.id);
  });

  it("no reabre un sueño cerrado si ya hay otro en curso", async () => {
    const { modulo, avanzar } = crearDispositivo("2026-12-30T14:00:00Z");
    await modulo.alternarSueno(); // S1 inicia
    avanzar(30 * 60_000);
    const cierre = await modulo.alternarSueno(); // S1 se cierra
    avanzar(10 * 60_000);
    const nuevo = await modulo.alternarSueno(); // S2 inicia
    await modulo.deshacer(cierre);

    const estado = await modulo.estadoHoy();
    expect(estado.durmiendo?.id).toBe(nuevo.evento.id);
  });

  it("deshacer un sueño que había cerrado a otro lo reabre sin fin estimado", async () => {
    const { modulo, repositorio } = crearDispositivo("2026-12-30T14:00:00Z");
    // Estado como lo deja el servidor tras el efecto compuesto: S1 cerrada con
    // fin estimado a la hora de S2, y S2 abierta.
    const s1 = filaEvento({
      id: "sueno-1",
      tipo: "sueño",
      ocurrido_en: "2026-12-30T13:00:00.000Z",
      termina_en: "2026-12-30T14:00:00.000Z",
      datos: { fin_estimado: true },
    });
    const s2 = filaEvento({
      id: "sueno-2",
      tipo: "sueño",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
    });
    await repositorio.escribir([s1, s2], [], "2026-12-30T14:00:00.000Z");

    await modulo.deshacer({ evento: s2, fueCierre: false });

    const filas = await repositorio.listar();
    expect(filas.find((e) => e.id === "sueno-2")!.anulado_en).not.toBeNull();
    const reabierta = filas.find((e) => e.id === "sueno-1")!;
    expect(reabierta.termina_en).toBeNull();
    expect(reabierta.datos).toMatchObject({ fin_estimado: false });
  });

  it("deshacer dos veces la misma acción no encola nada nuevo", async () => {
    const { modulo, repositorio } = crearDispositivo();
    const registro = await modulo.registrarToma(TOMA_PECHO);
    await modulo.deshacer(registro);
    const antes = repositorio.encoladas().length;
    await modulo.deshacer(registro);
    expect(repositorio.encoladas()).toHaveLength(antes);
  });
});

describe("outbox", () => {
  it("cada escritura local encola su intención tipada", async () => {
    const { modulo, repositorio, avanzar } = crearDispositivo("2026-12-30T14:00:00Z");
    await modulo.registrarToma(TOMA_PECHO);
    expect(repositorio.encoladas()[0]).toMatchObject({
      tipo: "crear_evento",
      hogar_id: CONTEXTO.hogarId,
    });

    await modulo.alternarSueno();
    avanzar(15 * 60_000);
    await modulo.alternarSueno();
    expect(repositorio.encoladas()[1]).toMatchObject({ tipo: "crear_evento" });
    expect(repositorio.encoladas()[2]).toMatchObject({
      tipo: "cerrar_sueno",
      termina_en: "2026-12-30T14:15:00.000Z",
      fin_estimado: false,
    });
  });
});

describe("estado de hoy", () => {
  it("cuenta los eventos por el día en la zona horaria del hogar", async () => {
    const { modulo, repositorio } = crearDispositivo("2026-12-31T01:30:00Z");
    // Hogar UTC-3: "hoy" es 2026-12-30 local (2026-12-30T03:00Z a 2026-12-31T03:00Z).
    const ayer = filaEvento({
      id: "ayer",
      tipo: "toma",
      subtipo: "pecho",
      ocurrido_en: "2026-12-30T02:00:00.000Z", // 2026-12-29 23:00 local
      datos: { lado: "izq" },
    });
    const hoy = filaEvento({
      id: "hoy",
      tipo: "toma",
      subtipo: "pecho",
      ocurrido_en: "2026-12-30T04:00:00.000Z", // 2026-12-30 01:00 local
      datos: { lado: "izq" },
    });
    await repositorio.escribir([ayer, hoy], [], "2026-12-31T01:30:00.000Z");

    const estado = await modulo.estadoHoy();
    expect(estado.eventosHoy.map((e) => e.id)).toEqual(["hoy"]);
    expect(estado.ultimaToma?.id).toBe("hoy");
  });

  it("los anulados no se muestran", async () => {
    const { modulo } = crearDispositivo();
    const registro = await modulo.registrarPanal({ contenido: "pis" });
    await modulo.deshacer(registro);
    const estado = await modulo.estadoHoy();
    expect(estado.eventosHoy).toHaveLength(0);
    expect(estado.ultimoPanal).toBeNull();
  });
});

describe("sin hogar abierto", () => {
  it("el estado viene vacío y no se puede registrar", async () => {
    const repositorio = crearRepositorioEventosEnMemoria(null);
    const modulo = crearModuloEventos({
      repositorio,
      reloj: { ahora: () => new Date("2026-12-30T14:00:00Z") },
      generarId: () => "evento-1",
    });
    expect((await modulo.estadoHoy()).eventosHoy).toEqual([]);
    await expect(modulo.registrarToma(TOMA_PECHO)).rejects.toThrow();
  });
});