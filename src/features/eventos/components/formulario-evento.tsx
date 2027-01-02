import type { Reloj } from "../../../platform/reloj";
import type { FilaEvento } from "../../../platform/servidor";
import { Boton } from "../../../shared/ui/boton";
import { Aviso } from "../../../shared/ui/aviso";
import { Campo, CampoSelector } from "../../../shared/ui/campo";
import { NOTA_MAX } from "../application/validacion";
import type { ModuloEventos } from "../application/eventos";
import { useFormularioEvento, type SubtipoSaludFormulario, type TipoFormulario } from "../hooks/use-formulario-evento";

const SUBTIPOS_SALUD: Array<{ valor: SubtipoSaludFormulario; etiqueta: string }> = [
  { valor: "medicación", etiqueta: "Medicación" },
  { valor: "temperatura", etiqueta: "Temperatura" },
  { valor: "síntoma", etiqueta: "Síntoma" },
];

const UNIDADES = ["mg", "ml", "gotas"];
const METODOS = ["axilar", "rectal", "ótico", "frontal"];
const INTENSIDADES = ["leve", "moderada", "fuerte"];
const CATEGORIAS = ["hito", "vacuna", "otro"];

const botonSubtipo =
  "min-h-12 rounded-xl border border-borde bg-fondo px-3 text-sm font-semibold text-texto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento";

function Contador({ valor, max }: { valor: string; max: number }) {
  return (
    <p className={`text-right text-xs ${valor.length > max ? "text-error" : "text-tenue"}`}>
      {valor.length}/{max}
    </p>
  );
}

/** Estado del formulario; cada grupo de campos es un componente que lo recibe. */
type Formulario = ReturnType<typeof useFormularioEvento>;

/** Título del formulario: el de corrección, o el del tipo en alta. */
function tituloDe(tipo: TipoFormulario, esCorreccion: boolean): string {
  if (esCorreccion) return "Corregir evento";
  if (tipo === "salud") return "Salud";
  if (tipo === "crecimiento") return "Crecimiento";
  return "Nota";
}

function CamposMedicacion({ f }: { f: Formulario }) {
  return (
    <>
      <Campo
        etiqueta="Nombre"
        placeholder="Ej.: Paracetamol"
        value={f.campo("nombre")}
        error={f.errores.nombre}
        onChange={(e) => f.setCampo("nombre", e.target.value)}
        maxLength={80}
      />
      <div className="grid grid-cols-2 gap-3">
        <Campo
          etiqueta="Dosis"
          inputMode="decimal"
          placeholder="Ej.: 37,5"
          value={f.campo("dosis")}
          error={f.errores.dosis}
          onChange={(e) => f.setCampo("dosis", e.target.value)}
        />
        <CampoSelector
          etiqueta="Unidad"
          opciones={UNIDADES}
          value={f.campo("unidad")}
          onChange={(e) => f.setCampo("unidad", e.target.value)}
        />
      </div>
      <Campo
        etiqueta="Vía (opcional)"
        placeholder="Ej.: oral"
        value={f.campo("via")}
        error={f.errores.via}
        onChange={(e) => f.setCampo("via", e.target.value)}
        maxLength={80}
      />
    </>
  );
}

function CamposTemperatura({ f }: { f: Formulario }) {
  return (
    <>
      <Campo
        etiqueta="Temperatura (°C)"
        inputMode="decimal"
        placeholder="Ej.: 37,5"
        value={f.campo("valor_c")}
        error={f.errores.valor_c}
        onChange={(e) => f.setCampo("valor_c", e.target.value)}
      />
      <CampoSelector
        etiqueta="Método (opcional)"
        opciones={METODOS}
        opcionVacia="Sin especificar"
        value={f.campo("metodo")}
        onChange={(e) => f.setCampo("metodo", e.target.value)}
      />
    </>
  );
}

function CamposSintoma({ f }: { f: Formulario }) {
  return (
    <>
      <Campo
        etiqueta="Descripción"
        placeholder="Ej.: congestión nasal"
        value={f.campo("descripcion")}
        error={f.errores.descripcion}
        onChange={(e) => f.setCampo("descripcion", e.target.value)}
        maxLength={250}
      />
      <CampoSelector
        etiqueta="Intensidad (opcional)"
        opciones={INTENSIDADES}
        opcionVacia="Sin especificar"
        value={f.campo("intensidad")}
        onChange={(e) => f.setCampo("intensidad", e.target.value)}
      />
    </>
  );
}

function CamposCrecimiento({ f }: { f: Formulario }) {
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Campo
          etiqueta="Peso (kg)"
          inputMode="decimal"
          placeholder="Ej.: 8,2"
          value={f.campo("peso_kg")}
          error={f.errores.peso_kg}
          onChange={(e) => f.setCampo("peso_kg", e.target.value)}
        />
        <Campo
          etiqueta="Talla (cm)"
          inputMode="decimal"
          placeholder="Ej.: 65,0"
          value={f.campo("talla_cm")}
          error={f.errores.talla_cm}
          onChange={(e) => f.setCampo("talla_cm", e.target.value)}
        />
        <Campo
          etiqueta="Perímetro (cm)"
          inputMode="decimal"
          placeholder="Ej.: 41,0"
          value={f.campo("perimetro_cm")}
          error={f.errores.perimetro_cm}
          onChange={(e) => f.setCampo("perimetro_cm", e.target.value)}
        />
      </div>
      {f.errores.crecimiento && <Aviso tipo="error">{f.errores.crecimiento}</Aviso>}
    </>
  );
}

function CamposNota({ f }: { f: Formulario }) {
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="nota-texto" className="font-medium">
          Texto
        </label>
        <textarea
          id="nota-texto"
          value={f.campo("texto")}
          onChange={(e) => f.setCampo("texto", e.target.value)}
          aria-invalid={f.errores.texto ? true : undefined}
          rows={4}
          maxLength={NOTA_MAX}
          className="min-h-24 w-full rounded-xl border border-borde bg-superficie px-3 text-base text-texto focus:outline-2 focus:outline-acento aria-invalid:border-error"
        />
        <Contador valor={f.campo("texto")} max={NOTA_MAX} />
        {f.errores.texto && (
          <p role="alert" className="text-sm text-error">
            {f.errores.texto}
          </p>
        )}
      </div>
      <CampoSelector
        etiqueta="Categoría"
        opciones={CATEGORIAS}
        value={f.campo("categoria")}
        onChange={(e) => f.setCampo("categoria", e.target.value)}
      />
    </>
  );
}

/** Nota libre opcional con contador (Salud y Crecimiento; las Nota no la llevan). */
function NotaLibre({ f }: { f: Formulario }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="nota-libre" className="font-medium">
        Nota (opcional)
      </label>
      <textarea
        id="nota-libre"
        value={f.notaLibre}
        onChange={(e) => f.setNotaLibre(e.target.value)}
        aria-invalid={f.errores.notaLibre ? true : undefined}
        rows={2}
        maxLength={NOTA_MAX}
        className="min-h-16 w-full rounded-xl border border-borde bg-superficie px-3 text-base text-texto focus:outline-2 focus:outline-acento aria-invalid:border-error"
      />
      <Contador valor={f.notaLibre} max={NOTA_MAX} />
      {f.errores.notaLibre && (
        <p role="alert" className="text-sm text-error">
          {f.errores.notaLibre}
        </p>
      )}
    </div>
  );
}

/** Campos según el tipo: Salud despliega según el subtipo elegido. */
function CamposPorTipo({ f, tipo }: { f: Formulario; tipo: TipoFormulario }) {
  if (tipo === "salud") {
    if (f.subtipo === "medicación") return <CamposMedicacion f={f} />;
    if (f.subtipo === "temperatura") return <CamposTemperatura f={f} />;
    return <CamposSintoma f={f} />;
  }
  if (tipo === "crecimiento") return <CamposCrecimiento f={f} />;
  return <CamposNota f={f} />;
}

/**
 * Formulario único de alta y corrección de un evento secundario (Salud,
 * Crecimiento, Nota). En corrección llega precargado y sin selector de
 * tipo/subtipo (esos campos son inmutables). La hora arranca en la actual y
 * es editable con precisión de minuto; los números aceptan coma o punto.
 */
export function FormularioEvento({
  modulo,
  tipo,
  subtipoInicial,
  evento,
  reloj,
  zonaHoraria,
  alGuardar,
  alCancelar,
}: {
  modulo: ModuloEventos;
  tipo: TipoFormulario;
  subtipoInicial?: SubtipoSaludFormulario;
  evento?: FilaEvento;
  reloj: Reloj;
  zonaHoraria: string;
  alGuardar: () => void;
  alCancelar?: () => void;
}) {
  const f = useFormularioEvento({ modulo, tipo, subtipoInicial, evento, reloj, zonaHoraria, alGuardar });
  const esSalud = tipo === "salud";
  const muestraNotaLibre = tipo !== "nota";

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void f.enviar();
      }}
    >
      <h2 className="text-lg font-semibold">{tituloDe(tipo, f.esCorreccion)}</h2>

      {f.errorGlobal && <Aviso tipo="error">{f.errorGlobal}</Aviso>}

      {/* Selector de subtipo de Salud, sólo en alta (en corrección es fijo). */}
      {esSalud && !f.esCorreccion && (
        <div className="grid grid-cols-3 gap-2" role="group" aria-label="Tipo de salud">
          {SUBTIPOS_SALUD.map((opcion) => (
            <button
              key={opcion.valor}
              type="button"
              aria-pressed={f.subtipo === opcion.valor}
              className={`${botonSubtipo} ${f.subtipo === opcion.valor ? "bg-acento text-sobre-acento" : ""}`}
              onClick={() => f.cambiarSubtipo(opcion.valor)}
            >
              {opcion.etiqueta}
            </button>
          ))}
        </div>
      )}

      <CamposPorTipo f={f} tipo={tipo} />

      <Campo
        etiqueta="Hora"
        type="time"
        value={f.hora}
        error={f.errores.hora}
        onChange={(e) => f.setHora(e.target.value)}
      />

      {muestraNotaLibre && <NotaLibre f={f} />}

      <div className="flex gap-2">
        <Boton type="submit" disabled={f.guardando}>
          {f.esCorreccion ? "Guardar corrección" : "Registrar"}
        </Boton>
        {alCancelar && (
          <button
            type="button"
            className="min-h-12 rounded-xl border border-borde bg-fondo px-4 font-semibold text-texto"
            onClick={alCancelar}
          >
            Cancelar
          </button>
        )}
      </div>
    </form>
  );
}