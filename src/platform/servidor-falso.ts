import {
  ErrorServidor,
  type FilaEvento,
  type FilaMarcadorDia,
  type FilaPasoDia,
  type FilaPasoPlantilla,
  type FilaRutina,
  type Mutacion,
  type RespuestaPull,
  type ResultadoMutacion,
  type Servidor,
  type Sesion,
} from "./servidor";

/** Servidor en memoria para pruebas. Cada `conectar()` es un dispositivo con su propia sesión. */
export function crearServidorFalso() {
  const administradorId = "10000000-0000-4000-8000-000000000001";
  const cuentas = new Map<string, { usuarioId: string; contrasena: string }>();
  let estado: RespuestaPull | null = null;
  const meta = (secuencia: number) => ({
    creado_en: "2026-12-31T01:30:00.000Z",
    actualizado_en: "2026-12-31T01:30:00.000Z",
    secuencia,
  });

  /** Estado compartido de eventos entre dispositivos, como la fila del hogar. */
  const eventos = new Map<string, FilaEvento>();
  let secuenciaEventos = 3;

  /** Estado compartido de rutina (ticket-05), con el mismo patrón. */
  const rutinas = new Map<string, FilaRutina>();
  const pasosPlantilla = new Map<string, FilaPasoPlantilla>();
  const marcadoresDia = new Map<string, FilaMarcadorDia>();
  const pasosDia = new Map<string, FilaPasoDia>();
  let secuenciaMarcadores = 0;

  /** Clave lógica de materialización: `(hogar, bebé, fecha, clave_origen)`. */
  const claveMaterializacion = (p: FilaPasoDia) =>
    `${p.hogar_id}|${p.bebe_id}|${p.fecha}|${p.clave_origen}`;

  /** Un día de la semana ya usado por otra rutina activa del mismo bebé. */
  function diaSolapado(rutina: FilaRutina): boolean {
    const diasRutina = new Set(rutina.dias_semana);
    for (const otra of rutinas.values()) {
      if (
        otra.id !== rutina.id &&
        otra.hogar_id === rutina.hogar_id &&
        otra.bebe_id === rutina.bebe_id &&
        otra.eliminado_en === null &&
        otra.dias_semana.some((d) => diasRutina.has(d))
      ) {
        return true;
      }
    }
    return false;
  }

  function rutinasValidas(rutina: FilaRutina): boolean {
    if (
      rutina.dias_semana.length === 0 ||
      rutina.dias_semana.some((d) => !Number.isInteger(d) || d < 1 || d > 7) ||
      new Set(rutina.dias_semana).size !== rutina.dias_semana.length
    ) {
      return false;
    }
    return !diaSolapado(rutina);
  }

  function pasosValidos(paso: FilaPasoPlantilla): boolean {
    if (
      !["toma", "pañal", "sueño", "salud", "crecimiento", "nota"].includes(paso.tipo) ||
      ![30, 60, 90].includes(paso.tolerancia_min) ||
      !/^[0-9]{2}:[0-9]{2}$/.test(paso.hora)
    ) {
      return false;
    }
    if (paso.tipo === "toma") return paso.subtipo_esperado === null || ["pecho", "biberón"].includes(paso.subtipo_esperado);
    if (paso.tipo === "salud") {
      return paso.subtipo_esperado === null || ["medicación", "temperatura", "síntoma"].includes(paso.subtipo_esperado);
    }
    return paso.subtipo_esperado === null;
  }

  /** Valida la forma del `datos` según tipo/subtipo, como `evento_valido` en servidor. */
  function datosValidos(evento: FilaEvento): boolean {
    const d = evento.datos as Record<string, unknown>;
    const unDecimal = (v: unknown) => typeof v === "number" && /^[0-9]+(\.[0-9])?$/.test(String(v));
    switch (evento.tipo) {
      case "toma":
        if (evento.subtipo === "pecho") return ["izq", "der", "ambos"].includes((d as { lado: string }).lado);
        return typeof (d as { volumen_ml: number }).volumen_ml === "number"
          && (d as { volumen_ml: number }).volumen_ml > 0
          && ["leche_materna", "fórmula"].includes((d as { contenido: string }).contenido);
      case "pañal":
        return ["pis", "popo", "ambos"].includes((d as { contenido: string }).contenido);
      case "sueño":
        return typeof (d as { fin_estimado: boolean }).fin_estimado === "boolean"
          && ((d as { lugar?: string }).lugar === undefined
            || ["cuna", "coche", "pecho", "otro"].includes((d as { lugar: string }).lugar));
      case "salud":
        if (evento.subtipo === "medicación") {
          const m = d as { nombre?: string; dosis?: number; unidad?: string; via?: string };
          return typeof m.nombre === "string" && m.nombre.trim().length > 0 && m.nombre.trim().length <= 80
            && typeof m.dosis === "number" && m.dosis > 0 && unDecimal(m.dosis)
            && ["mg", "ml", "gotas"].includes(m.unidad ?? "")
            && (m.via === undefined || (typeof m.via === "string" && m.via.trim().length > 0 && m.via.trim().length <= 80));
        }
        if (evento.subtipo === "temperatura") {
          const t = d as { valor_c?: number; metodo?: string };
          return typeof t.valor_c === "number" && unDecimal(t.valor_c)
            && t.valor_c >= 25 && t.valor_c <= 45
            && (t.metodo === undefined || ["axilar", "rectal", "ótico", "frontal"].includes(t.metodo));
        }
        if (evento.subtipo === "síntoma") {
          const s = d as { descripcion?: string; intensidad?: string };
          return typeof s.descripcion === "string" && s.descripcion.trim().length > 0
            && (s.intensidad === undefined || ["leve", "moderada", "fuerte"].includes(s.intensidad));
        }
        return false;
      case "crecimiento": {
        const c = d as { peso_kg?: number; talla_cm?: number; perimetro_cm?: number };
        const valido = (v: unknown, min: number, max: number) =>
          v === undefined || (typeof v === "number" && unDecimal(v) && v >= min && v <= max);
        return (
          valido(c.peso_kg, 0.5, 50) && valido(c.talla_cm, 30, 120) && valido(c.perimetro_cm, 20, 60)
          && (c.peso_kg !== undefined || c.talla_cm !== undefined || c.perimetro_cm !== undefined)
        );
      }
      case "nota": {
        const n = d as { texto?: string; categoria?: string };
        return typeof n.texto === "string" && n.texto.trim().length > 0 && n.texto.trim().length <= 250
          && ["hito", "vacuna", "otro"].includes(n.categoria ?? "");
      }
      default:
        return false;
    }
  }

  function eventoValido(evento: FilaEvento): boolean {
    if (evento.nota !== null && evento.nota.length > 250) return false;
    return datosValidos(evento);
  }

  const enviados = new Map<string, string>();
  const pendientes = new Map<string, string>();
  let envios = 0;
  let enLinea = true;
  let cortarTrasAlta = false;

  /** El estado del hogar ya fundado; los métodos de invitación solo se usan después del alta. */
  function pullFundado(): RespuestaPull {
    if (!estado) throw new ErrorServidor("sin-membresia");
    return estado;
  }

  /** La clave del mapa cuyo valor es `token`; undefined si el token no está en el mapa. */
  function claveDeToken(mapa: Map<string, string>, token: string) {
    return [...mapa.entries()].find(([, t]) => t === token)?.[0];
  }

  /**
   * Aplica un lote de mutaciones con la misma semántica que el servidor real:
   * idempotencia por id de mutación y por uuid de evento, cierre estimado del
   * sueño abierto al iniciar uno nuevo, corrección en el lugar con inmutabilidad
   * y anulación final, y tombstones en las anulaciones.
   *
   * El orden de aplicación lo fija la secuencia del servidor (última mutación
   * en llegar gana, LWW); `editado_en`/`anulado_en` son la hora del dispositivo
   * (auditoría aproximada, posible skew) y nunca se usan para ordenar.
   */
  function aplicarMutaciones(
    mutaciones: Mutacion[],
    usuarioId: string,
  ): ResultadoMutacion[] {
    const resultados: ResultadoMutacion[] = [];
    for (const mutacion of mutaciones) {
      try {
        const hogarActivo = estado?.membresias.some(
          (m) => m.hogar_id === mutacion.hogar_id && m.estado === "activo" && m.usuario_id === usuarioId,
        );
        if (!hogarActivo) throw new ErrorServidor("sin-permisos");

        switch (mutacion.tipo) {
          case "crear_evento": {
            const existente = eventos.get(mutacion.evento.id);
            if (existente) {
              // Reintento idempotente: devuelve el evento existente sin duplicarlo.
              resultados.push({ id: mutacion.id, estado: "aceptada", evento: structuredClone(existente) });
              break;
            }
            if (!eventoValido(mutacion.evento)) throw new ErrorServidor("datos-invalidos");
            eventos.set(mutacion.evento.id, { ...mutacion.evento, ...meta(++secuenciaEventos) });
            if (mutacion.evento.tipo === "sueño" && mutacion.evento.termina_en === null) {
              const abierto = [...eventos.values()]
                .filter(
                  (e) =>
                    e.hogar_id === mutacion.evento.hogar_id &&
                    e.bebe_id === mutacion.evento.bebe_id &&
                    e.tipo === "sueño" &&
                    e.termina_en === null &&
                    e.anulado_en === null &&
                    e.id !== mutacion.evento.id,
                )
                .sort((a, b) => a.ocurrido_en.localeCompare(b.ocurrido_en))
                .at(-1);
              if (abierto) {
                eventos.set(abierto.id, {
                  ...abierto,
                  termina_en: mutacion.evento.ocurrido_en,
                  datos: { ...abierto.datos, fin_estimado: true },
                  ...meta(++secuenciaEventos),
                });
              }
            }
            resultados.push({
              id: mutacion.id,
              estado: "aceptada",
              evento: structuredClone(eventos.get(mutacion.evento.id)!),
            });
            break;
          }
          case "cerrar_sueno": {
            const fila = eventos.get(mutacion.evento_id);
            if (!fila || fila.tipo !== "sueño" || fila.anulado_en !== null) {
              throw new ErrorServidor("error-servidor");
            }
            eventos.set(mutacion.evento_id, {
              ...fila,
              termina_en: mutacion.termina_en,
              datos: { ...fila.datos, fin_estimado: mutacion.fin_estimado },
              ...meta(++secuenciaEventos),
            });
            resultados.push({
              id: mutacion.id,
              estado: "aceptada",
              evento: structuredClone(eventos.get(mutacion.evento_id)!),
            });
            break;
          }
          case "anular_evento": {
            const fila = eventos.get(mutacion.evento_id);
            if (!fila) throw new ErrorServidor("error-servidor");
            // Autoría: quien anula debe ser el usuario autenticado.
            if (mutacion.anulado_por !== usuarioId) throw new ErrorServidor("sin-permisos");
            if (fila.anulado_en === null) {
              eventos.set(mutacion.evento_id, {
                ...fila,
                anulado_en: mutacion.anulado_en,
                anulado_por: mutacion.anulado_por,
                ...meta(++secuenciaEventos),
              });
            }
            resultados.push({
              id: mutacion.id,
              estado: "aceptada",
              evento: structuredClone(eventos.get(mutacion.evento_id)!),
            });
            break;
          }
          case "corregir_evento": {
            const fila = eventos.get(mutacion.evento_id);
            if (!fila) throw new ErrorServidor("error-servidor");
            // La anulación es final: no se corrige una fila anulada.
            if (fila.anulado_en !== null) throw new ErrorServidor("error-servidor");
            // Autoría de la edición.
            if (mutacion.editado_por !== usuarioId) throw new ErrorServidor("sin-permisos");

            // Parche sobre la fila almacenada; tipo/subtipo/autoría son inmutables.
            const corregido: FilaEvento = {
              ...fila,
              ...(mutacion.ocurrido_en !== undefined ? { ocurrido_en: mutacion.ocurrido_en } : {}),
              ...(mutacion.termina_en !== undefined ? { termina_en: mutacion.termina_en } : {}),
              ...(mutacion.datos !== undefined
                ? { datos: { ...fila.datos, ...mutacion.datos } as FilaEvento["datos"] }
                : {}),
              ...(mutacion.nota !== undefined ? { nota: mutacion.nota } : {}),
              editado_en: mutacion.editado_en,
              editado_por: mutacion.editado_por,
            };
            if (!eventoValido(corregido)) throw new ErrorServidor("datos-invalidos");
            // Un sueño abierto no puede convivir con otro del mismo bebé.
            if (corregido.tipo === "sueño" && corregido.termina_en === null) {
              const abierto = [...eventos.values()].some(
                (e) =>
                  e.id !== corregido.id &&
                  e.hogar_id === corregido.hogar_id &&
                  e.bebe_id === corregido.bebe_id &&
                  e.tipo === "sueño" &&
                  e.termina_en === null &&
                  e.anulado_en === null,
              );
              if (abierto) throw new ErrorServidor("error-servidor");
            }
            eventos.set(mutacion.evento_id, { ...corregido, ...meta(++secuenciaEventos) });
            resultados.push({
              id: mutacion.id,
              estado: "aceptada",
              evento: structuredClone(eventos.get(mutacion.evento_id)!),
            });
            break;
          }
          case "reabrir_sueno": {
            const fila = eventos.get(mutacion.evento_id);
            if (!fila || fila.tipo !== "sueño" || fila.anulado_en !== null) {
              throw new ErrorServidor("error-servidor");
            }
            eventos.set(mutacion.evento_id, {
              ...fila,
              termina_en: null,
              datos: { ...fila.datos, fin_estimado: false },
              ...meta(++secuenciaEventos),
            });
            resultados.push({
              id: mutacion.id,
              estado: "aceptada",
              evento: structuredClone(eventos.get(mutacion.evento_id)!),
            });
            break;
          }

          // --- Rutina (ticket-05): mismas invariantes que el servidor real.

          case "crear_rutina": {
            const existente = rutinas.get(mutacion.rutina.id);
            if (existente) {
              resultados.push({ id: mutacion.id, estado: "aceptada", rutinas: [structuredClone(existente)] });
              break;
            }
            if (!rutinasValidas(mutacion.rutina)) throw new ErrorServidor("datos-invalidos");
            rutinas.set(mutacion.rutina.id, { ...mutacion.rutina, ...meta(++secuenciaEventos) });
            resultados.push({
              id: mutacion.id,
              estado: "aceptada",
              rutinas: [structuredClone(rutinas.get(mutacion.rutina.id)!)],
            });
            break;
          }
          case "actualizar_rutina": {
            const fila = rutinas.get(mutacion.rutina_id);
            if (!fila || fila.eliminado_en !== null) throw new ErrorServidor("error-servidor");
            const actualizada: FilaRutina = {
              ...fila,
              nombre: mutacion.nombre,
              dias_semana: [...mutacion.dias_semana],
              ...meta(++secuenciaEventos),
            };
            if (!rutinasValidas(actualizada)) throw new ErrorServidor("datos-invalidos");
            rutinas.set(mutacion.rutina_id, actualizada);
            resultados.push({ id: mutacion.id, estado: "aceptada", rutinas: [structuredClone(actualizada)] });
            break;
          }
          case "eliminar_rutina": {
            const fila = rutinas.get(mutacion.rutina_id);
            if (!fila) throw new ErrorServidor("error-servidor");
            rutinas.set(mutacion.rutina_id, {
              ...fila,
              eliminado_en: mutacion.eliminado_en,
              eliminado_por: mutacion.eliminado_por,
              ...meta(++secuenciaEventos),
            });
            resultados.push({
              id: mutacion.id,
              estado: "aceptada",
              rutinas: [structuredClone(rutinas.get(mutacion.rutina_id)!)],
            });
            break;
          }
          case "crear_paso_plantilla": {
            const existente = pasosPlantilla.get(mutacion.paso.id);
            if (existente) {
              resultados.push({
                id: mutacion.id,
                estado: "aceptada",
                pasos_plantilla: [structuredClone(existente)],
              });
              break;
            }
            if (!pasosValidos(mutacion.paso)) throw new ErrorServidor("datos-invalidos");
            pasosPlantilla.set(mutacion.paso.id, { ...mutacion.paso, ...meta(++secuenciaEventos) });
            resultados.push({
              id: mutacion.id,
              estado: "aceptada",
              pasos_plantilla: [structuredClone(pasosPlantilla.get(mutacion.paso.id)!)],
            });
            break;
          }
          case "actualizar_paso_plantilla": {
            const fila = pasosPlantilla.get(mutacion.paso_id);
            if (!fila || fila.eliminado_en !== null) throw new ErrorServidor("error-servidor");
            const actualizado: FilaPasoPlantilla = {
              ...fila,
              ...(mutacion.tipo_evento !== undefined ? { tipo: mutacion.tipo_evento } : {}),
              ...(mutacion.subtipo_esperado !== undefined
                ? { subtipo_esperado: mutacion.subtipo_esperado }
                : {}),
              ...(mutacion.hora !== undefined ? { hora: mutacion.hora } : {}),
              ...(mutacion.duracion_min !== undefined ? { duracion_min: mutacion.duracion_min } : {}),
              ...(mutacion.etiqueta !== undefined ? { etiqueta: mutacion.etiqueta } : {}),
              ...(mutacion.orden !== undefined ? { orden: mutacion.orden } : {}),
              ...(mutacion.tolerancia_min !== undefined ? { tolerancia_min: mutacion.tolerancia_min } : {}),
              ...(mutacion.avisar !== undefined ? { avisar: mutacion.avisar } : {}),
              ...meta(++secuenciaEventos),
            };
            if (!pasosValidos(actualizado)) throw new ErrorServidor("datos-invalidos");
            pasosPlantilla.set(mutacion.paso_id, actualizado);
            resultados.push({
              id: mutacion.id,
              estado: "aceptada",
              pasos_plantilla: [structuredClone(actualizado)],
            });
            break;
          }
          case "eliminar_paso_plantilla": {
            const fila = pasosPlantilla.get(mutacion.paso_id);
            if (!fila) throw new ErrorServidor("error-servidor");
            pasosPlantilla.set(mutacion.paso_id, {
              ...fila,
              eliminado_en: mutacion.eliminado_en,
              eliminado_por: mutacion.eliminado_por,
              ...meta(++secuenciaEventos),
            });
            resultados.push({
              id: mutacion.id,
              estado: "aceptada",
              pasos_plantilla: [structuredClone(pasosPlantilla.get(mutacion.paso_id)!)],
            });
            break;
          }
          case "materializar_dia": {
            // Idempotente por clave lógica: lo que ya existe se devuelve sin
            // duplicar; lo que falta se inserta con su snapshot.
            const aceptados: FilaPasoDia[] = [];
            for (const paso of mutacion.pasos) {
              const existente = [...pasosDia.values()].find(
                (p) => claveMaterializacion(p) === claveMaterializacion(paso),
              );
              if (existente) {
                aceptados.push(existente);
                continue;
              }
              pasosDia.set(paso.id, { ...paso, ...meta(++secuenciaEventos) });
              aceptados.push(pasosDia.get(paso.id)!);
            }
            const fecha = mutacion.fecha;
            const hogarId = mutacion.hogar_id;
            const bebeId = mutacion.bebe_id;
            const claveMarcador = `${hogarId}|${bebeId}|${fecha}`;
            const existenteMarcador = marcadoresDia.get(claveMarcador);
            let marcador: FilaMarcadorDia;
            if (existenteMarcador) {
              marcador = existenteMarcador;
            } else {
              const secuencia = ++secuenciaMarcadores;
              marcador = {
                hogar_id: hogarId,
                bebe_id: bebeId,
                fecha,
                ...meta(secuencia),
              };
              marcadoresDia.set(claveMarcador, marcador);
            }
            resultados.push({
              id: mutacion.id,
              estado: "aceptada",
              marcadores_dia: [marcador],
              pasos_dia: aceptados.map((p) => structuredClone(p)),
            });
            break;
          }
          case "vincular_paso_dia": {
            const paso = pasosDia.get(mutacion.paso_dia_id);
            if (!paso) throw new ErrorServidor("error-servidor");
            if (mutacion.evento_id === null) {
              if (paso.evento_id === null) {
                // Ya desvinculado: idempotente.
                resultados.push({
                  id: mutacion.id,
                  estado: "aceptada",
                  pasos_dia: [structuredClone(paso)],
                });
                break;
              }
              pasosDia.set(mutacion.paso_dia_id, {
                ...paso,
                evento_id: null,
                ...meta(++secuenciaEventos),
              });
            } else {
              const evento = eventos.get(mutacion.evento_id);
              // El evento debe existir, no estar anulado y pertenecer al
              // mismo hogar y bebé que el paso del día.
              if (
                !evento ||
                evento.anulado_en !== null ||
                evento.hogar_id !== paso.hogar_id ||
                evento.bebe_id !== paso.bebe_id
              ) {
                throw new ErrorServidor("error-servidor");
              }
              // Un evento pertenece a lo sumo a un paso del día.
              const yaVinculado = [...pasosDia.values()].find(
                (p) => p.evento_id === mutacion.evento_id && p.id !== paso.id,
              );
              if (yaVinculado) throw new ErrorServidor("datos-invalidos");
              // Vincular un evento real limpia una marca "no ocurrió"
              // previa: el hecho registrado manda sobre la marca manual.
              pasosDia.set(mutacion.paso_dia_id, {
                ...paso,
                evento_id: mutacion.evento_id,
                no_ocurrio_en: null,
                no_ocurrio_por: null,
                ...meta(++secuenciaEventos),
              });
            }
            resultados.push({
              id: mutacion.id,
              estado: "aceptada",
              pasos_dia: [structuredClone(pasosDia.get(mutacion.paso_dia_id)!)],
            });
            break;
          }
          case "marcar_no_ocurrio": {
            const paso = pasosDia.get(mutacion.paso_dia_id);
            if (!paso) throw new ErrorServidor("error-servidor");
            pasosDia.set(mutacion.paso_dia_id, {
              ...paso,
              no_ocurrio_en: mutacion.no_ocurrio_en,
              no_ocurrio_por: mutacion.no_ocurrio_por,
              ...meta(++secuenciaEventos),
            });
            resultados.push({
              id: mutacion.id,
              estado: "aceptada",
              pasos_dia: [structuredClone(pasosDia.get(mutacion.paso_dia_id)!)],
            });
            break;
          }
          case "aplicar_plantilla_a_dia": {
            // Solo parchea pasos sin evento vinculado ni marca (D4); los
            // pasos nuevos del lote se insertan con snapshot.
            const aceptados: FilaPasoDia[] = [];
            for (const paso of mutacion.pasos) {
              const existente = [...pasosDia.values()].find(
                (p) => claveMaterializacion(p) === claveMaterializacion(paso),
              );
              if (existente) {
                if (existente.evento_id !== null || existente.no_ocurrio_en !== null) {
                  aceptados.push(existente);
                  continue;
                }
                const parcheado: FilaPasoDia = {
                  ...existente,
                  ...paso,
                  id: existente.id,
                  evento_id: existente.evento_id,
                  no_ocurrio_en: existente.no_ocurrio_en,
                  no_ocurrio_por: existente.no_ocurrio_por,
                  ...meta(++secuenciaEventos),
                };
                pasosDia.set(existente.id, parcheado);
                aceptados.push(parcheado);
                continue;
              }
              pasosDia.set(paso.id, { ...paso, ...meta(++secuenciaEventos) });
              aceptados.push(pasosDia.get(paso.id)!);
            }
            // "Aplicar a este día" también asegura el marcador: la fecha
            // queda abierta aunque el lote no trajera pasos nuevos.
            const claveMarcador = `${mutacion.hogar_id}|${mutacion.bebe_id}|${mutacion.fecha}`;
            const existenteMarcador = marcadoresDia.get(claveMarcador);
            let marcador: FilaMarcadorDia;
            if (existenteMarcador) {
              marcador = existenteMarcador;
            } else {
              const secuencia = ++secuenciaMarcadores;
              marcador = {
                hogar_id: mutacion.hogar_id,
                bebe_id: mutacion.bebe_id,
                fecha: mutacion.fecha,
                ...meta(secuencia),
              };
              marcadoresDia.set(claveMarcador, marcador);
            }
            resultados.push({
              id: mutacion.id,
              estado: "aceptada",
              marcadores_dia: [marcador],
              pasos_dia: aceptados.map((p) => structuredClone(p)),
            });
            break;
          }
        }
      } catch (e) {
        resultados.push({
          id: mutacion.id,
          estado: "rechazada",
          motivo: e instanceof ErrorServidor ? e.codigo : "error-servidor",
        });
      }
    }
    return resultados;
  }

  function conectar(): Servidor {
    let sesion: Sesion | null = null;

    /** Exige la sesión del administrador en los métodos de invitación. */
    function exigirAdministrador() {
      if (sesion?.usuarioId !== administradorId) throw new ErrorServidor("sin-permisos");
    }

    const conexion: Servidor = {
      async altaDisponible() {
        return estado === null;
      },
      async darDeAlta(p) {
        if (estado) throw new ErrorServidor("alta-cerrada");
        cuentas.set(p.email, { usuarioId: administradorId, contrasena: p.contrasena });
        estado = {
          version_esquema: 1,
          cursor: 3,
          hogares: [
            {
              id: p.hogarId,
              zona_horaria: p.zonaHoraria,
              administrador_id: administradorId,
              version_contenido: 0,
              eliminado_en: null,
              ...meta(1),
            },
          ],
          membresias: [
            {
              id: p.membresiaId,
              hogar_id: p.hogarId,
              usuario_id: administradorId,
              nombre_visible: p.nombreCuidador,
              // El administrador no necesita email en su fila: la EF de fundación
              // crea la cuenta pero no lo escribe en la membresía (como el servidor real).
              email: null,
              rol: "administrador",
              estado: "activo",
              ...meta(2),
            },
          ],
          bebes: [
            {
              id: p.bebeId,
              hogar_id: p.hogarId,
              nombre: p.nombreBebe,
              fecha_nacimiento: p.fechaNacimiento,
              eliminado_en: null,
              ...meta(3),
            },
          ],
        };
        if (cortarTrasAlta) {
          cortarTrasAlta = false;
          enLinea = false;
        }
      },
      async ingresar({ email, contrasena }) {
        const cuenta = cuentas.get(email);
        if (!cuenta || cuenta.contrasena !== contrasena) {
          throw new ErrorServidor("credenciales-invalidas");
        }
        sesion = { usuarioId: cuenta.usuarioId };
        return sesion;
      },
      async sesionActual() {
        return sesion;
      },
      async pedirRecuperacion(email) {
        if (cuentas.has(email)) enviados.set(email, `token-${++envios}`);
      },
      async enlaceVigente(token) {
        return [...enviados.values()].includes(token);
      },
      async restablecerContrasena(token, contrasena) {
        const email = [...enviados].find(([, t]) => t === token)?.[0];
        const cuenta = email && cuentas.get(email);
        if (!email || !cuenta) throw new ErrorServidor("enlace-invalido");
        if (cuenta.contrasena === contrasena) throw new ErrorServidor("contrasena-repetida");
        enviados.delete(email);
        cuenta.contrasena = contrasena;
        sesion = { usuarioId: cuenta.usuarioId };
        return sesion;
      },
      async pull() {
        if (!sesion || !estado) throw new ErrorServidor("sin-membresia");
        return structuredClone(estado);
      },
      async invitar(email) {
        exigirAdministrador();
        if (pendientes.has(email)) throw new ErrorServidor("invitacion-repetida");
        const hogar = pullFundado();
        // Ya es miembro activo del hogar (aceptó una invitación anterior).
        if (
          hogar.membresias.some(
            (m) => m.email === email && m.estado === "activo",
          )
        ) {
          throw new ErrorServidor("miembro-activo");
        }
        const token = `invitacion-${++envios}`;
        pendientes.set(email, token);
        hogar.membresias.push({
          id: `30000000-0000-4000-8000-00000000000${pendientes.size}`,
          hogar_id: hogar.hogares[0]!.id,
          usuario_id: `20000000-0000-4000-8000-00000000000${pendientes.size}`,
          nombre_visible: null,
          email,
          rol: "cuidador",
          estado: "invitado",
          ...meta(4),
        });
      },
      async reenviar(email) {
        exigirAdministrador();
        if (!pendientes.has(email)) throw new ErrorServidor("invitacion-inexistente");
        pendientes.set(email, `invitacion-${++envios}`);
      },
      async revocar(email) {
        exigirAdministrador();
        if (!pendientes.delete(email)) throw new ErrorServidor("invitacion-inexistente");
        const i = pullFundado().membresias.findIndex(
          (m) => m.email === email && m.estado === "invitado",
        );
        if (i >= 0) pullFundado().membresias.splice(i, 1);
      },
      async invitacionesPendientes() {
        exigirAdministrador();
        return pullFundado()
          .membresias.filter((m) => m.estado === "invitado")
          .map((m) => ({ id: m.id, email: m.email, estado: "invitado" as const }));
      },
      async datosDeInvitacion(token) {
        const email = claveDeToken(pendientes, token);
        if (!email) return null;
        const hogar = pullFundado();
        // La fila 0 es la del administrador (creada en el alta).
        return {
          bebe: hogar.bebes[0]?.nombre ?? null,
          invitado_por: hogar.membresias[0]?.nombre_visible ?? null,
        };
      },
      async aceptarInvitacion(token, contrasena, nombre) {
        const email = claveDeToken(pendientes, token);
        if (!email) throw new ErrorServidor("enlace-invalido");
        const hogar = pullFundado();
        const fila = hogar.membresias.find(
          (m) => m.email === email && m.estado === "invitado",
        );
        if (!fila) throw new ErrorServidor("enlace-invalido");
        pendientes.delete(email);
        cuentas.set(email, { usuarioId: fila.usuario_id, contrasena });
        fila.estado = "activo";
        fila.nombre_visible = nombre;
        sesion = { usuarioId: fila.usuario_id };
        return sesion;
      },
      async pullEventos(cursor) {
        if (!sesion || !estado) throw new ErrorServidor("sin-membresia");
        const cambios = [...eventos.values()]
          .filter((e) => cursor <= 0 || e.secuencia > cursor)
          .sort((a, b) => a.secuencia - b.secuencia);
        // Sección de rutina del mismo canal y cursor (D1): el cliente aplica
        // eventos antes que pasos_dia, así los vínculos llegan después.
        const rutinasCambios = [...rutinas.values()]
          .filter((r) => cursor <= 0 || r.secuencia > cursor)
          .sort((a, b) => a.secuencia - b.secuencia);
        const pasosCambios = [...pasosPlantilla.values()]
          .filter((p) => cursor <= 0 || p.secuencia > cursor)
          .sort((a, b) => a.secuencia - b.secuencia);
        const pasosDiaCambios = [...pasosDia.values()]
          .filter((p) => cursor <= 0 || p.secuencia > cursor)
          .sort((a, b) => a.secuencia - b.secuencia);
        const marcadoresCambios = [...marcadoresDia.values()]
          .filter((m) => cursor <= 0 || m.secuencia > cursor)
          .sort((a, b) => a.secuencia - b.secuencia);
        const maximo = [
          [...eventos.values()].reduce((m, e) => Math.max(m, e.secuencia), 0),
          [...rutinas.values()].reduce((m, r) => Math.max(m, r.secuencia), 0),
          [...pasosPlantilla.values()].reduce((m, p) => Math.max(m, p.secuencia), 0),
          [...pasosDia.values()].reduce((m, p) => Math.max(m, p.secuencia), 0),
          [...marcadoresDia.values()].reduce((m, d) => Math.max(m, d.secuencia), 0),
        ].reduce((m, v) => Math.max(m, v), 0);
        return {
          version_esquema: 3,
          cursor: Math.max(cursor, maximo),
          eventos: structuredClone(cambios),
          rutinas: structuredClone(rutinasCambios),
          pasos_plantilla: structuredClone(pasosCambios),
          marcadores_dia: structuredClone(marcadoresCambios),
          pasos_dia: structuredClone(pasosDiaCambios),
        };
      },
      async pushEventos(mutaciones) {
        if (!sesion || !estado) throw new ErrorServidor("sin-membresia");
        return aplicarMutaciones(mutaciones, sesion.usuarioId);
      },
    };
    const conRed = { ...conexion } as Record<string, (...a: unknown[]) => unknown>;
    for (const [nombre, operacion] of Object.entries(conRed)) {
      if (nombre === "sesionActual") continue;
      conRed[nombre] = async (...a) => {
        if (!enLinea) throw new ErrorServidor("sin-conexion");
        return operacion(...a);
      };
    }
    return conRed as unknown as Servidor;
  }

  return {
    conectar,
    tokenEnviadoA: (email: string) => enviados.get(email),
    tokenDeInvitacion: (email: string) => pendientes.get(email),
    desconectar: () => void (enLinea = false),
    cortarDespuesDelAlta: () => void (cortarTrasAlta = true),
    reconectar: () => void (enLinea = true),
  };
}