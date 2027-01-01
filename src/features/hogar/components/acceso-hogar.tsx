import type { ReactNode } from "react";
import { Aviso } from "../../../shared/ui/aviso";
import { Boton } from "../../../shared/ui/boton";
import { ContextoHogar, useAcceso, type Hogar, type ModuloHogar } from "../hooks/use-acceso";
import { FormularioAceptarInvitacion } from "./formulario-aceptar-invitacion";
import { FormularioAlta } from "./formulario-alta";
import { FormularioIngreso } from "./formulario-ingreso";
import { FormularioNuevaContrasena } from "./formulario-nueva-contrasena";
import { FormularioRecuperacion } from "./formulario-recuperacion";

interface Props {
  modulo: ModuloHogar;
  tokenRecuperacion?: string | null;
  tokenInvitacion?: string | null;
  children: (hogar: Hogar) => ReactNode;
}

/** Muestra el alta, el ingreso o la recuperación hasta que hay un hogar abierto. */
export function AccesoHogar({
  modulo,
  tokenRecuperacion = null,
  tokenInvitacion = null,
  children,
}: Props) {
  const acceso = useAcceso(modulo, tokenRecuperacion, tokenInvitacion);
  const { vista } = acceso;

  if (vista.tipo === "hogar") {
    return <ContextoHogar value={modulo}>{children(vista.hogar)}</ContextoHogar>;
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-5 py-8">
      {vista.tipo === "cargando" && (
        <p role="status" className="text-center text-tenue">
          Cargando…
        </p>
      )}
      {vista.tipo === "error" && (
        <>
          <Aviso>{vista.mensaje}</Aviso>
          <Boton onClick={acceso.reintentar}>Reintentar</Boton>
        </>
      )}
      {vista.tipo === "alta" && (
        <FormularioAlta acceso={acceso} zonaSugerida={vista.zonaHorariaSugerida} />
      )}
      {vista.tipo === "ingreso" && <FormularioIngreso acceso={acceso} />}
      {vista.tipo === "recuperacion" && <FormularioRecuperacion acceso={acceso} />}
      {vista.tipo === "nueva-contrasena" && (
        <FormularioNuevaContrasena acceso={acceso} token={vista.token} avisoVencido={vista.vencido} />
      )}
      {vista.tipo === "aceptar-invitacion" && (
        <FormularioAceptarInvitacion acceso={acceso} token={vista.token} datos={vista.datos} />
      )}
    </main>
  );
}
