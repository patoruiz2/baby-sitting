import { useEffect, useState } from "react";
import type {
  EstadoSincronizacion,
  MotorSincronizacion,
} from "../../../platform/sincronizacion";
import type {
  EstadoDelDiaVista,
  PuenteRutinaUI,
} from "../application/puente-rutina";

/**
 * Estado de rutina de una fecha para la vista "Hoy": al montar (o al cambiar
 * la fecha, por ejemplo al pasar la medianoche local) abre el día, que lo
 * materializa de forma perezosa (D8), y se recarga tras cada escritura local
 * y después de cada sync (el motor avisa en cada cambio), igual que
 * `useEstadoHoy`. La fecha se deriva del tic-tac de la vista, así el corte de
 * medianoche local reabre el día sin intervención.
 *
 * Un pull que traiga filas de rutina re-dispara la materialización
 * (`rutinaActualizada`): en un login fresco la primera `materializarFecha`
 * puede correr antes de que la plantilla llegue del servidor, y sin este
 * re-disparo el día quedaría sin abrir hasta un reload (hallazgo de QA).
 */
export function useEstadoRutina(
  puente: PuenteRutinaUI,
  motor: MotorSincronizacion,
  fecha: string,
): EstadoDelDiaVista | null {
  const [estado, setEstado] = useState<EstadoDelDiaVista | null>(null);

  useEffect(() => {
    let vigente = true;
    // Guarda de secuencia: varias lecturas concurrentes (cada escritura
    // notifica) pueden resolverse en cualquier orden; solo se aplica la
    // última petición para nunca pisar datos frescos con datos viejos.
    let peticion = 0;
    const aplicar = (nuevo: EstadoDelDiaVista, actual: number) => {
      if (vigente && actual === peticion) setEstado(nuevo);
    };
    const recargar = () => {
      const actual = ++peticion;
      void puente.estadoDelDia(fecha).then((nuevo) => aplicar(nuevo, actual));
    };
    // D8: abrir la fecha materializa el día (idempotente) y devuelve el estado
    // ya actualizado; si la materialización falla, al menos se lee el día.
    const materializar = () => {
      const actual = ++peticion;
      void puente
        .materializarFecha(fecha)
        .then((nuevo) => aplicar(nuevo, actual))
        .catch(() => recargar());
    };
    materializar();
    const quitarPuente = puente.observarCambios(recargar);
    const quitarMotor = motor.observar((estadoSync: EstadoSincronizacion) => {
      // Un sync que trajo rutina puede haber hecho que la plantilla llegara
      // tarde: re-materializa (idempotente) en vez de solo releer.
      if (estadoSync.rutinaActualizada) materializar();
      else recargar();
    });
    return () => {
      vigente = false;
      quitarPuente();
      quitarMotor();
    };
  }, [puente, motor, fecha]);

  return estado;
}