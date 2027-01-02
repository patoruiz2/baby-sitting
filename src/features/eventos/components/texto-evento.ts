import type { FilaEvento } from "../../../platform/servidor";
import type { Registrado } from "../application/eventos";
import { formatearNumero } from "../../../shared/lib/numeros";
import { duracionCorta } from "../../../shared/lib/tiempo";

const LADOS: Record<string, string> = { izq: "izquierdo", der: "derecho", ambos: "ambos" };
const CONTENIDOS_BIBERON: Record<string, string> = {
  leche_materna: "leche materna",
  fórmula: "fórmula",
};
const CONTENIDOS_PANAL: Record<string, string> = { pis: "pis", popo: "popo", ambos: "ambos" };
const METODOS_TEMP: Record<string, string> = {
  axilar: "axilar",
  rectal: "rectal",
  ótico: "ótico",
  frontal: "frontal",
};
const INTENSIDADES: Record<string, string> = {
  leve: "leve",
  moderada: "moderada",
  fuerte: "fuerte",
};
const CATEGORIAS_NOTA: Record<string, string> = {
  hito: "hito",
  vacuna: "vacuna",
  otro: "otro",
};

/** Texto visible del evento para la línea cronológica y los avisos. */
export function describirEvento(fila: FilaEvento): string {
  switch (fila.tipo) {
    case "toma": {
      if (fila.subtipo === "pecho") {
        const { lado } = fila.datos as { lado: string };
        return `Toma de pecho (${LADOS[lado] ?? lado})`;
      }
      const { volumen_ml, contenido } = fila.datos as { volumen_ml: number; contenido: string };
      return `Biberón de ${volumen_ml} ml (${CONTENIDOS_BIBERON[contenido] ?? contenido})`;
    }
    case "pañal": {
      const { contenido } = fila.datos as { contenido: string };
      return `Pañal (${CONTENIDOS_PANAL[contenido] ?? contenido})`;
    }
    case "sueño": {
      if (fila.termina_en === null) return "Durmiendo";
      const minutos =
        (new Date(fila.termina_en).getTime() - new Date(fila.ocurrido_en).getTime()) / 60_000;
      const finEstimado = (fila.datos as { fin_estimado: boolean }).fin_estimado;
      return `Durmió ${duracionCorta(minutos)}${finEstimado ? " (fin estimado)" : ""}`;
    }
    case "salud": {
      if (fila.subtipo === "medicación") {
        const { nombre, dosis, unidad, via } = fila.datos as {
          nombre: string;
          dosis: number;
          unidad: string;
          via?: string;
        };
        const detalle = via ? ` · ${via}` : "";
        return `Medicación: ${nombre} ${formatearNumero(dosis, 1)} ${unidad}${detalle}`;
      }
      if (fila.subtipo === "temperatura") {
        const { valor_c, metodo } = fila.datos as { valor_c: number; metodo?: string };
        const detalle = metodo ? ` (${METODOS_TEMP[metodo] ?? metodo})` : "";
        return `Temperatura: ${formatearNumero(valor_c, 1)} °C${detalle}`;
      }
      const { descripcion, intensidad } = fila.datos as {
        descripcion: string;
        intensidad?: string;
      };
      const detalle = intensidad ? ` (${INTENSIDADES[intensidad] ?? intensidad})` : "";
      return `Síntoma: ${descripcion}${detalle}`;
    }
    case "crecimiento": {
      // `typeof` y no `!== undefined`: un null de JSON (filas viejas o payloads
      // malformados) no debe mostrarse como "0,0"; el servidor ya lo rechaza.
      const { peso_kg, talla_cm, perimetro_cm } = fila.datos as {
        peso_kg?: number | null;
        talla_cm?: number | null;
        perimetro_cm?: number | null;
      };
      const partes: string[] = [];
      if (typeof peso_kg === "number") partes.push(`${formatearNumero(peso_kg, 1)} kg`);
      if (typeof talla_cm === "number") partes.push(`${formatearNumero(talla_cm, 1)} cm`);
      if (typeof perimetro_cm === "number")
        partes.push(`${formatearNumero(perimetro_cm, 1)} cm`);
      return `Crecimiento: ${partes.join(" · ")}`;
    }
    case "nota": {
      const { texto, categoria } = fila.datos as { texto: string; categoria: string };
      const corta = texto.length > 60 ? `${texto.slice(0, 60)}…` : texto;
      return `Nota (${CATEGORIAS_NOTA[categoria] ?? categoria}): ${corta}`;
    }
  }
}

/** Texto del aviso con "Deshacer" tras una acción de registro rápido. */
export function describirAviso(registro: Registrado): string {
  if (registro.fueCierre) return "Sueño terminado.";
  if (registro.evento.tipo === "sueño") return "Sueño iniciado.";
  return `${describirEvento(registro.evento)} registrado.`;
}