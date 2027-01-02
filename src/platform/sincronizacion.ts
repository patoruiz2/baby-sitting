import type { BaseLocal, FilaOutbox } from "./base-local";
import type { Reloj } from "./reloj";
import type {
  FilaEvento,
  FilaMarcadorDia,
  FilaPasoDia,
  FilaPasoPlantilla,
  FilaRutina,
} from "./servidor";
import { ErrorServidor, type Servidor } from "./servidor";

export interface EstadoSincronizacion {
  sincronizando: boolean;
  /** Intenciones pendientes de viajar al servidor. */
  pendientes: number;
  ultimaSync: Date | null;
  /** Código del último intento fallido; null si el último intento salió bien. */
  error: string | null;
  /** El último pull trajo filas de rutinas/pasos de plantilla. La
   *  materialización perezosa (D8) debe re-dispararse: en un login fresco el
   *  día puede haberse intentado materializar antes de que la plantilla
   *  llegara, y quedarse sin abrir hasta un reload. */
  rutinaActualizada: boolean;
}

export interface DependenciasSincronizacion {
  base: BaseLocal;
  servidor: Servidor;
  reloj: Reloj;
  /** Separación del sync periódico con la app abierta. */
  intervaloMs?: number;
}

export interface MotorSincronizacion {
  /** Push del outbox y pull incremental; un fallo de red nunca se propaga. */
  sincronizar(): Promise<void>;
  /** Disparadores: apertura, volver a primer plano, reconexión y período. */
  iniciar(): void;
  detener(): void;
  observar(fn: (estado: EstadoSincronizacion) => void): () => void;
  estado(): EstadoSincronizacion;
}

const INTERVALO_POR_DEFECTO_MS = 60_000;

  /** Motor de sync: empuja el outbox y jala los cambios del servidor
   *  con su cursor propio. Todo se aplica sobre la réplica local (Dexie)
   *  y los fallos de red quedan visibles en el estado sin bloquear la UI.
   *  El mismo canal (`pull_eventos`/`push_eventos`) transporta eventos y
   *  rutina (ticket-05, D1): el pull aplica primero rutinas y pasos de
   *  plantilla, después eventos, y al final marcadores y pasos del día,
   *  para que los vínculos `evento_id` lleguen después que los eventos. */
export function crearMotorSincronizacion(deps: DependenciasSincronizacion): MotorSincronizacion {
  let estado: EstadoSincronizacion = {
    sincronizando: false,
    pendientes: 0,
    ultimaSync: null,
    error: null,
    rutinaActualizada: false,
  };
  const observadores = new Set<(estado: EstadoSincronizacion) => void>();
  let enCurso: Promise<void> | null = null;
  let limpiadores: (() => void)[] = [];

  function cambiar(cambio: Partial<EstadoSincronizacion>) {
    estado = { ...estado, ...cambio };
    for (const fn of observadores) fn(estado);
  }

  async function contarPendientes() {
    return deps.base.outbox.where("estado").equals("pendiente").count();
  }

  /** Empuja el outbox en orden; cada resultado se aplica sobre la réplica. */
  async function empujar() {
    const filas = await deps.base.outbox.where("estado").equals("pendiente").toArray();
    if (filas.length === 0) return;
    filas.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id.localeCompare(b.id));
    try {
      const resultados = await deps.servidor.pushEventos(filas.map((f) => f.mutacion));
      // Se resuelven primero en memoria y después se aplican en lote: sin
      // esperas dentro del bucle ni búsquedas lineales por resultado.
      const porId = new Map(filas.map((f) => [f.id, f]));
      const borrar: string[] = [];
      const canonicos: FilaEvento[] = [];
      const canonicosRutina: FilaRutina[] = [];
      const canonicosPaso: FilaPasoPlantilla[] = [];
      const canonicosMarcador: FilaMarcadorDia[] = [];
      const canonicosPasoDia: FilaPasoDia[] = [];
      const rechazar: FilaOutbox[] = [];
      for (const resultado of resultados) {
        if (resultado.estado === "aceptada") {
          borrar.push(resultado.id);
          // La fila canónica reemplaza a la provisional (mismo id).
          if (resultado.evento) canonicos.push(resultado.evento);
          if (resultado.rutinas) canonicosRutina.push(...resultado.rutinas);
          if (resultado.pasos_plantilla) canonicosPaso.push(...resultado.pasos_plantilla);
          if (resultado.marcadores_dia) canonicosMarcador.push(...resultado.marcadores_dia);
          if (resultado.pasos_dia) canonicosPasoDia.push(...resultado.pasos_dia);
        } else {
          const fila = porId.get(resultado.id);
          if (fila) rechazar.push({ ...fila, estado: "rechazada", motivo: resultado.motivo });
        }
      }
      await deps.base.transaction(
        "rw",
        [
          deps.base.eventos,
          deps.base.outbox,
          deps.base.rutinas,
          deps.base.pasos_plantilla,
          deps.base.marcadores_dia,
          deps.base.pasos_dia,
        ],
        async () => {
          if (borrar.length > 0) await deps.base.outbox.bulkDelete(borrar);
          if (canonicos.length > 0) await deps.base.eventos.bulkPut(canonicos);
          if (canonicosRutina.length > 0) await deps.base.rutinas.bulkPut(canonicosRutina);
          if (canonicosPaso.length > 0) await deps.base.pasos_plantilla.bulkPut(canonicosPaso);
          if (canonicosMarcador.length > 0) {
            await deps.base.marcadores_dia.bulkPut(canonicosMarcador);
          }
          if (canonicosPasoDia.length > 0) await deps.base.pasos_dia.bulkPut(canonicosPasoDia);
          if (rechazar.length > 0) await deps.base.outbox.bulkPut(rechazar);
        },
      );
    } catch (e) {
      // Fallo de red o de servidor: la intención queda pendiente y se cuenta
      // el intento para que el outbox lo informe.
      await deps.base.outbox.bulkPut(
        filas.map((f) => ({ ...f, intentos: f.intentos + 1 })),
      );
      throw e;
    }
  }

  /** Jala los cambios (incluye tombstones) desde el cursor propio de eventos.
   *  Orden de aplicación del canal de rutina (D1): rutinas y pasos de
   *  plantilla primero, eventos después, marcadores y pasos del día al
   *  final, para que un vínculo `evento_id` nunca referencie un evento
   *  que todavía no está en la réplica. */
  async function jalar(): Promise<boolean> {
    const fila = await deps.base.sync.get("eventos");
    const cursor = fila?.clave === "eventos" ? fila.cursor : 0;
    const respuesta = await deps.servidor.pullEventos(cursor);
    // Hubo filas de rutinas o pasos del día: la materialización perezosa
    // (D8) depende de que la plantilla llegue antes de decidirse si un día
    // tiene rutina. Un pull que traiga esas filas debe re-dispararla (ver
    // `useEstadoRutina`); de lo contrario, un login fresco que materializa
    // antes de que el pull aterrice dejaría el día sin abrir hasta un reload.
    const hayRutina = respuesta.rutinas.length > 0 || respuesta.pasos_plantilla.length > 0;
    // El pull aplica las filas del servidor tal cual sobre la réplica. Una
    // escritura local con mutación pendiente en el outbox puede pisarse acá de
    // manera transitoria; la mutación sobrevive al pull y el próximo sync la
    // reaplica (se auto-repara). Un merge pull-vs-outbox más estricto queda
    // para un endurecimiento futuro del motor de sync.
    await deps.base.transaction(
      "rw",
      [
        deps.base.rutinas,
        deps.base.pasos_plantilla,
        deps.base.eventos,
        deps.base.marcadores_dia,
        deps.base.pasos_dia,
        deps.base.sync,
      ],
      async () => {
        if (respuesta.rutinas.length > 0) await deps.base.rutinas.bulkPut(respuesta.rutinas);
        if (respuesta.pasos_plantilla.length > 0) {
          await deps.base.pasos_plantilla.bulkPut(respuesta.pasos_plantilla);
        }
        if (respuesta.eventos.length > 0) await deps.base.eventos.bulkPut(respuesta.eventos);
        if (respuesta.marcadores_dia.length > 0) {
          await deps.base.marcadores_dia.bulkPut(respuesta.marcadores_dia);
        }
        if (respuesta.pasos_dia.length > 0) await deps.base.pasos_dia.bulkPut(respuesta.pasos_dia);
        await deps.base.sync.put({ clave: "eventos", cursor: respuesta.cursor });
      },
    );
    return hayRutina;
  }

  function sincronizar(): Promise<void> {
    if (enCurso) return enCurso;
    enCurso = (async () => {
      cambiar({ sincronizando: true, rutinaActualizada: false });
      try {
        await empujar();
        const hayRutina = await jalar();
        // `rutinaActualizada` lo consume `useEstadoRutina` para re-disparar la
        // materialización perezosa cuando el pull trae la plantilla (D8).
        cambiar({ error: null, ultimaSync: deps.reloj.ahora(), rutinaActualizada: hayRutina });
      } catch (e) {
        cambiar({ error: e instanceof ErrorServidor ? e.codigo : "desconocido" });
      } finally {
        cambiar({ sincronizando: false, pendientes: await contarPendientes() });
        enCurso = null;
      }
    })();
    return enCurso;
  }

  function iniciar() {
    detener();
    void sincronizar();
    const alVisibilidad = () => {
      if (document.visibilityState === "visible") void sincronizar();
    };
    const alRecobrarRed = () => void sincronizar();
    document.addEventListener("visibilitychange", alVisibilidad);
    window.addEventListener("online", alRecobrarRed);
    const id = setInterval(() => void sincronizar(), deps.intervaloMs ?? INTERVALO_POR_DEFECTO_MS);
    limpiadores = [
      () => document.removeEventListener("visibilitychange", alVisibilidad),
      () => window.removeEventListener("online", alRecobrarRed),
      () => clearInterval(id),
    ];
  }

  function detener() {
    for (const limpiar of limpiadores) limpiar();
    limpiadores = [];
  }

  function observar(fn: (estado: EstadoSincronizacion) => void) {
    observadores.add(fn);
    return () => observadores.delete(fn);
  }

  return {
    sincronizar,
    iniciar,
    detener,
    observar,
    estado: () => estado,
  };
}