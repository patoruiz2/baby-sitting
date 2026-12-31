-- Consulta de solo lectura para avisar de un enlace usado o vencido antes de
-- pedir la contraseña nueva. Auth vuelve a validarlo al consumirlo.
-- El plazo de una hora debe coincidir con auth.email.otp_expiry (3600 s).
create function public.enlace_recuperacion_vigente(token text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(char_length(token) between 32 and 128, false)
    and exists (
      select 1 from auth.users u
      where u.recovery_token = token
        and u.recovery_sent_at > now() - interval '1 hour'
    );
$$;

revoke all on function public.enlace_recuperacion_vigente(text) from public, anon, authenticated;
grant execute on function public.enlace_recuperacion_vigente(text) to anon, authenticated;
