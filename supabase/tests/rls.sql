-- Pruebas de RLS y triggers. Cada bloque falla con una excepción si algo no se cumple.
\set ON_ERROR_STOP on

-- Usuarios de prueba (el trigger crea sus perfiles inactivos).
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@test.uy', '{"nombre":"Admin"}'),
  ('00000000-0000-0000-0000-0000000000e1', 'editor@test.uy', '{"nombre":"Editor"}'),
  ('00000000-0000-0000-0000-0000000000c1', 'consulta@test.uy', '{}'),
  ('00000000-0000-0000-0000-0000000000f1', 'nuevo@test.uy', '{}');

do $$ begin
  assert (select count(*) from public.perfiles where not activo) = 4, 'los perfiles nuevos deben nacer inactivos';
  assert (select nombre from public.perfiles where id = '00000000-0000-0000-0000-0000000000c1') = 'consulta',
    'sin nombre, usa la parte local del email';
end $$;

update public.perfiles set rol = 'admin', activo = true where id = '00000000-0000-0000-0000-0000000000a1';
update public.perfiles set rol = 'editor', activo = true where id = '00000000-0000-0000-0000-0000000000e1';
update public.perfiles set rol = 'consulta', activo = true where id = '00000000-0000-0000-0000-0000000000c1';

-- ---------- editor ----------
set role authenticated;
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false); end $$;

insert into public.bienes (numero, organismo, categoria_id, descripcion, despacho, atributos)
select 'A00000016812', 'CS', id, 'Alfombra bordó', 'Despacho 214', '{"largo_cm": 300}'
from public.categorias where nombre = 'Alfombra';

do $$ begin
  assert (select organismo from public.bienes where numero = 'A00000016812') = 'CA',
    'el organismo se deduce de la letra, no del cliente';
  assert (select count(*) from public.movimientos m join public.bienes b on b.id = m.bien_id
          where b.numero = 'A00000016812' and m.tipo = 'alta') = 1, 'el alta queda en el historial';
  assert (select busqueda like '%despacho 214%' from public.bienes where numero = 'A00000016812'), 'búsqueda generada';
end $$;

do $$ begin
  begin
    insert into public.bienes (numero, organismo, categoria_id)
    select 'X00000000001', 'CA', id from public.categorias limit 1;
    raise exception 'FALLA: aceptó una letra sin organismo';
  exception when raise_exception then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  begin
    insert into public.bienes (numero, organismo, categoria_id)
    select '16812', 'CA', id from public.categorias limit 1;
    raise exception 'FALLA: aceptó un número sin formato';
  exception when check_violation or raise_exception then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
end $$;

select public.trasladar_bien(
  (select id from public.bienes where numero = 'A00000016812'),
  'Edificio José Artigas (Anexo)', '2do piso', 'Sala 5', 'Comisión de Hacienda', 'Cambio de despacho');

do $$ begin
  assert (select despacho from public.bienes where numero = 'A00000016812') = 'Sala 5', 'traslado aplicado';
  assert (select count(*) from public.movimientos where tipo = 'traslado' and nota = 'Cambio de despacho') = 1,
    'traslado con nota en el historial';
end $$;

-- Edición común que cambia la ubicación: queda como corrección, sin la nota del traslado anterior.
update public.bienes set despacho = 'Sala 6' where numero = 'A00000016812';
do $$ begin
  assert (select count(*) from public.movimientos where tipo = 'correccion' and nota = '') = 1, 'corrección registrada';
end $$;

do $$ begin
  begin
    insert into public.movimientos (bien_id, tipo) select id, 'alta' from public.bienes limit 1;
    raise exception 'FALLA: el editor pudo escribir el historial a mano';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.categorias (nombre) values ('Silla');
    raise exception 'FALLA: el editor pudo crear categorías';
  exception when insufficient_privilege then null;
  end;
end $$;

delete from public.bienes where numero = 'A00000016812';
do $$ begin
  assert (select count(*) from public.bienes) = 1, 'el editor no puede borrar bienes';
end $$;

insert into storage.objects (bucket_id, name) values ('fotos', 'x/1.webp');

do $$ begin
  begin
    perform * from public.listar_usuarios();
    raise exception 'FALLA: el editor pudo listar usuarios';
  exception when raise_exception then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
end $$;

-- ---------- consulta ----------
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false); end $$;
do $$ begin
  assert (select count(*) from public.bienes) = 1, 'consulta puede leer';
  assert (select count(*) from public.movimientos) = 3, 'consulta ve el historial';
  begin
    update public.bienes set despacho = 'hack';
    assert (select despacho from public.bienes limit 1) = 'Sala 6', 'consulta no puede editar';
  end;
  begin
    perform public.trasladar_bien((select id from public.bienes limit 1), '', '', 'hack', '', '');
    raise exception 'FALLA: consulta pudo trasladar';
  exception when raise_exception then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  begin
    insert into storage.objects (bucket_id, name) values ('fotos', 'x/2.webp');
    raise exception 'FALLA: consulta pudo subir fotos';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------- usuario nuevo (inactivo) ----------
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false); end $$;
do $$ begin
  assert (select count(*) from public.bienes) = 0, 'inactivo no ve bienes';
  assert (select count(*) from public.perfiles) = 1, 'inactivo solo ve su propio perfil';
  assert (select count(*) from storage.objects) = 0, 'inactivo no ve fotos';
end $$;

-- ---------- anónimo ----------
reset role;
set role anon;
do $$ begin perform set_config('request.jwt.claim.sub', '', false); end $$;
do $$ begin
  begin
    perform count(*) from public.bienes;
    raise exception 'FALLA: anónimo pudo consultar bienes';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------- admin ----------
reset role;
set role authenticated;
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false); end $$;
do $$ begin
  assert (select count(*) from public.listar_usuarios()) = 4, 'admin lista usuarios con email';
  begin
    update public.perfiles set rol = 'editor' where id = '00000000-0000-0000-0000-0000000000a1';
    raise exception 'FALLA: el admin se pudo quitar el rol';
  exception when raise_exception then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
end $$;
update public.perfiles set activo = true, rol = 'editor' where id = '00000000-0000-0000-0000-0000000000f1';
insert into public.categorias (nombre, campos) values ('Silla', '[{"clave":"modelo","etiqueta":"Modelo","tipo":"texto"}]');
delete from public.bienes where numero = 'A00000016812';
do $$ begin
  assert (select count(*) from public.perfiles where activo) = 4, 'admin habilita usuarios';
  assert (select count(*) from public.categorias) = 2, 'admin crea categorías';
  assert (select count(*) from public.bienes) = 0, 'admin borra bienes';
  assert (select count(*) from public.movimientos) = 0, 'el historial se borra con el bien';
end $$;

reset role;
select 'RLS OK' as resultado;
