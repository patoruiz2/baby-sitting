import type { FilaEvento } from "../../../platform/servidor";
import { momentoLocal } from "../../../shared/lib/tiempo";
import type { PasoDelDiaVista } from "../application/puente-rutina";
import { describirEvento } from "./texto-evento";
import { chipEstadoPaso, describirPaso } from "./texto-paso";

/** Entrada de la línea: un evento registrado o un paso pendiente de rutina. */
type Entrada =
  | { clase: "evento"; instante: number; evento: FilaEvento; esRutina: boolean }
  | { clase: "paso"; instante: number; paso: PasoDelDiaVista };

/**
 * Línea cronológica unificada de hoy (ticket-05): eventos y pasos del día en
 * una sola línea ordenada por hora, con el marcador "Ahora" al inicio y
 * scrolleo hacia atrás. Un paso cumplido se dibuja como su evento con chip
 * "Rutina"; los pendientes muestran la hora esperada y su estado. Los anulados
 * no se dibujan (los filtró la aplicación). Cada evento es tocabe: abre la
 * hoja de detalle para corregirlo o anularlo.
 */
export function LineaCronologica({
  eventos,
  zonaHoraria,
  ahora,
  onSeleccionar,
  pasos = [],
}: {
  /** Eventos de hoy en orden ascendente de hora. */
  eventos: FilaEvento[];
  zonaHoraria: string;
  ahora: Date;
  /** Abre el detalle del evento tocado. */
  onSeleccionar: (evento: FilaEvento) => void;
  /** Pasos del día; los cumplidos ya se dibujan como su evento. */
  pasos?: PasoDelDiaVista[];
}) {
  const hora = momentoLocal(ahora, zonaHoraria).hora;
  // Los pasos cumplidos se ven a través de su evento: basta saber cuál es.
  const eventosDeRutina = new Set(
    pasos.filter((x) => x.estado === "cumplido").map((x) => x.paso.evento_id),
  );
  const entradas: Entrada[] = [
    ...eventos.map((evento): Entrada => ({
      clase: "evento",
      instante: new Date(evento.ocurrido_en).getTime(),
      evento,
      esRutina: eventosDeRutina.has(evento.id),
    })),
    // Pendientes: esperando, sin registro y no ocurrió (el cumplimiento ya
    // vive en su evento; los anulados no llegan: la aplicación los filtra).
    ...pasos
      .filter((x) => x.estado !== "cumplido")
      .map((paso): Entrada => ({
        clase: "paso",
        instante: paso.instante.getTime(),
        paso,
      })),
  ].sort((a, b) => a.instante - b.instante);

  return (
    <section aria-label="Actividad de hoy">
      <h2 className="mb-2 text-lg font-semibold">Hoy</h2>
      {entradas.length === 0 ? (
        <p className="rounded-2xl bg-superficie p-4 text-center text-tenue">Sin actividad</p>
      ) : (
        <ol className="relative flex flex-col gap-3 border-l-2 border-borde pl-4">
          <li className="relative">
            <span
              aria-hidden
              className="absolute -left-[1.4rem] top-1.5 size-3 rounded-full bg-acento"
            />
            <p className="font-semibold">
              Ahora <span className="font-normal text-tenue">· {hora}</span>
            </p>
          </li>
          {[...entradas].reverse().map((entrada) => (
            <li
              key={
                entrada.clase === "evento"
                  ? `evento:${entrada.evento.id}`
                  : `paso:${entrada.paso.paso.id}`
              }
              className="relative"
            >
              {entrada.clase === "evento" ? (
                <>
                  <span
                    aria-hidden
                    className="absolute -left-[1.35rem] top-2 size-2 rounded-full bg-tenue"
                  />
                  <button
                    type="button"
                    className="block w-full rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento"
                    onClick={() => onSeleccionar(entrada.evento)}
                    aria-label={`Ver detalle: ${describirEvento(entrada.evento)}`}
                  >
                    <p className="text-sm text-tenue tabular-nums">
                      {momentoLocal(new Date(entrada.evento.ocurrido_en), zonaHoraria).hora}
                      {entrada.evento.editado_en !== null && (
                        <span className="ml-1 text-xs">· editado</span>
                      )}
                      {entrada.esRutina && (
                        <span className="ml-1 rounded-full border border-borde px-2 py-0.5 text-xs text-tenue">
                          Rutina
                        </span>
                      )}
                    </p>
                    <p>{describirEvento(entrada.evento)}</p>
                  </button>
                </>
              ) : (
                <>
                  <span
                    aria-hidden
                    className="absolute -left-[1.3rem] top-2 size-1.5 rounded-full border border-tenue bg-superficie"
                  />
                  <div
                    className={
                      entrada.paso.estado === "esperando" ? "text-tenue" : undefined
                    }
                  >
                    <p className="text-sm tabular-nums">
                      {entrada.paso.paso.hora}
                      {chipEstadoPaso(entrada.paso.estado) && (
                        <span className="ml-1 rounded-full border border-borde px-2 py-0.5 text-xs text-tenue">
                          {chipEstadoPaso(entrada.paso.estado)}
                        </span>
                      )}
                    </p>
                    <p>{describirPaso(entrada.paso.paso)}</p>
                  </div>
                </>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}