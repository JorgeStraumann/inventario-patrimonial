// Lectura del reporte "Todos los Activos" exportado de Easy Management (sistema anterior).
// El Excel trae unas filas de título y después la fila de encabezados:
// NOMBRE DEL TIPO | ID DEL TIPO | ID DE ACTIVO | DESCRIPCION | MARCA | SERIE | UBICACION | DEPOSITO
// "DEPOSITO" es el lugar físico; "UBICACION" es un código corto que se conserva como dato anterior.

export type Celda = string | number | boolean | Date | null | undefined | unknown;

export interface FilaImportacion {
  fila: number;
  numero: string;
  tipo: string;
  tipo_codigo: string;
  descripcion: string;
  marca: string;
  serie: string;
  ubicacion: string;
  origen: Record<string, string> | null;
}

export interface Repetido {
  numero: string;
  filas: number[];
}

export interface HojaLeida {
  filas: FilaImportacion[];
  repetidos: Repetido[];
  sinNumero: number[];
}

const COLUMNAS = {
  tipo: ["NOMBRE DEL TIPO", "TIPO"],
  tipo_codigo: ["ID DEL TIPO"],
  numero: ["ID DE ACTIVO", "NUMERO", "NÚMERO"],
  descripcion: ["DESCRIPCION", "DESCRIPCIÓN"],
  marca: ["MARCA"],
  serie: ["SERIE", "N° DE SERIE"],
  codigo_ubicacion: ["UBICACION", "UBICACIÓN"],
  deposito: ["DEPOSITO", "DEPÓSITO"],
} as const;

type Columna = keyof typeof COLUMNAS;

function texto(c: Celda): string {
  if (c === null || c === undefined) return "";
  if (c instanceof Date) return c.toISOString().slice(0, 10);
  return String(c).replace(/\s+/g, " ").trim();
}

function normalizarEncabezado(c: Celda): string {
  return texto(c).toUpperCase();
}

/** "ARTEFACTOS DE CALEFACCION" → "Artefactos de calefaccion". */
export function nombreCategoria(s: string): string {
  const t = s.replace(/\s+/g, " ").trim().toLowerCase();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "";
}

export class FormatoNoReconocido extends Error {}

export function leerHoja(datos: Celda[][]): HojaLeida {
  const idxEncabezado = datos.findIndex((fila) => fila.some((c) => normalizarEncabezado(c) === "ID DE ACTIVO"));
  if (idxEncabezado < 0) {
    throw new FormatoNoReconocido("No encontré la columna \"ID DE ACTIVO\". Exportá el reporte \"Todos los Activos\" de Easy Management.");
  }
  const encabezado = (datos[idxEncabezado] ?? []).map(normalizarEncabezado);
  const pos = {} as Record<Columna, number>;
  for (const [col, nombres] of Object.entries(COLUMNAS) as [Columna, readonly string[]][]) {
    pos[col] = encabezado.findIndex((h) => nombres.includes(h));
  }
  const valor = (fila: Celda[], col: Columna) => (pos[col] >= 0 ? texto(fila[pos[col]]) : "");

  const filas: FilaImportacion[] = [];
  const sinNumero: number[] = [];
  const vistos = new Map<string, number[]>();

  datos.slice(idxEncabezado + 1).forEach((fila, i) => {
    const nroFila = idxEncabezado + 2 + i; // número de fila como se ve en Excel
    if (fila.every((c) => texto(c) === "")) return;
    const numero = valor(fila, "numero");
    if (!numero) {
      sinNumero.push(nroFila);
      return;
    }
    const clave = numero.toUpperCase().replace(/\s/g, "");
    const previas = vistos.get(clave);
    if (previas) {
      previas.push(nroFila);
      return; // se importa solo la primera aparición; las demás se informan para revisar
    }
    vistos.set(clave, [nroFila]);
    const codigoUbicacion = valor(fila, "codigo_ubicacion");
    filas.push({
      fila: nroFila,
      numero,
      tipo: nombreCategoria(valor(fila, "tipo")),
      tipo_codigo: valor(fila, "tipo_codigo"),
      descripcion: valor(fila, "descripcion"),
      marca: valor(fila, "marca"),
      serie: valor(fila, "serie"),
      ubicacion: valor(fila, "deposito"),
      origen: codigoUbicacion ? { codigo_ubicacion: codigoUbicacion } : null,
    });
  });

  const repetidos = [...vistos.entries()].filter(([, f]) => f.length > 1).map(([numero, f]) => ({ numero, filas: f }));
  return { filas, repetidos, sinNumero };
}
