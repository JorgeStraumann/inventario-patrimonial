-- 1) Cambiar el número de un bien (re-etiquetar): cuando la etiqueta se rompe o el número está repetido,
--    se le pega una etiqueta nueva y se cambia el número conservando historial y fotos. El número anterior
--    queda guardado (y sigue encontrándose al buscar) y el cambio queda en el historial.
-- 2) Reporte de la Nube: qué está en ubicaciones virtuales, desde cuándo y de dónde salió.

alter table public.bienes add column numeros_anteriores text[] not null default '{}';
create index bienes_numeros_anteriores_idx on public.bienes using gin (numeros_anteriores);

alter table public.movimientos drop constraint movimientos_tipo_check;
alter table public.movimientos add constraint movimientos_tipo_check
  check (tipo in ('alta', 'traslado', 'correccion', 'importacion', 'renumeracion'));

create function public.cambiar_numero(p_bien uuid, p_nuevo text, p_motivo text default '')
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  b public.bienes%rowtype;
  v_nuevo text;
begin
  if not public.puede_editar() then
    raise exception 'No tenés permiso para cambiar números.';
  end if;
  v_nuevo := upper(regexp_replace(coalesce(p_nuevo, ''), '\s', '', 'g'));
  if v_nuevo !~ '^[A-Z]{1,3}[0-9]{4,16}$' then
    raise exception 'El número nuevo no tiene el formato de una etiqueta (prefijo y dígitos).';
  end if;
  if not exists (select 1 from public.organismos o where o.prefijo = substring(v_nuevo from '^[A-Z]+')) then
    raise exception 'El prefijo del número nuevo no corresponde a ningún organismo ni serie.';
  end if;
  select * into b from public.bienes x where x.id = p_bien for update;
  if not found then
    raise exception 'No existe ese bien.';
  end if;
  if b.numero = v_nuevo then
    return v_nuevo;
  end if;
  if exists (select 1 from public.bienes x where x.numero = v_nuevo) then
    raise exception 'Ya existe otro bien con el número %.', v_nuevo;
  end if;

  update public.bienes
     set numero = v_nuevo,
         numeros_anteriores = array_append(numeros_anteriores, b.numero),
         qr_texto = case when qr_texto = b.numero then v_nuevo else qr_texto end
   where id = p_bien;

  insert into public.movimientos (bien_id, tipo, ubicacion_id, ubicacion_nombre, responsable, nota, usuario)
  select b.id, 'renumeracion', b.ubicacion_id, coalesce(u.nombre, ''), b.responsable,
         left('Número cambiado de ' || b.numero || ' a ' || v_nuevo ||
              case when trim(coalesce(p_motivo, '')) <> '' then ' — ' || trim(p_motivo) else '' end, 500),
         auth.uid()
    from (select 1) x left join public.ubicaciones u on u.id = b.ubicacion_id;
  return v_nuevo;
end;
$$;

-- Lo que está en la Nube (ubicaciones virtuales): desde cuándo y de dónde salió.
create function public.reporte_nube()
returns table (
  numero text, categoria text, descripcion text, ubicacion text, desde timestamptz,
  origen text, nota text, situacion text
)
language sql
stable
security invoker
set search_path = ''
as $$
  select b.numero, c.nombre, b.descripcion, u.nombre, ult.fecha,
         coalesce(ant.ubicacion_nombre, ''), coalesce(ult.nota, ''), b.detalle_ubicacion
    from public.bienes b
    join public.ubicaciones u on u.id = b.ubicacion_id and u.virtual
    join public.categorias c on c.id = b.categoria_id
    left join lateral (
      select m.fecha, m.nota from public.movimientos m
       where m.bien_id = b.id and m.ubicacion_id = b.ubicacion_id
       order by m.fecha desc limit 1
    ) ult on true
    left join lateral (
      select m.ubicacion_nombre from public.movimientos m
       where m.bien_id = b.id and ult.fecha is not null and m.fecha < ult.fecha
         and (m.ubicacion_id is distinct from b.ubicacion_id)
       order by m.fecha desc limit 1
    ) ant on true
   order by ult.fecha nulls first
   limit 10000
$$;

revoke execute on function public.cambiar_numero(uuid, text, text), public.reporte_nube() from anon, public;
grant execute on function public.cambiar_numero(uuid, text, text), public.reporte_nube() to authenticated;
