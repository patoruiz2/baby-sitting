export { crearModuloEventos } from "./application/eventos";
export type {
  ConfiguracionCrecimiento,
  ConfiguracionNota,
  ConfiguracionPanal,
  ConfiguracionSalud,
  ConfiguracionToma,
  DependenciasEventos,
  EstadoHoy,
  ModuloEventos,
  ParcheCorreccion,
  Registrado,
} from "./application/eventos";
export type {
  EstadoDelDiaVista,
  PasoDelDiaVista,
  PuenteRutina,
  PuenteRutinaUI,
} from "./application/puente-rutina";
export { VistaHoy } from "./components/vista-hoy";
export { PantallaMas } from "./components/pantalla-mas";
export { FormularioRuta } from "./components/formulario-ruta";
export { crearRepositorioEventosDexie } from "./data/repositorio-eventos-dexie";
export type { ContextoLocal, RepositorioEventos } from "./data/repositorio-eventos";