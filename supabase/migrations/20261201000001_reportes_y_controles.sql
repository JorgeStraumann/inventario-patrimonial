-- Reportes y control de inventario por ubicación.
--  * Políticas RLS con "(select función())": Postgres evalúa el permiso una vez por consulta y no una
--    vez por fila (recomendación de Supabase). Con ~30.000 bienes, listados y reportes responden mucho más rápido.
--  * reporte_agrupado: cantidad de bienes agrupada por ubicación, categoría, unidad, etc., con filtros.
--  * reporte_movimientos: traslados, altas y correcciones entre dos fechas.
--  * controles: recorrido de una ubicación escaneando sus bienes (encontrados, faltantes, sobrantes).

-- ---------------------------------------------------------------------------
-- Políticas: permiso evaluado una vez por consulta
-- ---------------------------------------------------------------------------
alter policy perfiles_leer on public.perfiles using (id = auth.uid() or (select public.puede_leer()));
alter policy organismos_leer on public.organismos using ((select public.puede_leer()));
alter policy categorias_leer on public.categorias using ((select public.puede_leer()));
alter policy bienes_leer on public.bienes using ((select public.puede_leer()));
alter policy bienes_crear on public.bienes with check ((select public.puede_editar()));
alter policy bienes_editar on public.bienes using ((select public.puede_editar())) with check ((select public.puede_editar()));
alter policy bienes_borrar on public.bienes using ((select public.es_admin()));
alter policy movimientos_leer on public.movimientos using ((select public.puede_leer()));
alter policy bien_fotos_leer on public.bien_fotos using ((select public.puede_leer()));
alter policy ubicaciones_leer on public.ubicaciones using ((select public.puede_leer()));

create index movimientos_fecha_idx on public.movimientos (fecha desc);
create index bienes_creado_en_idx on public.bienes (creado_en);

-- ---------------------------------------------------------------------------
-- Reporte agrupado
-- p_dimension: ubicacion | categoria | edificio | unidad | organismo | estado | situacion | mes
-- p_filtros: { organismo, unidad, categoria, ubicacion (id o "pendientes"), estado, situacion,
--              desde, hasta (fechas de registro en la app, YYYY-MM-DD) }
-- ---------------------------------------------------------------------------
create function public.reporte_agrupado(p_dimension text, p_filtros jsonb default '{}'::jsonb)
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
        and (v_desde is null or b.creado_en >= v_desde)
        and (v_hasta is null or b.creado_en < v_hasta)
    ) t
   group by t.k, t.e
   order by 3 desc, 2;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reporte de movimientos entre dos fechas (máximo 5000 filas, los más recientes primero)
-- ---------------------------------------------------------------------------
create function public.reporte_movimientos(
  p_desde date,
  p_hasta date,
  p_tipos text[] default array['alta', 'traslado', 'correccion'],
  p_ubicacion uuid default null
)
returns table (
  fecha timestamptz, tipo text, numero text, categoria text, descripcion text,
  ubicacion text, responsable text, nota text, usuario text
)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.fecha, m.tipo, b.numero, c.nombre, b.descripcion, m.ubicacion_nombre, m.responsable, m.nota,
         coalesce(p.nombre, '')
    from public.movimientos m
    join public.bienes b on b.id = m.bien_id
    join public.categorias c on c.id = b.categoria_id
    left join public.perfiles p on p.id = m.usuario
   where m.fecha >= (p_desde::timestamp at time zone 'America/Montevideo')
     and m.fecha < ((p_hasta + 1)::timestamp at time zone 'America/Montevideo')
     and m.tipo = any (p_tipos)
     and (p_ubicacion is null or m.ubicacion_id = p_ubicacion)
   order by m.fecha desc
   limit 5000
$$;

-- ---------------------------------------------------------------------------
-- Controles de inventario
-- ---------------------------------------------------------------------------
create table public.controles (
  id uuid primary key default gen_random_uuid(),
  ubicacion_id uuid not null references public.ubicaciones (id) on delete cascade,
  ubicacion_nombre text not null default '',
  estado text not null default 'abierto' check (estado in ('abierto', 'cerrado')),
  iniciado_en timestamptz not null default now(),
  cerrado_en timestamptz,
  usuario uuid references auth.users (id) on delete set null default auth.uid(),
  esperados integer not null default 0,
  encontrados integer not null default 0,
  faltantes integer not null default 0,
  sobrantes integer not null default 0,
  no_registrados integer not null default 0,
  nota text not null default '' check (length(nota) <= 500)
);
create index controles_ubicacion_idx on public.controles (ubicacion_id, iniciado_en desc);

create table public.control_items (
  id bigint generated always as identity primary key,
  control_id uuid not null references public.controles (id) on delete cascade,
  numero text not null check (length(numero) <= 40),
  bien_id uuid references public.bienes (id) on delete set null,
  resultado text not null check (resultado in ('encontrado', 'sobrante', 'no_registrado', 'faltante')),
  escaneado_en timestamptz not null default now(),
  unique (control_id, numero)
);
create index control_items_bien_idx on public.control_items (bien_id);

alter table public.controles enable row level security;
alter table public.control_items enable row level security;

create policy controles_leer on public.controles
  for select to authenticated using ((select public.puede_leer()));
create policy controles_crear on public.controles
  for insert to authenticated with check ((select public.puede_editar()) and usuario = auth.uid() and estado = 'abierto');
create policy controles_editar on public.controles
  for update to authenticated using ((select public.puede_editar())) with check ((select public.puede_editar()));
create policy controles_borrar on public.controles
  for delete to authenticated using ((select public.es_admin()) or (usuario = auth.uid() and estado = 'abierto'));

create function public.control_abierto(p_control uuid) returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.controles c where c.id = p_control and c.estado = 'abierto') $$;

create policy control_items_leer on public.control_items
  for select to authenticated using ((select public.puede_leer()));
create policy control_items_crear on public.control_items
  for insert to authenticated with check ((select public.puede_editar()) and public.control_abierto(control_id));
create policy control_items_editar on public.control_items
  for update to authenticated using ((select public.puede_editar()) and public.control_abierto(control_id))
  with check ((select public.puede_editar()) and public.control_abierto(control_id));
create policy control_items_borrar on public.control_items
  for delete to authenticated using ((select public.puede_editar()) and public.control_abierto(control_id));

-- Inicia un control: guarda el nombre de la ubicación y cuántos bienes se esperan encontrar.
create function public.iniciar_control(p_ubicacion uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  v_nombre text;
begin
  if not public.puede_editar() then
    raise exception 'No tenés permiso para hacer controles.';
  end if;
  select u.nombre into v_nombre from public.ubicaciones u where u.id = p_ubicacion;
  if v_nombre is null then
    raise exception 'No existe esa ubicación.';
  end if;
  insert into public.controles (ubicacion_id, ubicacion_nombre, esperados)
  values (p_ubicacion, v_nombre, (select count(*) from public.bienes b where b.ubicacion_id = p_ubicacion))
  returning id into v_id;
  return v_id;
end;
$$;

-- Cierra un control: registra como faltantes los bienes de la ubicación que no se escanearon y,
-- si se pide, marca su situación como "NO SE ENCONTRO EN EL LUGAR" (y se la quita a los encontrados).
create function public.cerrar_control(p_control uuid, p_marcar_situacion boolean default true)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  c public.controles%rowtype;
  v_res jsonb;
begin
  if not public.puede_editar() then
    raise exception 'No tenés permiso para cerrar controles.';
  end if;
  select * into c from public.controles x where x.id = p_control for update;
  if not found or c.estado <> 'abierto' then
    raise exception 'El control no existe o ya está cerrado.';
  end if;

  -- Lo escaneado que hoy está en esta ubicación (por ejemplo, porque se trasladó durante el control) cuenta como encontrado.
  update public.control_items i set resultado = 'encontrado'
    from public.bienes b
   where i.control_id = p_control and i.resultado = 'sobrante' and b.id = i.bien_id and b.ubicacion_id = c.ubicacion_id;

  insert into public.control_items (control_id, numero, bien_id, resultado)
  select p_control, b.numero, b.id, 'faltante'
    from public.bienes b
   where b.ubicacion_id = c.ubicacion_id
     and not exists (select 1 from public.control_items i where i.control_id = p_control and i.bien_id = b.id)
  on conflict (control_id, numero) do nothing;

  if p_marcar_situacion then
    perform set_config('inventario.nota_movimiento', 'Control de inventario', true);
    update public.bienes b set detalle_ubicacion = 'NO SE ENCONTRO EN EL LUGAR'
      from public.control_items i
     where i.control_id = p_control and i.resultado = 'faltante' and b.id = i.bien_id and b.detalle_ubicacion = '';
    update public.bienes b set detalle_ubicacion = ''
      from public.control_items i
     where i.control_id = p_control and i.resultado = 'encontrado' and b.id = i.bien_id
       and b.detalle_ubicacion = 'NO SE ENCONTRO EN EL LUGAR';
    perform set_config('inventario.nota_movimiento', '', true);
  end if;

  update public.controles x
     set estado = 'cerrado',
         cerrado_en = now(),
         esperados = (select count(*) from public.bienes b where b.ubicacion_id = c.ubicacion_id),
         encontrados = (select count(*) from public.control_items i where i.control_id = p_control and i.resultado = 'encontrado'),
         faltantes = (select count(*) from public.control_items i where i.control_id = p_control and i.resultado = 'faltante'),
         sobrantes = (select count(*) from public.control_items i where i.control_id = p_control and i.resultado = 'sobrante'),
         no_registrados = (select count(*) from public.control_items i where i.control_id = p_control and i.resultado = 'no_registrado')
   where x.id = p_control
  returning jsonb_build_object('esperados', esperados, 'encontrados', encontrados, 'faltantes', faltantes,
                               'sobrantes', sobrantes, 'no_registrados', no_registrados) into v_res;
  return v_res;
end;
$$;

-- Ubicaciones con bienes que no tienen un control cerrado en los últimos p_meses meses.
create function public.ubicaciones_sin_control(p_meses integer default 12)
returns table (id uuid, nombre text, edificio text, bienes bigint, ultimo_control timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select u.id, u.nombre, u.edificio, count(b.id),
         (select max(c.cerrado_en) from public.controles c where c.ubicacion_id = u.id and c.estado = 'cerrado')
    from public.ubicaciones u
    join public.bienes b on b.ubicacion_id = u.id
   where u.activa and not u.virtual
   group by u.id, u.nombre, u.edificio
  having coalesce((select max(c.cerrado_en) from public.controles c where c.ubicacion_id = u.id and c.estado = 'cerrado'),
                  '-infinity'::timestamptz) < now() - make_interval(months => p_meses)
   order by 5 nulls first, 4 desc
$$;

revoke all on public.controles, public.control_items from anon;
revoke execute on function public.reporte_agrupado(text, jsonb), public.reporte_movimientos(date, date, text[], uuid),
  public.iniciar_control(uuid), public.cerrar_control(uuid, boolean), public.ubicaciones_sin_control(integer),
  public.control_abierto(uuid) from anon, public;
grant execute on function public.reporte_agrupado(text, jsonb), public.reporte_movimientos(date, date, text[], uuid),
  public.iniciar_control(uuid), public.cerrar_control(uuid, boolean), public.ubicaciones_sin_control(integer),
  public.control_abierto(uuid) to authenticated;
