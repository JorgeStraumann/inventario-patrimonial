-- Datos con la estructura de la primera versión (ubicación en texto), para probar que la
-- migración siguiente los convierte sin perder nada.
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@test.uy', '{"nombre":"Admin"}'),
  ('00000000-0000-0000-0000-0000000000e1', 'editor@test.uy', '{"nombre":"Editor"}'),
  ('00000000-0000-0000-0000-0000000000c1', 'consulta@test.uy', '{}'),
  ('00000000-0000-0000-0000-0000000000f1', 'nuevo@test.uy', '{}');

update public.perfiles set rol = 'admin', activo = true where id = '00000000-0000-0000-0000-0000000000a1';
update public.perfiles set rol = 'editor', activo = true where id = '00000000-0000-0000-0000-0000000000e1';
update public.perfiles set rol = 'consulta', activo = true where id = '00000000-0000-0000-0000-0000000000c1';

set role authenticated;
do $$ begin perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false); end $$;
insert into public.bienes (numero, organismo, categoria_id, descripcion, edificio, piso, despacho)
select 'A00000016812', 'CA', id, 'Alfombra bordó', 'Palacio Legislativo', '1er piso', 'Sala 3'
from public.categorias where nombre = 'Alfombra';
select public.trasladar_bien((select id from public.bienes where numero = 'A00000016812'),
  'Palacio Legislativo', '2do piso', 'Despacho 214', 'Comisión de Hacienda', 'Cambio de despacho');
reset role;
