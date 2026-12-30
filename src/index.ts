export { crearAplicacion, type Dependencias, type EntradaPaso, type EntradaRegistrarEvento } from "./aplicacion/aplicacion.js";
export { ErrorDominio, type CodigoErrorDominio } from "./dominio/errores.js";
export * from "./dominio/modelo.js";
export {
  relojDelSistema, fechaLocalDe, instanteDesdeLocal, diaDeSemana, sumarDias,
  type Reloj, type FechaLocal, type HoraLocal,
} from "./dominio/tiempo.js";
