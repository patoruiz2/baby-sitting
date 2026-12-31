import { NavLink, Outlet } from "react-router";

const hoy = { ruta: "/", nombre: "Hoy", icono: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" };

/** Secciones de la navegación; lo usa tanto el nav como el router de rutas. */
export const secciones = [
  { ruta: "/rutina", nombre: "Rutina", icono: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l3 2" },
  { ruta: "/turnos", nombre: "Turnos", icono: "M4 8h14l-3-3M20 16H6l3 3" },
  { ruta: "/tareas", nombre: "Tareas", icono: "M5 12.5 10 17 19 7" },
  { ruta: "/informacion-util", nombre: "Información útil", icono: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 8v5m0-8.5v.5" },
  { ruta: "/ajustes", nombre: "Ajustes", icono: "M4 7h10m4 0h2M4 17h2m4 0h10M16 5v4M8 15v4" },
];

export function Shell() {
  return (
    <div className="mx-auto min-h-dvh max-w-2xl md:flex md:max-w-4xl md:flex-row-reverse">
      <main className="flex-1 pb-28 md:pb-8">
        <Outlet />
      </main>
      <nav
        aria-label="Principal"
        className="fixed inset-x-0 bottom-0 grid grid-cols-6 border-t border-borde bg-superficie pb-[env(safe-area-inset-bottom)] md:sticky md:top-0 md:flex md:h-dvh md:w-52 md:flex-col md:gap-1 md:border-t-0 md:border-r md:p-4"
      >
        {[hoy, ...secciones].map((s) => (
          <NavLink
            key={s.ruta}
            to={s.ruta}
            end
            className={({ isActive }) =>
              `flex min-h-16 flex-col items-center gap-1 px-0.5 pt-2.5 pb-2 text-center text-[11px] leading-tight focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-acento md:min-h-12 md:flex-row md:gap-3 md:rounded-xl md:px-3 md:py-2 md:text-base ${
                isActive ? "font-semibold text-acento md:bg-fondo" : "text-tenue"
              }`
            }
          >
            <svg aria-hidden viewBox="0 0 24 24" className="size-6 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d={s.icono} />
            </svg>
            {s.nombre}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
