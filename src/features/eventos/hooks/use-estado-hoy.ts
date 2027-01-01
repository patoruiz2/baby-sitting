import { useEffect, useState } from "react";
import type { MotorSincronizacion } from "../../../platform/sincronizacion";
import type { EstadoHoy, ModuloEventos } from "../application/eventos";

/**
 * Estado de "Hoy" leído de la réplica local: se recarga al montar, tras cada
 * escritura local y después de cada sync (el motor avisa en cada cambio).
 */
export function useEstadoHoy(
  modulo: ModuloEventos,
  motor: MotorSincronizacion,
): EstadoHoy | null {
  const [estado, setEstado] = useState<EstadoHoy | null>(null);

  useEffect(() => {
    let vigente = true;
    const recargar = () => {
      void modulo.estadoHoy().then((nuevo) => {
        if (vigente) setEstado(nuevo);
      });
    };
    recargar();
    const quitarModulo = modulo.observarCambios(recargar);
    const quitarMotor = motor.observar(recargar);
    return () => {
      vigente = false;
      quitarModulo();
      quitarMotor();
    };
  }, [modulo, motor]);

  return estado;
}