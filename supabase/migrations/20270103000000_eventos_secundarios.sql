-- Eventos secundarios: Salud, Crecimiento y Nota; corrección en el lugar.
--
-- Orden de verdad: LWW por fila con hora del SERVIDOR. Cada mutación aceptada
-- se aplica en el orden en que llega y el trigger marcar_sync le asigna una
-- secuencia nueva; la última que llega gana y los clientes adoptan la fila
-- canónica devuelta. editado_en/anulado_en llevan la hora del dispositivo que
-- editó/anuló: es una marca de auditoría aproximada (los relojes pueden tener
-- skew) y NUNCA se usa para ordenar; para eso están secuencia/actualizado_en.

-- 1. Nuevos tipos y subtipos en los constraints de la tabla.
alter table public.eventos drop constraint eventos_tipo_check;
alter table public.eventos
  add constraint eventos_tipo_check check (
    tipo in ('toma', 'pañal', 'sueño', 'salud', 'crecimiento', 'nota')
  );

-- El check original de subtipo quedó autonombrado `eventos_check` (no
-- `eventos_subtipo_check`): Postgres lo nombró a partir de la columna
-- referida (`tipo`) y al colisionar con el check de tipo cayó al nombre
-- genérico. Verificado con pg_constraint contra la DB local.
alter table public.eventos drop constraint eventos_check;
alter table public.eventos
  add constraint eventos_subtipo_check check (
    (tipo = 'toma' and subtipo in ('pecho', 'biberón'))
    or (tipo = 'salud' and subtipo in ('medicación', 'temperatura', 'síntoma'))
    or (tipo in ('pañal', 'sueño', 'crecimiento', 'nota') and subtipo is null)
  );

-- 2. La nota libre pasa a máximo 250 caracteres (D4 del ticket-04).
alter table public.eventos drop constraint eventos_nota_check;
alter table public.eventos
  add constraint eventos_nota_check check (nota is null or char_length(nota) <= 250);

-- 3. Validación de la forma del payload: el servidor repite las reglas
-- críticas del cliente (tipo, subtipo y campos de `datos`). Claves internas
-- sin acentos (vía -> via, método -> metodo, etc.; los acentos son de UI).
create or replace function privado.evento_valido(f jsonb) returns boolean
language sql stable set search_path = '' as $$
  -- coalesce(..., false): `#>>` sobre una clave ausente o sobre un null de
  -- JSON devuelve SQL NULL, y la lógica de tres valores propaga NULL por la
  -- conjunción. Sin el coalesce la función devolvía NULL (p. ej. con
  -- `{"peso_kg": null}`) y `if not NULL` no es verdadero: la fila se insertaba.
  -- Los RPC comparan con `is not true` como segunda barrera: sólo se acepta lo
  -- demostrablemente válido.
  select coalesce(
    (f ->> 'id') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    and f ->> 'tipo' in ('toma', 'pañal', 'sueño', 'salud', 'crecimiento', 'nota')
    and (
      (f ->> 'tipo' = 'toma' and f ->> 'subtipo' in ('pecho', 'biberón'))
      or (f ->> 'tipo' = 'salud' and f ->> 'subtipo' in ('medicación', 'temperatura', 'síntoma'))
      or (f ->> 'tipo' in ('pañal', 'sueño', 'crecimiento', 'nota') and f ->> 'subtipo' is null)
    )
    and f ->> 'ocurrido_en' is not null
    and (f ->> 'nota' is null or char_length(f ->> 'nota') <= 250)
    -- Ningún valor de `datos` puede ser un null de JSON explícito: los campos
    -- opcionales se omiten, no se mandan en null. Un null de JSON no es SQL
    -- NULL: colaba filas como {"peso_kg": null} que la UI mostraba como "0,0".
    and not exists (
      select 1
      from jsonb_each(
        case when jsonb_typeof(f -> 'datos') = 'object'
             then f -> 'datos'
             else '{}'::jsonb
        end
      ) as campo
      where jsonb_typeof(campo.value) = 'null'
    )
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
        when 'salud' then
          case f ->> 'subtipo'
            when 'medicación' then
              char_length(btrim(f #>> '{datos,nombre}')) between 1 and 80
              and f #>> '{datos,dosis}' ~ '^[0-9]+(\.[0-9])?$'
              and (f #>> '{datos,dosis}')::numeric > 0
              and f #>> '{datos,unidad}' in ('mg', 'ml', 'gotas')
              and (
                f #>> '{datos,via}' is null
                or char_length(btrim(f #>> '{datos,via}')) between 1 and 80
              )
            when 'temperatura' then
              -- El decimal es opcional: JSON normaliza 37,0 a 37 (sin punto).
              f #>> '{datos,valor_c}' ~ '^[0-9]{1,2}(\.[0-9])?$'
              and (f #>> '{datos,valor_c}')::numeric between 25 and 45
              and (
                f #>> '{datos,metodo}' is null
                or f #>> '{datos,metodo}' in ('axilar', 'rectal', 'ótico', 'frontal')
              )
            when 'síntoma' then
              char_length(btrim(f #>> '{datos,descripcion}')) between 1 and 250
              and (
                f #>> '{datos,intensidad}' is null
                or f #>> '{datos,intensidad}' in ('leve', 'moderada', 'fuerte')
              )
            else false
          end
        when 'crecimiento' then
          (f #> '{datos,peso_kg}' is null
            or (f #>> '{datos,peso_kg}' ~ '^[0-9]{1,2}(\.[0-9])?$'
                and (f #>> '{datos,peso_kg}')::numeric between 0.5 and 50))
          and (f #> '{datos,talla_cm}' is null
            or (f #>> '{datos,talla_cm}' ~ '^[0-9]{1,3}(\.[0-9])?$'
                and (f #>> '{datos,talla_cm}')::numeric between 30 and 120))
          and (f #> '{datos,perimetro_cm}' is null
            or (f #>> '{datos,perimetro_cm}' ~ '^[0-9]{1,2}(\.[0-9])?$'
                and (f #>> '{datos,perimetro_cm}')::numeric between 20 and 60))
          -- Al menos uno de los tres.
          and (
            f #> '{datos,peso_kg}' is not null
            or f #> '{datos,talla_cm}' is not null
            or f #> '{datos,perimetro_cm}' is not null
          )
        when 'nota' then
          char_length(btrim(f #>> '{datos,texto}')) between 1 and 250
          and f #>> '{datos,categoria}' in ('hito', 'vacuna', 'otro')
        else false
      end
    ),
    false
  );
$$;

-- 4. Corrección en el lugar: parche de ocurrido_en/termina_en/datos/nota.
-- Reglas (el servidor las repite sobre lo que ya está en la fila):
--   * id, tipo, subtipo, registrado_por y creado_en son inmutables: la
--     mutación no los acepta; cambiar tipo o subtipo exige anular y crear otro.
--   * editado_por debe ser el usuario autenticado (autoría).
--   * La anulación es final: no se corrige una fila anulada.
--   * La corrección no puede dejar dos sueños abiertos del mismo bebé
--     (invariante de ticket-03).
--   * editado_en es la hora del dispositivo (auditoría aproximada); el orden
--     de verdad lo fija la secuencia del servidor (LWW por llegada).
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
          -- IS DISTINCT FROM cubre también la mutación sin `anulado_por`
          -- (NULL <> uid nunca se cumple y la colaba).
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
          -- Ojo: `->>` (texto) y no `->` (jsonb), porque un null de JSON no
          -- es SQL NULL y la comparación con IS NULL fallaría en silencio.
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
