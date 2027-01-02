import { Link } from "react-router";

const tarjetas = [
  {
    ruta: "/mas/salud",
    titulo: "Salud",
    detalle: "Medicación, temperatura o síntoma.",
  },
  {
    ruta: "/mas/crecimiento",
    titulo: "Crecimiento",
    detalle: "Peso, talla o perímetro.",
  },
  {
    ruta: "/mas/nota",
    titulo: "Nota",
    detalle: "Un hito, una vacuna o cualquier registro.",
  },
];

/**
 * Pantalla "Más": punto de entrada a los registros de Salud, Crecimiento y
 * Nota, que no son de un toque como el registro rápido de la barra.
 */
export function PantallaMas() {
  return (
    <section className="px-5 pt-6" aria-label="Más registros">
      <h1 className="text-3xl font-semibold">Más</h1>
      <p className="mt-1 text-tenue">Registros que necesitan algunos datos.</p>
      <div className="mt-6 flex flex-col gap-3">
        {tarjetas.map((t) => (
          <Link
            key={t.ruta}
            to={t.ruta}
            className="rounded-2xl border border-borde bg-superficie p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento"
          >
            <p className="text-lg font-semibold">{t.titulo}</p>
            <p className="mt-0.5 text-sm text-tenue">{t.detalle}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}