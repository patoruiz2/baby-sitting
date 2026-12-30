import { zonasHorarias } from "../../../shared/lib/tiempo";
import { Aviso } from "../../../shared/ui/aviso";
import { Boton } from "../../../shared/ui/boton";
import { Campo, CampoSelector } from "../../../shared/ui/campo";
import type { Acceso } from "../hooks/use-acceso";
import { useEnvio } from "../hooks/use-envio";

export function FormularioAlta({ acceso, zonaSugerida }: { acceso: Acceso; zonaSugerida: string }) {
  const { formulario, enviando, codigoError, errorDe, errorGeneral } = useEnvio((valor) =>
    acceso.fundarHogar({
      email: valor("email"),
      contrasena: valor("contrasena"),
      nombreCuidador: valor("nombreCuidador"),
      nombreBebe: valor("nombreBebe"),
      fechaNacimiento: valor("fechaNacimiento"),
      zonaHoraria: valor("zonaHoraria"),
    }),
  );
  const zonas = zonasHorarias();
  if (!zonas.includes(zonaSugerida)) zonas.unshift(zonaSugerida);

  return (
    <form {...formulario}>
      <h1 className="text-2xl font-semibold">Armá tu hogar</h1>
      <Campo etiqueta="Email" name="email" type="email" autoComplete="email" error={errorDe("email")} />
      <Campo
        etiqueta="Contraseña"
        name="contrasena"
        type="password"
        autoComplete="new-password"
        ayuda="Al menos 8 caracteres."
        error={errorDe("contrasena")}
      />
      <Campo etiqueta="Tu nombre" name="nombreCuidador" autoComplete="given-name" error={errorDe("nombreCuidador")} />
      <Campo etiqueta="Nombre o apodo del bebé" name="nombreBebe" autoComplete="off" error={errorDe("nombreBebe")} />
      <Campo etiqueta="Fecha de nacimiento" name="fechaNacimiento" type="date" error={errorDe("fechaNacimiento")} />
      <CampoSelector
        etiqueta="Zona horaria del hogar"
        name="zonaHoraria"
        defaultValue={zonaSugerida}
        opciones={zonas}
        error={errorDe("zonaHoraria")}
      />
      <Aviso>{errorGeneral}</Aviso>
      {codigoError === "alta-cerrada" ? (
        <Boton onClick={acceso.irAIngreso}>Ir a ingresar</Boton>
      ) : (
        <Boton type="submit" disabled={enviando}>
          {enviando ? "Creando hogar…" : "Crear hogar"}
        </Boton>
      )}
    </form>
  );
}
