import { Aviso } from "../../../shared/ui/aviso";
import { Boton } from "../../../shared/ui/boton";
import { Campo } from "../../../shared/ui/campo";
import type { Acceso } from "../hooks/use-acceso";
import { useEnvio } from "../hooks/use-envio";

export function FormularioNuevaContrasena({
  acceso,
  token,
  avisoVencido,
}: {
  acceso: Acceso;
  token: string;
  avisoVencido?: string;
}) {
  const { formulario, enviando, codigoError, errorDe, errorGeneral } = useEnvio((valor) =>
    acceso.restablecerContrasena(token, valor("contrasena")),
  );
  const vencido = avisoVencido ?? (codigoError === "enlace-invalido" ? errorGeneral : undefined);
  return (
    <form {...formulario}>
      <h1 className="text-2xl font-semibold">Elegí una contraseña nueva</h1>
      {vencido ? (
        <>
          <Aviso>{vencido}</Aviso>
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
