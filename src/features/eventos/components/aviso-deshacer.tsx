import { Boton } from "../../../shared/ui/boton";
import type { Registrado } from "../application/eventos";
import { describirAviso } from "./texto-evento";

/**
 * Aviso del último registro rápido con "Deshacer" sin confirmación previa.
 * Se descarta solo pasados unos segundos (lo maneja el hook).
 */
export function AvisoDeshacer({
  registro,
  onDeshacer,
}: {
  registro: Registrado | null;
  onDeshacer: () => void;
}) {
  if (!registro) return null;
  return (
    <div
      role="status"
      className="flex items-center justify-between gap-3 rounded-xl border border-borde bg-superficie px-4 py-3"
    >
      <p>{describirAviso(registro)}</p>
      <Boton variante="enlace" onClick={onDeshacer}>
        Deshacer
      </Boton>
    </div>
  );
}