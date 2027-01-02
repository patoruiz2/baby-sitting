import { useState } from "react";
import type { Reloj } from "../../../platform/reloj";
import type { CategoriaNota, FilaEvento } from "../../../platform/servidor";
import { formatearNumero } from "../../../shared/lib/numeros";
import { fechaHoraAInstante, momentoLocal } from "../../../shared/lib/tiempo";
import type { ModuloEventos } from "../application/eventos";
import { MARGEN_RELOJ_MS, NOTA_MAX, parsearNumero } from "../application/validacion";

export type TipoFormulario = "salud" | "crecimiento" | "nota";
export type SubtipoSaludFormulario = "medicación" | "temperatura" | "síntoma";

/** Campos del formulario siempre como texto; el parseo ocurre al enviar. */
export type CamposFormulario = Record<string, string>;

/** Lee un campo garantizando string (el índice de Record puede dar undefined). */
function textoDe(campos: CamposFormulario, nombre: string): string {
  return campos[nombre] ?? "";
}

export interface OpcionesFormulario {
  modulo: ModuloEventos;
  tipo: TipoFormulario;
  /** Subtipo de Salud; fijo en corrección (no se puede cambiar el subtipo). */
  subtipoInicial?: SubtipoSaludFormulario;
  /** Evento a corregir: precarga el formulario y bloquea tipo/subtipo. */
  evento?: FilaEvento;
  reloj: Reloj;
  zonaHoraria: string;
  alGuardar: () => void;
}

type Errores = Record<string, string>;

function camposIniciales(tipo: TipoFormulario, subtipo: SubtipoSaludFormulario): CamposFormulario {
  if (tipo === "salud") {
    if (subtipo === "medicación") return { nombre: "", dosis: "", unidad: "mg", via: "" };
    if (subtipo === "temperatura") return { valor_c: "", metodo: "" };
    return { descripcion: "", intensidad: "" };
  }
  if (tipo === "crecimiento") return { peso_kg: "", talla_cm: "", perimetro_cm: "" };
  return { texto: "", categoria: "otro" };
}

/** Precarga los campos desde `datos` de un evento existente (modo corrección). */
function camposDesdeEvento(evento: FilaEvento): CamposFormulario {
  const d = evento.datos as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" ? formatearNumero(v, 1) : "");
  const txt = (v: unknown) => (typeof v === "string" ? v : "");
  switch (evento.tipo) {
    case "salud":
      if (evento.subtipo === "medicación")
        return {
          nombre: txt(d.nombre),
          dosis: num(d.dosis),
          unidad: txt(d.unidad) || "mg",
          via: txt(d.via),
        };
      if (evento.subtipo === "temperatura")
        return { valor_c: num(d.valor_c), metodo: txt(d.metodo) };
      return { descripcion: txt(d.descripcion), intensidad: txt(d.intensidad) };
    case "crecimiento":
      return {
        peso_kg: num(d.peso_kg),
        talla_cm: num(d.talla_cm),
        perimetro_cm: num(d.perimetro_cm),
      };
    case "nota":
      return { texto: txt(d.texto), categoria: txt(d.categoria) || "otro" };
    default:
      return {};
  }
}

/** Resultado de validar los campos de un tipo: o los datos, o los errores. */
type Construido = { ok: true; datos: Record<string, unknown> } | { ok: false; errores: Errores };

/** Exportada sólo para pruebas: la validación de campos vive aquí y no en la UI. */
export function construirCampos(
  tipo: TipoFormulario,
  subtipo: SubtipoSaludFormulario,
  campos: CamposFormulario,
): Construido {
  if (tipo === "salud") {
    if (subtipo === "medicación") {
      const errores: Errores = {};
      const nombre = textoDe(campos, "nombre").trim();
      if (nombre === "") errores.nombre = "Ingresá el nombre de la medicación.";
      else if (nombre.length > 80)
        errores.nombre = "El nombre no puede superar los 80 caracteres.";
      const dosis = parsearNumero(textoDe(campos, "dosis"), 0.1, 100_000, 1);
      if (dosis === null) errores.dosis = "Ingresá una dosis válida, mayor a 0.";
      const via = textoDe(campos, "via").trim();
      if (via.length > 80) errores.via = "La vía no puede superar los 80 caracteres.";
      if (Object.keys(errores).length > 0) return { ok: false, errores };
      return {
        ok: true,
        datos: {
          nombre,
          dosis,
          unidad: textoDe(campos, "unidad"),
          ...(via !== "" ? { via } : {}),
        },
      };
    }
    if (subtipo === "temperatura") {
      const errores: Errores = {};
      const valor = parsearNumero(textoDe(campos, "valor_c"), 25, 45, 1);
      if (valor === null)
        errores.valor_c = "Ingresá una temperatura entre 25 y 45 °C, con un decimal.";
      if (Object.keys(errores).length > 0) return { ok: false, errores };
      const metodo = textoDe(campos, "metodo");
      return { ok: true, datos: { valor_c: valor, ...(metodo !== "" ? { metodo } : {}) } };
    }
    const errores: Errores = {};
    const descripcion = textoDe(campos, "descripcion").trim();
    if (descripcion === "") errores.descripcion = "Ingresá la descripción del síntoma.";
    else if (descripcion.length > 250)
      errores.descripcion = "La descripción no puede superar los 250 caracteres.";
    if (Object.keys(errores).length > 0) return { ok: false, errores };
    const intensidad = textoDe(campos, "intensidad");
    return { ok: true, datos: { descripcion, ...(intensidad !== "" ? { intensidad } : {}) } };
  }
  if (tipo === "crecimiento") {
    const errores: Errores = {};
    const pesoTexto = textoDe(campos, "peso_kg").trim();
    const tallaTexto = textoDe(campos, "talla_cm").trim();
    const perimetroTexto = textoDe(campos, "perimetro_cm").trim();
    // Campo vacío: ausente (los tres son opcionales, pero hace falta al menos
    // uno). `parsearNumero` devuelve `null` si el texto no parsea: comparar con
    // `undefined` no catchaba los inválidos y los guardaba como null en `datos`.
    const peso = pesoTexto === "" ? undefined : parsearNumero(pesoTexto, 0.5, 50, 1);
    const talla = tallaTexto === "" ? undefined : parsearNumero(tallaTexto, 30, 120, 1);
    const perimetro =
      perimetroTexto === "" ? undefined : parsearNumero(perimetroTexto, 20, 60, 1);
    if (peso === null) errores.peso_kg = "Peso entre 0,5 y 50 kg, con un decimal.";
    if (talla === null) errores.talla_cm = "Talla entre 30 y 120 cm, con un decimal.";
    if (perimetro === null)
      errores.perimetro_cm = "Perímetro entre 20 y 60 cm, con un decimal.";
    if (peso === undefined && talla === undefined && perimetro === undefined)
      errores.crecimiento = "Ingresá al menos un valor: peso, talla o perímetro.";
    if (Object.keys(errores).length > 0) return { ok: false, errores };
    return {
      ok: true,
      datos: {
        ...(peso !== undefined ? { peso_kg: peso } : {}),
        ...(talla !== undefined ? { talla_cm: talla } : {}),
        ...(perimetro !== undefined ? { perimetro_cm: perimetro } : {}),
      },
    };
  }
  const errores: Errores = {};
  const texto = textoDe(campos, "texto").trim();
  if (texto === "") errores.texto = "Escribí la nota.";
  else if (texto.length > NOTA_MAX)
    errores.texto = `La nota no puede superar los ${NOTA_MAX} caracteres.`;
  if (Object.keys(errores).length > 0) return { ok: false, errores };
  return {
    ok: true,
    datos: { texto, categoria: textoDe(campos, "categoria") as CategoriaNota },
  };
}

/**
 * Estado y envío del formulario de alta o corrección de un evento secundario
 * (Salud, Crecimiento, Nota). Los campos viven como texto y se parsean al
 * enviar; los errores por campo y el error global quedan listos para la UI.
 */
export function useFormularioEvento(opciones: OpcionesFormulario) {
  const { modulo, tipo, evento, reloj, zonaHoraria, alGuardar } = opciones;
  const esCorreccion = evento !== undefined;
  const subtipoFijo: SubtipoSaludFormulario =
    (evento?.subtipo as SubtipoSaludFormulario | undefined) ?? opciones.subtipoInicial ?? "medicación";

  const momentoInicial = momentoLocal(
    evento ? new Date(evento.ocurrido_en) : reloj.ahora(),
    zonaHoraria,
  );
  const [subtipo, setSubtipo] = useState<SubtipoSaludFormulario>(subtipoFijo);
  const [campos, setCampos] = useState<CamposFormulario>(() =>
    evento ? camposDesdeEvento(evento) : camposIniciales(tipo, subtipoFijo),
  );
  const [hora, setHora] = useState(momentoInicial.hora);
  const [fecha] = useState(momentoInicial.fecha);
  const [notaLibre, setNotaLibre] = useState(evento?.nota ?? "");
  const [errores, setErrores] = useState<Errores>({});
  const [errorGlobal, setErrorGlobal] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const setCampo = (nombre: string, valor: string) => {
    setCampos((c) => ({ ...c, [nombre]: valor }));
    setErrores((e) => {
      if (!(nombre in e)) return e;
      const { [nombre]: _quitar, ...resto } = e;
      return resto;
    });
  };

  /** Lectura de un campo garantizando string (para la UI). */
  const campo = (nombre: string): string => campos[nombre] ?? "";

  /** Cambia el subtipo de Salud y reinicia los campos (sólo en alta). */
  const cambiarSubtipo = (nuevo: SubtipoSaludFormulario) => {
    setSubtipo(nuevo);
    setErrores({});
    if (!esCorreccion) setCampos(camposIniciales(tipo, nuevo));
  };

  const enviar = async () => {
    setErrores({});
    setErrorGlobal(null);
    setGuardando(true);
    try {
      const erroresLocal: Errores = {};
      const instante = fechaHoraAInstante(fecha, hora, zonaHoraria);
      if (Number.isNaN(instante.getTime())) {
        erroresLocal.hora = "Ingresá una hora válida.";
      } else if (instante.getTime() > reloj.ahora().getTime() + MARGEN_RELOJ_MS) {
        erroresLocal.hora = "La hora del evento no puede ser futura.";
      }

      const nota = notaLibre.trim();
      let notaOpcional: string | undefined;
      if (nota !== "") {
        if (nota.length > NOTA_MAX) {
          erroresLocal.notaLibre = `La nota no puede superar los ${NOTA_MAX} caracteres.`;
        } else {
          notaOpcional = nota;
        }
      }

      const construido = construirCampos(tipo, subtipo, campos);
      if (construido.ok === false) Object.assign(erroresLocal, construido.errores);

      if (Object.keys(erroresLocal).length > 0 || construido.ok === false) {
        setErrores(erroresLocal);
        setGuardando(false);
        return;
      }

      const opcionesRegistro = {
        ocurridoEn: instante,
        ...(notaOpcional !== undefined ? { nota: notaOpcional } : {}),
      };
      if (evento) {
        await modulo.corregirEvento(evento.id, {
          ocurridoEn: instante,
          datos: construido.datos as never,
          ...(notaOpcional !== undefined ? { nota: notaOpcional } : {}),
        });
      } else if (tipo === "salud") {
        await modulo.registrarSalud(
          { subtipo, ...construido.datos } as never,
          opcionesRegistro,
        );
      } else if (tipo === "crecimiento") {
        await modulo.registrarCrecimiento(construido.datos as never, opcionesRegistro);
      } else {
        await modulo.registrarNota(construido.datos as never, opcionesRegistro);
      }
      alGuardar();
    } catch (e) {
      setErrorGlobal(e instanceof Error ? e.message : "No se pudo guardar. Probá de nuevo.");
    } finally {
      setGuardando(false);
    }
  };

  return {
    esCorreccion,
    subtipo,
    cambiarSubtipo,
    campos,
    campo,
    setCampo,
    hora,
    setHora,
    notaLibre,
    setNotaLibre,
    errores,
    errorGlobal,
    enviar,
    guardando,
  };
}