# Inventario Patrimonial — Parlamento del Uruguay

App web instalable para identificar los bienes del Parlamento escaneando su etiqueta
(QR + número, por ejemplo `A00000016812`, `A000000000009330` o `PA0000001046`): qué es, en qué despacho está, fotos e historial de traslados.

- **Prefijo de la etiqueta → organismo:** `A` Comisión Administrativa · `S` Cámara de Senadores · `R` Cámara de Representantes (Diputados) · `PA` Patrimonio Artístico.
- **Lectores Bluebird** (o cualquier lector en modo teclado), **cámara del celular** o número escrito a mano.
- **Categorías configurables** (Alfombra viene cargada; se agregan Sillas, Escritorios, etc. desde la app, cada una con sus datos propios).
- **Roles:** Administrador (usuarios, categorías, eliminar), Editor (cargar, editar, trasladar), Consulta (solo mirar).
- **Reportes** (Reportes): resumen por ubicación, categoría, sucursal, unidad ejecutora, organismo, estado, situación o
  mes de registro, con filtros; movimientos entre fechas; planilla imprimible por ubicación; controles realizados y
  ubicaciones sin controlar. Todo se exporta a CSV y se imprime o guarda como PDF.
- **Remitos** (Remitos): se elige el destino, se escanean los bienes que se llevan y se emite; todos quedan trasladados,
  el historial de cada uno apunta al remito y el remito se imprime con firmas de entrega y recepción.
- **Inventarios**: se abre el inventario de una oficina y se escanea lo que hay. Verde = leído y es de acá; amarillo =
  está acá pero es de otro lugar; rojo = era de acá y no apareció. Al cerrar, los amarillos pasan a la oficina y los
  rojos van a NUBE INVENTARIOS marcados "NO SE ENCONTRO EN EL LUGAR". Cada inventario queda numerado.
- **Planos** (Planos): las plantas del Palacio y del Anexo con cada despacho delineado. Se toca un despacho y se marca
  verde (inventario realizado), amarillo (empezado, sin terminar), rojo (sin hacer) o gris (no aplica), con notas.
  Si se vincula a su ubicación de la lista, el color sale solo de sus inventarios y desde ahí se ven sus bienes, se
  empieza el inventario o se baja la planilla en PDF. Cada piso muestra su avance.
- **Actualizar características**: escanear y cambiar rápido observaciones, sol. de gasto, unidad ejecutora o estado.
- **Inventario sin señal**: las lecturas se guardan en el aparato y se suben solas cuando vuelve la conexión.
- **Cambiar número** de un bien (etiqueta rota o repetida) conservando historial y fotos; el número viejo se sigue encontrando.
- **Buscar por serie o descripción** desde Buscar, y **trasladar varios** seleccionándolos en el Listado.
- Exportación a planilla CSV para Excel.

Stack: React + TypeScript (Vite) · Supabase (Postgres, Auth, Storage, RLS) · Netlify.

## Puesta en marcha

### 1. Base de datos (Supabase)

1. En el proyecto de Supabase, abrí **SQL Editor → New query**, pegá el contenido de
   `supabase/migrations/20261127000001_esquema_inicial.sql` y tocá **Run**.
   (Con la CLI: `npx supabase link --project-ref <ref>` y `npx supabase db push`.)
2. **Authentication → Sign In / Providers:** en la sección **User Signups**, apagá **Allow new users to sign up**.
   Ojo: el proveedor **Email** (más abajo, en *Auth Providers*) tiene que quedar **encendido**; si se apaga,
   nadie puede entrar ("Email logins are disabled").
   Las cuentas las crea un administrador. Aunque alguien se registrara, su cuenta queda inactiva y no ve nada.
3. Creá tu usuario: **Authentication → Users → Add user → Create new user** (email, contraseña, marcá *Auto Confirm User*).
4. Hacete administrador en el **SQL Editor** (cambiá el email):

   ```sql
   update public.perfiles
      set rol = 'admin', activo = true, nombre = 'Tu nombre'
    where id = (select id from auth.users where email = 'tu-email@ejemplo.com');
   ```

### 1b. Actualizaciones de la base

Cada archivo nuevo en `supabase/migrations/` se aplica **una sola vez y en orden** (por fecha en el nombre), igual que
el primero: **SQL Editor → New query → pegar → Run**. Si ya corriste uno, no lo vuelvas a correr.

| Migración | Qué hace |
|---|---|
| `20261127000001_esquema_inicial.sql` | Tablas, roles, fotos, historial |
| `20261128000001_datos_easy_management.sql` | Formatos de número del sistema anterior (11 y 15 dígitos, PA), marca/modelo/serie, lista de ubicaciones, importador |
| `20261129000001_unidad_ejecutora_y_situacion.sql` | Unidad ejecutora propia, situación ("No se encontró en el lugar"...), sucursal, importador con modo "completar" |
| `20261130000001_importacion_rapida.sql` | Importación hasta 25 veces más rápida (no corta por el límite de 8 s de la API) |
| `20261201000001_reportes_y_controles.sql` | Reportes (resumen agrupado, movimientos), controles de inventario por ubicación y permisos más rápidos |
| `20261202000001_remitos.sql` | Remitos: traslado de varios bienes juntos con número correlativo, incidente y observaciones |
| `20261203000001_inventario_como_easy.sql` | Inventarios numerados; al cerrar, amarillos pasan a la oficina y rojos a NUBE INVENTARIOS |
| `20261204000001_filtro_edificio.sql` | Filtro por edificio (Palacio, Anexo...) en el reporte agrupado |
| `20261205000001_marcado_manual.sql` | Inventario: marcar un bien como encontrado a mano (queda registrado) |
| `20261206000001_renumerar_y_nube.sql` | Cambiar el número de un bien (re-etiquetado) y reporte de la Nube |
| `20261207000001_sincronizar_easy.sql` | Modo "sincronizar" con Easy Management (aplica lo que cambió allá y respeta lo hecho en la app) |

### 2. Publicación (Netlify)

1. **Add new site → Import an existing project → GitHub** → este repositorio. Netlify lee `netlify.toml` solo.
2. En **Site configuration → Environment variables** agregá:
   - `VITE_SUPABASE_URL` = `https://<ref>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` = la clave pública del proyecto (Supabase → **Project Settings → API Keys**: *anon* o *publishable*).
   **Nunca** la `service_role` / *secret*.
3. **Deploys → Trigger deploy**.

### 3. Usuarios

Para cada compañero: crealo en Supabase (**Authentication → Users → Add user**), y en la app,
**Admin → Usuarios**, poné su nombre, elegí el rol y tocá **Activar**.

### 3b. Traer los datos de Easy Management

1. En Easy Management exportar a Excel **Todos los Activos desde 2017** y/o **Todos por Uni. Ejecutora** (uno por unidad:
   CA, CSS, CRR). El segundo trae además sucursal, modelo, unidad ejecutora, situación y si tenía foto.
2. En la app: **Admin → Importar**, elegir el Excel, revisar el resumen e **Importar**.
   Unos 27.000 activos tardan pocos minutos. Se puede repetir: nunca duplica. El modo recomendado, **sincronizar**,
   agrega lo nuevo, aplica lo que cambió en Easy desde la importación anterior (también traslados) y respeta lo hecho
   en la app. Para mantener sincronizado: importar los tres Excel por unidad ejecutora, por ejemplo una vez por semana.
3. Al final la app lista las filas con problemas (números mal escritos) y los números repetidos en dos activos, para corregir.

- Los **tipos** pasan a ser categorías; los **depósitos**, ubicaciones ("NUBE INVENTARIOS" cuenta como *sin ubicar*);
  el código de la columna **UBICACION** se guarda en cada bien como dato del sistema anterior.

### 3c. Cargar los planos

Los planos **no están en este repositorio** (es público): se guardan en la base (bucket privado `planos`), visibles solo
para usuarios de la app. En **Admin → Planos** se elige el archivo `planos-parlamento.json` (imágenes de cada planta y
sus despachos) y se cargan. Repetir la carga actualiza las imágenes sin borrar lo marcado. Un administrador puede
dibujar despachos que falten o corregir un contorno desde la misma pantalla de Planos.

### 4. Instalar en los Bluebird / celulares

Abrí la dirección de Netlify en Chrome → menú ⋮ → **Agregar a la pantalla principal** (o **Instalar app**).

**Lector Bluebird:** en la app de configuración del escáner del equipo, la salida tiene que ser
**modo teclado** (keyboard / keyboard wedge) con **Enter** al final de cada lectura.
Prueba rápida: escaneá una etiqueta dentro de cualquier campo de texto; tiene que aparecer `A00000016812`.

## Desarrollo

```bash
npm install
cp .env.example .env   # completar con los datos del proyecto
npm run dev
```

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Typecheck + build de producción |
| `npm run typecheck` | Solo TypeScript |
| `npm test` | Pruebas unitarias (Vitest) |
| `npm run test:db` | Aplica las migraciones en un Postgres local descartable y prueba las políticas RLS (requiere PostgreSQL 15+ instalado) |

## Cómo está armado

- `supabase/migrations/` — esquema, triggers, RLS y bucket de fotos. Todo cambio de base es una migración nueva.
- `supabase/tests/` — pruebas de RLS contra Postgres local (`stubs.sql` imita lo mínimo de Supabase).
- `src/lib/numero.ts` — formato del número de inventario y letra → organismo.
- `src/lib/lector.ts` — detección del lector en modo teclado (ráfagas rápidas terminadas en Enter).
- `src/lib/datos.ts` — todas las consultas a Supabase.
- `src/pages/` — pantallas: Buscar, Ficha, FormBien (alta/edición), Listado, Admin, Cuenta.

### Seguridad

- La clave pública de Supabase viaja en la app a propósito: lo que cada usuario puede hacer lo deciden las
  políticas **RLS** de la base (todas las tablas las tienen). Las cuentas nuevas nacen inactivas.
- El organismo se deduce **en la base** a partir de la letra del número; el historial de ubicaciones lo escriben
  solo triggers de la base, no la app.
- Las fotos están en un bucket privado y se ven con enlaces firmados que vencen en una hora. Se re-codifican en el
  teléfono antes de subir (se eliminan los metadatos, incluida la ubicación GPS).

### Plan gratis de Supabase

Un proyecto gratuito se pausa tras una semana sin uso (se reactiva desde el panel). Si la app pasa a uso
oficial diario, conviene el plan pago.
