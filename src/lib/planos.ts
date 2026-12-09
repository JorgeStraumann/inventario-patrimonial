import { supabase } from "./supabase";

// Planos de los edificios: imagen en el bucket privado "planos" y zonas (despachos) marcables.

const BUCKET = "planos";

export type EstadoZona = "verde" | "amarillo" | "rojo" | "no_aplica";
export type Punto = [number, number];

export const ESTADOS_ZONA: { valor: EstadoZona; titulo: string; detalle: string }[] = [
  { valor: "verde", titulo: "Realizado", detalle: "Inventario hecho" },
  { valor: "amarillo", titulo: "Empezado", detalle: "Sin terminar" },
  { valor: "rojo", titulo: "Sin hacer", detalle: "Inventario sin realizar" },
  { valor: "no_aplica", titulo: "No aplica", detalle: "Pasillo, baño, vacío…" },
];

export const TITULO_ESTADO: Readonly<Record<EstadoZona, string>> = {
  verde: "Realizado", amarillo: "Empezado", rojo: "Sin hacer", no_aplica: "No aplica",
};

export interface Plano {
  id: string;
  clave: string;
  edificio: string;
  piso: string;
  orden: number;
  imagen: string;
  ancho: number;
  alto: number;
}

export interface Zona {
  id: string;
  plano_id: string;
  codigo: string;
  nombre: string;
  poligono: Punto[];
  x: number;
  y: number;
  punto: boolean;
  ubicacion_id: string | null;
  ubicacion_nombre: string | null;
  bienes: number;
  estado: EstadoZona | null;
  nota: string;
  actualizado_en: string;
  actualizado_por_nombre: string | null;
  control_id: string | null;
  control_estado: "abierto" | "cerrado" | null;
  control_iniciado: string | null;
  control_cerrado: string | null;
}

/** Un inventario cerrado vale como "realizado" durante este tiempo. */
export const MESES_VIGENCIA = 12;

export interface ColorZona {
  color: EstadoZona;
  /** true si sale de los inventarios de la ubicación vinculada (no se marcó a mano). */
  automatico: boolean;
  motivo: string;
}

const fecha = (iso: string) => new Date(iso).toLocaleDateString("es-UY", { dateStyle: "medium" });

/**
 * Color de una zona: lo marcado a mano manda; si no, sale de los inventarios de la ubicación vinculada
 * (abierto → amarillo, cerrado en los últimos 12 meses → verde, si no → rojo).
 */
export function colorDeZona(z: Pick<Zona, "estado" | "ubicacion_id" | "control_estado" | "control_cerrado" | "control_iniciado">,
  ahora: Date = new Date()): ColorZona {
  if (z.estado) return { color: z.estado, automatico: false, motivo: "Marcado a mano" };
  if (!z.ubicacion_id) return { color: "rojo", automatico: true, motivo: "Sin ubicación vinculada ni marca" };
  if (z.control_estado === "abierto") {
    return { color: "amarillo", automatico: true, motivo: `Inventario empezado el ${fecha(z.control_iniciado ?? "")}, sin cerrar` };
  }
  if (z.control_estado === "cerrado" && z.control_cerrado) {
    const limite = new Date(ahora);
    limite.setMonth(limite.getMonth() - MESES_VIGENCIA);
    if (new Date(z.control_cerrado) >= limite) {
      return { color: "verde", automatico: true, motivo: `Inventario cerrado el ${fecha(z.control_cerrado)}` };
    }
    return { color: "rojo", automatico: true, motivo: `El último inventario es del ${fecha(z.control_cerrado)} (hace más de ${MESES_VIGENCIA} meses)` };
  }
  return { color: "rojo", automatico: true, motivo: "La ubicación todavía no tiene inventarios" };
}

export interface Resumen {
  total: number;
  verde: number;
  amarillo: number;
  rojo: number;
  no_aplica: number;
  /** Porcentaje realizado sobre las zonas que cuentan (sin las "no aplica"). */
  avance: number;
}

export function resumirZonas(colores: EstadoZona[]): Resumen {
  const r: Resumen = { total: colores.length, verde: 0, amarillo: 0, rojo: 0, no_aplica: 0, avance: 0 };
  for (const c of colores) r[c]++;
  const cuentan = r.total - r.no_aplica;
  r.avance = cuentan ? Math.round((r.verde * 100) / cuentan) : 0;
  return r;
}

const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Busca zonas por número o nombre, sin importar mayúsculas ni tildes. */
export function filtrarZonas<T extends Pick<Zona, "codigo" | "nombre" | "ubicacion_nombre">>(zonas: T[], texto: string): T[] {
  const t = sinTildes(texto);
  if (!t) return zonas;
  return zonas.filter((z) => sinTildes(z.codigo) === t || sinTildes(`${z.codigo} ${z.nombre} ${z.ubicacion_nombre ?? ""}`).includes(t));
}

/**
 * Ubicaciones que probablemente son esta zona: el nombre de la ubicación contiene el número de la zona
 * como palabra suelta ("Despacho 105", "105 - Núñez") o el nombre de la zona.
 */
export function sugerirUbicaciones<U extends { id: string; nombre: string; edificio: string; virtual: boolean; activa: boolean }>(
  z: Pick<Zona, "codigo" | "nombre">, edificio: string, ubicaciones: U[], maximo = 4): U[] {
  const codigo = sinTildes(z.codigo);
  const nombre = sinTildes(z.nombre);
  const reCodigo = codigo ? new RegExp(`(^|[^a-z0-9])${codigo.replace(/[^a-z0-9]/g, "")}($|[^a-z0-9])`) : null;
  const puntaje = (u: U): number => {
    const n = sinTildes(u.nombre);
    let p = 0;
    if (reCodigo?.test(n)) p += 2;
    if (nombre.length >= 4 && n.includes(nombre)) p += 2;
    if (p && u.edificio === edificio) p += 1;
    return p;
  };
  return ubicaciones.filter((u) => u.activa && !u.virtual)
    .map((u) => ({ u, p: puntaje(u) })).filter((x) => x.p >= 2)
    .sort((a, b) => b.p - a.p || a.u.nombre.localeCompare(b.u.nombre, "es")).slice(0, maximo).map((x) => x.u);
}

/** Centro aproximado de un polígono (para ubicar el número de una zona nueva). */
export function centro(pol: Punto[]): Punto {
  let sx = 0, sy = 0;
  for (const [x, y] of pol) { sx += x; sy += y; }
  return [Math.round(sx / pol.length), Math.round(sy / pol.length)];
}

// ---------- base ----------

export async function listarPlanos(): Promise<Plano[]> {
  const { data, error } = await supabase.from("planos").select("id, clave, edificio, piso, orden, imagen, ancho, alto")
    .order("orden").overrideTypes<Plano[], { merge: false }>();
  if (error) throw error;
  return data;
}

/** Todas las zonas de todos los planos (de a 1000, por el límite de la API). */
export async function cargarZonas(): Promise<Zona[]> {
  const out: Zona[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await supabase.rpc("zonas_de_plano", { p_plano: null }).range(desde, desde + 999);
    if (error) throw error;
    const filas = (data ?? []) as Zona[];
    out.push(...filas);
    if (filas.length < 1000) return out;
  }
}

export async function cargarZonasDe(planoId: string): Promise<Zona[]> {
  const { data, error } = await supabase.rpc("zonas_de_plano", { p_plano: planoId });
  if (error) throw error;
  return (data ?? []) as Zona[];
}

export type CambiosZona = Partial<{ estado: EstadoZona | null; nota: string; nombre: string; ubicacion_id: string | null;
  codigo: string; poligono: Punto[]; x: number; y: number; punto: boolean }>;

export async function guardarZona(id: string, cambios: CambiosZona): Promise<void> {
  const { error } = await supabase.from("plano_zonas").update(cambios).eq("id", id);
  if (error) throw error;
}

export async function crearZona(planoId: string, codigo: string, nombre: string, poligono: Punto[]): Promise<string> {
  const [x, y] = centro(poligono);
  const { data, error } = await supabase.from("plano_zonas").insert({ plano_id: planoId, codigo, nombre, poligono, x, y })
    .select("id").single().overrideTypes<{ id: string }, { merge: false }>();
  if (error) throw error;
  return data.id;
}

export async function borrarZona(id: string): Promise<void> {
  const { error } = await supabase.from("plano_zonas").delete().eq("id", id);
  if (error) throw error;
}

const cacheUrls = new Map<string, { url: string; vence: number }>();

/** Enlace firmado a la imagen del plano (el bucket es privado). */
export async function urlPlano(imagen: string): Promise<string> {
  const c = cacheUrls.get(imagen);
  if (c && c.vence > Date.now()) return c.url;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(imagen, 3600);
  if (error) throw error;
  cacheUrls.set(imagen, { url: data.signedUrl, vence: Date.now() + 3300 * 1000 });
  return data.signedUrl;
}

// ---------- paquete de planos (lo arma la Dirección / quien procesó los planos; se carga desde Admin) ----------

export interface ZonaPaquete {
  codigo: string;
  nombre: string;
  poligono: Punto[];
  x: number;
  y: number;
  punto?: boolean;
}

export interface PlanoPaquete {
  clave: string;
  edificio: string;
  piso: string;
  orden: number;
  ancho: number;
  alto: number;
  imagen: string;
  zonas: ZonaPaquete[];
}

const esObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const esNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const esTexto = (x: unknown): x is string => typeof x === "string";
const esPunto = (p: unknown): p is Punto => Array.isArray(p) && p.length === 2 && esNum(p[0]) && esNum(p[1]);

/** Revisa el archivo del paquete antes de subir nada. Tira un error entendible si no sirve. */
export function validarPaquete(x: unknown): PlanoPaquete[] {
  if (!esObj(x) || x.formato !== "planos-parlamento" || !Array.isArray(x.planos)) {
    throw new Error("El archivo no es un paquete de planos (planos-parlamento.json).");
  }
  return x.planos.map((p: unknown, i): PlanoPaquete => {
    if (!esObj(p) || !esTexto(p.clave) || !/^[a-z0-9-]{1,60}$/.test(p.clave) || !esTexto(p.edificio) || !esTexto(p.piso)
      || !esNum(p.orden) || !esNum(p.ancho) || !esNum(p.alto) || !esTexto(p.imagen) || !p.imagen.startsWith("data:image/webp;base64,")
      || !Array.isArray(p.zonas)) {
      throw new Error(`El plano n.º ${i + 1} del paquete está incompleto.`);
    }
    const zonas = p.zonas.map((z: unknown): ZonaPaquete => {
      if (!esObj(z) || !esTexto(z.codigo) || !Array.isArray(z.poligono) || z.poligono.length < 3 || !z.poligono.every(esPunto)
        || !esNum(z.x) || !esNum(z.y)) {
        throw new Error(`Hay una zona mal armada en el plano ${p.clave}.`);
      }
      return { codigo: z.codigo, nombre: esTexto(z.nombre) ? z.nombre : "", poligono: z.poligono, x: z.x, y: z.y, punto: z.punto === true };
    });
    return { clave: p.clave, edificio: p.edificio, piso: p.piso, orden: p.orden, ancho: p.ancho, alto: p.alto, imagen: p.imagen, zonas };
  });
}

function blobDeDataUrl(dataUrl: string): Blob {
  const [cab = "", b64 = ""] = dataUrl.split(",", 2);
  const tipo = /data:([^;]+)/.exec(cab)?.[1] ?? "image/webp";
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: tipo });
}

/** Sube la imagen y carga el plano. Devuelve cuántas zonas se cargaron (0 si el plano ya tenía). */
export async function importarPlano(p: PlanoPaquete): Promise<number> {
  const { error: e1 } = await supabase.storage.from(BUCKET).upload(`${p.clave}.webp`, blobDeDataUrl(p.imagen),
    { upsert: true, contentType: "image/webp", cacheControl: "3600" });
  if (e1) throw e1;
  cacheUrls.delete(`${p.clave}.webp`);
  const datos = { clave: p.clave, edificio: p.edificio, piso: p.piso, orden: p.orden, ancho: p.ancho, alto: p.alto, zonas: p.zonas };
  const { data, error } = await supabase.rpc("importar_plano", { p: datos });
  if (error) throw error;
  return Number(data);
}
