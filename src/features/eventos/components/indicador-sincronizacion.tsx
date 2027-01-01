import type { MotorSincronizacion } from "../../../platform/sincronizacion";
import { useSincronizacion } from "../hooks/use-sincronizacion";

const MENSAJES: Record<string, string> = {
  "sin-conexion": "Sin conexión. Los cambios quedan guardados y se envían solos.",
};

/** Estado de sync visible: pendientes, progreso y fallos, sin bloquear el registro. */
export function IndicadorSincronizacion({ motor }: { motor: MotorSincronizacion }) {
  const estado = useSincronizacion(motor);
  let texto: string | null = null;
  if (estado.error) {
    texto = MENSAJES[estado.error] ?? "No se pudo sincronizar. Reintentamos solo.";
  } else if (estado.pendientes > 0) {
    texto =
      estado.pendientes === 1
        ? "1 cambio pendiente de enviar."
        : `${estado.pendientes} cambios pendientes de enviar.`;
  } else if (estado.sincronizando) {
    texto = "Sincronizando…";
  } else if (estado.ultimaSync) {
    texto = "Todo sincronizado.";
  }
  if (!texto) return null;
  return (
    <p
      role="status"
      className="mx-5 mt-3 rounded-xl border border-borde bg-superficie px-4 py-2 text-sm text-tenue"
    >
      {texto}
    </p>
  );
}