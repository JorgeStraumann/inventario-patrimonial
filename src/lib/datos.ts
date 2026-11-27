import { supabase } from "./supabase";
import { organismoDeNumero } from "./numero";
import { prepararFoto } from "./imagen";
import type { BienEntrada, BienFila, CategoriaFila, Estado, FotoFila, Movimiento, Organismo, Perfil, Rol, UsuarioAdmin } from "./tipos";

const BUCKET = "fotos";
const COLUMNAS_BIEN = "*, bien_fotos(id, ruta, orden)";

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
  const { data, error } = await supabase.from("categorias").select("id, nombre, campos, activa").order("nombre")
    .overrideTypes<CategoriaFila[], { merge: false }>();
  if (error) throw error;
  return data;
}

// ---------- bienes ----------

/** Busca por números completos y, si no aparece, por el texto exacto del QR. */
export async function buscarBienes(numeros: string[], textoQr?: string): Promise<BienFila[]> {
  if (numeros.length) {
    const { data, error } = await supabase.from("bienes").select(COLUMNAS_BIEN).in("numero", numeros)
      .overrideTypes<BienFila[], { merge: false }>();
    if (error) throw error;
    if (data.length) return data.map(ordenarFotos);
  }
  const qr = textoQr?.trim();
  if (qr) {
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
}

/** Escapa los comodines de LIKE para buscar el texto tal cual. */
function escaparLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => "\\" + c);
}

export async function listarBienes(f: FiltrosListado, desde: number, cantidad: number): Promise<{ filas: BienFila[]; total: number }> {
  let q = supabase.from("bienes").select(COLUMNAS_BIEN, { count: "exact" });
  if (f.organismo) q = q.eq("organismo", f.organismo);
  if (f.categoria) q = q.eq("categoria_id", f.categoria);
  if (f.estado) q = q.eq("estado", f.estado);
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
  await Promise.all(["CA", "CS", "CR"].map(async (org) => {
    const { count, error } = await supabase.from("bienes").select("id", { count: "exact", head: true }).eq("organismo", org);
    if (error) throw error;
    out[org] = count ?? 0;
  }));
  return out;
}

/** Todos los bienes (para exportar), de a 1000. */
export async function todosLosBienes(): Promise<BienFila[]> {
  const out: BienFila[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await supabase.from("bienes").select(COLUMNAS_BIEN).order("numero").range(desde, desde + 999)
      .overrideTypes<BienFila[], { merge: false }>();
    if (error) throw error;
    out.push(...data.map(ordenarFotos));
    if (data.length < 1000) return out;
  }
}

function filaDesdeEntrada(e: BienEntrada) {
  return {
    numero: e.numero,
    organismo: organismoDeNumero(e.numero),
    categoria_id: e.categoria_id,
    descripcion: e.descripcion,
    edificio: e.edificio,
    piso: e.piso,
    despacho: e.despacho,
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
  edificio: string;
  piso: string;
  despacho: string;
  responsable: string;
  nota: string;
}

export async function trasladarBien(id: string, t: DatosTraslado): Promise<void> {
  const { error } = await supabase.rpc("trasladar_bien", {
    p_bien_id: id,
    p_edificio: t.edificio,
    p_piso: t.piso,
    p_despacho: t.despacho,
    p_responsable: t.responsable,
    p_nota: t.nota,
  });
  if (error) throw error;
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
