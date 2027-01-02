import { useEffect, useState } from "react";
import type { MotorSincronizacion } from "../../../platform/sincronizacion";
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
    const alAbrir = ++peticion;
    void puente
      .materializarFecha(fecha)
      .then((nuevo) => aplicar(nuevo, alAbrir))
      .catch(() => recargar());
    const quitarPuente = puente.observarCambios(recargar);
    const quitarMotor = motor.observar(recargar);
    return () => {
      vigente = false;
      quitarPuente();
      quitarMotor();
    };
  }, [puente, motor, fecha]);

  return estado;
}