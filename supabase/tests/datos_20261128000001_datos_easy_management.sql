-- Un bien importado con el código de ubicación del primer reporte ("03"), para probar que la
-- migración siguiente lo convierte en la situación "NO SE ENCONTRO EN EL LUGAR".
insert into public.bienes (numero, organismo, categoria_id, descripcion, origen)
select 'S000000000004942', 'CS', id, 'Silla de madera', '{"codigo_ubicacion": "03"}'::jsonb
from public.categorias where nombre = 'Alfombra';
