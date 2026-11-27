// Número de inventario del Parlamento: letra de organismo + 11 dígitos (ej. A00000016812).
// El QR de la etiqueta contiene exactamente ese texto.

export type CodigoOrganismo = "CA" | "CS" | "CR";

export const LETRA_A_ORGANISMO: Readonly<Record<string, CodigoOrganismo>> = {
  A: "CA",
  S: "CS",
  R: "CR",
};

export const ORGANISMO_A_LETRA: Readonly<Record<CodigoOrganismo, string>> = {
  CA: "A",
  CS: "S",
  CR: "R",
};

export const FORMATO_NUMERO = /^[A-Z][0-9]{11}$/;

/**
 * Normaliza lo que se escribió o escaneó. Con letra (o con `letraPorDefecto`) devuelve
 * el número completo con ceros; sin letra devuelve solo los dígitos significativos.
 * Más de 11 dígitos u otro formato se devuelven tal cual (en mayúsculas, sin espacios).
 */
export function canonNumero(entrada: string, letraPorDefecto?: string): string {
  const t = entrada.toUpperCase().replace(/\s+/g, "");
  const m = /^([A-Z]?)(\d{1,11})$/.exec(t);
  if (!m) return t;
  const letra = m[1] || letraPorDefecto || "";
  const digitos = m[2] ?? "";
  return letra ? letra + digitos.padStart(11, "0") : digitos.replace(/^0+(?=\d)/, "");
}

export function esNumeroCompleto(n: string): boolean {
  return FORMATO_NUMERO.test(n) && n.charAt(0) in LETRA_A_ORGANISMO;
}

export function organismoDeNumero(n: string): CodigoOrganismo | null {
  return LETRA_A_ORGANISMO[n.trim().toUpperCase().charAt(0)] ?? null;
}

/** Números completos que pueden corresponder a lo ingresado (varios si faltó la letra). */
export function candidatos(entrada: string): string[] {
  const t = extraerNumero(entrada);
  if (esNumeroCompleto(t)) return [t];
  if (/^\d{1,11}$/.test(t)) return Object.keys(LETRA_A_ORGANISMO).map((l) => canonNumero(t, l));
  return [];
}

/** Saca el número de un texto escaneado (por si algún día el QR trae un enlace u otro texto). */
export function extraerNumero(texto: string): string {
  const t = texto.trim();
  const directo = canonNumero(t);
  if (esNumeroCompleto(directo) || /^\d{1,11}$/.test(directo)) return directo;
  const m = t.toUpperCase().match(/[ASR]\d{11}/);
  return m ? m[0] : directo;
}

/** Separa el relleno ("A000000") de la parte significativa ("16812") para mostrarlo. */
export function partesNumero(n: string): { relleno: string; significativo: string } {
  const m = /^([A-Z]0*)(\d+)$/.exec(n);
  return m ? { relleno: m[1] ?? "", significativo: m[2] ?? "" } : { relleno: "", significativo: n };
}
