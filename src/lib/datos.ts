import { supabase } from "./supabase";
import { organismoDeNumero } from "./numero";
import { prepararFoto } from "./imagen";
import type { FilaImportacion } from "./importar";
import type { BienEntrada, BienFila, CategoriaFila, Estado, FotoFila, Movimiento, Organismo, Perfil, Rol, Ubicacion, UsuarioAdmin } from "./tipos";

const BUCKET = "fotos";
const COLUMNAS_BIEN = "*, bien_fotos(id, ruta, orden), ubicacion:ubicaciones(id, nombre, edificio, piso, virtual)";

function ordenarFotos(b: BienFila): BienFila {
  return { ...b, bien_fotos: [...(b.bien_fotos ?? [])].sort((x, y) => x.orden - y.orden) };
}

// ---------- catálogos ----------

export async function cargarOrganismos(): Promise<Organismo[]> {
  const { data, error } = await supabase.from("organismos").select("*").order("codigo").overrideTypes<Organismo[], { merge: false }>();
  if (error) throw error;
  return data;
}

export async function cargarCategorias(): Promise<CategoriaFila[]> {
  const { data, error } = await supabase.from("categorias").select("id, nombre, campos, activa, codigo_externo").order("nombre")
    .overrideTypes<CategoriaFila[], { merge: false }>();
  if (error) throw error;
  return data;
}

/** Todas las ubicaciones (de a 1000, por el límite de la API). */
export async function cargarUbicaciones(): Promise<Ubicacion[]> {
  const out: Ubicacion[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await supabase.from("ubicaciones").select("id, nombre, edificio, piso, virtual, activa")
      .order("nombre").range(desde, desde + 999).overrideTypes<Ubicacion[], { merge: false }>();
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

export async function crearUbicacion(nombre: string): Promise<string> {
  const { data, error } = await supabase.from("ubicaciones").insert({ nombre: nombre.trim() }).select("id").single();
  if (error) throw error;
  return (data as unknown as { id: string }).id;
}

export async function actualizarUbicacion(id: string, cambios: Partial<Omit<Ubicacion, "id">>): Promise<void> {
  const { error } = await supabase.from("ubicaciones").update(cambios).eq("id", id);
  if (error) throw error;
}

/** Mismo cambio a varias ubicaciones (de a 100 por pedido, para no pasar el largo de la URL). */
export async function actualizarUbicaciones(ids: string[], cambios: Partial<Omit<Ubicacion, "id">>): Promise<void> {
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await supabase.from("ubicaciones").update(cambios).in("id", ids.slice(i, i + 100));
    if (error) throw error;
  }
}

/** Marcas ya cargadas, para sugerirlas. */
export async function cargarMarcas(): Promise<string[]> {
  const { data, error } = await supabase.from("marcas_usadas").select("marca").order("marca").limit(2000)
    .overrideTypes<{ marca: string }[], { merge: false }>();
  if (error) throw error;
  return data.map((m) => m.marca);
}

// ---------- bienes ----------

/** Busca por claves (prefijo + número sin ceros) y, si no aparece, por el texto exacto del QR. */
export async function buscarBienes(claves: string[], textoQr?: string): Promise<BienFila[]> {
  if (claves.length) {
    const { data, error } = await supabase.from("bienes").select(COLUMNAS_BIEN).in("clave", claves)
      .overrideTypes<BienFila[], { merge: false }>();
    if (error) throw error;
    if (data.length) return data.map(ordenarFotos);
  }
  const qr = textoQr?.trim();
  if (qr) {
    // Número viejo de un bien re-etiquetado.
    const viejo = qr.toUpperCase().replace(/\s/g, "");
    if (/^[A-Z]{1,3}\d{4,16}$/.test(viejo)) {
      const r = await supabase.from("bienes").select(COLUMNAS_BIEN).contains("numeros_anteriores", [viejo])
        .overrideTypes<BienFila[], { merge: false }>();
      if (r.error) throw r.error;
      if (r.data.length) return r.data.map(ordenarFotos);
    }
    const { data, error } = await supabase.from("bienes").select(COLUMNAS_BIEN).eq("qr_texto", qr)
      .overrideTypes<BienFila[], { merge: false }>();
    if (error) throw error;
    return data.map(ordenarFotos);
  }
  return [];
}

export async function obtenerBien(numero: string): Promise<BienFila | null> {
  const { data, error } = await supabase.from("bienes").select(COLUMNAS_BIEN).eq("numero", numero).maybeSingle();
  if (error) throw error;
  const fila = data as unknown as BienFila | null;
  return fila ? ordenarFotos(fila) : null;
}

export async function cargarMovimientos(bienId: string): Promise<Movimiento[]> {
  const { data, error } = await supabase.from("movimientos").select("*").eq("bien_id", bienId).order("fecha", { ascending: false })
    .overrideTypes<Movimiento[], { merge: false }>();
  if (error) throw error;
  return data;
}

export interface FiltrosListado {
  texto: string;
  organismo: string;
  categoria: string;
  estado: string;
  /** id de ubicación, o "pendientes" para los que están sin ubicar (sin ubicación o en una virtual). */
  ubicacion: string;
  unidad: string;
  situacion: string;
  /** Fechas de registro en la app (YYYY-MM-DD), inclusive. */
  desde?: string;
  hasta?: string;
  /** Edificio (sucursal) de la ubicación; "__sin__" = ubicaciones sin edificio. */
  edificio?: string;
}

export const FILTROS_VACIOS: FiltrosListado = { texto: "", organismo: "", categoria: "", estado: "", ubicacion: "", unidad: "", situacion: "" };

/** Inicio del día local en ISO (para comparar con timestamps). */
function inicioDia(fecha: string, sumarDias = 0): string {
  const d = new Date(fecha + "T00:00:00");
  d.setDate(d.getDate() + sumarDias);
  return d.toISOString();
}

/** Escapa los comodines de LIKE para buscar el texto tal cual. */
function escaparLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => "\\" + c);
}

const UUID = /^[0-9a-f-]{36}$/i;

export async function listarBienes(f: FiltrosListado, desde: number, cantidad: number, virtuales: string[] = []): Promise<{ filas: BienFila[]; total: number }> {
  // Con filtro de edificio, la ubicación se une con !inner para poder filtrar por su edificio.
  const columnas = f.edificio ? COLUMNAS_BIEN.replace("ubicacion:ubicaciones(", "ubicacion:ubicaciones!inner(") : COLUMNAS_BIEN;
  let q = supabase.from("bienes").select(columnas, { count: "exact" });
  if (f.edificio) q = q.eq("ubicacion.edificio", f.edificio === "__sin__" ? "" : f.edificio);
  if (f.ubicacion === "pendientes") {
    const ids = virtuales.filter((v) => UUID.test(v));
    q = ids.length ? q.or(`ubicacion_id.is.null,ubicacion_id.in.(${ids.join(",")})`) : q.is("ubicacion_id", null);
  } else if (UUID.test(f.ubicacion)) {
    q = q.eq("ubicacion_id", f.ubicacion);
  }
  if (f.organismo) q = q.eq("organismo", f.organismo);
  if (f.categoria) q = q.eq("categoria_id", f.categoria);
  if (f.estado) q = q.eq("estado", f.estado);
  if (f.unidad) q = q.eq("unidad_ejecutora", f.unidad);
  if (f.situacion) q = q.eq("detalle_ubicacion", f.situacion);
  if (f.desde) q = q.gte("creado_en", inicioDia(f.desde));
  if (f.hasta) q = q.lt("creado_en", inicioDia(f.hasta, 1));
  const texto = f.texto.trim().toLowerCase();
  if (texto) q = q.ilike("busqueda", `%${escaparLike(texto)}%`);
  const { data, error, count } = await q.order("numero").range(desde, desde + cantidad - 1)
    .overrideTypes<BienFila[], { merge: false }>();
  if (error) throw error;
  return { filas: data.map(ordenarFotos), total: count ?? data.length };
}

export async function ultimosBienes(cantidad: number): Promise<BienFila[]> {
  const { data, error } = await supabase.from("bienes").select(COLUMNAS_BIEN).order("creado_en", { ascending: false }).limit(cantidad)
    .overrideTypes<BienFila[], { merge: false }>();
  if (error) throw error;
  return data.map(ordenarFotos);
}

export async function contarPorOrganismo(): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  await Promise.all(["CA", "CS", "CR", "PA"].map(async (org) => {
    const { count, error } = await supabase.from("bienes").select("id", { count: "exact", head: true }).eq("organismo", org);
    if (error) throw error;
    out[org] = count ?? 0;
  }));
  return out;
}

/** Bienes sin ubicar: sin ubicación o en una ubicación virtual (como la "nube"). */
export async function contarSinUbicar(virtuales: string[]): Promise<number> {
  const ids = virtuales.filter((v) => UUID.test(v));
  const q = supabase.from("bienes").select("id", { count: "exact", head: true });
  const { count, error } = ids.length ? await q.or(`ubicacion_id.is.null,ubicacion_id.in.(${ids.join(",")})`) : await q.is("ubicacion_id", null);
  if (error) throw error;
  return count ?? 0;
}

/** Todos los bienes (para exportar), de a 1000. */
/** Todos los bienes que cumplen los filtros (para exportar o imprimir), de a 1000. */
export async function todosLosBienes(f: FiltrosListado = FILTROS_VACIOS, virtuales: string[] = []): Promise<BienFila[]> {
  const out: BienFila[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { filas } = await listarBienes(f, desde, 1000, virtuales);
    out.push(...filas);
    if (filas.length < 1000) return out;
  }
}

function filaDesdeEntrada(e: BienEntrada) {
  return {
    numero: e.numero,
    organismo: organismoDeNumero(e.numero),
    categoria_id: e.categoria_id,
    descripcion: e.descripcion,
    marca: e.marca,
    modelo: e.modelo,
    serie: e.serie,
    ubicacion_id: e.ubicacion_id,
    detalle_ubicacion: e.detalle_ubicacion,
    unidad_ejecutora: e.unidad_ejecutora,
    responsable: e.responsable,
    estado: e.estado,
    atributos: e.atributos,
    fecha_alta: e.fecha_alta || null,
    expediente: e.expediente,
    observaciones: e.observaciones,
    qr_texto: e.qr_texto,
  };
}

export async function crearBien(e: BienEntrada): Promise<BienFila> {
  const { data, error } = await supabase.from("bienes").insert(filaDesdeEntrada(e)).select(COLUMNAS_BIEN).single();
  if (error) throw error;
  return ordenarFotos(data as unknown as BienFila);
}

export async function actualizarBien(id: string, e: BienEntrada): Promise<void> {
  const { numero: _n, ...resto } = filaDesdeEntrada(e);
  void _n; // el número no se cambia: es la identidad de la etiqueta
  const { error } = await supabase.from("bienes").update(resto).eq("id", id);
  if (error) throw error;
}

export async function cambiarEstado(id: string, estado: Estado): Promise<void> {
  const { error } = await supabase.from("bienes").update({ estado }).eq("id", id);
  if (error) throw error;
}

export interface DatosTraslado {
  ubicacion_id: string;
  responsable: string;
  nota: string;
}

export async function trasladarBien(id: string, t: DatosTraslado): Promise<void> {
  const { error } = await supabase.rpc("trasladar_bien", {
    p_bien_id: id,
    p_ubicacion_id: t.ubicacion_id,
    p_responsable: t.responsable,
    p_nota: t.nota,
  });
  if (error) throw error;
}

// ---------- importación desde el sistema anterior ----------

export interface ResultadoLote {
  insertados: number;
  actualizados: number;
  omitidos: number;
  errores: { fila: number | null; numero: string | null; motivo: string }[];
}

export type ModoImportacion = "sincronizar" | "nuevos" | "completar" | "actualizar";

export async function importarLote(filas: FilaImportacion[], modo: ModoImportacion): Promise<ResultadoLote> {
  const { data, error } = await supabase.rpc("importar_bienes", { p_filas: filas, p_modo: modo });
  if (error) throw error;
  return data as unknown as ResultadoLote;
}

export async function borrarBien(b: BienFila): Promise<void> {
  const rutas = (b.bien_fotos ?? []).map((f) => f.ruta);
  const { error } = await supabase.from("bienes").delete().eq("id", b.id);
  if (error) throw error;
  if (rutas.length) await supabase.storage.from(BUCKET).remove(rutas);
}

// ---------- fotos ----------

export async function subirFoto(bienId: string, archivo: File, orden: number): Promise<FotoFila> {
  const { blob, extension } = await prepararFoto(archivo);
  const ruta = `${bienId}/${crypto.randomUUID()}.${extension}`;
  const subida = await supabase.storage.from(BUCKET).upload(ruta, blob, { contentType: blob.type, upsert: false });
  if (subida.error) throw subida.error;
  const { data, error } = await supabase.from("bien_fotos").insert({ bien_id: bienId, ruta, orden }).select("id, ruta, orden").single()
    .overrideTypes<FotoFila, { merge: false }>();
  if (error) {
    await supabase.storage.from(BUCKET).remove([ruta]);
    throw error;
  }
  return data;
}

export async function borrarFoto(foto: FotoFila): Promise<void> {
  const { error } = await supabase.from("bien_fotos").delete().eq("id", foto.id);
  if (error) throw error;
  await supabase.storage.from(BUCKET).remove([foto.ruta]);
  cacheUrls.delete(foto.ruta);
}

export async function ponerPortada(fotos: FotoFila[], portadaId: string): Promise<void> {
  const ordenadas = [...fotos].sort((a, b) => (a.id === portadaId ? -1 : b.id === portadaId ? 1 : a.orden - b.orden));
  for (const [i, f] of ordenadas.entries()) {
    if (f.orden === i) continue;
    const { error } = await supabase.from("bien_fotos").update({ orden: i }).eq("id", f.id);
    if (error) throw error;
  }
}

// El bucket es privado: las fotos se ven con enlaces firmados que vencen.
const VIGENCIA_S = 3600;
const cacheUrls = new Map<string, { url: string; vence: number }>();

export async function urlsDeFotos(rutas: string[]): Promise<Map<string, string>> {
  const ahora = Date.now();
  const out = new Map<string, string>();
  const faltan: string[] = [];
  for (const r of new Set(rutas)) {
    const c = cacheUrls.get(r);
    if (c && c.vence > ahora) out.set(r, c.url);
    else faltan.push(r);
  }
  if (faltan.length) {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(faltan, VIGENCIA_S);
    if (error) throw error;
    for (const d of data) {
      if (d.path && d.signedUrl) {
        out.set(d.path, d.signedUrl);
        cacheUrls.set(d.path, { url: d.signedUrl, vence: ahora + (VIGENCIA_S - 300) * 1000 });
      }
    }
  }
  return out;
}

// ---------- personas ----------

const cacheNombres = new Map<string, string>();

export async function nombresDe(ids: (string | null)[]): Promise<Map<string, string>> {
  const faltan = [...new Set(ids.filter((i): i is string => !!i && !cacheNombres.has(i)))];
  if (faltan.length) {
    const { data, error } = await supabase.from("perfiles").select("id, nombre").in("id", faltan)
      .overrideTypes<Pick<Perfil, "id" | "nombre">[], { merge: false }>();
    if (!error) for (const p of data) cacheNombres.set(p.id, p.nombre);
  }
  return cacheNombres;
}

export async function miPerfil(userId: string): Promise<Perfil | null> {
  const { data, error } = await supabase.from("perfiles").select("id, nombre, rol, activo").eq("id", userId).maybeSingle()
    .overrideTypes<Perfil | null, { merge: false }>();
  if (error) throw error;
  return data;
}

export async function listarUsuarios(): Promise<UsuarioAdmin[]> {
  const { data, error } = await supabase.rpc("listar_usuarios");
  if (error) throw error;
  return (data ?? []) as unknown as UsuarioAdmin[];
}

export async function actualizarUsuario(id: string, cambios: { nombre?: string; rol?: Rol; activo?: boolean }): Promise<void> {
  const { error } = await supabase.from("perfiles").update(cambios).eq("id", id);
  if (error) throw error;
}

// ---------- categorías (admin) ----------

/** Crea o actualiza una categoría y devuelve su id. */
export async function guardarCategoria(c: { id?: string; nombre: string; campos: unknown; activa: boolean }): Promise<string> {
  const fila = { nombre: c.nombre.trim(), campos: c.campos, activa: c.activa };
  if (c.id) {
    const { error } = await supabase.from("categorias").update(fila).eq("id", c.id);
    if (error) throw error;
    return c.id;
  }
  const { data, error } = await supabase.from("categorias").insert(fila).select("id").single();
  if (error) throw error;
  return (data as unknown as { id: string }).id;
}

// ---------- actualizar características (cambio rápido, como en el sistema anterior) ----------

export interface Caracteristicas {
  observaciones: string;
  expediente: string;
  unidad_ejecutora: string;
  estado: Estado;
}

export async function actualizarCaracteristicas(id: string, c: Caracteristicas): Promise<void> {
  const { error } = await supabase.from("bienes").update({
    observaciones: c.observaciones.trim(),
    expediente: c.expediente.trim(),
    unidad_ejecutora: c.unidad_ejecutora,
    estado: c.estado,
  }).eq("id", id);
  if (error) throw error;
}

/** Datos que se pueden corregir desde el inventario sin salir de la pantalla. */
export interface DatosRapidos extends Caracteristicas {
  descripcion: string;
  marca: string;
  modelo: string;
  serie: string;
  detalle_ubicacion: string;
}

export async function actualizarDatosRapidos(id: string, d: DatosRapidos): Promise<void> {
  const { error } = await supabase.from("bienes").update({
    descripcion: d.descripcion.trim(),
    marca: d.marca.trim(),
    modelo: d.modelo.trim(),
    serie: d.serie.trim(),
    detalle_ubicacion: d.detalle_ubicacion.trim().toUpperCase(),
    observaciones: d.observaciones.trim(),
    expediente: d.expediente.trim(),
    unidad_ejecutora: d.unidad_ejecutora,
    estado: d.estado,
  }).eq("id", id);
  if (error) throw error;
}

// ---------- cambio de número (re-etiquetado) ----------

export async function cambiarNumero(id: string, nuevo: string, motivo: string): Promise<string> {
  const { data, error } = await supabase.rpc("cambiar_numero", { p_bien: id, p_nuevo: nuevo, p_motivo: motivo });
  if (error) throw error;
  return data as unknown as string;
}

// ---------- historial de inventarios de un bien ----------

export interface InventarioDelBien {
  resultado: "encontrado" | "sobrante" | "no_registrado" | "faltante";
  accion: string;
  manual: boolean;
  escaneado_en: string;
  control: { id: string; nro: number; ubicacion_nombre: string; estado: string; iniciado_en: string; cerrado_en: string | null } | null;
}

export async function inventariosDelBien(bienId: string): Promise<InventarioDelBien[]> {
  const { data, error } = await supabase.from("control_items")
    .select("resultado, accion, manual, escaneado_en, control:controles(id, nro, ubicacion_nombre, estado, iniciado_en, cerrado_en)")
    .eq("bien_id", bienId).order("escaneado_en", { ascending: false }).limit(50);
  if (error) throw error;
  return (data ?? []) as unknown as InventarioDelBien[];
}

/** Bienes por id (para precargar un remito desde el listado), de a 100. */
export async function bienesPorIds(ids: string[]): Promise<BienFila[]> {
  const out: BienFila[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from("bienes").select(COLUMNAS_BIEN).in("id", ids.slice(i, i + 100))
      .overrideTypes<BienFila[], { merge: false }>();
    if (error) throw error;
    out.push(...data.map(ordenarFotos));
  }
  return out;
}
