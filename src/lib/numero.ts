// Número de inventario del Parlamento: prefijo + dígitos. Conviven tres formatos:
//   A/S/R + 11 dígitos (etiquetas actuales, ej. A00000016812)
//   A/S/R + 15 dígitos (etiquetas anteriores, ej. A000000000009330)
//   PA + 10 dígitos (Patrimonio Artístico, ej. PA0000001046)
// El QR de la etiqueta contiene exactamente el número. Para buscar se usa la "clave":
// prefijo + número sin ceros a la izquierda (A16812), así no importa el largo de la etiqueta.

export type CodigoOrganismo = "CA" | "CS" | "CR" | "PA";

export const PREFIJO_A_ORGANISMO: Readonly<Record<string, CodigoOrganismo>> = {
  A: "CA",
  S: "CS",
  R: "CR",
  PA: "PA",
};

export const ORGANISMO_A_PREFIJO: Readonly<Record<CodigoOrganismo, string>> = {
  CA: "A",
  CS: "S",
  CR: "R",
  PA: "PA",
};

/** Cantidad de dígitos de las etiquetas nuevas de cada prefijo (para completar con ceros). */
const DIGITOS_ETIQUETA: Readonly<Record<string, number>> = { A: 11, S: 11, R: 11, PA: 10 };

const PATRON = /^([A-Z]{0,3})(\d+)$/;

function limpiar(entrada: string): string {
  return entrada.toUpperCase().replace(/\s+/g, "");
}

export function prefijoDe(n: string): string {
  return /^[A-Z]+/.exec(limpiar(n))?.[0] ?? "";
}

/**
 * Normaliza lo que se escribió o escaneó para dar de alta un bien. Con prefijo (o con
 * `prefijoPorDefecto`) completa con ceros hasta el largo de la etiqueta actual; si ya viene
 * más largo (etiquetas viejas de 15 dígitos) lo deja tal cual. Sin prefijo devuelve solo los
 * dígitos significativos.
 */
export function canonNumero(entrada: string, prefijoPorDefecto?: string): string {
  const t = limpiar(entrada);
  const m = PATRON.exec(t);
  if (!m) return t;
  const prefijo = m[1] || prefijoPorDefecto || "";
  const digitos = m[2] ?? "";
  if (!prefijo) return digitos.replace(/^0+(?=\d)/, "");
  const largo = DIGITOS_ETIQUETA[prefijo] ?? digitos.length;
  return prefijo + (digitos.length < largo ? digitos.padStart(largo, "0") : digitos);
}

export function esNumeroCompleto(n: string): boolean {
  const m = /^([A-Z]{1,3})(\d{4,16})$/.exec(n);
  return !!m && (m[1] ?? "") in PREFIJO_A_ORGANISMO;
}

export function organismoDeNumero(n: string): CodigoOrganismo | null {
  const p = prefijoDe(n);
  return p ? PREFIJO_A_ORGANISMO[p] ?? null : null;
}

/** Clave de búsqueda: prefijo + número sin ceros (igual que la columna `clave` de la base). */
export function claveDe(n: string): string | null {
  const m = PATRON.exec(limpiar(n));
  if (!m || !m[1]) return null;
  return m[1] + (m[2] ?? "").replace(/^0+(?=\d)/, "");
}

/** Saca el número de un texto escaneado (por si el QR trae un enlace u otro texto alrededor). */
export function extraerNumero(texto: string): string {
  const t = limpiar(texto);
  if (PATRON.test(t)) return t;
  const m = /(PA|[ASR])\d{8,16}/.exec(t);
  return m ? m[0] : t;
}

/** Claves a buscar para lo ingresado: una si trae prefijo, una por prefijo si son solo dígitos. */
export function clavesCandidatas(entrada: string): string[] {
  const t = extraerNumero(entrada);
  const m = PATRON.exec(t);
  if (!m) return [];
  const sinCeros = (m[2] ?? "").replace(/^0+(?=\d)/, "");
  if (m[1]) return m[1] in PREFIJO_A_ORGANISMO ? [m[1] + sinCeros] : [];
  return Object.keys(PREFIJO_A_ORGANISMO).map((p) => p + sinCeros);
}

/** Separa el relleno ("A000000") de la parte significativa ("16812") para mostrarlo. */
export function partesNumero(n: string): { relleno: string; significativo: string } {
  const m = /^([A-Z]+0*)(\d+)$/.exec(n);
  return m ? { relleno: m[1] ?? "", significativo: m[2] ?? "" } : { relleno: "", significativo: n };
}
