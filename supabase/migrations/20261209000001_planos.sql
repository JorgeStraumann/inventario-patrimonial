-- Planos de los edificios: cada planta es una imagen (bucket privado "planos") con sus zonas (despachos,
-- salas, depósitos). Cada zona se marca verde / amarillo / rojo según el inventario, con notas, y se puede
-- vincular a una ubicación de la lista: así el color sale solo de los controles de esa ubicación.
-- Los planos NO están en el repositorio (es público): se cargan desde Admin con el paquete de planos.

create table public.planos (
  id uuid primary key default gen_random_uuid(),
  clave text not null unique check (clave ~ '^[a-z0-9-]{1,60}$'),
  edificio text not null check (length(trim(edificio)) between 1 and 100),
  piso text not null check (length(trim(piso)) between 1 and 60),
  orden integer not null default 0,
  imagen text not null check (imagen ~ '^[a-z0-9-]{1,60}\.webp$'),
  ancho integer not null check (ancho between 1 and 10000),
  alto integer not null check (alto between 1 and 10000),
  creado_en timestamptz not null default now()
);

create table public.plano_zonas (
  id uuid primary key default gen_random_uuid(),
  plano_id uuid not null references public.planos (id) on delete cascade,
  codigo text not null default '' check (length(codigo) <= 30),
  nombre text not null default '' check (length(nombre) <= 150),
  -- Contorno en píxeles de la imagen: [[x, y], ...]
  poligono jsonb not null check (jsonb_typeof(poligono) = 'array' and jsonb_array_length(poligono) between 3 and 500),
  -- Dónde va el número de la zona.
  x integer not null,
  y integer not null,
  -- Zona marcada con un punto (galerías abiertas, sin paredes que la cierren).
  punto boolean not null default false,
  ubicacion_id uuid references public.ubicaciones (id) on delete set null,
  -- null = automático (según los controles de la ubicación vinculada); si no, lo que se marcó a mano.
  estado text check (estado in ('verde', 'amarillo', 'rojo', 'no_aplica')),
  nota text not null default '' check (length(nota) <= 1000),
  actualizado_en timestamptz not null default now(),
  actualizado_por uuid references auth.users (id) on delete set null default auth.uid()
);
create index plano_zonas_plano_idx on public.plano_zonas (plano_id);
create index plano_zonas_ubicacion_idx on public.plano_zonas (ubicacion_id);

-- Quién y cuándo tocó la zona lo pone la base, no el cliente. El contorno solo lo cambia un admin.
create function public.plano_zona_guardar() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and not public.es_admin() and (
       new.plano_id is distinct from old.plano_id or new.poligono is distinct from old.poligono
       or new.x is distinct from old.x or new.y is distinct from old.y or new.punto is distinct from old.punto
       or new.codigo is distinct from old.codigo) then
    raise exception 'Solo un administrador puede cambiar el dibujo o el número de una zona.';
  end if;
  new.actualizado_en := now();
  new.actualizado_por := auth.uid();
  return new;
end;
$$;
create trigger plano_zonas_guardar before insert or update on public.plano_zonas
  for each row execute function public.plano_zona_guardar();

alter table public.planos enable row level security;
alter table public.plano_zonas enable row level security;

create policy planos_leer on public.planos for select to authenticated using ((select public.puede_leer()));
create policy planos_crear on public.planos for insert to authenticated with check ((select public.es_admin()));
create policy planos_editar on public.planos for update to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));
create policy planos_borrar on public.planos for delete to authenticated using ((select public.es_admin()));

create policy plano_zonas_leer on public.plano_zonas for select to authenticated using ((select public.puede_leer()));
create policy plano_zonas_crear on public.plano_zonas for insert to authenticated with check ((select public.es_admin()));
-- Editores: marcar, anotar, vincular y renombrar (el trigger frena los cambios de dibujo).
create policy plano_zonas_editar on public.plano_zonas for update to authenticated
  using ((select public.puede_editar())) with check ((select public.puede_editar()));
create policy plano_zonas_borrar on public.plano_zonas for delete to authenticated using ((select public.es_admin()));

-- Zonas de un plano (o de todos, con null) con lo necesario para pintarlas: ubicación, último control
-- (el abierto, si hay; si no, el más reciente) y cantidad de bienes.
create function public.zonas_de_plano(p_plano uuid default null)
returns table (
  id uuid, plano_id uuid, codigo text, nombre text, poligono jsonb, x integer, y integer, punto boolean,
  ubicacion_id uuid, ubicacion_nombre text, bienes bigint, estado text, nota text,
  actualizado_en timestamptz, actualizado_por_nombre text,
  control_id uuid, control_estado text, control_iniciado timestamptz, control_cerrado timestamptz
)
language sql stable set search_path = ''
as $$
  select z.id, z.plano_id, z.codigo, z.nombre, z.poligono, z.x, z.y, z.punto,
         z.ubicacion_id, u.nombre, (select count(*) from public.bienes b where b.ubicacion_id = z.ubicacion_id),
         z.estado, z.nota, z.actualizado_en, p.nombre,
         c.id, c.estado, c.iniciado_en, c.cerrado_en
    from public.plano_zonas z
    left join public.ubicaciones u on u.id = z.ubicacion_id
    left join public.perfiles p on p.id = z.actualizado_por
    left join lateral (
      select x.id, x.estado, x.iniciado_en, x.cerrado_en from public.controles x
       where x.ubicacion_id = z.ubicacion_id
       order by (x.estado = 'abierto') desc, x.iniciado_en desc limit 1
    ) c on true
   where p_plano is null or z.plano_id = p_plano
   order by z.plano_id, z.codigo, z.id
$$;

-- Importa (o actualiza) un plano del paquete. Las zonas solo se cargan si el plano todavía no tiene,
-- así una segunda importación no borra lo marcado.
create function public.importar_plano(p jsonb) returns integer
language plpgsql set search_path = ''
as $$
declare
  v_id uuid;
  n integer := 0;
  z jsonb;
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador puede importar planos.';
  end if;
  insert into public.planos (clave, edificio, piso, orden, imagen, ancho, alto)
  values (p ->> 'clave', p ->> 'edificio', p ->> 'piso', (p ->> 'orden')::integer, (p ->> 'clave') || '.webp',
          (p ->> 'ancho')::integer, (p ->> 'alto')::integer)
  on conflict (clave) do update
    set edificio = excluded.edificio, piso = excluded.piso, orden = excluded.orden,
        imagen = excluded.imagen, ancho = excluded.ancho, alto = excluded.alto
  returning id into v_id;
  if exists (select 1 from public.plano_zonas where plano_id = v_id) then
    return 0;
  end if;
  for z in select * from jsonb_array_elements(coalesce(p -> 'zonas', '[]')) loop
    insert into public.plano_zonas (plano_id, codigo, nombre, poligono, x, y, punto)
    values (v_id, coalesce(z ->> 'codigo', ''), coalesce(z ->> 'nombre', ''), z -> 'poligono',
            (z ->> 'x')::integer, (z ->> 'y')::integer, coalesce((z ->> 'punto')::boolean, false));
    n := n + 1;
  end loop;
  return n;
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('planos', 'planos', false, 5242880, array['image/webp'])
on conflict (id) do nothing;

create policy planos_archivo_leer on storage.objects
  for select to authenticated using (bucket_id = 'planos' and public.puede_leer());
create policy planos_archivo_subir on storage.objects
  for insert to authenticated with check (bucket_id = 'planos' and public.es_admin());
create policy planos_archivo_reemplazar on storage.objects
  for update to authenticated using (bucket_id = 'planos' and public.es_admin()) with check (bucket_id = 'planos' and public.es_admin());
create policy planos_archivo_borrar on storage.objects
  for delete to authenticated using (bucket_id = 'planos' and public.es_admin());

revoke all on public.planos, public.plano_zonas from anon;
revoke execute on function public.zonas_de_plano(uuid), public.importar_plano(jsonb), public.plano_zona_guardar() from anon, public;
grant execute on function public.zonas_de_plano(uuid), public.importar_plano(jsonb) to authenticated;
