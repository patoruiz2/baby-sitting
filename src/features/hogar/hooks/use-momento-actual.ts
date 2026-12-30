import { useEffect, useState } from "react";
import { useModuloHogar } from "./use-acceso";

export function useMomentoActual(zonaHoraria: string) {
  const modulo = useModuloHogar();
  const [momento, setMomento] = useState(() => modulo.momentoActual(zonaHoraria));
  useEffect(() => {
    const actualizar = () => setMomento(modulo.momentoActual(zonaHoraria));
    actualizar();
    const id = setInterval(actualizar, 10_000);
    document.addEventListener("visibilitychange", actualizar);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", actualizar);
    };
  }, [modulo, zonaHoraria]);
  return momento;
}
