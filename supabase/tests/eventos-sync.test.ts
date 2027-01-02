import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FilaEvento, Mutacion } from "../../src/platform/servidor";
import {
  admin,
  clienteAnonimo,
  clienteCon,
  crearCuenta,
  pedidoAlta,
  servidorReal,
  vaciarServidor,
} from "./entorno";

const propio = pedidoAlta();
const ajeno = { hogarId: crypto.randomUUID(), bebeId: crypto.randomUUID() };
let anaId: string;
let beto: SupabaseClient;
let extrano: SupabaseClient;

/** Una fila de evento completa para armar mutaciones `crear_evento`. */
function evento(parcial: Partial<FilaEvento> & Pick<FilaEvento, "id" | "tipo" | "ocurrido_en">): FilaEvento {
  return {
    hogar_id: propio.hogarId,
    bebe_id: propio.bebeId,
    subtipo: null,
    termina_en: null,
    datos: { fin_estimado: false },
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

function crear(evento: FilaEvento, id = crypto.randomUUID()): Mutacion {
  return { id, tipo: "crear_evento", hogar_id: evento.hogar_id, evento };
}

async function borrarEventos() {
  const { error } = await admin.from("eventos").delete().neq("id", "00000000-0000-0000-0000-000000000000");
  if (error) throw error;
}

async function idsDeEventos(cliente: SupabaseClient) {
  const { data, error } = await cliente.from("eventos").select("id");
  if (error) throw error;
  return data.map((f: { id: string }) => f.id);
}

/** PostgREST devuelve los timestamptz como `+00:00`; comparamos en ISO canónico. */
function iso(valor: string) {
  return new Date(valor).toISOString();
}

async function insertar(tabla: string, fila: object) {
  const { error } = await admin.from(tabla).insert(fila);
  if (error) throw error;
}

beforeAll(async () => {
  await vaciarServidor();
  const servidor = servidorReal();
  await servidor.darDeAlta(propio);
  await servidor.ingresar(propio);
  anaId = (await servidor.sesionActual())!.usuarioId;
  // Beto: segundo cuidador con hogar propio (para comprobar el aislamiento).
  const otro = await crearCuenta("beto@example.com");
  beto = otro.cliente!;
  await insertar("hogares", { id: ajeno.hogarId, zona_horaria: "UTC", administrador_id: otro.id });
  await insertar("membresias", {
    id: crypto.randomUUID(),
    hogar_id: ajeno.hogarId,
    usuario_id: otro.id,
    nombre_visible: "Beto",
    rol: "administrador",
    estado: "activo",
  });
  await insertar("bebes", { id: ajeno.bebeId, hogar_id: ajeno.hogarId, nombre: "Tomi", fecha_nacimiento: "2026-01-01" });
  extrano = (await crearCuenta("extrano@example.com")).cliente!;
}, 60_000);
beforeEach(borrarEventos);
afterAll(vaciarServidor);

describe("push_eventos", () => {
  it("acepta una toma y devuelve la fila canónica con secuencia propia", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const toma = evento({
      id: crypto.randomUUID(),
      tipo: "toma",
      subtipo: "pecho",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
      datos: { lado: "izq" },
    });

    const [resultado] = await servidor.pushEventos([crear(toma)]);
    expect(resultado!.estado).toBe("aceptada");
    expect(resultado!.evento!.id).toBe(toma.id);
    expect(resultado!.evento!.secuencia).toBeGreaterThan(0);
    expect(resultado!.evento!.registrado_por).toBe(anaId);
  });

  it("rechaza un evento inválido sin tocar la tabla", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const invalido = evento({
      id: crypto.randomUUID(),
      tipo: "toma",
      subtipo: "pecho",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
      datos: { lado: "otro-lado" } as never,
    });

    const [resultado] = await servidor.pushEventos([crear(invalido)]);
    expect(resultado!.estado).toBe("rechazada");
    expect(await idsDeEventos(admin)).toEqual([]);
  });

  it("rechaza una autoría que no coincide con la sesión", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const forjado = evento({
      id: crypto.randomUUID(),
      tipo: "toma",
      subtipo: "pecho",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
      datos: { lado: "izq" },
      registrado_por: crypto.randomUUID(),
    });

    const [resultado] = await servidor.pushEventos([crear(forjado)]);
    expect(resultado!.estado).toBe("rechazada");
  });

  it("es idempotente: la misma mutación dos veces deja un solo evento", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const toma = evento({
      id: crypto.randomUUID(),
      tipo: "toma",
      subtipo: "pecho",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
      datos: { lado: "izq" },
    });
    const mutacion = crear(toma);

    await servidor.pushEventos([mutacion]);
    const segunda = await servidor.pushEventos([mutacion]);
    expect(segunda[0]!.estado).toBe("aceptada");
    expect(await idsDeEventos(admin)).toHaveLength(1);
  });

  it("iniciar un sueño abierto cierra el anterior con fin estimado", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const primero = evento({
      id: crypto.randomUUID(),
      tipo: "sueño",
      ocurrido_en: "2026-12-30T13:00:00.000Z",
    });
    const segundo = evento({
      id: crypto.randomUUID(),
      tipo: "sueño",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
    });

    await servidor.pushEventos([crear(primero)]);
    await servidor.pushEventos([crear(segundo)]);

    const { data } = await admin.from("eventos").select("id, termina_en, datos").eq("id", primero.id).single();
    expect(iso(data!.termina_en)).toBe("2026-12-30T14:00:00.000Z");
    expect(data!.datos).toMatchObject({ fin_estimado: true });
  });

  it("anular deja un tombstone y reabrir un sueño lo vuelve a abrir", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const sueno = evento({
      id: crypto.randomUUID(),
      tipo: "sueño",
      ocurrido_en: "2026-12-30T13:00:00.000Z",
    });
    await servidor.pushEventos([crear(sueno)]);

    await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "cerrar_sueno", hogar_id: propio.hogarId, evento_id: sueno.id, termina_en: "2026-12-30T13:30:00.000Z", fin_estimado: false },
    ]);
    let { data: cerrado } = await admin.from("eventos").select("termina_en").eq("id", sueno.id).single();
    expect(iso(cerrado!.termina_en)).toBe("2026-12-30T13:30:00.000Z");

    await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "reabrir_sueno", hogar_id: propio.hogarId, evento_id: sueno.id },
    ]);
    ({ data: cerrado } = await admin.from("eventos").select("termina_en").eq("id", sueno.id).single());
    expect(cerrado!.termina_en).toBeNull();

    await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "anular_evento", hogar_id: propio.hogarId, evento_id: sueno.id, anulado_en: "2026-12-30T14:00:00.000Z", anulado_por: anaId },
    ]);
    const { data: anulado } = await admin.from("eventos").select("anulado_en, anulado_por").eq("id", sueno.id).single();
    expect(iso(anulado!.anulado_en)).toBe("2026-12-30T14:00:00.000Z");
    expect(anulado!.anulado_por).toBe(anaId);
  });
});

describe("pull_eventos", () => {
  it("sin cursor devuelve el snapshot completo del hogar", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const a = evento({ id: crypto.randomUUID(), tipo: "toma", subtipo: "pecho", ocurrido_en: "2026-12-30T14:00:00.000Z", datos: { lado: "izq" } });
    const b = evento({ id: crypto.randomUUID(), tipo: "pañal", ocurrido_en: "2026-12-30T14:05:00.000Z", datos: { contenido: "pis" } });
    await servidor.pushEventos([crear(a), crear(b)]);

    const pull = await servidor.pullEventos(0);
    // El esquema 3 incorpora las secciones de rutina (ticket-05, D1).
    expect(pull.version_esquema).toBe(3);
    expect(pull.eventos.map((e) => e.id).sort()).toEqual([a.id, b.id].sort());
    expect(pull.cursor).toBeGreaterThan(0);
  });

  it("con cursor devuelve solo los cambios posteriores, incluyendo tombstones", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const toma = evento({ id: crypto.randomUUID(), tipo: "toma", subtipo: "pecho", ocurrido_en: "2026-12-30T14:00:00.000Z", datos: { lado: "izq" } });
    await servidor.pushEventos([crear(toma)]);
    const inicial = await servidor.pullEventos(0);
    expect(inicial.eventos).toHaveLength(1);

    await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "anular_evento", hogar_id: propio.hogarId, evento_id: toma.id, anulado_en: "2026-12-30T15:00:00.000Z", anulado_por: anaId },
    ]);
    const incremental = await servidor.pullEventos(inicial.cursor);
    expect(incremental.eventos).toHaveLength(1);
    expect(incremental.eventos[0]!.id).toBe(toma.id);
    expect(iso(incremental.eventos[0]!.anulado_en!)).toBe("2026-12-30T15:00:00.000Z");
    expect(incremental.cursor).toBeGreaterThan(inicial.cursor);
  });

  it("no devuelve eventos de otros hogares", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    await servidor.pushEventos([
      crear(evento({ id: crypto.randomUUID(), tipo: "toma", subtipo: "pecho", ocurrido_en: "2026-12-30T14:00:00.000Z", datos: { lado: "izq" } })),
    ]);
    // Beto tiene su propio hogar (vacío de eventos): no ve los de Ana.
    const { data, error } = await beto.rpc("pull_eventos", { p_cursor: 0 });
    expect(error).toBeNull();
    expect((data as { eventos: unknown[] }).eventos).toEqual([]);
  });
});

describe("RLS de eventos", () => {
  it("cada miembro activo lee solo los eventos de su hogar", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    await servidor.pushEventos([
      crear(evento({ id: crypto.randomUUID(), tipo: "toma", subtipo: "pecho", ocurrido_en: "2026-12-30T14:00:00.000Z", datos: { lado: "izq" } })),
    ]);
    const ana = await clienteCon(propio.email, propio.contrasena);
    expect(await idsDeEventos(ana)).toHaveLength(1);
    expect(await idsDeEventos(beto)).toHaveLength(0);
    expect(await idsDeEventos(extrano)).toHaveLength(0);
  });

  it("sin sesión no se lee", async () => {
    // Sin privilegios de tabla, PostgREST responde error; lo importante es
    // que no devuelve filas (mismo patrón que rls.test.ts).
    const { data, error } = await clienteAnonimo().from("eventos").select("id");
    expect(error).toBeTruthy();
    expect(data ?? []).toEqual([]);
  });

  it("un no miembro no puede empujar al hogar ajeno", async () => {
    const { data, error } = await extrano.rpc("push_eventos", {
      mutaciones: [
        {
          id: crypto.randomUUID(),
          tipo: "crear_evento",
          hogar_id: propio.hogarId,
          evento: evento({ id: crypto.randomUUID(), tipo: "toma", subtipo: "pecho", ocurrido_en: "2026-12-30T14:00:00.000Z", datos: { lado: "izq" }, registrado_por: (await extrano.auth.getUser()).data.user!.id }),
        },
      ],
    });
    expect(error).toBeNull();
    expect(data[0]!.estado).toBe("rechazada");
    expect(data[0]!.motivo).toContain("sin_permisos");
  });

  it("un no miembro no puede jalar eventos (sin_membresia)", async () => {
    const { error } = await extrano.rpc("pull_eventos", { p_cursor: 0 });
    expect(error?.message).toBe("sin_membresia");
  });

  it("los clientes no escriben directo en la tabla", async () => {
    const { error } = await beto.from("eventos").insert({
      id: crypto.randomUUID(),
      hogar_id: propio.hogarId,
      bebe_id: propio.bebeId,
      tipo: "toma",
      subtipo: "pecho",
      ocurrido_en: "2026-12-30T14:00:00.000Z",
      datos: { lado: "izq" },
      registrado_por: (await beto.auth.getUser()).data.user!.id,
    });
    expect(error?.code).toBe("42501");
  });
});