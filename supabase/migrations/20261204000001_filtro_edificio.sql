-- Separar por edificio (sucursal): el reporte agrupado acepta el filtro "edificio"
-- (nombre del edificio, o "__sin__" para las ubicaciones que todavía no tienen edificio).

create or replace function public.reporte_agrupado(p_dimension text, p_filtros jsonb default '{}'::jsonb)
returns table (clave text, etiqueta text, cantidad bigint)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_desde timestamptz;
  v_hasta timestamptz;
begin
  if p_dimension not in ('ubicacion', 'categoria', 'edificio', 'unidad', 'organismo', 'estado', 'situacion', 'mes') then
    raise exception 'Agrupación desconocida: %', p_dimension;
  end if;
  v_desde := (nullif(p_filtros ->> 'desde', '')::date)::timestamp at time zone 'America/Montevideo';
  v_hasta := ((nullif(p_filtros ->> 'hasta', '')::date + 1))::timestamp at time zone 'America/Montevideo';
  return query
  select t.k, t.e, count(*)::bigint
    from (
      select
        case p_dimension
          when 'ubicacion' then coalesce(b.ubicacion_id::text, '')
          when 'categoria' then b.categoria_id::text
          when 'edificio' then coalesce(u.edificio, '')
          when 'unidad' then b.unidad_ejecutora
          when 'organismo' then b.organismo
          when 'estado' then b.estado
          when 'situacion' then b.detalle_ubicacion
          else to_char(b.creado_en at time zone 'America/Montevideo', 'YYYY-MM')
        end as k,
        case p_dimension
          when 'ubicacion' then coalesce(u.nombre, '')
          when 'categoria' then c.nombre
          when 'edificio' then coalesce(u.edificio, '')
          when 'unidad' then b.unidad_ejecutora
          when 'organismo' then b.organismo
          when 'estado' then b.estado
          when 'situacion' then b.detalle_ubicacion
          else to_char(b.creado_en at time zone 'America/Montevideo', 'YYYY-MM')
        end as e
      from public.bienes b
      join public.categorias c on c.id = b.categoria_id
      left join public.ubicaciones u on u.id = b.ubicacion_id
      where (nullif(p_filtros ->> 'organismo', '') is null or b.organismo = p_filtros ->> 'organismo')
        and (nullif(p_filtros ->> 'unidad', '') is null or b.unidad_ejecutora = p_filtros ->> 'unidad')
        and (nullif(p_filtros ->> 'categoria', '') is null or b.categoria_id = (p_filtros ->> 'categoria')::uuid)
        and (nullif(p_filtros ->> 'estado', '') is null or b.estado = p_filtros ->> 'estado')
        and (nullif(p_filtros ->> 'situacion', '') is null or b.detalle_ubicacion = p_filtros ->> 'situacion')
        and (nullif(p_filtros ->> 'ubicacion', '') is null
             or (p_filtros ->> 'ubicacion' = 'pendientes' and (b.ubicacion_id is null or u.virtual))
             or (p_filtros ->> 'ubicacion' <> 'pendientes' and b.ubicacion_id::text = p_filtros ->> 'ubicacion'))
        and (nullif(p_filtros ->> 'edificio', '') is null
             or (p_filtros ->> 'edificio' = '__sin__' and b.ubicacion_id is not null and coalesce(u.edificio, '') = '')
             or u.edificio = p_filtros ->> 'edificio')
        and (v_desde is null or b.creado_en >= v_desde)
        and (v_hasta is null or b.creado_en < v_hasta)
    ) t
   group by t.k, t.e
   order by 3 desc, 2;
end;
$$;
