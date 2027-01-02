import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DatosEvento, FilaEvento, Mutacion } from "../../src/platform/servidor";
import {
  admin,
  pedidoAlta,
  servidorReal,
  vaciarServidor,
} from "./entorno";

const propio = pedidoAlta();
let anaId: string;

/** Una fila de evento completa para armar mutaciones `crear_evento`. */
function evento(parcial: Partial<FilaEvento> & Pick<FilaEvento, "id" | "tipo" | "ocurrido_en">): FilaEvento {
  return {
    hogar_id: propio.hogarId,
    bebe_id: propio.bebeId,
    subtipo: null,
    termina_en: null,
    datos: {},
    nota: null,
    registrado_por: anaId,
    editado_en: null,
    editado_por: null,
    anulado_en: null,
    anulado_por: null,
    creado_en: parcial.ocurrido_en,
    actualizado_en: parcial.ocurrido_en,
    secuencia: 0,
    ...parcial,
  };
}

function crear(ev: FilaEvento, id = crypto.randomUUID()): Mutacion {
  return { id, tipo: "crear_evento", hogar_id: ev.hogar_id, evento: ev };
}

async function borrarEventos() {
  const { error } = await admin.from("eventos").delete().neq("id", "00000000-0000-0000-0000-000000000000");
  if (error) throw error;
}

/** PostgREST devuelve los timestamptz como `+00:00`; comparamos en ISO canónico. */
function iso(valor: string) {
  return new Date(valor).toISOString();
}

async function filaDe(id: string) {
  const { data, error } = await admin.from("eventos").select("*").eq("id", id).single();
  if (error) throw error;
  return data;
}

beforeAll(async () => {
  await vaciarServidor();
  const servidor = servidorReal();
  await servidor.darDeAlta(propio);
  await servidor.ingresar(propio);
  anaId = (await servidor.sesionActual())!.usuarioId;
}, 60_000);
beforeEach(borrarEventos);
afterAll(vaciarServidor);

describe("crear_evento: los tres tipos secundarios", () => {
  it("acepta salud/medicación con vía opcional", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const ev = evento({
      id: crypto.randomUUID(),
      tipo: "salud",
      subtipo: "medicación",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
      datos: { nombre: "Paracetamol", dosis: 37.5, unidad: "mg", via: "oral" },
    });

    const [resultado] = await servidor.pushEventos([crear(ev)]);
    expect(resultado!.estado).toBe("aceptada");
    expect(resultado!.evento!.subtipo).toBe("medicación");
    const fila = await filaDe(ev.id);
    expect(fila.datos).toMatchObject({ nombre: "Paracetamol", dosis: 37.5, unidad: "mg", via: "oral" });
  });

  it("acepta salud/temperatura con un decimal", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const ev = evento({
      id: crypto.randomUUID(),
      tipo: "salud",
      subtipo: "temperatura",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
      datos: { valor_c: 37.5, metodo: "axilar" },
    });

    const [resultado] = await servidor.pushEventos([crear(ev)]);
    expect(resultado!.estado).toBe("aceptada");
    expect((await filaDe(ev.id)).datos).toMatchObject({ valor_c: 37.5, metodo: "axilar" });
  });

  it("acepta salud/síntoma", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const ev = evento({
      id: crypto.randomUUID(),
      tipo: "salud",
      subtipo: "síntoma",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
      datos: { descripcion: "congestión nasal", intensidad: "leve" },
    });

    const [resultado] = await servidor.pushEventos([crear(ev)]);
    expect(resultado!.estado).toBe("aceptada");
  });

  it("acepta crecimiento con al menos un valor", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const ev = evento({
      id: crypto.randomUUID(),
      tipo: "crecimiento",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
      datos: { peso_kg: 8.2, talla_cm: 65.0 },
    });

    const [resultado] = await servidor.pushEventos([crear(ev)]);
    expect(resultado!.estado).toBe("aceptada");
    expect((await filaDe(ev.id)).datos).toMatchObject({ peso_kg: 8.2, talla_cm: 65 });
  });

  it("acepta nota con texto y categoría", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const ev = evento({
      id: crypto.randomUUID(),
      tipo: "nota",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
      datos: { texto: "Hoy sonrió por primera vez", categoria: "hito" },
    });

    const [resultado] = await servidor.pushEventos([crear(ev)]);
    expect(resultado!.estado).toBe("aceptada");
  });
});

describe("evento_valido repite las reglas del cliente", () => {
  const servidorCasos: Array<{ nombre: string; ev: FilaEvento }> = [
    {
      nombre: "temperatura fuera de rango (50 °C)",
      ev: evento({
        id: crypto.randomUUID(),
        tipo: "salud",
        subtipo: "temperatura",
        ocurrido_en: "2026-12-30T14:00:00.000Z",
        datos: { valor_c: 50 },
      }),
    },
    {
      nombre: "temperatura con dos decimales",
      ev: evento({
        id: crypto.randomUUID(),
        tipo: "salud",
        subtipo: "temperatura",
        ocurrido_en: "2026-12-30T14:00:00.000Z",
        datos: { valor_c: 37.55 },
      }),
    },
    {
      nombre: "crecimiento sin ningún valor",
      ev: evento({
        id: crypto.randomUUID(),
        tipo: "crecimiento",
        ocurrido_en: "2026-12-30T14:00:00.000Z",
        datos: {},
      }),
    },
    {
      nombre: "peso fuera de rango (60 kg)",
      ev: evento({
        id: crypto.randomUUID(),
        tipo: "crecimiento",
        ocurrido_en: "2026-12-30T14:00:00.000Z",
        datos: { peso_kg: 60 },
      }),
    },
    {
      // Hallazgo de QA: el cliente con el bug mandaba esto y el servidor lo
      // insertaba — `evento_valido` devolvía SQL NULL (`#>>` sobre un null de
      // JSON) y `if not NULL` no dispara el rechazo.
      nombre: "crecimiento con peso_kg null explícito",
      ev: evento({
        id: crypto.randomUUID(),
        tipo: "crecimiento",
        ocurrido_en: "2026-12-30T14:00:00.000Z",
        datos: { peso_kg: null } as unknown as DatosEvento,
      }),
    },
    {
      nombre: "crecimiento con un null explícito junto a un valor válido",
      ev: evento({
        id: crypto.randomUUID(),
        tipo: "crecimiento",
        ocurrido_en: "2026-12-30T14:00:00.000Z",
        datos: { peso_kg: 8.2, talla_cm: null } as unknown as DatosEvento,
      }),
    },
    {
      // La misma clase de NULL-propagación afectaba a `lado` en pecho.
      nombre: "toma de pecho con lado null explícito",
      ev: evento({
        id: crypto.randomUUID(),
        tipo: "toma",
        subtipo: "pecho",
        ocurrido_en: "2026-12-30T14:00:00.000Z",
        datos: { lado: null } as unknown as DatosEvento,
      }),
    },
    {
      nombre: "nota con texto de 251 caracteres",
      ev: evento({
        id: crypto.randomUUID(),
        tipo: "nota",
        ocurrido_en: "2026-12-30T14:00:00.000Z",
        datos: { texto: "x".repeat(251), categoria: "otro" },
      }),
    },
    {
      nombre: "nota libre de 251 caracteres",
      ev: evento({
        id: crypto.randomUUID(),
        tipo: "toma",
        subtipo: "pecho",
        ocurrido_en: "2026-12-30T14:00:00.000Z",
        datos: { lado: "izq" },
        nota: "x".repeat(251),
      }),
    },
    {
      nombre: "subtipo que no corresponde al tipo",
      ev: evento({
        id: crypto.randomUUID(),
        tipo: "crecimiento",
        subtipo: "pecho",
        ocurrido_en: "2026-12-30T14:00:00.000Z",
        datos: { peso_kg: 8.2 },
      }),
    },
  ];

  for (const { nombre, ev } of servidorCasos) {
    it(`rechaza ${nombre}`, async () => {
      const servidor = servidorReal();
      await servidor.ingresar(propio);
      const [resultado] = await servidor.pushEventos([crear(ev)]);
      expect(resultado!.estado).toBe("rechazada");
    });
  }
});

describe("corregir_evento", () => {
  it("aplica el parche fusionando datos y marca editado_en/editado_por", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const ev = evento({
      id: crypto.randomUUID(),
      tipo: "salud",
      subtipo: "temperatura",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
      datos: { valor_c: 37.5, metodo: "axilar" },
      nota: "primera",
    });
    await servidor.pushEventos([crear(ev)]);

    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "corregir_evento",
        hogar_id: propio.hogarId,
        evento_id: ev.id,
        datos: { valor_c: 38.2 },
        nota: "después del baño",
        editado_en: "2026-12-30T14:10:00.000Z",
        editado_por: anaId,
      },
    ]);
    expect(resultado!.estado).toBe("aceptada");
    const fila = await filaDe(ev.id);
    // El parche de datos se fusiona: `metodo` sobrevive.
    expect(fila.datos).toMatchObject({ valor_c: 38.2, metodo: "axilar" });
    expect(fila.nota).toBe("después del baño");
    expect(iso(fila.editado_en)).toBe("2026-12-30T14:10:00.000Z");
    expect(fila.editado_por).toBe(anaId);
    // Inmutables intactos.
    expect(fila.tipo).toBe("salud");
    expect(fila.subtipo).toBe("temperatura");
    expect(fila.registrado_por).toBe(anaId);
  });

  it("rechaza una corrección que fusiona un null explícito (evento_invalido)", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const ev = evento({
      id: crypto.randomUUID(),
      tipo: "crecimiento",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
      datos: { peso_kg: 8.2 },
    });
    await servidor.pushEventos([crear(ev)]);

    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "corregir_evento",
        hogar_id: propio.hogarId,
        evento_id: ev.id,
        datos: { peso_kg: null } as unknown as Partial<DatosEvento>,
        editado_en: "2026-12-30T14:10:00.000Z",
        editado_por: anaId,
      },
    ]);
    expect(resultado!.estado).toBe("rechazada");
    expect(resultado!.motivo).toContain("evento_invalido");
    // La fila queda intacta: el parche con null no se aplica.
    const fila = await filaDe(ev.id);
    expect(fila.datos).toMatchObject({ peso_kg: 8.2 });
    expect(fila.editado_en).toBeNull();
  });

  it("rechaza la corrección de una fila anulada (evento_anulado)", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const ev = evento({
      id: crypto.randomUUID(),
      tipo: "nota",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
      datos: { texto: "hito", categoria: "hito" },
    });
    await servidor.pushEventos([crear(ev)]);
    await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "anular_evento",
        hogar_id: propio.hogarId,
        evento_id: ev.id,
        anulado_en: "2026-12-30T14:05:00.000Z",
        anulado_por: anaId,
      },
    ]);

    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "corregir_evento",
        hogar_id: propio.hogarId,
        evento_id: ev.id,
        datos: { texto: "corregido" },
        editado_en: "2026-12-30T14:06:00.000Z",
        editado_por: anaId,
      },
    ]);
    expect(resultado!.estado).toBe("rechazada");
    expect(resultado!.motivo).toContain("evento_anulado");
  });

  it("rechaza una corrección con autoría que no coincide (autoría_inválida)", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const ev = evento({
      id: crypto.randomUUID(),
      tipo: "nota",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
      datos: { texto: "hito", categoria: "hito" },
    });
    await servidor.pushEventos([crear(ev)]);

    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "corregir_evento",
        hogar_id: propio.hogarId,
        evento_id: ev.id,
        datos: { texto: "forjado" },
        editado_en: "2026-12-30T14:06:00.000Z",
        editado_por: crypto.randomUUID(), // no es la sesión
      },
    ]);
    expect(resultado!.estado).toBe("rechazada");
    expect(resultado!.motivo).toContain("autoría_inválida");
  });

  it("una corrección de sueño que lo deja abierto choca con otro abierto (sueno_abierto)", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    // `fin_estimado` es obligatorio en el payload real de un sueño; antes el
    // servidor lo colaba por la lógica de tres valores de `evento_valido`.
    const s1 = evento({
      id: crypto.randomUUID(),
      tipo: "sueño",
      ocurrido_en: "2026-12-30T13:00:00.000Z",
      datos: { fin_estimado: false },
    });
    const s2 = evento({
      id: crypto.randomUUID(),
      tipo: "sueño",
      ocurrido_en: "2026-12-30T13:30:00.000Z",
      datos: { fin_estimado: false },
    });
    // Al crearse S2, el servidor cierra S1 con fin estimado; S2 queda abierta.
    await servidor.pushEventos([crear(s1), crear(s2)]);
    // Corregimos S1 para reabrirla (termina_en = null) mientras S2 sigue
    // abierta: el servidor lo rechaza (invariante de ticket-03).
    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "corregir_evento",
        hogar_id: propio.hogarId,
        evento_id: s1.id,
        termina_en: null,
        editado_en: "2026-12-30T14:00:00.000Z",
        editado_por: anaId,
      },
    ]);
    expect(resultado!.estado).toBe("rechazada");
    expect(resultado!.motivo).toContain("sueno_abierto");
  });
});

describe("anular_evento", () => {
  it("rechaza una anulación con autoría forjada", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const ev = evento({
      id: crypto.randomUUID(),
      tipo: "nota",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
      datos: { texto: "hito", categoria: "hito" },
    });
    await servidor.pushEventos([crear(ev)]);

    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "anular_evento",
        hogar_id: propio.hogarId,
        evento_id: ev.id,
        anulado_en: "2026-12-30T14:05:00.000Z",
        anulado_por: crypto.randomUUID(), // no es la sesión
      },
    ]);
    expect(resultado!.estado).toBe("rechazada");
    expect(resultado!.motivo).toContain("autoría_inválida");
    // La fila sigue activa.
    const fila = await filaDe(ev.id);
    expect(fila.anulado_en).toBeNull();
  });

  it("anular dos veces es idempotente y deja el tombstone", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const ev = evento({
      id: crypto.randomUUID(),
      tipo: "nota",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
      datos: { texto: "hito", categoria: "hito" },
    });
    await servidor.pushEventos([crear(ev)]);
    const mutacion = {
      id: crypto.randomUUID(),
      tipo: "anular_evento" as const,
      hogar_id: propio.hogarId,
      evento_id: ev.id,
      anulado_en: "2026-12-30T14:05:00.000Z",
      anulado_por: anaId,
    };

    await servidor.pushEventos([mutacion]);
    const segunda = await servidor.pushEventos([{ ...mutacion, id: crypto.randomUUID() }]);
    expect(segunda[0]!.estado).toBe("aceptada");
    const fila = await filaDe(ev.id);
    expect(iso(fila.anulado_en)).toBe("2026-12-30T14:05:00.000Z");
    expect(fila.anulado_por).toBe(anaId);
  });
});

describe("orden de verdad: LWW por llegada, no por hora del dispositivo", () => {
  it("con editado_en invertidos gana la corrección que llega última", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const ev = evento({
      id: crypto.randomUUID(),
      tipo: "salud",
      subtipo: "temperatura",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
      datos: { valor_c: 37.5 },
    });
    await servidor.pushEventos([crear(ev)]);
    const inicial = await servidor.pullEventos(0);

    // Dos correcciones offline: la primera con reloj 14:10, la segunda con
    // reloj 12:00 (invertido). Llega última la de 12:00 y debe ganar.
    await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "corregir_evento",
        hogar_id: propio.hogarId,
        evento_id: ev.id,
        datos: { valor_c: 38.2 },
        editado_en: "2026-12-30T14:10:00.000Z",
        editado_por: anaId,
      },
    ]);
    await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "corregir_evento",
        hogar_id: propio.hogarId,
        evento_id: ev.id,
        datos: { valor_c: 36.9 },
        editado_en: "2026-12-30T12:00:00.000Z", // hora de dispositivo anterior
        editado_por: anaId,
      },
    ]);

    // La fila canónica tiene los datos de la última en llegar y una secuencia
    // mayor que cualquier corrección previa.
    const fila = await filaDe(ev.id);
    expect(fila.datos).toMatchObject({ valor_c: 36.9 });
    expect(iso(fila.editado_en)).toBe("2026-12-30T12:00:00.000Z");
    expect(fila.secuencia).toBeGreaterThan(
      Math.max(...inicial.eventos.map((e) => e.secuencia)),
    );

    // El pull incremental entrega la fila canónica final.
    const incremental = await servidor.pullEventos(inicial.cursor);
    const cambiada = incremental.eventos.find((e) => e.id === ev.id)!;
    expect(cambiada.datos).toMatchObject({ valor_c: 36.9 });
  });
});