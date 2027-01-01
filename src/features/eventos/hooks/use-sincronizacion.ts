import { useEffect, useState } from "react";
import type { EstadoSincronizacion, MotorSincronizacion } from "../../../platform/sincronizacion";

/** Estado visible de sync: pendientes, última sincronización y errores. */
export function useSincronizacion(motor: MotorSincronizacion): EstadoSincronizacion {
  const [estado, setEstado] = useState<EstadoSincronizacion>(() => motor.estado());
  useEffect(() => motor.observar(setEstado), [motor]);
  return estado;
}