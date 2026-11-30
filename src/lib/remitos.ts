import { supabase } from "./supabase";

export interface Remito {
  id: string;
  nro: number;
  fecha: string;
  ubicacion_id: string;
  ubicacion_nombre: string;
  responsable: string;
  incidente: string;
  observaciones: string;
  cantidad: number;
  usuario: string | null;
  creado_en: string;
}

export interface ItemRemito {
  id: number;
  numero: string;
  origen_nombre: string;
  bien: { numero: string; descripcion: string; marca: string; modelo: string; serie: string; categoria_id: string } | null;
}

export interface FiltrosRemitos {
  desde: string;
  hasta: string;
  nro: string;
  incidente: string;
  observaciones: string;
  ubicacion: string;
}

function escaparLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => "\\" + c);
}

export async function listarRemitos(f: FiltrosRemitos): Promise<Remito[]> {
  let q = supabase.from("remitos").select("*");
  if (f.desde) q = q.gte("fecha", f.desde);
  if (f.hasta) q = q.lte("fecha", f.hasta);
  const nro = Number(f.nro.trim());
  if (f.nro.trim() && Number.isInteger(nro)) q = q.eq("nro", nro);
  if (f.incidente.trim()) q = q.ilike("incidente", `%${escaparLike(f.incidente.trim())}%`);
  if (f.observaciones.trim()) q = q.ilike("observaciones", `%${escaparLike(f.observaciones.trim())}%`);
  if (/^[0-9a-f-]{36}$/i.test(f.ubicacion)) q = q.eq("ubicacion_id", f.ubicacion);
  const { data, error } = await q.order("nro", { ascending: false }).limit(1000).overrideTypes<Remito[], { merge: false }>();
  if (error) throw error;
  return data;
}

export async function obtenerRemito(id: string): Promise<{ remito: Remito; items: ItemRemito[] } | null> {
  const { data, error } = await supabase.from("remitos").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const its = await supabase.from("remito_items")
    .select("id, numero, origen_nombre, bien:bienes(numero, descripcion, marca, modelo, serie, categoria_id)")
    .eq("remito_id", id).order("numero").limit(2000);
  if (its.error) throw its.error;
  return { remito: data as unknown as Remito, items: (its.data ?? []) as unknown as ItemRemito[] };
}

export interface DatosRemito {
  ubicacion_id: string;
  bienes: string[];
  fecha: string;
  incidente: string;
  observaciones: string;
  /** null = cada bien conserva su responsable. */
  responsable: string | null;
}

export async function emitirRemito(d: DatosRemito): Promise<{ id: string; nro: number }> {
  const { data, error } = await supabase.rpc("emitir_remito", {
    p_ubicacion: d.ubicacion_id,
    p_bienes: d.bienes,
    p_fecha: d.fecha,
    p_incidente: d.incidente,
    p_observaciones: d.observaciones,
    p_responsable: d.responsable,
  });
  if (error) throw error;
  return data as unknown as { id: string; nro: number };
}
