import type { GenerarId } from "../../../platform/ids";
import type { Reloj } from "../../../platform/reloj";
import {
  ErrorServidor,
  type CodigoErrorServidor,
  type Credenciales,
  type PedidoAlta,
  type Servidor,
  type Sesion,
} from "../../../platform/servidor";
import { momentoLocal, type MomentoLocal } from "../../../shared/lib/tiempo";
import type { Cuidador, Hogar, RepositorioHogar } from "../data/repositorio-hogar";
import { ErrorValidacion, validarAlta, validarContrasena, validarEmail } from "./validacion";

export type { Credenciales, Hogar };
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

  async function descargarHogar(sesion: Sesion): Promise<Hogar> {
    const pull = await servidor.pull();
    const fila = pull.hogares[0]!;
    const bebe = pull.bebes[0]!;
    const activos = pull.membresias.filter((m) => m.estado === "activo");
    const aCuidador = (m: (typeof activos)[number]): Cuidador => ({
      id: m.id,
      nombre: m.nombre_visible,
      rol: m.rol,
    });
    const hogar: Hogar = {
      id: fila.id,
      zonaHoraria: fila.zona_horaria,
      cuidador: aCuidador(activos.find((m) => m.usuario_id === sesion.usuarioId)!),
      cuidadores: activos.map(aCuidador),
      bebe: { id: bebe.id, nombre: bebe.nombre, fechaNacimiento: bebe.fecha_nacimiento },
    };
    await repositorio.guardarHogar(hogar);
    return hogar;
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
      await servidor.darDeAlta({
        ...datos,
        hogarId: generarId(),
        membresiaId: generarId(),
        bebeId: generarId(),
      });
      return descargarHogar(await servidor.ingresar(datos));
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

    async restablecerContrasena(token: string, contrasena: string): Promise<Hogar> {
      return descargarHogar(
        await servidor.restablecerContrasena(token, validarContrasena(contrasena)),
      );
    },

    momentoActual(zonaHoraria: string): MomentoLocal {
      return momentoLocal(deps.reloj.ahora(), zonaHoraria);
    },
  };
}

export type ModuloHogar = ReturnType<typeof crearModuloHogar>;

const mensajes: Record<CodigoErrorServidor, string> = {
  "sin-conexion": "No hay conexión. Revisá tu red y probá de nuevo.",
  "alta-cerrada": "Este hogar ya fue creado. Ingresá con tu cuenta.",
  "datos-invalidos": "Revisá los datos e intentá de nuevo.",
  "credenciales-invalidas": "El email o la contraseña no coinciden.",
  "enlace-invalido": "El enlace venció o ya se usó. Pedí uno nuevo.",
  "sin-membresia": "Tu cuenta no tiene acceso a ningún hogar.",
  "demasiados-intentos": "Demasiados intentos. Esperá un momento y probá de nuevo.",
  "error-servidor": "Algo salió mal. Probá de nuevo en un rato.",
};

export function mensajeDeError(e: unknown): string {
  if (e instanceof ErrorValidacion) return e.message;
  return mensajes[e instanceof ErrorServidor ? e.codigo : "error-servidor"];
}

export function campoDeError(e: unknown): string | undefined {
  return e instanceof ErrorValidacion ? e.campo : undefined;
}

export function codigoDeError(e: unknown): string | undefined {
  return e instanceof ErrorServidor ? e.codigo : undefined;
}
