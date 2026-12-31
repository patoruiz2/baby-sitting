import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, clienteAnonimo, clienteCon, crearCuenta, pedidoAlta, servidorReal, vaciarServidor } from "./entorno";

const tablas = ["hogares", "membresias", "bebes"] as const;
const propio = pedidoAlta();
const ajeno = { hogarId: crypto.randomUUID(), bebeId: crypto.randomUUID() };
let ana: SupabaseClient;
let beto: SupabaseClient;
let betoId: string;
let extrano: SupabaseClient;

async function insertar(tabla: string, fila: object) {
  const { error } = await admin.from(tabla).insert(fila);
  if (error) throw error;
}

async function agregarMiembro(hogarId: string, usuarioId: string, estado: string) {
  await insertar("membresias", {
    id: crypto.randomUUID(),
    hogar_id: hogarId,
    usuario_id: usuarioId,
    nombre_visible: "Otro",
    rol: "cuidador",
    estado,
  });
}

async function idsVisibles(cliente: SupabaseClient, tabla: string) {
  const { data, error } = await cliente.from(tabla).select("*");
  if (error) throw error;
  return [...new Set(data.map((f) => f.hogar_id ?? f.id))];
}

beforeAll(async () => {
  await vaciarServidor();
  await servidorReal().darDeAlta(propio);
  ana = await clienteCon(propio.email, propio.contrasena);
  const otro = await crearCuenta("beto@example.com");
  beto = otro.cliente!;
  betoId = otro.id;
  await insertar("hogares", { id: ajeno.hogarId, zona_horaria: "UTC", administrador_id: betoId });
  await agregarMiembro(ajeno.hogarId, betoId, "activo");
  await insertar("bebes", { id: ajeno.bebeId, hogar_id: ajeno.hogarId, nombre: "Tomi", fecha_nacimiento: "2026-01-01" });
  extrano = (await crearCuenta("extrano@example.com")).cliente!;
});
afterAll(vaciarServidor);

describe("RLS por hogar", () => {
  it.each(tablas)("%s: cada miembro ve solo su hogar", async (tabla) => {
    expect(await idsVisibles(ana, tabla)).toEqual([propio.hogarId]);
    expect(await idsVisibles(beto, tabla)).toEqual([ajeno.hogarId]);
    expect(await idsVisibles(extrano, tabla)).toEqual([]);
  });

  it.each(tablas)("%s: sin sesión no se lee", async (tabla) => {
    const { data } = await clienteAnonimo().from(tabla).select("*");
    expect(data ?? []).toEqual([]);
  });

  it.each(["invitado", "revocado"])("una membresía en estado %s no da acceso", async (estado) => {
    const cuenta = await crearCuenta(`${estado}@example.com`);
    await agregarMiembro(propio.hogarId, cuenta.id, estado);
    for (const tabla of tablas) expect(await idsVisibles(cuenta.cliente!, tabla)).toEqual([]);
    const { error } = await cuenta.cliente!.rpc("pull_hogar");
    expect(error?.message).toBe("sin_membresia");
  });

  it("el segundo cuidador activo lee el mismo hogar", async () => {
    const cuenta = await crearCuenta("segundo@example.com");
    await agregarMiembro(propio.hogarId, cuenta.id, "activo");
    const { data } = await cuenta.cliente!.rpc("pull_hogar");
    expect(data.hogares.map((h: { id: string }) => h.id)).toEqual([propio.hogarId]);
    expect(data.bebes.map((b: { id: string }) => b.id)).toEqual([propio.bebeId]);
  });

  it("no admite dos membresías activas de la misma cuenta en un hogar", async () => {
    await expect(agregarMiembro(ajeno.hogarId, betoId, "activo")).rejects.toMatchObject({ code: "23505" });
  });

  it("los clientes no escriben directo en las tablas", async () => {
    const intentos = await Promise.all([
      ana.from("hogares").update({ zona_horaria: "UTC" }).eq("id", propio.hogarId),
      ana.from("membresias").update({ rol: "cuidador" }).eq("id", propio.membresiaId),
      ana.from("bebes").delete().eq("id", propio.bebeId),
      extrano.from("membresias").insert({
        id: crypto.randomUUID(),
        hogar_id: propio.hogarId,
        usuario_id: betoId,
        nombre_visible: "X",
        rol: "administrador",
        estado: "activo",
      }),
    ]);
    for (const { error } of intentos) expect(error?.code).toBe("42501");
  });
});
