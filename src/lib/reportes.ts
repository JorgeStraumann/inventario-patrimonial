import { supabase } from "./supabase";
import type { FiltrosListado } from "./datos";
import type { BienFila } from "./tipos";

// ---------- reportes ----------

export type Dimension = "ubicacion" | "categoria" | "edificio" | "unidad" | "organismo" | "estado" | "situacion" | "mes";

export const DIMENSIONES: { valor: Dimension; titulo: string }[] = [
  { valor: "ubicacion", titulo: "Ubicación" },
  { valor: "categoria", titulo: "Categoría (tipo)" },
  { valor: "edificio", titulo: "Sucursal / edificio" },
  { valor: "unidad", titulo: "Unidad ejecutora" },
  { valor: "organismo", titulo: "Organismo (etiqueta)" },
  { valor: "estado", titulo: "Estado" },
  { valor: "situacion", titulo: "Situación" },
  { valor: "mes", titulo: "Mes de registro en la app" },
];

export interface FilaAgrupada {
  clave: string;
  etiqueta: string;
  cantidad: number;
}

export type FiltrosReporte = Partial<Pick<FiltrosListado, "organismo" | "unidad" | "categoria" | "estado" | "situacion" | "ubicacion" | "desde" | "hasta" | "edificio">>;

export async function reporteAgrupado(dimension: Dimension, filtros: FiltrosReporte): Promise<FilaAgrupada[]> {
  const limpio = Object.fromEntries(Object.entries(filtros).filter(([, v]) => !!v));
  const { data, error } = await supabase.rpc("reporte_agrupado", { p_dimension: dimension, p_filtros: limpio });
  if (error) throw error;
  return ((data ?? []) as { clave: string; etiqueta: string; cantidad: number | string }[])
    .map((r) => ({ clave: r.clave, etiqueta: r.etiqueta, cantidad: Number(r.cantidad) }));
}

export interface FilaMovimiento {
  fecha: string;
  tipo: "alta" | "traslado" | "correccion" | "importacion" | "renumeracion";
  numero: string;
  categoria: string;
  descripcion: string;
  ubicacion: string;
  responsable: string;
  nota: string;
  usuario: string;
}

export async function reporteMovimientos(desde: string, hasta: string, tipos: string[], ubicacion: string | null): Promise<FilaMovimiento[]> {
  const { data, error } = await supabase.rpc("reporte_movimientos", { p_desde: desde, p_hasta: hasta, p_tipos: tipos, p_ubicacion: ubicacion });
  if (error) throw error;
  return (data ?? []) as FilaMovimiento[];
}

export interface UbicacionSinControl {
  id: string;
  nombre: string;
  edificio: string;
  bienes: number;
  ultimo_control: string | null;
}

export async function ubicacionesSinControl(meses: number): Promise<UbicacionSinControl[]> {
  const { data, error } = await supabase.rpc("ubicaciones_sin_control", { p_meses: meses });
  if (error) throw error;
  return ((data ?? []) as (Omit<UbicacionSinControl, "bienes"> & { bienes: number | string })[]).map((r) => ({ ...r, bienes: Number(r.bienes) }));
}

// ---------- controles de inventario ----------

export type ResultadoControl = "encontrado" | "sobrante" | "no_registrado" | "faltante";

export interface Control {
  id: string;
  nro: number;
  ubicacion_id: string;
  ubicacion_nombre: string;
  estado: "abierto" | "cerrado";
  iniciado_en: string;
  cerrado_en: string | null;
  usuario: string | null;
  esperados: number;
  encontrados: number;
  faltantes: number;
  sobrantes: number;
  no_registrados: number;
  nota: string;
}

export interface ItemControl {
  id: number;
  numero: string;
  bien_id: string | null;
  resultado: ResultadoControl;
  escaneado_en: string;
  accion: "" | "trasladado" | "enviado_a_nube";
  /** Marcado "encontrado" a mano (sin escanear), por ejemplo si estaba en altura. */
  manual: boolean;
}

export async function listarControles(limite = 200): Promise<Control[]> {
  const { data, error } = await supabase.from("controles").select("*").order("iniciado_en", { ascending: false }).limit(limite)
    .overrideTypes<Control[], { merge: false }>();
  if (error) throw error;
  return data;
}

export async function obtenerControl(id: string): Promise<{ control: Control; items: ItemControl[] } | null> {
  const { data, error } = await supabase.from("controles").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const its = await supabase.from("control_items").select("id, numero, bien_id, resultado, escaneado_en, accion, manual").eq("control_id", id)
    .order("escaneado_en", { ascending: false }).limit(5000).overrideTypes<ItemControl[], { merge: false }>();
  if (its.error) throw its.error;
  return { control: data as unknown as Control, items: its.data };
}

export async function iniciarControl(ubicacionId: string): Promise<string> {
  const { data, error } = await supabase.rpc("iniciar_control", { p_ubicacion: ubicacionId });
  if (error) throw error;
  return data as unknown as string;
}

export async function registrarItem(controlId: string, numero: string, bienId: string | null, resultado: ResultadoControl, manual = false): Promise<ItemControl> {
  const { data, error } = await supabase.from("control_items")
    .upsert({ control_id: controlId, numero, bien_id: bienId, resultado, manual }, { onConflict: "control_id,numero" })
    .select("id, numero, bien_id, resultado, escaneado_en, accion, manual").single();
  if (error) throw error;
  return data as unknown as ItemControl;
}

export async function quitarItem(itemId: number): Promise<void> {
  const { error } = await supabase.from("control_items").delete().eq("id", itemId);
  if (error) throw error;
}

export interface OpcionesCierre {
  trasladarSobrantes: boolean;
  faltantesANube: boolean;
  marcarSituacion: boolean;
}

export async function cerrarControl(id: string, o: OpcionesCierre): Promise<Record<string, number>> {
  const { data, error } = await supabase.rpc("cerrar_control", {
    p_control: id, p_trasladar_sobrantes: o.trasladarSobrantes, p_faltantes_a_nube: o.faltantesANube, p_marcar_situacion: o.marcarSituacion,
  });
  if (error) throw error;
  return data as unknown as Record<string, number>;
}

export async function borrarControl(id: string): Promise<void> {
  const { error } = await supabase.from("controles").delete().eq("id", id);
  if (error) throw error;
}

export type { BienFila };

// ---------- la Nube ----------

export interface FilaNube {
  numero: string;
  categoria: string;
  descripcion: string;
  ubicacion: string;
  desde: string | null;
  origen: string;
  nota: string;
  situacion: string;
}

export async function reporteNube(): Promise<FilaNube[]> {
  const { data, error } = await supabase.rpc("reporte_nube");
  if (error) throw error;
  return (data ?? []) as FilaNube[];
}
