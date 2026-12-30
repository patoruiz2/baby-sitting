export {
  crearAplicacion, crearRepositorioEnMemoria,
  type Dependencias, type EntradaRegistrarEvento, type RepositorioDominio,
} from "./aplicacion/aplicacion.js";
export { ErrorDominio, type CodigoErrorDominio } from "./dominio/errores.js";
export * from "./dominio/modelo.js";
export {
  fechaLocalDe, instanteDesdeLocal, diaDeSemana, sumarDias,
  type Reloj, type FechaLocal, type HoraLocal,
} from "./dominio/tiempo.js";
