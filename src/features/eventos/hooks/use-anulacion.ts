import { useCallback, useState } from "react";
import type { FilaEvento } from "../../../platform/servidor";
import type { ModuloEventos } from "../application/eventos";

export interface Anulacion {
  /** true mientras el paso de confirmación está abierto. */
  confirmando: boolean;
  abrir: () => void;
  cancelar: () => void;
  /** Anula el evento; resuelve true si quedó anulado (para cerrar la hoja). */
  confirmar: () => Promise<boolean>;
  error: string | null;
}

/**
 * Flujo de anulación desde la hoja de detalle: pide confirmación y, al
 * confirmar, anula el evento (es final: tombstone, no se borra ni se puede
 * corregir después).
 */
export function useAnulacion(modulo: ModuloEventos, evento: FilaEvento | null): Anulacion {
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirmar = useCallback(async (): Promise<boolean> => {
    if (!evento) return false;
    setError(null);
    try {
      await modulo.anularEvento(evento.id);
      setConfirmando(false);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo anular. Probá de nuevo.");
      return false;
    }
  }, [evento, modulo]);

  return {
    confirmando,
    abrir: () => setConfirmando(true),
    cancelar: () => setConfirmando(false),
    confirmar,
    error,
  };
}