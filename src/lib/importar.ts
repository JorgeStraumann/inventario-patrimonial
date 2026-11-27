// Lectura de los reportes exportados de Easy Management (sistema anterior). Traen unas filas de título
// y después la fila de encabezados. Se aceptan dos formatos:
//  * "Todos los Activos": NOMBRE DEL TIPO | ID DEL TIPO | ID DE ACTIVO | DESCRIPCION | MARCA | SERIE | UBICACION | DEPOSITO
//  * "Todos por Uni. Ejecutora": TIPO | ID | SERIE | DESCRIPCION | MARCA | MODELO | SUCURSAL | DEPOSITO | UBICACION |
//    UNI.EJECUTORA | IMAGEN
// "DEPOSITO" es el lugar físico. "UBICACION" es la situación ("NO SE ENCONTRO EN EL LUGAR"...), que en el
// primer formato viene como código (03, DONA, ESTA...).

export type Celda = string | number | boolean | Date | null | undefined | unknown;

export interface FilaImportacion {
  fila: number;
  numero: string;
  tipo: string;
  tipo_codigo: string;
  descripcion: string;
  marca: string;
  modelo: string;
  serie: string;
  ubicacion: string;
  sucursal: string;
  unidad_ejecutora: string;
  detalle_ubicacion: string;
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
  numero: ["ID DE ACTIVO", "ID", "NUMERO", "NÚMERO"],
  descripcion: ["DESCRIPCION", "DESCRIPCIÓN"],
  marca: ["MARCA"],
  modelo: ["MODELO"],
  serie: ["SERIE", "N° DE SERIE"],
  codigo_ubicacion: ["UBICACION", "UBICACIÓN"],
  deposito: ["DEPOSITO", "DEPÓSITO"],
  sucursal: ["SUCURSAL"],
  unidad: ["UNI.EJECUTORA", "UNI. EJECUTORA", "UNIDAD EJECUTORA"],
  imagen: ["IMAGEN"],
} as const;

/** Códigos de "UBICACION" del primer reporte y su nombre (igual que situacion_por_codigo en la base). */
const SITUACION_POR_CODIGO: Readonly<Record<string, string>> = {
  "03": "NO SE ENCONTRO EN EL LUGAR",
  DONA: "FUTURAS DONACIONES",
  ESTA: "ESTACION DE TRABAJO",
  "2": "MAL INGRESADO",
  "1": "ETIQUETA ROTA",
  "01": "VIGILANCIA ANEXO",
  S33A: "CONSERVACION EDILICIA",
};

export function situacionDe(valor: string): string {
  const v = valor.trim().toUpperCase();
  return SITUACION_POR_CODIGO[v] ?? v;
}

const MINUSCULAS = new Set(["de", "del", "la", "las", "los", "y", "e"]);

/** "PALACIO LEGISLATIVO " → "Palacio Legislativo". */
export function titulo(s: string): string {
  return s.replace(/\s+/g, " ").trim().toLowerCase().split(" ")
    .map((w, i) => (i > 0 && MINUSCULAS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");
}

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
  const idxEncabezado = datos.findIndex((fila) => {
    const h = fila.map(normalizarEncabezado);
    return h.includes("ID DE ACTIVO") || (h.includes("ID") && h.includes("TIPO"));
  });
  if (idxEncabezado < 0) {
    throw new FormatoNoReconocido("No encontré la columna del número (\"ID DE ACTIVO\" o \"ID\"). Exportá el reporte \"Todos los Activos\" o \"Todos por Uni. Ejecutora\" de Easy Management.");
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
    const origen: Record<string, string> = {};
    if (codigoUbicacion) origen.codigo_ubicacion = codigoUbicacion;
    if (valor(fila, "imagen").toUpperCase() === "SI") origen.imagen = "SI";
    filas.push({
      fila: nroFila,
      numero,
      tipo: nombreCategoria(valor(fila, "tipo")),
      tipo_codigo: valor(fila, "tipo_codigo"),
      descripcion: valor(fila, "descripcion"),
      marca: valor(fila, "marca"),
      modelo: valor(fila, "modelo"),
      serie: valor(fila, "serie"),
      ubicacion: valor(fila, "deposito"),
      sucursal: titulo(valor(fila, "sucursal")),
      unidad_ejecutora: valor(fila, "unidad").toUpperCase(),
      detalle_ubicacion: codigoUbicacion ? situacionDe(codigoUbicacion) : "",
      origen: Object.keys(origen).length ? origen : null,
    });
  });

  const repetidos = [...vistos.entries()].filter(([, f]) => f.length > 1).map(([numero, f]) => ({ numero, filas: f }));
  return { filas, repetidos, sinNumero };
}
