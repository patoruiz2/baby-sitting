import type { FilaEvento } from "../../../platform/servidor";
import type { Registrado } from "../application/eventos";
import { duracionCorta } from "../../../shared/lib/tiempo";

const LADOS: Record<string, string> = { izq: "izquierdo", der: "derecho", ambos: "ambos" };
const CONTENIDOS_BIBERON: Record<string, string> = {
  leche_materna: "leche materna",
  fórmula: "fórmula",
};
const CONTENIDOS_PANAL: Record<string, string> = { pis: "pis", popo: "popo", ambos: "ambos" };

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
  }
}

/** Texto del aviso con "Deshacer" tras una acción de registro rápido. */
export function describirAviso(registro: Registrado): string {
  if (registro.fueCierre) return "Sueño terminado.";
  if (registro.evento.tipo === "sueño") return "Sueño iniciado.";
  return `${describirEvento(registro.evento)} registrado.`;
}