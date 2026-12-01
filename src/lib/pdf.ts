// Reportes en PDF que se descargan como archivo (sin pasar por el diálogo de impresión).
// jsPDF se carga recién al descargar, para no hacer más pesada la app.
import { fmtFechaHora } from "./descarga";

export type ColorPdf = "verde" | "amarillo" | "rojo" | "gris";

export interface ColumnaPdf {
  titulo: string;
  /** Ancho en mm; si no se indica, se reparte el espacio libre. */
  ancho?: number;
  alinear?: "left" | "center" | "right";
  mono?: boolean;
}

export interface ReportePdf {
  /** Nombre del archivo, sin la fecha ni la extensión. */
  archivo: string;
  titulo: string;
  /** Líneas de detalle debajo del título (ubicación, edificio, fechas…). */
  lineas?: string[];
  /** Totales destacados (ej. "Verdes: 12"), con su color. */
  resumen?: { texto: string; color?: ColorPdf }[];
  columnas: ColumnaPdf[];
  filas: (string | number | null | undefined)[][];
  /** Color de fondo de cada fila (mismo orden que `filas`). */
  colores?: (ColorPdf | null)[];
  /** La primera columna es una casilla vacía para tildar a mano. */
  casillas?: boolean;
  /** Líneas para firmar al final. */
  firmas?: string[];
  horizontal?: boolean;
}

const FONDO: Record<ColorPdf, [number, number, number] | null> = {
  verde: [222, 244, 226],
  amarillo: [255, 241, 200],
  rojo: [251, 221, 221],
  gris: null,
};
const TINTA: Record<ColorPdf, [number, number, number]> = {
  verde: [22, 120, 52],
  amarillo: [150, 100, 0],
  rojo: [180, 30, 30],
  gris: [90, 90, 90],
};

// Caracteres que la fuente estándar del PDF (WinAnsi) sabe dibujar además de Latin-1.
const EXTRA_WINANSI = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
const REEMPLAZOS: Record<string, string> = { "→": "->", "←": "<-", "✓": "", "✔": "", "≥": ">=", "≤": "<=" };

/** Deja el texto en caracteres que el PDF puede mostrar (lo demás se cambia por "?"). */
export function textoPdf(s: string | number | null | undefined): string {
  let out = "";
  for (const ch of String(s ?? "").normalize("NFC")) {
    const c = ch.codePointAt(0) ?? 0;
    if (ch in REEMPLAZOS) out += REEMPLAZOS[ch];
    else if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || EXTRA_WINANSI.has(ch)) out += ch;
    else if (ch === "\n" || ch === "\t") out += " ";
    else if (c >= 0x20) out += "?";
  }
  return out;
}

/** Nombre de archivo sin acentos ni símbolos: "Despacho 12 - Anexo" → "despacho-12-anexo". */
export function nombreArchivo(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "reporte";
}

export async function descargarPdf(r: ReportePdf): Promise<void> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ orientation: r.horizontal ? "landscape" : "portrait", unit: "mm", format: "a4" });
  const ancho = doc.internal.pageSize.getWidth();
  const alto = doc.internal.pageSize.getHeight();
  const margen = 12;
  const emitido = fmtFechaHora(new Date().toISOString());
  let y = margen + 2;

  doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(110);
  doc.text(textoPdf("INVENTARIO PATRIMONIAL · PARLAMENTO DEL URUGUAY"), margen, y);
  y += 6;
  doc.setFont("helvetica", "bold").setFontSize(15).setTextColor(0);
  for (const l of doc.splitTextToSize(textoPdf(r.titulo), ancho - 2 * margen) as string[]) {
    doc.text(l, margen, y);
    y += 6.5;
  }
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(60);
  for (const linea of [...(r.lineas ?? []), `Emitido el ${emitido}`]) {
    for (const l of doc.splitTextToSize(textoPdf(linea), ancho - 2 * margen) as string[]) {
      y += 0.5;
      doc.text(l, margen, y);
      y += 4;
    }
  }
  if (r.resumen?.length) {
    y += 2;
    let x = margen;
    doc.setFont("helvetica", "bold").setFontSize(10);
    for (const item of r.resumen) {
      const t = textoPdf(item.texto);
      const w = doc.getTextWidth(t);
      if (x + w > ancho - margen) {
        x = margen;
        y += 5.5;
      }
      const [rr, gg, bb] = item.color ? TINTA[item.color] : [0, 0, 0];
      doc.setTextColor(rr, gg, bb);
      doc.text(t, x, y);
      x += w + 7;
    }
    y += 2;
  }
  y += 3;

  const estilosColumnas: Record<number, { cellWidth?: number; halign?: "left" | "center" | "right"; font?: string }> = {};
  r.columnas.forEach((c, i) => {
    estilosColumnas[i] = { ...(c.ancho ? { cellWidth: c.ancho } : {}), ...(c.alinear ? { halign: c.alinear } : {}), ...(c.mono ? { font: "courier" } : {}) };
  });

  autoTable(doc, {
    startY: y,
    margin: { left: margen, right: margen, top: margen, bottom: 14 },
    head: [r.columnas.map((c) => textoPdf(c.titulo))],
    body: r.filas.map((f) => f.map(textoPdf)),
    theme: "grid",
    showHead: "everyPage",
    rowPageBreak: "avoid",
    styles: { font: "helvetica", fontSize: 8.5, cellPadding: 1.6, textColor: 20, lineColor: [190, 190, 190], lineWidth: 0.2, overflow: "linebreak", valign: "middle" },
    headStyles: { fillColor: [45, 52, 64], textColor: 255, fontStyle: "bold" },
    columnStyles: estilosColumnas,
    didParseCell: (d) => {
      if (d.section !== "body") return;
      const color = r.colores?.[d.row.index];
      const fondo = color ? FONDO[color] : null;
      if (fondo) d.cell.styles.fillColor = fondo;
    },
    didDrawCell: (d) => {
      if (!r.casillas || d.section !== "body" || d.column.index !== 0) return;
      const lado = 3.6;
      doc.setDrawColor(40).setLineWidth(0.3);
      doc.rect(d.cell.x + (d.cell.width - lado) / 2, d.cell.y + (d.cell.height - lado) / 2, lado, lado);
    },
  });

  if (r.firmas?.length) {
    let fy = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;
    if (fy + 32 > alto - 14) {
      doc.addPage();
      fy = margen;
    }
    fy += 24;
    const n = r.firmas.length;
    const hueco = 12;
    const w = (ancho - 2 * margen - hueco * (n - 1)) / n;
    doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(40).setDrawColor(0).setLineWidth(0.3);
    r.firmas.forEach((f, i) => {
      const x = margen + i * (w + hueco);
      doc.line(x, fy, x + w, fy);
      doc.text(textoPdf(f), x, fy + 4.5);
      doc.text("Aclaración y fecha:", x, fy + 10);
    });
  }

  // Pie en todas las páginas: título y número de página.
  const paginas = doc.getNumberOfPages();
  for (let p = 1; p <= paginas; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(120);
    const pie = textoPdf(r.titulo);
    doc.text((doc.splitTextToSize(pie, ancho - 2 * margen - 40) as string[])[0] ?? "", margen, alto - 7);
    doc.text(`Página ${p} de ${paginas}`, ancho - margen, alto - 7, { align: "right" });
  }

  doc.save(`${nombreArchivo(r.archivo)}-${new Date().toISOString().slice(0, 10)}.pdf`);
}
