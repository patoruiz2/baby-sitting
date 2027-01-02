import type { GenerarId } from "../../../platform/ids";
import type { Reloj } from "../../../platform/reloj";
import type {
  EstadoPaso,
  FilaEvento,
  FilaMarcadorDia,
  FilaPasoDia,
  FilaPasoPlantilla,
  FilaRutina,
  Mutacion,
  SubtipoEvento,
  ToleranciaRutina,
  TipoEvento,
} from "../../../platform/servidor";
import { fechaHoraAInstante, momentoLocal } from "../../../shared/lib/tiempo";
import type {
  ContextoRutina,
  FilasRutina,
  RepositorioRutina,
} from "../data/repositorio-rutina";
import {
  ErrorRutina,
  diaISO,
  validarCamposPaso,
  validarDias,
  validarFechaLocal,
  validarNombre,
  validarSinSolaparse,
} from "./validacion";

/** Campos de un paso de plantilla (alta o edición). */
export interface CamposPaso {
  tipo: TipoEvento;
  subtipo_esperado?: SubtipoEvento;
  /** Reloj de pared local `HH:MM` (D6). */
  hora: string;
  duracion_min?: number | null;
  etiqueta?: string | null;
  orden?: number;
  tolerancia_min?: ToleranciaRutina;
  avisar?: boolean;
}

/** Parche de un paso de plantilla: solo los campos presentes. */
export interface ParchePaso {
  tipo?: TipoEvento;
  subtipo_esperado?: SubtipoEvento;
  hora?: string;
  duracion_min?: number | null;
  etiqueta?: string | null;
  orden?: number;
  tolerancia_min?: ToleranciaRutina;
  avisar?: boolean;
}

/** Paso del día con su estado derivado (D5) y sus instantes calculados. */
export interface PasoDiaConEstado {
  paso: FilaPasoDia;
  estado: EstadoPaso;
  /** Instante real del paso: fecha + hora local + zona del hogar. */
  instante: Date;
  /** Fin de la ventana: instante + tolerancia. */
  limite: Date;
}

export interface EstadoDelDia {
  fecha: string;
  /** Pasos ordenados por `orden` de la plantilla. */
  pasos: PasoDiaConEstado[];
  /** "Ahora toca": el próximo paso pendiente; null si no queda ninguno. */
  proximo: PasoDiaConEstado | null;
  cumplidos: number;
  total: number;
}

/** Lectura de eventos de la réplica: el emparejamiento nunca escribe eventos. */
export interface LectorEventos {
  listar(): Promise<FilaEvento[]>;
}

export interface DependenciasRutina {
  repositorio: RepositorioRutina;
  reloj: Reloj;
  generarId: GenerarId;
  eventos: LectorEventos;
  /** Tras una escritura local: se dispara el sync sin bloquear la UI. */
  alEscribir?: () => void;
}

const MINUTO_MS = 60_000;

/**
 * Desvío (en minutos, con signo) entre el instante esperado de un paso y la
 * hora real de un evento. Positivo: el evento llegó después de la hora esperada.
 */
export function desvioEnMinutos(instanteEsperado: Date, evento: FilaEvento): number {
  return Math.round((new Date(evento.ocurrido_en).getTime() - instanteEsperado.getTime()) / MINUTO_MS);
}

export function crearModuloRutina(deps: DependenciasRutina) {
  const { repositorio, reloj, generarId } = deps;
  const observadores = new Set<() => void>();

  // La materialización perezosa de un día (materializarFecha) lee «día abierto»
  // y recién después escribe el marcador; dos corridas concurrentes que pidan
  // el mismo día (el doble montaje de StrictMode en desarrollo, o dos
  // suscripciones que abran la fecha a la vez) leen ambas «cerrado» y duplican
  // los pasos del día. Serializamos por fecha: la segunda corrida espera a la
  // primera y, al re-leer, ya encuentra el marcador abierto.
  const materializaciones = new Map<string, Promise<EstadoDelDia>>();

  const notificar = () => {
    for (const fn of observadores) fn();
  };

  function ahora(): Date {
    return reloj.ahora();
  }

  async function contextoObligatorio(): Promise<ContextoRutina> {
    const contexto = await repositorio.contexto();
    if (!contexto) throw new Error("No hay un hogar abierto en este dispositivo.");
    return contexto;
  }

  async function escribirYNotificar(filas: FilasRutina, mutaciones: Mutacion[]) {
    await repositorio.escribir(filas, mutaciones, reloj.ahora().toISOString());
    notificar();
    deps.alEscribir?.();
  }

  /** Snapshot de un paso de plantilla como paso del día (D6: la hora viaja tal cual). */
  function snapshot(
    plantilla: FilaPasoPlantilla,
    contexto: ContextoRutina,
    fecha: string,
  ): FilaPasoDia {
    const iso = reloj.ahora().toISOString();
    return {
      id: generarId(),
      hogar_id: contexto.hogarId,
      bebe_id: contexto.bebeId,
      fecha,
      clave_origen: plantilla.id,
      tipo: plantilla.tipo,
      subtipo_esperado: plantilla.subtipo_esperado,
      hora: plantilla.hora,
      duracion_min: plantilla.duracion_min,
      etiqueta: plantilla.etiqueta,
      orden: plantilla.orden,
      tolerancia_min: plantilla.tolerancia_min,
      avisar: plantilla.avisar,
      evento_id: null,
      no_ocurrio_en: null,
      no_ocurrio_por: null,
      creado_en: iso,
      actualizado_en: iso,
      // Provisional: el servidor fija la secuencia al aceptarla.
      secuencia: 0,
    };
  }

  function instanteDe(paso: FilaPasoDia, zonaHoraria: string): Date {
    return fechaHoraAInstante(paso.fecha, paso.hora, zonaHoraria);
  }

  /** Estado derivado de un paso (D5): no hay columna, se deriva en lectura.
   *  El hecho registrado (evento no anulado) manda sobre la marca manual. */
  function estadoDe(
    paso: FilaPasoDia,
    eventos: FilaEvento[],
    instanteActual: Date,
    zonaHoraria: string,
  ): EstadoPaso {
    if (paso.evento_id !== null) {
      const evento = eventos.find((e) => e.id === paso.evento_id);
      if (evento && evento.anulado_en === null) return "cumplido";
    }
    if (paso.no_ocurrio_en !== null) return "no ocurrió";
    const limite = instanteDe(paso, zonaHoraria).getTime() + paso.tolerancia_min * MINUTO_MS;
    // Borde: exactamente en hora+tolerancia ya es "sin registro".
    return instanteActual.getTime() < limite ? "esperando" : "sin registro";
  }

  // --- Plantillas ---------------------------------------------------------

  async function crearRutina(nombre: string | null, dias: number[]): Promise<FilaRutina> {
    const contexto = await contextoObligatorio();
    const limpio = nombre?.trim() ?? "";
    validarNombre(limpio === "" ? null : limpio);
    validarDias(dias);
    validarSinSolaparse(contexto.bebeId, dias, await repositorio.rutinas());
    const iso = reloj.ahora().toISOString();
    const fila: FilaRutina = {
      id: generarId(),
      hogar_id: contexto.hogarId,
      bebe_id: contexto.bebeId,
      nombre: limpio === "" ? null : limpio,
      dias_semana: [...dias].sort((a, b) => a - b),
      creado_en: iso,
      actualizado_en: iso,
      secuencia: 0,
      eliminado_en: null,
      eliminado_por: null,
    };
    await escribirYNotificar(
      { rutinas: [fila] },
      [{ id: generarId(), tipo: "crear_rutina", hogar_id: contexto.hogarId, rutina: fila }],
    );
    return fila;
  }

  async function actualizarRutina(
    rutinaId: string,
    nombre: string | null,
    dias: number[],
  ): Promise<void> {
    const contexto = await contextoObligatorio();
    const limpio = nombre?.trim() ?? "";
    validarNombre(limpio === "" ? null : limpio);
    validarDias(dias);
    const rutinas = await repositorio.rutinas();
    const rutina = rutinas.find(
      (r) => r.id === rutinaId && r.hogar_id === contexto.hogarId && r.eliminado_en === null,
    );
    if (!rutina) {
      throw new ErrorRutina("rutina-inexistente", "La rutina ya no existe en este dispositivo.");
    }
    validarSinSolaparse(contexto.bebeId, dias, rutinas, rutinaId);
    const iso = reloj.ahora().toISOString();
    const actualizada: FilaRutina = {
      ...rutina,
      nombre: limpio === "" ? null : limpio,
      dias_semana: [...dias].sort((a, b) => a - b),
      actualizado_en: iso,
    };
    await escribirYNotificar(
      { rutinas: [actualizada] },
      [
        {
          id: generarId(),
          tipo: "actualizar_rutina",
          hogar_id: contexto.hogarId,
          rutina_id: rutinaId,
          nombre: actualizada.nombre,
          dias_semana: actualizada.dias_semana,
        },
      ],
    );
  }

  /** Borrado lógico: los días ya materializados no se tocan (la spec lo manda). */
  async function eliminarRutina(rutinaId: string): Promise<void> {
    const [contexto, rutinas] = await Promise.all([contextoObligatorio(), repositorio.rutinas()]);
    const rutina = rutinas.find(
      (r) => r.id === rutinaId && r.hogar_id === contexto.hogarId && r.eliminado_en === null,
    );
    if (!rutina) {
      throw new ErrorRutina("rutina-inexistente", "La rutina ya no existe en este dispositivo.");
    }
    const iso = reloj.ahora().toISOString();
    await escribirYNotificar(
      {
        rutinas: [
          { ...rutina, eliminado_en: iso, eliminado_por: contexto.usuarioId, actualizado_en: iso },
        ],
      },
      [
        {
          id: generarId(),
          tipo: "eliminar_rutina",
          hogar_id: contexto.hogarId,
          rutina_id: rutinaId,
          eliminado_en: iso,
          eliminado_por: contexto.usuarioId,
        },
      ],
    );
  }

  async function obtenerRutina(rutinaId: string): Promise<ContextoRutina> {
    const contexto = await contextoObligatorio();
    const rutina = (await repositorio.rutinas()).find(
      (r) =>
        r.id === rutinaId &&
        r.hogar_id === contexto.hogarId &&
        r.bebe_id === contexto.bebeId &&
        r.eliminado_en === null,
    );
    if (!rutina) {
      throw new ErrorRutina("rutina-inexistente", "La rutina ya no existe en este dispositivo.");
    }
    return contexto;
  }

  async function crearPaso(rutinaId: string, campos: CamposPaso): Promise<FilaPasoPlantilla> {
    const contexto = await obtenerRutina(rutinaId);
    const completo = {
      tipo: campos.tipo,
      subtipo_esperado: campos.subtipo_esperado ?? null,
      hora: campos.hora,
      duracion_min: campos.duracion_min ?? null,
      etiqueta: campos.etiqueta ?? null,
      orden: campos.orden ?? 0,
      tolerancia_min: campos.tolerancia_min ?? (60 as ToleranciaRutina),
    };
    validarCamposPaso(completo);
    const iso = reloj.ahora().toISOString();
    const fila: FilaPasoPlantilla = {
      id: generarId(),
      rutina_id: rutinaId,
      hogar_id: contexto.hogarId,
      bebe_id: contexto.bebeId,
      tipo: completo.tipo,
      subtipo_esperado: completo.subtipo_esperado,
      hora: completo.hora,
      duracion_min: completo.duracion_min,
      etiqueta: completo.etiqueta,
      orden: completo.orden,
      tolerancia_min: completo.tolerancia_min,
      avisar: campos.avisar ?? false,
      creado_en: iso,
      actualizado_en: iso,
      secuencia: 0,
      eliminado_en: null,
      eliminado_por: null,
    };
    await escribirYNotificar(
      { pasos_plantilla: [fila] },
      [
        {
          id: generarId(),
          tipo: "crear_paso_plantilla",
          hogar_id: contexto.hogarId,
          paso: fila,
        },
      ],
    );
    return fila;
  }

  async function actualizarPaso(pasoId: string, parche: ParchePaso): Promise<void> {
    const [contexto, pasos] = await Promise.all([contextoObligatorio(), repositorio.pasosPlantilla()]);
    const paso = pasos.find(
      (p) => p.id === pasoId && p.hogar_id === contexto.hogarId && p.eliminado_en === null,
    );
    if (!paso) {
      throw new ErrorRutina("paso-invalido", "El paso ya no existe en este dispositivo.");
    }
    // El parche se fusiona sobre la fila actual y se valida completo.
    const fusionado = {
      tipo: parche.tipo ?? paso.tipo,
      subtipo_esperado:
        parche.subtipo_esperado !== undefined ? parche.subtipo_esperado : paso.subtipo_esperado,
      hora: parche.hora ?? paso.hora,
      duracion_min: parche.duracion_min !== undefined ? parche.duracion_min : paso.duracion_min,
      etiqueta: parche.etiqueta !== undefined ? parche.etiqueta : paso.etiqueta,
      orden: parche.orden ?? paso.orden,
      tolerancia_min: parche.tolerancia_min ?? paso.tolerancia_min,
    };
    validarCamposPaso(fusionado);
    const iso = reloj.ahora().toISOString();
    const actualizado: FilaPasoPlantilla = {
      ...paso,
      tipo: fusionado.tipo,
      subtipo_esperado: fusionado.subtipo_esperado,
      hora: fusionado.hora,
      duracion_min: fusionado.duracion_min,
      etiqueta: fusionado.etiqueta,
      orden: fusionado.orden,
      tolerancia_min: fusionado.tolerancia_min,
      avisar: parche.avisar ?? paso.avisar,
      actualizado_en: iso,
    };
    await escribirYNotificar(
      { pasos_plantilla: [actualizado] },
      [
        {
          id: generarId(),
          tipo: "actualizar_paso_plantilla",
          hogar_id: contexto.hogarId,
          paso_id: pasoId,
          ...(parche.tipo !== undefined ? { tipo_evento: parche.tipo } : {}),
          ...(parche.subtipo_esperado !== undefined
            ? { subtipo_esperado: parche.subtipo_esperado }
            : {}),
          ...(parche.hora !== undefined ? { hora: parche.hora } : {}),
          ...(parche.duracion_min !== undefined ? { duracion_min: parche.duracion_min } : {}),
          ...(parche.etiqueta !== undefined ? { etiqueta: parche.etiqueta } : {}),
          ...(parche.orden !== undefined ? { orden: parche.orden } : {}),
          ...(parche.tolerancia_min !== undefined ? { tolerancia_min: parche.tolerancia_min } : {}),
          ...(parche.avisar !== undefined ? { avisar: parche.avisar } : {}),
        },
      ],
    );
  }

  /** Borrado lógico del paso: las fechas ya materializadas conservan su snapshot. */
  async function eliminarPaso(pasoId: string): Promise<void> {
    const [contexto, pasos] = await Promise.all([contextoObligatorio(), repositorio.pasosPlantilla()]);
    const paso = pasos.find(
      (p) => p.id === pasoId && p.hogar_id === contexto.hogarId && p.eliminado_en === null,
    );
    if (!paso) {
      throw new ErrorRutina("paso-invalido", "El paso ya no existe en este dispositivo.");
    }
    const iso = reloj.ahora().toISOString();
    await escribirYNotificar(
      {
        pasos_plantilla: [
          { ...paso, eliminado_en: iso, eliminado_por: contexto.usuarioId, actualizado_en: iso },
        ],
      },
      [
        {
          id: generarId(),
          tipo: "eliminar_paso_plantilla",
          hogar_id: contexto.hogarId,
          paso_id: pasoId,
          eliminado_en: iso,
          eliminado_por: contexto.usuarioId,
        },
      ],
    );
  }

  /**
   * Lectura para la pantalla: rutinas activas del bebé y sus pasos de
   * plantilla. Excluye las borradas lógicamente; los pasos van ordenados por
   * `orden` y, a igualdad, por hora.
   */
  async function plantillas(): Promise<{ rutinas: FilaRutina[]; pasos: FilaPasoPlantilla[] }> {
    const contexto = await repositorio.contexto();
    if (!contexto) return { rutinas: [], pasos: [] };
    const esDelBebe = (f: { hogar_id: string; bebe_id: string }) =>
      f.hogar_id === contexto.hogarId && f.bebe_id === contexto.bebeId;
    const [rutinas, pasos] = await Promise.all([
      repositorio.rutinas(),
      repositorio.pasosPlantilla(),
    ]);
    return {
      rutinas: rutinas
        .filter((r) => esDelBebe(r) && r.eliminado_en === null)
        .sort((a, b) => a.creado_en.localeCompare(b.creado_en)),
      pasos: pasos
        .filter((p) => esDelBebe(p) && p.eliminado_en === null)
        .sort((a, b) => a.orden - b.orden || a.hora.localeCompare(b.hora)),
    };
  }

  /** ¿La fecha ya está abierta (existe marcador de día)? Lo usa la oferta
   *  "Aplicar a este día": solo se ofrece si el día ya tiene pasos. */
  async function diaAbierto(fecha: string): Promise<boolean> {
    const contexto = await repositorio.contexto();
    if (!contexto) return false;
    validarFechaLocal(fecha);
    const marcadores = await repositorio.marcadores();
    return marcadores.some(
      (m) => m.hogar_id === contexto.hogarId && m.bebe_id === contexto.bebeId && m.fecha === fecha,
    );
  }

  // --- Días ---------------------------------------------------------------

  /**
   * Materialización perezosa al abrir una fecha: si el día pertenece a una
   * rutina del bebé y aún no hay marcador, crea marcador + pasos del día con
   * snapshot (una transacción: filas + mutación `materializar_dia`). Es
   * idempotente: un día abierto no se reescribe aunque cambie la plantilla.
   * Después empareja los eventos existentes de ese día (D8-b).
   *
   * Serializada por fecha (ver `materializaciones`): dos corridas concurrentes
   * del mismo día —p.ej. el doble montaje de StrictMode en desarrollo— no la
   * materializan dos veces. La segunda espera a la primera y luego ve el
   * marcador ya abierto, así los pasos del día se crean una sola vez.
   */
  async function materializarFecha(fecha: string): Promise<EstadoDelDia> {
    validarFechaLocal(fecha);
    const enCurso = materializaciones.get(fecha);
    if (enCurso) return enCurso;
    const corrida = materializarFechaInterna(fecha);
    materializaciones.set(fecha, corrida);
    try {
      return await corrida;
    } finally {
      if (materializaciones.get(fecha) === corrida) materializaciones.delete(fecha);
    }
  }

  async function materializarFechaInterna(fecha: string): Promise<EstadoDelDia> {
    const contexto = await contextoObligatorio();
    validarFechaLocal(fecha);
    const [marcadores, rutinas, pasosPlantilla] = await Promise.all([
      repositorio.marcadores(),
      repositorio.rutinas(),
      repositorio.pasosPlantilla(),
    ]);
    const abierto = marcadores.some(
      (m) => m.hogar_id === contexto.hogarId && m.bebe_id === contexto.bebeId && m.fecha === fecha,
    );
    if (!abierto) {
      const dia = diaISO(fecha);
      const rutinasDelDia = rutinas.filter(
        (r) =>
          r.hogar_id === contexto.hogarId &&
          r.bebe_id === contexto.bebeId &&
          r.eliminado_en === null &&
          r.dias_semana.includes(dia),
      );
      if (rutinasDelDia.length > 0) {
        const pasos = pasosPlantilla
          .filter(
            (p) =>
              p.hogar_id === contexto.hogarId &&
              p.bebe_id === contexto.bebeId &&
              p.eliminado_en === null &&
              rutinasDelDia.some((r) => r.id === p.rutina_id),
          )
          .sort((a, b) => a.orden - b.orden)
          .map((p) => snapshot(p, contexto, fecha));
        const iso = reloj.ahora().toISOString();
        const marcador: FilaMarcadorDia = {
          hogar_id: contexto.hogarId,
          bebe_id: contexto.bebeId,
          fecha,
          creado_en: iso,
          actualizado_en: iso,
          secuencia: 0,
        };
        await escribirYNotificar(
          { marcadores_dia: [marcador], pasos_dia: pasos },
          [
            {
              id: generarId(),
              tipo: "materializar_dia",
              hogar_id: contexto.hogarId,
              bebe_id: contexto.bebeId,
              fecha,
              pasos,
            },
          ],
        );
      }
    }
    await emparejarEventosDelDia(fecha);
    return estadoDelDia(fecha);
  }

  /** Estado del día con los estados derivados (D5), "Ahora toca" y avance. */
  async function estadoDelDia(fecha: string): Promise<EstadoDelDia> {
    const vacio: EstadoDelDia = { fecha, pasos: [], proximo: null, cumplidos: 0, total: 0 };
    const contexto = await repositorio.contexto();
    if (!contexto) return vacio;
    validarFechaLocal(fecha);
    const [pasos, eventos] = await Promise.all([repositorio.pasosDia(), deps.eventos.listar()]);
    const delDia = pasos
      .filter(
        (p) => p.hogar_id === contexto.hogarId && p.bebe_id === contexto.bebeId && p.fecha === fecha,
      )
      .sort((a, b) => a.orden - b.orden || a.hora.localeCompare(b.hora));
    const instanteActual = reloj.ahora();
    const conEstado: PasoDiaConEstado[] = delDia.map((paso) => {
      const instante = instanteDe(paso, contexto.zonaHoraria);
      return {
        paso,
        estado: estadoDe(paso, eventos, instanteActual, contexto.zonaHoraria),
        instante,
        limite: new Date(instante.getTime() + paso.tolerancia_min * MINUTO_MS),
      };
    });
    const pendientes = conEstado
      .filter((x) => x.estado === "esperando" || x.estado === "sin registro")
      .sort((a, b) => a.instante.getTime() - b.instante.getTime());
    let proximo: PasoDiaConEstado | null = null;
    if (pendientes.length > 0) {
      const esperando = pendientes.find((x) => x.estado === "esperando");
      // El pendiente de hora más cercana; si todos vencieron, el más reciente.
      proximo = esperando ?? pendientes[pendientes.length - 1]!;
    }
    return {
      fecha,
      pasos: conEstado,
      proximo,
      cumplidos: conEstado.filter((x) => x.estado === "cumplido").length,
      total: conEstado.length,
    };
  }

  /**
   * "Aplicar a este día" (D4): parchea los pasos de hoy sin evento vinculado
   * ni marca con los campos actuales de la plantilla e inserta con snapshot
   * los pasos nuevos. Nunca elimina pasos de plantillas borradas y asegura el
   * marcador del día aunque el lote no trajera pasos nuevos.
   */
  async function aplicarPlantillaAHoy(rutinaId: string): Promise<void> {
    const contexto = await obtenerRutina(rutinaId);
    const fecha = momentoLocal(reloj.ahora(), contexto.zonaHoraria).fecha;
    const [plantilla, pasos, marcadores] = await Promise.all([
      repositorio.pasosPlantilla(),
      repositorio.pasosDia(),
      repositorio.marcadores(),
    ]);
    const deRutina = plantilla
      .filter(
        (p) =>
          p.rutina_id === rutinaId &&
          p.hogar_id === contexto.hogarId &&
          p.bebe_id === contexto.bebeId &&
          p.eliminado_en === null,
      )
      .sort((a, b) => a.orden - b.orden);
    const iso = reloj.ahora().toISOString();
    const filasPasos: FilaPasoDia[] = [];
    for (const p of deRutina) {
      const existente = pasos.find(
        (x) =>
          x.hogar_id === contexto.hogarId &&
          x.bebe_id === contexto.bebeId &&
          x.fecha === fecha &&
          x.clave_origen === p.id,
      );
      if (existente) {
        // Solo se parchean los pasos sin evento vinculado ni marca (D4).
        if (existente.evento_id !== null || existente.no_ocurrio_en !== null) continue;
        filasPasos.push({
          ...existente,
          tipo: p.tipo,
          subtipo_esperado: p.subtipo_esperado,
          hora: p.hora,
          duracion_min: p.duracion_min,
          etiqueta: p.etiqueta,
          orden: p.orden,
          tolerancia_min: p.tolerancia_min,
          avisar: p.avisar,
          actualizado_en: iso,
        });
        continue;
      }
      filasPasos.push(snapshot(p, contexto, fecha));
    }
    const filas: FilasRutina = { pasos_dia: filasPasos };
    const yaAbierto = marcadores.some(
      (m) => m.hogar_id === contexto.hogarId && m.bebe_id === contexto.bebeId && m.fecha === fecha,
    );
    if (!yaAbierto) {
      filas.marcadores_dia = [
        {
          hogar_id: contexto.hogarId,
          bebe_id: contexto.bebeId,
          fecha,
          creado_en: iso,
          actualizado_en: iso,
          secuencia: 0,
        },
      ];
    }
    await escribirYNotificar(filas, [
      {
        id: generarId(),
        tipo: "aplicar_plantilla_a_dia",
        hogar_id: contexto.hogarId,
        bebe_id: contexto.bebeId,
        fecha,
        pasos: filasPasos,
      },
    ]);
  }

  // --- Acciones sobre el paso del día -------------------------------------

  /** "No ocurrió" manual (D7): acción directa, reversible con deshacer. */
  async function marcarNoOcurrio(pasoId: string): Promise<void> {
    const contexto = await contextoObligatorio();
    const paso = (await repositorio.pasosDia()).find(
      (p) => p.id === pasoId && p.hogar_id === contexto.hogarId,
    );
    if (!paso) throw new Error("El paso del día ya no existe en este dispositivo.");
    const iso = reloj.ahora().toISOString();
    await escribirYNotificar(
      {
        pasos_dia: [
          {
            ...paso,
            no_ocurrio_en: iso,
            no_ocurrio_por: contexto.usuarioId,
            actualizado_en: iso,
          },
        ],
      },
      [
        {
          id: generarId(),
          tipo: "marcar_no_ocurrio",
          hogar_id: contexto.hogarId,
          paso_dia_id: pasoId,
          no_ocurrio_en: iso,
          no_ocurrio_por: contexto.usuarioId,
        },
      ],
    );
  }

  /** Deshacer de "No ocurrió": limpia la marca (D7). */
  async function deshacerNoOcurrio(pasoId: string): Promise<void> {
    const contexto = await contextoObligatorio();
    const paso = (await repositorio.pasosDia()).find(
      (p) => p.id === pasoId && p.hogar_id === contexto.hogarId,
    );
    if (!paso) throw new Error("El paso del día ya no existe en este dispositivo.");
    const iso = reloj.ahora().toISOString();
    await escribirYNotificar(
      {
        pasos_dia: [
          { ...paso, no_ocurrio_en: null, no_ocurrio_por: null, actualizado_en: iso },
        ],
      },
      [
        {
          id: generarId(),
          tipo: "marcar_no_ocurrio",
          hogar_id: contexto.hogarId,
          paso_dia_id: pasoId,
          no_ocurrio_en: null,
          no_ocurrio_por: null,
        },
      ],
    );
  }

  /**
   * Vinculación manual desde la alerta "Sin registro": la feature eventos
   * crea el evento con la hora real actual (jamás una hora pasada); la rutina
   * solo enlaza. El servidor revalida; aquí se evitan los errores obvios.
   */
  async function vincularManual(pasoId: string, eventoId: string): Promise<void> {
    const [contexto, pasos, eventos] = await Promise.all([
      contextoObligatorio(),
      repositorio.pasosDia(),
      deps.eventos.listar(),
    ]);
    const paso = pasos.find(
      (p) => p.id === pasoId && p.hogar_id === contexto.hogarId && p.bebe_id === contexto.bebeId,
    );
    if (!paso) throw new Error("El paso del día ya no existe en este dispositivo.");
    const evento = eventos.find((e) => e.id === eventoId && e.anulado_en === null);
    if (!evento) throw new Error("El evento ya no existe o está anulado.");
    if (evento.hogar_id !== contexto.hogarId || evento.bebe_id !== contexto.bebeId) {
      throw new Error("El evento no pertenece a este bebé.");
    }
    // Un evento pertenece a lo sumo a un paso del día.
    if (pasos.some((p) => p.evento_id === eventoId && p.id !== pasoId)) {
      throw new Error("Ese evento ya está vinculado a otro paso del día.");
    }
    const iso = reloj.ahora().toISOString();
    await escribirYNotificar(
      {
        pasos_dia: [
          {
            ...paso,
            evento_id: eventoId,
            // El hecho registrado manda sobre la marca manual.
            no_ocurrio_en: null,
            no_ocurrio_por: null,
            actualizado_en: iso,
          },
        ],
      },
      [
        {
          id: generarId(),
          tipo: "vincular_paso_dia",
          hogar_id: contexto.hogarId,
          paso_dia_id: pasoId,
          evento_id: eventoId,
        },
      ],
    );
  }

  // --- Puente con eventos (implementa el puerto `PuenteRutina`, D2) --------

  /**
   * Emparejamiento automático (criterio 6): solo enlaza si hay un único
   * candidato del mismo tipo (y subtipo esperado si lo define, D3) dentro de
   * ±tolerancia (ventana inclusiva), paso sin cumplir y evento sin otro paso.
   * 0 o 2+ candidatos no eligen ninguno. Nunca escribe el evento.
   */
  async function emparejarEvento(evento: FilaEvento): Promise<void> {
    if (evento.anulado_en !== null) return;
    const contexto = await repositorio.contexto();
    if (!contexto) return;
    if (evento.hogar_id !== contexto.hogarId || evento.bebe_id !== contexto.bebeId) return;
    const fecha = momentoLocal(new Date(evento.ocurrido_en), contexto.zonaHoraria).fecha;
    const pasos = await repositorio.pasosDia();
    // El evento ya tiene paso: no se vuelve a emparejar.
    if (pasos.some((p) => p.evento_id === evento.id)) return;
    const instanteEvento = new Date(evento.ocurrido_en).getTime();
    const candidatos = pasos.filter((p) => {
      if (p.hogar_id !== contexto.hogarId || p.bebe_id !== contexto.bebeId) return false;
      if (p.fecha !== fecha) return false;
      if (p.evento_id !== null || p.no_ocurrio_en !== null) return false;
      if (p.tipo !== evento.tipo) return false;
      // D3: el subtipo esperado participa del emparejamiento si está definido.
      if (p.subtipo_esperado !== null && p.subtipo_esperado !== evento.subtipo) return false;
      const limite = p.tolerancia_min * MINUTO_MS;
      return Math.abs(instanteEvento - instanteDe(p, contexto.zonaHoraria).getTime()) <= limite;
    });
    // Solo enlaza si el candidato es único; 0 o 2+ no eligen ninguno.
    if (candidatos.length !== 1) return;
    const paso = candidatos[0]!;
    const iso = reloj.ahora().toISOString();
    await escribirYNotificar(
      {
        pasos_dia: [
          {
            ...paso,
            evento_id: evento.id,
            no_ocurrio_en: null,
            no_ocurrio_por: null,
            actualizado_en: iso,
          },
        ],
      },
      [
        {
          id: generarId(),
          tipo: "vincular_paso_dia",
          hogar_id: contexto.hogarId,
          paso_dia_id: paso.id,
          evento_id: evento.id,
        },
      ],
    );
  }

  /** Desvincula el paso del día de un evento (anulación o deshacer). */
  async function desvincularPorEvento(eventoId: string): Promise<void> {
    const contexto = await repositorio.contexto();
    if (!contexto) return;
    const pasos = await repositorio.pasosDia();
    const vinculados = pasos.filter(
      (p) => p.evento_id === eventoId && p.hogar_id === contexto.hogarId,
    );
    if (vinculados.length === 0) return;
    const iso = reloj.ahora().toISOString();
    await escribirYNotificar(
      { pasos_dia: vinculados.map((p) => ({ ...p, evento_id: null, actualizado_en: iso })) },
      vinculados.map((p) => ({
        id: generarId(),
        tipo: "vincular_paso_dia" as const,
        hogar_id: contexto.hogarId,
        paso_dia_id: p.id,
        evento_id: null,
      })),
    );
  }

  /**
   * Corrección de hora de un evento vinculado (criterio 6): dentro de la
   * tolerancia el vínculo se mantiene; fuera, se desvincula y se devuelve el
   * desvío (en minutos, con signo) para que la UI avise al guardar.
   */
  async function reemparejarPorCorreccion(
    evento: FilaEvento,
    nuevaHora: Date,
  ): Promise<number | null> {
    const contexto = await repositorio.contexto();
    if (!contexto) return null;
    const vinculado = (await repositorio.pasosDia()).find(
      (p) => p.evento_id === evento.id && p.hogar_id === contexto.hogarId,
    );
    if (!vinculado) return null;
    const esperado = instanteDe(vinculado, contexto.zonaHoraria);
    const dentro =
      Math.abs(nuevaHora.getTime() - esperado.getTime()) <= vinculado.tolerancia_min * MINUTO_MS;
    if (dentro) return null;
    await desvincularPorEvento(evento.id);
    return desvioEnMinutos(esperado, { ...evento, ocurrido_en: nuevaHora.toISOString() });
  }

  /** D8-b: al materializar una fecha, empareja los eventos existentes de ese día. */
  async function emparejarEventosDelDia(fecha: string): Promise<void> {
    const contexto = await repositorio.contexto();
    if (!contexto) return;
    const eventos = await deps.eventos.listar();
    for (const evento of eventos) {
      if (evento.anulado_en !== null) continue;
      if (evento.hogar_id !== contexto.hogarId || evento.bebe_id !== contexto.bebeId) continue;
      if (momentoLocal(new Date(evento.ocurrido_en), contexto.zonaHoraria).fecha !== fecha) continue;
      // Secuencial a propósito: `emparejarEvento` relee los pasos en cada vuelta y
      // enlaza solo si el candidato es único. En paralelo, dos eventos del mismo tipo
      // verían el mismo paso sin vincular y pelearían por él (invariante criterio 6),
      // encolando dos mutaciones `vincular_paso_dia` para un mismo paso y haciendo
      // divergir la réplica del servidor. El orden de las escrituras es el contrato.
      // react-doctor-disable-next-line react-doctor/async-await-in-loop
      await emparejarEvento(evento);
    }
  }

  return {
    ahora,

    plantillas,
    diaAbierto,

    crearRutina,
    actualizarRutina,
    eliminarRutina,
    crearPaso,
    actualizarPaso,
    eliminarPaso,

    materializarFecha,
    estadoDelDia,
    aplicarPlantillaAHoy,

    marcarNoOcurrio,
    deshacerNoOcurrio,
    vincularManual,

    // Puerto `PuenteRutina` (D2): lo consume la feature eventos vía servicios.
    emparejarEvento,
    desvincularPorEvento,
    reemparejarPorCorreccion,

    /** Se suscribe a los cambios locales para recargar la vista. */
    observarCambios(fn: () => void): () => void {
      observadores.add(fn);
      return () => {
        observadores.delete(fn);
      };
    },
  };
}

export type ModuloRutina = ReturnType<typeof crearModuloRutina>;