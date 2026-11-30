// Inventario sin señal: si no hay conexión, las lecturas se guardan en el aparato (localStorage) y se suben solas
// cuando vuelve la red. Lo que es de la oficina se reconoce sin conexión porque la lista de la oficina ya está cargada.

import { claveDe, clavesCandidatas } from "./numero";
import type { ResultadoControl } from "./reportes";

export interface LecturaPendiente {
  /** Lo que se escaneó o escribió. */
  texto: string;
  /** Si se reconoció sin conexión (es de la oficina): el bien y su número. */
  numero?: string;
  bienId?: string;
  resultado?: ResultadoControl;
  guardadaEn: string;
}

/** ¿El error es por falta de conexión (y no un error de datos o permisos)? */
export function esErrorDeRed(e: unknown, enLinea = typeof navigator === "undefined" ? true : navigator.onLine): boolean {
  if (!enLinea) return true;
  const msg = typeof e === "object" && e !== null && "message" in e ? String((e as { message: unknown }).message) : String(e ?? "");
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|err_internet|timeout/i.test(msg);
}

/** Busca lo escaneado entre los bienes de la oficina (sin conexión). */
export function buscarEnLista<T extends { numero: string }>(texto: string, lista: T[]): T | null {
  const claves = new Set(clavesCandidatas(texto));
  if (!claves.size) return null;
  const hallados = lista.filter((b) => {
    const c = claveDe(b.numero);
    return c !== null && claves.has(c);
  });
  return hallados.length === 1 ? (hallados[0] ?? null) : null;
}

const clave = (controlId: string) => `inventario:pendientes:${controlId}`;

export function cargarPendientes(controlId: string): LecturaPendiente[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(clave(controlId)) ?? "[]");
    return Array.isArray(v) ? (v as LecturaPendiente[]) : [];
  } catch {
    return [];
  }
}

export function guardarPendientes(controlId: string, lista: LecturaPendiente[]): void {
  try {
    if (lista.length) localStorage.setItem(clave(controlId), JSON.stringify(lista));
    else localStorage.removeItem(clave(controlId));
  } catch {
    // sin almacenamiento local, quedan solo en memoria
  }
}

/** Corta la espera: con mala señal una consulta puede quedar colgada en lugar de fallar. */
export function conTiempo<T>(p: Promise<T>, ms = 8000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout: sin respuesta de la red")), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e: unknown) => { clearTimeout(t); reject(e); });
  });
}
