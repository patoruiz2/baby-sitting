import { useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router";
import { AccesoHogar, CabeceraBebe } from "../features/hogar";
import { secciones, Shell } from "./shell";
import type { Servicios } from "./servicios";

export function App({ servicios }: { servicios: Servicios }) {
  const { search } = useLocation();
  // Se acepta en cualquier ruta: Auth redirige a la raíz si el origen no está permitido.
  const [token] = useState(() => new URLSearchParams(search).get("token_hash"));

  return (
    <AccesoHogar modulo={servicios.hogar} tokenRecuperacion={token}>
      {(hogar) => (
        <Routes>
          <Route element={<Shell />}>
            <Route
              index
              element={
                <>
                  <CabeceraBebe hogar={hogar} />
                  <p className="mx-5 mt-4 rounded-2xl bg-superficie p-6 text-center text-tenue">
                    Todavía no hay nada para mostrar hoy.
                  </p>
                </>
              }
            />
            {secciones.map((s) => (
              <Route
                key={s.ruta}
                path={s.ruta}
                element={
                  <section className="px-5 pt-6">
                    <h1 className="text-3xl font-semibold">{s.nombre}</h1>
                    <p className="mt-6 rounded-2xl bg-superficie p-6 text-center text-tenue">
                      Esta sección va a estar disponible pronto.
                    </p>
                  </section>
                }
              />
            ))}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      )}
    </AccesoHogar>
  );
}
