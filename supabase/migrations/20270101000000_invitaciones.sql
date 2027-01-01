-- Invitación del segundo cuidador: fila de membresía pendiente, aceptación
-- con contraseña, y visibilidad mínima del hogar antes de aceptar.

-- La invitación pendiente todavía no tiene nombre visible; el email del
-- invitado se guarda para que el administrador vea a quién invitó.
alter table public.membresias add column email text;

alter table public.membresias alter column nombre_visible drop not null;
alter table public.membresias drop constraint membresias_nombre_visible_check;
alter table public.membresias add constraint membresias_nombre_visible_check
  check (
    estado = 'invitado'
    or (nombre_visible is not null and char_length(btrim(nombre_visible)) between 1 and 80)
  );

-- Hogar que administra el cuidador autenticado, o null si no es administrador.
-- Corre con RLS: cada tabla solo deja leer la fila propia del miembro activo.
create function public.administra_hogar() returns uuid
language sql stable security invoker set search_path = '' as $$
  select m.hogar_id
  from public.membresias m
  join public.hogares h on h.id = m.hogar_id
  where m.usuario_id = (select auth.uid())
    and m.estado = 'activo'
    and h.administrador_id = m.usuario_id
  limit 1;
$$;

revoke all on function public.administra_hogar() from public, anon, authenticated;
grant execute on function public.administra_hogar() to authenticated;

-- Datos mínimos que ve el invitado antes de aceptar: nada más. Devuelve null
-- si el token no corresponde a una invitación pendiente. El hash del enlace
-- vive en auth.one_time_tokens; invited_at distingue la invitación de una
-- confirmación de registro. verifyOtp consume la fila (un solo uso).
-- auth.one_time_tokens no expone el tipo del token: si el invitado tuviera
-- cualquier otro one_time_token vigente (recuperación de contraseña, magic
-- link), su hash también consultaría la RPC exitosamente. Lo que se filtraría
-- son los mismos dos campos que ya le corresponderían, así que no se filtra
-- más allá del hash.
create function public.invitacion_invitado(token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'bebe', (select b.nombre from public.bebes b
               where b.hogar_id = m.hogar_id and b.eliminado_en is null
               order by b.secuencia limit 1),
    'invitado_por', (select hu.nombre_visible from public.membresias hu
                      where hu.hogar_id = m.hogar_id
                        and hu.usuario_id = (select h.administrador_id from public.hogares h where h.id = m.hogar_id)
                        and hu.estado = 'activo')
  )
  from public.membresias m
  where m.estado = 'invitado'
    and m.usuario_id in (
      select t.user_id from auth.one_time_tokens t
      join auth.users u on u.id = t.user_id
      where t.token_hash = token
        and (t.expires_at is null or t.expires_at > now())
        and u.invited_at is not null
    )
  limit 1;
$$;

revoke all on function public.invitacion_invitado(text) from public, anon, authenticated;
grant execute on function public.invitacion_invitado(text) to anon, authenticated;

-- Acepta la invitación pendiente del usuario autenticado: activa la membresía
-- registrando su nombre. Devuelve el hogar; sin invitación pendiente falla.
-- Si el mismo email tiene filas invitadas en varios hogares (dos administradores
-- lo invitaron), se activa la del primer hogar por secuencia; las otras quedan
-- pendientes y las gestiona el administrador de cada hogar.
create function public.aceptar_invitacion(nombre text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  hogar uuid;
begin
  -- El trigger marcar_sync renueva actualizado_en y la secuencia.
  with pendiente as (
    select m.id
    from public.membresias m
    where m.usuario_id = (select auth.uid()) and m.estado = 'invitado'
    order by m.secuencia
    limit 1
  )
  update public.membresias m
  set estado = 'activo', nombre_visible = btrim(nombre)
  from pendiente
  where m.id = pendiente.id
  returning m.hogar_id into hogar;

  if hogar is null then
    raise exception 'sin_invitacion';
  end if;
  return hogar;
end $$;

revoke all on function public.aceptar_invitacion(text) from public, anon, authenticated;
grant execute on function public.aceptar_invitacion(text) to authenticated;

-- Invitaciones pendientes del hogar que administra el cuidador autenticado.
-- Las filas pendientes no son legibles por RLS (las lee solo el administrador),
-- así que la RPC corre como definer y acota al hogar administrado. Exige la
-- membresía activa del llamante, como lo hace administra_hogar().
create function public.invitaciones_pendientes()
  returns table (id uuid, email text, estado text)
language sql stable security definer set search_path = '' as $$
  select m.id, m.email, m.estado::text
  from public.membresias m
  where m.estado = 'invitado'
    and exists (
      select 1 from public.hogares h
      where h.id = m.hogar_id and h.administrador_id = (select auth.uid())
    )
    and exists (
      select 1 from public.membresias propio
      where propio.hogar_id = m.hogar_id
        and propio.usuario_id = (select auth.uid())
        and propio.estado = 'activo'
    );
$$;

revoke all on function public.invitaciones_pendientes() from public, anon, authenticated;
grant execute on function public.invitaciones_pendientes() to authenticated;