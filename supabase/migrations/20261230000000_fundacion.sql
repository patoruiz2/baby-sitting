-- Fundación: hogar, membresía, bebé, alta única, pull inicial y RLS.

create schema if not exists privado;
revoke all on schema privado from public;
grant usage on schema privado to authenticated;

create sequence privado.secuencia_sync;

create function privado.marcar_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.creado_en := now();
  else
    new.creado_en := old.creado_en;
  end if;
  new.actualizado_en := now();
  new.secuencia := nextval('privado.secuencia_sync');
  return new;
end $$;

create function privado.es_zona_horaria(zona text) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  if zona is null or zona !~ '^(UTC|[A-Za-z]+(/[A-Za-z0-9_+-]+)+)$' then
    return false;
  end if;
  perform now() at time zone zona;
  return true;
exception when invalid_parameter_value then
  return false;
end $$;

create table public.hogares (
  id uuid primary key,
  zona_horaria text not null check (privado.es_zona_horaria(zona_horaria)),
  administrador_id uuid not null references auth.users (id) deferrable initially deferred,
  version_contenido integer not null default 0,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  secuencia bigint not null default 0,
  eliminado_en timestamptz
);
create index on public.hogares (administrador_id);

create table public.membresias (
  id uuid primary key,
  hogar_id uuid not null references public.hogares (id) on delete cascade,
  usuario_id uuid not null references auth.users (id) on delete cascade deferrable initially deferred,
  nombre_visible text not null check (char_length(btrim(nombre_visible)) between 1 and 80),
  rol text not null check (rol in ('administrador', 'cuidador')),
  estado text not null check (estado in ('invitado', 'activo', 'revocado')),
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  secuencia bigint not null default 0
);
create unique index membresias_activa_unica on public.membresias (usuario_id, hogar_id) where estado = 'activo';
create index on public.membresias (hogar_id, secuencia);

create table public.bebes (
  id uuid primary key,
  hogar_id uuid not null references public.hogares (id) on delete cascade,
  nombre text not null check (char_length(btrim(nombre)) between 1 and 80),
  fecha_nacimiento date not null,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  secuencia bigint not null default 0,
  eliminado_en timestamptz
);
create index on public.bebes (hogar_id, secuencia);

create trigger marcar_sync before insert or update on public.hogares
  for each row execute function privado.marcar_sync();
create trigger marcar_sync before insert or update on public.membresias
  for each row execute function privado.marcar_sync();
create trigger marcar_sync before insert or update on public.bebes
  for each row execute function privado.marcar_sync();

-- RLS: lectura solo para miembros activos. Sin escritura directa desde el cliente.

create function privado.es_miembro_activo(hogar uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.membresias m
    where m.hogar_id = hogar and m.usuario_id = (select auth.uid()) and m.estado = 'activo'
  );
$$;

revoke all on all functions in schema privado from public;
grant execute on function privado.es_miembro_activo(uuid) to authenticated;
grant usage on schema privado to service_role;
grant execute on function privado.es_zona_horaria(text) to service_role;

alter table public.hogares enable row level security;
alter table public.membresias enable row level security;
alter table public.bebes enable row level security;

revoke all on public.hogares, public.membresias, public.bebes from anon, authenticated;
grant select on public.hogares, public.membresias, public.bebes to authenticated;
grant all on public.hogares, public.membresias, public.bebes to service_role;

create policy miembros_leen on public.hogares for select to authenticated
  using (privado.es_miembro_activo(id));
create policy miembros_leen on public.membresias for select to authenticated
  using (privado.es_miembro_activo(hogar_id));
create policy miembros_leen on public.bebes for select to authenticated
  using (privado.es_miembro_activo(hogar_id));

-- Alta única. La Edge Function crea la cuenta con los datos en app_metadata
-- (que solo puede escribir el servidor) y este trigger crea el hogar en la
-- misma transacción: si algo falla, tampoco queda la cuenta.

create function public.alta_disponible() returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.hogares);
$$;

-- La Edge Function la consulta antes de crear la cuenta para distinguir
-- datos inválidos de una falla del servidor.
create function public.alta_valida(zona text, nacimiento text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if not privado.es_zona_horaria(zona) or nacimiento is null then
    return false;
  end if;
  return nacimiento::date <= (now() at time zone zona)::date;
exception when data_exception then
  return false;
end $$;

create function privado.fundar_hogar() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  alta jsonb := new.raw_app_meta_data -> 'alta_hogar';
  zona text := alta ->> 'zona_horaria';
begin
  new.raw_app_meta_data := new.raw_app_meta_data - 'alta_hogar';

  perform pg_advisory_xact_lock(hashtext('fundar_hogar'));
  if not public.alta_disponible() then
    raise exception 'alta_cerrada';
  end if;
  if not public.alta_valida(zona, alta ->> 'fecha_nacimiento') then
    raise exception 'alta_invalida';
  end if;

  insert into public.hogares (id, zona_horaria, administrador_id)
  values ((alta ->> 'hogar_id')::uuid, zona, new.id);
  insert into public.membresias (id, hogar_id, usuario_id, nombre_visible, rol, estado)
  values ((alta ->> 'membresia_id')::uuid, (alta ->> 'hogar_id')::uuid, new.id,
          btrim(alta ->> 'nombre_cuidador'), 'administrador', 'activo');
  insert into public.bebes (id, hogar_id, nombre, fecha_nacimiento)
  values ((alta ->> 'bebe_id')::uuid, (alta ->> 'hogar_id')::uuid,
          btrim(alta ->> 'nombre_bebe'), (alta ->> 'fecha_nacimiento')::date);
  return new;
end $$;
revoke all on function privado.fundar_hogar() from public;

create trigger fundar_hogar before insert or update of raw_app_meta_data on auth.users
  for each row when (new.raw_app_meta_data ? 'alta_hogar')
  execute function privado.fundar_hogar();

-- Pull inicial: estado completo del hogar del cuidador autenticado.

create function public.pull_hogar() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  hogar uuid;
begin
  select m.hogar_id into hogar from public.membresias m
  where m.usuario_id = (select auth.uid()) and m.estado = 'activo'
  order by m.secuencia limit 1;
  if hogar is null then
    raise exception 'sin_membresia';
  end if;

  return (
    with h as (select * from public.hogares where id = hogar and eliminado_en is null),
         m as (select * from public.membresias where hogar_id = hogar),
         b as (select * from public.bebes where hogar_id = hogar and eliminado_en is null)
    select jsonb_build_object(
      'version_esquema', 1,
      'cursor', (select coalesce(max(secuencia), 0) from (
        select secuencia from h union all select secuencia from m union all select secuencia from b) s),
      'hogares', (select coalesce(jsonb_agg(to_jsonb(h) order by secuencia), '[]') from h),
      'membresias', (select coalesce(jsonb_agg(to_jsonb(m) order by secuencia), '[]') from m),
      'bebes', (select coalesce(jsonb_agg(to_jsonb(b) order by secuencia), '[]') from b)
    )
  );
end $$;

revoke all on function public.alta_disponible() from public, anon, authenticated;
revoke all on function public.pull_hogar() from public, anon, authenticated;
revoke all on function public.alta_valida(text, text) from public, anon, authenticated;
grant execute on function public.alta_disponible() to service_role;
grant execute on function public.alta_valida(text, text) to service_role;
grant execute on function public.pull_hogar() to authenticated;
