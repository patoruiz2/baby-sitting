// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// jsdom no implementa <dialog>.showModal/close; se emula lo mínimo para que
// los diálogos de la app (selector corto) puedan abrirse en las pruebas.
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

function servicios(conexion: Servidor = servidor.conectar()): Servicios {
  return crearServicios({
    servidor: conexion,
    reloj: { ahora: () => new Date("2026-12-31T14:00:00Z") },
    generarId: generarUuid,
    zonaHorariaDispositivo: "America/Argentina/Buenos_Aires",
    nombreBase: base,
  });
}

/** Funda el hogar y navega a /rutina; devuelve la persona y los servicios. */
async function abrirRutina() {
  const s: Servicios = servicios();
  await s.hogar.fundarHogar(alta);
  render(
    <MemoryRouter>
      <App servicios={s} />
    </MemoryRouter>,
  );
  const persona = userEvent.setup();
  // La app muestra "Cargando…" hasta que el hogar llega de la réplica.
  const enlace = await screen.findByRole("link", { name: "Rutina" });
  await persona.click(enlace);
  return { persona, s };
}

/** Abre el formulario de nueva rutina y completa nombre, días y un paso. */
async function crearRutina(
  persona: ReturnType<typeof userEvent.setup>,
  { nombre, dias }: { nombre: string; dias: number[] },
) {
  await persona.click(screen.getByRole("button", { name: "Nueva rutina" }));
  const form = await screen.findByRole("form", { name: "Nueva rutina" });
  await persona.type(within(form).getByLabelText("Nombre (opcional)"), nombre);
  const nombresDia = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
  for (const iso of dias) {
    await persona.click(within(form).getByRole("button", { name: nombresDia[iso - 1]! }));
  }
  return form;
}

/** Agrega un paso con hora al formulario abierto y lo guarda. */
async function agregarPasoYGuardar(
  persona: ReturnType<typeof userEvent.setup>,
  form: HTMLElement,
  hora: string,
) {
  await persona.click(within(form).getByRole("button", { name: "Agregar paso" }));
  fireEvent.change(within(form).getByLabelText("Hora"), { target: { value: hora } });
  await persona.click(within(form).getByRole("button", { name: "Guardar rutina" }));
  // El formulario se cierra cuando terminan las escrituras.
  await screen.findByRole("button", { name: "Nueva rutina" });
  await vi.waitFor(() => {
    expect(screen.queryByRole("form", { name: /rutina/i })).toBeNull();
  });
}

beforeEach(() => {
  servidor = crearServidorFalso();
  base = generarUuid();
});
afterEach(cleanup);

describe("pantalla Rutina", () => {
  it("empieza vacía y crea una rutina con nombre, días y pasos", async () => {
    const { persona } = await abrirRutina();
    expect(await screen.findByText(/Todavía no hay rutinas/)).toBeTruthy();

    const form = await crearRutina(persona, { nombre: "Semana", dias: [1, 2, 3, 4, 5] });
    await agregarPasoYGuardar(persona, form, "08:00");

    const tarjeta = await screen.findByRole("heading", { name: "Semana" });
    expect(tarjeta).toBeTruthy();
    // Los pasos llegan con la recarga de plantillas; se espera a que aparezcan.
    expect(await screen.findByText("08:00")).toBeTruthy();
    expect(screen.getByText(/Toma/)).toBeTruthy();
    // Los días quedan marcados en la tarjeta (L–V).
    const dias = screen.getByRole("img", { name: /Días: Lunes, Martes, Miércoles, Jueves, Viernes/ });
    expect(dias).toBeTruthy();
  });

  it("un día ocupado se reclama de la otra rutina con aviso", async () => {
    const { persona } = await abrirRutina();
    const semana = await crearRutina(persona, { nombre: "Semana", dias: [1, 2, 3, 4, 5] });
    await agregarPasoYGuardar(persona, semana, "08:00");
    // Espero la recarga de plantillas para que la segunda rutina vea "Semana".
    expect(
      await screen.findByRole("img", { name: /Días: Lunes, Martes, Miércoles, Jueves, Viernes/ }),
    ).toBeTruthy();

    // Segunda rutina que intenta tomar el miércoles (3), ya de "Semana".
    await persona.click(screen.getByRole("button", { name: "Nueva rutina" }));
    const form = await screen.findByRole("form", { name: "Nueva rutina" });
    await persona.click(within(form).getByRole("button", { name: "Miércoles" }));
    expect(
      await screen.findByText('Miércoles pasó de "Semana" a esta rutina.'),
    ).toBeTruthy();
    // Al cancelar, el reclamo se descarta: "Semana" conserva el miércoles y no
    // queda ningún día huérfano (corrección del hallazgo de QA).
    await persona.click(within(form).getByRole("button", { name: "Cancelar" }));
    expect(
      await screen.findByRole("img", { name: /Días: Lunes, Martes, Miércoles, Jueves, Viernes/ }),
    ).toBeTruthy();
  });

  it("al guardar, el día reclamado pasa de la otra rutina a la nueva", async () => {
    const { persona } = await abrirRutina();
    const semana = await crearRutina(persona, { nombre: "Semana", dias: [1, 2, 3, 4, 5] });
    await agregarPasoYGuardar(persona, semana, "08:00");
    expect(
      await screen.findByRole("img", { name: /Días: Lunes, Martes, Miércoles, Jueves, Viernes/ }),
    ).toBeTruthy();

    // Segunda rutina que reclama el miércoles (3) y lo guarda.
    await persona.click(screen.getByRole("button", { name: "Nueva rutina" }));
    const form = await screen.findByRole("form", { name: "Nueva rutina" });
    await persona.type(within(form).getByLabelText("Nombre (opcional)"), "Fines");
    await persona.click(within(form).getByRole("button", { name: "Miércoles" }));
    expect(
      await screen.findByText('Miércoles pasó de "Semana" a esta rutina.'),
    ).toBeTruthy();
    await persona.click(within(form).getByRole("button", { name: "Guardar rutina" }));
    await screen.findByRole("button", { name: "Nueva rutina" });
    await vi.waitFor(() => {
      expect(screen.queryByRole("form", { name: /rutina/i })).toBeNull();
    });

    // "Semana" pierde el miércoles y la nueva rutina lo gana. Las dos tarjetas
    // se renderizan en pasadas distintas (el reclamo y el alta son dos
    // escrituras), así que se espera cada una con `findByRole`.
    expect(
      await screen.findByRole("img", { name: /Días: Lunes, Martes, Jueves, Viernes/ }),
    ).toBeTruthy();
    expect(await screen.findByRole("img", { name: /^Días: Miércoles$/ })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Fines" })).toBeTruthy();
  });

  it("eliminar pide confirmación y aclara que los días abiertos no cambian", async () => {
    const { persona } = await abrirRutina();
    const semana = await crearRutina(persona, { nombre: "Semana", dias: [1, 2, 3, 4, 5] });
    await agregarPasoYGuardar(persona, semana, "08:00");
    expect(await screen.findByRole("heading", { name: "Semana" })).toBeTruthy();

    await persona.click(screen.getByRole("button", { name: "Eliminar" }));
    const confirmacion = await screen.findByRole("alert");
    expect(within(confirmacion).getByText(/¿Eliminar "Semana"\?/)).toBeTruthy();
    expect(within(confirmacion).getByText(/Los días ya abiertos no cambian/)).toBeTruthy();

    await persona.click(within(confirmacion).getByRole("button", { name: "Eliminar" }));
    expect(await screen.findByText(/Todavía no hay rutinas/)).toBeTruthy();
  });

  it("editar una rutina con el día de hoy abierto oferta Aplicar a este día", async () => {
    const { persona, s } = await abrirRutina();
    // El reloj de prueba es 2026-12-31T14:00Z = jueves 11:00 en Buenos Aires.
    const form = await crearRutina(persona, { nombre: "Jueves", dias: [4] });
    await agregarPasoYGuardar(persona, form, "08:00");
    expect(await screen.findByRole("heading", { name: "Jueves" })).toBeTruthy();

    // Hoy ya queda abierto (materializado) con un paso.
    await s.rutina.materializarFecha("2026-12-31");
    await persona.click(screen.getByRole("button", { name: "Editar" }));
    const edicion = await screen.findByRole("form", { name: "Editar rutina" });
    const nombre = within(edicion).getByLabelText("Nombre (opcional)");
    await persona.clear(nombre);
    await persona.type(nombre, "Jueves tarde");
    await persona.click(within(edicion).getByRole("button", { name: "Guardar rutina" }));

    const oferta = await screen.findByRole("status");
    expect(within(oferta).getByText(/ya tiene pasos abiertos/)).toBeTruthy();
    await persona.click(within(oferta).getByRole("button", { name: "Aplicar a este día" }));
    expect(await screen.findByText(/Cambios aplicados al día de hoy/)).toBeTruthy();
  });
});