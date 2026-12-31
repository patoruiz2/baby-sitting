import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  admin,
  cantidadDeCuentas,
  clienteAnonimo,
  clienteCon,
  crearCuenta,
  envejecerEnlaces,
  esperarPlantillaDeRecuperacion,
  pedidoAlta,
  servidorReal,
  tokenDeRecuperacion,
  vaciarServidor,
} from "./entorno";

beforeAll(async () => {
  await vaciarServidor();
  await esperarPlantillaDeRecuperacion();
}, 60_000);
beforeEach(vaciarServidor);
afterAll(vaciarServidor);

describe("alta única", () => {
  it("crea cuenta, hogar, administrador y bebé, y los devuelve en el pull inicial", async () => {
    const servidor = servidorReal();
    const pedido = pedidoAlta();
    expect(await servidor.altaDisponible()).toBe(true);

    await servidor.darDeAlta(pedido);
    const sesion = await servidor.ingresar(pedido);
    const pull = await servidor.pull();

    expect(await servidor.altaDisponible()).toBe(false);
    expect(await servidor.sesionActual()).toEqual(sesion);
    expect(pull.version_esquema).toBe(1);
    expect(pull.hogares).toMatchObject([
      { id: pedido.hogarId, zona_horaria: pedido.zonaHoraria, administrador_id: sesion.usuarioId },
    ]);
    expect(pull.membresias).toMatchObject([
      {
        id: pedido.membresiaId,
        hogar_id: pedido.hogarId,
        usuario_id: sesion.usuarioId,
        nombre_visible: "Ana",
        rol: "administrador",
        estado: "activo",
      },
    ]);
    expect(pull.bebes).toMatchObject([
      { id: pedido.bebeId, hogar_id: pedido.hogarId, nombre: "Luli", fecha_nacimiento: "2026-10-05" },
    ]);
    expect(pull.cursor).toBeGreaterThanOrEqual(pull.bebes[0]!.secuencia);
  });

  it("rechaza un segundo alta", async () => {
    await servidorReal().darDeAlta(pedidoAlta());
    await expect(
      servidorReal().darDeAlta(pedidoAlta({ email: "intruso@example.com" })),
    ).rejects.toMatchObject({ codigo: "alta-cerrada" });
    expect(await cantidadDeCuentas()).toBe(1);
  });

  it("ante altas simultáneas acepta una sola y no deja cuentas sueltas", async () => {
    const resultados = await Promise.allSettled(
      [1, 2, 3].map((n) => servidorReal().darDeAlta(pedidoAlta({ email: `c${n}@example.com` }))),
    );
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of resultados) {
      if (r.status === "rejected") expect(r.reason).toMatchObject({ codigo: "alta-cerrada" });
    }
    expect(await cantidadDeCuentas()).toBe(1);
  });

  it.each([
    { zonaHoraria: "Marte/Olympus" },
    { fechaNacimiento: "2999-01-01" },
    { fechaNacimiento: "2026-02-30" },
    { nombreBebe: " " },
    { contrasena: "corta" },
    { bebeId: "no-es-uuid" },
  ])("no deja nada creado si los datos son inválidos: %j", async (cambio) => {
    const servidor = servidorReal();
    await expect(servidor.darDeAlta(pedidoAlta(cambio))).rejects.toMatchObject({
      codigo: "datos-invalidos",
    });
    expect(await cantidadDeCuentas()).toBe(0);
    expect(await servidor.altaDisponible()).toBe(true);
  });

  it("mantiene cerrado el registro público de Auth", async () => {
    const { error } = await clienteAnonimo().auth.signUp({
      email: "intruso@example.com",
      password: "una-clave-larga",
    });
    expect(error?.code).toBe("signup_disabled");
  });

  it("no expone los datos del alta en los metadatos de la cuenta", async () => {
    const pedido = pedidoAlta();
    await servidorReal().darDeAlta(pedido);
    const { data } = await admin.auth.admin.listUsers();
    expect(JSON.stringify(data.users[0])).not.toContain("Luli");
  });
});

describe("acceso", () => {
  it("rechaza credenciales incorrectas", async () => {
    await expect(
      servidorReal().ingresar({ email: "nadie@example.com", contrasena: "una-clave-larga" }),
    ).rejects.toMatchObject({ codigo: "credenciales-invalidas" });
  });

  it("recupera la contraseña con el enlace enviado por email", async () => {
    const pedido = pedidoAlta();
    await servidorReal().darDeAlta(pedido);
    const servidor = servidorReal();

    await servidor.pedirRecuperacion(pedido.email);
    const token = await tokenDeRecuperacion(pedido.email);
    // Consultar el enlace no lo consume.
    expect(await servidor.enlaceVigente(token)).toBe(true);
    expect(await servidor.enlaceVigente(token)).toBe(true);
    expect(await servidor.enlaceVigente("")).toBe(false);
    await servidor.restablecerContrasena(token, "otra-clave-larga");
    expect(await servidorReal().enlaceVigente(token)).toBe(false);

    expect((await servidor.pull()).hogares[0]!.id).toBe(pedido.hogarId);
    await clienteCon(pedido.email, "otra-clave-larga");
    await expect(servidorReal().restablecerContrasena(token, "tercera-clave")).rejects.toMatchObject({
      codigo: "enlace-invalido",
    });
  });

  it("reconoce un enlace vencido por tiempo con el mismo plazo que Auth", async () => {
    const pedido = pedidoAlta();
    const servidor = servidorReal();
    await servidor.darDeAlta(pedido);
    await servidor.pedirRecuperacion(pedido.email);
    const token = await tokenDeRecuperacion(pedido.email);

    envejecerEnlaces(59);
    expect(await servidor.enlaceVigente(token)).toBe(true);

    envejecerEnlaces(61);
    expect(await servidor.enlaceVigente(token)).toBe(false);
    await expect(servidor.restablecerContrasena(token, "otra-clave-larga")).rejects.toMatchObject({
      codigo: "enlace-invalido",
    });
  });

  it("no revela si un email existe al pedir recuperación", async () => {
    await expect(servidorReal().pedirRecuperacion("nadie@example.com")).resolves.toBeUndefined();
  });

  it("informa cuando la cuenta no pertenece a un hogar", async () => {
    await crearCuenta("suelto@example.com");
    const servidor = servidorReal();
    await servidor.ingresar({ email: "suelto@example.com", contrasena: "otra-clave-larga" });
    await expect(servidor.pull()).rejects.toMatchObject({ codigo: "sin-membresia" });
  });
});
