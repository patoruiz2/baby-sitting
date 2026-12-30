import { Aviso } from "../../../shared/ui/aviso";
import { Boton } from "../../../shared/ui/boton";
import { Campo } from "../../../shared/ui/campo";
import type { Acceso } from "../hooks/use-acceso";
import { useEnvio } from "../hooks/use-envio";

export function FormularioIngreso({ acceso }: { acceso: Acceso }) {
  const { formulario, enviando, errorDe, errorGeneral } = useEnvio((valor) =>
    acceso.ingresar({ email: valor("email"), contrasena: valor("contrasena") }),
  );
  return (
    <form {...formulario}>
      <h1 className="text-2xl font-semibold">Ingresá a tu hogar</h1>
      <Campo etiqueta="Email" name="email" type="email" autoComplete="email" error={errorDe("email")} />
      <Campo etiqueta="Contraseña" name="contrasena" type="password" autoComplete="current-password" />
      <Aviso>{errorGeneral}</Aviso>
      <Boton type="submit" disabled={enviando}>
        {enviando ? "Ingresando…" : "Ingresar"}
      </Boton>
      <Boton variante="enlace" onClick={acceso.irARecuperacion}>
        Olvidé mi contraseña
      </Boton>
    </form>
  );
}
