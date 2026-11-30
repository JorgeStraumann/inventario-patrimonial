-- Importación más rápida: en Supabase la API corta cada consulta a los 8 segundos y una tanda de
-- 200 filas llegaba a ese límite. Cambios:
--  * la función corre con los permisos de su dueño (security definer) después de verificar UNA vez que
--    quien llama es administrador: así no se evalúan las políticas RLS en cada consulta interna;
--  * categorías y ubicaciones ya resueltas se recuerdan durante la tanda en lugar de buscarlas fila por fila.
-- auth.uid() sigue siendo quien importa (lo usan los triggers de auditoría e historial).

create or replace function public.importar_bienes(p_filas jsonb, p_modo text default 'nuevos')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  f jsonb;
  b public.bienes%rowtype;
  v_num text;
  v_org text;
  v_tipo text;
  v_tipo_cod text;
  v_clave_cat text;
  v_cat uuid;
  v_dep text;
  v_suc text;
  v_ubi uuid;
  v_desc text;
  v_marca text;
  v_modelo text;
  v_serie text;
  v_unidad text;
  v_detalle text;
  v_origen jsonb;
  v_viejo jsonb;
  v_mezcla jsonb;
  v_codigo_viejo text;
  v_detalle_final text;
  v_cache_cat jsonb := '{}'::jsonb;
  v_cache_ubi jsonb := '{}'::jsonb;
  v_cache_org jsonb := '{}'::jsonb;
  v_ins integer := 0;
  v_act integer := 0;
  v_omit integer := 0;
  v_err jsonb := '[]'::jsonb;
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador puede importar.';
  end if;
  if p_modo not in ('nuevos', 'completar', 'actualizar') then
    raise exception 'Modo de importación desconocido: %', p_modo;
  end if;
  if jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) > 1000 then
    raise exception 'Se esperaba una lista de hasta 1000 filas.';
  end if;
  select coalesce(jsonb_object_agg(o.prefijo, o.codigo), '{}'::jsonb) into v_cache_org from public.organismos o;
  perform set_config('inventario.tipo_movimiento', 'importacion', true);
  perform set_config('inventario.nota_movimiento', 'Importado del sistema anterior', true);

  for f in select value from jsonb_array_elements(p_filas) loop
    begin
      v_num := upper(regexp_replace(coalesce(f ->> 'numero', ''), '\s', '', 'g'));
      if v_num !~ '^[A-Z]{1,3}[0-9]{4,16}$' then
        v_err := v_err || jsonb_build_object('fila', f -> 'fila', 'numero', f ->> 'numero', 'motivo', 'Número con formato inválido');
        continue;
      end if;
      v_org := v_cache_org ->> substring(v_num from '^[A-Z]+');
      if v_org is null then
        v_err := v_err || jsonb_build_object('fila', f -> 'fila', 'numero', v_num, 'motivo', 'Prefijo desconocido');
        continue;
      end if;

      -- Categoría: por código del sistema anterior, si no por nombre (singular o plural), si no se crea.
      v_tipo := left(trim(coalesce(nullif(f ->> 'tipo', ''), 'Sin categoría')), 60);
      v_tipo_cod := nullif(trim(coalesce(f ->> 'tipo_codigo', '')), '');
      v_clave_cat := coalesce(v_tipo_cod, '') || '|' || lower(regexp_replace(v_tipo, 'e?s$', ''));
      v_cat := (v_cache_cat ->> v_clave_cat)::uuid;
      if v_cat is null then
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
        v_cache_cat := v_cache_cat || jsonb_build_object(v_clave_cat, v_cat);
      end if;

      -- Ubicación: por nombre; se crea si no existe. La sucursal completa su edificio si no lo tiene.
      v_dep := left(trim(coalesce(f ->> 'ubicacion', '')), 150);
      v_suc := left(trim(coalesce(f ->> 'sucursal', '')), 80);
      v_ubi := null;
      if v_dep <> '' and v_dep !~* 'sin dep[oó]sito' then
        v_ubi := (v_cache_ubi ->> lower(v_dep))::uuid;
        if v_ubi is null then
          select u.id into v_ubi from public.ubicaciones u where lower(u.nombre) = lower(v_dep);
          if v_ubi is null then
            insert into public.ubicaciones (nombre, edificio, virtual) values (v_dep, v_suc, v_dep ~* 'nube') returning id into v_ubi;
          elsif v_suc <> '' then
            update public.ubicaciones set edificio = v_suc where id = v_ubi and edificio = '';
          end if;
          v_cache_ubi := v_cache_ubi || jsonb_build_object(lower(v_dep), v_ubi);
        end if;
      end if;

      v_desc := left(trim(coalesce(f ->> 'descripcion', '')), 500);
      v_marca := left(trim(coalesce(f ->> 'marca', '')), 120);
      v_modelo := left(trim(coalesce(f ->> 'modelo', '')), 120);
      v_serie := left(trim(coalesce(f ->> 'serie', '')), 120);
      v_unidad := left(upper(trim(coalesce(f ->> 'unidad_ejecutora', ''))), 10);
      v_detalle := left(trim(coalesce(f ->> 'detalle_ubicacion', '')), 150);
      -- Solo objetos: un "origen": null del archivo no debe guardarse como JSON null.
      v_origen := case when jsonb_typeof(f -> 'origen') = 'object' then f -> 'origen' end;

      select * into b from public.bienes x where x.numero = v_num;
      if not found then
        insert into public.bienes (numero, organismo, categoria_id, descripcion, marca, modelo, serie, ubicacion_id,
                                   unidad_ejecutora, detalle_ubicacion, origen)
        values (v_num, v_org, v_cat, v_desc, v_marca, v_modelo, v_serie, v_ubi, v_unidad, v_detalle, v_origen);
        v_ins := v_ins + 1;
      elsif p_modo = 'actualizar' then
        update public.bienes
           set categoria_id = v_cat, descripcion = v_desc, marca = v_marca, modelo = v_modelo, serie = v_serie,
               ubicacion_id = coalesce(v_ubi, ubicacion_id),
               unidad_ejecutora = coalesce(nullif(v_unidad, ''), unidad_ejecutora),
               detalle_ubicacion = v_detalle,
               origen = nullif(case when jsonb_typeof(origen) = 'object' then origen else '{}'::jsonb end
                               || coalesce(v_origen, '{}'::jsonb), '{}'::jsonb)
         where id = b.id;
        v_act := v_act + 1;
      elsif p_modo = 'completar' then
        v_viejo := case when jsonb_typeof(b.origen) = 'object' then b.origen else '{}'::jsonb end;
        -- Lo ya guardado tiene prioridad (conserva el código original); solo se suman datos nuevos (ej. "imagen").
        v_mezcla := coalesce(v_origen, '{}'::jsonb) || v_viejo;
        -- La situación se completa si está vacía o si quedó como código sin nombre (RED, 04...).
        v_codigo_viejo := upper(trim(coalesce(v_viejo ->> 'codigo_ubicacion', '')));
        v_detalle_final := case
          when v_detalle <> '' and (b.detalle_ubicacion = '' or b.detalle_ubicacion = v_codigo_viejo) then v_detalle
          else b.detalle_ubicacion end;
        if (b.descripcion = '' and v_desc <> '') or (b.marca = '' and v_marca <> '') or (b.modelo = '' and v_modelo <> '')
           or (b.serie = '' and v_serie <> '') or v_detalle_final <> b.detalle_ubicacion
           or (b.ubicacion_id is null and v_ubi is not null)
           or (v_unidad <> '' and v_unidad <> b.unidad_ejecutora)
           or v_mezcla <> v_viejo then
          update public.bienes
             set descripcion = case when descripcion = '' then v_desc else descripcion end,
                 marca = case when marca = '' then v_marca else marca end,
                 modelo = case when modelo = '' then v_modelo else modelo end,
                 serie = case when serie = '' then v_serie else serie end,
                 detalle_ubicacion = v_detalle_final,
                 ubicacion_id = coalesce(ubicacion_id, v_ubi),
                 unidad_ejecutora = coalesce(nullif(v_unidad, ''), unidad_ejecutora),
                 origen = nullif(v_mezcla, '{}'::jsonb)
           where id = b.id;
          v_act := v_act + 1;
        else
          v_omit := v_omit + 1;
        end if;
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

revoke execute on function public.importar_bienes(jsonb, text) from anon, public;
grant execute on function public.importar_bienes(jsonb, text) to authenticated;
