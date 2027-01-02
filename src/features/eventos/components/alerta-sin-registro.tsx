import type { PasoDelDiaVista } from "../application/puente-rutina";
import { Boton } from "../../../shared/ui/boton";
import { describirPaso } from "./texto-paso";

/**
 * Alerta discreta "Sin registro" (ticket-05, D5/D7): aparece solo cuando
 * vence `hora + tolerancia` y el paso sigue sin evento ni marca, sin tono
 * acusatorio. "Registrar" abre el flujo de registro existente del tipo
 * esperado; "No ocurrió" marca directo y ofrece deshacer.
 */
export function AlertaSinRegistro({
  pasos,
  onRegistrar,
  onNoOcurrio,
}: {
  /** Pasos del día vencidos sin registrar. */
  pasos: PasoDelDiaVista[];
  onRegistrar: (paso: PasoDelDiaVista) => void;
  onNoOcurrio: (paso: PasoDelDiaVista) => void;
}) {
  if (pasos.length === 0) return null;
  return (
    <section
      aria-label="Sin registro"
      className="rounded-2xl border border-borde bg-superficie p-4"
    >
      <h2 className="text-xs uppercase text-tenue">Sin registro</h2>
      <ul className="mt-2 flex flex-col gap-2">
        {pasos.map((p) => (
          <li
            key={p.paso.id}
            className="flex items-center justify-between gap-2 rounded-xl px-1"
          >
            <p className="text-sm">
              <span className="tabular-nums text-tenue">{p.paso.hora}</span>{" "}
              {describirPaso(p.paso)}
            </p>
            <div className="flex shrink-0">
              <Boton variante="enlace" onClick={() => onRegistrar(p)}>
                Registrar
              </Boton>
              <Boton variante="enlace" onClick={() => onNoOcurrio(p)}>
                No ocurrió
              </Boton>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}