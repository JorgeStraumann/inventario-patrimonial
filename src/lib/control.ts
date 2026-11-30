import type { ResultadoControl } from "./reportes";

/**
 * Resultado de escanear un bien durante el control de una ubicación:
 * encontrado (está registrado acá), sobrante (registrado en otro lugar) o no registrado.
 */
export function clasificarEscaneo(bien: { ubicacion_id: string | null } | null, ubicacionControl: string): ResultadoControl {
  if (!bien) return "no_registrado";
  return bien.ubicacion_id === ubicacionControl ? "encontrado" : "sobrante";
}

export const TEXTO_RESULTADO: Readonly<Record<ResultadoControl, string>> = {
  encontrado: "Encontrado",
  sobrante: "De otra ubicación",
  no_registrado: "No registrado",
  faltante: "Faltante",
};

/** Avance del control: porcentaje encontrado de lo esperado (0-100). */
export function avance(encontrados: number, esperados: number): number {
  if (esperados <= 0) return encontrados > 0 ? 100 : 0;
  return Math.min(100, Math.round((encontrados / esperados) * 100));
}
