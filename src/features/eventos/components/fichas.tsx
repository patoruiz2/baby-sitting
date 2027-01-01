import { momentoLocal, duracionCorta } from "../../../shared/lib/tiempo";
import type { EstadoHoy } from "../application/eventos";

function Ficha({ titulo, valor, detalle }: { titulo: string; valor: string; detalle?: string }) {
  return (
    <div className="rounded-2xl border border-borde bg-superficie p-4">
      <p className="text-xs text-tenue uppercase">{titulo}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{valor}</p>
      {detalle && <p className="text-xs text-tenue">{detalle}</p>}
    </div>
  );
}

/** Fichas de acumulado de hoy: Toma, Pañal y Sueño (la de Rutina llega con la rutina). */
export function Fichas({
  estado,
  zonaHoraria,
}: {
  estado: EstadoHoy;
  zonaHoraria: string;
}) {
  const horaDe = (instante: Date | null) =>
    instante ? momentoLocal(instante, zonaHoraria).hora : "—";
  return (
    <section aria-label="Resumen de hoy" className="grid grid-cols-3 gap-3">
      <Ficha
        titulo="Toma"
        valor={horaDe(estado.ultimaToma ? new Date(estado.ultimaToma.ocurrido_en) : null)}
        detalle={estado.ultimaToma ? "última toma" : "sin tomas hoy"}
      />
      <Ficha
        titulo="Pañal"
        valor={horaDe(estado.ultimoPanal ? new Date(estado.ultimoPanal.ocurrido_en) : null)}
        detalle={estado.ultimoPanal ? "último pañal" : "sin pañales hoy"}
      />
      <Ficha
        titulo="Sueño"
        valor={duracionCorta(estado.minutosSuenoHoy)}
        detalle="acumulado de hoy"
      />
    </section>
  );
}