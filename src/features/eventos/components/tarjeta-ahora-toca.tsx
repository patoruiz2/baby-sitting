import type { PasoDelDiaVista } from "../application/puente-rutina";
import { describirPaso } from "./texto-paso";

/**
 * Tarjeta "Ahora toca" (ticket-05): el próximo paso pendiente de la rutina,
 * sobre la cronología. Si ya venció y no hay registro, muestra el chip
 * "Sin registro"; las acciones viven en la alerta debajo.
 */
export function TarjetaAhoraToca({ proximo }: { proximo: PasoDelDiaVista }) {
  return (
    <section aria-label="Ahora toca" className="rounded-2xl border border-borde bg-superficie p-4">
      <p className="text-xs uppercase text-tenue">Ahora toca</p>
      <div className="mt-1 flex items-baseline justify-between gap-2">
        <p className="text-lg font-semibold tabular-nums">{proximo.paso.hora}</p>
        {proximo.estado === "sin registro" && (
          <span className="rounded-full border border-borde px-2 py-0.5 text-xs text-tenue">
            Sin registro
          </span>
        )}
      </div>
      <p className="mt-0.5">{describirPaso(proximo.paso)}</p>
    </section>
  );
}