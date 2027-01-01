-- Eventos y sync offline: tabla de eventos con tombstone, pull incremental
-- por cursor y push de mutaciones tipadas idempotentes.

create table public.eventos (
  id uuid primary key,
  hogar_id uuid not null references public.hogares (id) on delete cascade,
  bebe_id uuid not null references public.bebes (id) on delete cascade,
  tipo text not null check (tipo in ('toma', 'pañal', 'sueño')),
  subtipo text check (
    (tipo = 'toma' and subtipo in ('pecho', 'biberón'))
    or (tipo <> 'toma' and subtipo is null)
  ),
  ocurrido_en timestamptz not null,
  termina_en timestamptz,
  datos jsonb not null,
  nota text check (nota is null or char_length(nota) <= 500),
  registrado_por uuid not null references auth.users (id) deferrable initially deferred,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  secuencia bigint not null default 0,
  editado_en timestamptz,
  editado_por uuid references auth.users (id),
  anulado_en timestamptz,
  anulado_por uuid references auth.users (id)
);

create index eventos_hogar_secuencia on public.eventos (hogar_id, secuencia);
create index eventos_sueno_abierto on public.eventos (bebe_id, hogar_id)
  where tipo = 'sueño' and termina_en is null and anulado_en is null;

create trigger marcar_sync before insert or update on public.eventos
  for each row execute function privado.marcar_sync();

-- RLS: lectura para miembros activos; la escritura solo pasa por las RPC de sync.

alter table public.eventos enable row level security;

revoke all on public.eventos from anon, authenticated;
grant select on public.eventos to authenticated;
grant all on public.eventos to service_role;

create policy miembros_leen on public.eventos for select to authenticated
  using (privado.es_miembro_activo(hogar_id));

-- Validación de la forma del payload de un evento: el servidor repite las
-- reglas críticas del cliente (tipo, subtipo y campos de `datos`).

create function privado.evento_valido(f jsonb) returns boolean
language sql stable set search_path = '' as $$
  select
    (f ->> 'id') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    and f ->> 'tipo' in ('toma', 'pañal', 'sueño')
    and (
      (f ->> 'tipo' = 'toma' and f ->> 'subtipo' in ('pecho', 'biberón'))
      or (f ->> 'tipo' <> 'toma' and f ->> 'subtipo' is null)
    )
    and f ->> 'ocurrido_en' is not null
    and (f ->> 'nota' is null or char_length(f ->> 'nota') <= 500)
    and (
      case f ->> 'tipo'
        when 'toma' then
          case f ->> 'subtipo'
            when 'pecho' then
              f #>> '{datos,lado}' in ('izq', 'der', 'ambos')
            when 'biberón' then
              f #>> '{datos,volumen_ml}' ~ '^[1-9][0-9]*$'
              and f #>> '{datos,contenido}' in ('leche_materna', 'fórmula')
            else false
          end
        when 'pañal' then
          f #>> '{datos,contenido}' in ('pis', 'popo', 'ambos')
        when 'sueño' then
          jsonb_typeof(f #> '{datos,fin_estimado}') = 'boolean'
          and (
            f #> '{datos,lugar}' is null
            or f #>> '{datos,lugar}' in ('cuna', 'coche', 'pecho', 'otro')
          )
        else false
      end
    )
$$;

-- Pull: sin cursor (o cursor 0) devuelve el snapshot inicial completo del
-- hogar; con cursor devuelve los cambios en orden de secuencia, incluyendo
-- los tombstones (eventos anulados), más el cursor nuevo y la versión de
-- esquema.

create function public.pull_eventos(p_cursor bigint default 0) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  hogar uuid;
  eventos jsonb;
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
  else
    select coalesce(jsonb_agg(to_jsonb(e) order by e.secuencia), '[]') into eventos
    from public.eventos e where e.hogar_id = hogar and e.secuencia > p_cursor;
  end if;

  select coalesce(max(secuencia), coalesce(p_cursor, 0)) into nuevo_cursor
  from public.eventos where hogar_id = hogar;

  return jsonb_build_object(
    'version_esquema', 2,
    'cursor', nuevo_cursor,
    'eventos', eventos
  );
end $$;

-- Push: lote de mutaciones tipadas. Cada una se aplica de forma idempotente
-- por id de mutación y por uuid de cliente (ON CONFLICT DO NOTHING); el
-- servidor fija los metadatos de sync, repite las validaciones críticas y
-- ejecuta los efectos compuestos (cerrar el sueño abierto al iniciar uno
-- nuevo) en la misma transacción.

create function public.push_eventos(mutaciones jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  mut jsonb;
  resultado jsonb := '[]'::jsonb;
  fila jsonb;
  insertado boolean;
  sueno_previo uuid;
  evento_canonico jsonb;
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
          if not privado.evento_valido(fila) then
            raise exception 'evento_invalido';
          end if;
          if (fila ->> 'registrado_por')::uuid <> (select auth.uid()) then
            raise exception 'autoría_inválida';
          end if;
          if (fila ->> 'hogar_id')::uuid <> (mut ->> 'hogar_id')::uuid then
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
revoke all on function privado.evento_valido(jsonb) from public, anon, authenticated;