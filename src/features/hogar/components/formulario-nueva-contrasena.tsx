import { Aviso } from "../../../shared/ui/aviso";
import { Boton } from "../../../shared/ui/boton";
import { Campo } from "../../../shared/ui/campo";
import type { useAcceso } from "../hooks/use-acceso";
import { useEnvio } from "../hooks/use-envio";

export function FormularioNuevaContrasena({
  acceso,
  token,
}: {
  acceso: ReturnType<typeof useAcceso>;
  token: string;
}) {
  const { enviar, enviando, error, errorDe, errorGeneral } = useEnvio((d) =>
    acceso.restablecerContrasena(token, d("contrasena")),
  );
  const vencido = !token || error?.codigo === "enlace-invalido";
  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">Elegí una contraseña nueva</h1>
      {vencido ? (
        <>
          <Aviso>{errorGeneral ?? "El enlace está incompleto. Pedí uno nuevo."}</Aviso>
          <Boton onClick={acceso.irARecuperacion}>Pedir otro enlace</Boton>
        </>
      ) : (
        <>
          <Campo
            etiqueta="Contraseña nueva"
            name="contrasena"
            type="password"
            autoComplete="new-password"
            ayuda="Al menos 8 caracteres."
            error={errorDe("contrasena")}
          />
          <Aviso>{errorGeneral}</Aviso>
          <Boton type="submit" disabled={enviando}>
            {enviando ? "Guardando…" : "Guardar y entrar"}
          </Boton>
        </>
      )}
    </form>
  );
}
