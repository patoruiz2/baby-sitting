import { useEffect, useRef, useState } from "react";
import type { Reloj } from "../../../platform/reloj";
import type { FilaEvento, TipoEvento } from "../../../platform/servidor";
import { Aviso } from "../../../shared/ui/aviso";
import { momentoLocal } from "../../../shared/lib/tiempo";
import type { ModuloEventos } from "../application/eventos";
import { useAnulacion } from "../hooks/use-anulacion";
import { FormularioEvento } from "./formulario-evento";
import { describirEvento } from "./texto-evento";

/** Tipos cuyo formulario de corrección está construido (los secundarios). */
const TIPOS_CORREGIBLES: TipoEvento[] = ["salud", "crecimiento", "nota"];

/**
 * Hoja de detalle de un evento (modal inferior): muestra qué se registró y,
 * desde abajo, las acciones "Corregir" y "Anular". Corregir troca el contenido
 * por el formulario precargado; Anular confirma en la misma hoja. La anulación
 * es final: la fila queda como tombstone y se oculta de las vistas.
 */
export function HojaDetalleEvento({
  evento,
  modulo,
  reloj,
  zonaHoraria,
  onCerrar,
}: {
  evento: FilaEvento;
  modulo: ModuloEventos;
  reloj: Reloj;
  zonaHoraria: string;
  onCerrar: () => void;
}) {
  const [corrigiendo, setCorrigiendo] = useState(false);
  const anulacion = useAnulacion(modulo, evento);
  const refDialogo = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    refDialogo.current?.showModal();
  }, []);

  const hora = momentoLocal(new Date(evento.ocurrido_en), zonaHoraria).hora;
  const corregible = TIPOS_CORREGIBLES.includes(evento.tipo);

  return (
    <dialog
      ref={refDialogo}
      aria-label="Detalle del evento"
      onCancel={(e) => {
        e.preventDefault();
        onCerrar();
      }}
      className="inset-0 m-0 flex h-full w-full max-w-none items-end justify-center bg-transparent p-0 backdrop:bg-texto/40 md:items-center"
    >
      <div className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-superficie p-5 md:rounded-2xl">
        {corrigiendo ? (
          <FormularioEvento
            modulo={modulo}
            tipo={evento.tipo as "salud" | "crecimiento" | "nota"}
            evento={evento}
            reloj={reloj}
            zonaHoraria={zonaHoraria}
            alGuardar={onCerrar}
            alCancelar={() => setCorrigiendo(false)}
          />
        ) : anulacion.confirmando ? (
          <div className="flex flex-col gap-4">
            <h2 className="text-lg font-semibold">¿Anular este evento?</h2>
            <p className="text-tenue">
              El evento se oculta de las vistas pero no se borra. La anulación es final: no se
              puede corregir ni recuperar después.
            </p>
            {anulacion.error && <Aviso tipo="error">{anulacion.error}</Aviso>}
            <div className="flex gap-2">
              <button
                type="button"
                className="min-h-12 flex-1 rounded-xl bg-error px-4 font-semibold text-white"
                onClick={async () => {
                  // `confirmar` no rechaza (captura y devuelve false): el
                  // await no deja promesas flotantes en el handler.
                  if (await anulacion.confirmar()) onCerrar();
                }}
              >
                Sí, anular
              </button>
              <button
                type="button"
                className="min-h-12 flex-1 rounded-xl border border-borde bg-fondo px-4 font-semibold text-texto"
                onClick={anulacion.cancelar}
              >
                Volver
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div>
              <p className="text-sm text-tenue tabular-nums">
                {hora}
                {evento.editado_en !== null && <span className="ml-1 text-xs">· editado</span>}
              </p>
              <p className="text-lg font-semibold">{describirEvento(evento)}</p>
              {evento.nota && <p className="mt-1 text-tenue">{evento.nota}</p>}
            </div>
            <div className="flex gap-2">
              {corregible && (
                <button
                  type="button"
                  className="min-h-12 flex-1 rounded-xl border border-borde bg-fondo px-4 font-semibold text-texto"
                  onClick={() => setCorrigiendo(true)}
                >
                  Corregir
                </button>
              )}
              <button
                type="button"
                className={`min-h-12 flex-1 rounded-xl border border-error text-error ${corregible ? "" : "w-full"}`}
                onClick={anulacion.abrir}
              >
                Anular
              </button>
            </div>
            <div className="text-center">
              <button
                type="button"
                className="min-h-12 px-2 text-acento underline underline-offset-4"
                onClick={onCerrar}
              >
                Cerrar
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}