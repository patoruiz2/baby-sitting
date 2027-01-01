// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// jsdom no implementa <dialog>.showModal/close; se emula lo mínimo para que
// el selector corto del registro rápido pueda abrirse en las pruebas.
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
}
import { generarUuid } from "../platform/ids";
import type { Servidor } from "../platform/servidor";
import { crearServidorFalso } from "../platform/servidor-falso";
import { App } from "./app";
import { crearServicios, type Servicios } from "./servicios";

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
    zonaHorariaDispositivo: "America/Argentina/Buenos_Aires",
    nombreBase: base,
  });
}

/** Funda el hogar y abre la app en Hoy; devuelve la persona y los servicios. */
async function abrirHoy() {
  const s: Servicios = servicios();
  await s.hogar.fundarHogar(alta);
  render(
    <MemoryRouter>
      <App servicios={s} />
    </MemoryRouter>,
  );
  return { persona: userEvent.setup(), s };
}

function barra() {
  return within(screen.getByRole("group", { name: "Registro rápido" }));
}

/** Registra una toma de pecho izquierdo pasando por el selector corto. */
async function registrarTomaPecho(persona: ReturnType<typeof userEvent.setup>) {
  await persona.click(barra().getByRole("button", { name: "Toma" }));
  const dialog = await screen.findByRole("dialog", { name: "Configurar toma" });
  await persona.click(within(dialog).getByRole("button", { name: "Pecho" }));
  await persona.click(within(dialog).getByRole("button", { name: "Izquierdo" }));
}

beforeEach(() => {
  servidor = crearServidorFalso();
  base = generarUuid();
});
afterEach(cleanup);

describe("vista Hoy", () => {
  it("arranca sin registros y muestra el estado vacío", async () => {
    await abrirHoy();
    expect(
      await screen.findByRole("heading", { name: "Sin registros todavía" }),
    ).toBeTruthy();
    expect(screen.getByText("Sin actividad")).toBeTruthy();
  });

  it("el primer toque de Toma abre el selector y los siguientes repiten la configuración", async () => {
    const { persona } = await abrirHoy();
    await screen.findByRole("heading", { name: "Sin registros todavía" });

    await registrarTomaPecho(persona);
    expect(await screen.findByText(/Toma de pecho \(izquierdo\) registrado/)).toBeTruthy();
    expect(await screen.findByText("Toma de pecho (izquierdo)")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Despierta" })).toBeTruthy();

    // Segundo toque: sin selector, registra con lo último usado.
    await persona.click(barra().getByRole("button", { name: "Toma" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await vi.waitFor(() => {
      expect(screen.getAllByText("Toma de pecho (izquierdo)")).toHaveLength(2);
    });
  });

  it("el primer toque de Pañal pregunta el contenido y después repite", async () => {
    const { persona } = await abrirHoy();
    await screen.findByRole("heading", { name: "Sin registros todavía" });
    await persona.click(barra().getByRole("button", { name: "Pañal" }));
    const dialog = await screen.findByRole("dialog", { name: "Configurar pañal" });
    await persona.click(within(dialog).getByRole("button", { name: "Popo" }));
    expect(await screen.findByText(/Pañal \(popo\) registrado/)).toBeTruthy();

    await persona.click(barra().getByRole("button", { name: "Pañal" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await vi.waitFor(() => {
      expect(screen.getAllByText("Pañal (popo)")).toHaveLength(2);
    });
  });

  it("Deshacer del aviso quita el evento de la cronología", async () => {
    const { persona } = await abrirHoy();
    await screen.findByRole("heading", { name: "Sin registros todavía" });
    await registrarTomaPecho(persona);
    expect(await screen.findByText("Toma de pecho (izquierdo)")).toBeTruthy();

    await persona.click(screen.getByRole("button", { name: "Deshacer" }));
    expect(await screen.findByText("Sin actividad")).toBeTruthy();
    expect(screen.queryByText("Toma de pecho (izquierdo)")).toBeNull();
    expect(
      await screen.findByRole("heading", { name: "Sin registros todavía" }),
    ).toBeTruthy();
  });

  it("el sueño alterna: inicia con Durmiendo y Terminar siesta lo cierra", async () => {
    const { persona } = await abrirHoy();
    await screen.findByRole("heading", { name: "Sin registros todavía" });

    await persona.click(barra().getByRole("button", { name: "Sueño" }));
    expect(await screen.findByText(/Durmiendo desde las 22:30/)).toBeTruthy();
    expect(await screen.findByText("Durmiendo")).toBeTruthy();
    expect(await screen.findByText("Sueño iniciado.")).toBeTruthy();

    await persona.click(screen.getByRole("button", { name: "Terminar siesta" }));
    expect(await screen.findByText("Sueño terminado.")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Despierta" })).toBeTruthy();
    expect(await screen.findByText(/Durmió 0 min/)).toBeTruthy();
  });

  it("deshacer un cierre de sueño lo vuelve a abrir", async () => {
    const { persona } = await abrirHoy();
    await screen.findByRole("heading", { name: "Sin registros todavía" });
    await persona.click(barra().getByRole("button", { name: "Sueño" }));
    await screen.findByText(/Durmiendo desde las/);

    await persona.click(screen.getByRole("button", { name: "Terminar siesta" }));
    await screen.findByText("Sueño terminado.");
    await persona.click(screen.getByRole("button", { name: "Deshacer" }));

    expect(await screen.findByText(/Durmiendo desde las/)).toBeTruthy();
  });

  it("sin red el registro queda guardado y sincroniza al reconectar", async () => {
    const { persona, s } = await abrirHoy();
    await screen.findByRole("heading", { name: "Sin registros todavía" });
    servidor.desconectar();

    await registrarTomaPecho(persona);
    expect(await screen.findByText("Toma de pecho (izquierdo)")).toBeTruthy();
    expect(
      await screen.findByText(/Sin conexión\. Los cambios quedan guardados/),
    ).toBeTruthy();

    servidor.reconectar();
    await s.motor.sincronizar();
    expect(await screen.findByText("Todo sincronizado.")).toBeTruthy();
    expect(screen.getByText("Toma de pecho (izquierdo)")).toBeTruthy();
  });

  it("el biberón valida el volumen antes de registrar", async () => {
    const { persona } = await abrirHoy();
    await screen.findByRole("heading", { name: "Sin registros todavía" });

    await persona.click(barra().getByRole("button", { name: "Toma" }));
    const dialog = await screen.findByRole("dialog", { name: "Configurar toma" });
    await persona.click(within(dialog).getByRole("button", { name: "Biberón" }));
    const volumen = within(dialog).getByLabelText("Volumen (ml)");
    await persona.clear(volumen);
    await persona.type(volumen, "0");
    await persona.click(within(dialog).getByRole("button", { name: "Registrar toma" }));
    expect(
      within(dialog).getByText("Ingresá un volumen entero mayor a 0."),
    ).toBeTruthy();

    await persona.clear(volumen);
    await persona.type(volumen, "90");
    await persona.click(within(dialog).getByRole("button", { name: "Registrar toma" }));
    expect(
      await screen.findByText(/Biberón de 90 ml \(leche materna\) registrado/),
    ).toBeTruthy();
  });
});