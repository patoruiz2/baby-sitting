import { useState } from "react";
import { useNavigate } from "react-router";
import type { FilaEvento } from "../../../platform/servidor";
import type { Reloj } from "../../../platform/reloj";
import type { MotorSincronizacion } from "../../../platform/sincronizacion";
import { Aviso } from "../../../shared/ui/aviso";
import type { ModuloEventos } from "../application/eventos";
import { useEstadoHoy } from "../hooks/use-estado-hoy";
import { useRegistroRapido } from "../hooks/use-registro-rapido";
import { useTicTac } from "../hooks/use-tic-tac";
import { AvisoDeshacer } from "./aviso-deshacer";
import { BarraRegistro } from "./barra-registro";
import { Fichas } from "./fichas";
import { HeroEstado } from "./hero-estado";
import { HojaDetalleEvento } from "./hoja-detalle-evento";
import { IndicadorSincronizacion } from "./indicador-sincronizacion";
import { LineaCronologica } from "./linea-cronologica";
import { SelectorCorto } from "./selector-corto";

/**
 * Vista "Hoy": héroe de estado, fichas del día y línea cronológica sobre la
 * réplica local; el registro rápido vive en la barra fija inferior y el sync
 * se muestra sin bloquear. Tocar un evento abre su hoja de detalle (corregir
 * o anular); "Más" lleva a los registros de Salud, Crecimiento y Nota.
 */
export function VistaHoy({
  zonaHoraria,
  reloj,
  modulo,
  motor,
}: {
  zonaHoraria: string;
  reloj: Reloj;
  modulo: ModuloEventos;
  motor: MotorSincronizacion;
}) {
  const estado = useEstadoHoy(modulo, motor);
  const registro = useRegistroRapido(modulo);
  const ahora = useTicTac(() => reloj.ahora(), 1_000);
  const navegar = useNavigate();
  const [seleccionado, setSeleccionado] = useState<FilaEvento | null>(null);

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
          <Fichas estado={estado} zonaHoraria={zonaHoraria} />
          <LineaCronologica
            eventos={estado.eventosHoy}
            zonaHoraria={zonaHoraria}
            ahora={ahora}
            onSeleccionar={setSeleccionado}
          />
        </>
      )}
      <div className="flex flex-col gap-2">
        {registro.error && <Aviso tipo="error">{registro.error}</Aviso>}
        <AvisoDeshacer registro={registro.ultimo} onDeshacer={() => void registro.deshacer()} />
      </div>
      {registro.selector && (
        <SelectorCorto
          tipo={registro.selector}
          onElegir={(config) => void registro.elegir(config)}
          onCancelar={registro.cancelarSelector}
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