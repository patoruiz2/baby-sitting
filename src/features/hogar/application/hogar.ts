import type { GenerarId } from "../../../platform/ids";
import type { Reloj } from "../../../platform/reloj";
import type {
  Credenciales,
  DatosInvitacion,
  InvitacionPendiente,
  PedidoAlta,
  Servidor,
  Sesion,
} from "../../../platform/servidor";
import { momentoLocal, type MomentoLocal } from "../../../shared/lib/tiempo";
import type { Hogar, RepositorioHogar } from "../data/repositorio-hogar";
import { codigoDeError } from "./errores";
import {
  validarAlta,
  validarContrasena,
  validarEmail,
  validarNombreInvitado,
} from "./validacion";

export type { Credenciales, DatosInvitacion, Hogar, InvitacionPendiente };
export type DatosAlta = Omit<PedidoAlta, "hogarId" | "membresiaId" | "bebeId">;

export type EstadoAcceso =
  | { tipo: "alta"; zonaHorariaSugerida: string }
  | { tipo: "ingreso" }
  | { tipo: "hogar"; hogar: Hogar };

export interface DependenciasHogar {
  repositorio: RepositorioHogar;
  servidor: Servidor;
  reloj: Reloj;
  generarId: GenerarId;
  zonaHorariaDispositivo: string;
}

export function crearModuloHogar(deps: DependenciasHogar) {
  const { repositorio, servidor, generarId } = deps;
  let altaInterrumpida = false;

  const descargarHogar = async (sesion: Sesion): Promise<Hogar> =>
    repositorio.guardarReplica(await servidor.pull(), sesion.usuarioId);

  async function darDeAltaEIngresar(datos: DatosAlta): Promise<Sesion> {
    const credenciales = { email: datos.email, contrasena: datos.contrasena };
    try {
      await servidor.darDeAlta({
        ...datos,
        hogarId: generarId(),
        membresiaId: generarId(),
        bebeId: generarId(),
      });
    } catch (e) {
      const codigo = codigoDeError(e);
      if (codigo === "sin-conexion") altaInterrumpida = true;
      if (!(altaInterrumpida && codigo === "alta-cerrada")) throw e;
      // El intento anterior pudo haberse completado en el servidor.
      try {
        return await servidor.ingresar(credenciales);
      } catch (e2) {
        throw codigoDeError(e2) === "credenciales-invalidas" ? e : e2;
      }
    }
    altaInterrumpida = true;
    return servidor.ingresar(credenciales);
  }

  return {
    async abrir(): Promise<EstadoAcceso> {
      const hogar = await repositorio.leerHogar();
      if (hogar) return { tipo: "hogar", hogar };
      const sesion = await servidor.sesionActual();
      if (sesion) return { tipo: "hogar", hogar: await descargarHogar(sesion) };
      return (await servidor.altaDisponible())
        ? { tipo: "alta", zonaHorariaSugerida: deps.zonaHorariaDispositivo }
        : { tipo: "ingreso" };
    },

    async fundarHogar(entrada: DatosAlta): Promise<Hogar> {
      const datos = validarAlta(entrada, deps.reloj.ahora());
      const hogar = await descargarHogar(await darDeAltaEIngresar(datos));
      altaInterrumpida = false;
      return hogar;
    },

    async ingresar(credenciales: Credenciales): Promise<Hogar> {
      const email = validarEmail(credenciales.email);
      return descargarHogar(
        await servidor.ingresar({ email, contrasena: credenciales.contrasena }),
      );
    },

    async pedirRecuperacion(email: string): Promise<void> {
      await servidor.pedirRecuperacion(validarEmail(email));
    },

    /** Si la consulta falla se deja seguir: el servidor vuelve a validar al guardar. */
    async enlaceVigente(token: string): Promise<boolean> {
      try {
        return await servidor.enlaceVigente(token);
      } catch {
        return true;
      }
    },

    async restablecerContrasena(token: string, contrasena: string): Promise<Hogar> {
      return descargarHogar(
        await servidor.restablecerContrasena(token, validarContrasena(contrasena)),
      );
    },

    async invitar(email: string): Promise<void> {
      await servidor.invitar(validarEmail(email));
    },

    async reenviar(email: string): Promise<void> {
      await servidor.reenviar(validarEmail(email));
    },

    async revocar(email: string): Promise<void> {
      await servidor.revocar(validarEmail(email));
    },

    async invitacionesPendientes() {
      return servidor.invitacionesPendientes();
    },

    async datosDeInvitacion(token: string): Promise<DatosInvitacion | null> {
      return servidor.datosDeInvitacion(token);
    },

    async aceptarInvitacion(token: string, contrasena: string, nombre: string): Promise<Hogar> {
      return descargarHogar(
        await servidor.aceptarInvitacion(
          token,
          validarContrasena(contrasena),
          validarNombreInvitado(nombre),
        ),
      );
    },

    momentoActual(zonaHoraria: string): MomentoLocal {
      return momentoLocal(deps.reloj.ahora(), zonaHoraria);
    },
  };
}

export type ModuloHogar = ReturnType<typeof crearModuloHogar>;
