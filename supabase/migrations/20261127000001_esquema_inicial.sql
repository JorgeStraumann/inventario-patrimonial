-- Inventario patrimonial del Parlamento del Uruguay — esquema inicial.
-- Reglas: RLS en todas las tablas; el número de inventario es la clave de negocio
-- (letra de organismo + 11 dígitos, igual al contenido del QR de la etiqueta).

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Roles y perfiles
-- ---------------------------------------------------------------------------
create type public.rol as enum ('admin', 'editor', 'consulta');

create table public.perfiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nombre text not null default '',
  rol public.rol not null default 'consulta',
  -- Las cuentas nuevas quedan inactivas hasta que un administrador las habilite.
  activo boolean not null default false,
  creado_en timestamptz not null default now()
);

-- Rol efectivo de quien hace la consulta (null si no tiene acceso).
create function public.mi_rol()
returns public.rol
language sql
stable
security definer
set search_path = ''
as $$
  select p.rol from public.perfiles p where p.id = auth.uid() and p.activo
$$;

create function public.puede_leer() returns boolean
language sql stable set search_path = ''
as $$ select public.mi_rol() is not null $$;

create function public.puede_editar() returns boolean
language sql stable set search_path = ''
as $$ select public.mi_rol() in ('admin', 'editor') $$;

create function public.es_admin() returns boolean
language sql stable set search_path = ''
as $$ select public.mi_rol() = 'admin' $$;

-- Al crear un usuario en Supabase Auth se crea su perfil (inactivo).
create function public.crear_perfil()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.perfiles (id, nombre)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'nombre', split_part(new.email, '@', 1), ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger al_crear_usuario
  after insert on auth.users
  for each row execute function public.crear_perfil();

alter table public.perfiles enable row level security;

create policy perfiles_leer on public.perfiles
  for select to authenticated
  using (id = auth.uid() or public.puede_leer());

create policy perfiles_admin_editar on public.perfiles
  for update to authenticated
  using (public.es_admin())
  with check (public.es_admin());

-- Un admin no puede quitarse a sí mismo el rol ni desactivarse (evita quedar sin admins).
create function public.proteger_admin()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.id = auth.uid() and (new.rol <> 'admin' or not new.activo) then
    raise exception 'No podés quitarte el rol de administrador ni desactivar tu propia cuenta.';
  end if;
  return new;
end;
$$;

create trigger perfiles_proteger_admin
  before update on public.perfiles
  for each row execute function public.proteger_admin();

-- Lista de usuarios con su email, solo para administradores (el email vive en auth.users).
create function public.listar_usuarios()
returns table (id uuid, email text, nombre text, rol public.rol, activo boolean, creado_en timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.es_admin() then
    raise exception 'Solo administradores.';
  end if;
  return query
    select p.id, u.email::text, p.nombre, p.rol, p.activo, p.creado_en
    from public.perfiles p
    join auth.users u on u.id = p.id
    order by p.creado_en;
end;
$$;

-- ---------------------------------------------------------------------------
-- Organismos (la letra de la etiqueta indica el organismo)
-- ---------------------------------------------------------------------------
create table public.organismos (
  codigo text primary key,
  letra char(1) not null unique,
  nombre text not null,
  nombre_corto text not null
);

insert into public.organismos (codigo, letra, nombre, nombre_corto) values
  ('CA', 'A', 'Comisión Administrativa', 'Com. Administrativa'),
  ('CS', 'S', 'Cámara de Senadores', 'Senadores'),
  ('CR', 'R', 'Cámara de Representantes (Diputados)', 'Diputados');

alter table public.organismos enable row level security;

create policy organismos_leer on public.organismos
  for select to authenticated
  using (public.puede_leer());

-- ---------------------------------------------------------------------------
-- Categorías de bienes, con campos propios definidos como datos
-- campos: [{ "clave": "largo_cm", "etiqueta": "Largo", "tipo": "numero" | "texto" | "opciones",
--            "unidad": "cm", "opciones": ["Lana", ...] }]
-- ---------------------------------------------------------------------------
create table public.categorias (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique check (length(trim(nombre)) between 2 and 60),
  campos jsonb not null default '[]'::jsonb check (jsonb_typeof(campos) = 'array'),
  activa boolean not null default true,
  creado_en timestamptz not null default now()
);

insert into public.categorias (nombre, campos) values
  ('Alfombra', '[
    {"clave": "largo_cm", "etiqueta": "Largo", "tipo": "numero", "unidad": "cm"},
    {"clave": "ancho_cm", "etiqueta": "Ancho", "tipo": "numero", "unidad": "cm"},
    {"clave": "material", "etiqueta": "Material", "tipo": "opciones", "opciones": ["Lana", "Sintética", "Yute / sisal", "Mezcla"]},
    {"clave": "color", "etiqueta": "Color / diseño", "tipo": "texto"}
  ]'::jsonb);

alter table public.categorias enable row level security;

create policy categorias_leer on public.categorias
  for select to authenticated
  using (public.puede_leer());

create policy categorias_crear on public.categorias
  for insert to authenticated
  with check (public.es_admin());

create policy categorias_editar on public.categorias
  for update to authenticated
  using (public.es_admin())
  with check (public.es_admin());

-- ---------------------------------------------------------------------------
-- Bienes
-- ---------------------------------------------------------------------------
create table public.bienes (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique check (numero ~ '^[A-Z][0-9]{11}$'),
  organismo text not null references public.organismos (codigo),
  categoria_id uuid not null references public.categorias (id),
  descripcion text not null default '',
  edificio text not null default '',
  piso text not null default '',
  despacho text not null default '',
  responsable text not null default '',
  estado text not null default 'bueno' check (estado in ('bueno', 'regular', 'malo', 'baja')),
  atributos jsonb not null default '{}'::jsonb check (jsonb_typeof(atributos) = 'object'),
  fecha_alta date,
  expediente text not null default '',
  observaciones text not null default '',
  qr_texto text not null default '',
  creado_en timestamptz not null default now(),
  creado_por uuid references auth.users (id) on delete set null default auth.uid(),
  actualizado_en timestamptz not null default now(),
  actualizado_por uuid references auth.users (id) on delete set null default auth.uid(),
  -- Texto para el buscador del listado.
  busqueda text generated always as (
    lower(
      numero || ' ' || descripcion || ' ' || edificio || ' ' || piso || ' ' || despacho || ' ' ||
      responsable || ' ' || expediente || ' ' || observaciones || ' ' || atributos::text
    )
  ) stored
);

create index bienes_organismo_idx on public.bienes (organismo);
create index bienes_categoria_idx on public.bienes (categoria_id);
create index bienes_creado_idx on public.bienes (creado_en desc);

-- El organismo se deduce siempre de la letra del número; se completan los datos de auditoría.
create function public.bienes_antes_de_guardar()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  org text;
begin
  select o.codigo into org from public.organismos o where o.letra = left(new.numero, 1);
  if org is null then
    raise exception 'La letra del número % no corresponde a ningún organismo.', new.numero;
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

create trigger bienes_antes_de_guardar
  before insert or update on public.bienes
  for each row execute function public.bienes_antes_de_guardar();

alter table public.bienes enable row level security;

create policy bienes_leer on public.bienes
  for select to authenticated
  using (public.puede_leer());

create policy bienes_crear on public.bienes
  for insert to authenticated
  with check (public.puede_editar());

create policy bienes_editar on public.bienes
  for update to authenticated
  using (public.puede_editar())
  with check (public.puede_editar());

create policy bienes_borrar on public.bienes
  for delete to authenticated
  using (public.es_admin());

-- ---------------------------------------------------------------------------
-- Historial de ubicaciones (solo lo escriben los triggers y la función de traslado)
-- ---------------------------------------------------------------------------
create table public.movimientos (
  id bigint generated always as identity primary key,
  bien_id uuid not null references public.bienes (id) on delete cascade,
  fecha timestamptz not null default now(),
  tipo text not null check (tipo in ('alta', 'traslado', 'correccion')),
  edificio text not null default '',
  piso text not null default '',
  despacho text not null default '',
  responsable text not null default '',
  nota text not null default '',
  usuario uuid references auth.users (id) on delete set null
);

create index movimientos_bien_idx on public.movimientos (bien_id, fecha desc);

alter table public.movimientos enable row level security;

create policy movimientos_leer on public.movimientos
  for select to authenticated
  using (public.puede_leer());

create function public.registrar_movimiento()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  tipo_mov text;
begin
  if tg_op = 'INSERT' then
    tipo_mov := 'alta';
  elsif (old.edificio, old.piso, old.despacho, old.responsable)
        is distinct from (new.edificio, new.piso, new.despacho, new.responsable) then
    tipo_mov := coalesce(nullif(current_setting('inventario.tipo_movimiento', true), ''), 'correccion');
  else
    return new;
  end if;
  insert into public.movimientos (bien_id, tipo, edificio, piso, despacho, responsable, nota, usuario)
  values (new.id, tipo_mov, new.edificio, new.piso, new.despacho, new.responsable,
          coalesce(current_setting('inventario.nota_movimiento', true), ''), auth.uid());
  return new;
end;
$$;

create trigger bienes_movimiento
  after insert or update on public.bienes
  for each row execute function public.registrar_movimiento();

-- Traslado: cambia la ubicación y deja la nota en el historial, en una sola transacción.
-- Corre con los permisos de quien llama, así que RLS exige rol de editor.
create function public.trasladar_bien(
  p_bien_id uuid,
  p_edificio text,
  p_piso text,
  p_despacho text,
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
  if length(trim(coalesce(p_despacho, ''))) = 0 then
    raise exception 'Falta el despacho o sala de destino.';
  end if;
  perform set_config('inventario.tipo_movimiento', 'traslado', true);
  perform set_config('inventario.nota_movimiento', left(coalesce(p_nota, ''), 500), true);
  update public.bienes
     set edificio = trim(coalesce(p_edificio, '')),
         piso = trim(coalesce(p_piso, '')),
         despacho = trim(p_despacho),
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
-- Fotos (archivos en el bucket privado "fotos": <bien_id>/<uuid>.webp)
-- ---------------------------------------------------------------------------
create table public.bien_fotos (
  id uuid primary key default gen_random_uuid(),
  bien_id uuid not null references public.bienes (id) on delete cascade,
  ruta text not null unique,
  orden integer not null default 0,
  creado_en timestamptz not null default now(),
  creado_por uuid references auth.users (id) on delete set null default auth.uid()
);

create index bien_fotos_bien_idx on public.bien_fotos (bien_id, orden);

alter table public.bien_fotos enable row level security;

create policy bien_fotos_leer on public.bien_fotos
  for select to authenticated
  using (public.puede_leer());

create policy bien_fotos_crear on public.bien_fotos
  for insert to authenticated
  with check (public.puede_editar());

create policy bien_fotos_editar on public.bien_fotos
  for update to authenticated
  using (public.puede_editar())
  with check (public.puede_editar());

create policy bien_fotos_borrar on public.bien_fotos
  for delete to authenticated
  using (public.puede_editar());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', false, 5242880, array['image/webp', 'image/jpeg'])
on conflict (id) do nothing;

create policy fotos_leer on storage.objects
  for select to authenticated
  using (bucket_id = 'fotos' and public.puede_leer());

create policy fotos_subir on storage.objects
  for insert to authenticated
  with check (bucket_id = 'fotos' and public.puede_editar());

create policy fotos_borrar on storage.objects
  for delete to authenticated
  using (bucket_id = 'fotos' and public.puede_editar());

-- ---------------------------------------------------------------------------
-- Permisos de tabla: sin acceso anónimo
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon, public;
grant execute on function public.mi_rol(), public.puede_leer(), public.puede_editar(), public.es_admin(),
  public.listar_usuarios(), public.trasladar_bien(uuid, text, text, text, text, text) to authenticated;
revoke insert, update, delete on public.movimientos, public.organismos from authenticated;
