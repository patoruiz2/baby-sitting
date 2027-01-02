import { useEffect, useState } from "react";
import type { FilaPasoPlantilla, FilaRutina } from "../../../platform/servidor";
import type { MotorSincronizacion } from "../../../platform/sincronizacion";
import type { ModuloRutina } from "../application/rutina";

export interface PlantillasCargadas {
  rutinas: FilaRutina[];
  pasos: FilaPasoPlantilla[];
}

/**
 * Plantillas de rutina leídas de la réplica local: se recargan al montar,
 * tras cada escritura local y después de cada sync (el motor avisa en cada
 * cambio), igual que `useEstadoHoy` en la vista Hoy.
 */
export function usePlantillas(
  modulo: ModuloRutina,
  motor: MotorSincronizacion,
): PlantillasCargadas | null {
  const [datos, setDatos] = useState<PlantillasCargadas | null>(null);

  useEffect(() => {
    let vigente = true;
    // Guarda de secuencia: varias recargas concurrentes (cada escritura
    // notifica) pueden resolverse en cualquier orden; solo se aplica la
    // última petición para nunca pisar datos frescos con datos viejos.
    let peticion = 0;
    const recargar = () => {
      const actual = ++peticion;
      void modulo.plantillas().then((nuevo) => {
        if (vigente && actual === peticion) setDatos(nuevo);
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

  return datos;
}