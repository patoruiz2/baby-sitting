import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import type { FilaEvento, TipoEvento } from "../../../platform/servidor";
import type { Reloj } from "../../../platform/reloj";
import type { MotorSincronizacion } from "../../../platform/sincronizacion";
import { momentoLocal } from "../../../shared/lib/tiempo";
import { Aviso } from "../../../shared/ui/aviso";
import { Boton } from "../../../shared/ui/boton";
import type { ModuloEventos } from "../application/eventos";
import type { PasoDelDiaVista, PuenteRutinaUI } from "../application/puente-rutina";
import { useEstadoHoy } from "../hooks/use-estado-hoy";
import { useEstadoRutina } from "../hooks/use-estado-rutina";
import { useRegistroRapido } from "../hooks/use-registro-rapido";
import { useTicTac } from "../hooks/use-tic-tac";
import { AlertaSinRegistro } from "./alerta-sin-registro";
import { AvisoDeshacer } from "./aviso-deshacer";
import { BarraRegistro } from "./barra-registro";
import { Fichas } from "./fichas";
import { HeroEstado } from "./hero-estado";
import { HojaDetalleEvento } from "./hoja-detalle-evento";
import { IndicadorSincronizacion } from "./indicador-sincronizacion";
import { LineaCronologica } from "./linea-cronologica";
import { SelectorCorto } from "./selector-corto";
import { TarjetaAhoraToca } from "./tarjeta-ahora-toca";
import { describirPaso } from "./texto-paso";

/** Formularios existentes para los tipos que no son de un toque. */
const RUTA_MAS: Partial<Record<TipoEvento, string>> = {
  salud: "/mas/salud",
  crecimiento: "/mas/crecimiento",
  nota: "/mas/nota",
};

/**
 * Vista "Hoy": héroe de estado, fichas del día, tarjeta "Ahora toca", alerta
 * "Sin registro" y línea cronológica unificada (eventos + pasos del día,
 * ticket-05) sobre la réplica local. El registro rápido vive en la barra fija
 * inferior y el sync se muestra sin bloquear. Tocar un evento abre su hoja de
 * detalle (corregir o anular); "Más" lleva a los registros de Salud,
 * Crecimiento y Nota.
 */
export function VistaHoy({
  zonaHoraria,
  reloj,
  modulo,
  motor,
  rutina,
}: {
  zonaHoraria: string;
  reloj: Reloj;
  modulo: ModuloEventos;
  motor: MotorSincronizacion;
  rutina: PuenteRutinaUI;
}) {
  const estado = useEstadoHoy(modulo, motor);
  const registro = useRegistroRapido(modulo);
  const ahora = useTicTac(() => reloj.ahora(), 1_000);
  const navegar = useNavigate();
  const [seleccionado, setSeleccionado] = useState<FilaEvento | null>(null);

  // --- Rutina en "Hoy" (ticket-05) ------------------------------------------
  // La fecha sigue al tic-tac: al pasar la medianoche local se reabre el día.
  const fecha = momentoLocal(ahora, zonaHoraria).fecha;
  const estadoRutina = useEstadoRutina(rutina, motor, fecha);
  const sinRegistro = estadoRutina?.pasos.filter((p) => p.estado === "sin registro") ?? [];
  // Paso pendiente de vincular tras registrarse desde la alerta "Sin registro".
  // No se pinta en pantalla: vive en un ref para no redibujar por cada intento.
  const pendienteVinculo = useRef<PasoDelDiaVista | null>(null);
  const [avisoVinculo, setAvisoVinculo] = useState<string | null>(null);
  const [errorRutina, setErrorRutina] = useState<string | null>(null);
  const [noOcurrido, setNoOcurrido] = useState<PasoDelDiaVista | null>(null);

  // El registro rápido dejó su último evento: se vincula al paso pendiente y
  // se avisa del desvío (el evento se creó con la hora real actual). La bandera
  // `activo` cancela la corrida si el efecto se reejecuta antes de terminar.
  useEffect(() => {
    const paso = pendienteVinculo.current;
    const ultimo = registro.ultimo;
    if (!paso || !ultimo) return;
    pendienteVinculo.current = null;
    let activo = true;
    void (async () => {
      try {
        await rutina.vincularManual(paso.paso.id, ultimo.evento.id);
        if (!activo) return;
        const desvio = Math.round(
          (new Date(ultimo.evento.ocurrido_en).getTime() - paso.instante.getTime()) / 60_000,
        );
        setAvisoVinculo(
          desvio === 0
            ? "Vinculado al paso de la rutina."
            : `Vinculado, ${Math.abs(desvio)} min de desvío.`,
        );
      } catch {
        if (!activo) return;
        setErrorRutina("No se pudo vincular el paso. Probá de nuevo.");
      }
    })();
    return () => {
      activo = false;
    };
  }, [registro.ultimo, rutina]);

  // Si el registro falló, el paso queda libre para un nuevo intento.
  useEffect(() => {
    if (registro.error) pendienteVinculo.current = null;
  }, [registro.error]);

  const registrarPaso = (p: PasoDelDiaVista) => {
    setErrorRutina(null);
    const tipo = p.paso.tipo;
    if (tipo === "toma" || tipo === "pañal" || tipo === "sueño") {
      pendienteVinculo.current = p;
      void registro.registrar(tipo);
      return;
    }
    // Salud, Crecimiento y Nota se registran desde sus formularios ("Más").
    navegar(RUTA_MAS[tipo] ?? "/mas");
  };

  const marcarNoOcurrio = (p: PasoDelDiaVista) => {
    setErrorRutina(null);
    void (async () => {
      try {
        await rutina.marcarNoOcurrio(p.paso.id);
        setNoOcurrido(p);
      } catch {
        setErrorRutina("No se pudo marcar el paso. Probá de nuevo.");
      }
    })();
  };

  const deshacerNoOcurrido = () => {
    if (!noOcurrido) return;
    const paso = noOcurrido;
    setNoOcurrido(null);
    void (async () => {
      try {
        await rutina.deshacerNoOcurrio(paso.paso.id);
      } catch {
        setErrorRutina("No se pudo deshacer. Probá de nuevo.");
      }
    })();
  };

  return (
    <div className="flex flex-col gap-4 px-5 pt-2 pb-24 md:pb-20">
      <IndicadorSincronizacion motor={motor} />
      {estado && (
        <>
          <HeroEstado
            estado={estado}
            zonaHoraria={zonaHoraria}
            ahora={ahora}
            onRegistrarToma={() => void registro.registrar("toma")}
            onTerminarSueno={() => void registro.registrar("sueño")}
          />
          <Fichas estado={estado} zonaHoraria={zonaHoraria} rutina={estadoRutina} />
          {estadoRutina?.proximo && <TarjetaAhoraToca proximo={estadoRutina.proximo} />}
          <AlertaSinRegistro
            pasos={sinRegistro}
            onRegistrar={registrarPaso}
            onNoOcurrio={marcarNoOcurrio}
          />
          <LineaCronologica
            eventos={estado.eventosHoy}
            zonaHoraria={zonaHoraria}
            ahora={ahora}
            onSeleccionar={setSeleccionado}
            pasos={estadoRutina?.pasos ?? []}
          />
        </>
      )}
      <div className="flex flex-col gap-2">
        {registro.error && <Aviso tipo="error">{registro.error}</Aviso>}
        {errorRutina && <Aviso tipo="error">{errorRutina}</Aviso>}
        <AvisoDeshacer registro={registro.ultimo} onDeshacer={() => void registro.deshacer()} />
        {avisoVinculo && <Aviso tipo="info">{avisoVinculo}</Aviso>}
        {noOcurrido && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 rounded-xl border border-borde bg-superficie px-4 py-3"
          >
            <p>
              {noOcurrido.paso.hora} · {describirPaso(noOcurrido.paso)}: no ocurrió.
            </p>
            <Boton variante="enlace" onClick={deshacerNoOcurrido}>
              Deshacer
            </Boton>
          </div>
        )}
      </div>
      {registro.selector && (
        <SelectorCorto
          tipo={registro.selector}
          onElegir={(config) => void registro.elegir(config)}
          onCancelar={() => {
            registro.cancelarSelector();
            pendienteVinculo.current = null;
          }}
        />
      )}
      <BarraRegistro
        onRegistrar={(tipo) => void registro.registrar(tipo)}
        onAbrirMas={() => navegar("/mas")}
      />
      {seleccionado && (
        <HojaDetalleEvento
          evento={seleccionado}
          modulo={modulo}
          reloj={reloj}
          zonaHoraria={zonaHoraria}
          onCerrar={() => setSeleccionado(null)}
        />
      )}
    </div>
  );
}