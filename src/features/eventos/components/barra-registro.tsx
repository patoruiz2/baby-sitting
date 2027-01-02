import type { TipoRapido } from "../hooks/use-registro-rapido";

/**
 * Barra fija de registro rápido de "Hoy": un toque registra con la hora actual
 * y la última configuración usada. "Más" abre Salud, Crecimiento y Nota.
 */
export function BarraRegistro({
  onRegistrar,
  onAbrirMas,
}: {
  onRegistrar: (tipo: TipoRapido) => void;
  onAbrirMas: () => void;
}) {
  const boton =
    "min-h-12 rounded-xl border border-borde bg-fondo px-2 text-sm font-semibold text-texto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento active:bg-acento active:text-sobre-acento disabled:opacity-50";
  return (
    <div className="fixed inset-x-0 bottom-16 z-20 border-t border-borde bg-superficie px-3 py-2 md:bottom-0 md:left-52">
      <div className="grid grid-cols-4 gap-2" role="group" aria-label="Registro rápido">
        <button type="button" className={boton} onClick={() => onRegistrar("toma")}>
          Toma
        </button>
        <button type="button" className={boton} onClick={() => onRegistrar("pañal")}>
          Pañal
        </button>
        <button type="button" className={boton} onClick={() => onRegistrar("sueño")}>
          Sueño
        </button>
        <button
          type="button"
          className={boton}
          onClick={onAbrirMas}
          aria-label="Más: Salud, Crecimiento y Nota"
        >
          Más
        </button>
      </div>
    </div>
  );
}