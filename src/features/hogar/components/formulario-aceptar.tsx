import { Aviso } from "../../../shared/ui/aviso";
import { Boton } from "../../../shared/ui/boton";
import { Campo } from "../../../shared/ui/campo";
import type { DatosInvitacion } from "../application/hogar";
import type { Acceso } from "../hooks/use-acceso";
import { useEnvio } from "../hooks/use-envio";

/** Acepta la invitación con los datos mínimos que mostró el servidor: quién invitó y el bebé. */
export function FormularioAceptarInvitacion({
  acceso,
  token,
  datos,
}: {
  acceso: Acceso;
  token: string;
  datos?: DatosInvitacion;
}) {
  const { formulario, enviando, errorDe, errorGeneral } = useEnvio((valor) =>
    acceso.aceptarInvitacion(token, valor("contrasena"), valor("nombre")),
  );

  if (!datos) {
    return (
      <>
        <Aviso>El enlace venció o ya se usó. Pedí una nueva invitación.</Aviso>
        <Boton onClick={acceso.irAIngreso}>Volver al ingreso</Boton>
      </>
    );
  }

  return (
    <form {...formulario}>
      <h1 className="text-2xl font-semibold">Aceptar la invitación</h1>
      <p className="text-tenue">
        {datos.invitado_por ? `${datos.invitado_por} te invitó` : "Te invitaron"} a cuidar a{" "}
        {datos.bebe ?? "el bebé"}.
      </p>
      <Campo etiqueta="Tu nombre" name="nombre" autoComplete="name" error={errorDe("nombre")} />
      <Campo
        etiqueta="Contraseña"
        name="contrasena"
        type="password"
        autoComplete="new-password"
        ayuda="Al menos 8 caracteres."
        error={errorDe("contrasena")}
      />
      <Aviso>{errorGeneral}</Aviso>
      <Boton type="submit" disabled={enviando}>
        {enviando ? "Aceptando…" : "Aceptar e ingresar"}
      </Boton>
    </form>
  );
}