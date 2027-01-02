import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type {
  FilaEvento,
  FilaPasoDia,
  FilaPasoPlantilla,
  FilaRutina,
  Mutacion,
} from "../../src/platform/servidor";
import { admin, crearCuenta, pedidoAlta, servidorReal, vaciarServidor } from "./entorno";

const propio = pedidoAlta();
let anaId: string;
let extrano: SupabaseClient;

const SELLO = "2027-01-04T12:00:00.000Z";

/** PostgREST devuelve los timestamptz como `+00:00`; comparamos en ISO canónico. */
function iso(valor: string) {
  return new Date(valor).toISOString();
}

/** Una fila de rutina completa para armar mutaciones `crear_rutina`. */
function rutina(parcial: Partial<FilaRutina> & Pick<FilaRutina, "id">): FilaRutina {
  return {
    hogar_id: propio.hogarId,
    bebe_id: propio.bebeId,
    nombre: null,
    dias_semana: [1, 2, 3, 4, 5],
    creado_en: SELLO,
    actualizado_en: SELLO,
    secuencia: 0,
    eliminado_en: null,
    eliminado_por: null,
    ...parcial,
  };
}

/** Un paso de plantilla completo para armar mutaciones. */
function paso(rutinaId: string, parcial: Partial<FilaPasoPlantilla> & Pick<FilaPasoPlantilla, "id">): FilaPasoPlantilla {
  return {
    rutina_id: rutinaId,
    hogar_id: propio.hogarId,
    bebe_id: propio.bebeId,
    tipo: "toma",
    subtipo_esperado: "pecho",
    hora: "08:30",
    duracion_min: null,
    etiqueta: null,
    orden: 0,
    tolerancia_min: 60,
    avisar: false,
    creado_en: SELLO,
    actualizado_en: SELLO,
    secuencia: 0,
    eliminado_en: null,
    eliminado_por: null,
    ...parcial,
  };
}

/** Un paso del día materializado para armar mutaciones. */
function pasoDia(
  fecha: string,
  parcial: Partial<FilaPasoDia> & Pick<FilaPasoDia, "id" | "clave_origen">,
): FilaPasoDia {
  return {
    hogar_id: propio.hogarId,
    bebe_id: propio.bebeId,
    fecha,
    tipo: "toma",
    subtipo_esperado: "pecho",
    hora: "08:30",
    duracion_min: null,
    etiqueta: null,
    orden: 0,
    tolerancia_min: 60,
    avisar: false,
    evento_id: null,
    no_ocurrio_en: null,
    no_ocurrio_por: null,
    creado_en: SELLO,
    actualizado_en: SELLO,
    secuencia: 0,
    ...parcial,
  };
}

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

async function borrarDatosRutina() {
  // Orden de dependencias: pasos_dia referencia eventos (set null) y los
  // demás tablas de rutina se limpian antes de los eventos.
  for (const tabla of ["pasos_dia", "marcadores_dia", "pasos_plantilla", "rutinas", "eventos"]) {
    const { error } = await admin.from(tabla).delete().not("hogar_id", "is", null);
    if (error) throw error;
  }
}

beforeAll(async () => {
  await vaciarServidor();
  const servidor = servidorReal();
  await servidor.darDeAlta(propio);
  await servidor.ingresar(propio);
  anaId = (await servidor.sesionActual())!.usuarioId;
  extrano = (await crearCuenta("extrano@example.com")).cliente!;
}, 60_000);
beforeEach(borrarDatosRutina);
afterAll(vaciarServidor);

describe("push_eventos — rutinas y pasos de plantilla", () => {
  it("crear_rutina acepta la plantilla y devuelve la fila canónica", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const plantilla = rutina({ id: crypto.randomUUID(), nombre: "Semana", dias_semana: [1, 3, 5] });

    const [resultado] = await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "crear_rutina", hogar_id: propio.hogarId, rutina: plantilla },
    ]);
    expect(resultado!.estado).toBe("aceptada");
    expect(resultado!.rutinas![0]!.id).toBe(plantilla.id);
    expect(resultado!.rutinas![0]!.nombre).toBe("Semana");
    expect(resultado!.rutinas![0]!.dias_semana).toEqual([1, 3, 5]);
    expect(resultado!.rutinas![0]!.secuencia).toBeGreaterThan(0);
  });

  it("rechaza días solapados para el mismo bebé", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "crear_rutina",
        hogar_id: propio.hogarId,
        rutina: rutina({ id: crypto.randomUUID(), dias_semana: [1, 2, 3] }),
      },
    ]);

    const solapada: Mutacion = {
      id: crypto.randomUUID(),
      tipo: "crear_rutina",
      hogar_id: propio.hogarId,
      rutina: rutina({ id: crypto.randomUUID(), dias_semana: [3, 4] }),
    };
    const [resultado] = await servidor.pushEventos([solapada]);
    expect(resultado!.estado).toBe("rechazada");
    expect(resultado!.motivo).toBe("dias_solapados");
  });

  it("el solapamiento no aplica a otro bebé del mismo hogar", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const otroBebeId = crypto.randomUUID();
    const { error } = await admin.from("bebes").insert({
      id: otroBebeId,
      hogar_id: propio.hogarId,
      nombre: "Tomi",
      fecha_nacimiento: "2026-10-05",
    });
    expect(error).toBeNull();

    await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "crear_rutina",
        hogar_id: propio.hogarId,
        rutina: rutina({ id: crypto.randomUUID(), dias_semana: [1, 2, 3] }),
      },
    ]);
    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "crear_rutina",
        hogar_id: propio.hogarId,
        rutina: rutina({ id: crypto.randomUUID(), bebe_id: otroBebeId, dias_semana: [1, 2, 3] }),
      },
    ]);
    expect(resultado!.estado).toBe("aceptada");
  });

  it("rechaza una rutina con días inválidos", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    for (const dias of [[], [0], [8], [1, 1]]) {
      const [resultado] = await servidor.pushEventos([
        {
          id: crypto.randomUUID(),
          tipo: "crear_rutina",
          hogar_id: propio.hogarId,
          rutina: rutina({ id: crypto.randomUUID(), dias_semana: dias }),
        },
      ]);
      expect(resultado!.estado).toBe("rechazada");
      expect(resultado!.motivo).toBe("rutina_invalida");
    }
  });

  it("crear_paso_plantilla normaliza la hora a HH:MM", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const plantilla = rutina({ id: crypto.randomUUID() });
    await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "crear_rutina", hogar_id: propio.hogarId, rutina: plantilla },
    ]);

    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "crear_paso_plantilla",
        hogar_id: propio.hogarId,
        paso: paso(plantilla.id, { id: crypto.randomUUID(), hora: "08:30:00" }),
      },
    ]);
    expect(resultado!.estado).toBe("aceptada");
    expect(resultado!.pasos_plantilla![0]!.hora).toBe("08:30");
  });

  it("crear_paso_plantilla rechaza un paso de otro bebé que la rutina", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const plantilla = rutina({ id: crypto.randomUUID() });
    await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "crear_rutina", hogar_id: propio.hogarId, rutina: plantilla },
    ]);

    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "crear_paso_plantilla",
        hogar_id: propio.hogarId,
        paso: paso(plantilla.id, { id: crypto.randomUUID(), bebe_id: crypto.randomUUID() }),
      },
    ]);
    expect(resultado!.estado).toBe("rechazada");
    expect(resultado!.motivo).toBe("rutina_inexistente");
  });

  it("crear_paso_plantilla acepta un paso sin subtipo esperado (D3: null = basta el tipo)", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const plantilla = rutina({ id: crypto.randomUUID() });
    await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "crear_rutina", hogar_id: propio.hogarId, rutina: plantilla },
    ]);

    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "crear_paso_plantilla",
        hogar_id: propio.hogarId,
        paso: paso(plantilla.id, { id: crypto.randomUUID(), subtipo_esperado: null }),
      },
    ]);
    expect(resultado!.estado).toBe("aceptada");
    expect(resultado!.pasos_plantilla![0]!.subtipo_esperado).toBeNull();
  });

  it("crear_paso_plantilla rechaza un subtipo que no corresponde al tipo", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const plantilla = rutina({ id: crypto.randomUUID() });
    await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "crear_rutina", hogar_id: propio.hogarId, rutina: plantilla },
    ]);

    const [otroBebe] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "crear_paso_plantilla",
        hogar_id: propio.hogarId,
        paso: paso(plantilla.id, { id: crypto.randomUUID(), tipo: "nota", subtipo_esperado: "pecho" }),
      },
    ]);
    expect(otroBebe!.estado).toBe("rechazada");
    expect(otroBebe!.motivo).toBe("paso_invalido");

    const [tomaMala] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "crear_paso_plantilla",
        hogar_id: propio.hogarId,
        paso: paso(plantilla.id, {
          id: crypto.randomUUID(),
          tipo: "toma",
          subtipo_esperado: "medicación",
        }),
      },
    ]);
    expect(tomaMala!.estado).toBe("rechazada");
    expect(tomaMala!.motivo).toBe("paso_invalido");
  });

  it("actualizar_paso_plantilla parchea solo los campos presentes", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const plantilla = rutina({ id: crypto.randomUUID() });
    const pasoId = crypto.randomUUID();
    await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "crear_rutina", hogar_id: propio.hogarId, rutina: plantilla },
      {
        id: crypto.randomUUID(),
        tipo: "crear_paso_plantilla",
        hogar_id: propio.hogarId,
        paso: paso(plantilla.id, { id: pasoId, hora: "08:30", duracion_min: 20 }),
      },
    ]);

    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "actualizar_paso_plantilla",
        hogar_id: propio.hogarId,
        paso_id: pasoId,
        hora: "09:15",
        duracion_min: null,
        etiqueta: "Desayuno",
      },
    ]);
    expect(resultado!.estado).toBe("aceptada");
    const actualizado = resultado!.pasos_plantilla![0]!;
    expect(actualizado.hora).toBe("09:15");
    expect(actualizado.duracion_min).toBeNull();
    expect(actualizado.etiqueta).toBe("Desayuno");
    // Sin tocar: tipo, subtipo y tolerancia quedan como estaban.
    expect(actualizado.tipo).toBe("toma");
    expect(actualizado.subtipo_esperado).toBe("pecho");
    expect(actualizado.tolerancia_min).toBe(60);
  });

  it("eliminar_paso_plantilla deja tombstone", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const plantilla = rutina({ id: crypto.randomUUID() });
    const pasoId = crypto.randomUUID();
    await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "crear_rutina", hogar_id: propio.hogarId, rutina: plantilla },
      {
        id: crypto.randomUUID(),
        tipo: "crear_paso_plantilla",
        hogar_id: propio.hogarId,
        paso: paso(plantilla.id, { id: pasoId }),
      },
    ]);

    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "eliminar_paso_plantilla",
        hogar_id: propio.hogarId,
        paso_id: pasoId,
        eliminado_en: SELLO,
        eliminado_por: anaId,
      },
    ]);
    expect(resultado!.estado).toBe("aceptada");
    expect(iso(resultado!.pasos_plantilla![0]!.eliminado_en!)).toBe(SELLO);
    // El tombstone viaja en el pull incremental.
    const pulled = await servidor.pullEventos(0);
    expect(
      pulled.pasos_plantilla.some((p) => p.id === pasoId && iso(p.eliminado_en!) === SELLO),
    ).toBe(true);
  });
});

describe("push_eventos — materialización, vínculos y marcas", () => {
  async function materializarUnDia() {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const plantilla = rutina({ id: crypto.randomUUID() });
    const pasoId = crypto.randomUUID();
    await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "crear_rutina", hogar_id: propio.hogarId, rutina: plantilla },
      {
        id: crypto.randomUUID(),
        tipo: "crear_paso_plantilla",
        hogar_id: propio.hogarId,
        paso: paso(plantilla.id, { id: pasoId }),
      },
    ]);
    const pasoDelDia = pasoDia("2027-01-04", { id: crypto.randomUUID(), clave_origen: pasoId });
    const mutacion: Mutacion = {
      id: crypto.randomUUID(),
      tipo: "materializar_dia",
      hogar_id: propio.hogarId,
      bebe_id: propio.bebeId,
      fecha: "2027-01-04",
      pasos: [pasoDelDia],
    };
    return { servidor, plantilla, pasoId, pasoDelDia, mutacion };
  }

  it("materializar_dia es idempotente por clave lógica", async () => {
    const { servidor, mutacion } = await materializarUnDia();
    const primera = await servidor.pushEventos([mutacion]);
    expect(primera[0]!.estado).toBe("aceptada");
    expect(primera[0]!.pasos_dia).toHaveLength(1);
    expect(primera[0]!.marcadores_dia).toHaveLength(1);

    const segunda = await servidor.pushEventos([mutacion]);
    expect(segunda[0]!.estado).toBe("aceptada");
    expect(segunda[0]!.pasos_dia![0]!.id).toBe(primera[0]!.pasos_dia![0]!.id);

    const { count } = await admin
      .from("pasos_dia")
      .select("id", { count: "exact", head: true })
      .eq("hogar_id", propio.hogarId);
    expect(count).toBe(1);
    const { count: marcadores } = await admin
      .from("marcadores_dia")
      .select("hogar_id", { count: "exact", head: true })
      .eq("hogar_id", propio.hogarId);
    expect(marcadores).toBe(1);
  });

  it("materializar_dia no reescribe pasos ya materializados", async () => {
    const { servidor, mutacion } = await materializarUnDia();
    await servidor.pushEventos([mutacion]);

    // Un segundo materializado con otro snapshot (hora distinta) no pisa.
    const reintentado: Mutacion = {
      ...mutacion,
      id: crypto.randomUUID(),
      pasos: [
        { ...mutacion.pasos[0]!, hora: "10:00", etiqueta: "Cambiado" },
      ],
    };
    const [resultado] = await servidor.pushEventos([reintentado]);
    expect(resultado!.estado).toBe("aceptada");
    expect(resultado!.pasos_dia![0]!.hora).toBe("08:30");
    expect(resultado!.pasos_dia![0]!.etiqueta).toBeNull();
  });

  it("materializar_dia sin pasos crea el marcador", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "materializar_dia",
        hogar_id: propio.hogarId,
        bebe_id: propio.bebeId,
        fecha: "2027-01-04",
        pasos: [],
      },
    ]);
    expect(resultado!.estado).toBe("aceptada");
    expect(resultado!.marcadores_dia).toHaveLength(1);
    expect(resultado!.pasos_dia).toHaveLength(0);
  });

  it("vincular_paso_dia vincula el evento y limpia la marca previa", async () => {
    const { servidor, pasoDelDia, mutacion } = await materializarUnDia();
    await servidor.pushEventos([mutacion]);
    const toma = evento({
      id: crypto.randomUUID(),
      tipo: "toma",
      subtipo: "pecho",
      ocurrido_en: "2027-01-04T11:30:00.000Z",
      datos: { lado: "izq" },
    });
    const [creado] = await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "crear_evento", hogar_id: propio.hogarId, evento: toma },
    ]);
    expect(creado!.estado).toBe("aceptada");
    await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "marcar_no_ocurrio",
        hogar_id: propio.hogarId,
        paso_dia_id: pasoDelDia.id,
        no_ocurrio_en: "2027-01-04T11:00:00.000Z",
        no_ocurrio_por: anaId,
      },
    ]);

    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "vincular_paso_dia",
        hogar_id: propio.hogarId,
        paso_dia_id: pasoDelDia.id,
        evento_id: toma.id,
      },
    ]);
    expect(resultado!.estado).toBe("aceptada");
    expect(resultado!.pasos_dia![0]!.evento_id).toBe(toma.id);
    expect(resultado!.pasos_dia![0]!.no_ocurrio_en).toBeNull();
  });

  it("vincular rechaza un evento ya vinculado a otro paso", async () => {
    const { servidor, pasoDelDia, mutacion } = await materializarUnDia();
    await servidor.pushEventos([mutacion]);
    const otroPasoId = crypto.randomUUID();
    await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "materializar_dia",
        hogar_id: propio.hogarId,
        bebe_id: propio.bebeId,
        fecha: "2027-01-04",
        pasos: [pasoDia("2027-01-04", { id: otroPasoId, clave_origen: crypto.randomUUID() })],
      },
    ]);
    const toma = evento({
      id: crypto.randomUUID(),
      tipo: "toma",
      subtipo: "pecho",
      ocurrido_en: "2027-01-04T11:30:00.000Z",
      datos: { lado: "izq" },
    });
    await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "crear_evento", hogar_id: propio.hogarId, evento: toma },
    ]);
    await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "vincular_paso_dia",
        hogar_id: propio.hogarId,
        paso_dia_id: pasoDelDia.id,
        evento_id: toma.id,
      },
    ]);

    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "vincular_paso_dia",
        hogar_id: propio.hogarId,
        paso_dia_id: otroPasoId,
        evento_id: toma.id,
      },
    ]);
    expect(resultado!.estado).toBe("rechazada");
    expect(resultado!.motivo).toBe("evento_ya_vinculado");
  });

  it("vincular rechaza un evento anulado", async () => {
    const { servidor, pasoDelDia, mutacion } = await materializarUnDia();
    await servidor.pushEventos([mutacion]);
    const toma = evento({
      id: crypto.randomUUID(),
      tipo: "toma",
      subtipo: "pecho",
      ocurrido_en: "2027-01-04T11:30:00.000Z",
      datos: { lado: "izq" },
    });
    await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "crear_evento", hogar_id: propio.hogarId, evento: toma },
      {
        id: crypto.randomUUID(),
        tipo: "anular_evento",
        hogar_id: propio.hogarId,
        evento_id: toma.id,
        anulado_en: "2027-01-04T12:00:00.000Z",
        anulado_por: anaId,
      },
    ]);

    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "vincular_paso_dia",
        hogar_id: propio.hogarId,
        paso_dia_id: pasoDelDia.id,
        evento_id: toma.id,
      },
    ]);
    expect(resultado!.estado).toBe("rechazada");
    expect(resultado!.motivo).toBe("evento_invalido");
  });

  it("desvincular deja el paso sin evento", async () => {
    const { servidor, pasoDelDia, mutacion } = await materializarUnDia();
    await servidor.pushEventos([mutacion]);
    const toma = evento({
      id: crypto.randomUUID(),
      tipo: "toma",
      subtipo: "pecho",
      ocurrido_en: "2027-01-04T11:30:00.000Z",
      datos: { lado: "izq" },
    });
    await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "crear_evento", hogar_id: propio.hogarId, evento: toma },
      {
        id: crypto.randomUUID(),
        tipo: "vincular_paso_dia",
        hogar_id: propio.hogarId,
        paso_dia_id: pasoDelDia.id,
        evento_id: toma.id,
      },
      {
        id: crypto.randomUUID(),
        tipo: "anular_evento",
        hogar_id: propio.hogarId,
        evento_id: toma.id,
        anulado_en: "2027-01-04T12:00:00.000Z",
        anulado_por: anaId,
      },
      // Desvincular explícito (lo que hace el puente al anular).
      {
        id: crypto.randomUUID(),
        tipo: "vincular_paso_dia",
        hogar_id: propio.hogarId,
        paso_dia_id: pasoDelDia.id,
        evento_id: null,
      },
    ]);

    const pulled = await servidor.pullEventos(0);
    const paso = pulled.pasos_dia.find((p) => p.id === pasoDelDia.id)!;
    expect(paso.evento_id).toBeNull();
  });

  it("marcar_no_ocurrio marca y el deshacer limpia", async () => {
    const { servidor, pasoDelDia, mutacion } = await materializarUnDia();
    await servidor.pushEventos([mutacion]);

    await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "marcar_no_ocurrio",
        hogar_id: propio.hogarId,
        paso_dia_id: pasoDelDia.id,
        no_ocurrio_en: "2027-01-04T11:00:00.000Z",
        no_ocurrio_por: anaId,
      },
    ]);
    let pulled = await servidor.pullEventos(0);
    expect(iso(pulled.pasos_dia.find((p) => p.id === pasoDelDia.id)!.no_ocurrio_en!)).toBe(
      "2027-01-04T11:00:00.000Z",
    );

    // Deshacer: la marca se limpia (D7).
    await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "marcar_no_ocurrio",
        hogar_id: propio.hogarId,
        paso_dia_id: pasoDelDia.id,
        no_ocurrio_en: null,
        no_ocurrio_por: null,
      },
    ]);
    pulled = await servidor.pullEventos(0);
    expect(pulled.pasos_dia.find((p) => p.id === pasoDelDia.id)!.no_ocurrio_en).toBeNull();
  });

  it("aplicar_plantilla_a_dia parchea sin evento ni marca y no toca lo demás", async () => {
    const { servidor, pasoDelDia, mutacion } = await materializarUnDia();
    await servidor.pushEventos([mutacion]);

    // Otro paso del mismo día: uno queda vinculado y otro con marca.
    const vinculado = pasoDia("2027-01-04", { id: crypto.randomUUID(), clave_origen: crypto.randomUUID() });
    const marcado = pasoDia("2027-01-04", { id: crypto.randomUUID(), clave_origen: crypto.randomUUID() });
    await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "materializar_dia",
        hogar_id: propio.hogarId,
        bebe_id: propio.bebeId,
        fecha: "2027-01-04",
        pasos: [vinculado, marcado],
      },
    ]);
    const toma = evento({
      id: crypto.randomUUID(),
      tipo: "toma",
      subtipo: "pecho",
      ocurrido_en: "2027-01-04T11:30:00.000Z",
      datos: { lado: "izq" },
    });
    await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "crear_evento", hogar_id: propio.hogarId, evento: toma },
      {
        id: crypto.randomUUID(),
        tipo: "vincular_paso_dia",
        hogar_id: propio.hogarId,
        paso_dia_id: vinculado.id,
        evento_id: toma.id,
      },
      {
        id: crypto.randomUUID(),
        tipo: "marcar_no_ocurrio",
        hogar_id: propio.hogarId,
        paso_dia_id: marcado.id,
        no_ocurrio_en: "2027-01-04T11:00:00.000Z",
        no_ocurrio_por: anaId,
      },
    ]);

    // "Aplicar a este día" trae los tres con otra hora y etiqueta.
    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "aplicar_plantilla_a_dia",
        hogar_id: propio.hogarId,
        bebe_id: propio.bebeId,
        fecha: "2027-01-04",
        pasos: [
          { ...pasoDelDia, hora: "09:00", etiqueta: "Nueva" },
          { ...vinculado, hora: "09:00", etiqueta: "Nueva" },
          { ...marcado, hora: "09:00", etiqueta: "Nueva" },
        ],
      },
    ]);
    expect(resultado!.estado).toBe("aceptada");
    expect(resultado!.marcadores_dia).toHaveLength(1);
    const porId = new Map(resultado!.pasos_dia!.map((p) => [p.id, p]));
    // El paso libre se parchea.
    expect(porId.get(pasoDelDia.id)!.hora).toBe("09:00");
    expect(porId.get(pasoDelDia.id)!.etiqueta).toBe("Nueva");
    // El vinculado conserva evento y hora vieja.
    expect(porId.get(vinculado.id)!.hora).toBe("08:30");
    expect(porId.get(vinculado.id)!.evento_id).toBe(toma.id);
    // El marcado conserva su marca y hora vieja.
    expect(porId.get(marcado.id)!.hora).toBe("08:30");
    expect(iso(porId.get(marcado.id)!.no_ocurrio_en!)).toBe("2027-01-04T11:00:00.000Z");
  });

  it("rechaza mutaciones de un hogar del que no se es miembro", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const [resultado] = await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "crear_rutina",
        hogar_id: crypto.randomUUID(),
        rutina: rutina({ id: crypto.randomUUID(), hogar_id: crypto.randomUUID() }),
      },
    ]);
    expect(resultado!.estado).toBe("rechazada");
    expect(resultado!.motivo).toBe("sin_permisos");
  });
});

describe("pull_eventos — secciones de rutina", () => {
  it("el pull inicial devuelve las cinco secciones con versión 3", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const plantilla = rutina({ id: crypto.randomUUID() });
    const pasoId = crypto.randomUUID();
    await servidor.pushEventos([
      { id: crypto.randomUUID(), tipo: "crear_rutina", hogar_id: propio.hogarId, rutina: plantilla },
      {
        id: crypto.randomUUID(),
        tipo: "crear_paso_plantilla",
        hogar_id: propio.hogarId,
        paso: paso(plantilla.id, { id: pasoId }),
      },
      {
        id: crypto.randomUUID(),
        tipo: "materializar_dia",
        hogar_id: propio.hogarId,
        bebe_id: propio.bebeId,
        fecha: "2027-01-04",
        pasos: [pasoDia("2027-01-04", { id: crypto.randomUUID(), clave_origen: pasoId })],
      },
    ]);

    const pulled = await servidor.pullEventos(0);
    expect(pulled.version_esquema).toBe(3);
    expect(pulled.rutinas).toHaveLength(1);
    expect(pulled.pasos_plantilla).toHaveLength(1);
    expect(pulled.pasos_plantilla[0]!.hora).toBe("08:30");
    expect(pulled.marcadores_dia).toHaveLength(1);
    expect(pulled.pasos_dia).toHaveLength(1);
    expect(pulled.pasos_dia[0]!.clave_origen).toBe(pasoId);
    expect(pulled.cursor).toBeGreaterThan(0);
  });

  it("el pull incremental entrega una rutina nueva creada después", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    const otroBebeId = crypto.randomUUID();
    const { error } = await admin.from("bebes").insert({
      id: otroBebeId,
      hogar_id: propio.hogarId,
      nombre: "Tomi",
      fecha_nacimiento: "2026-10-05",
    });
    expect(error).toBeNull();

    const primero = await servidor.pullEventos(0);
    expect(primero.rutinas).toHaveLength(0);
    await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "crear_rutina",
        hogar_id: propio.hogarId,
        rutina: rutina({ id: crypto.randomUUID(), bebe_id: otroBebeId, dias_semana: [6, 7] }),
      },
    ]);
    const despues = await servidor.pullEventos(primero.cursor);
    expect(despues.rutinas).toHaveLength(1);
    expect(despues.eventos).toHaveLength(0);
    expect(despues.cursor).toBeGreaterThan(primero.cursor);
  });

  it("un usuario ajeno no ve rutinas ajenas", async () => {
    const servidor = servidorReal();
    await servidor.ingresar(propio);
    await servidor.pushEventos([
      {
        id: crypto.randomUUID(),
        tipo: "crear_rutina",
        hogar_id: propio.hogarId,
        rutina: rutina({ id: crypto.randomUUID() }),
      },
    ]);

    const { data, error } = await extrano.from("rutinas").select("id");
    expect(error).toBeNull();
    expect(data).toHaveLength(0);
  });
});