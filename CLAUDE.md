# CLAUDE.md — Inventario Patrimonial (Parlamento del Uruguay)

App web instalable (PWA) para identificar bienes del Parlamento escaneando su etiqueta. Ver `README.md`.

## Dominio

- Número de inventario = prefijo + dígitos. Conviven `A/S/R` + 11 dígitos (etiquetas actuales), `A/S/R` + 15 dígitos
  (etiquetas viejas) y `PA` + 10 dígitos (Patrimonio Artístico). El QR contiene exactamente el número.
  Se busca por `clave` (prefijo + número sin ceros), así no importa el largo.
- `A` Comisión Administrativa (`CA`) · `S` Cámara de Senadores (`CS`) · `R` Diputados (`CR`) · `PA` Patrimonio Artístico.
  El organismo se deduce **siempre** del prefijo (trigger en la base); nunca se confía en el que manda el cliente.
- Ubicaciones = lista administrada (`ubicaciones`), heredada de los "depósitos" de Easy Management (sistema anterior).
  Las `virtual` (ej. "NUBE INVENTARIOS") cuentan como "sin ubicar".
- La importación desde Easy Management la hace la función `importar_bienes` (Admin → Importar). El Excel real con
  datos del Parlamento NUNCA se sube al repositorio.
- "Bien" es genérico; cada **categoría** define sus campos propios en `categorias.campos` (JSON) y los valores van en
  `bienes.atributos`. Para un tipo de bien nuevo NO hace falta código: se crea la categoría desde Admin.
- El historial (`movimientos`) lo escriben solo los triggers y la función `trasladar_bien`.

## Stack (no cambiar sin consultar)

React 19 + TypeScript estricto (sin `any`) con Vite · react-router · Supabase (Postgres, Auth, Storage, RLS) · Netlify.
Sin librerías de UI: estilos propios en `src/styles.css` con tokens de color (modo claro y oscuro).

## Reglas

1. **RLS en todas las tablas**, con sus políticas en la misma migración. Cada cambio de base es una migración nueva en
   `supabase/migrations/` (nunca editar el esquema a mano en el panel). Agregar pruebas en `supabase/tests/rls.sql`.
2. La `service_role` key nunca va en la app ni en variables `VITE_*`.
3. Cuentas nuevas nacen inactivas; solo un admin las activa y asigna rol (`admin` / `editor` / `consulta`).
4. Fotos: bucket privado `fotos`, se suben re-codificadas (sin EXIF), se muestran con URLs firmadas.
5. Datos personales mínimos: no guardar más que nombre y email de los usuarios.
6. Interfaz en español rioplatense (voseo). Código y comentarios en español; nombres técnicos donde convenga.
7. El lector Bluebird funciona en modo teclado: no romper `src/lib/lector.ts` ni el manejo de Enter en formularios
   (un Enter del lector nunca debe guardar un formulario).

## Antes de commitear

`npm run typecheck`, `npm test` y `npm run test:db` (si cambió la base) sin errores, y `npm run build`.
