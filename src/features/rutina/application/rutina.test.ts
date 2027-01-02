import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  FilaEvento,
  FilaPasoDia,
  FilaPasoPlantilla,
  FilaRutina,
  ToleranciaRutina,
} from "../../../platform/servidor";
import { crearRepositorioRutinaEnMemoria } from "../data/repositorio-rutina-memoria";
import { crearModuloRutina } from "./rutina";
import { ErrorRutina, diaISO } from "./validacion";

/**
 * Pruebas del módulo rutina con fake timers: el tiempo lo fija la prueba con
 * `vi.setSystemTime`, así CI no depende del tiempo real ni de la zona del
 * dispositivo. La zona del hogar es America/Argentina/Buenos_Aires (UTC-3,
 * sin DST), distinta de la del runner (Pacific/Kiritimati).
 */

const CONTEXTO = {
  hogarId: "hogar-1",
  bebeId: "bebe-1",
  usuarioId: "ana-1",
  zonaHoraria: "America/Argentina/Buenos_Aires",
};

const BASE = "2026-12-30T10:00:00.000Z";

// Referencias de tiempo para Buenos Aires (UTC-3):
// 2026-12-30 es miércoles (ISO 3); 2026-12-28 lunes (1); 2027-01-02 sábado (6).
// 08:00 local del 2026-12-30 = 11:00Z; su ventana ±60 min es [10:00Z, 12:00Z].

afterEach(() => {
  vi.useRealTimers();
});

interface FilasSemilla {
  rutinas?: FilaRutina[];
  pasos_plantilla?: FilaPasoPlantilla[];
  pasos_dia?: FilaPasoDia[];
}

interface Dispositivo {
  modulo: ReturnType<typeof crearModuloRutina>;
  repositorio: ReturnType<typeof crearRepositorioRutinaEnMemoria>;
  /** Eventos locales que ve el emparejamiento (mutar directamente). */
  eventos: FilaEvento[];
}

function filaRutina(parcial: Partial<FilaRutina> & Pick<FilaRutina, "id">): FilaRutina {
  return {
    hogar_id: CONTEXTO.hogarId,
    bebe_id: CONTEXTO.bebeId,
    nombre: "Semana",
    dias_semana: [1, 2, 3, 4, 5],
    creado_en: BASE,
    actualizado_en: BASE,
    secuencia: 1,
    eliminado_en: null,
    eliminado_por: null,
    ...parcial,
  };
}

function filaPasoPlantilla(
  parcial: Partial<FilaPasoPlantilla> & Pick<FilaPasoPlantilla, "id" | "rutina_id">,
): FilaPasoPlantilla {
  return {
    hogar_id: CONTEXTO.hogarId,
    bebe_id: CONTEXTO.bebeId,
    tipo: "toma",
    subtipo_esperado: null,
    hora: "08:00",
    duracion_min: null,
    etiqueta: null,
    orden: 0,
    tolerancia_min: 60,
    avisar: false,
    creado_en: BASE,
    actualizado_en: BASE,
    secuencia: 1,
    eliminado_en: null,
    eliminado_por: null,
    ...parcial,
  };
}

function filaPasoDia(parcial: Partial<FilaPasoDia> & Pick<FilaPasoDia, "id">): FilaPasoDia {
  return {
    hogar_id: CONTEXTO.hogarId,
    bebe_id: CONTEXTO.bebeId,
    fecha: "2026-12-30",
    clave_origen: "plantilla-1",
    tipo: "toma",
    subtipo_esperado: null,
    hora: "08:00",
    duracion_min: null,
    etiqueta: null,
    orden: 0,
    tolerancia_min: 60,
    avisar: false,
    evento_id: null,
    no_ocurrio_en: null,
    no_ocurrio_por: null,
    creado_en: BASE,
    actualizado_en: BASE,
    secuencia: 1,
    ...parcial,
  };
}

function filaEvento(
  parcial: Partial<FilaEvento> & Pick<FilaEvento, "id" | "tipo" | "ocurrido_en">,
): FilaEvento {
  return {
    hogar_id: CONTEXTO.hogarId,
    bebe_id: CONTEXTO.bebeId,
    subtipo: null,
    termina_en: null,
    datos: { fin_estimado: false },
    nota: null,
    registrado_por: CONTEXTO.usuarioId,
    editado_en: null,
    editado_por: null,
    anulado_en: null,
    anulado_por: null,
    creado_en: parcial.ocurrido_en,
    actualizado_en: parcial.ocurrido_en,
    secuencia: 1,
    ...parcial,
  };
}

function crearDispositivo(inicio: string, filas: FilasSemilla = {}): Dispositivo {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(inicio));
  let contador = 0;
  const repositorio = crearRepositorioRutinaEnMemoria(CONTEXTO);
  repositorio.sembrar(filas);
  const eventos: FilaEvento[] = [];
  const modulo = crearModuloRutina({
    repositorio,
    reloj: { ahora: () => new Date() },
    generarId: () => `id-${String(++contador).padStart(4, "0")}`,
    eventos: { listar: async () => [...eventos] },
  });
  return { modulo, repositorio, eventos };
}

/** Rutina de semana (lunes a viernes) con dos pasos: toma 08:00 y pañal 12:30. */
function plantillaSemana() {
  return {
    rutinas: [filaRutina({ id: "rutina-1", dias_semana: [1, 2, 3, 4, 5] })],
    pasos_plantilla: [
      filaPasoPlantilla({
        id: "plantilla-toma",
        rutina_id: "rutina-1",
        tipo: "toma",
        hora: "08:00",
        orden: 0,
      }),
      filaPasoPlantilla({
        id: "plantilla-panal",
        rutina_id: "rutina-1",
        tipo: "pañal",
        hora: "12:30",
        orden: 1,
      }),
    ],
  };
}

// --- Validación de plantillas ---------------------------------------------

describe("validación de plantillas", () => {
  it("crearRutina rechaza sin días, con repetidos o fuera de 1-7", async () => {
    const { modulo, repositorio } = crearDispositivo(BASE);
    await expect(modulo.crearRutina("Semana", [])).rejects.toThrow(ErrorRutina);
    await expect(modulo.crearRutina("Semana", [1, 1])).rejects.toThrow(ErrorRutina);
    await expect(modulo.crearRutina("Semana", [0])).rejects.toThrow(ErrorRutina);
    await expect(modulo.crearRutina("Semana", [8])).rejects.toThrow(ErrorRutina);
    // Ninguna escritura inválida dejó filas ni mutaciones.
    expect(repositorio.filas().rutinas).toHaveLength(0);
    expect(repositorio.encoladas()).toHaveLength(0);
  });

  it("crearRutina rechaza nombres de más de 80 caracteres", async () => {
    const { modulo } = crearDispositivo(BASE);
    await expect(modulo.crearRutina("x".repeat(81), [1])).rejects.toThrow(ErrorRutina);
  });

  it("crearRutina rechaza días que pisan otra rutina del mismo bebé", async () => {
    const pisada = crearDispositivo(BASE, {
      rutinas: [filaRutina({ id: "misma", dias_semana: [3] })],
    });
    await expect(pisada.modulo.crearRutina("Solapada", [3, 4])).rejects.toThrow(ErrorRutina);
    // Editar una rutina puede conservar los días propios.
    await pisada.modulo.actualizarRutina("misma", "Renombrada", [3, 4]);

    // Otro bebé puede repetir los días: la restricción es por bebé.
    const otroBebe = crearDispositivo(BASE, {
      rutinas: [filaRutina({ id: "ajena", bebe_id: "bebe-otro", dias_semana: [3] })],
    });
    await otroBebe.modulo.crearRutina("Mía", [3]);
    expect(otroBebe.repositorio.filas().rutinas).toHaveLength(2);
  });

  it("crearPaso valida subtipo contra tipo (D3) y campos", async () => {
    const { modulo } = crearDispositivo(BASE, plantillaSemana());
    const base = { tipo: "toma" as const, hora: "08:00" };
    await expect(
      modulo.crearPaso("rutina-1", { ...base, tipo: "sueño", subtipo_esperado: "pecho" }),
    ).rejects.toThrow(ErrorRutina);
    await expect(
      modulo.crearPaso("rutina-1", { ...base, subtipo_esperado: "medicación" }),
    ).rejects.toThrow(ErrorRutina);
    await expect(
      modulo.crearPaso("rutina-1", { ...base, tipo: "nota", subtipo_esperado: "pecho" }),
    ).rejects.toThrow(ErrorRutina);
    await expect(
      modulo.crearPaso("rutina-1", { ...base, hora: "8:00" }),
    ).rejects.toThrow(ErrorRutina);
    await expect(
      modulo.crearPaso("rutina-1", { ...base, hora: "24:00" }),
    ).rejects.toThrow(ErrorRutina);
    await expect(
      modulo.crearPaso("rutina-1", { ...base, tolerancia_min: 45 as unknown as ToleranciaRutina }),
    ).rejects.toThrow(ErrorRutina);
    await expect(
      modulo.crearPaso("rutina-1", { ...base, duracion_min: 0 }),
    ).rejects.toThrow(ErrorRutina);
    await expect(
      modulo.crearPaso("rutina-1", { ...base, orden: -1 }),
    ).rejects.toThrow(ErrorRutina);
  });

  it("crearPaso aplica defaults: tolerancia 60, orden 0, sin avisar", async () => {
    const { modulo, repositorio } = crearDispositivo(BASE, plantillaSemana());
    const paso = await modulo.crearPaso("rutina-1", { tipo: "toma", hora: "09:00" });
    expect(paso).toMatchObject({
      rutina_id: "rutina-1",
      tipo: "toma",
      hora: "09:00",
      orden: 0,
      tolerancia_min: 60,
      avisar: false,
    });
    expect(repositorio.encoladas()[0]).toMatchObject({ tipo: "crear_paso_plantilla" });
  });

  it("actualizarPaso fusiona el parche, valida completo y encola tipo_evento", async () => {
    const { modulo, repositorio } = crearDispositivo(BASE, {
      rutinas: [filaRutina({ id: "rutina-1" })],
      pasos_plantilla: [
        filaPasoPlantilla({
          id: "paso-1",
          rutina_id: "rutina-1",
          tipo: "toma",
          subtipo_esperado: "pecho",
          hora: "08:00",
        }),
      ],
    });
    // Cambiar el tipo sin limpiar un subtipo incompatible se rechaza.
    await expect(modulo.actualizarPaso("paso-1", { tipo: "sueño" })).rejects.toThrow(ErrorRutina);
    expect(repositorio.encoladas()).toHaveLength(0);
    // Limpiar el subtipo en el mismo parche lo habilita; el tipo viaja como
    // `tipo_evento` porque `tipo` es el discriminador de la mutación.
    await modulo.actualizarPaso("paso-1", { tipo: "sueño", subtipo_esperado: null });
    expect(repositorio.encoladas()[0]).toMatchObject({
      tipo: "actualizar_paso_plantilla",
      paso_id: "paso-1",
      tipo_evento: "sueño",
      subtipo_esperado: null,
    });
    // Un parche parcial conserva el resto de los campos.
    await modulo.actualizarPaso("paso-1", { hora: "09:15" });
    expect(repositorio.filas().pasos_plantilla[0]).toMatchObject({
      tipo: "sueño",
      subtipo_esperado: null,
      hora: "09:15",
    });
  });

  it("diaISO convierte fecha a día ISO al mediodía UTC", () => {
    expect(diaISO("2026-12-28")).toBe(1); // lunes
    expect(diaISO("2026-12-30")).toBe(3); // miércoles
    expect(diaISO("2027-01-02")).toBe(6); // sábado
    expect(diaISO("2027-01-03")).toBe(7); // domingo
    expect(() => diaISO("no-una-fecha")).toThrow(ErrorRutina);
  });
});
// --- Materialización del día (D8) ------------------------------------------

describe("materialización del día", () => {
  it("al abrir un día de rutina crea marcador y pasos con snapshot", async () => {
    const { modulo, repositorio } = crearDispositivo(BASE, plantillaSemana());
    const estado = await modulo.materializarFecha("2026-12-30"); // miércoles

    const filas = repositorio.filas();
    expect(filas.marcadores_dia).toHaveLength(1);
    expect(filas.marcadores_dia[0]).toMatchObject({
      hogar_id: CONTEXTO.hogarId,
      bebe_id: CONTEXTO.bebeId,
      fecha: "2026-12-30",
    });
    expect(filas.pasos_dia).toHaveLength(2);
    expect(filas.pasos_dia.map((p) => p.clave_origen)).toEqual([
      "plantilla-toma",
      "plantilla-panal",
    ]);
    expect(filas.pasos_dia[0]).toMatchObject({
      fecha: "2026-12-30",
      tipo: "toma",
      hora: "08:00",
      orden: 0,
      tolerancia_min: 60,
      evento_id: null,
      no_ocurrio_en: null,
    });
    const mutacion = repositorio.encoladas()[0];
    expect(mutacion).toMatchObject({
      tipo: "materializar_dia",
      hogar_id: CONTEXTO.hogarId,
      bebe_id: CONTEXTO.bebeId,
      fecha: "2026-12-30",
    });
    expect(estado.total).toBe(2);
  });

  it("es idempotente: reabrir el día no reescribe ni duplica", async () => {
    const { modulo, repositorio } = crearDispositivo(BASE, plantillaSemana());
    await modulo.materializarFecha("2026-12-30");
    const antes = repositorio.encoladas().length;
    await modulo.materializarFecha("2026-12-30");
    expect(repositorio.encoladas()).toHaveLength(antes);
    expect(repositorio.filas().marcadores_dia).toHaveLength(1);
    expect(repositorio.filas().pasos_dia).toHaveLength(2);
  });

  it("no duplica pasos cuando dos corridas concurrentes materializan el mismo día", async () => {
    // El doble montaje de StrictMode (desarrollo) dispara dos materializaciones
    // del mismo día casi a la vez. Sin serialización por fecha, ambas leen
    // «día cerrado» antes de que la primera escriba el marcador y duplican los
    // pasos del día (los pasos llevan id aleatorio; solo el marcador es único).
    const { modulo, repositorio } = crearDispositivo(BASE, plantillaSemana());
    const [a, b] = await Promise.all([
      modulo.materializarFecha("2026-12-30"),
      modulo.materializarFecha("2026-12-30"),
    ]);
    expect(a).toEqual(b);
    expect(repositorio.filas().marcadores_dia).toHaveLength(1);
    expect(repositorio.filas().pasos_dia).toHaveLength(2);
    expect(repositorio.encoladas()).toHaveLength(1); // un solo materializar_dia
  });

  it("un día sin rutina no materializa nada", async () => {
    const { modulo, repositorio } = crearDispositivo(BASE, plantillaSemana());
    const estado = await modulo.materializarFecha("2027-01-02"); // sábado
    expect(repositorio.filas().marcadores_dia).toHaveLength(0);
    expect(repositorio.filas().pasos_dia).toHaveLength(0);
    expect(repositorio.encoladas()).toHaveLength(0);
    expect(estado.total).toBe(0);
  });

  it("el snapshot no se reescribe aunque cambie la plantilla", async () => {
    const { modulo, repositorio } = crearDispositivo(BASE, plantillaSemana());
    await modulo.materializarFecha("2026-12-30");
    await modulo.actualizarPaso("plantilla-toma", { hora: "09:30" });
    await modulo.materializarFecha("2026-12-30");
    const paso = repositorio.filas().pasos_dia.find((p) => p.clave_origen === "plantilla-toma");
    expect(paso?.hora).toBe("08:00");
    // Pero un día futuro aún sin abrir sí toma la plantilla nueva.
    await modulo.materializarFecha("2026-12-31"); // jueves
    const manana = repositorio.filas().pasos_dia.find(
      (p) => p.fecha === "2026-12-31" && p.clave_origen === "plantilla-toma",
    );
    expect(manana?.hora).toBe("09:30");
  });

  it("los pasos de plantillas borradas no se materializan", async () => {
    const { modulo, repositorio } = crearDispositivo(BASE, plantillaSemana());
    await modulo.eliminarPaso("plantilla-panal");
    await modulo.materializarFecha("2026-12-30");
    expect(repositorio.filas().pasos_dia).toHaveLength(1);
    expect(repositorio.filas().pasos_dia[0]?.clave_origen).toBe("plantilla-toma");
  });

  it("D8-b: al materializar, empareja los eventos existentes del día", async () => {
    const { modulo, repositorio, eventos } = crearDispositivo(BASE, plantillaSemana());
    // Toma local 08:10 del miércoles: dentro de la ventana 08:00 ±60.
    eventos.push(filaEvento({ id: "ev-1", tipo: "toma", ocurrido_en: "2026-12-30T11:10:00.000Z" }));
    await modulo.materializarFecha("2026-12-30");
    const paso = repositorio.filas().pasos_dia.find((p) => p.clave_origen === "plantilla-toma");
    expect(paso?.evento_id).toBe("ev-1");
  });

  it("materializarFecha valida el formato de fecha", async () => {
    const { modulo } = crearDispositivo(BASE, plantillaSemana());
    await expect(modulo.materializarFecha("2026-13-30")).rejects.toThrow(ErrorRutina);
    await expect(modulo.materializarFecha("30-12-2026")).rejects.toThrow(ErrorRutina);
  });

  it("sin hogar abierto no hay nada que materializar", async () => {
    const sinHogar = crearRepositorioRutinaEnMemoria(null);
    const modulo = crearModuloRutina({
      repositorio: sinHogar,
      reloj: { ahora: () => new Date(BASE) },
      generarId: () => "x",
      eventos: { listar: async () => [] },
    });
    await expect(modulo.materializarFecha("2026-12-30")).rejects.toThrow(/hogar abierto/);
    // La lectura de estado degradada no lanza: día vacío.
    expect(await modulo.estadoDelDia("2026-12-30")).toEqual({
      fecha: "2026-12-30",
      pasos: [],
      proximo: null,
      cumplidos: 0,
      total: 0,
    });
  });
});

// --- Corte de medianoche local (D6) ----------------------------------------

describe("corte de medianoche local", () => {
  it("a las 23:59 locales el día es el de ayer; a las 00:01, el de hoy", async () => {
    // 2026-12-31T02:59Z = 2026-12-30 23:59 en Buenos Aires.
    const uno = crearDispositivo("2026-12-31T02:59:00.000Z", plantillaSemana());
    await uno.modulo.aplicarPlantillaAHoy("rutina-1");
    expect(uno.repositorio.filas().pasos_dia.every((p) => p.fecha === "2026-12-30")).toBe(true);

    // 2026-12-31T03:01Z = 2026-12-31 00:01 en Buenos Aires.
    const dos = crearDispositivo("2026-12-31T03:01:00.000Z", plantillaSemana());
    await dos.modulo.aplicarPlantillaAHoy("rutina-1");
    expect(dos.repositorio.filas().pasos_dia.every((p) => p.fecha === "2026-12-31")).toBe(true);
  });

  it("la hora del paso se interpreta en la zona del hogar, no en la del dispositivo", async () => {
    const { modulo } = crearDispositivo("2026-12-30T10:00:00.000Z", {
      pasos_dia: [filaPasoDia({ id: "paso-1", hora: "08:00", fecha: "2026-12-30" })],
    });
    const estado = await modulo.estadoDelDia("2026-12-30");
    // 08:00 en Buenos Aires (UTC-3) = 11:00Z.
    expect(estado.pasos[0]!.instante.toISOString()).toBe("2026-12-30T11:00:00.000Z");
    expect(estado.pasos[0]!.limite.toISOString()).toBe("2026-12-30T12:00:00.000Z");
  });
});
// --- Estados derivados (D5) -------------------------------------------------

/** Paso del día toma 08:00 ±60 del 2026-12-30: instante 11:00Z, límite 12:00Z. */
function pasoEnVentana(parcial: Partial<FilaPasoDia> = {}) {
  return filaPasoDia({ id: "paso-1", hora: "08:00", tolerancia_min: 60, ...parcial });
}

describe("estados derivados (D5)", () => {
  it("esperando antes del límite; sin registro al vencimiento exacto", async () => {
    const dentro = crearDispositivo("2026-12-30T11:59:00.000Z", {
      pasos_dia: [pasoEnVentana()],
    });
    expect((await dentro.modulo.estadoDelDia("2026-12-30")).pasos[0]!.estado).toBe("esperando");

    // En el borde exacto hora+tolerancia ya es "sin registro".
    const borde = crearDispositivo("2026-12-30T12:00:00.000Z", {
      pasos_dia: [pasoEnVentana()],
    });
    expect((await borde.modulo.estadoDelDia("2026-12-30")).pasos[0]!.estado).toBe("sin registro");
  });

  it("antes de la hora esperada también está esperando", async () => {
    const { modulo } = crearDispositivo("2026-12-30T10:30:00.000Z", {
      pasos_dia: [pasoEnVentana()],
    });
    expect((await modulo.estadoDelDia("2026-12-30")).pasos[0]!.estado).toBe("esperando");
  });

  it("cumplido: evento vinculado no anulado, aunque la ventana haya vencido", async () => {
    const { modulo, eventos } = crearDispositivo("2026-12-30T15:00:00.000Z", {
      pasos_dia: [pasoEnVentana({ evento_id: "ev-1" })],
    });
    eventos.push(filaEvento({ id: "ev-1", tipo: "toma", ocurrido_en: "2026-12-30T11:10:00.000Z" }));
    expect((await modulo.estadoDelDia("2026-12-30")).pasos[0]!.estado).toBe("cumplido");
  });

  it("un evento anulado deja el paso a la deriva por tiempo", async () => {
    const { modulo, eventos } = crearDispositivo("2026-12-30T12:30:00.000Z", {
      pasos_dia: [pasoEnVentana({ evento_id: "ev-1" })],
    });
    eventos.push(
      filaEvento({
        id: "ev-1",
        tipo: "toma",
        ocurrido_en: "2026-12-30T11:10:00.000Z",
        anulado_en: "2026-12-30T12:00:00.000Z",
        anulado_por: CONTEXTO.usuarioId,
      }),
    );
    expect((await modulo.estadoDelDia("2026-12-30")).pasos[0]!.estado).toBe("sin registro");
  });

  it("no ocurrió: la marca manual manda dentro de la ventana", async () => {
    const { modulo } = crearDispositivo("2026-12-30T11:30:00.000Z", {
      pasos_dia: [pasoEnVentana({ no_ocurrio_en: BASE, no_ocurrio_por: CONTEXTO.usuarioId })],
    });
    expect((await modulo.estadoDelDia("2026-12-30")).pasos[0]!.estado).toBe("no ocurrió");
  });

  it("el hecho registrado manda sobre la marca manual", async () => {
    const { modulo, eventos } = crearDispositivo("2026-12-30T11:30:00.000Z", {
      pasos_dia: [
        pasoEnVentana({
          evento_id: "ev-1",
          no_ocurrio_en: BASE,
          no_ocurrio_por: CONTEXTO.usuarioId,
        }),
      ],
    });
    eventos.push(filaEvento({ id: "ev-1", tipo: "toma", ocurrido_en: "2026-12-30T11:10:00.000Z" }));
    expect((await modulo.estadoDelDia("2026-12-30")).pasos[0]!.estado).toBe("cumplido");
  });

  it("'Ahora toca': el próximo esperando; si todos vencieron, el último", async () => {
    const dosPasos = {
      pasos_dia: [
        filaPasoDia({ id: "paso-1", hora: "08:00", orden: 0 }),
        filaPasoDia({ id: "paso-2", hora: "12:00", orden: 1 }),
      ],
    };
    // 11:30Z = 08:30 local: ambos esperando → el de 08:00.
    const tarde = crearDispositivo("2026-12-30T11:30:00.000Z", dosPasos);
    const estadoTarde = await tarde.modulo.estadoDelDia("2026-12-30");
    expect(estadoTarde.proximo?.paso.id).toBe("paso-1");

    // 18:00Z: ambos vencidos → el de hora más cercana al final (12:00 local = 15:00Z).
    const vencido = crearDispositivo("2026-12-30T18:00:00.000Z", dosPasos);
    const estadoVencido = await vencido.modulo.estadoDelDia("2026-12-30");
    expect(estadoVencido.proximo?.paso.id).toBe("paso-2");
    expect(estadoVencido.pasos.every((p) => p.estado === "sin registro")).toBe(true);
  });

  it("sin pendientes, 'Ahora toca' es null y el avance cuenta cumplidos", async () => {
    const { modulo, eventos } = crearDispositivo("2026-12-30T11:30:00.000Z", {
      pasos_dia: [
        pasoEnVentana({ id: "paso-1", evento_id: "ev-1" }),
        filaPasoDia({
          id: "paso-2",
          hora: "12:00",
          orden: 1,
          no_ocurrio_en: BASE,
          no_ocurrio_por: CONTEXTO.usuarioId,
        }),
      ],
    });
    eventos.push(filaEvento({ id: "ev-1", tipo: "toma", ocurrido_en: "2026-12-30T11:10:00.000Z" }));
    const estado = await modulo.estadoDelDia("2026-12-30");
    expect(estado.proximo).toBeNull();
    expect(estado.cumplidos).toBe(1);
    expect(estado.total).toBe(2);
  });
});

// --- Emparejamiento automático (criterio 6, D8) -----------------------------

describe("emparejamiento automático", () => {
  async function emparejar(
    inicio: string,
    evento: FilaEvento,
    pasos: FilaPasoDia[],
  ): Promise<Dispositivo> {
    const dispositivo = crearDispositivo(inicio, { pasos_dia: pasos });
    dispositivo.eventos.push(evento);
    await dispositivo.modulo.emparejarEvento(evento);
    return dispositivo;
  }

  it("enlaza cuando hay un único candidato dentro de la ventana", async () => {
    const { repositorio } = await emparejar(
      "2026-12-30T11:30:00.000Z",
      filaEvento({ id: "ev-1", tipo: "toma", ocurrido_en: "2026-12-30T11:10:00.000Z" }),
      [pasoEnVentana()],
    );
    expect(repositorio.filas().pasos_dia[0]!.evento_id).toBe("ev-1");
    expect(repositorio.encoladas()[0]).toMatchObject({
      tipo: "vincular_paso_dia",
      paso_dia_id: "paso-1",
      evento_id: "ev-1",
    });
  });

  it("la ventana es inclusiva en ±tolerancia; un minuto más, fuera", async () => {
    const antes = await emparejar(
      BASE,
      filaEvento({ id: "ev-1", tipo: "toma", ocurrido_en: "2026-12-30T10:00:00.000Z" }),
      [pasoEnVentana()],
    );
    expect(antes.repositorio.filas().pasos_dia[0]!.evento_id).toBe("ev-1");

    const despues = await emparejar(
      BASE,
      filaEvento({ id: "ev-2", tipo: "toma", ocurrido_en: "2026-12-30T12:00:00.000Z" }),
      [pasoEnVentana()],
    );
    expect(despues.repositorio.filas().pasos_dia[0]!.evento_id).toBe("ev-2");

    const fuera = await emparejar(
      BASE,
      filaEvento({ id: "ev-3", tipo: "toma", ocurrido_en: "2026-12-30T12:01:00.000Z" }),
      [pasoEnVentana()],
    );
    expect(fuera.repositorio.filas().pasos_dia[0]!.evento_id).toBeNull();
    expect(fuera.repositorio.encoladas()).toHaveLength(0);
  });

  it("con 0 candidatos no enlaza", async () => {
    const { repositorio } = await emparejar(
      BASE,
      filaEvento({ id: "ev-1", tipo: "toma", ocurrido_en: "2026-12-30T13:00:00.000Z" }),
      [pasoEnVentana()],
    );
    expect(repositorio.filas().pasos_dia[0]!.evento_id).toBeNull();
  });

  it("con 2 candidatos no elige ninguno", async () => {
    const { repositorio } = await emparejar(
      BASE,
      filaEvento({ id: "ev-1", tipo: "toma", ocurrido_en: "2026-12-30T11:10:00.000Z" }),
      [pasoEnVentana(), pasoEnVentana({ id: "paso-2", clave_origen: "plantilla-2" })],
    );
    expect(repositorio.filas().pasos_dia.every((p) => p.evento_id === null)).toBe(true);
  });

  it("D3: el subtipo esperado participa si está definido", async () => {
    const conSubtipo = {
      pasos_dia: [pasoEnVentana({ subtipo_esperado: "pecho" as const })],
    };
    // Subtipo distinto: no enlaza.
    const distinto = await emparejar(
      BASE,
      filaEvento({
        id: "ev-1",
        tipo: "toma",
        subtipo: "biberón",
        ocurrido_en: "2026-12-30T11:10:00.000Z",
      }),
      conSubtipo.pasos_dia,
    );
    expect(distinto.repositorio.filas().pasos_dia[0]!.evento_id).toBeNull();

    // Evento sin subtipo tampoco enlaza contra un esperado definido.
    const sinSubtipo = await emparejar(
      BASE,
      filaEvento({ id: "ev-2", tipo: "toma", ocurrido_en: "2026-12-30T11:10:00.000Z" }),
      conSubtipo.pasos_dia,
    );
    expect(sinSubtipo.repositorio.filas().pasos_dia[0]!.evento_id).toBeNull();

    // Coincide: enlaza.
    const igual = await emparejar(
      BASE,
      filaEvento({
        id: "ev-3",
        tipo: "toma",
        subtipo: "pecho",
        ocurrido_en: "2026-12-30T11:10:00.000Z",
      }),
      conSubtipo.pasos_dia,
    );
    expect(igual.repositorio.filas().pasos_dia[0]!.evento_id).toBe("ev-3");
  });

  it("no enlaza tipo distinto, otro día, otro hogar/bebé ni eventos anulados", async () => {
    const tipoDistinto = await emparejar(
      BASE,
      filaEvento({ id: "ev-1", tipo: "pañal", ocurrido_en: "2026-12-30T11:10:00.000Z" }),
      [pasoEnVentana()],
    );
    expect(tipoDistinto.repositorio.filas().pasos_dia[0]!.evento_id).toBeNull();

    // Mismo instante dentro de ±tolerancia, pero la fecha local del evento es
    // otra (medianoche): el filtro por fecha lo descarta.
    const otroDia = await emparejar(
      BASE,
      filaEvento({ id: "ev-2", tipo: "toma", ocurrido_en: "2027-01-01T03:00:00.000Z" }),
      [pasoEnVentana({ hora: "23:30" })],
    );
    expect(otroDia.repositorio.filas().pasos_dia[0]!.evento_id).toBeNull();

    const otroHogar = await emparejar(
      BASE,
      filaEvento({
        id: "ev-3",
        tipo: "toma",
        hogar_id: "hogar-otro",
        ocurrido_en: "2026-12-30T11:10:00.000Z",
      }),
      [pasoEnVentana()],
    );
    expect(otroHogar.repositorio.filas().pasos_dia[0]!.evento_id).toBeNull();

    const anulado = await emparejar(
      BASE,
      filaEvento({
        id: "ev-4",
        tipo: "toma",
        ocurrido_en: "2026-12-30T11:10:00.000Z",
        anulado_en: "2026-12-30T12:00:00.000Z",
        anulado_por: CONTEXTO.usuarioId,
      }),
      [pasoEnVentana()],
    );
    expect(anulado.repositorio.filas().pasos_dia[0]!.evento_id).toBeNull();
  });

  it("un paso ya marcado 'no ocurrió' no es candidato", async () => {
    const { repositorio } = await emparejar(
      BASE,
      filaEvento({ id: "ev-1", tipo: "toma", ocurrido_en: "2026-12-30T11:10:00.000Z" }),
      [pasoEnVentana({ no_ocurrio_en: BASE, no_ocurrio_por: CONTEXTO.usuarioId })],
    );
    expect(repositorio.filas().pasos_dia[0]!.evento_id).toBeNull();
  });

  it("un evento ya vinculado a un paso no se vuelve a emparejar", async () => {
    const { repositorio } = await emparejar(
      BASE,
      filaEvento({ id: "ev-1", tipo: "toma", ocurrido_en: "2026-12-30T11:10:00.000Z" }),
      [pasoEnVentana({ evento_id: "ev-1" })],
    );
    expect(repositorio.encoladas()).toHaveLength(0);
  });
});
// --- Desvincular y corrección (anular, deshacer, corregir) ------------------

describe("desvincular y corrección", () => {
  it("desvincularPorEvento limpia el vínculo y encola evento_id null", async () => {
    const { modulo, repositorio } = crearDispositivo(BASE, {
      pasos_dia: [pasoEnVentana({ evento_id: "ev-1" })],
    });
    await modulo.desvincularPorEvento("ev-1");
    expect(repositorio.filas().pasos_dia[0]!.evento_id).toBeNull();
    expect(repositorio.encoladas()[0]).toMatchObject({
      tipo: "vincular_paso_dia",
      paso_dia_id: "paso-1",
      evento_id: null,
    });
  });

  it("desvincular un evento sin paso vinculado no escribe", async () => {
    const { modulo, repositorio } = crearDispositivo(BASE, {
      pasos_dia: [pasoEnVentana()],
    });
    await modulo.desvincularPorEvento("ev-inexistente");
    expect(repositorio.encoladas()).toHaveLength(0);
  });

  it("corregir dentro de la tolerancia mantiene el vínculo", async () => {
    const { modulo, repositorio } = crearDispositivo(BASE, {
      pasos_dia: [pasoEnVentana({ evento_id: "ev-1" })],
    });
    // 11:30Z vs esperado 11:00Z: desvío de 30 min, dentro de ±60.
    const desvio = await modulo.reemparejarPorCorreccion(
      filaEvento({ id: "ev-1", tipo: "toma", ocurrido_en: "2026-12-30T11:10:00.000Z" }),
      new Date("2026-12-30T11:30:00.000Z"),
    );
    expect(desvio).toBeNull();
    expect(repositorio.filas().pasos_dia[0]!.evento_id).toBe("ev-1");
    expect(repositorio.encoladas()).toHaveLength(0);
  });

  it("corregir fuera de la tolerancia desvincula y devuelve el desvío con signo", async () => {
    const evento = filaEvento({ id: "ev-1", tipo: "toma", ocurrido_en: "2026-12-30T11:10:00.000Z" });

    // Borde inclusivo: 12:00Z es exactamente hora+tolerancia → dentro.
    const enBorde = crearDispositivo(BASE, { pasos_dia: [pasoEnVentana({ evento_id: "ev-1" })] });
    expect(await enBorde.modulo.reemparejarPorCorreccion(evento, new Date("2026-12-30T12:00:00.000Z"))).toBeNull();

    // Un minuto más: fuera → desvincula y devuelve +61 minutos.
    const fuera = crearDispositivo(BASE, { pasos_dia: [pasoEnVentana({ evento_id: "ev-1" })] });
    const desvio = await fuera.modulo.reemparejarPorCorreccion(
      evento,
      new Date("2026-12-30T12:01:00.000Z"),
    );
    expect(desvio).toBe(61);
    expect(fuera.repositorio.filas().pasos_dia[0]!.evento_id).toBeNull();

    // Un evento anterior a la hora esperada devuelve desvío negativo.
    const antes = crearDispositivo(BASE, { pasos_dia: [pasoEnVentana({ evento_id: "ev-1" })] });
    expect(
      await antes.modulo.reemparejarPorCorreccion(evento, new Date("2026-12-30T09:50:00.000Z")),
    ).toBe(-70);
  });

  it("corregir un evento sin paso vinculado no hace nada", async () => {
    const { modulo, repositorio } = crearDispositivo(BASE, {
      pasos_dia: [pasoEnVentana()],
    });
    expect(
      await modulo.reemparejarPorCorreccion(
        filaEvento({ id: "ev-1", tipo: "toma", ocurrido_en: BASE }),
        new Date("2026-12-30T13:00:00.000Z"),
      ),
    ).toBeNull();
    expect(repositorio.encoladas()).toHaveLength(0);
  });
});

// --- "No ocurrió" y deshacer (D7) -------------------------------------------

describe("no ocurrió y deshacer", () => {
  it("marcarNoOcurrio estampa la marca y el estado se deriva 'no ocurrió'", async () => {
    const { modulo, repositorio } = crearDispositivo("2026-12-30T11:30:00.000Z", {
      pasos_dia: [pasoEnVentana()],
    });
    await modulo.marcarNoOcurrio("paso-1");
    expect(repositorio.filas().pasos_dia[0]).toMatchObject({
      no_ocurrio_en: "2026-12-30T11:30:00.000Z",
      no_ocurrio_por: CONTEXTO.usuarioId,
    });
    expect(repositorio.encoladas()[0]).toMatchObject({
      tipo: "marcar_no_ocurrio",
      paso_dia_id: "paso-1",
      no_ocurrio_por: CONTEXTO.usuarioId,
    });
    const estado = await modulo.estadoDelDia("2026-12-30");
    expect(estado.pasos[0]!.estado).toBe("no ocurrió");
  });

  it("deshacer limpia la marca y el paso vuelve a su deriva por tiempo", async () => {
    const { modulo, repositorio } = crearDispositivo("2026-12-30T11:30:00.000Z", {
      pasos_dia: [pasoEnVentana()],
    });
    await modulo.marcarNoOcurrio("paso-1");
    await modulo.deshacerNoOcurrio("paso-1");
    expect(repositorio.filas().pasos_dia[0]).toMatchObject({
      no_ocurrio_en: null,
      no_ocurrio_por: null,
    });
    expect(repositorio.encoladas()[1]).toMatchObject({
      tipo: "marcar_no_ocurrio",
      no_ocurrio_en: null,
      no_ocurrio_por: null,
    });
    const estado = await modulo.estadoDelDia("2026-12-30");
    expect(estado.pasos[0]!.estado).toBe("esperando");
  });

  it("vincularManual limpia una marca previa: el hecho registrado manda", async () => {
    const { modulo, repositorio, eventos } = crearDispositivo("2026-12-30T11:30:00.000Z", {
      pasos_dia: [pasoEnVentana({ no_ocurrio_en: BASE, no_ocurrio_por: CONTEXTO.usuarioId })],
    });
    eventos.push(filaEvento({ id: "ev-1", tipo: "toma", ocurrido_en: "2026-12-30T11:10:00.000Z" }));
    await modulo.vincularManual("paso-1", "ev-1");
    expect(repositorio.filas().pasos_dia[0]).toMatchObject({
      evento_id: "ev-1",
      no_ocurrio_en: null,
      no_ocurrio_por: null,
    });
  });

  it("vincularManual evita los errores obvios", async () => {
    const { modulo, eventos } = crearDispositivo(BASE, {
      pasos_dia: [pasoEnVentana(), pasoEnVentana({ id: "paso-2", clave_origen: "plantilla-2" })],
    });
    await expect(modulo.vincularManual("paso-1", "ev-fantasma")).rejects.toThrow(/no existe/);

    eventos.push(
      filaEvento({
        id: "ev-anulado",
        tipo: "toma",
        ocurrido_en: BASE,
        anulado_en: BASE,
        anulado_por: CONTEXTO.usuarioId,
      }),
    );
    await expect(modulo.vincularManual("paso-1", "ev-anulado")).rejects.toThrow(/anulado/);

    eventos.push(
      filaEvento({
        id: "ev-otro-bebe",
        tipo: "toma",
        bebe_id: "bebe-otro",
        ocurrido_en: BASE,
      }),
    );
    await expect(modulo.vincularManual("paso-1", "ev-otro-bebe")).rejects.toThrow(/bebé/);

    eventos.push(filaEvento({ id: "ev-tomado", tipo: "toma", ocurrido_en: BASE }));
    await modulo.vincularManual("paso-2", "ev-tomado");
    await expect(modulo.vincularManual("paso-1", "ev-tomado")).rejects.toThrow(/otro paso/);
  });
});

// --- "Aplicar a este día" (D4) ------------------------------------------------

describe("aplicar a este día", () => {
  it("parchea los pasos sin vínculo ni marca e inserta los nuevos; asegura marcador", async () => {
    const sembrar = plantillaSemana();
    const { modulo, repositorio } = crearDispositivo("2026-12-30T11:00:00.000Z", {
      ...sembrar,
      pasos_dia: [
        // Ya vinculado: no se parchea.
        filaPasoDia({
          id: "paso-vinculado",
          clave_origen: "plantilla-toma",
          hora: "07:00",
          evento_id: "ev-1",
        }),
        // Sin vínculo ni marca: se parchea con la plantilla actual.
        filaPasoDia({ id: "paso-libre", clave_origen: "plantilla-panal", hora: "12:00" }),
      ],
    });
    // La plantilla cambia la hora del pañal a las 13:00.
    await modulo.actualizarPaso("plantilla-panal", { hora: "13:00" });
    await modulo.aplicarPlantillaAHoy("rutina-1");

    const pasos = repositorio.filas().pasos_dia;
    const vinculado = pasos.find((p) => p.id === "paso-vinculado");
    expect(vinculado).toMatchObject({ hora: "07:00", evento_id: "ev-1" });
    expect(pasos.find((p) => p.id === "paso-libre")).toMatchObject({ hora: "13:00" });
    expect(repositorio.filas().marcadores_dia).toHaveLength(1);
    const mutacion = repositorio.encoladas().at(-1);
    expect(mutacion).toMatchObject({
      tipo: "aplicar_plantilla_a_dia",
      hogar_id: CONTEXTO.hogarId,
      bebe_id: CONTEXTO.bebeId,
      fecha: "2026-12-30",
    });
  });

  it("nunca elimina pasos de plantillas borradas ni toca los marcados", async () => {
    const sembrar = plantillaSemana();
    const { modulo, repositorio } = crearDispositivo("2026-12-30T11:00:00.000Z", {
      ...sembrar,
      pasos_dia: [
        // Paso de una plantilla borrada: sobrevive intacto.
        filaPasoDia({ id: "paso-huerfano", clave_origen: "plantilla-borrada", hora: "06:00" }),
        // Marcado "no ocurrió": no se parchea.
        filaPasoDia({
          id: "paso-marcado",
          clave_origen: "plantilla-toma",
          hora: "07:15",
          no_ocurrio_en: BASE,
          no_ocurrio_por: CONTEXTO.usuarioId,
        }),
      ],
    });
    await modulo.aplicarPlantillaAHoy("rutina-1");
    const pasos = repositorio.filas().pasos_dia;
    expect(pasos.find((p) => p.id === "paso-huerfano")).toMatchObject({ hora: "06:00" });
    expect(pasos.find((p) => p.id === "paso-marcado")).toMatchObject({
      hora: "07:15",
      no_ocurrio_en: BASE,
    });
  });
});

// --- Lecturas para la pantalla ------------------------------------------------

describe("plantillas y diaAbierto (lecturas para la pantalla)", () => {
  it("plantillas devuelve solo las activas y los pasos ordenados", async () => {
    const { modulo, repositorio } = crearDispositivo(BASE, {
      rutinas: [
        filaRutina({ id: "rutina-1", nombre: "Semana" }),
        filaRutina({ id: "rutina-2", nombre: "Finde", dias_semana: [6, 7] }),
        filaRutina({ id: "rutina-muerta", nombre: "Muerta", eliminado_en: BASE }),
      ],
      pasos_plantilla: [
        filaPasoPlantilla({ id: "paso-b", rutina_id: "rutina-1", hora: "12:30", orden: 1 }),
        filaPasoPlantilla({ id: "paso-a", rutina_id: "rutina-1", hora: "08:00", orden: 0 }),
        filaPasoPlantilla({
          id: "paso-muerto",
          rutina_id: "rutina-muerta",
          eliminado_en: BASE,
        }),
      ],
    });
    const { rutinas, pasos } = await modulo.plantillas();
    expect(rutinas.map((r) => r.id)).toEqual(["rutina-1", "rutina-2"]);
    expect(pasos.map((p) => p.id)).toEqual(["paso-a", "paso-b"]);
    // La lectura no escribe filas ni mutaciones.
    expect(repositorio.filas().rutinas).toHaveLength(3);
    expect(repositorio.encoladas()).toHaveLength(0);
  });

  it("diaAbierto es falso hasta que la fecha se materializa", async () => {
    const { modulo } = crearDispositivo(BASE, plantillaSemana());
    expect(await modulo.diaAbierto("2026-12-30")).toBe(false);
    await modulo.materializarFecha("2026-12-30");
    expect(await modulo.diaAbierto("2026-12-30")).toBe(true);
    expect(await modulo.diaAbierto("2026-12-31")).toBe(false);
  });

  it("diaAbierto rechaza una fecha inválida", async () => {
    const { modulo } = crearDispositivo(BASE);
    await expect(modulo.diaAbierto("30-12-2026")).rejects.toThrow(ErrorRutina);
  });
});

// --- Observadores -------------------------------------------------------------

describe("observarCambios", () => {
  it("notifica tras escribir y deja de hacerlo al desuscribirse", async () => {
    const { modulo } = crearDispositivo(BASE);
    let avisos = 0;
    const cancelar = modulo.observarCambios(() => avisos++);
    await modulo.crearRutina("Semana", [1, 2, 3, 4, 5]);
    expect(avisos).toBe(1);
    cancelar();
    await modulo.crearRutina("Finde", [6, 7]);
    expect(avisos).toBe(1);
  });
});