import { describe, expect, it } from "vitest";
import { crearServidorFalso } from "../../../platform/servidor-falso";
import { crearRepositorioHogarEnMemoria } from "../data/repositorio-hogar-memoria";
import { crearModuloHogar } from "./hogar";

const alta = {
  email: "ana@example.com",
  contrasena: "una-clave-larga",
  nombreCuidador: "Ana",
  nombreBebe: "Luli",
  fechaNacimiento: "2026-10-05",
  zonaHoraria: "America/Argentina/Buenos_Aires",
};

function crearDispositivo(
  servidor = crearServidorFalso(),
  instante = "2026-12-31T01:30:00Z",
) {
  let n = 0;
  const repositorio = crearRepositorioHogarEnMemoria();
  const conexion = servidor.conectar();
  const abrir = () =>
    crearModuloHogar({
      repositorio,
      servidor: conexion,
      reloj: { ahora: () => new Date(instante) },
      generarId: () => `00000000-0000-4000-8000-00000000000${++n}`,
      zonaHorariaDispositivo: "America/Montevideo",
    });
  return { hogar: abrir(), reabrir: abrir, conexion };
}

describe("primer uso", () => {
  it("funda el hogar con el primer cuidador como administrador", async () => {
    const { hogar } = crearDispositivo();
    expect(await hogar.abrir()).toEqual({
      tipo: "alta",
      zonaHorariaSugerida: "America/Montevideo",
    });

    const fundado = await hogar.fundarHogar(alta);

    expect(fundado).toMatchObject({
      id: "00000000-0000-4000-8000-000000000001",
      zonaHoraria: "America/Argentina/Buenos_Aires",
      cuidador: { nombre: "Ana", rol: "administrador" },
      bebe: { nombre: "Luli", fechaNacimiento: "2026-10-05" },
    });
    expect(await hogar.abrir()).toEqual({ tipo: "hogar", hogar: fundado });
  });
});

describe("acceso después del alta", () => {
  const credenciales = { email: alta.email, contrasena: alta.contrasena };

  it("reintentar el alta termina el ingreso si la red se cortó después de crearla", async () => {
    const servidor = crearServidorFalso();
    const { hogar } = crearDispositivo(servidor);
    servidor.cortarDespuesDelAlta();
    await expect(hogar.fundarHogar(alta)).rejects.toMatchObject({ codigo: "sin-conexion" });

    servidor.reconectar();
    expect((await hogar.fundarHogar(alta)).bebe.nombre).toBe("Luli");
  });

  it("cierra el alta y rechaza un segundo intento", async () => {
    const servidor = crearServidorFalso();
    const otro = crearDispositivo(servidor).hogar;
    await otro.abrir();
    await crearDispositivo(servidor).hogar.fundarHogar(alta);

    await expect(
      otro.fundarHogar({ ...alta, email: "intruso@example.com" }),
    ).rejects.toMatchObject({ codigo: "alta-cerrada" });
    expect(await otro.abrir()).toEqual({ tipo: "ingreso" });
  });

  it("descarga el hogar al ingresar en otro dispositivo", async () => {
    const servidor = crearServidorFalso();
    const fundado = await crearDispositivo(servidor).hogar.fundarHogar(alta);
    const otro = crearDispositivo(servidor);

    await expect(
      otro.hogar.ingresar({ ...credenciales, contrasena: "incorrecta" }),
    ).rejects.toMatchObject({ codigo: "credenciales-invalidas" });
    expect(await otro.hogar.ingresar(credenciales)).toEqual(fundado);
  });

  it("abre el hogar sin red desde la réplica local", async () => {
    const servidor = crearServidorFalso();
    const dispositivo = crearDispositivo(servidor);
    const fundado = await dispositivo.hogar.fundarHogar(alta);

    servidor.desconectar();

    expect(await dispositivo.reabrir().abrir()).toEqual({ tipo: "hogar", hogar: fundado });
    await expect(crearDispositivo(servidor).hogar.abrir()).rejects.toMatchObject({
      codigo: "sin-conexion",
    });
  });

  it("completa la descarga pendiente si la red se cortó después de ingresar", async () => {
    const servidor = crearServidorFalso();
    const fundado = await crearDispositivo(servidor).hogar.fundarHogar(alta);
    const otro = crearDispositivo(servidor);
    await otro.conexion.ingresar(credenciales);

    expect(await otro.reabrir().abrir()).toEqual({ tipo: "hogar", hogar: fundado });
  });
});
describe("datos del alta", () => {
  it.each([
    ["email", "no-es-email"],
    ["contrasena", "corta"],
    ["nombreCuidador", "   "],
    ["nombreBebe", ""],
    ["fechaNacimiento", "2026-02-30"],
    ["fechaNacimiento", ""],
    ["zonaHoraria", "Marte/Olympus"],
  ])("rechaza %s inválido (%j) sin consumir el alta", async (campo, valor) => {
    const { hogar } = crearDispositivo();
    await expect(hogar.fundarHogar({ ...alta, [campo]: valor })).rejects.toMatchObject({
      codigo: "datos-invalidos",
      campo,
    });
    expect((await hogar.abrir()).tipo).toBe("alta");
  });

  it("informa todos los campos inválidos a la vez", async () => {
    const { hogar } = crearDispositivo();
    const error = await hogar
      .fundarHogar({ ...alta, email: "", fechaNacimiento: "", zonaHoraria: "Marte/Olympus" })
      .catch((e) => e);
    expect(Object.keys(error.errores).sort()).toEqual(["email", "fechaNacimiento", "zonaHoraria"]);
  });

  it("decide si el nacimiento es futuro según el día en la zona del hogar", async () => {
    // 01:30 UTC del 31: todavía es 30 en Buenos Aires y ya es 31 en Tokio.
    const { hogar } = crearDispositivo();
    const nacidoEl31 = { ...alta, fechaNacimiento: "2026-12-31" };
    await expect(hogar.fundarHogar(nacidoEl31)).rejects.toMatchObject({
      campo: "fechaNacimiento",
    });
    const fundado = await hogar.fundarHogar({ ...nacidoEl31, zonaHoraria: "Asia/Tokyo" });
    expect(fundado.bebe.fechaNacimiento).toBe("2026-12-31");
  });

  it("normaliza espacios y mayúsculas del email", async () => {
    const { hogar } = crearDispositivo();
    const fundado = await hogar.fundarHogar({
      ...alta,
      email: "  Ana@Example.com ",
      nombreBebe: "  Luli ",
    });
    expect(fundado.bebe.nombre).toBe("Luli");
    await expect(
      hogar.ingresar({ email: "ANA@example.com ", contrasena: alta.contrasena }),
    ).resolves.toEqual(fundado);
  });

  it("informa la fecha y la hora actuales en la zona del hogar", () => {
    const { hogar } = crearDispositivo();
    expect(hogar.momentoActual("America/Argentina/Buenos_Aires")).toEqual({
      fecha: "2026-12-30",
      hora: "22:30",
    });
    expect(hogar.momentoActual("Asia/Tokyo")).toEqual({ fecha: "2026-12-31", hora: "10:30" });
  });
});

describe("recuperación de contraseña", () => {
  it("permite volver a entrar con la contraseña nueva", async () => {
    const servidor = crearServidorFalso();
    const fundado = await crearDispositivo(servidor).hogar.fundarHogar(alta);
    const { hogar } = crearDispositivo(servidor);

    await hogar.pedirRecuperacion(alta.email);
    const token = servidor.tokenEnviadoA(alta.email)!;
    expect(await hogar.enlaceVigente(token)).toBe(true);

    await expect(hogar.restablecerContrasena(token, "corta")).rejects.toMatchObject({
      campo: "contrasena",
    });
    expect(await hogar.restablecerContrasena(token, "otra-clave-larga")).toEqual(fundado);
    expect(await hogar.enlaceVigente(token)).toBe(false);
    await expect(hogar.restablecerContrasena(token, "tercera-clave")).rejects.toMatchObject({
      codigo: "enlace-invalido",
    });

    const otro = crearDispositivo(servidor).hogar;
    expect(
      await otro.ingresar({ email: alta.email, contrasena: "otra-clave-larga" }),
    ).toEqual(fundado);
  });
});

describe("invitación del segundo cuidador", () => {
  it("el administrador invita y la invitación queda pendiente", async () => {
    const { hogar } = crearDispositivo();
    await hogar.fundarHogar(alta);

    await hogar.invitar("Beto@Example.com");
    expect(await hogar.invitacionesPendientes()).toEqual([
      { id: expect.any(String), email: "beto@example.com", estado: "invitado" },
    ]);
    await expect(hogar.invitar("beto@example.com")).rejects.toMatchObject({
      codigo: "invitacion-repetida",
    });
  });

  it("avisa si el email ya es miembro activo del hogar", async () => {
    const servidor = crearServidorFalso();
    const { hogar } = crearDispositivo(servidor);
    await hogar.fundarHogar(alta);
    await hogar.invitar("beto@example.com");
    const token = servidor.tokenDeInvitacion("beto@example.com")!;
    await hogar.aceptarInvitacion(token, "otra-clave-larga", "Beto");
    // Aceptar deja la sesión en Beto: Ana vuelve a entrar.
    await hogar.ingresar(alta);

    await expect(hogar.invitar("beto@example.com")).rejects.toMatchObject({
      codigo: "miembro-activo",
    });
  });

  it("valida el email antes de invitar", async () => {
    const { hogar } = crearDispositivo();
    await hogar.fundarHogar(alta);
    await expect(hogar.invitar("no-es-email")).rejects.toMatchObject({
      codigo: "datos-invalidos",
      campo: "email",
    });
  });

  it("reenvía el enlace y revoca la invitación", async () => {
    const servidor = crearServidorFalso();
    const { hogar } = crearDispositivo(servidor);
    await hogar.fundarHogar(alta);
    await hogar.invitar("beto@example.com");
    const primero = servidor.tokenDeInvitacion("beto@example.com");

    await hogar.reenviar("beto@example.com");
    const segundo = servidor.tokenDeInvitacion("beto@example.com");
    expect(segundo).toBeTruthy();
    expect(segundo).not.toBe(primero);

    await expect(hogar.revocar("nadie@example.com")).rejects.toMatchObject({
      codigo: "invitacion-inexistente",
    });
    await hogar.revocar("beto@example.com");
    expect(await hogar.invitacionesPendientes()).toEqual([]);
  });

  it("el invitado ve solo el nombre del bebé y quién lo invitó", async () => {
    const servidor = crearServidorFalso();
    const { hogar } = crearDispositivo(servidor);
    await hogar.fundarHogar(alta);
    await hogar.invitar("beto@example.com");
    const token = servidor.tokenDeInvitacion("beto@example.com")!;

    expect(await hogar.datosDeInvitacion(token)).toEqual({ bebe: "Luli", invitado_por: "Ana" });
    expect(await hogar.datosDeInvitacion("viejO")).toBeNull();
  });

  it("aceptar define la contraseña, activa la membresía y trae todo el hogar", async () => {
    const servidor = crearServidorFalso();
    const { hogar } = crearDispositivo(servidor);
    const fundado = await hogar.fundarHogar(alta);
    await hogar.invitar("beto@example.com");
    const token = servidor.tokenDeInvitacion("beto@example.com")!;

    await expect(hogar.aceptarInvitacion(token, "corta", "Beto")).rejects.toMatchObject({
      codigo: "datos-invalidos",
      campo: "contrasena",
    });

    const aceptado = await hogar.aceptarInvitacion(token, "otra-clave-larga", "Beto");
    expect(aceptado.cuidadores).toEqual([
      { id: fundado.cuidadores[0]!.id, nombre: "Ana", rol: "administrador" },
      { id: expect.any(String), nombre: "Beto", rol: "cuidador" },
    ]);
    expect(aceptado.bebe).toEqual(fundado.bebe);

    // La invitación es de un solo uso.
    expect(await hogar.datosDeInvitacion(token)).toBeNull();
    await expect(
      hogar.aceptarInvitacion(token, "otra-clave-larga", "Beto"),
    ).rejects.toMatchObject({ codigo: "enlace-invalido" });
  });

  it("el segundo cuidador no puede invitar", async () => {
    const servidor = crearServidorFalso();
    const { hogar } = crearDispositivo(servidor);
    await hogar.fundarHogar(alta);
    await hogar.invitar("beto@example.com");
    const token = servidor.tokenDeInvitacion("beto@example.com")!;
    await hogar.aceptarInvitacion(token, "otra-clave-larga", "Beto");

    await expect(hogar.invitar("otro@example.com")).rejects.toMatchObject({
      codigo: "sin-permisos",
    });
  });
});