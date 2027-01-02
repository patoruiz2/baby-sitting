import { useState } from "react";
import type { Reloj } from "../../../platform/reloj";
import type { FilaPasoPlantilla, FilaRutina } from "../../../platform/servidor";
import type { MotorSincronizacion } from "../../../platform/sincronizacion";
import { momentoLocal } from "../../../shared/lib/tiempo";
import { Aviso } from "../../../shared/ui/aviso";
import { Boton } from "../../../shared/ui/boton";
import { diaISO } from "../application/validacion";
import type { ModuloRutina } from "../application/rutina";
import { usePlantillas } from "../hooks/use-plantillas";
import { FormularioRutina } from "./formulario-rutina";
import { DIAS, ETIQUETAS_SUBTIPO, ETIQUETAS_TIPO, nombreRutina } from "./texto-rutina";

/**
 * Pantalla /rutina: plantillas del bebé con sus días y pasos, alta/edición con
 * chips de días y lista ordenable de pasos, borrado con confirmación y oferta
 * "Aplicar a este día" (D4) cuando el día de hoy ya está materializado.
 */
export function PantallaRutina({
  modulo,
  motor,
  reloj,
  zonaHoraria,
}: {
  modulo: ModuloRutina;
  motor: MotorSincronizacion;
  reloj: Reloj;
  zonaHoraria: string;
}) {
  const plantillas = usePlantillas(modulo, motor);
  const [formacion, setFormacion] = useState<{ rutina: FilaRutina | null } | null>(null);
  const [borrando, setBorrando] = useState<FilaRutina | null>(null);
  const [oferta, setOferta] = useState<{ rutinaId: string } | null>(null);
  const [aplicado, setAplicado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rutinas = plantillas?.rutinas ?? [];
  const pasosDe = (rutinaId: string): FilaPasoPlantilla[] =>
    (plantillas?.pasos ?? []).filter((p) => p.rutina_id === rutinaId);

  /** Tras guardar: si hoy pertenece a la rutina y ya está abierto, se oferta
   *  "Aplicar a este día" (D4: parcha pasos sin evento ni marca; nunca borra). */
  async function alGuardar(rutinaId: string, dias: number[]) {
    setFormacion(null);
    setAplicado(false);
    try {
      const hoy = momentoLocal(reloj.ahora(), zonaHoraria).fecha;
      if (dias.includes(diaISO(hoy)) && (await modulo.diaAbierto(hoy))) {
        setOferta({ rutinaId });
      }
    } catch {
      // La oferta es un plus: si falla, el guardado ya ocurrió.
    }
  }

  async function aplicarAHoy() {
    if (!oferta) return;
    setError(null);
    try {
      await modulo.aplicarPlantillaAHoy(oferta.rutinaId);
      setOferta(null);
      setAplicado(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo aplicar al día de hoy.");
    }
  }

  async function borrar() {
    if (!borrando) return;
    setError(null);
    try {
      await modulo.eliminarRutina(borrando.id);
      setBorrando(null);
      if (formacion?.rutina?.id === borrando.id) setFormacion(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo eliminar la rutina.");
    }
  }

  return (
    <section className="flex flex-col gap-4 pb-24 md:pb-8" aria-label="Rutina">
      <p className="text-tenue">
        Plantillas de pasos para cada día de la semana. Los días ya abiertos no cambian al editar
        una plantilla.
      </p>

      {error && <Aviso tipo="error">{error}</Aviso>}
      {aplicado && (
        <Aviso tipo="info">Cambios aplicados al día de hoy.</Aviso>
      )}

      {oferta && (
        <div role="status" className="rounded-2xl border border-borde bg-superficie p-4">
          <p>
            El día de hoy ya tiene pasos abiertos: los cambios de la plantilla no lo reescriben.
          </p>
          <div className="mt-3 flex gap-2">
            <Boton onClick={() => void aplicarAHoy()}>Aplicar a este día</Boton>
            <Boton variante="enlace" onClick={() => setOferta(null)}>
              Ahora no
            </Boton>
          </div>
        </div>
      )}

      {borrando && (
        <div role="alert" className="rounded-2xl border border-borde bg-superficie p-4">
          <p>
            ¿Eliminar "{nombreRutina(borrando)}"? Los días ya abiertos no cambian: solo dejan de
            generar pasos en el futuro.
          </p>
          <div className="mt-3 flex gap-2">
            <Boton onClick={() => void borrar()}>Eliminar</Boton>
            <Boton variante="enlace" onClick={() => setBorrando(null)}>
              Cancelar
            </Boton>
          </div>
        </div>
      )}

      {formacion ? (
        <FormularioRutina
          modulo={modulo}
          rutina={formacion.rutina}
          pasosIniciales={formacion.rutina ? pasosDe(formacion.rutina.id) : []}
          otrasRutinas={rutinas}
          alGuardar={(rutinaId, dias) => void alGuardar(rutinaId, dias)}
          alCancelar={() => setFormacion(null)}
        />
      ) : (
        <>
          {plantillas === null ? (
            <p role="status" className="text-tenue">
              Cargando…
            </p>
          ) : rutinas.length === 0 ? (
            <div className="rounded-2xl bg-superficie p-6 text-center text-tenue">
              Todavía no hay rutinas. Creá una para organizar los pasos del día.
            </div>
          ) : (
            <ul className="flex flex-col gap-3">
              {rutinas.map((rutina) => (
                <TarjetaRutina
                  key={rutina.id}
                  rutina={rutina}
                  pasos={pasosDe(rutina.id)}
                  onEditar={() => setFormacion({ rutina })}
                  onEliminar={() => setBorrando(rutina)}
                />
              ))}
            </ul>
          )}
          <div>
            <Boton onClick={() => setFormacion({ rutina: null })}>Nueva rutina</Boton>
          </div>
        </>
      )}
    </section>
  );
}

/** Tarjeta de la lista: nombre, días de la semana y pasos con su hora. */
function TarjetaRutina({
  rutina,
  pasos,
  onEditar,
  onEliminar,
}: {
  rutina: FilaRutina;
  pasos: FilaPasoPlantilla[];
  onEditar: () => void;
  onEliminar: () => void;
}) {
  return (
    <li className="rounded-2xl border border-borde bg-superficie p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="truncate font-semibold">{nombreRutina(rutina)}</h2>
          <div
            className="mt-1.5 flex gap-1"
            role="img"
            aria-label={`Días: ${rutina.dias_semana
              .map((iso) => DIAS.find((d) => d.iso === iso)?.nombre ?? iso)
              .join(", ")}`}
          >
            {DIAS.map((dia) => (
              <span
                key={dia.iso}
                aria-hidden
                className={`flex size-6 items-center justify-center rounded-full text-[11px] font-semibold ${
                  rutina.dias_semana.includes(dia.iso)
                    ? "bg-acento text-sobre-acento"
                    : "bg-fondo text-tenue"
                }`}
              >
                {dia.corto}
              </span>
            ))}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end">
          <Boton variante="enlace" onClick={onEditar}>
            Editar
          </Boton>
          <Boton variante="enlace" onClick={onEliminar}>
            Eliminar
          </Boton>
        </div>
      </div>
      {pasos.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1.5 border-t border-borde pt-3">
          {pasos.map((paso) => (
            <li key={paso.id} className="flex items-baseline gap-2 text-sm">
              <span className="font-semibold tabular-nums">{paso.hora}</span>
              <span className="min-w-0 flex-1 truncate">
                {ETIQUETAS_TIPO[paso.tipo]}
                {paso.subtipo_esperado
                  ? ` · ${ETIQUETAS_SUBTIPO[paso.subtipo_esperado] ?? paso.subtipo_esperado}`
                  : ""}
                {paso.etiqueta ? ` · ${paso.etiqueta}` : ""}
              </span>
              <span className="shrink-0 text-tenue">
                ±{paso.tolerancia_min} min
                {paso.avisar ? " · avisa" : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}