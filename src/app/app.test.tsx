// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { generarUuid } from "../platform/ids";
import type { Servidor } from "../platform/servidor";
import { crearServidorFalso } from "../platform/servidor-falso";
import { App } from "./app";
import { crearServicios } from "./servicios";

const alta = {
  email: "ana@example.com",
  contrasena: "una-clave-larga",
  nombreCuidador: "Ana",
  nombreBebe: "Luli",
  fechaNacimiento: "2026-10-05",
  zonaHoraria: "America/Argentina/Buenos_Aires",
};

let servidor: ReturnType<typeof crearServidorFalso>;
let base: string;

function servicios(conexion: Servidor = servidor.conectar()) {
  return crearServicios({
    servidor: conexion,
    reloj: { ahora: () => new Date("2026-12-31T01:30:00Z") },
    generarId: generarUuid,
    zonaHorariaDispositivo: "Asia/Tokyo",
    nombreBase: base,
  });
}

function abrirApp(conexion?: Servidor, ruta = "/") {
  render(
    <MemoryRouter initialEntries={[ruta]}>
      <App servicios={servicios(conexion)} />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  servidor = crearServidorFalso();
  base = generarUuid();
});
afterEach(cleanup);

describe("primer uso", () => {
  it("muestra juntos todos los errores del formulario y limpia cada uno al corregirlo", async () => {
    const persona = abrirApp();
    await persona.click(await screen.findByRole("button", { name: "Crear hogar" }));
    expect((await screen.findAllByRole("alert")).map((a) => a.textContent)).toEqual([
      "Revisá el email.",
      "La contraseña necesita al menos 8 caracteres.",
      "Completá este nombre.",
      "Completá este nombre.",
      "Elegí la fecha de nacimiento.",
    ]);

    await persona.type(screen.getByLabelText("Tu nombre"), "A");
    expect(screen.getAllByRole("alert")).toHaveLength(4);
  });

  it("crea el hogar y llega a Hoy con la fecha y hora del hogar", async () => {
    const persona = abrirApp();
    await persona.type(await screen.findByLabelText("Email"), alta.email);
    await persona.type(screen.getByLabelText("Contraseña"), alta.contrasena);
    await persona.type(screen.getByLabelText("Tu nombre"), "Ana");
    await persona.type(screen.getByLabelText("Nombre o apodo del bebé"), "Luli");
    await persona.type(screen.getByLabelText("Fecha de nacimiento"), "2026-10-05");
    const zona = screen.getByLabelText<HTMLSelectElement>("Zona horaria del hogar");
    expect(zona.value).toBe("Asia/Tokyo");
    await persona.selectOptions(zona, "America/Buenos_Aires");
    expect(screen.queryByLabelText(/sexo|peso|talla|obra social|pediatra/i)).toBeNull();

    await persona.click(screen.getByRole("button", { name: "Crear hogar" }));

    const cabecera = within(await screen.findByRole("banner"));
    expect(cabecera.getByRole("heading", { name: "Luli" })).toBeTruthy();
    expect(cabecera.getByText(/miércoles,? 30 de diciembre/i)).toBeTruthy();
    expect(cabecera.getByText("22:30")).toBeTruthy();
  });
});

describe("acceso", () => {
  beforeEach(async () => {
    const otraBase = base;
    base = generarUuid();
    await servicios().hogar.fundarHogar(alta);
    base = otraBase;
  });

  it("ingresa con la cuenta existente y avisa si la contraseña es incorrecta", async () => {
    const persona = abrirApp();
    await persona.type(await screen.findByLabelText("Email"), alta.email);
    await persona.type(screen.getByLabelText("Contraseña"), "incorrecta");
    await persona.click(screen.getByRole("button", { name: "Ingresar" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/no coinciden/);

    await persona.clear(screen.getByLabelText("Contraseña"));
    await persona.type(screen.getByLabelText("Contraseña"), alta.contrasena);
    await persona.click(screen.getByRole("button", { name: "Ingresar" }));
    expect(await screen.findByRole("heading", { name: "Luli" })).toBeTruthy();
  });

  it("recupera la contraseña desde el enlace del email", async () => {
    let persona = abrirApp();
    await persona.click(await screen.findByRole("button", { name: "Olvidé mi contraseña" }));
    await persona.type(screen.getByLabelText("Email"), alta.email);
    await persona.click(screen.getByRole("button", { name: "Enviar enlace" }));
    expect((await screen.findByRole("status")).textContent).toMatch(/te enviamos un enlace/);
    cleanup();

    persona = abrirApp(undefined, `/recuperar-contrasena?token_hash=${servidor.tokenEnviadoA(alta.email)}`);
    await persona.type(await screen.findByLabelText("Contraseña nueva"), "otra-clave-larga");
    await persona.click(screen.getByRole("button", { name: "Guardar y entrar" }));
    expect(await screen.findByRole("heading", { name: "Luli" })).toBeTruthy();
  });

  it("ofrece pedir otro enlace si el de recuperación venció, aunque llegue a la raíz", async () => {
    const persona = abrirApp(undefined, "/?token_hash=vencido");
    expect((await screen.findByRole("alert")).textContent).toMatch(/venció/);
    expect(screen.queryByLabelText("Contraseña nueva")).toBeNull();
    await persona.click(screen.getByRole("button", { name: "Pedir otro enlace" }));
    expect(screen.getByRole("button", { name: "Enviar enlace" })).toBeTruthy();
  });

  it("reabre Hoy sin red con los datos guardados", async () => {
    await servicios().hogar.ingresar(alta);
    servidor.desconectar();
    abrirApp();
    expect(await screen.findByRole("heading", { name: "Luli" })).toBeTruthy();
  });

  it("permite reintentar cuando se abre sin red y sin datos", async () => {
    servidor.desconectar();
    const persona = abrirApp();
    expect((await screen.findByRole("alert")).textContent).toMatch(/No hay conexión/);
    servidor.reconectar();
    await persona.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByRole("button", { name: "Ingresar" })).toBeTruthy();
  });

  it("navega desde Hoy a las secciones principales", async () => {
    await servicios().hogar.ingresar(alta);
    const persona = abrirApp();
    const nav = within(await screen.findByRole("navigation", { name: "Principal" }));
    for (const seccion of ["Rutina", "Turnos", "Tareas", "Información útil", "Ajustes"]) {
      await persona.click(nav.getByRole("link", { name: seccion }));
      expect(screen.getByRole("heading", { level: 1, name: seccion })).toBeTruthy();
    }
    await persona.click(nav.getByRole("link", { name: "Hoy" }));
    expect(screen.getByRole("heading", { name: "Luli" })).toBeTruthy();
  });
});

describe("invitación del segundo cuidador", () => {
  it("acepta la invitación desde el enlace y entra al hogar", async () => {
    const modulo = servicios().hogar;
    await modulo.fundarHogar(alta);
    await modulo.invitar("beto@example.com");
    const token = servidor.tokenDeInvitacion("beto@example.com");

    // El dispositivo del invitado arranca sin datos del hogar.
    base = generarUuid();
    const persona = abrirApp(undefined, `/?invitacion=${token}`);
    expect(await screen.findByRole("heading", { name: "Aceptar la invitación" })).toBeTruthy();
    expect(screen.getByText(/Ana te invitó a cuidar a Luli/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Crear hogar" })).toBeNull();

    await persona.type(screen.getByLabelText("Contraseña"), "corta");
    await persona.click(screen.getByRole("button", { name: "Aceptar e ingresar" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/al menos 8 caracteres/);

    await persona.type(screen.getByLabelText("Tu nombre"), "Beto");
    await persona.type(screen.getByLabelText("Contraseña"), "otra-clave-larga");
    await persona.click(screen.getByRole("button", { name: "Aceptar e ingresar" }));
    expect(await screen.findByRole("heading", { name: "Luli" })).toBeTruthy();
  });

  it("recarga el hogar sin volver a pedir el enlace ya aceptado", async () => {
    const conexion = servidor.conectar();
    await servicios(conexion).hogar.fundarHogar(alta);
    await servicios(conexion).hogar.invitar("beto@example.com");
    const token = servidor.tokenDeInvitacion("beto@example.com");

    base = generarUuid();
    const persona = abrirApp(conexion, `/?invitacion=${token}`);
    await persona.type(await screen.findByLabelText("Tu nombre"), "Beto");
    await persona.type(screen.getByLabelText("Contraseña"), "otra-clave-larga");
    await persona.click(screen.getByRole("button", { name: "Aceptar e ingresar" }));
    expect(await screen.findByRole("heading", { name: "Luli" })).toBeTruthy();
    cleanup();

    // Un F5 tras aceptar debe entrar al hogar, no al aviso de enlace vencido.
    abrirApp(conexion, `/?invitacion=${token}`);
    expect(await screen.findByRole("heading", { name: "Luli" })).toBeTruthy();
  });

  it("ofrece volver al ingreso si el enlace de invitación venció", async () => {
    const persona = abrirApp(undefined, "/?invitacion=viejo");
    expect((await screen.findByRole("alert")).textContent).toMatch(/venció o ya se usó/);
    expect(screen.queryByLabelText("Tu nombre")).toBeNull();
    await persona.click(screen.getByRole("button", { name: "Volver al ingreso" }));
    expect(screen.getByRole("button", { name: "Ingresar" })).toBeTruthy();
  });

  it("el administrador invita y revoca desde Ajustes", async () => {
    const conexion = servidor.conectar();
    await servicios(conexion).hogar.fundarHogar(alta);

    const persona = abrirApp(conexion);
    const nav = within(await screen.findByRole("navigation", { name: "Principal" }));
    await persona.click(nav.getByRole("link", { name: "Ajustes" }));

    await persona.type(
      await screen.findByLabelText("Email del segundo cuidador"),
      "beto@example.com",
    );
    await persona.click(screen.getByRole("button", { name: "Invitar" }));
    expect((await screen.findByRole("status")).textContent).toMatch(
      /Te enviamos la invitación/,
    );
    expect(screen.getByText("beto@example.com")).toBeTruthy();

    await persona.click(screen.getByRole("button", { name: "Revocar" }));
    expect(await screen.findByText(/No hay invitaciones pendientes/)).toBeTruthy();
  });

  it("el listado deja de listar a quien ya aceptó la invitación", async () => {
    const conexion = servidor.conectar();
    await servicios(conexion).hogar.fundarHogar(alta);
    await servicios(conexion).hogar.invitar("beto@example.com");
    await servicios(conexion).hogar.aceptarInvitacion(
      servidor.tokenDeInvitacion("beto@example.com")!,
      "otra-clave-larga",
      "Beto",
    );
    // Aceptar deja la sesión del dispositivo en Beto: Ana vuelve a entrar.
    await servicios(conexion).hogar.ingresar(alta);

    const persona = abrirApp(conexion);
    const nav = within(await screen.findByRole("navigation", { name: "Principal" }));
    await persona.click(nav.getByRole("link", { name: "Ajustes" }));

    // Beto pasó a activo: el listado solo muestra filas pendientes.
    expect(screen.queryByText("beto@example.com")).toBeNull();
    expect(screen.getByText(/No hay invitaciones pendientes/)).toBeTruthy();
  });

  it("avisa si no se pudo leer las invitaciones pendientes", async () => {
    const conexion = servidor.conectar();
    await servicios(conexion).hogar.fundarHogar(alta);
    servidor.desconectar();

    const persona = abrirApp(conexion);
    const nav = within(await screen.findByRole("navigation", { name: "Principal" }));
    await persona.click(nav.getByRole("link", { name: "Ajustes" }));
    expect(await screen.findByText(/No se pudo leer las invitaciones/)).toBeTruthy();
  });

  it("el segundo cuidador no gestiona invitaciones", async () => {
    const conexion = servidor.conectar();
    const modulo = servicios(conexion).hogar;
    await modulo.fundarHogar(alta);
    await modulo.invitar("beto@example.com");
    await modulo.aceptarInvitacion(
      servidor.tokenDeInvitacion("beto@example.com")!,
      "otra-clave-larga",
      "Beto",
    );

    base = generarUuid();
    const persona = abrirApp(conexion);
    const nav = within(await screen.findByRole("navigation", { name: "Principal" }));
    await persona.click(nav.getByRole("link", { name: "Ajustes" }));
    expect(await screen.findByText(/Solo el administrador gestiona/)).toBeTruthy();
  });
});