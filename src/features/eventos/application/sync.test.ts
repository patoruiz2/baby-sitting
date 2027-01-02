// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { generarUuid } from "../../../platform/ids";
import { BaseLocal } from "../../../platform/base-local";
import type { Servidor } from "../../../platform/servidor";
import { crearServidorFalso } from "../../../platform/servidor-falso";
import { crearMotorSincronizacion } from "../../../platform/sincronizacion";
import { crearModuloEventos } from "./eventos";
import { crearRepositorioEventosDexie } from "../data/repositorio-eventos-dexie";
import { crearModuloHogar, crearRepositorioHogarDexie } from "../../hogar";

const alta = {
  email: "ana@example.com",
  contrasena: "una-clave-larga",
  nombreCuidador: "Ana",
  nombreBebe: "Luli",
  fechaNacimiento: "2026-10-05",
  zonaHoraria: "America/Argentina/Buenos_Aires",
};

const TOMA_PECHO = { subtipo: "pecho", lado: "izq" } as const;

let contadorBases = 0;

/** Un dispositivo completo: réplica Dexie, hogar fundado, eventos y motor de sync. */
async function crearDispositivo(servidor: Servidor, ahora = "2026-12-30T14:00:00Z") {
  const base = new BaseLocal(`prueba-${++contadorBases}`);
  const reloj = { ahora: () => new Date(ahora) };
  const hogar = crearModuloHogar({
    repositorio: crearRepositorioHogarDexie(base),
    servidor,
    reloj,
    generarId: generarUuid,
    zonaHorariaDispositivo: "America/Argentina/Buenos_Aires",
  });
  const hogarAbierto = await hogar.fundarHogar(alta);
  const eventos = crearModuloEventos({
    repositorio: crearRepositorioEventosDexie(base),
    reloj,
    generarId: generarUuid,
  });
  const motor = crearMotorSincronizacion({ base, servidor, reloj });
  return { base, servidor, hogar, hogarAbierto, eventos, motor };
}

/** Un dispositivo que ingresa con una cuenta ya fundada (segundo teléfono). */
async function crearSegundoDispositivo(servidor: Servidor, ahora = "2026-12-30T14:00:00Z") {
  const base = new BaseLocal(`prueba-${++contadorBases}`);
  const reloj = { ahora: () => new Date(ahora) };
  const hogar = crearModuloHogar({
    repositorio: crearRepositorioHogarDexie(base),
    servidor,
    reloj,
    generarId: generarUuid,
    zonaHorariaDispositivo: "America/Argentina/Buenos_Aires",
  });
  const hogarAbierto = await hogar.ingresar(alta);
  const eventos = crearModuloEventos({
    repositorio: crearRepositorioEventosDexie(base),
    reloj,
    generarId: generarUuid,
  });
  const motor = crearMotorSincronizacion({ base, servidor, reloj });
  return { base, servidor, hogar, hogarAbierto, eventos, motor };
}

describe("outbox offline", () => {
  it("registrar sin red guarda local y encola la intención", async () => {
    const servidor = crearServidorFalso();
    const { base, eventos, motor } = await crearDispositivo(servidor.conectar());
    servidor.desconectar();

    const { evento } = await eventos.registrarToma(TOMA_PECHO);

    const fila = await base.eventos.get(evento.id);
    expect(fila?.ocurrido_en).toBe("2026-12-30T14:00:00.000Z");
    expect(fila?.secuencia).toBe(0); // provisional hasta que el servidor la acepte
    const outbox = await base.outbox.toArray();
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ estado: "pendiente", intentos: 0 });
    expect(outbox[0]!.mutacion).toMatchObject({ tipo: "crear_evento" });
    expect(outbox[0]!.fecha).toBe("2026-12-30T14:00:00.000Z");

    // El fallo de red no se propaga: el sync informa el estado y sigue.
    await motor.sincronizar();
    expect(motor.estado().error).toBe("sin-conexion");
    expect(motor.estado().pendientes).toBe(1);
    expect((await base.outbox.toArray())[0]).toMatchObject({
      estado: "pendiente",
      intentos: 1,
    });
    // La vista local no se bloquea: el evento sigue visible.
    expect((await eventos.estadoHoy()).eventosHoy).toHaveLength(1);
  });

  it("al recuperar la conexión la intención viaja y la fila canónica reemplaza a la provisional", async () => {
    const servidor = crearServidorFalso();
    const { base, eventos, motor } = await crearDispositivo(servidor.conectar());
    servidor.desconectar();

    const { evento } = await eventos.registrarToma(TOMA_PECHO);
    await motor.sincronizar(); // sin red: queda pendiente

    servidor.reconectar();
    await motor.sincronizar();

    expect(await base.outbox.toArray()).toHaveLength(0);
    const canonicala = await base.eventos.get(evento.id);
    expect(canonicala?.secuencia).toBeGreaterThan(0);
    expect(motor.estado().error).toBeNull();
    expect(motor.estado().pendientes).toBe(0);
  });

  it("un rechazo definitivo queda marcado con su motivo", async () => {
    const servidor = crearServidorFalso();
    const { base, motor } = await crearDispositivo(servidor.conectar());
    // Una intención para un hogar inexistente: el servidor la rechaza.
    await base.outbox.put({
      id: "mutacion-falsa",
      mutacion: {
        id: "mutacion-falsa",
        tipo: "anular_evento",
        hogar_id: "hogar-inexistente",
        evento_id: "evento-inexistente",
        anulado_en: "2026-12-30T14:00:00.000Z",
        anulado_por: "ana-1",
      },
      estado: "pendiente",
      intentos: 0,
      fecha: "2026-12-30T14:00:00.000Z",
    });

    await motor.sincronizar();

    const fila = await base.outbox.get("mutacion-falsa");
    expect(fila).toMatchObject({ estado: "rechazada" });
    expect(fila?.motivo).toBeTruthy();
  });
});

describe("idempotencia de sincronización", () => {
  it("reintentar la misma mutación devuelve el evento sin duplicarlo", async () => {
    const servidor = crearServidorFalso();
    const { base, servidor: conexion, eventos, motor } = await crearDispositivo(
      servidor.conectar(),
    );
    const { evento } = await eventos.registrarToma(TOMA_PECHO);

    // La misma mutación enviada dos veces antes del primer sync del motor.
    const [fila] = await base.outbox.toArray();
    const mutaciones = [fila!.mutacion];
    await conexion.pushEventos(mutaciones);
    await conexion.pushEventos(mutaciones);

    const pull = await conexion.pullEventos(0);
    expect(pull.eventos.filter((e) => e.id === evento.id)).toHaveLength(1);

    // El motor converge igual: una sola fila local y el outbox vacío.
    await motor.sincronizar();
    expect(await base.eventos.toArray()).toHaveLength(1);
    expect(await base.outbox.toArray()).toHaveLength(0);
  });
});

describe("convergencia entre teléfonos", () => {
  it("los eventos de un teléfono llegan al otro sin duplicarse", async () => {
    const servidor = crearServidorFalso();
    const ana = await crearDispositivo(servidor.conectar());
    const otro = await crearSegundoDispositivo(servidor.conectar());

    const { evento } = await ana.eventos.registrarToma(TOMA_PECHO);
    await ana.motor.sincronizar();
    await otro.motor.sincronizar();

    const estadoOtro = await otro.eventos.estadoHoy();
    expect(estadoOtro.eventosHoy.map((e) => e.id)).toEqual([evento.id]);

    // El segundo también registra: ambos convergen con los dos eventos.
    await otro.eventos.registrarPanal({ contenido: "pis" });
    await otro.motor.sincronizar();
    await ana.motor.sincronizar();

    expect((await ana.eventos.estadoHoy()).eventosHoy).toHaveLength(2);
    expect((await otro.eventos.estadoHoy()).eventosHoy).toHaveLength(2);
    const filasAna = await ana.base.eventos.toArray();
    expect(filasAna).toHaveLength(2);
  });

  it("las anulaciones convergen como tombstones", async () => {
    const servidor = crearServidorFalso();
    const ana = await crearDispositivo(servidor.conectar());
    const otro = await crearSegundoDispositivo(servidor.conectar());

    const registro = await ana.eventos.registrarToma(TOMA_PECHO);
    await ana.motor.sincronizar();
    await otro.motor.sincronizar(); // el otro ya vio la toma
    expect((await otro.eventos.estadoHoy()).eventosHoy).toHaveLength(1);

    await ana.eventos.deshacer(registro);
    await ana.motor.sincronizar();
    await otro.motor.sincronizar();

    expect((await otro.eventos.estadoHoy()).eventosHoy).toHaveLength(0);
    const fila = await otro.base.eventos.get(registro.evento.id);
    expect(fila?.anulado_en).not.toBeNull(); // tombstone, no borrado físico
  });

  it("iniciar un sueño con otro abierto cierra el anterior con fin estimado", async () => {
    const servidor = crearServidorFalso();
    // Dos teléfonos que aún no sincronizaron: cada uno cree que no hay sueño.
    const ana = await crearDispositivo(servidor.conectar(), "2026-12-30T14:00:00Z");
    const otro = await crearSegundoDispositivo(servidor.conectar(), "2026-12-30T14:30:00Z");

    const suenoAna = await ana.eventos.alternarSueno(); // abre 14:00
    const suenoOtro = await otro.eventos.alternarSueno(); // abre 14:30
    await ana.motor.sincronizar(); // S1 viaja primero: no había abierto en el servidor
    await otro.motor.sincronizar(); // S2 viaja y el servidor cierra S1 con fin estimado

    // Otro jaló el cierre compuesto en su mismo sync (push y pull).
    const filaOtro = await otro.base.eventos.get(suenoAna.evento.id);
    expect(filaOtro?.termina_en).toBe(suenoOtro.evento.ocurrido_en);
    expect(filaOtro?.datos).toMatchObject({ fin_estimado: true });

    await ana.motor.sincronizar(); // Ana jala el cierre compuesto
    const filaAna = await ana.base.eventos.get(suenoAna.evento.id);
    expect(filaAna?.termina_en).toBe("2026-12-30T14:30:00.000Z");
    expect(filaAna?.datos).toMatchObject({ fin_estimado: true });
  });
});

describe("última mutación en llegar gana (LWW por secuencia del servidor)", () => {
  it("con relojes invertidos gana la corrección que llega última, no la de hora mayor", async () => {
    const servidor = crearServidorFalso();
    // Ana a las 14:00; el otro teléfono con el reloj dos horas atrás (skew).
    const ana = await crearDispositivo(servidor.conectar(), "2026-12-30T14:00:00Z");
    const otro = await crearSegundoDispositivo(servidor.conectar(), "2026-12-30T12:00:00Z");

    const { evento } = await ana.eventos.registrarSalud({
      subtipo: "temperatura",
      valor_c: 37.5,
    });
    await ana.motor.sincronizar();
    await otro.motor.sincronizar(); // ambos tienen la fila base

    servidor.desconectar();
    // Ana corrige con su reloj (14:00)...
    await ana.eventos.corregirEvento(evento.id, { datos: { valor_c: 38.2 } as never });
    // ...y el otro corrige con un reloj dos horas atrás (12:00).
    await otro.eventos.corregirEvento(evento.id, { datos: { valor_c: 36.9 } as never });
    servidor.reconectar();

    // Ana sube primero: su corrección se aplica (secuencia N).
    await ana.motor.sincronizar();
    // El otro sube después: la suya se aplica encima y gana (secuencia N+1),
    // aunque su editado_en (12:00) sea anterior al de Ana (14:00).
    await otro.motor.sincronizar();
    // Ana jala de nuevo: adopta la fila canónica del servidor.
    await ana.motor.sincronizar();

    const filaAna = await ana.base.eventos.get(evento.id);
    const filaOtro = await otro.base.eventos.get(evento.id);
    expect(filaAna!.datos).toEqual({ valor_c: 36.9 });
    expect(filaOtro!.datos).toEqual({ valor_c: 36.9 });
    // La marca de auditoría es la hora del dispositivo que ganó por llegada,
    // aunque sea la más temprana: editado_en nunca se usa para ordenar.
    expect(filaAna!.editado_en).toBe("2026-12-30T12:00:00.000Z");
    expect(filaAna!.secuencia).toBeGreaterThan(0);
    expect(filaAna!.secuencia).toBe(filaOtro!.secuencia); // convergieron
  });

  it("la anulación gana: una corrección offline que llega después se rechaza", async () => {
    const servidor = crearServidorFalso();
    const ana = await crearDispositivo(servidor.conectar());
    const otro = await crearSegundoDispositivo(servidor.conectar());

    const { evento } = await ana.eventos.registrarToma(TOMA_PECHO);
    await ana.motor.sincronizar();
    await otro.motor.sincronizar();

    servidor.desconectar();
    await ana.eventos.corregirEvento(evento.id, { nota: "corregida offline" });
    await otro.eventos.anularEvento(evento.id);
    servidor.reconectar();

    // El otro sube primero: la anulación se aplica (tombstone).
    await otro.motor.sincronizar();
    // Ana sube después: su corrección llega a una fila anulada y se rechaza;
    // el pull de ese mismo sync le trae el tombstone y pisa su versión local.
    await ana.motor.sincronizar();

    const rechazada = (await ana.base.outbox.toArray()).find(
      (f) => f.mutacion.tipo === "corregir_evento",
    );
    expect(rechazada).toMatchObject({ estado: "rechazada" });

    const fila = await ana.base.eventos.get(evento.id);
    expect(fila?.anulado_en).not.toBeNull(); // anulación final, tombstone
    expect(fila?.nota).toBeNull(); // la corrección offline no sobrevive
  });
});