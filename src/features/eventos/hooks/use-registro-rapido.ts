import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ConfiguracionPanal,
  ConfiguracionToma,
  ModuloEventos,
  Registrado,
} from "../application/eventos";

export type TipoRapido = "toma" | "pañal" | "sueño";

/** Cuánto queda el aviso con "Deshacer" antes de descartarse solo. */
const ESPERA_DESHACER_MS = 8_000;

export interface RegistroRapido {
  registrar: (tipo: TipoRapido) => Promise<void>;
  /** Tipo cuyo selector corto está abierto (primer toque sin antecedente). */
  selector: Exclude<TipoRapido, "sueño"> | null;
  elegir: (config: ConfiguracionToma | ConfiguracionPanal) => Promise<void>;
  cancelarSelector: () => void;
  ultimo: Registrado | null;
  deshacer: () => Promise<void>;
  error: string | null;
}

/**
 * Orquesta el registro rápido de un toque: usa la última configuración de cada
 * tipo y, si no hay antecedente, abre un selector corto para fijarla. Guarda el
 * último registro para ofrecer "Deshacer" sin confirmaciones previas.
 */
export function useRegistroRapido(modulo: ModuloEventos): RegistroRapido {
  const [selector, setSelector] = useState<RegistroRapido["selector"]>(null);
  const [ultimo, setUltimo] = useState<Registrado | null>(null);
  const [error, setError] = useState<string | null>(null);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  const avisar = useCallback((registro: Registrado) => {
    setUltimo(registro);
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = setTimeout(() => setUltimo(null), ESPERA_DESHACER_MS);
  }, []);

  useEffect(
    () => () => {
      if (temporizador.current) clearTimeout(temporizador.current);
    },
    [],
  );

  const registrarTipo = useCallback(
    async (tipo: Exclude<TipoRapido, "sueño">) => {
      const configuraciones = await modulo.ultimaConfiguracion();
      if (tipo === "toma") {
        const previa = configuraciones.toma;
        if (!previa) {
          // Primer toque de ese tipo: el selector corto fija la configuración.
          setSelector("toma");
          return;
        }
        avisar(await modulo.registrarToma(previa));
        return;
      }
      const previa = configuraciones.panal;
      if (!previa) {
        setSelector("pañal");
        return;
      }
      avisar(await modulo.registrarPanal(previa));
    },
    [modulo, avisar],
  );

  const registrar = useCallback(
    async (tipo: TipoRapido) => {
      setError(null);
      try {
        if (tipo === "sueño") {
          avisar(await modulo.alternarSueno());
          return;
        }
        await registrarTipo(tipo);
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudo registrar. Probá de nuevo.");
      }
    },
    [modulo, avisar, registrarTipo],
  );

  const elegir = useCallback(
    async (config: ConfiguracionToma | ConfiguracionPanal) => {
      const tipo = selector;
      setSelector(null);
      if (!tipo) return;
      setError(null);
      try {
        if (tipo === "toma") {
          avisar(await modulo.registrarToma(config as ConfiguracionToma));
        } else {
          avisar(await modulo.registrarPanal(config as ConfiguracionPanal));
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudo registrar. Probá de nuevo.");
      }
    },
    [selector, modulo, avisar],
  );

  const deshacer = useCallback(async () => {
    if (!ultimo) return;
    const registro = ultimo;
    setUltimo(null);
    if (temporizador.current) clearTimeout(temporizador.current);
    setError(null);
    try {
      await modulo.deshacer(registro);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo deshacer. Probá de nuevo.");
    }
  }, [ultimo, modulo]);

  return {
    registrar,
    selector,
    elegir,
    cancelarSelector: () => setSelector(null),
    ultimo,
    deshacer,
    error,
  };
}