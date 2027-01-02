-- Rutina (ticket-05): plantillas, pasos del día materializados, estados
-- derivados y emparejamiento.
--
-- Modelo (spec v1):
--   * rutinas: plantilla de pasos para un conjunto de días de la semana;
--     un día pertenece a lo sumo a una rutina por bebé (trigger).
--   * pasos_plantilla: qué se espera (tipo/subtipo esperado, hora local de
--     reloj de pared, duración informativa, etiqueta, orden, tolerancia
--     30/60/90, aviso opt-in). Borrado lógico.
--   * marcadores_dia: una fila por fecha ya abierta; existe aunque el día
--     haya quedado sin pasos, para que editar la plantilla no reescriba
--     días pasados.
--   * pasos_dia: snapshot materializado por (hogar, bebé, fecha,
--     clave_origen). El vínculo vive acá (`evento_id`); el evento nunca
--     guarda paso_id. Un evento pertenece a lo sumo a un paso.
--
-- Los estados (esperando/cumplido/sin registro/no ocurrió) NO son columna:
-- se derivan en lectura del cliente con reloj y zona del hogar (D5 cerrada
-- por el owner). La columna no existe para evitar conflictos LWW.
--
-- Instantes reales SIEMPRE en UTC (timestamptz): creado_en, no_ocurrio_en,
-- actualizado_en y la secuencia los sella el servidor. `hora` de plantilla
-- es reloj de pared local (time, sin zona): el instante se deriva al leer
-- con fecha + zona horaria del hogar (D6).

-- 1. Tablas.

create table public.rutinas (
  id uuid primary key,
  hogar_id uuid not null references public.hogares (id) on delete cascade,
  bebe_id uuid not null references public.bebes (id) on delete cascade,
  nombre text check (nombre is null or char_length(nombre) <= 80),
  -- Días ISO 1 (lunes) a 7 (domingo), sin repetidos.
  dias_semana smallint[] not null
    check (dias_semana <@ '{1,2,3,4,5,6,7}'::smallint[]),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  secuencia bigint not null default 0,
  eliminado_en timestamptz,
  eliminado_por uuid references auth.users (id)
);

create index rutinas_hogar_secuencia on public.rutinas (hogar_id, secuencia);

create trigger marcar_sync before insert or update on public.rutinas
  for each row execute function privado.marcar_sync();

create table public.pasos_plantilla (
  id uuid primary key,
  rutina_id uuid not null references public.rutinas (id) on delete cascade,
  hogar_id uuid not null references public.hogares (id) on delete cascade,
  bebe_id uuid not null references public.bebes (id) on delete cascade,
  tipo text not null check (
    tipo in ('toma', 'pañal', 'sueño', 'salud', 'crecimiento', 'nota')
  ),
  subtipo_esperado text check (
    -- Opcional (D3): null = "basta el tipo" para el emparejamiento; si se
    -- define, debe corresponder al tipo (mismo criterio que eventos).
    subtipo_esperado is null
    or (tipo = 'toma' and subtipo_esperado in ('pecho', 'biberón'))
    or (tipo = 'salud' and subtipo_esperado in ('medicación', 'temperatura', 'síntoma'))
  ),
  -- Reloj de pared local (sin zona): el instante se deriva con fecha +
  -- zona horaria del hogar al leer (D6).
  hora time not null,
  duracion_min integer check (duracion_min is null or duracion_min > 0),
  etiqueta text check (etiqueta is null or char_length(etiqueta) <= 80),
  orden integer not null check (orden >= 0),
  tolerancia_min integer not null default 60 check (tolerancia_min in (30, 60, 90)),
  avisar boolean not null default false,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  secuencia bigint not null default 0,
  eliminado_en timestamptz,
  eliminado_por uuid references auth.users (id)
);

create index pasos_plantilla_hogar_secuencia
  on public.pasos_plantilla (hogar_id, secuencia);
create index pasos_plantilla_rutina on public.pasos_plantilla (rutina_id);

create trigger marcar_sync before insert or update on public.pasos_plantilla
  for each row execute function privado.marcar_sync();

create table public.marcadores_dia (
  hogar_id uuid not null references public.hogares (id) on delete cascade,
  bebe_id uuid not null references public.bebes (id) on delete cascade,
  fecha date not null,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  secuencia bigint not null default 0,
  primary key (hogar_id, bebe_id, fecha)
);

create index marcadores_dia_hogar_secuencia
  on public.marcadores_dia (hogar_id, secuencia);

create trigger marcar_sync before insert or update on public.marcadores_dia
  for each row execute function privado.marcar_sync();

create table public.pasos_dia (
  id uuid primary key,
  hogar_id uuid not null references public.hogares (id) on delete cascade,
  bebe_id uuid not null references public.bebes (id) on delete cascade,
  fecha date not null,
  -- Identificador del paso de plantilla de origen: junto con
  -- (hogar, bebé, fecha) es la clave de idempotencia de la materialización.
  clave_origen uuid not null,
  -- Snapshot de los campos del paso al materializar: editar o borrar la
  -- plantilla no reescribe días ya creados.
  tipo text not null check (
    tipo in ('toma', 'pañal', 'sueño', 'salud', 'crecimiento', 'nota')
  ),
  subtipo_esperado text check (
    -- Opcional (D3): null = "basta el tipo" para el emparejamiento; si se
    -- define, debe corresponder al tipo (mismo criterio que eventos).
    subtipo_esperado is null
    or (tipo = 'toma' and subtipo_esperado in ('pecho', 'biberón'))
    or (tipo = 'salud' and subtipo_esperado in ('medicación', 'temperatura', 'síntoma'))
  ),
  hora time not null,
  duracion_min integer check (duracion_min is null or duracion_min > 0),
  etiqueta text check (etiqueta is null or char_length(etiqueta) <= 80),
  orden integer not null check (orden >= 0),
  tolerancia_min integer not null default 60 check (tolerancia_min in (30, 60, 90)),
  avisar boolean not null default false,
  -- El vínculo vive acá; un evento pertenece a lo sumo a un paso del día.
  evento_id uuid references public.eventos (id) on delete set null,
  no_ocurrio_en timestamptz,
  no_ocurrio_por uuid references auth.users (id),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  secuencia bigint not null default 0,
  unique (hogar_id, bebe_id, fecha, clave_origen)
);

create index pasos_dia_hogar_secuencia on public.pasos_dia (hogar_id, secuencia);
create index pasos_dia_fecha on public.pasos_dia (hogar_id, bebe_id, fecha);
create unique index pasos_dia_evento_unico on public.pasos_dia (evento_id)
  where evento_id is not null;

create trigger marcar_sync before insert or update on public.pasos_dia
  for each row execute function privado.marcar_sync();

-- 2. Solapamiento: un día de la semana pertenece a lo sumo a una rutina por
-- bebé (criterio 1 del ticket: la UI y el servidor lo rechazan).

create function privado.dias_sin_solaparse() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (
    select 1 from public.rutinas r
    where r.hogar_id = new.hogar_id
      and r.bebe_id = new.bebe_id
      and r.id <> new.id
      and r.eliminado_en is null
      and r.dias_semana && new.dias_semana
  ) then
    raise exception 'dias_solapados';
  end if;
  return new;
end $$;

create trigger rutinas_dias_sin_solaparse before insert or update of dias_semana
  on public.rutinas for each row execute function privado.dias_sin_solaparse();

-- 3. RLS: lectura para miembros activos; la escritura solo pasa por las RPC.

alter table public.rutinas enable row level security;
alter table public.pasos_plantilla enable row level security;
alter table public.marcadores_dia enable row level security;
alter table public.pasos_dia enable row level security;

revoke all on public.rutinas from anon, authenticated;
revoke all on public.pasos_plantilla from anon, authenticated;
revoke all on public.marcadores_dia from anon, authenticated;
revoke all on public.pasos_dia from anon, authenticated;
grant select on public.rutinas to authenticated;
grant select on public.pasos_plantilla to authenticated;
grant select on public.marcadores_dia to authenticated;
grant select on public.pasos_dia to authenticated;
grant all on public.rutinas to service_role;
grant all on public.pasos_plantilla to service_role;
grant all on public.marcadores_dia to service_role;
grant all on public.pasos_dia to service_role;

create policy miembros_leen on public.rutinas for select to authenticated
  using (privado.es_miembro_activo(hogar_id));
create policy miembros_leen on public.pasos_plantilla for select to authenticated
  using (privado.es_miembro_activo(hogar_id));
create policy miembros_leen on public.marcadores_dia for select to authenticated
  using (privado.es_miembro_activo(hogar_id));
create policy miembros_leen on public.pasos_dia for select to authenticated
  using (privado.es_miembro_activo(hogar_id));

-- 4. Validación de la forma de las filas de rutina (el servidor repite las
-- reglas críticas del cliente, como `evento_valido` para eventos).

create function privado.rutina_valida(f jsonb) returns boolean
language sql stable set search_path = '' as $$
  -- coalesce(..., false): `#>>`/`->>` sobre claves ausentes devuelve SQL
  -- NULL y la lógica de tres valores propaga NULL; sólo se acepta lo
  -- demostrablemente válido. Los elementos se leen como texto
  -- (jsonb_array_elements_text) para que el regex y el count(distinct)
  -- comparen el valor tal como llega.
  select coalesce(
    (f ->> 'id') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    and jsonb_typeof(f -> 'dias_semana') = 'array'
    and jsonb_array_length(f -> 'dias_semana') between 1 and 7
    and not exists (
      select 1 from jsonb_array_elements_text(f -> 'dias_semana') d (valor)
      where d.valor !~ '^[1-7]$'
    )
    and (
      select count(distinct d.valor) from jsonb_array_elements_text(f -> 'dias_semana') d (valor)
    ) = jsonb_array_length(f -> 'dias_semana')
    and (f ->> 'nombre' is null or char_length(f ->> 'nombre') <= 80),
    false
  );
$$;

create function privado.paso_valido(f jsonb) returns boolean
language sql stable set search_path = '' as $$
  -- `hora` admite HH:MM (contrato del cliente) y HH:MI:SS (fila almacenada
  -- en la columna `time`); la salida canónica se normaliza con
  -- `paso_a_json` para que el cliente siempre reciba HH:MM.
  select coalesce(
    (f ->> 'id') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    and f ->> 'tipo' in ('toma', 'pañal', 'sueño', 'salud', 'crecimiento', 'nota')
    and (
      -- Opcional (D3): null = "basta el tipo" para el emparejamiento; si se
      -- define, debe corresponder al tipo (mismo criterio que eventos).
      f ->> 'subtipo_esperado' is null
      or (f ->> 'tipo' = 'toma' and f ->> 'subtipo_esperado' in ('pecho', 'biberón'))
      or (f ->> 'tipo' = 'salud' and f ->> 'subtipo_esperado' in ('medicación', 'temperatura', 'síntoma'))
    )
    and f ->> 'hora' ~ '^[0-9]{2}:[0-9]{2}(:[0-9]{2})?$'
    and (f ->> 'duracion_min' is null or (f ->> 'duracion_min')::int > 0)
    and (f ->> 'etiqueta' is null or char_length(f ->> 'etiqueta') <= 80)
    and (f ->> 'orden')::int >= 0
    and (f ->> 'tolerancia_min')::int in (30, 60, 90),
    false
  );
$$;

-- Serialización canónica de un paso (de plantilla o del día): la columna
-- `time` la renderiza con segundos (`HH24:MI:SS`) pero el contrato del
-- cliente define `hora` como reloj de pared `HH:MM` (D6). Se normaliza aquí
-- para que pull y push devuelvan siempre el mismo formato.
create function privado.paso_a_json(f jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_set(
    f,
    '{hora}',
    to_jsonb(to_char((f ->> 'hora')::time, 'HH24:MI'))
  );
$$;

-- 5. Pull ampliado: el mismo canal de eventos (mismo cursor) incorpora las
-- cuatro secciones de rutina (D1). El cliente aplica eventos antes que
-- pasos_dia.

create or replace function public.pull_eventos(p_cursor bigint default 0) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  hogar uuid;
  eventos jsonb;
  rutinas jsonb;
  pasos_plantilla jsonb;
  marcadores_dia jsonb;
  pasos_dia jsonb;
  nuevo_cursor bigint;
begin
  select m.hogar_id into hogar from public.membresias m
  where m.usuario_id = (select auth.uid()) and m.estado = 'activo'
  order by m.secuencia limit 1;
  if hogar is null then
    raise exception 'sin_membresia';
  end if;

  if p_cursor is null or p_cursor = 0 then
    select coalesce(jsonb_agg(to_jsonb(e) order by e.secuencia), '[]') into eventos
    from public.eventos e where e.hogar_id = hogar;
    select coalesce(jsonb_agg(to_jsonb(r) order by r.secuencia), '[]') into rutinas
    from public.rutinas r where r.hogar_id = hogar;
    select coalesce(jsonb_agg(privado.paso_a_json(to_jsonb(p)) order by p.secuencia), '[]')
      into pasos_plantilla
    from public.pasos_plantilla p where p.hogar_id = hogar;
    select coalesce(jsonb_agg(to_jsonb(m) order by m.secuencia), '[]') into marcadores_dia
    from public.marcadores_dia m where m.hogar_id = hogar;
    select coalesce(jsonb_agg(privado.paso_a_json(to_jsonb(p)) order by p.secuencia), '[]')
      into pasos_dia
    from public.pasos_dia p where p.hogar_id = hogar;
  else
    select coalesce(jsonb_agg(to_jsonb(e) order by e.secuencia), '[]') into eventos
    from public.eventos e where e.hogar_id = hogar and e.secuencia > p_cursor;
    select coalesce(jsonb_agg(to_jsonb(r) order by r.secuencia), '[]') into rutinas
    from public.rutinas r where r.hogar_id = hogar and r.secuencia > p_cursor;
    select coalesce(jsonb_agg(privado.paso_a_json(to_jsonb(p)) order by p.secuencia), '[]')
      into pasos_plantilla
    from public.pasos_plantilla p
    where p.hogar_id = hogar and p.secuencia > p_cursor;
    select coalesce(jsonb_agg(to_jsonb(m) order by m.secuencia), '[]') into marcadores_dia
    from public.marcadores_dia m where m.hogar_id = hogar and m.secuencia > p_cursor;
    select coalesce(jsonb_agg(privado.paso_a_json(to_jsonb(p)) order by p.secuencia), '[]')
      into pasos_dia
    from public.pasos_dia p
    where p.hogar_id = hogar and p.secuencia > p_cursor;
  end if;

  select coalesce(max(s), coalesce(p_cursor, 0)) into nuevo_cursor
  from (
    select max(secuencia) as s from public.eventos where hogar_id = hogar
    union all select max(secuencia) from public.rutinas where hogar_id = hogar
    union all select max(secuencia) from public.pasos_plantilla where hogar_id = hogar
    union all select max(secuencia) from public.marcadores_dia where hogar_id = hogar
    union all select max(secuencia) from public.pasos_dia where hogar_id = hogar
  ) t;

  return jsonb_build_object(
    'version_esquema', 3,
    'cursor', nuevo_cursor,
    'eventos', eventos,
    'rutinas', rutinas,
    'pasos_plantilla', pasos_plantilla,
    'marcadores_dia', marcadores_dia,
    'pasos_dia', pasos_dia
  );
end $$;

-- 6. Push ampliado: mutaciones de rutina tipadas e idempotentes. Revalida
-- las invariantes críticas (solapamiento por trigger, claves únicas por los
-- índices, un evento a lo sumo un paso) y sella los metadatos de sync.

create or replace function public.push_eventos(mutaciones jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  mut jsonb;
  resultado jsonb := '[]'::jsonb;
  fila jsonb;
  actual jsonb;
  insertado boolean;
  sueno_previo uuid;
  sueno_abierto uuid;
  evento_canonico jsonb;
  paso jsonb;
  paso_dia jsonb;
  evento_ref uuid;
  pasos_insertados jsonb := '[]'::jsonb;
begin
  for mut in select * from jsonb_array_elements(mutaciones) loop
    begin
      -- El cuidador debe ser miembro activo del hogar de la mutación.
      if not privado.es_miembro_activo((mut ->> 'hogar_id')::uuid) then
        raise exception 'sin_permisos';
      end if;

      case mut ->> 'tipo'
        when 'crear_evento' then
          fila := mut -> 'evento';
          if privado.evento_valido(fila) is not true then
            raise exception 'evento_invalido';
          end if;
          if (fila ->> 'registrado_por') is distinct from (select auth.uid())::text then
            raise exception 'autoría_inválida';
          end if;
          if (fila ->> 'hogar_id')::uuid <> (mut ->> 'hogar_id')::uuid then
            raise exception 'hogar_inválido';
          end if;
          -- Vínculo: el bebé debe existir y pertenecer al hogar de la mutación.
          if not exists (
            select 1 from public.bebes b
            where b.id = (fila ->> 'bebe_id')::uuid
              and b.hogar_id = (fila ->> 'hogar_id')::uuid
              and b.eliminado_en is null
          ) then
            raise exception 'hogar_inválido';
          end if;

          insert into public.eventos (
            id, hogar_id, bebe_id, tipo, subtipo, ocurrido_en, termina_en,
            datos, nota, registrado_por
          ) values (
            (fila ->> 'id')::uuid,
            (fila ->> 'hogar_id')::uuid,
            (fila ->> 'bebe_id')::uuid,
            fila ->> 'tipo',
            fila ->> 'subtipo',
            (fila ->> 'ocurrido_en')::timestamptz,
            (fila ->> 'termina_en')::timestamptz,
            fila -> 'datos',
            fila ->> 'nota',
            (fila ->> 'registrado_por')::uuid
          )
          on conflict (id) do nothing;

          get diagnostics insertado = row_count;

          if insertado then
            -- Al iniciar un sueño abierto se cierra el anterior en el
            -- ocurrido_en del nuevo y queda marcado con fin estimado.
            if fila ->> 'tipo' = 'sueño' and fila ->> 'termina_en' is null then
              select e.id into sueno_previo
              from public.eventos e
              where e.hogar_id = (fila ->> 'hogar_id')::uuid
                and e.bebe_id = (fila ->> 'bebe_id')::uuid
                and e.tipo = 'sueño'
                and e.termina_en is null
                and e.anulado_en is null
                and e.id <> (fila ->> 'id')::uuid
              order by e.ocurrido_en desc
              limit 1;
              if sueno_previo is not null then
                update public.eventos set
                  termina_en = (fila ->> 'ocurrido_en')::timestamptz,
                  datos = datos || '{"fin_estimado": true}'::jsonb
                where id = sueno_previo;
              end if;
            end if;
          end if;

          -- Un reintento devuelve el evento existente sin duplicarlo.
          select to_jsonb(e) into evento_canonico
          from public.eventos e where e.id = (fila ->> 'id')::uuid;

          resultado := resultado || jsonb_build_array(jsonb_build_object(
            'id', mut ->> 'id', 'estado', 'aceptada', 'evento', evento_canonico));

        when 'cerrar_sueno' then
          update public.eventos set
            termina_en = (mut ->> 'termina_en')::timestamptz,
            datos = datos || jsonb_build_object('fin_estimado', (mut ->> 'fin_estimado')::boolean)
          where id = (mut ->> 'evento_id')::uuid
            and hogar_id = (mut ->> 'hogar_id')::uuid
            and tipo = 'sueño'
            and anulado_en is null;
          if not found then
            raise exception 'evento_inexistente';
          end if;
          select to_jsonb(e) into evento_canonico
          from public.eventos e where e.id = (mut ->> 'evento_id')::uuid;
          resultado := resultado || jsonb_build_array(jsonb_build_object(
            'id', mut ->> 'id', 'estado', 'aceptada', 'evento', evento_canonico));

        when 'anular_evento' then
          -- Autoría: quien anula debe ser el cuidador autenticado.
          if (mut ->> 'anulado_por') is distinct from (select auth.uid())::text then
            raise exception 'autoría_inválida';
          end if;
          update public.eventos set
            anulado_en = (mut ->> 'anulado_en')::timestamptz,
            anulado_por = (mut ->> 'anulado_por')::uuid
          where id = (mut ->> 'evento_id')::uuid
            and hogar_id = (mut ->> 'hogar_id')::uuid
            and anulado_en is null;
          -- Si ya estaba anulado, la mutación es idempotente: no falla.
          select to_jsonb(e) into evento_canonico
          from public.eventos e where e.id = (mut ->> 'evento_id')::uuid;
          if evento_canonico is null then
            raise exception 'evento_inexistente';
          end if;
          resultado := resultado || jsonb_build_array(jsonb_build_object(
            'id', mut ->> 'id', 'estado', 'aceptada', 'evento', evento_canonico));

        when 'reabrir_sueno' then
          -- Revierte el cierre estimado: el sueño vuelve a quedar abierto.
          update public.eventos set
            termina_en = null,
            datos = datos || '{"fin_estimado": false}'::jsonb
          where id = (mut ->> 'evento_id')::uuid
            and hogar_id = (mut ->> 'hogar_id')::uuid
            and tipo = 'sueño'
            and anulado_en is null;
          if not found then
            raise exception 'evento_inexistente';
          end if;
          select to_jsonb(e) into evento_canonico
          from public.eventos e where e.id = (mut ->> 'evento_id')::uuid;
          resultado := resultado || jsonb_build_array(jsonb_build_object(
            'id', mut ->> 'id', 'estado', 'aceptada', 'evento', evento_canonico));

        when 'corregir_evento' then
          select to_jsonb(e) into actual
          from public.eventos e
          where e.id = (mut ->> 'evento_id')::uuid
            and e.hogar_id = (mut ->> 'hogar_id')::uuid;
          if actual is null then
            raise exception 'evento_inexistente';
          end if;
          -- La anulación es final.
          if actual ->> 'anulado_en' is not null then
            raise exception 'evento_anulado';
          end if;
          -- Autoría de la edición (IS DISTINCT FROM cubre la mutación sin
          -- `editado_por`, que con <> se colaba por NULL).
          if (mut ->> 'editado_por') is distinct from (select auth.uid())::text then
            raise exception 'autoría_inválida';
          end if;

          -- Parche sobre la fila almacenada; los campos inmutables
          -- (id, tipo, subtipo, registrado_por, creado_en) no entran.
          actual := actual
            || jsonb_build_object(
                 'ocurrido_en', coalesce(mut -> 'ocurrido_en', actual -> 'ocurrido_en')
               );
          if mut ? 'nota' then
            actual := jsonb_set(actual, '{nota}', coalesce(mut -> 'nota', 'null'::jsonb));
          end if;
          if mut ? 'termina_en' then
            actual := jsonb_set(actual, '{termina_en}', coalesce(mut -> 'termina_en', 'null'::jsonb));
          end if;
          -- El parche de `datos` se fusiona sobre los datos almacenados, no los
          -- reemplaza, igual que el servidor falso.
          if mut ? 'datos' then
            actual := jsonb_set(actual, '{datos}', actual -> 'datos' || coalesce(mut -> 'datos', '{}'::jsonb), true);
          end if;

          if privado.evento_valido(actual) is not true then
            raise exception 'evento_invalido';
          end if;
          -- Un sueno abierto no puede convivir con otro del mismo bebé.
          if actual ->> 'tipo' = 'sueño' and actual ->> 'termina_en' is null then
            select e.id into sueno_abierto
            from public.eventos e
            where e.hogar_id = (mut ->> 'hogar_id')::uuid
              and e.bebe_id = (actual ->> 'bebe_id')::uuid
              and e.tipo = 'sueño'
              and e.termina_en is null
              and e.anulado_en is null
              and e.id <> (mut ->> 'evento_id')::uuid
            limit 1;
            if sueno_abierto is not null then
              raise exception 'sueno_abierto';
            end if;
          end if;

          update public.eventos set
            ocurrido_en = (actual ->> 'ocurrido_en')::timestamptz,
            termina_en = (nullif(actual ->> 'termina_en', '')::timestamptz),
            datos = actual -> 'datos',
            nota = actual ->> 'nota',
            editado_en = (mut ->> 'editado_en')::timestamptz,
            editado_por = (mut ->> 'editado_por')::uuid
          where id = (mut ->> 'evento_id')::uuid
            and anulado_en is null;

          select to_jsonb(e) into evento_canonico
          from public.eventos e where e.id = (mut ->> 'evento_id')::uuid;
          resultado := resultado || jsonb_build_array(jsonb_build_object(
            'id', mut ->> 'id', 'estado', 'aceptada', 'evento', evento_canonico));

        -- --- Rutina (ticket-05) ---

        when 'crear_rutina' then
          fila := mut -> 'rutina';
          if privado.rutina_valida(fila) is not true then
            raise exception 'rutina_invalida';
          end if;
          if (fila ->> 'hogar_id')::uuid <> (mut ->> 'hogar_id')::uuid then
            raise exception 'hogar_inválido';
          end if;
          if not exists (
            select 1 from public.bebes b
            where b.id = (fila ->> 'bebe_id')::uuid
              and b.hogar_id = (fila ->> 'hogar_id')::uuid
              and b.eliminado_en is null
          ) then
            raise exception 'hogar_inválido';
          end if;
          insert into public.rutinas (id, hogar_id, bebe_id, nombre, dias_semana)
          values (
            (fila ->> 'id')::uuid,
            (fila ->> 'hogar_id')::uuid,
            (fila ->> 'bebe_id')::uuid,
            fila ->> 'nombre',
            array(select (d::text)::smallint from jsonb_array_elements_text(fila -> 'dias_semana') d)
          )
          on conflict (id) do nothing;
          select to_jsonb(r) into actual from public.rutinas r where r.id = (fila ->> 'id')::uuid;
          resultado := resultado || jsonb_build_array(jsonb_build_object(
            'id', mut ->> 'id', 'estado', 'aceptada', 'rutinas', jsonb_build_array(actual)));

        when 'actualizar_rutina' then
          update public.rutinas set
            nombre = nullif(mut ->> 'nombre', ''),
            dias_semana = array(select (d::text)::smallint from jsonb_array_elements_text(mut -> 'dias_semana') d)
          where id = (mut ->> 'rutina_id')::uuid
            and hogar_id = (mut ->> 'hogar_id')::uuid
            and eliminado_en is null;
          if not found then
            raise exception 'rutina_inexistente';
          end if;
          select to_jsonb(r) into actual from public.rutinas r where r.id = (mut ->> 'rutina_id')::uuid;
          resultado := resultado || jsonb_build_array(jsonb_build_object(
            'id', mut ->> 'id', 'estado', 'aceptada', 'rutinas', jsonb_build_array(actual)));

        when 'eliminar_rutina' then
          update public.rutinas set
            eliminado_en = (mut ->> 'eliminado_en')::timestamptz,
            eliminado_por = (mut ->> 'eliminado_por')::uuid
          where id = (mut ->> 'rutina_id')::uuid
            and hogar_id = (mut ->> 'hogar_id')::uuid
            and eliminado_en is null;
          select to_jsonb(r) into actual from public.rutinas r where r.id = (mut ->> 'rutina_id')::uuid;
          if actual is null then
            raise exception 'rutina_inexistente';
          end if;
          resultado := resultado || jsonb_build_array(jsonb_build_object(
            'id', mut ->> 'id', 'estado', 'aceptada', 'rutinas', jsonb_build_array(actual)));

        when 'crear_paso_plantilla' then
          fila := mut -> 'paso';
          if privado.paso_valido(fila) is not true then
            raise exception 'paso_invalido';
          end if;
          -- La rutina debe existir, pertenecer al hogar y ser del mismo
          -- bebé que el paso.
          if not exists (
            select 1 from public.rutinas r
            where r.id = (fila ->> 'rutina_id')::uuid
              and r.hogar_id = (mut ->> 'hogar_id')::uuid
              and r.bebe_id = (fila ->> 'bebe_id')::uuid
              and r.eliminado_en is null
          ) then
            raise exception 'rutina_inexistente';
          end if;
          insert into public.pasos_plantilla (
            id, rutina_id, hogar_id, bebe_id, tipo, subtipo_esperado, hora,
            duracion_min, etiqueta, orden, tolerancia_min, avisar
          ) values (
            (fila ->> 'id')::uuid,
            (fila ->> 'rutina_id')::uuid,
            (fila ->> 'hogar_id')::uuid,
            (fila ->> 'bebe_id')::uuid,
            fila ->> 'tipo',
            fila ->> 'subtipo_esperado',
            (fila ->> 'hora')::time,
            nullif(fila ->> 'duracion_min', '')::int,
            fila ->> 'etiqueta',
            (fila ->> 'orden')::int,
            (fila ->> 'tolerancia_min')::int,
            coalesce((fila ->> 'avisar')::boolean, false)
          )
          on conflict (id) do nothing;
          select privado.paso_a_json(to_jsonb(p)) into actual
          from public.pasos_plantilla p where p.id = (fila ->> 'id')::uuid;
          resultado := resultado || jsonb_build_array(jsonb_build_object(
            'id', mut ->> 'id', 'estado', 'aceptada', 'pasos_plantilla', jsonb_build_array(actual)));

        when 'actualizar_paso_plantilla' then
          select to_jsonb(p) into actual
          from public.pasos_plantilla p
          where p.id = (mut ->> 'paso_id')::uuid
            and p.hogar_id = (mut ->> 'hogar_id')::uuid
            and p.eliminado_en is null;
          if actual is null then
            raise exception 'paso_inexistente';
          end if;
          -- Parche: solo los campos presentes; el tipo llega como
          -- `tipo_evento` (el discriminador `tipo` ya se usó). Un null de
          -- JSON explícito (`mut -> campo` no es SQL NULL) limpia el campo;
          -- la clave ausente lo deja como está.
          actual := actual || jsonb_build_object(
            'tipo', coalesce(mut ->> 'tipo_evento', actual ->> 'tipo'),
            'subtipo_esperado', coalesce(mut -> 'subtipo_esperado', actual -> 'subtipo_esperado'),
            'hora', coalesce(mut ->> 'hora', actual ->> 'hora'),
            'duracion_min', coalesce(mut -> 'duracion_min', actual -> 'duracion_min'),
            'etiqueta', coalesce(mut -> 'etiqueta', actual -> 'etiqueta'),
            'orden', coalesce(mut ->> 'orden', actual ->> 'orden'),
            'tolerancia_min', coalesce(mut ->> 'tolerancia_min', actual ->> 'tolerancia_min'),
            'avisar', coalesce(mut ->> 'avisar', actual ->> 'avisar')
          );
          if privado.paso_valido(actual) is not true then
            raise exception 'paso_invalido';
          end if;
          update public.pasos_plantilla set
            tipo = actual ->> 'tipo',
            subtipo_esperado = actual ->> 'subtipo_esperado',
            hora = (actual ->> 'hora')::time,
            duracion_min = nullif(actual ->> 'duracion_min', '')::int,
            etiqueta = actual ->> 'etiqueta',
            orden = (actual ->> 'orden')::int,
            tolerancia_min = (actual ->> 'tolerancia_min')::int,
            avisar = (actual ->> 'avisar')::boolean
          where id = (mut ->> 'paso_id')::uuid;
          select privado.paso_a_json(to_jsonb(p)) into actual
          from public.pasos_plantilla p where p.id = (mut ->> 'paso_id')::uuid;
          resultado := resultado || jsonb_build_array(jsonb_build_object(
            'id', mut ->> 'id', 'estado', 'aceptada', 'pasos_plantilla', jsonb_build_array(actual)));

        when 'eliminar_paso_plantilla' then
          update public.pasos_plantilla set
            eliminado_en = (mut ->> 'eliminado_en')::timestamptz,
            eliminado_por = (mut ->> 'eliminado_por')::uuid
          where id = (mut ->> 'paso_id')::uuid
            and hogar_id = (mut ->> 'hogar_id')::uuid
            and eliminado_en is null;
          select privado.paso_a_json(to_jsonb(p)) into actual
          from public.pasos_plantilla p where p.id = (mut ->> 'paso_id')::uuid;
          if actual is null then
            raise exception 'paso_inexistente';
          end if;
          resultado := resultado || jsonb_build_array(jsonb_build_object(
            'id', mut ->> 'id', 'estado', 'aceptada', 'pasos_plantilla', jsonb_build_array(actual)));

        when 'materializar_dia' then
          -- Idempotente por (hogar, bebé, fecha, clave_origen): lo que ya
          -- existe se devuelve sin duplicar; lo que falta entra con snapshot.
          -- El marcador se crea una sola vez (aunque el día quede sin pasos).
          if not exists (
            select 1 from public.bebes b
            where b.id = (mut ->> 'bebe_id')::uuid
              and b.hogar_id = (mut ->> 'hogar_id')::uuid
              and b.eliminado_en is null
          ) then
            raise exception 'hogar_inválido';
          end if;
          for paso_dia in select * from jsonb_array_elements(mut -> 'pasos') loop
            if privado.paso_valido(paso_dia) is not true then
              raise exception 'paso_invalido';
            end if;
            insert into public.pasos_dia (
              id, hogar_id, bebe_id, fecha, clave_origen, tipo, subtipo_esperado,
              hora, duracion_min, etiqueta, orden, tolerancia_min, avisar
            ) values (
              (paso_dia ->> 'id')::uuid,
              (mut ->> 'hogar_id')::uuid,
              (paso_dia ->> 'bebe_id')::uuid,
              (mut ->> 'fecha')::date,
              (paso_dia ->> 'clave_origen')::uuid,
              paso_dia ->> 'tipo',
              paso_dia ->> 'subtipo_esperado',
              (paso_dia ->> 'hora')::time,
              nullif(paso_dia ->> 'duracion_min', '')::int,
              paso_dia ->> 'etiqueta',
              (paso_dia ->> 'orden')::int,
              (paso_dia ->> 'tolerancia_min')::int,
              coalesce((paso_dia ->> 'avisar')::boolean, false)
            )
            on conflict (hogar_id, bebe_id, fecha, clave_origen) do nothing;

            select privado.paso_a_json(to_jsonb(p)) into paso
            from public.pasos_dia p
            where p.hogar_id = (mut ->> 'hogar_id')::uuid
              and p.bebe_id = (paso_dia ->> 'bebe_id')::uuid
              and p.fecha = (mut ->> 'fecha')::date
              and p.clave_origen = (paso_dia ->> 'clave_origen')::uuid;
            if paso is null then
              raise exception 'materializacion_fallida';
            end if;
            pasos_insertados := pasos_insertados || jsonb_build_array(paso);
          end loop;

          insert into public.marcadores_dia (hogar_id, bebe_id, fecha)
          values (
            (mut ->> 'hogar_id')::uuid,
            (mut ->> 'bebe_id')::uuid,
            (mut ->> 'fecha')::date
          )
          on conflict (hogar_id, bebe_id, fecha) do nothing;

          select to_jsonb(m) into actual
          from public.marcadores_dia m
          where m.hogar_id = (mut ->> 'hogar_id')::uuid
            and m.bebe_id = (mut ->> 'bebe_id')::uuid
            and m.fecha = (mut ->> 'fecha')::date;

          resultado := resultado || jsonb_build_array(jsonb_build_object(
            'id', mut ->> 'id', 'estado', 'aceptada',
            'marcadores_dia', jsonb_build_array(actual),
            'pasos_dia', pasos_insertados));
          pasos_insertados := '[]'::jsonb;

        when 'vincular_paso_dia' then
          select to_jsonb(p) into paso
          from public.pasos_dia p
          where p.id = (mut ->> 'paso_dia_id')::uuid
            and p.hogar_id = (mut ->> 'hogar_id')::uuid;
          if paso is null then
            raise exception 'paso_dia_inexistente';
          end if;
          if mut ->> 'evento_id' is null then
            -- Desvincular (anulación, deshacer o corrección fuera de ventana).
            update public.pasos_dia set evento_id = null
            where id = (mut ->> 'paso_dia_id')::uuid;
          else
            evento_ref := (mut ->> 'evento_id')::uuid;
            -- El evento debe existir, no estar anulado, no tener otro paso y
            -- pertenecer al mismo hogar y bebé que el paso del día.
            if not exists (
              select 1 from public.eventos e
              where e.id = evento_ref
                and e.anulado_en is null
                and e.hogar_id = (mut ->> 'hogar_id')::uuid
                and e.bebe_id = (paso ->> 'bebe_id')::uuid
            ) then
              raise exception 'evento_invalido';
            end if;
            if exists (
              select 1 from public.pasos_dia p
              where p.evento_id = evento_ref and p.id <> (mut ->> 'paso_dia_id')::uuid
            ) then
              raise exception 'evento_ya_vinculado';
            end if;
            -- Vincular un evento real limpia una marca "no ocurrió" previa:
            -- el hecho registrado manda sobre la marca manual.
            update public.pasos_dia set
              evento_id = evento_ref,
              no_ocurrio_en = null,
              no_ocurrio_por = null
            where id = (mut ->> 'paso_dia_id')::uuid;
          end if;
          select privado.paso_a_json(to_jsonb(p)) into paso
          from public.pasos_dia p where p.id = (mut ->> 'paso_dia_id')::uuid;
          resultado := resultado || jsonb_build_array(jsonb_build_object(
            'id', mut ->> 'id', 'estado', 'aceptada', 'pasos_dia', jsonb_build_array(paso)));

        when 'marcar_no_ocurrio' then
          update public.pasos_dia set
            no_ocurrio_en = nullif(mut ->> 'no_ocurrio_en', '')::timestamptz,
            no_ocurrio_por = nullif(mut ->> 'no_ocurrio_por', '')::uuid
          where id = (mut ->> 'paso_dia_id')::uuid
            and hogar_id = (mut ->> 'hogar_id')::uuid;
          if not found then
            raise exception 'paso_dia_inexistente';
          end if;
          select privado.paso_a_json(to_jsonb(p)) into paso
          from public.pasos_dia p where p.id = (mut ->> 'paso_dia_id')::uuid;
          resultado := resultado || jsonb_build_array(jsonb_build_object(
            'id', mut ->> 'id', 'estado', 'aceptada', 'pasos_dia', jsonb_build_array(paso)));

        when 'aplicar_plantilla_a_dia' then
          -- "Aplicar a este día" (D4): parchea solo pasos sin evento vinculado
          -- ni marca; los pasos nuevos del lote se insertan con snapshot y
          -- los de plantillas borradas NO se eliminan. La fecha queda abierta
          -- (marcador) aunque el lote no trajera pasos nuevos.
          if not exists (
            select 1 from public.bebes b
            where b.id = (mut ->> 'bebe_id')::uuid
              and b.hogar_id = (mut ->> 'hogar_id')::uuid
              and b.eliminado_en is null
          ) then
            raise exception 'hogar_inválido';
          end if;
          for paso_dia in select * from jsonb_array_elements(mut -> 'pasos') loop
            if privado.paso_valido(paso_dia) is not true then
              raise exception 'paso_invalido';
            end if;
            insert into public.pasos_dia (
              id, hogar_id, bebe_id, fecha, clave_origen, tipo, subtipo_esperado,
              hora, duracion_min, etiqueta, orden, tolerancia_min, avisar
            ) values (
              (paso_dia ->> 'id')::uuid,
              (mut ->> 'hogar_id')::uuid,
              (paso_dia ->> 'bebe_id')::uuid,
              (mut ->> 'fecha')::date,
              (paso_dia ->> 'clave_origen')::uuid,
              paso_dia ->> 'tipo',
              paso_dia ->> 'subtipo_esperado',
              (paso_dia ->> 'hora')::time,
              nullif(paso_dia ->> 'duracion_min', '')::int,
              paso_dia ->> 'etiqueta',
              (paso_dia ->> 'orden')::int,
              (paso_dia ->> 'tolerancia_min')::int,
              coalesce((paso_dia ->> 'avisar')::boolean, false)
            )
            on conflict (hogar_id, bebe_id, fecha, clave_origen) do update set
              tipo = excluded.tipo,
              subtipo_esperado = excluded.subtipo_esperado,
              hora = excluded.hora,
              duracion_min = excluded.duracion_min,
              etiqueta = excluded.etiqueta,
              orden = excluded.orden,
              tolerancia_min = excluded.tolerancia_min,
              avisar = excluded.avisar
            where public.pasos_dia.evento_id is null
              and public.pasos_dia.no_ocurrio_en is null;

            select privado.paso_a_json(to_jsonb(p)) into paso
            from public.pasos_dia p
            where p.hogar_id = (mut ->> 'hogar_id')::uuid
              and p.bebe_id = (paso_dia ->> 'bebe_id')::uuid
              and p.fecha = (mut ->> 'fecha')::date
              and p.clave_origen = (paso_dia ->> 'clave_origen')::uuid;
            if paso is null then
              raise exception 'materializacion_fallida';
            end if;
            pasos_insertados := pasos_insertados || jsonb_build_array(paso);
          end loop;

          insert into public.marcadores_dia (hogar_id, bebe_id, fecha)
          values (
            (mut ->> 'hogar_id')::uuid,
            (mut ->> 'bebe_id')::uuid,
            (mut ->> 'fecha')::date
          )
          on conflict (hogar_id, bebe_id, fecha) do nothing;

          select to_jsonb(m) into actual
          from public.marcadores_dia m
          where m.hogar_id = (mut ->> 'hogar_id')::uuid
            and m.bebe_id = (mut ->> 'bebe_id')::uuid
            and m.fecha = (mut ->> 'fecha')::date;

          resultado := resultado || jsonb_build_array(jsonb_build_object(
            'id', mut ->> 'id', 'estado', 'aceptada',
            'marcadores_dia', jsonb_build_array(actual),
            'pasos_dia', pasos_insertados));
          pasos_insertados := '[]'::jsonb;

        else
          raise exception 'mutación desconocida';
      end case;
    exception
      when others then
        resultado := resultado || jsonb_build_array(jsonb_build_object(
          'id', mut ->> 'id', 'estado', 'rechazada', 'motivo', sqlerrm));
    end;
  end loop;

  return resultado;
end $$;

revoke all on function public.pull_eventos(bigint) from public, anon;
grant execute on function public.pull_eventos(bigint) to authenticated;
revoke all on function public.push_eventos(jsonb) from public, anon;
grant execute on function public.push_eventos(jsonb) to authenticated;
revoke all on function privado.rutina_valida(jsonb) from public, anon, authenticated;
revoke all on function privado.paso_valido(jsonb) from public, anon, authenticated;
-- `pull_eventos` es security invoker: el llamador necesita ejecutar el
-- helper de serialización (el push es security definer y no lo requiere).
grant execute on function privado.paso_a_json(jsonb) to authenticated;
