import { armarCsv } from "./csv";

/** Descarga una planilla CSV (abre en Excel con acentos y separador ";"). */
export function descargarCsv(nombreBase: string, encabezados: string[], filas: unknown[][]): void {
  const blob = new Blob([armarCsv(encabezados, filas)], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${nombreBase}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export const fmtFechaHora = (iso: string) => new Date(iso).toLocaleString("es-UY", { dateStyle: "short", timeStyle: "short" });
export const fmtFecha = (iso: string) => new Date(iso).toLocaleDateString("es-UY", { dateStyle: "medium" });

/** YYYY-MM-DD de hoy (hora local). */
export function hoy(sumarDias = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + sumarDias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Primer y último día de un mes "YYYY-MM". */
export function rangoMes(mes: string): { desde: string; hasta: string } {
  const [a, m] = mes.split("-").map(Number);
  const ultimo = new Date(a ?? 2000, m ?? 1, 0).getDate();
  return { desde: `${mes}-01`, hasta: `${mes}-${String(ultimo).padStart(2, "0")}` };
}

/** Sonido corto para confirmar una lectura (agudo = bien, grave = atención). */
export function pitido(tipo: "ok" | "aviso" | "error"): void {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = tipo === "ok" ? 1320 : tipo === "aviso" ? 660 : 220;
    g.gain.value = 0.15;
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + (tipo === "error" ? 0.35 : 0.12));
    o.onended = () => void ctx.close();
  } catch {
    // sin sonido no pasa nada
  }
  navigator.vibrate?.(tipo === "ok" ? 60 : [80, 60, 80]);
}
