import { describe, expect, it } from "vitest";
import type { FilaEvento } from "../../../platform/servidor";
import { crearRepositorioEventosEnMemoria } from "../data/repositorio-eventos-memoria";
import { crearModuloEventos } from "./eventos";
import type { PuenteRutina } from "./puente-rutina";
import { ErrorEvento, NOTA_MAX, parsearNumero, validarNota } from "./validacion";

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

describe("parsearNumero (coma o punto decimal, D5)", () => {
  it("acepta coma o punto y conserva un decimal", () => {
    expect(parsearNumero("37,5", 25, 45)).toBe(37.5);
    expect(parsearNumero("37.5", 25, 45)).toBe(37.5);
    expect(parsearNumero(" 8,2 ", 0.5, 50)).toBe(8.2);
    expect(parsearNumero("41", 20, 60)).toBe(41);
  });

  it("rechaza vacío, no numérico, más decimales y fuera de rango", () => {
    expect(parsearNumero("", 25, 45)).toBeNull();
    expect(parsearNumero("abc", 25, 45)).toBeNull();
    expect(parsearNumero("37,55", 25, 45)).toBeNull(); // dos decimales
    expect(parsearNumero("24,9", 25, 45)).toBeNull(); // bajo el mínimo
    expect(parsearNumero("45,1", 25, 45)).toBeNull(); // sobre el máximo
    expect(parsearNumero("0", 0.5, 50)).toBeNull(); // dosis/peso > 0
  });
});

describe("nota libre (D4)", () => {
  it("validarNota acepta hasta 250 y rechaza 251", () => {
    expect(() => validarNota("x".repeat(NOTA_MAX))).not.toThrow();
    expect(() => validarNota("x".repeat(NOTA_MAX + 1))).toThrow(ErrorEvento);
    try {
      validarNota("x".repeat(NOTA_MAX + 1));
    } catch (e) {
      expect((e as ErrorEvento).codigo).toBe("nota-muy-larga");
    }
    expect(() => validarNota(null)).not.toThrow();
    expect(() => validarNota(undefined)).not.toThrow();
  });

  it("registrarSalud y registrarCrecimiento aceptan la nota opcional", async () => {
    const { modulo, repositorio } = crearDispositivo();
    const nota = "Todo tranquilo después de la toma.";
    const { evento } = await modulo.registrarSalud(
      { subtipo: "temperatura", valor_c: 36.8 },
      { nota },
    );
    expect(evento.nota).toBe(nota);
    const { evento: ev2 } = await modulo.registrarCrecimiento({ peso_kg: 8.2 }, { nota });
    expect(ev2.nota).toBe(nota);
    expect((await repositorio.listar()).map((e) => e.nota)).toEqual([nota, nota]);
  });

  it("rechaza una nota libre de más de 250 caracteres", async () => {
    const { modulo } = crearDispositivo();
    await expect(
      modulo.registrarSalud(
        { subtipo: "temperatura", valor_c: 36.8 },
        { nota: "x".repeat(NOTA_MAX + 1) },
      ),
    ).rejects.toMatchObject({ codigo: "nota-muy-larga" });
  });
});

describe("salud: los tres subtipos", () => {
  it("medicación guarda nombre, dosis, unidad y vía opcional", async () => {
    const { modulo, repositorio } = crearDispositivo();
    const { evento } = await modulo.registrarSalud({
      subtipo: "medicación",
      nombre: "Paracetamol",
      dosis: 37.5,
      unidad: "mg",
      via: "oral",
    });
    expect(evento.tipo).toBe("salud");
    expect(evento.subtipo).toBe("medicación");
    expect(evento.datos).toEqual({
      nombre: "Paracetamol",
      dosis: 37.5,
      unidad: "mg",
      via: "oral",
    });
    // Sin vía: la clave opcional no entra en `datos`.
    const { evento: sinVia } = await modulo.registrarSalud({
      subtipo: "medicación",
      nombre: "Ibuprofeno",
      dosis: 5,
      unidad: "gotas",
    });
    expect(sinVia.datos).not.toHaveProperty("via");
    expect((await repositorio.listar()).map((e) => e.subtipo)).toEqual([
      "medicación",
      "medicación",
    ]);
  });

  it("temperatura guarda valor_c con un decimal y método opcional", async () => {
    const { modulo } = crearDispositivo();
    const { evento } = await modulo.registrarSalud({
      subtipo: "temperatura",
      valor_c: 37.5,
      metodo: "axilar",
    });
    expect(evento.datos).toEqual({ valor_c: 37.5, metodo: "axilar" });
    const { evento: sinMetodo } = await modulo.registrarSalud({
      subtipo: "temperatura",
      valor_c: 36.8,
    });
    expect(sinMetodo.datos).not.toHaveProperty("metodo");
  });

  it("síntoma guarda descripción e intensidad opcional", async () => {
    const { modulo } = crearDispositivo();
    const { evento } = await modulo.registrarSalud({
      subtipo: "síntoma",
      descripcion: "congestión nasal",
      intensidad: "leve",
    });
    expect(evento.datos).toEqual({ descripcion: "congestión nasal", intensidad: "leve" });
    const { evento: sinIntensidad } = await modulo.registrarSalud({
      subtipo: "síntoma",
      descripcion: "exantema",
    });
    expect(sinIntensidad.datos).not.toHaveProperty("intensidad");
  });
});

describe("crecimiento", () => {
  it("guarda peso, talla y perímetro con un decimal", async () => {
    const { modulo } = crearDispositivo();
    const { evento } = await modulo.registrarCrecimiento({
      peso_kg: 8.2,
      talla_cm: 65.0,
      perimetro_cm: 41.3,
    });
    expect(evento.tipo).toBe("crecimiento");
    expect(evento.subtipo).toBeNull();
    expect(evento.datos).toEqual({ peso_kg: 8.2, talla_cm: 65, perimetro_cm: 41.3 });
  });

  it("acepta solo alguno de los valores", async () => {
    const { modulo } = crearDispositivo();
    const { evento } = await modulo.registrarCrecimiento({ talla_cm: 65.5 });
    expect(evento.datos).toEqual({ talla_cm: 65.5 });
  });

  it("rechaza quedarse sin valores", async () => {
    const { modulo } = crearDispositivo();
    await expect(modulo.registrarCrecimiento({})).rejects.toMatchObject({
      codigo: "crecimiento-vacio",
    });
  });
});

describe("nota", () => {
  it("guarda texto y categoría", async () => {
    const { modulo } = crearDispositivo();
    const { evento } = await modulo.registrarNota({
      texto: "Hoy sonrió por primera vez",
      categoria: "hito",
    });
    expect(evento.tipo).toBe("nota");
    expect(evento.datos).toEqual({
      texto: "Hoy sonrió por primera vez",
      categoria: "hito",
    });
  });

  it("rechaza texto vacío y más de 250 caracteres", async () => {
    const { modulo } = crearDispositivo();
    await expect(
      modulo.registrarNota({ texto: "   ", categoria: "otro" }),
    ).rejects.toMatchObject({ codigo: "datos-invalidos" });
    await expect(
      modulo.registrarNota({ texto: "x".repeat(NOTA_MAX + 1), categoria: "otro" }),
    ).rejects.toMatchObject({ codigo: "nota-muy-larga" });
  });

  it("recorta el texto antes de guardarlo", async () => {
    const { modulo } = crearDispositivo();
    const { evento } = await modulo.registrarNota({
      texto: "  primero y último  ",
      categoria: "otro",
    });
    expect(evento.datos).toMatchObject({ texto: "primero y último" });
  });
});

describe("corrección en el lugar", () => {
  it("aplica el parche, fusiona datos y marca editado_en/editado_por", async () => {
    const { modulo, repositorio, avanzar } = crearDispositivo("2026-12-30T14:00:00Z");
    const { evento } = await modulo.registrarSalud({
      subtipo: "temperatura",
      valor_c: 37.5,
      metodo: "axilar",
    });
    avanzar(10 * 60_000);

    await modulo.corregirEvento(evento.id, {
      datos: { valor_c: 38.2 } as never,
      nota: "Después del baño",
    });

    const fila = (await repositorio.listar()).find((e) => e.id === evento.id)!;
    expect(fila.datos).toEqual({ valor_c: 38.2, metodo: "axilar" }); // merge, no reemplazo
    expect(fila.nota).toBe("Después del baño");
    expect(fila.editado_en).toBe("2026-12-30T14:10:00.000Z");
    expect(fila.editado_por).toBe(CONTEXTO.usuarioId);
    // Inmutables intactos.
    expect(fila.tipo).toBe("salud");
    expect(fila.subtipo).toBe("temperatura");
    expect(fila.registrado_por).toBe(CONTEXTO.usuarioId);
    expect(fila.creado_en).toBe(evento.creado_en);
    // La mutación tipada va al outbox.
    expect(repositorio.encoladas().at(-1)).toMatchObject({
      tipo: "corregir_evento",
      evento_id: evento.id,
      datos: { valor_c: 38.2 },
    });
  });

  it("cambiar la hora trunca a minuto y valida que no sea futura", async () => {
    const { modulo, repositorio } = crearDispositivo("2026-12-30T14:00:00Z");
    const { evento } = await modulo.registrarNota({ texto: "hito", categoria: "hito" });

    await modulo.corregirEvento(evento.id, {
      ocurridoEn: new Date("2026-12-30T13:45:30Z"),
    });
    const fila = (await repositorio.listar()).find((e) => e.id === evento.id)!;
    expect(fila.ocurrido_en).toBe("2026-12-30T13:45:00.000Z");

    await expect(
      modulo.corregirEvento(evento.id, { ocurridoEn: new Date("2026-12-30T14:06:00Z") }),
    ).rejects.toMatchObject({ codigo: "hora-futura" });
  });

  it("una nota explícita null la limpia", async () => {
    const { modulo, repositorio } = crearDispositivo();
    const { evento } = await modulo.registrarSalud(
      { subtipo: "temperatura", valor_c: 36.8 },
      { nota: " temporal" },
    );
    await modulo.corregirEvento(evento.id, { nota: null });
    const fila = (await repositorio.listar()).find((e) => e.id === evento.id)!;
    expect(fila.nota).toBeNull();
  });

  it("rechaza corregir un evento anulado", async () => {
    const { modulo } = crearDispositivo();
    const registro = await modulo.registrarToma(TOMA_PECHO);
    await modulo.anularEvento(registro.evento.id);
    await expect(
      modulo.corregirEvento(registro.evento.id, { nota: "aunque esté anulado" }),
    ).rejects.toMatchObject({ codigo: "evento-anulado" });
  });

  it("fusiona el parche de datos sobre los existentes (no los reemplaza)", async () => {
    const { modulo, repositorio } = crearDispositivo();
    const { evento } = await modulo.registrarCrecimiento({ peso_kg: 8.2, talla_cm: 65.0 });
    await modulo.corregirEvento(evento.id, { datos: { peso_kg: 8.4 } as never });
    const fila = (await repositorio.listar()).find((e) => e.id === evento.id)!;
    expect(fila.datos).toEqual({ peso_kg: 8.4, talla_cm: 65 });
  });

  it("una corrección de sueño que lo deja abierto no puede convivir con otro abierto", async () => {
    const { modulo, repositorio } = crearDispositivo("2026-12-30T14:00:00Z");
    // S1 abierta y S2 abierta (como si hubieran nacido en dos dispositivos).
    const s1 = filaEvento({
      id: "sueno-1",
      tipo: "sueño",
      ocurrido_en: "2026-12-30T13:00:00.000Z",
    });
    const s2 = filaEvento({
      id: "sueno-2",
      tipo: "sueño",
      ocurrido_en: "2026-12-30T13:30:00.000Z",
      secuencia: 2,
    });
    await repositorio.escribir([s1, s2], [], "2026-12-30T14:00:00.000Z");

    // Corregir S1 para cerrarlo está bien...
    await modulo.corregirEvento("sueno-1", {
      terminaEn: new Date("2026-12-30T13:20:00Z"),
    });
    // ...pero reabrirlo con S2 abierta debe rechazarse (D7).
    await expect(
      modulo.corregirEvento("sueno-1", { terminaEn: null }),
    ).rejects.toMatchObject({ codigo: "sueno-abierto" });
  });
});

describe("anulación", () => {
  it("deja tombstone con anulado_en/anulado_por y oculta el evento", async () => {
    const { modulo, repositorio, avanzar } = crearDispositivo("2026-12-30T14:00:00Z");
    const { evento } = await modulo.registrarSalud({
      subtipo: "temperatura",
      valor_c: 36.8,
    });
    avanzar(5 * 60_000);

    await modulo.anularEvento(evento.id);

    const filas = await repositorio.listar();
    expect(filas).toHaveLength(1); // no se borra físicamente
    const fila = filas[0]!;
    expect(fila.anulado_en).toBe("2026-12-30T14:05:00.000Z");
    expect(fila.anulado_por).toBe(CONTEXTO.usuarioId);
    expect((await modulo.estadoHoy()).eventosHoy).toHaveLength(0);
    expect(repositorio.encoladas().at(-1)).toMatchObject({ tipo: "anular_evento" });
  });

  it("anular dos veces no encola nada nuevo (idempotente)", async () => {
    const { modulo, repositorio } = crearDispositivo();
    const { evento } = await modulo.registrarPanal({ contenido: "pis" });
    await modulo.anularEvento(evento.id);
    const antes = repositorio.encoladas().length;
    await modulo.anularEvento(evento.id);
    expect(repositorio.encoladas()).toHaveLength(antes);
  });

  it("anular el sueño que cerró a otro con fin estimado lo reabre", async () => {
    const { modulo, repositorio } = crearDispositivo("2026-12-30T14:00:00Z");
    // Estado compuesto como lo deja el servidor tras el cierre estimado:
    // S1 cerrada en el ocurrido_en de S2, marcada con fin_estimado.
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
      secuencia: 2,
    });
    await repositorio.escribir([s1, s2], [], "2026-12-30T14:00:00.000Z");

    await modulo.anularEvento("sueno-2");

    const filas = await repositorio.listar();
    expect(filas.find((e) => e.id === "sueno-2")!.anulado_en).not.toBeNull();
    const reabierta = filas.find((e) => e.id === "sueno-1")!;
    expect(reabierta.termina_en).toBeNull();
    expect(reabierta.datos).toMatchObject({ fin_estimado: false });
    expect(repositorio.encoladas().some((m) => m.tipo === "reabrir_sueno")).toBe(true);
  });
});

describe("puente con rutina (ticket-05, D2)", () => {
  /** Stub del puente: registra las llamadas y devuelve un desvío configurable. */
  function crearPuente(desvio: number | null = null) {
    const llamadas: { tipo: "emparejar" | "desvincular" | "reemparejar"; args: unknown[] }[] = [];
    const puente: PuenteRutina = {
      emparejarEvento: async (evento) => void llamadas.push({ tipo: "emparejar", args: [evento] }),
      desvincularPorEvento: async (eventoId) =>
        void llamadas.push({ tipo: "desvincular", args: [eventoId] }),
      reemparejarPorCorreccion: async (evento, nuevaHora) => {
        llamadas.push({ tipo: "reemparejar", args: [evento, nuevaHora] });
        return desvio;
      },
    };
    return { puente, llamadas };
  }

  function crearDispositivoConPuente(
    inicio = "2026-12-30T14:00:00Z",
    desvio: number | null = null,
  ) {
    const { reloj, avanzar } = crearReloj(inicio);
    let n = 0;
    const repositorio = crearRepositorioEventosEnMemoria(CONTEXTO);
    const { puente, llamadas } = crearPuente(desvio);
    const modulo = crearModuloEventos({
      repositorio,
      reloj,
      generarId: () => `evento-${String(++n).padStart(4, "0")}`,
      rutina: puente,
    });
    return { modulo, repositorio, llamadas, avanzar };
  }

  it("registrarToma pasa el evento nuevo al emparejamiento", async () => {
    const { modulo, llamadas } = crearDispositivoConPuente();
    const { evento } = await modulo.registrarToma(TOMA_PECHO);
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]!.tipo).toBe("emparejar");
    expect(llamadas[0]!.args[0]).toBe(evento);
  });

  it("alternarSueno al iniciar empareja; al cerrar, no", async () => {
    const { modulo, llamadas } = crearDispositivoConPuente();
    await modulo.alternarSueno();
    expect(llamadas.filter((l) => l.tipo === "emparejar")).toHaveLength(1);
    llamadas.length = 0;
    await modulo.alternarSueno(); // cierre: no es un evento nuevo
    expect(llamadas).toHaveLength(0);
  });

  it("anularEvento desvincula el paso del día", async () => {
    const { modulo, llamadas } = crearDispositivoConPuente();
    const { evento } = await modulo.registrarToma(TOMA_PECHO);
    llamadas.length = 0;
    await modulo.anularEvento(evento.id);
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]).toMatchObject({ tipo: "desvincular", args: [evento.id] });
  });

  it("deshacer una toma desvincula (delega en anular)", async () => {
    const { modulo, llamadas } = crearDispositivoConPuente();
    const registro = await modulo.registrarToma(TOMA_PECHO);
    llamadas.length = 0;
    await modulo.deshacer(registro);
    expect(llamadas.some((l) => l.tipo === "desvincular")).toBe(true);
  });

  it("corregir la hora reempareja y propaga el desvío a la UI", async () => {
    const { modulo, llamadas, avanzar } = crearDispositivoConPuente(
      "2026-12-30T14:00:00Z",
      45,
    );
    const { evento } = await modulo.registrarToma(TOMA_PECHO);
    avanzar(45 * 60_000); // ahora 14:45; corregir a 14:30 es una hora pasada.
    const desvio = await modulo.corregirEvento(evento.id, {
      ocurridoEn: new Date("2026-12-30T14:30:00Z"),
    });
    expect(desvio).toBe(45);
    const reemparejar = llamadas.filter((l) => l.tipo === "reemparejar");
    expect(reemparejar).toHaveLength(1);
    // La hora corregida, truncada al minuto como quedó guardada, viaja al puente.
    expect((reemparejar[0]!.args[1] as Date).toISOString()).toBe("2026-12-30T14:30:00.000Z");
  });

  it("corregir sin tocar la hora no reempareja", async () => {
    const { modulo, llamadas } = crearDispositivoConPuente();
    const { evento } = await modulo.registrarToma(TOMA_PECHO);
    llamadas.length = 0;
    expect(await modulo.corregirEvento(evento.id, { nota: "listo" })).toBeNull();
    expect(llamadas.some((l) => l.tipo === "reemparejar")).toBe(false);
  });

  it("sin puente inyectado, registrar, anular y corregir funcionan igual", async () => {
    const { modulo } = crearDispositivo(); // sin deps.rutina
    const { evento } = await modulo.registrarToma(TOMA_PECHO);
    expect(await modulo.corregirEvento(evento.id, { nota: "x" })).toBeNull();
    await modulo.anularEvento(evento.id);
  });
});