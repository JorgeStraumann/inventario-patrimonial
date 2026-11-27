// Planilla CSV para Excel en español: separador ";" y BOM para que respete los acentos.

export function celdaCsv(valor: unknown): string {
  const s = valor === null || valor === undefined ? "" : String(valor);
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function armarCsv(encabezados: string[], filas: unknown[][]): string {
  const lineas = [encabezados, ...filas].map((f) => f.map(celdaCsv).join(";"));
  return "﻿" + lineas.join("\r\n");
}
