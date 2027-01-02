import { useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router";
import { FormularioRuta, PantallaMas, VistaHoy } from "../features/eventos";
import { AccesoHogar, CabeceraBebe, GestionDeInvitaciones } from "../features/hogar";
import { PantallaRutina } from "../features/rutina";
import type { MotorSincronizacion } from "../platform/sincronizacion";
import { secciones, Shell } from "./shell";
import type { Servicios } from "./servicios";

/** Dispara el sync al abrir el hogar y limpia los disparadores al salir. */
function ArranqueSincronizacion({ motor }: { motor: MotorSincronizacion }) {
  useEffect(() => {
    motor.iniciar();
    return () => motor.detener();
  }, [motor]);
  return null;
}

export function App({ servicios }: { servicios: Servicios }) {
  const { search } = useLocation();
  // Se aceptan en cualquier ruta: Auth redirige a la raíz si el origen no está permitido.
  const params = new URLSearchParams(search);
  const [token] = useState(() => params.get("token_hash"));
  const [tokenInvitacion] = useState(() => params.get("invitacion"));

  return (
    <AccesoHogar
      modulo={servicios.hogar}
      tokenRecuperacion={token}
      tokenInvitacion={tokenInvitacion}
    >
      {(hogar) => (
        <>
          <ArranqueSincronizacion motor={servicios.motor} />
          <Routes>
            <Route element={<Shell />}>
              <Route
                index
                element={
                  <>
                    <CabeceraBebe hogar={hogar} />
                    <VistaHoy
                      zonaHoraria={hogar.zonaHoraria}
                      reloj={servicios.reloj}
                      modulo={servicios.eventos}
                      motor={servicios.motor}
                      rutina={servicios.rutina}
                    />
                  </>
                }
              />
              <Route path="/mas" element={<PantallaMas />} />
              <Route
                path="/mas/salud"
                element={
                  <FormularioRuta
                    tipo="salud"
                    zonaHoraria={hogar.zonaHoraria}
                    modulo={servicios.eventos}
                    reloj={servicios.reloj}
                  />
                }
              />
              <Route
                path="/mas/crecimiento"
                element={
                  <FormularioRuta
                    tipo="crecimiento"
                    zonaHoraria={hogar.zonaHoraria}
                    modulo={servicios.eventos}
                    reloj={servicios.reloj}
                  />
                }
              />
              <Route
                path="/mas/nota"
                element={
                  <FormularioRuta
                    tipo="nota"
                    zonaHoraria={hogar.zonaHoraria}
                    modulo={servicios.eventos}
                    reloj={servicios.reloj}
                  />
                }
              />
              {secciones.map((s) => (
                <Route
                  key={s.ruta}
                  path={s.ruta}
                  element={
                    s.ruta === "/rutina" ? (
                      <div className="px-5 pt-6">
                        <h1 className="text-3xl font-semibold">{s.nombre}</h1>
                        <div className="mt-4">
                          <PantallaRutina
                            modulo={servicios.rutina}
                            motor={servicios.motor}
                            reloj={servicios.reloj}
                            zonaHoraria={hogar.zonaHoraria}
                          />
                        </div>
                      </div>
                    ) : (
                      <section className="px-5 pt-6">
                        <h1 className="text-3xl font-semibold">{s.nombre}</h1>
                        {s.ruta === "/ajustes" ? (
                          <GestionDeInvitaciones hogar={hogar} />
                        ) : (
                          <p className="mt-6 rounded-2xl bg-superficie p-6 text-center text-tenue">
                            Esta sección va a estar disponible pronto.
                          </p>
                        )}
                      </section>
                    )
                  }
                />
              ))}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </>
      )}
    </AccesoHogar>
  );
}