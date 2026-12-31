import { useState } from "react";
import { Aviso } from "../../../shared/ui/aviso";
import { Boton } from "../../../shared/ui/boton";
import { Campo } from "../../../shared/ui/campo";
import type { Acceso } from "../hooks/use-acceso";
import { useEnvio } from "../hooks/use-envio";

export function FormularioRecuperacion({ acceso }: { acceso: Acceso }) {
  const [enviado, setEnviado] = useState(false);
  const { formulario, enviando, errorDe, errorGeneral } = useEnvio(async (valor) => {
    await acceso.pedirRecuperacion(valor("email"));
    setEnviado(true);
  });
  return (
    <form {...formulario}>
      <h1 className="text-2xl font-semibold">Recuperá tu contraseña</h1>
      {enviado ? (
        <Aviso tipo="info">Si ese email tiene una cuenta, te enviamos un enlace para elegir una contraseña nueva.</Aviso>
      ) : (
        <>
          <Campo etiqueta="Email" name="email" type="email" autoComplete="email" error={errorDe("email")} />
          <Aviso>{errorGeneral}</Aviso>
          <Boton type="submit" disabled={enviando}>
            {enviando ? "Enviando…" : "Enviar enlace"}
          </Boton>
        </>
      )}
      <Boton variante="enlace" onClick={acceso.irAIngreso}>
        Volver a ingresar
      </Boton>
    </form>
  );
}
