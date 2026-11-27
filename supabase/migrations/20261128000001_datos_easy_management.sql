-- Adaptación a los datos reales del sistema anterior (Easy Management) para reemplazarlo:
--  * números de inventario en tres formatos: A/S/R + 11 dígitos, A/S/R + 15 dígitos y PA + 10 dígitos;
--  * serie PA (Patrimonio Artístico);
--  * marca, modelo y número de serie;
--  * ubicaciones como lista administrada (los "depósitos" del sistema anterior), con ubicaciones
--    virtuales como "NUBE INVENTARIOS" para lo que no se encontró;
--  * importación masiva desde el Excel del sistema anterior.
-- Los datos ya cargados (despacho/piso/edificio en texto) se convierten a la lista de ubicaciones.

-- ---------------------------------------------------------------------------
-- Organismos: prefijo de varias letras y serie PA
-- ---------------------------------------------------------------------------
alter table public.organismos rename column letra to prefijo;
alter table public.organismos alter column prefijo type text;

insert into public.organismos (codigo, prefijo, nombre, nombre_corto)
values ('PA', 'PA', 'Patrimonio Artístico', 'Arte');

-- ---------------------------------------------------------------------------
-- Categorías: código del sistema anterior ("ID DEL TIPO") para reconocerlas al importar
-- ---------------------------------------------------------------------------
alter table public.categorias add column codigo_externo text;
create index categorias_codigo_externo_idx on public.categorias (codigo_externo);

-- ---------------------------------------------------------------------------
-- Ubicaciones
-- ---------------------------------------------------------------------------
create table public.ubicaciones (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(trim(nombre)) between 1 and 150),
  edificio text not null default '',
  piso text not null default '',
  -- Virtual: no es un lugar físico (por ejemplo, bienes que no se encontraron).
  virtual boolean not null default false,
  activa boolean not null default true,
  creado_en timestamptz not null default now()
);
create unique index ubicaciones_nombre_uidx on public.ubicaciones (lower(nombre));

alter table public.ubicaciones enable row level security;

create policy ubicaciones_leer on public.ubicaciones
  for select to authenticated
  using (public.puede_leer());

create policy ubicaciones_crear on public.ubicaciones
  for insert to authenticated
  with check (public.puede_editar());

create policy ubicaciones_editar on public.ubicaciones
  for update to authenticated
  using (public.puede_editar())
  with check (public.puede_editar());

insert into public.ubicaciones (nombre, virtual) values ('NUBE INVENTARIOS', true);

-- ---------------------------------------------------------------------------
-- Bienes: nuevas columnas y conversión de la ubicación en texto
-- ---------------------------------------------------------------------------
alter table public.bienes
  add column marca text not null default '',
  add column modelo text not null default '',
  add column serie text not null default '',
  add column ubicacion_id uuid references public.ubicaciones (id) on delete set null,
  -- Datos del sistema anterior que no tienen lugar propio (código de ubicación, id de tipo, etc.).
  add column origen jsonb;

create index bienes_ubicacion_idx on public.bienes (ubicacion_id);

-- La conversión no debe tocar auditoría ni historial.
alter table public.bienes disable trigger user;

insert into public.ubicaciones (nombre, edificio, piso)
select distinct on (lower(trim(despacho))) trim(despacho), trim(edificio), trim(piso)
  from public.bienes
 where trim(despacho) <> ''
 order by lower(trim(despacho)), actualizado_en desc
on conflict do nothing;

update public.bienes b
   set ubicacion_id = u.id
  from public.ubicaciones u
 where trim(b.despacho) <> '' and lower(u.nombre) = lower(trim(b.despacho));

alter table public.bienes enable trigger user;

-- Formato de número: prefijo de letras + dígitos (el prefijo tiene que existir en organismos).
alter table public.bienes drop constraint bienes_numero_check;
alter table public.bienes add constraint bienes_numero_check check (numero ~ '^[A-Z]{1,3}[0-9]{4,16}$');

-- Clave de búsqueda: prefijo + número sin ceros a la izquierda. Así "A9330", "9330" o
-- "A000000000009330" encuentran el mismo bien sin importar el largo de la etiqueta.
alter table public.bienes add column clave text generated always as (
  substring(numero from '^[A-Z]+') || coalesce(nullif(ltrim(substring(numero from '[0-9]+$'), '0'), ''), '0')
) stored;
create index bienes_clave_idx on public.bienes (clave);

-- El texto del buscador se rehace con los campos nuevos y sin las columnas viejas.
alter table public.bienes drop column busqueda;
alter table public.bienes drop column despacho, drop column piso, drop column edificio;
alter table public.bienes add column busqueda text generated always as (
  lower(
    numero || ' ' || descripcion || ' ' || marca || ' ' || modelo || ' ' || serie || ' ' || responsable || ' ' ||
    expediente || ' ' || observaciones || ' ' || atributos::text
  )
) stored;

create or replace function public.bienes_antes_de_guardar()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  org text;
begin
  select o.codigo into org from public.organismos o where o.prefijo = substring(new.numero from '^[A-Z]+');
  if org is null then
    raise exception 'El prefijo del número % no corresponde a ningún organismo ni serie.', new.numero;
  end if;
  new.organismo := org;
  if tg_op = 'UPDATE' then
    new.creado_en := old.creado_en;
    new.creado_por := old.creado_por;
  end if;
  new.actualizado_en := now();
  new.actualizado_por := auth.uid();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Historial: referencia a la ubicación + copia de su nombre (queda aunque después se renombre)
-- ---------------------------------------------------------------------------
alter table public.movimientos
  add column ubicacion_id uuid references public.ubicaciones (id) on delete set null,
  add column ubicacion_nombre text not null default '';

update public.movimientos m
   set ubicacion_nombre = concat_ws(' · ', nullif(trim(m.despacho), ''), nullif(trim(m.piso), ''), nullif(trim(m.edificio), '')),
       ubicacion_id = (select u.id from public.ubicaciones u where lower(u.nombre) = lower(trim(m.despacho)) limit 1);

alter table public.movimientos drop column despacho, drop column piso, drop column edificio;
alter table public.movimientos drop constraint movimientos_tipo_check;
alter table public.movimientos add constraint movimientos_tipo_check
  check (tipo in ('alta', 'traslado', 'correccion', 'importacion'));

create or replace function public.registrar_movimiento()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  tipo_mov text;
  nombre_ubic text;
begin
  if tg_op = 'INSERT' then
    tipo_mov := case when current_setting('inventario.tipo_movimiento', true) = 'importacion' then 'importacion' else 'alta' end;
  elsif (old.ubicacion_id, old.responsable) is distinct from (new.ubicacion_id, new.responsable) then
    tipo_mov := coalesce(nullif(current_setting('inventario.tipo_movimiento', true), ''), 'correccion');
  else
    return new;
  end if;
  select u.nombre into nombre_ubic from public.ubicaciones u where u.id = new.ubicacion_id;
  insert into public.movimientos (bien_id, tipo, ubicacion_id, ubicacion_nombre, responsable, nota, usuario)
  values (new.id, tipo_mov, new.ubicacion_id, coalesce(nombre_ubic, ''), new.responsable,
          coalesce(current_setting('inventario.nota_movimiento', true), ''), auth.uid());
  return new;
end;
$$;

drop function public.trasladar_bien(uuid, text, text, text, text, text);

create function public.trasladar_bien(
  p_bien_id uuid,
  p_ubicacion_id uuid,
  p_responsable text,
  p_nota text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not public.puede_editar() then
    raise exception 'No tenés permiso para registrar traslados.';
  end if;
  if p_ubicacion_id is null then
    raise exception 'Falta la ubicación de destino.';
  end if;
  perform set_config('inventario.tipo_movimiento', 'traslado', true);
  perform set_config('inventario.nota_movimiento', left(coalesce(p_nota, ''), 500), true);
  update public.bienes
     set ubicacion_id = p_ubicacion_id,
         responsable = trim(coalesce(p_responsable, ''))
   where id = p_bien_id;
  if not found then
    raise exception 'No existe ese bien.';
  end if;
  perform set_config('inventario.tipo_movimiento', '', true);
  perform set_config('inventario.nota_movimiento', '', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- Importación desde el sistema anterior (por tandas, la llama la pantalla Admin → Importar)
-- p_filas: [{ fila, numero, tipo, tipo_codigo, descripcion, marca, serie, ubicacion, origen }]
-- Bienes que ya existen: se dejan como están, salvo que p_actualizar sea true.
-- ---------------------------------------------------------------------------
create function public.importar_bienes(p_filas jsonb, p_actualizar boolean default false)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  f jsonb;
  v_num text;
  v_org text;
  v_tipo text;
  v_tipo_cod text;
  v_cat uuid;
  v_dep text;
  v_ubi uuid;
  v_existe uuid;
  v_ins integer := 0;
  v_act integer := 0;
  v_omit integer := 0;
  v_err jsonb := '[]'::jsonb;
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador puede importar.';
  end if;
  if jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) > 1000 then
    raise exception 'Se esperaba una lista de hasta 1000 filas.';
  end if;
  perform set_config('inventario.tipo_movimiento', 'importacion', true);
  perform set_config('inventario.nota_movimiento', 'Importado del sistema anterior', true);

  for f in select value from jsonb_array_elements(p_filas) loop
    begin
      v_num := upper(regexp_replace(coalesce(f ->> 'numero', ''), '\s', '', 'g'));
      if v_num !~ '^[A-Z]{1,3}[0-9]{4,16}$' then
        v_err := v_err || jsonb_build_object('fila', f -> 'fila', 'numero', f ->> 'numero', 'motivo', 'Número con formato inválido');
        continue;
      end if;
      select o.codigo into v_org from public.organismos o where o.prefijo = substring(v_num from '^[A-Z]+');
      if v_org is null then
        v_err := v_err || jsonb_build_object('fila', f -> 'fila', 'numero', v_num, 'motivo', 'Prefijo desconocido');
        continue;
      end if;

      -- Categoría: por código del sistema anterior, si no por nombre (singular o plural), si no se crea.
      v_tipo := left(trim(coalesce(nullif(f ->> 'tipo', ''), 'Sin categoría')), 60);
      v_tipo_cod := nullif(trim(coalesce(f ->> 'tipo_codigo', '')), '');
      v_cat := null;
      if v_tipo_cod is not null then
        select c.id into v_cat from public.categorias c where c.codigo_externo = v_tipo_cod limit 1;
      end if;
      if v_cat is null then
        select c.id into v_cat from public.categorias c
         where lower(regexp_replace(c.nombre, 'e?s$', '')) = lower(regexp_replace(v_tipo, 'e?s$', ''))
         limit 1;
        if v_cat is null then
          insert into public.categorias (nombre, codigo_externo) values (v_tipo, v_tipo_cod) returning id into v_cat;
        elsif v_tipo_cod is not null then
          update public.categorias set codigo_externo = v_tipo_cod where id = v_cat and codigo_externo is null;
        end if;
      end if;

      -- Ubicación: por nombre; se crea si no existe. "Sin depósito asignado" queda sin ubicación.
      v_dep := left(trim(coalesce(f ->> 'ubicacion', '')), 150);
      v_ubi := null;
      if v_dep <> '' and v_dep !~* 'sin dep[oó]sito' then
        select u.id into v_ubi from public.ubicaciones u where lower(u.nombre) = lower(v_dep);
        if v_ubi is null then
          insert into public.ubicaciones (nombre, virtual) values (v_dep, v_dep ~* 'nube') returning id into v_ubi;
        end if;
      end if;

      select b.id into v_existe from public.bienes b where b.numero = v_num;
      if v_existe is null then
        insert into public.bienes (numero, organismo, categoria_id, descripcion, marca, serie, ubicacion_id, origen)
        values (v_num, v_org, v_cat, left(trim(coalesce(f ->> 'descripcion', '')), 500),
                left(trim(coalesce(f ->> 'marca', '')), 120), left(trim(coalesce(f ->> 'serie', '')), 120),
                v_ubi, f -> 'origen');
        v_ins := v_ins + 1;
      elsif p_actualizar then
        update public.bienes
           set categoria_id = v_cat,
               descripcion = left(trim(coalesce(f ->> 'descripcion', '')), 500),
               marca = left(trim(coalesce(f ->> 'marca', '')), 120),
               serie = left(trim(coalesce(f ->> 'serie', '')), 120),
               ubicacion_id = coalesce(v_ubi, ubicacion_id),
               origen = f -> 'origen'
         where id = v_existe;
        v_act := v_act + 1;
      else
        v_omit := v_omit + 1;
      end if;
    exception when others then
      v_err := v_err || jsonb_build_object('fila', f -> 'fila', 'numero', f ->> 'numero', 'motivo', sqlerrm);
    end;
  end loop;

  perform set_config('inventario.tipo_movimiento', '', true);
  perform set_config('inventario.nota_movimiento', '', true);
  return jsonb_build_object('insertados', v_ins, 'actualizados', v_act, 'omitidos', v_omit, 'errores', v_err);
end;
$$;

-- Marcas ya usadas, para sugerirlas al cargar. security_invoker: respeta el RLS de bienes.
create view public.marcas_usadas with (security_invoker = true) as
  select distinct marca from public.bienes where marca <> '';

-- ---------------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------------
revoke all on public.marcas_usadas from anon;
grant select on public.marcas_usadas to authenticated;
revoke all on public.ubicaciones from anon;
revoke execute on function public.trasladar_bien(uuid, uuid, text, text), public.importar_bienes(jsonb, boolean) from anon, public;
grant execute on function public.trasladar_bien(uuid, uuid, text, text), public.importar_bienes(jsonb, boolean) to authenticated;
