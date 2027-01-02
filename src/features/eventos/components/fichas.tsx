import { momentoLocal, duracionCorta } from "../../../shared/lib/tiempo";
import type { EstadoHoy } from "../application/eventos";
import type { EstadoDelDiaVista } from "../application/puente-rutina";

function Ficha({ titulo, valor, detalle }: { titulo: string; valor: string; detalle?: string }) {
  return (
    <div className="rounded-2xl border border-borde bg-superficie p-4">
      <p className="text-xs text-tenue uppercase">{titulo}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums">{valor}</p>
      {detalle && <p className="text-xs text-tenue">{detalle}</p>}
    </div>
  );
}

/**
 * Fichas de acumulado de hoy: Toma, Pañal, Sueño y Rutina (ticket-05). La de
 * Rutina solo aparece si el día está abierto con pasos; muestra el avance
 * ("3/7") y, si queda alguno esperando, la hora del próximo.
 */
export function Fichas({
  estado,
  zonaHoraria,
  rutina,
}: {
  estado: EstadoHoy;
  zonaHoraria: string;
  rutina?: EstadoDelDiaVista | null;
}) {
  const horaDe = (instante: Date | null) =>
    instante ? momentoLocal(instante, zonaHoraria).hora : "—";
  const conRutina = rutina !== null && rutina !== undefined && rutina.total > 0;
  const proximoEsperando =
    rutina?.proximo && rutina.proximo.estado === "esperando" ? rutina.proximo : null;
  return (
    <section aria-label="Resumen de hoy" className="grid grid-cols-2 gap-3 md:grid-cols-4">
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
      {conRutina && rutina && (
        <Ficha
          titulo="Rutina"
          valor={`${rutina.cumplidos}/${rutina.total}`}
          detalle={
            proximoEsperando ? `cumplidos · próximo ${proximoEsperando.paso.hora}` : "cumplidos"
          }
        />
      )}
    </section>
  );
}