import { useEffect, useRef, useState } from "react";
import type { ContenidoBiberon, ContenidoPanal, LadoPecho } from "../../../platform/servidor";
import type { ConfiguracionPanal, ConfiguracionToma } from "../application/eventos";
import type { TipoRapido } from "../hooks/use-registro-rapido";
import { Boton } from "../../../shared/ui/boton";

const OPCIONES_LADO: Array<{ valor: LadoPecho; etiqueta: string }> = [
  { valor: "izq", etiqueta: "Izquierdo" },
  { valor: "der", etiqueta: "Derecho" },
  { valor: "ambos", etiqueta: "Ambos" },
];
const OPCIONES_CONTENIDO_PANAL: Array<{ valor: ContenidoPanal; etiqueta: string }> = [
  { valor: "pis", etiqueta: "Pis" },
  { valor: "popo", etiqueta: "Popo" },
  { valor: "ambos", etiqueta: "Ambos" },
];
const OPCIONES_CONTENIDO_BIBERON: Array<{ valor: ContenidoBiberon; etiqueta: string }> = [
  { valor: "leche_materna", etiqueta: "Leche materna" },
  { valor: "fórmula", etiqueta: "Fórmula" },
];

const botonOpcion =
  "min-h-12 rounded-xl border border-borde bg-fondo px-3 font-semibold text-texto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento active:bg-acento active:text-sobre-acento";

/**
 * Selector corto del primer toque de un tipo: fija la configuración (subtipo y
 * campos) que los siguientes registros repetirán en un toque.
 */
export function SelectorCorto({
  tipo,
  onElegir,
  onCancelar,
}: {
  tipo: Exclude<TipoRapido, "sueño">;
  onElegir: (config: ConfiguracionToma | ConfiguracionPanal) => void;
  onCancelar: () => void;
}) {
  const [subtipo, setSubtipo] = useState<"pecho" | "biberón" | null>(null);
  const [volumen, setVolumen] = useState("120");
  const [contenidoBiberon, setContenidoBiberon] = useState<ContenidoBiberon>("leche_materna");
  const [errorVolumen, setErrorVolumen] = useState<string | null>(null);
  const refDialogo = useRef<HTMLDialogElement>(null);

  // El diálogo nativo atrapa el foco y devuelve el foco al cancelar; Esc
  // pasa por el mismo camino que el botón Cancelar.
  useEffect(() => {
    refDialogo.current?.showModal();
  }, []);

  const confirmarBiberon = () => {
    const ml = Number(volumen);
    if (!Number.isInteger(ml) || ml <= 0) {
      setErrorVolumen("Ingresá un volumen entero mayor a 0.");
      return;
    }
    onElegir({ subtipo: "biberón", volumen_ml: ml, contenido: contenidoBiberon });
  };

  return (
    <dialog
      ref={refDialogo}
      aria-label={tipo === "toma" ? "Configurar toma" : "Configurar pañal"}
      onCancel={(e) => {
        e.preventDefault();
        onCancelar();
      }}
      className="inset-0 m-0 flex h-full w-full max-w-none items-end justify-center bg-transparent p-0 backdrop:bg-texto/40 md:items-center"
    >
      <div className="w-full max-w-md rounded-t-2xl bg-superficie p-5 md:rounded-2xl">
        {tipo === "pañal" && (
          <>
            <h2 className="text-lg font-semibold">¿Qué contenido tenía?</h2>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {OPCIONES_CONTENIDO_PANAL.map((opcion) => (
                <button
                  key={opcion.valor}
                  type="button"
                  className={botonOpcion}
                  onClick={() => onElegir({ contenido: opcion.valor })}
                >
                  {opcion.etiqueta}
                </button>
              ))}
            </div>
          </>
        )}

        {tipo === "toma" && subtipo === null && (
          <>
            <h2 className="text-lg font-semibold">¿Cómo fue la toma?</h2>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" className={botonOpcion} onClick={() => setSubtipo("pecho")}>
                Pecho
              </button>
              <button type="button" className={botonOpcion} onClick={() => setSubtipo("biberón")}>
                Biberón
              </button>
            </div>
          </>
        )}

        {tipo === "toma" && subtipo === "pecho" && (
          <>
            <h2 className="text-lg font-semibold">¿De qué lado?</h2>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {OPCIONES_LADO.map((opcion) => (
                <button
                  key={opcion.valor}
                  type="button"
                  className={botonOpcion}
                  onClick={() => onElegir({ subtipo: "pecho", lado: opcion.valor })}
                >
                  {opcion.etiqueta}
                </button>
              ))}
            </div>
          </>
        )}

        {tipo === "toma" && subtipo === "biberón" && (
          <>
            <h2 className="text-lg font-semibold">Biberón</h2>
            <label className="mt-3 block font-medium" htmlFor="volumen-biberon">
              Volumen (ml)
            </label>
            <input
              id="volumen-biberon"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={volumen}
              onChange={(e) => {
                setVolumen(e.target.value);
                setErrorVolumen(null);
              }}
              aria-invalid={errorVolumen ? true : undefined}
              aria-describedby={errorVolumen ? "volumen-error" : undefined}
              className="mt-1 min-h-12 w-full rounded-xl border border-borde bg-fondo px-3 text-base text-texto focus:outline-2 focus:outline-acento aria-invalid:border-error"
            />
            {errorVolumen && (
              <p id="volumen-error" role="alert" className="mt-1 text-sm text-error">
                {errorVolumen}
              </p>
            )}
            <p className="mt-3 font-medium">Contenido</p>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {OPCIONES_CONTENIDO_BIBERON.map((opcion) => (
                <button
                  key={opcion.valor}
                  type="button"
                  aria-pressed={contenidoBiberon === opcion.valor}
                  className={`${botonOpcion} ${contenidoBiberon === opcion.valor ? "bg-acento text-sobre-acento" : ""}`}
                  onClick={() => setContenidoBiberon(opcion.valor)}
                >
                  {opcion.etiqueta}
                </button>
              ))}
            </div>
            <div className="mt-4">
              <Boton onClick={confirmarBiberon}>Registrar toma</Boton>
            </div>
          </>
        )}

        <div className="mt-4 text-center">
          <button
            type="button"
            className="min-h-12 px-2 text-acento underline underline-offset-4"
            onClick={onCancelar}
          >
            Cancelar
          </button>
        </div>
      </div>
    </dialog>
  );
}