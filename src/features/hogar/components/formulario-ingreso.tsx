import { Aviso } from "../../../shared/ui/aviso";
import { Boton } from "../../../shared/ui/boton";
import { Campo } from "../../../shared/ui/campo";
import type { useAcceso } from "../hooks/use-acceso";
import { useEnvio } from "../hooks/use-envio";

export function FormularioIngreso({ acceso }: { acceso: ReturnType<typeof useAcceso> }) {
  const { enviar, enviando, errorDe, errorGeneral } = useEnvio((d) =>
    acceso.ingresar({ email: d("email"), contrasena: d("contrasena") }),
  );
  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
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
