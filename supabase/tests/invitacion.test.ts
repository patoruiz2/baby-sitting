import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  admin,
  clienteAnonimo,
  clienteCon,
  crearCuenta,
  esperarPlantillaDeInvitacion,
  pedidoAlta,
  servidorReal,
  tokenDeInvitacion,
  tokensDeInvitacion,
  url,
  vaciarServidor,
} from "./entorno";

const pedido = pedidoAlta();

beforeAll(async () => {
  await vaciarServidor();
  await esperarPlantillaDeInvitacion();
}, 60_000);

/** Ana funda su hogar y queda en sesión en cada prueba. */
beforeEach(async () => {
  await vaciarServidor();
  await servidorReal().darDeAlta(pedido);
});
afterAll(vaciarServidor);

/** El servidor con la sesión de Ana, administradora del hogar. */
async function servidorDeAna() {
  const servidor = servidorReal();
  await servidor.ingresar(pedido);
  return servidor;
}

describe("invitación del segundo cuidador", () => {
  it("invita por email y deja la fila pendiente con su email", async () => {
    const servidor = await servidorDeAna();
    await servidor.invitar("beto@example.com");

    const token = await tokenDeInvitacion("beto@example.com");
    expect(token).toMatch(/^[\w-]+$/);
    const { data } = await admin.from("membresias").select("email, estado, rol");
    expect(data).toEqual([
      { email: null, estado: "activo", rol: "administrador" },
      { email: "beto@example.com", estado: "invitado", rol: "cuidador" },
    ]);
  });

  it("revoca una cuenta que ya existía sin borrarla de otros hogares", async () => {
    const servidor = await servidorDeAna();
    // Sin confirmar: inviteUserByEmail sobre una cuenta ya confirmada la
    // rechaza (email_exists), así que la preexistente se crea sin confirmar.
    const { id } = await crearCuenta("cuidador-otro-hogar@example.com", false);
    const hogarOtro = crypto.randomUUID();
    const { error: errorHogar } = await admin.from("hogares").insert({
      id: hogarOtro,
      zona_horaria: "America/Buenos_Aires",
      administrador_id: id,
      version_contenido: 0,
      eliminado_en: null,
      creado_en: new Date().toISOString(),
      actualizado_en: new Date().toISOString(),
      secuencia: 10,
    });
    expect(errorHogar).toBeNull();
    const { error: errorMembresia } = await admin.from("membresias").insert({
      id: crypto.randomUUID(),
      hogar_id: hogarOtro,
      usuario_id: id,
      nombre_visible: "Otro",
      rol: "administrador",
      estado: "activo",
    });
    expect(errorMembresia).toBeNull();

    await servidor.invitar("cuidador-otro-hogar@example.com");
    await servidor.revocar("cuidador-otro-hogar@example.com");

    const cuentas = await admin.auth.admin.listUsers();
    expect(cuentas.data.users.map((u) => u.email)).toContain(
      "cuidador-otro-hogar@example.com",
    );
    const { data: filas } = await admin.from("membresias").select("hogar_id").eq("usuario_id", id);
    expect(filas).toEqual([{ hogar_id: hogarOtro }]);
  });

  it("reenvía el email de la invitación sin duplicar la membresía", async () => {
    const servidor = await servidorDeAna();
    await servidor.invitar("beto@example.com");
    await servidor.reenviar("beto@example.com");

    expect(await tokensDeInvitacion("beto@example.com", 2)).toHaveLength(2);
    const { data } = await admin.from("membresias").select("id, email").eq("estado", "invitado");
    expect(data).toHaveLength(1);
  });

  it("revoca: borra la cuenta y la fila de la invitación", async () => {
    const servidor = await servidorDeAna();
    await servidor.invitar("beto@example.com");
    await servidor.revocar("beto@example.com");

    const { data } = await admin.from("membresias").select("email");
    expect(data).toEqual([{ email: null }]);
    const cuentas = await admin.auth.admin.listUsers();
    expect(cuentas.data.users.map((u) => u.email)).toEqual(["ana@example.com"]);
  });

  it("no deja invitar dos veces al mismo email", async () => {
    const servidor = await servidorDeAna();
    await servidor.invitar("beto@example.com");
    await expect(servidor.invitar("beto@example.com")).rejects.toMatchObject({
      codigo: "invitacion-repetida",
    });
  });

  it("avisa si ya es miembro activo del hogar", async () => {
    const servidor = await servidorDeAna();
    await servidor.invitar("beto@example.com");
    const token = await tokenDeInvitacion("beto@example.com");
    await servidor.aceptarInvitacion(token, "otra-clave-larga", "Beto");
    // Aceptar deja la sesión en Beto: Ana vuelve a entrar.
    await servidor.ingresar(pedido);

    await expect(servidor.invitar("beto@example.com")).rejects.toMatchObject({
      codigo: "miembro-activo",
    });
  });

  it("revocar una invitación inexistente falla", async () => {
    const servidor = await servidorDeAna();
    await expect(servidor.revocar("nadie@example.com")).rejects.toMatchObject({
      codigo: "invitacion-inexistente",
    });
  });

  it("solo el administrador invita: un cuidador sin hogar propio es rechazado", async () => {
    const { id } = await crearCuenta("cuidador@example.com");
    const { error } = await admin.from("membresias").insert({
      id: crypto.randomUUID(),
      hogar_id: pedido.hogarId,
      usuario_id: id,
      nombre_visible: "Cuidador",
      rol: "cuidador",
      estado: "activo",
    });
    expect(error).toBeNull();

    const cuidador = await clienteCon("cuidador@example.com", "otra-clave-larga");
    const sesion = (await cuidador.auth.getSession()).data.session!;
    const respuesta = await fetch(`${url ?? ""}/functions/v1/invitacion`, {
      method: "POST",
      headers: { Authorization: `Bearer ${sesion.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ accion: "pedir", email: "otro@example.com" }),
    });
    expect(respuesta.status).toBe(403);
    expect(await respuesta.json()).toEqual({ error: "sin_permisos" });
  });

  it("el invitado no ve el hogar antes de aceptar", async () => {
    const servidor = await servidorDeAna();
    await servidor.invitar("beto@example.com");
    const token = await tokenDeInvitacion("beto@example.com");

    // Solo los datos mínimos, sin sesión ni lectura del hogar.
    expect(await servidor.datosDeInvitacion(token)).toEqual({
      bebe: "Luli",
      invitado_por: "Ana",
    });
    const beto = clienteAnonimo();
    const { data } = await beto.from("hogares").select("*");
    expect(data ?? []).toEqual([]);
    // Sin sesión, pull_hogar ni siquiera está ejecutable: el hogar no se lee.
    const { error } = await beto.rpc("pull_hogar");
    expect(error?.message).toContain("pull_hogar");
  });

  it("aceptar define la contraseña, activa la membresía y hace el pull completo", async () => {
    const servidor = await servidorDeAna();
    await servidor.invitar("beto@example.com");
    const token = await tokenDeInvitacion("beto@example.com");

    const sesion = await servidor.aceptarInvitacion(token, "otra-clave-larga", "Beto");
    expect(sesion.usuarioId).toMatch(/^[0-9a-f-]{36}$/);

    const pull = await servidor.pull();
    expect(pull.membresias).toHaveLength(2);
    expect(pull.membresias.find((m) => m.usuario_id === sesion.usuarioId)).toMatchObject({
      nombre_visible: "Beto",
      rol: "cuidador",
      estado: "activo",
    });
    expect(pull.bebes).toHaveLength(1);

    await clienteCon("beto@example.com", "otra-clave-larga");
  });

  it("la invitación es de un solo uso", async () => {
    const servidor = await servidorDeAna();
    await servidor.invitar("beto@example.com");
    const token = await tokenDeInvitacion("beto@example.com");

    await servidor.aceptarInvitacion(token, "otra-clave-larga", "Beto");
    expect(await servidor.datosDeInvitacion(token)).toBeNull();
    await expect(servidor.aceptarInvitacion(token, "otra-clave-larga", "Beto")).rejects.toMatchObject({
      codigo: "enlace-invalido",
    });
  });

  it("aceptar días después trae todo el hogar sin duplicar", async () => {
    const servidor = await servidorDeAna();
    await servidor.invitar("beto@example.com");
    const token = await tokenDeInvitacion("beto@example.com");

    // Entre la invitación y la aceptación, el hogar va cargando datos.
    const { data: hogares } = await admin.from("hogares").select("id").limit(1);
    const hogarId = hogares?.[0]?.id!;
    const { error: errorBebe } = await admin.from("bebes").insert({
      id: crypto.randomUUID(),
      hogar_id: hogarId,
      nombre: "Segundo",
      fecha_nacimiento: "2026-12-01",
      eliminado_en: null,
      creado_en: new Date().toISOString(),
      actualizado_en: new Date().toISOString(),
      secuencia: 10,
    });
    expect(errorBebe).toBeNull();

    await servidor.aceptarInvitacion(token, "otra-clave-larga", "Beto");
    const pull = await servidor.pull();
    expect(pull.membresias).toHaveLength(2);
    expect(pull.bebes).toHaveLength(2);
    expect(pull.hogares).toHaveLength(1);
  });

  it("la lista de pendientes muestra a quién invitó el administrador", async () => {
    const servidor = await servidorDeAna();
    await servidor.invitar("beto@example.com");
    const pendientes = await servidor.invitacionesPendientes();
    expect(pendientes).toEqual([
      expect.objectContaining({ email: "beto@example.com", estado: "invitado" }),
    ]);
  });
});