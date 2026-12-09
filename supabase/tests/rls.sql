-- Pruebas de RLS, triggers, conversión de datos e importación. Cada bloque falla con una excepción
-- si algo no se cumple. Los usuarios y el primer bien los crea datos_20261127000001_esquema_inicial.sql.
\set ON_ERROR_STOP on

-- ---------- migración 3: unidad ejecutora y situación ----------
do $$ begin
  assert (select detalle_ubicacion from public.bienes where numero = 'S000000000004942') = 'NO SE ENCONTRO EN EL LUGAR',
    'el código 03 pasa a la situación con nombre';
  assert (select unidad_ejecutora from public.bienes where numero = 'S000000000004942') = 'CSS', 'unidad por prefijo S';
  assert (select unidad_ejecutora from public.bienes where numero = 'A00000016812') = 'CA', 'unidad por prefijo A';
  assert (select busqueda like '%no se encontro%' from public.bienes where numero = 'S000000000004942'), 'la situación entra en la búsqueda';
end $$;
delete from public.bienes where numero = 'S000000000004942';

-- ---------- conversión de los datos de la primera versión ----------
do $$ begin
  assert (select count(*) from public.perfiles where not activo) = 1, 'el usuario nuevo sigue inactivo';
  assert (select u.nombre from public.bienes b join public.ubicaciones u on u.id = b.ubicacion_id
          where b.numero = 'A00000016812') = 'Despacho 214', 'la ubicación en texto pasó a la lista';
  assert (select count(*) from public.ubicaciones where nombre in ('Despacho 214', 'NUBE INVENTARIOS')) = 2, 'ubicaciones creadas';
  assert (select virtual from public.ubicaciones where nombre = 'NUBE INVENTARIOS'), 'la nube es virtual';
  assert (select count(*) from public.movimientos) = 2, 'el historial se conserva';
  assert (select ubicacion_nombre from public.movimientos where tipo = 'alta') = 'Sala 3 · 1er piso · Palacio Legislativo',
    'el historial guarda el nombre de la ubicación anterior';
  assert (select actualizado_por from public.bienes where numero = 'A00000016812') = '00000000-0000-0000-0000-0000000000e1',
    'la conversión no pisa la auditoría';
  assert (select clave from public.bienes where numero = 'A00000016812') = 'A16812', 'clave de búsqueda';
  assert (select count(*) from public.organismos) = 4, 'organismos + serie PA';
end $$;

-- ---------- editor ----------
set role authenticated;
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false); end $$;

insert into public.ubicaciones (nombre, piso) values ('137 PRESIDENCIA CCRR', '1er piso');

insert into public.bienes (numero, organismo, categoria_id, descripcion, marca, serie, ubicacion_id)
select 'S000000000005401', 'CA', c.id, 'Escritorio 8 cajones', 'GHM', 'X-1', u.id
from public.categorias c, public.ubicaciones u where c.nombre = 'Alfombra' and u.nombre = '137 PRESIDENCIA CCRR';

insert into public.bienes (numero, organismo, categoria_id, descripcion)
select 'PA0000001046', 'CA', id, 'La leyenda 1.69 x 0.98' from public.categorias where nombre = 'Alfombra';

do $$ begin
  assert (select organismo from public.bienes where numero = 'S000000000005401') = 'CS', 'organismo por prefijo, no del cliente';
  assert (select organismo from public.bienes where numero = 'PA0000001046') = 'PA', 'serie PA';
  assert (select clave from public.bienes where numero = 'S000000000005401') = 'S5401', 'clave sin ceros';
  assert (select busqueda like '%ghm%' from public.bienes where numero = 'S000000000005401'), 'la marca entra en la búsqueda';
  assert (select count(*) from public.marcas_usadas where marca = 'GHM') = 1, 'marcas usadas para sugerir';
end $$;

do $$ begin
  begin
    insert into public.bienes (numero, organismo, categoria_id)
    select 'X00000000001', 'CA', id from public.categorias limit 1;
    raise exception 'FALLA: aceptó un prefijo sin organismo';
  exception when raise_exception then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  begin
    insert into public.bienes (numero, organismo, categoria_id)
    select '3634', 'CA', id from public.categorias limit 1;
    raise exception 'FALLA: aceptó un número sin prefijo';
  exception when check_violation or raise_exception then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
end $$;

select public.trasladar_bien(
  (select id from public.bienes where numero = 'A00000016812'),
  (select id from public.ubicaciones where nombre = '137 PRESIDENCIA CCRR'),
  'Presidencia', 'Mudanza');

do $$ begin
  assert (select u.nombre from public.bienes b join public.ubicaciones u on u.id = b.ubicacion_id
          where b.numero = 'A00000016812') = '137 PRESIDENCIA CCRR', 'traslado aplicado';
  assert (select count(*) from public.movimientos where tipo = 'traslado' and nota = 'Mudanza'
          and ubicacion_nombre = '137 PRESIDENCIA CCRR') = 1, 'traslado con nota y nombre de ubicación';
end $$;

-- Edición común que cambia la ubicación: corrección sin nota.
update public.bienes set ubicacion_id = (select id from public.ubicaciones where nombre = 'NUBE INVENTARIOS')
 where numero = 'A00000016812';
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
  begin
    perform public.importar_bienes('[]'::jsonb);
    raise exception 'FALLA: el editor pudo importar';
  exception when raise_exception then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
end $$;

delete from public.bienes where numero = 'A00000016812';
do $$ begin
  assert (select count(*) from public.bienes) = 3, 'el editor no puede borrar bienes';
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
  assert (select count(*) from public.bienes) = 3, 'consulta puede leer';
  assert (select count(*) from public.ubicaciones) >= 3, 'consulta ve las ubicaciones';
  update public.bienes set responsable = 'hack';
  assert (select count(*) from public.bienes where responsable = 'hack') = 0, 'consulta no puede editar';
  begin
    insert into public.ubicaciones (nombre) values ('hack');
    raise exception 'FALLA: consulta pudo crear ubicaciones';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.trasladar_bien((select id from public.bienes limit 1), (select id from public.ubicaciones limit 1), '', '');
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
  assert (select count(*) from public.ubicaciones) = 0, 'inactivo no ve ubicaciones';
  assert (select count(*) from public.perfiles) = 1, 'inactivo solo ve su propio perfil';
  assert (select count(*) from public.marcas_usadas) = 0, 'la vista de marcas respeta el RLS';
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
  begin
    perform count(*) from public.ubicaciones;
    raise exception 'FALLA: anónimo pudo consultar ubicaciones';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------- admin: importación ----------
reset role;
set role authenticated;
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false); end $$;

do $$
declare r jsonb;
begin
  r := public.importar_bienes('[
    {"fila": 8,  "numero": "A000000000009330", "tipo": "Extintores", "tipo_codigo": "4", "descripcion": "Polvo todo tipo de fuego", "ubicacion": "-SIN DEPOSITO ASIGNADO-", "origen": {"codigo_ubicacion": "03"}},
    {"fila": 9,  "numero": "R00000006529", "tipo": "Monitor", "tipo_codigo": "86", "marca": "VIEWSONIC", "serie": "ABC123", "ubicacion": "DEPOSITO DE INFORMATICA -1/29"},
    {"fila": 10, "numero": "PA0000001128", "tipo": "Arte", "tipo_codigo": "127", "descripcion": "Blandengues", "marca": "Legarra Emilio", "ubicacion": "NUBE INVENTARIOS"},
    {"fila": 11, "numero": "A00000000001", "tipo": "Alfombras", "tipo_codigo": "77", "ubicacion": "137 presidencia ccrr"},
    {"fila": 12, "numero": "S000000000005401", "tipo": "Escritorio", "tipo_codigo": "87"},
    {"fila": 13, "numero": "3634", "tipo": "Monitor", "tipo_codigo": "86"},
    {"fila": 14, "numero": "X00000000001", "tipo": "Monitor", "tipo_codigo": "86"}
  ]'::jsonb);
  assert (r ->> 'insertados')::int = 4, 'importó 4: ' || r::text;
  assert (r ->> 'omitidos')::int = 1, 'el que ya existía se omite: ' || r::text;
  assert jsonb_array_length(r -> 'errores') = 2, 'dos filas con error: ' || r::text;
  assert (select organismo from public.bienes where numero = 'PA0000001128') = 'PA', 'arte en serie PA';
  assert (select u.virtual from public.bienes b join public.ubicaciones u on u.id = b.ubicacion_id where b.numero = 'PA0000001128'),
    'quedó en la nube';
  assert (select ubicacion_id is null from public.bienes where numero = 'A000000000009330'), 'sin depósito asignado = sin ubicación';
  assert (select origen ->> 'codigo_ubicacion' from public.bienes where numero = 'A000000000009330') = '03', 'se guarda el dato anterior';
  assert (select c.nombre from public.bienes b join public.categorias c on c.id = b.categoria_id where b.numero = 'A00000000001') = 'Alfombra',
    'Alfombras se reconoce como la categoría Alfombra';
  assert (select codigo_externo from public.categorias where nombre = 'Alfombra') = '77', 'guarda el código del tipo';
  assert (select count(*) from public.ubicaciones where lower(nombre) = '137 presidencia ccrr') = 1, 'no duplica ubicaciones por mayúsculas';
  assert (select count(*) from public.movimientos where tipo = 'importacion') = 4, 'el historial marca la importación';
  assert (select marca from public.bienes where numero = 'S000000000005401') = 'GHM', 'sin actualizar, no toca lo existente';

  -- Segunda pasada con actualización: actualiza y no duplica.
  r := public.importar_bienes('[{"fila": 9, "numero": "R00000006529", "tipo": "Monitor", "tipo_codigo": "86", "marca": "AOC", "ubicacion": "DEPOSITO DE INFORMATICA -1/29"}]'::jsonb, 'actualizar');
  assert (r ->> 'actualizados')::int = 1, 'actualiza: ' || r::text;
  assert (select marca from public.bienes where numero = 'R00000006529') = 'AOC', 'dato actualizado';
  assert (select count(*) from public.bienes where numero = 'R00000006529') = 1, 'sin duplicar';

  -- Modo completar (reporte por unidad ejecutora): agrega lo nuevo, completa lo vacío, no mueve nada.
  r := public.importar_bienes('[
    {"fila": 20, "numero": "R00000006529", "tipo": "Monitor", "modelo": "VX2", "serie": "OTRA", "marca": "NO PISAR",
     "ubicacion": "NUBE INVENTARIOS", "sucursal": "Palacio Legislativo", "unidad_ejecutora": "crr",
     "detalle_ubicacion": "NO SE ENCONTRO EN EL LUGAR", "origen": {"imagen": "SI"}},
    {"fila": 21, "numero": "S000000000005564", "tipo": "Escritorio", "tipo_codigo": "87", "ubicacion": "S82 SAS",
     "sucursal": "Palacio Legislativo", "unidad_ejecutora": "CRR"}
  ]'::jsonb, 'completar');
  assert (r ->> 'insertados')::int = 1 and (r ->> 'actualizados')::int = 1, 'completar: ' || r::text;
  assert (select modelo from public.bienes where numero = 'R00000006529') = 'VX2', 'completa el modelo vacío';
  assert (select marca from public.bienes where numero = 'R00000006529') = 'AOC', 'no pisa la marca cargada';
  assert (select u.nombre from public.bienes b join public.ubicaciones u on u.id = b.ubicacion_id where b.numero = 'R00000006529')
    = 'DEPOSITO DE INFORMATICA -1/29', 'completar nunca mueve un bien';
  assert (select detalle_ubicacion from public.bienes where numero = 'R00000006529') = 'NO SE ENCONTRO EN EL LUGAR', 'situación';
  assert (select origen ->> 'imagen' from public.bienes where numero = 'R00000006529') = 'SI', 'suma datos de origen';
  assert (select organismo || '/' || unidad_ejecutora from public.bienes where numero = 'S000000000005564') = 'CS/CRR',
    'la unidad ejecutora del archivo puede no coincidir con el prefijo';
  assert (select edificio from public.ubicaciones where nombre = 'S82 SAS') = 'Palacio Legislativo', 'sucursal como edificio';

  r := public.importar_bienes('[{"fila": 21, "numero": "S000000000005564", "tipo": "Escritorio", "ubicacion": "S82 SAS", "unidad_ejecutora": "CRR", "origen": null}]'::jsonb, 'completar');
  assert (r ->> 'omitidos')::int = 1, 'repetir completar no cambia nada: ' || r::text;
  assert (select origen is null from public.bienes where numero = 'S000000000005564'), 'origen null no se guarda como JSON null';

  -- Un código sin nombre conocido (RED) se reemplaza por el nombre que trae el reporte por unidad,
  -- y se conserva el código original.
  r := public.importar_bienes('[{"fila": 30, "numero": "A00000012345", "tipo": "Monitor", "ubicacion": "NUBE INVENTARIOS",
    "detalle_ubicacion": "RED", "origen": {"codigo_ubicacion": "RED"}}]'::jsonb, 'nuevos');
  r := public.importar_bienes('[{"fila": 31, "numero": "A00000012345", "tipo": "Monitor", "ubicacion": "NUBE INVENTARIOS",
    "detalle_ubicacion": "REDES ELECTRICAS", "unidad_ejecutora": "CA",
    "origen": {"codigo_ubicacion": "REDES ELECTRICAS", "imagen": "SI"}}]'::jsonb, 'completar');
  assert (select detalle_ubicacion from public.bienes where numero = 'A00000012345') = 'REDES ELECTRICAS', 'código reemplazado por nombre';
  assert (select origen from public.bienes where numero = 'A00000012345') = '{"codigo_ubicacion": "RED", "imagen": "SI"}'::jsonb,
    'conserva el código y suma la foto';
end $$;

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
delete from public.bienes where numero = 'S000000000005401';
do $$ begin
  assert (select count(*) from public.perfiles where activo) = 4, 'admin habilita usuarios';
  assert (select count(*) from public.bienes where numero = 'S000000000005401') = 0, 'admin borra bienes';
end $$;

-- ---------- reportes y controles (como admin) ----------
insert into public.ubicaciones (nombre) values ('SALA CONTROL');
insert into public.bienes (numero, organismo, categoria_id, ubicacion_id, detalle_ubicacion)
select n, 'CA', c.id, u.id, d
  from (values ('A00000090001', ''), ('A00000090002', ''), ('A00000090003', 'NO SE ENCONTRO EN EL LUGAR')) v(n, d),
       public.categorias c, public.ubicaciones u
 where c.nombre = 'Alfombra' and u.nombre = 'SALA CONTROL';
insert into public.bienes (numero, organismo, categoria_id, ubicacion_id)
select 'A00000090009', 'CA', c.id, u.id from public.categorias c, public.ubicaciones u
 where c.nombre = 'Alfombra' and u.nombre = 'NUBE INVENTARIOS';

do $$
declare
  v_control uuid;
  r jsonb;
begin
  assert exists (select 1 from public.ubicaciones_sin_control(12) where nombre = 'SALA CONTROL'), 'sin control todavía';
  assert (select cantidad from public.reporte_agrupado('ubicacion', '{}') where etiqueta = 'SALA CONTROL') = 3, 'reporte por ubicación';
  assert (select sum(cantidad) from public.reporte_agrupado('categoria', '{"organismo": "CA"}')) =
         (select count(*) from public.bienes where organismo = 'CA'), 'reporte por categoría con filtro';
  assert (select sum(cantidad) from public.reporte_agrupado('organismo', '{"ubicacion": "pendientes"}')) =
         (select count(*) from public.bienes b left join public.ubicaciones u on u.id = b.ubicacion_id
           where b.ubicacion_id is null or u.virtual), 'reporte de sin ubicar';
  update public.ubicaciones set edificio = 'Anexo Palacio Legislativo' where nombre = 'SALA CONTROL';
  assert (select sum(cantidad) from public.reporte_agrupado('ubicacion', '{"edificio": "Anexo Palacio Legislativo"}')) = 3, 'filtro por edificio';
  assert not exists (select 1 from public.reporte_agrupado('ubicacion', '{"edificio": "__sin__"}') where etiqueta = 'SALA CONTROL'),
    'sin edificio excluye las que tienen';
  assert (select count(*) from public.reporte_agrupado('mes', jsonb_build_object('desde', current_date::text, 'hasta', current_date::text))) >= 1,
    'reporte por mes de registro';
  assert (select count(*) from public.reporte_movimientos(current_date - 1, current_date)) > 0, 'reporte de movimientos';

  v_control := public.iniciar_control((select id from public.ubicaciones where nombre = 'SALA CONTROL'));
  assert (select esperados from public.controles where id = v_control) = 3, 'esperados al iniciar';
  insert into public.control_items (control_id, numero, bien_id, resultado)
  select v_control, numero, id, 'encontrado' from public.bienes where numero in ('A00000090001', 'A00000090003');
  insert into public.control_items (control_id, numero, bien_id, resultado)
  select v_control, numero, id, 'sobrante' from public.bienes where numero = 'A00000090009';
  insert into public.control_items (control_id, numero, resultado) values (v_control, 'A00000099999', 'no_registrado');
  update public.control_items set manual = true where control_id = v_control and numero = 'A00000090003';
  assert (select manual from public.control_items where control_id = v_control and numero = 'A00000090003'), 'marcado a mano';

  r := public.cerrar_control(v_control);
  assert (r ->> 'encontrados')::int = 2 and (r ->> 'faltantes')::int = 1 and (r ->> 'sobrantes')::int = 1
     and (r ->> 'no_registrados')::int = 1, 'conteos al cerrar: ' || r::text;
  assert (r ->> 'nro')::int >= 1, 'el inventario tiene número';
  -- rojo → nube, marcado y con nota
  assert (select u.nombre from public.bienes b join public.ubicaciones u on u.id = b.ubicacion_id where b.numero = 'A00000090002')
    = 'NUBE INVENTARIOS', 'faltante enviado a la nube';
  assert (select detalle_ubicacion from public.bienes where numero = 'A00000090002') = 'NO SE ENCONTRO EN EL LUGAR', 'faltante marcado';
  assert exists (select 1 from public.movimientos m join public.bienes b on b.id = m.bien_id
                  where b.numero = 'A00000090002' and m.nota = 'Inventario N° ' || (r ->> 'nro') || ': no se encontró en SALA CONTROL'),
    'nota del faltante';
  -- amarillo → a la oficina
  assert (select u.nombre from public.bienes b join public.ubicaciones u on u.id = b.ubicacion_id where b.numero = 'A00000090009')
    = 'SALA CONTROL', 'el de otra ubicación pasa a la oficina';
  assert (select accion from public.control_items where control_id = v_control and numero = 'A00000090009') = 'trasladado', 'acción registrada';
  assert (select accion from public.control_items where control_id = v_control and numero = 'A00000090002') = 'enviado_a_nube', 'acción registrada';
  -- verde: se le quita la marca
  assert (select detalle_ubicacion from public.bienes where numero = 'A00000090003') = '', 'encontrado desmarcado';
  assert not exists (select 1 from public.ubicaciones_sin_control(12) where nombre = 'SALA CONTROL'), 'ya controlada';
  begin
    insert into public.control_items (control_id, numero, resultado) values (v_control, 'A00000099998', 'no_registrado');
    raise exception 'FALLA: se pudo escanear en un control cerrado';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------- sincronización con Easy Management ----------
do $$
declare r jsonb;
begin
  insert into public.ubicaciones (nombre) values ('EASY D1'), ('EASY D2'), ('EASY D3'), ('APP D9');
  -- 1ª importación (bien nuevo): queda la base de lo que dice Easy
  r := public.importar_bienes('[{"fila": 1, "numero": "R00000055501", "tipo": "Monitor", "marca": "HP", "ubicacion": "EASY D1", "unidad_ejecutora": "CRR"}]'::jsonb, 'sincronizar');
  assert (r ->> 'insertados')::int = 1, 'sync inserta: ' || r::text;
  -- en la app: se traslada y se corrige la marca
  perform public.trasladar_bien((select id from public.bienes where numero = 'R00000055501'), (select id from public.ubicaciones where nombre = 'APP D9'), '', 'inventario');
  update public.bienes set marca = 'HP INC' where numero = 'R00000055501';
  -- Easy no cambió nada: se respeta la app
  r := public.importar_bienes('[{"fila": 1, "numero": "R00000055501", "tipo": "Monitor", "marca": "HP", "ubicacion": "EASY D1", "unidad_ejecutora": "CRR"}]'::jsonb, 'sincronizar');
  assert (r ->> 'omitidos')::int = 1, 'sin cambios en Easy: ' || r::text;
  assert (select u.nombre from public.bienes b join public.ubicaciones u on u.id = b.ubicacion_id where b.numero = 'R00000055501') = 'APP D9', 'respeta el traslado de la app';
  assert (select marca from public.bienes where numero = 'R00000055501') = 'HP INC', 'respeta la corrección de la app';
  -- en Easy lo mueven a D3 y cambian el modelo: se aplica
  r := public.importar_bienes('[{"fila": 1, "numero": "R00000055501", "tipo": "Monitor", "marca": "HP", "modelo": "V24", "ubicacion": "EASY D3", "unidad_ejecutora": "CRR"}]'::jsonb, 'sincronizar');
  assert (r ->> 'actualizados')::int = 1, 'cambio en Easy: ' || r::text;
  assert (select u.nombre from public.bienes b join public.ubicaciones u on u.id = b.ubicacion_id where b.numero = 'R00000055501') = 'EASY D3', 'aplica el traslado de Easy';
  assert (select modelo from public.bienes where numero = 'R00000055501') = 'V24', 'aplica el cambio de Easy';
  assert (select marca from public.bienes where numero = 'R00000055501') = 'HP INC', 'lo que Easy no cambió sigue como en la app';
  assert exists (select 1 from public.movimientos m join public.bienes b on b.id = m.bien_id
                  where b.numero = 'R00000055501' and m.tipo = 'traslado' and m.nota = 'Movido en Easy Management (sincronización)'), 'historial del traslado de Easy';
  -- un bien importado antes sin base: la 1ª sincronización no lo mueve (como completar)
  r := public.importar_bienes('[{"fila": 2, "numero": "R00000006529", "tipo": "Monitor", "ubicacion": "EASY D2"}]'::jsonb, 'sincronizar');
  assert (select u.nombre from public.bienes b join public.ubicaciones u on u.id = b.ubicacion_id where b.numero = 'R00000006529') <> 'EASY D2',
    'sin base previa no se mueve';
  assert exists (select 1 from public.easy_espejo e join public.bienes b on b.id = e.bien_id where b.numero = 'R00000006529'), 'queda la base';
end $$;

-- ---------- remitos (como admin) ----------
insert into public.ubicaciones (nombre) values ('DEPOSITO REMITO');
do $$
declare
  r jsonb;
  r2 jsonb;
begin
  r := public.emitir_remito(
    (select id from public.ubicaciones where nombre = 'DEPOSITO REMITO'),
    array(select id from public.bienes where numero in ('A00000090001', 'A00000090009')),
    current_date, 'INC-123', 'Mudanza de sala', 'Depósito central');
  assert (r ->> 'cantidad')::int = 2, 'remito con 2 bienes: ' || r::text;
  assert (select count(*) from public.bienes b join public.ubicaciones u on u.id = b.ubicacion_id
          where u.nombre = 'DEPOSITO REMITO' and b.responsable = 'Depósito central') = 2, 'bienes trasladados';
  assert (select count(*) from public.movimientos where remito_id = (r ->> 'id')::uuid and tipo = 'traslado'
          and nota = 'Remito N° ' || (r ->> 'nro') || ' — Mudanza de sala') = 2, 'historial apunta al remito';
  assert (select origen_nombre from public.remito_items i join public.bienes b on b.id = i.bien_id
          where b.numero = 'A00000090009') = 'SALA CONTROL', 'guarda el origen';
  r2 := public.emitir_remito((select id from public.ubicaciones where nombre = 'SALA CONTROL'),
    array(select id from public.bienes where numero = 'A00000090001'));
  assert (r2 ->> 'nro')::bigint = (r ->> 'nro')::bigint + 1, 'numeración correlativa';
  assert (select responsable from public.bienes where numero = 'A00000090001') = 'Depósito central',
    'sin responsable nuevo, conserva el anterior';
  begin
    perform public.emitir_remito((select id from public.ubicaciones limit 1), array[]::uuid[]);
    raise exception 'FALLA: remito vacío';
  exception when raise_exception then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  begin
    update public.remitos set incidente = 'x';
    assert (select count(*) from public.remitos where incidente = 'x') = 0, 'los remitos no se editan';
  end;
end $$;

-- ---------- cambio de número y nube (como admin) ----------
do $$
declare v text;
begin
  v := public.cambiar_numero((select id from public.bienes where numero = 'A00000090003'), 'a00000095555', 'Etiqueta rota');
  assert v = 'A00000095555', 'número nuevo normalizado';
  assert (select numeros_anteriores from public.bienes where numero = 'A00000095555') = array['A00000090003'], 'guarda el anterior';
  assert exists (select 1 from public.movimientos m join public.bienes b on b.id = m.bien_id
                  where b.numero = 'A00000095555' and m.tipo = 'renumeracion'
                    and m.nota = 'Número cambiado de A00000090003 a A00000095555 — Etiqueta rota'), 'queda en el historial';
  assert (select clave from public.bienes where numero = 'A00000095555') = 'A95555', 'la clave se recalcula';
  begin
    perform public.cambiar_numero((select id from public.bienes where numero = 'A00000095555'), 'A00000090001');
    raise exception 'FALLA: permitió un número repetido';
  exception when raise_exception then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  begin
    perform public.cambiar_numero((select id from public.bienes where numero = 'A00000095555'), 'X1234');
    raise exception 'FALLA: permitió un prefijo desconocido';
  exception when raise_exception then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  -- el faltante del inventario está en la nube: el reporte dice de dónde salió
  assert (select origen from public.reporte_nube() where numero = 'A00000090002') = 'SALA CONTROL', 'origen en el reporte de la nube';
  assert (select desde is not null from public.reporte_nube() where numero = 'A00000090002'), 'fecha de llegada a la nube';
end $$;

-- consulta: ve reportes y controles, no puede iniciar
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false); end $$;
do $$ begin
  assert (select count(*) from public.controles) = 1, 'consulta ve los controles';
  assert (select count(*) from public.remitos) = 2, 'consulta ve los remitos';
  begin
    perform public.cambiar_numero((select id from public.bienes limit 1), 'A00000077777');
    raise exception 'FALLA: consulta pudo cambiar un número';
  exception when raise_exception then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  begin
    perform public.emitir_remito((select id from public.ubicaciones limit 1), array(select id from public.bienes limit 1));
    raise exception 'FALLA: consulta pudo emitir un remito';
  exception when raise_exception then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  assert (select sum(cantidad) from public.reporte_agrupado('estado', '{}')) = (select count(*) from public.bienes), 'consulta ve reportes';
  begin
    perform public.iniciar_control((select id from public.ubicaciones limit 1));
    raise exception 'FALLA: consulta pudo iniciar un control';
  exception when raise_exception then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
end $$;

-- inactivo: reportes vacíos
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', false); end $$;
do $$ begin
  assert (select count(*) from public.reporte_agrupado('estado', '{}')) = 0, 'sin acceso no ve reportes';
  assert (select count(*) from public.controles) = 0, 'sin acceso no ve controles';
  assert (select count(*) from public.remitos) = 0, 'sin acceso no ve remitos';
end $$;

-- ---------- planos ----------
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false); end $$;
do $$
declare n integer;
begin
  n := public.importar_plano('{"clave":"anexo-1","edificio":"Anexo Palacio Legislativo","piso":"Primer piso","orden":12,
    "ancho":1950,"alto":590,"zonas":[{"codigo":"101","nombre":"Despacho 101","poligono":[[0,0],[10,0],[10,10]],"x":5,"y":5},
    {"codigo":"102","nombre":"","poligono":[[20,0],[30,0],[30,10]],"x":25,"y":5,"punto":true}]}'::jsonb);
  assert n = 2, 'importa las zonas';
  n := public.importar_plano('{"clave":"anexo-1","edificio":"Anexo Palacio Legislativo","piso":"1er piso","orden":12,
    "ancho":1950,"alto":590,"zonas":[{"codigo":"999","poligono":[[0,0],[1,0],[1,1]],"x":0,"y":0}]}'::jsonb);
  assert n = 0, 'reimportar no pisa las zonas marcadas';
  assert (select piso from public.planos where clave = 'anexo-1') = '1er piso', 'reimportar actualiza el plano';
  assert (select count(*) from public.plano_zonas) = 2, 'siguen las dos zonas';
  insert into storage.objects (bucket_id, name) values ('planos', 'anexo-1.webp');
end $$;

do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false); end $$;
do $$ begin
  update public.plano_zonas set estado = 'amarillo', nota = 'Faltan los muebles del fondo',
         ubicacion_id = (select id from public.ubicaciones where nombre = '137 PRESIDENCIA CCRR'), nombre = 'Presidencia'
   where codigo = '101';
  assert (select estado from public.plano_zonas where codigo = '101') = 'amarillo', 'el editor marca';
  assert (select actualizado_por from public.plano_zonas where codigo = '101') = '00000000-0000-0000-0000-0000000000e1', 'queda quién marcó';
  assert (select actualizado_por_nombre from public.zonas_de_plano((select id from public.planos where clave = 'anexo-1'))
           where codigo = '101') = 'Editor', 'nombre de quién marcó';
  assert (select ubicacion_nombre from public.zonas_de_plano((select id from public.planos where clave = 'anexo-1'))
           where codigo = '101') = '137 PRESIDENCIA CCRR', 'ubicación vinculada';
  begin
    update public.plano_zonas set poligono = '[[0,0],[5,0],[5,5]]' where codigo = '101';
    raise exception 'FALLA: el editor cambió el dibujo';
  exception when raise_exception then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  begin
    insert into public.plano_zonas (plano_id, poligono, x, y) select id, '[[0,0],[1,0],[1,1]]', 0, 0 from public.planos;
    raise exception 'FALLA: el editor creó una zona';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.importar_plano('{"clave":"x","edificio":"x","piso":"x","orden":0,"ancho":1,"alto":1}'::jsonb);
    raise exception 'FALLA: el editor importó un plano';
  exception when raise_exception then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  begin
    insert into storage.objects (bucket_id, name) values ('planos', 'otro.webp');
    raise exception 'FALLA: el editor subió un plano';
  exception when insufficient_privilege then null;
  end;
  assert (select count(*) from storage.objects where bucket_id = 'planos') = 1, 'el editor ve la imagen del plano';
end $$;

do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false); end $$;
do $$ begin
  update public.plano_zonas set estado = 'rojo' where codigo = '101';
  assert (select estado from public.plano_zonas where codigo = '101') = 'amarillo', 'consulta no marca';
  assert (select count(*) from public.zonas_de_plano((select id from public.planos where clave = 'anexo-1'))) = 2, 'consulta ve las zonas';
end $$;

do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', false); end $$;
do $$ begin
  assert (select count(*) from public.planos) = 0, 'sin acceso no ve planos';
  assert (select count(*) from public.plano_zonas) = 0, 'sin acceso no ve zonas';
  assert (select count(*) from storage.objects where bucket_id = 'planos') = 0, 'sin acceso no ve imágenes';
end $$;

reset role;
select 'RLS OK' as resultado;
