import { useEffect, useState } from "react";

/**
 * Hora que avanza para las vistas en vivo (cronómetro y marcador "Ahora").
 * Arranca con el reloj inyectado (correcto en pruebas) y después tick-ea con
 * el reloj real; en pruebas no se esperan los ticks.
 */
export function useTicTac(obtenerAhora: () => Date, intervaloMs = 30_000): Date {
  const [ahora, setAhora] = useState(obtenerAhora);
  useEffect(() => {
    const id = setInterval(() => setAhora(new Date()), intervaloMs);
    return () => clearInterval(id);
  }, [intervaloMs]);
  return ahora;
}