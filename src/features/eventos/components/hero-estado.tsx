import { momentoLocal, duracionCorta } from "../../../shared/lib/tiempo";
import type { EstadoHoy } from "../application/eventos";
import { Boton } from "../../../shared/ui/boton";

/**
 * Héroe de estado de "Hoy": "Durmiendo" con cronómetro y "Terminar siesta",
 * "Despierta" con el tiempo desde la última toma y acción para registrar, o
 * "Sin registros todavía" con el CTA de la primera toma.
 */
export function HeroEstado({
  estado,
  zonaHoraria,
  ahora,
  onRegistrarToma,
  onTerminarSueno,
}: {
  estado: EstadoHoy;
  zonaHoraria: string;
  ahora: Date;
  onRegistrarToma: () => void;
  onTerminarSueno: () => void;
}) {
  if (estado.durmiendo) {
    const inicio = new Date(estado.durmiendo.ocurrido_en);
    const transcurrido = Math.max(
      0,
      (ahora.getTime() - inicio.getTime()) / 60_000,
    );
    return (
      <section
        aria-label="Estado del bebé"
        className="rounded-2xl bg-acento p-5 text-sobre-acento"
      >
        <p className="text-sm opacity-90">
          Durmiendo desde las {momentoLocal(inicio, zonaHoraria).hora}
        </p>
        <p className="mt-1 text-4xl font-semibold tabular-nums" aria-label={`Lleva ${duracionCorta(transcurrido)} durmiendo`}>
          {duracionCorta(transcurrido)}
        </p>
        <div className="mt-4">
          <button
            type="button"
            onClick={onTerminarSueno}
            className="min-h-12 w-full rounded-xl bg-superficie px-4 font-semibold text-texto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sobre-acento active:opacity-90"
          >
            Terminar siesta
          </button>
        </div>
      </section>
    );
  }

  if (estado.eventosHoy.length === 0) {
    return (
      <section
        aria-label="Estado del bebé"
        className="rounded-2xl bg-superficie p-5 text-center"
      >
        <h2 className="text-xl font-semibold">Sin registros todavía</h2>
        <p className="mt-1 text-tenue">Registrá la primera toma con un toque.</p>
        <div className="mt-4">
          <Boton onClick={onRegistrarToma}>Registrar la primera toma</Boton>
        </div>
      </section>
    );
  }

  const ultima = estado.ultimaToma;
  return (
    <section
      aria-label="Estado del bebé"
      className="rounded-2xl bg-superficie p-5"
    >
      <h2 className="text-2xl font-semibold">Despierta</h2>
      <p className="mt-1 text-tenue">
        {ultima
          ? `Última toma hace ${duracionCorta(
              Math.max(
                0,
                (ahora.getTime() - new Date(ultima.ocurrido_en).getTime()) / 60_000,
              ),
            )} (${momentoLocal(new Date(ultima.ocurrido_en), zonaHoraria).hora})`
          : "Todavía no hay tomas hoy."}
      </p>
      <div className="mt-4">
        <Boton onClick={onRegistrarToma}>Registrar toma</Boton>
      </div>
    </section>
  );
}