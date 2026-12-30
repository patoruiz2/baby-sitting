# Cuidado del bebé

App para que dos cuidadores de un bebé compartan el cuidado: registrar eventos, seguir una rutina diaria, repartirse turnos y tener a mano la información útil. Este glosario fija el vocabulario del dominio; UI, base de datos y spec usan estas palabras.

## El día

**Rutina**:
Plantilla de pasos que describe lo que se espera que pase en el día de un bebé.
_Avoid_: horario, calendario, plan

**Paso**:
Lo que se espera que pase y a qué hora, dentro de una rutina. No es un hecho: no ocurrió hasta que hay un evento que lo cumpla.
_Avoid_: tarea, pendiente, evento planificado, evento esperado

**Paso del día**:
Copia de un paso de la rutina para una fecha concreta. Es lo que se puede cumplir, quedar "sin registro" o marcarse "no ocurrió". Editar la rutina no lo reescribe.
_Avoid_: instancia, ocurrencia, paso materializado

**Excepción de fecha**:
Ajuste de la rutina para un día puntual: saltear, cambiar la hora o agregar un paso, o usar otra rutina ese día. No crea una rutina nueva.
_Avoid_: override, excepción, cambio

**Evento**:
Hecho ocurrido, con hora real, datos y quién lo cargó. Su identidad y autoría no cambian; los datos se pueden corregir dejando rastro, y el evento se puede anular sin borrarlo. Puede cumplir un paso o ser espontáneo.
_Avoid_: registro, log, evento real

**Anulación**:
Marca que oculta un evento de las vistas sin borrarlo: el hecho de que existió no se pierde.
_Avoid_: delete, tombstone, borrado

**Sin registro**:
Estado de un paso cuya hora ya pasó y que no tiene evento que lo cumpla. Se distingue de "no ocurrió", que solo se marca a mano cuando alguien sabe que no pasó.
_Avoid_: salteado, incumplido, vencido

### Tipos de evento

**Toma**:
Evento de alimentación: pecho o biberón.
_Avoid_: comida, feed

**Pañal**:
Evento de cambio de pañal: pis, popo o ambos.
_Avoid_: cambio, diaper

**Sueño**:
Evento con inicio y fin; el fin puede quedar abierto.
_Avoid_: siesta, nap (la siesta es un sueño, no otro tipo)

**Salud**:
Evento de medicación, temperatura o síntoma.
_Avoid_: médico, salud general

**Crecimiento**:
Evento con peso, talla y/o perímetro.
_Avoid_: medición, control

**Nota**:
Evento de texto libre para hitos, vacunas u otras observaciones.
_Avoid_: comentario, diario

## El reparto

**Hogar**:
El grupo de cuidadores y bebés que comparten los mismos datos. Hoy: dos cuidadores y un bebé.
_Avoid_: cuenta, familia, usuario, tenant

**Cuidador**:
Persona del hogar responsable del bebé en algún momento. Hoy son dos.
_Avoid_: usuario, padre, madre, owner

**Administrador del hogar**:
Cuidador que crea el hogar y gestiona invitaciones, revocaciones y el borrado del hogar. Los demás cuidadores tienen acceso operativo completo.
_Avoid_: owner, dueño, superusuario

**Invitación**:
Enlace de un solo uso enviado por email que permite al segundo cuidador definir su contraseña y unirse al hogar. Antes de aceptarla no ve datos del bebé.
_Avoid_: código, invitación pendiente

**Turno**:
Franja de tiempo que define quién está de guardia del bebé: un cuidador, ambos o nadie. No se guarda en los eventos: la guardia se deriva de la hora.
_Avoid_: shift, franja

**Guardia**:
Quién está a cargo del bebé en un instante, derivado del turno que lo cubre. No se guarda en los eventos.
_Avoid_: turno, responsable

**Bloque**:
Franja de la plantilla semanal: hora de inicio, hora de fin y responsable. Al materializarse, genera un turno.
_Avoid_: turno, franja

**Plantilla de turnos**:
Patrón semanal de bloques que genera los turnos de cada fecha.
_Avoid_: horario, rotación

**Excepción de turno**:
Cambio puntual de un turno ya materializado (responsable, horario o anulación) que no altera la plantilla.
_Avoid_: override, cambio puntual

**Solicitud de cambio**:
Propuesta para asignarle un turno a la otra persona o mover su horario; queda pendiente hasta que la otra acepta o rechaza.
_Avoid_: swap, request

**Traspaso**:
Momento en que termina un turno y empieza el siguiente; la app muestra el estado del día y permite una nota.
_Avoid_: handoff, handover

## Lo doméstico

**Tarea**:
Cosa del hogar que hay que hacer, sin responsable asignado. Cualquier cuidador puede darla por hecha y queda registrado quién.
_Avoid_: pendiente, todo, chore, asignación

**Bandeja**:
Lista de tareas sin fecha, disponibles para que cualquier cuidador las tome.
_Avoid_: backlog, inbox, pendientes

## La información útil

**Directorio de emergencias**:
Lista editable de contactos y teléfonos útiles, disponible offline desde el botón SOS.
_Avoid_: contactos, agenda telefónica

**Cita médica**:
Visita o control agendado con fecha, hora opcional, profesional, lugar y notas. Es planificación, no un evento ni un turno de guardia.
_Avoid_: turno médico, turno, evento médico

**Vacuna pendiente**:
Dosis futura anotada con nombre, fecha y nota. No es un evento hasta que se aplica; al aplicarse se archiva y puede generar una Nota.
_Avoid_: vacuna, recordatorio de vacuna

**Guía**:
Contenido de referencia cargado por los cuidadores: título, link o video opcional, nota de cuándo usarla y etiqueta libre opcional.
_Avoid_: artículo, recurso, video

**Sugerencia**:
Consejo breve cargado como contenido (tip del pedagogo, cosa a tener en cuenta) que se muestra como tarjeta o aviso. No es un paso de rutina ni un evento.
_Avoid_: consejo de rutina, tip de paso, recordatorio
