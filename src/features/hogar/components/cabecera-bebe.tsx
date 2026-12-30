import { formatearFecha } from "../../../shared/lib/tiempo";
import type { Hogar } from "../hooks/use-acceso";
import { useMomentoActual } from "../hooks/use-momento-actual";

export function CabeceraBebe({ hogar }: { hogar: Hogar }) {
  const { fecha, hora } = useMomentoActual(hogar.zonaHoraria);
  return (
    <header className="flex items-end justify-between gap-4 px-5 pt-6 pb-4">
      <div className="min-w-0">
        <h1 className="truncate text-3xl font-semibold">{hogar.bebe.nombre}</h1>
        <p className="text-tenue first-letter:uppercase">
          <time dateTime={fecha}>{formatearFecha(fecha)}</time>
        </p>
      </div>
      <time className="text-2xl font-medium tabular-nums">{hora}</time>
    </header>
  );
}
