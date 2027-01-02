// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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

    // El aviso con "Deshacer" se confirma en un commit aparte del de la
    // cronología (la rutina de "Hoy" agrega su propia carga); se espera.
    await persona.click(await screen.findByRole("button", { name: "Deshacer" }));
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

// --- Ticket 05: la rutina en "Hoy" -------------------------------------------

const NOMBRES_DIA = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

/**
 * Crea una rutina para los días dados con sus pasos (hora local) desde la
 * pantalla /rutina y vuelve a "Hoy", donde el día se reabre y materializa
 * (D8). El reloj de prueba es 2026-12-31T01:30Z = miércoles 2026-12-30,
 * 22:30 en Buenos Aires; con tolerancia 60 un paso de las 08:00 ya venció
 * ("sin registro") y uno de las 22:00 sigue esperando.
 */
async function crearRutinaHoy(
  persona: ReturnType<typeof userEvent.setup>,
  { nombre, dias, horas }: { nombre: string; dias: number[]; horas: string[] },
) {
  await persona.click(await screen.findByRole("link", { name: "Rutina" }));
  await persona.click(screen.getByRole("button", { name: "Nueva rutina" }));
  const form = await screen.findByRole("form", { name: "Nueva rutina" });
  await persona.type(within(form).getByLabelText("Nombre (opcional)"), nombre);
  for (const iso of dias) {
    await persona.click(within(form).getByRole("button", { name: NOMBRES_DIA[iso - 1]! }));
  }
  for (const hora of horas) {
    await persona.click(within(form).getByRole("button", { name: "Agregar paso" }));
    const camposHora = within(form).getAllByLabelText("Hora");
    fireEvent.change(camposHora[camposHora.length - 1]!, { target: { value: hora } });
  }
  await persona.click(within(form).getByRole("button", { name: "Guardar rutina" }));
  // El formulario se cierra cuando terminan las escrituras.
  await screen.findByRole("button", { name: "Nueva rutina" });
  await vi.waitFor(() => {
    expect(screen.queryByRole("form", { name: /rutina/i })).toBeNull();
  });
  await persona.click(screen.getByRole("link", { name: "Hoy" }));
}

describe("vista Hoy con rutina (ticket-05)", () => {
  it("la rutina de hoy abre el día: ficha Rutina, «Ahora toca» y pasos en la cronología", async () => {
    const { persona } = await abrirHoy();
    await crearRutinaHoy(persona, { nombre: "Siesta", dias: [3], horas: ["08:00", "22:00"] });

    // Ficha de Rutina con el avance y el próximo pendiente (22:00, esperando).
    const resumen = await screen.findByRole("region", { name: "Resumen de hoy" });
    expect(await within(resumen).findByText("0/2")).toBeTruthy();
    expect(within(resumen).getByText("cumplidos · próximo 22:00")).toBeTruthy();

    // «Ahora toca»: el pendiente de hora más cercana.
    const toca = await screen.findByRole("region", { name: "Ahora toca" });
    expect(within(toca).getByText("22:00")).toBeTruthy();
    expect(within(toca).getByText("Toma")).toBeTruthy();

    // Cronología unificada: los dos pasos pendientes; el vencido trae su chip.
    const hoy = await screen.findByRole("region", { name: "Actividad de hoy" });
    expect(await within(hoy).findByText("08:00")).toBeTruthy();
    expect(within(hoy).getByText("Sin registro")).toBeTruthy();
    expect(within(hoy).getByText("22:00")).toBeTruthy();
    expect(within(hoy).getAllByText("Toma")).toHaveLength(2);

    // La alerta discreta lista solo el paso vencido, con sus dos acciones.
    const alerta = await screen.findByRole("region", { name: "Sin registro" });
    expect(within(alerta).getByText("08:00")).toBeTruthy();
    expect(within(alerta).getByRole("button", { name: "Registrar" })).toBeTruthy();
    expect(within(alerta).getByRole("button", { name: "No ocurrió" })).toBeTruthy();
  });

  it("la alerta «Sin registro» registra con la hora actual, vincula y avisa el desvío", async () => {
    const { persona } = await abrirHoy();
    await crearRutinaHoy(persona, { nombre: "Mañana", dias: [3], horas: ["08:00"] });

    const alerta = await screen.findByRole("region", { name: "Sin registro" });
    await persona.click(within(alerta).getByRole("button", { name: "Registrar" }));

    // Primer registro de toma: el selector corto fija la configuración.
    const dialog = await screen.findByRole("dialog", { name: "Configurar toma" });
    await persona.click(within(dialog).getByRole("button", { name: "Pecho" }));
    await persona.click(within(dialog).getByRole("button", { name: "Izquierdo" }));

    // El evento nace a las 22:30 y el paso era de las 08:00: 870 min de desvío.
    expect(await screen.findByText("Vinculado, 870 min de desvío.")).toBeTruthy();

    // El paso quedó cumplido: se dibuja como su evento con el chip «Rutina»
    // (llega en el recargo que dispara la notificación de la vinculación).
    const hoy = screen.getByRole("region", { name: "Actividad de hoy" });
    expect(await within(hoy).findByText("Toma de pecho (izquierdo)")).toBeTruthy();
    expect(await within(hoy).findByText("Rutina")).toBeTruthy();

    // La alerta y «Ahora toca» desaparecen; la ficha pasa a 1/1.
    await vi.waitFor(() => {
      expect(screen.queryByRole("region", { name: "Sin registro" })).toBeNull();
      expect(screen.queryByRole("region", { name: "Ahora toca" })).toBeNull();
    });
    const resumen = screen.getByRole("region", { name: "Resumen de hoy" });
    expect(await within(resumen).findByText("1/1")).toBeTruthy();
  });

  it("la alerta «Sin registro» marca «No ocurrió» y el deshacer lo revierte", async () => {
    const { persona } = await abrirHoy();
    await crearRutinaHoy(persona, { nombre: "Mañana", dias: [3], horas: ["08:00"] });

    const alerta = await screen.findByRole("region", { name: "Sin registro" });
    await persona.click(within(alerta).getByRole("button", { name: "No ocurrió" }));

    // Acción directa con su aviso y deshacer (D7).
    expect(await screen.findByText(/08:00 · Toma: no ocurrió\./)).toBeTruthy();

    // El paso sale de la alerta y queda marcado en la cronología.
    await vi.waitFor(() => {
      expect(screen.queryByRole("region", { name: "Sin registro" })).toBeNull();
    });
    const hoy = screen.getByRole("region", { name: "Actividad de hoy" });
    expect(await within(hoy).findByText("No ocurrió")).toBeTruthy();

    // Deshacer: el paso vuelve a «Sin registro» y la alerta regresa.
    await persona.click(screen.getByRole("button", { name: "Deshacer" }));
    expect(await screen.findByRole("region", { name: "Sin registro" })).toBeTruthy();
    expect(screen.queryByText(/no ocurrió\./)).toBeNull();
  });
});