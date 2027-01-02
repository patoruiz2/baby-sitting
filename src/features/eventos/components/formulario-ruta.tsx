import { useNavigate } from "react-router";
import type { Reloj } from "../../../platform/reloj";
import type { ModuloEventos } from "../application/eventos";
import type { TipoFormulario, SubtipoSaludFormulario } from "../hooks/use-formulario-evento";
import { FormularioEvento } from "./formulario-evento";

/**
 * Envuelve el formulario de un tipo en una ruta: al guardar vuelve a "Hoy" y
 * al cancelar vuelve a "Más". Mantiene el formulario fuera de la línea de
 * eventos porque es un registro explícito, no de un toque.
 */
export function FormularioRuta({
  tipo,
  subtipoInicial,
  zonaHoraria,
  modulo,
  reloj,
}: {
  tipo: TipoFormulario;
  subtipoInicial?: SubtipoSaludFormulario;
  zonaHoraria: string;
  modulo: ModuloEventos;
  reloj: Reloj;
}) {
  const navegar = useNavigate();
  return (
    <section className="px-5 pt-6 pb-8" aria-label="Nuevo registro">
      <FormularioEvento
        modulo={modulo}
        tipo={tipo}
        subtipoInicial={subtipoInicial}
        reloj={reloj}
        zonaHoraria={zonaHoraria}
        alGuardar={() => navegar("/")}
        alCancelar={() => navegar("/mas")}
      />
    </section>
  );
}