import type { FilaEvento } from "../../../platform/servidor";
import { momentoLocal } from "../../../shared/lib/tiempo";
import { describirEvento } from "./texto-evento";

/**
 * Línea cronológica de eventos de hoy: arranca en el marcador "Ahora" y permite
 * scrollear hacia atrás. Los anulados no se dibujan (los filtró la aplicación).
 * Cada evento es tocabe: abre la hoja de detalle para corregirlo o anularlo.
 */
export function LineaCronologica({
  eventos,
  zonaHoraria,
  ahora,
  onSeleccionar,
}: {
  /** Eventos de hoy en orden ascendente de hora. */
  eventos: FilaEvento[];
  zonaHoraria: string;
  ahora: Date;
  /** Abre el detalle del evento tocado. */
  onSeleccionar: (evento: FilaEvento) => void;
}) {
  const hora = momentoLocal(ahora, zonaHoraria).hora;
  return (
    <section aria-label="Eventos de hoy">
      <h2 className="mb-2 text-lg font-semibold">Hoy</h2>
      {eventos.length === 0 ? (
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
          {[...eventos].reverse().map((evento) => (
            <li key={evento.id} className="relative">
              <span
                aria-hidden
                className="absolute -left-[1.35rem] top-2 size-2 rounded-full bg-tenue"
              />
              <button
                type="button"
                className="block w-full rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento"
                onClick={() => onSeleccionar(evento)}
                aria-label={`Ver detalle: ${describirEvento(evento)}`}
              >
                <p className="text-sm text-tenue tabular-nums">
                  {momentoLocal(new Date(evento.ocurrido_en), zonaHoraria).hora}
                  {evento.editado_en !== null && (
                    <span className="ml-1 text-xs">· editado</span>
                  )}
                </p>
                <p>{describirEvento(evento)}</p>
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}