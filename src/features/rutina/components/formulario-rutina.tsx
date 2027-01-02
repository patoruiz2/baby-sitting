import { useRef, useState } from "react";
import type {
  FilaPasoPlantilla,
  FilaRutina,
  SubtipoEvento,
  ToleranciaRutina,
  TipoEvento,
} from "../../../platform/servidor";
import { Aviso } from "../../../shared/ui/aviso";
import { Boton } from "../../../shared/ui/boton";
import { Campo, CampoSelector } from "../../../shared/ui/campo";
import type { ModuloRutina } from "../application/rutina";
import {
  DIAS,
  SUBTIPOS_POR_TIPO,
  TOLERANCIAS_OPCIONES,
  nombreDia,
} from "./texto-rutina";

const TIPOS: TipoEvento[] = ["toma", "pañal", "sueño", "salud", "crecimiento", "nota"];

/** Un paso en edición: los existentes llevan su id; los nuevos, null. */
interface PasoBorrador {
  id: string | null;
  tipo: TipoEvento;
  subtipo_esperado: SubtipoEvento;
  /** Reloj de pared local `HH:MM` (D6). */
  hora: string;
  /** Texto del campo numérico; "" = sin duración. */
  duracion: string;
  etiqueta: string;
  tolerancia: ToleranciaRutina;
  avisar: boolean;
}

function borradorDe(paso: FilaPasoPlantilla): PasoBorrador {
  return {
    id: paso.id,
    tipo: paso.tipo,
    subtipo_esperado: paso.subtipo_esperado,
    hora: paso.hora,
    duracion: paso.duracion_min === null ? "" : String(paso.duracion_min),
    etiqueta: paso.etiqueta ?? "",
    tolerancia: paso.tolerancia_min,
    avisar: paso.avisar,
  };
}

function borradorNuevo(): PasoBorrador {
  return {
    id: null,
    tipo: "toma",
    subtipo_esperado: null,
    hora: "08:00",
    duracion: "",
    etiqueta: "",
    tolerancia: 60,
    avisar: false,
  };
}

interface Props {
  modulo: ModuloRutina;
  /** Rutina en edición; null = rutina nueva. */
  rutina: FilaRutina | null;
  /** Pasos de plantilla de la rutina en edición (para el diff al guardar). */
  pasosIniciales: FilaPasoPlantilla[];
  /** Demás rutinas del bebé: un día no puede pisarlas (criterio 1). */
  otrasRutinas: FilaRutina[];
  alGuardar: (rutinaId: string, dias: number[]) => void;
  alCancelar: () => void;
}

/**
 * Alta y edición de una rutina: nombre opcional, días de la semana con chips
 * toggle (un día ocupado se reclama de la otra rutina con aviso) y lista
 * ordenable de pasos. Al guardar se diffean los pasos: borrados lógicos,
 * parches de los existentes y altas de los nuevos.
 */
export function FormularioRutina({
  modulo,
  rutina,
  pasosIniciales,
  otrasRutinas,
  alGuardar,
  alCancelar,
}: Props) {
  const [nombre, setNombre] = useState(rutina?.nombre ?? "");
  const [dias, setDias] = useState<number[]>(rutina?.dias_semana ?? []);
  const [pasos, setPasos] = useState<PasoBorrador[]>(() => pasosIniciales.map(borradorDe));
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  // Días que esta rutina reclama de otra rutina y que todavía no se guardaron.
  // Se aplican recién al guardar (ver `guardar`), así "Cancelar" no deja el día
  // huérfano en la otra rutina (hallazgo de QA). No se renderizan —el aviso lo
  // da `aviso`— y sólo se leen en handlers, así que viven en un ref.
  const reclamos = useRef<Map<string, number[]>>(new Map());

  /** Un día pertenece a lo sumo una rutina: si está ocupado, se reclama.
   *  El reclamo se guarda en `reclamos` (no se escribe hasta `guardar`), así
   *  deseleccionar el día o cancelar el formulario lo descarta (hallazgo QA). */
  function alternarDia(dia: number) {
    if (dias.includes(dia)) {
      // Deseleccionar: sale de esta rutina y se cancela el reclamo pendiente
      // de ese día (si lo había), para que no se aplique al guardar.
      setDias(dias.filter((d) => d !== dia));
      for (const [otraId, diasReclamados] of [...reclamos.current.entries()]) {
        if (diasReclamados.includes(dia)) {
          const restantes = diasReclamados.filter((d) => d !== dia);
          if (restantes.length === 0) reclamos.current.delete(otraId);
          else reclamos.current.set(otraId, restantes);
        }
      }
      setAviso(null);
      return;
    }
    // Seleccionar: si otra rutina ocupa el día, se reclama (se aplica al
    // guardar); si no, el día está libre y sólo se agrega.
    const otra = otrasRutinas.find(
      (r) => r.id !== rutina?.id && r.eliminado_en === null && r.dias_semana.includes(dia),
    );
    if (otra) {
      const previos = reclamos.current.get(otra.id) ?? [];
      reclamos.current.set(otra.id, [...previos, dia].sort((a, b) => a - b));
      setAviso(
        `${nombreDia(dia)} pasó de "${otra.nombre ?? "rutina sin nombre"}" a esta rutina.`,
      );
    } else {
      setAviso(null);
    }
    setDias((prev) => [...prev, dia].sort((a, b) => a - b));
  }

  function cambiarPaso(indice: number, cambios: Partial<PasoBorrador>) {
    setPasos((prev) => prev.map((p, i) => (i === indice ? { ...p, ...cambios } : p)));
  }

  function moverPaso(indice: number, direccion: -1 | 1) {
    const destino = indice + direccion;
    if (destino < 0 || destino >= pasos.length) return;
    setPasos((prev) => {
      const nuevos = [...prev];
      const temporal = nuevos[indice]!;
      nuevos[indice] = nuevos[destino]!;
      nuevos[destino] = temporal;
      return nuevos;
    });
  }

  async function guardar() {
    setGuardando(true);
    setError(null);
    try {
      // Los días reclamados de otras rutinas se aplican acá (no al tocar el
      // chip), así "Cancelar" no deja el día huérfano en la otra rutina. Cada
      // reclamo toca una rutina distinta, así que van en paralelo; el resto del
      // guardado espera a que todas aterricen antes de crear/editar la rutina.
      const otrasPorId = new Map(otrasRutinas.map((r) => [r.id, r]));
      await Promise.all(
        [...reclamos.current.entries()].flatMap(([otraId, diasReclamados]) => {
          const otra = otrasPorId.get(otraId);
          if (!otra || otra.eliminado_en !== null) return [];
          return [
            modulo.actualizarRutina(
              otra.id,
              otra.nombre,
              otra.dias_semana.filter((d) => !diasReclamados.includes(d)),
            ),
          ];
        }),
      );
      const nombreLimpio = nombre.trim() === "" ? null : nombre.trim();
      let rutinaId = rutina?.id ?? null;
      if (rutinaId) {
        await modulo.actualizarRutina(rutinaId, nombreLimpio, dias);
      } else {
        rutinaId = (await modulo.crearRutina(nombreLimpio, dias)).id;
      }
      // Diff de pasos: los que se fueron se borran lógicamente, los que
      // quedan se parchean y los nuevos se crean; el orden lo fija la posición.
      // Cada escritura toca una fila distinta (Dexie serializa sus transacciones
      // y el sync es single-flight), así que cada lote va en paralelo; los
      // borrados se completan antes de los parches/altos, como antes.
      const conservados = new Set(pasos.map((p) => p.id).filter((id) => id !== null));
      await Promise.all(
        pasosIniciales
          .filter((original) => !conservados.has(original.id))
          .map((original) => modulo.eliminarPaso(original.id)),
      );
      await Promise.all(
        pasos.map((p, indice) => {
          const campos = {
            tipo: p.tipo,
            subtipo_esperado: p.subtipo_esperado,
            hora: p.hora,
            duracion_min: p.duracion.trim() === "" ? null : Number(p.duracion),
            etiqueta: p.etiqueta.trim() === "" ? null : p.etiqueta.trim(),
            orden: indice,
            tolerancia_min: p.tolerancia,
            avisar: p.avisar,
          };
          return p.id ? modulo.actualizarPaso(p.id, campos) : modulo.crearPaso(rutinaId!, campos);
        }),
      );
      alGuardar(rutinaId!, dias);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar la rutina.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4 rounded-2xl border border-borde bg-superficie p-4"
      aria-label={rutina ? "Editar rutina" : "Nueva rutina"}
      onSubmit={(e) => {
        e.preventDefault();
        void guardar();
      }}
    >
      <h2 className="text-lg font-semibold">{rutina ? "Editar rutina" : "Nueva rutina"}</h2>

      <Campo
        etiqueta="Nombre (opcional)"
        placeholder="Ej.: Semana"
        value={nombre}
        maxLength={80}
        onChange={(e) => setNombre(e.target.value)}
      />

      <fieldset>
        <legend className="font-medium">Días de la semana</legend>
        <div className="mt-2 grid grid-cols-7 gap-1">
          {DIAS.map((dia) => (
            <button
              key={dia.iso}
              type="button"
              aria-pressed={dias.includes(dia.iso)}
              aria-label={dia.nombre}
              onClick={() => void alternarDia(dia.iso)}
              className={`min-h-11 rounded-xl border text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento ${
                dias.includes(dia.iso)
                  ? "border-acento bg-acento text-sobre-acento"
                  : "border-borde bg-fondo text-texto"
              }`}
            >
              {dia.corto}
            </button>
          ))}
        </div>
        {aviso && (
          <p role="status" className="mt-2 text-sm text-tenue">
            {aviso}
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend className="font-medium">Pasos</legend>
        <div className="mt-2 flex flex-col gap-3">
          {pasos.length === 0 && (
            <p className="text-sm text-tenue">
              Sin pasos: la rutina solo marca el día. Agregá pasos para esperar hechos.
            </p>
          )}
          {pasos.map((paso, indice) => (
            <PasoEditor
              key={paso.id ?? `nuevo-${indice}`}
              paso={paso}
              indice={indice}
              total={pasos.length}
              onCambiar={(cambios) => cambiarPaso(indice, cambios)}
              onMover={(direccion) => moverPaso(indice, direccion)}
              onQuitar={() => setPasos((prev) => prev.filter((_, i) => i !== indice))}
            />
          ))}
        </div>
        <div className="mt-3">
          <Boton variante="enlace" onClick={() => setPasos((prev) => [...prev, borradorNuevo()])}>
            Agregar paso
          </Boton>
        </div>
      </fieldset>

      {error && <Aviso tipo="error">{error}</Aviso>}

      <div className="flex gap-2">
        <Boton type="submit" disabled={guardando}>
          Guardar rutina
        </Boton>
        <button
          type="button"
          className="min-h-12 rounded-xl border border-borde bg-fondo px-4 font-semibold text-texto"
          onClick={alCancelar}
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}

/** Fila de edición de un paso: campos + mover arriba/abajo + quitar. */
function PasoEditor({
  paso,
  indice,
  total,
  onCambiar,
  onMover,
  onQuitar,
}: {
  paso: PasoBorrador;
  indice: number;
  total: number;
  onCambiar: (cambios: Partial<PasoBorrador>) => void;
  onMover: (direccion: -1 | 1) => void;
  onQuitar: () => void;
}) {
  const subtipos = SUBTIPOS_POR_TIPO[paso.tipo];
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-borde bg-fondo p-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">Paso {indice + 1}</p>
        <div className="flex gap-1">
          <button
            type="button"
            aria-label="Subir paso"
            disabled={indice === 0}
            onClick={() => onMover(-1)}
            className="min-h-11 min-w-11 rounded-lg px-2 disabled:opacity-40"
          >
            ↑
          </button>
          <button
            type="button"
            aria-label="Bajar paso"
            disabled={indice === total - 1}
            onClick={() => onMover(1)}
            className="min-h-11 min-w-11 rounded-lg px-2 disabled:opacity-40"
          >
            ↓
          </button>
          <button
            type="button"
            aria-label="Quitar paso"
            onClick={onQuitar}
            className="min-h-11 rounded-lg px-2 text-error"
          >
            Quitar
          </button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Campo
          etiqueta="Hora"
          type="time"
          value={paso.hora}
          onChange={(e) => onCambiar({ hora: e.target.value })}
        />
        <CampoSelector
          etiqueta="Tipo"
          opciones={TIPOS}
          value={paso.tipo}
          onChange={(e) => {
            const tipo = e.target.value as TipoEvento;
            // El subtipo solo aplica a toma y salud (D3); al cambiar de tipo se limpia.
            onCambiar({ tipo, subtipo_esperado: null });
          }}
        />
        {subtipos && (
          <CampoSelector
            etiqueta="Subtipo esperado"
            ayuda="Vacío: basta el tipo para emparejar."
            opciones={[...subtipos]}
            opcionVacia="Cualquiera"
            value={paso.subtipo_esperado ?? ""}
            onChange={(e) =>
              onCambiar({ subtipo_esperado: (e.target.value || null) as SubtipoEvento })
            }
          />
        )}
        <Campo
          etiqueta="Duración (min, opcional)"
          inputMode="numeric"
          placeholder="Ej.: 20"
          value={paso.duracion}
          onChange={(e) => onCambiar({ duracion: e.target.value })}
        />
        <CampoSelector
          etiqueta="Tolerancia"
          opciones={TOLERANCIAS_OPCIONES.map(String)}
          value={String(paso.tolerancia)}
          onChange={(e) => onCambiar({ tolerancia: Number(e.target.value) as ToleranciaRutina })}
        />
        <Campo
          etiqueta="Etiqueta (opcional)"
          placeholder="Ej.: before sleep"
          value={paso.etiqueta}
          maxLength={80}
          onChange={(e) => onCambiar({ etiqueta: e.target.value })}
        />
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={paso.avisar}
          onChange={(e) => onCambiar({ avisar: e.target.checked })}
          className="size-5 accent-acento"
        />
        Avisar en este paso
      </label>
    </div>
  );
}