// Reportes individuales de una oficina en PDF: la planilla de lo que tiene y el resultado de un inventario.
import { descargarPdf, type ColorPdf } from "./pdf";
import { fmtFechaHora } from "./descarga";
import type { Control, ItemControl } from "./reportes";
import type { BienFila, UbicacionResumen } from "./tipos";

export interface FilaInventarioPdf {
  numero: string;
  color: ColorPdf;
  /** Texto del resultado (Verde, Amarillo, Rojo, Sin leer, No registrado…). */
  resultado: string;
  descripcion: string;
  detalle: string;
}

const ORDEN: Record<ColorPdf, number> = { rojo: 0, amarillo: 1, gris: 2, verde: 3 };

/** Categoría — descripción — marca modelo. */
export function descripcionBien(b: BienFila | undefined, nombreCategoria: (id: string) => string | undefined): string {
  if (!b) return "";
  return [nombreCategoria(b.categoria_id), b.descripcion, [b.marca, b.modelo].filter(Boolean).join(" ")].filter(Boolean).join(" — ");
}

/** Filas de un inventario ya cerrado, a partir de sus lecturas y los bienes involucrados. */
export function filasInventarioCerrado(control: Control, items: ItemControl[], bienes: Map<string, BienFila>,
  nombreCategoria: (id: string) => string | undefined): FilaInventarioPdf[] {
  return items.map((i): FilaInventarioPdf => {
    const b = i.bien_id ? bienes.get(i.bien_id) : undefined;
    const color: ColorPdf = i.resultado === "encontrado" ? "verde" : i.resultado === "sobrante" ? "amarillo" : i.resultado === "faltante" ? "rojo" : "gris";
    return {
      numero: i.numero,
      color,
      resultado: RESULTADO[color],
      descripcion: i.resultado === "no_registrado" ? "No está registrado en el inventario" : descripcionBien(b, nombreCategoria),
      detalle: i.accion === "trasladado" ? `Pasado a ${control.ubicacion_nombre}` : i.accion === "enviado_a_nube" ? "Enviado a la nube de inventarios"
        : i.manual ? "Marcado a mano" : "",
    };
  });
}

const RESULTADO: Record<ColorPdf, string> = { verde: "Verde", amarillo: "Amarillo", rojo: "Rojo", gris: "No registrado" };

export async function pdfInventario(control: Control, filas: FilaInventarioPdf[], o: { usuario?: string; ubicacion?: UbicacionResumen | null }): Promise<void> {
  const ordenadas = [...filas].sort((a, b) => ORDEN[a.color] - ORDEN[b.color] || a.numero.localeCompare(b.numero));
  const cuenta = (c: ColorPdf) => filas.filter((f) => f.color === c).length;
  const abierto = control.estado === "abierto";
  await descargarPdf({
    archivo: `inventario-${control.nro}-${control.ubicacion_nombre}`,
    titulo: `Inventario N° ${control.nro}: ${control.ubicacion_nombre}`,
    lineas: [
      [o.ubicacion?.piso, o.ubicacion?.edificio].filter(Boolean).join(" · "),
      `Iniciado el ${fmtFechaHora(control.iniciado_en)}${o.usuario ? ` por ${o.usuario}` : ""}` +
        (abierto ? " · EN CURSO (todavía no se cerró)" : ` · Cerrado el ${fmtFechaHora(control.cerrado_en ?? control.iniciado_en)}`),
    ].filter(Boolean),
    resumen: [
      { texto: `Esperados: ${control.esperados}` },
      { texto: `Verdes: ${cuenta("verde")}`, color: "verde" },
      { texto: `Amarillos: ${cuenta("amarillo")}`, color: "amarillo" },
      abierto ? { texto: `Sin leer: ${filas.filter((f) => f.resultado === "Sin leer").length}`, color: "gris" }
        : { texto: `Rojos: ${cuenta("rojo")}`, color: "rojo" },
      { texto: `No registrados: ${filas.filter((f) => f.resultado === "No registrado").length}`, color: "gris" },
    ],
    columnas: [
      { titulo: "Resultado", ancho: 24 },
      { titulo: "Número", ancho: 34, mono: true },
      { titulo: "Bien" },
      { titulo: "Observación", ancho: 46 },
    ],
    filas: ordenadas.map((f) => [f.resultado, f.numero, f.descripcion, f.detalle]),
    colores: ordenadas.map((f) => f.color),
    firmas: ["Realizó el inventario", "Responsable de la oficina"],
  });
}

export async function pdfPlanilla(ubicacion: UbicacionResumen, bienes: BienFila[], nombreCategoria: (id: string) => string | undefined): Promise<void> {
  await descargarPdf({
    archivo: `planilla-${ubicacion.nombre}`,
    titulo: `Planilla de control: ${ubicacion.nombre}`,
    lineas: [[ubicacion.piso, ubicacion.edificio, `${bienes.length} ${bienes.length === 1 ? "bien registrado" : "bienes registrados"}`].filter(Boolean).join(" · ")],
    columnas: [
      { titulo: "", ancho: 8, alinear: "center" },
      { titulo: "Número", ancho: 34, mono: true },
      { titulo: "Categoría", ancho: 34 },
      { titulo: "Descripción" },
      { titulo: "Marca / modelo", ancho: 38 },
      { titulo: "Serie", ancho: 28 },
      { titulo: "Situación", ancho: 36 },
    ],
    filas: bienes.map((b) => ["", b.numero, nombreCategoria(b.categoria_id) ?? "", b.descripcion, [b.marca, b.modelo].filter(Boolean).join(" "), b.serie, b.detalle_ubicacion]),
    casillas: true,
    horizontal: true,
    firmas: ["Controló", "Responsable de la oficina"],
  });
}

/** Lo que muestra el listado con los filtros aplicados (ej. todo lo de una oficina). */
export async function pdfListado(titulo: string, lineas: string[], bienes: BienFila[], nombreCategoria: (id: string) => string | undefined,
  conUbicacion: boolean): Promise<void> {
  await descargarPdf({
    archivo: titulo,
    titulo,
    lineas: [...lineas, `${bienes.length} ${bienes.length === 1 ? "bien" : "bienes"}`],
    columnas: [
      { titulo: "Número", ancho: 34, mono: true },
      { titulo: "Categoría", ancho: 34 },
      { titulo: "Descripción" },
      { titulo: "Marca / modelo", ancho: 38 },
      { titulo: "Serie", ancho: 28 },
      ...(conUbicacion ? [{ titulo: "Ubicación", ancho: 40 }] : []),
      { titulo: "Situación", ancho: 32 },
    ],
    filas: bienes.map((b) => [b.numero, nombreCategoria(b.categoria_id) ?? "", b.descripcion, [b.marca, b.modelo].filter(Boolean).join(" "), b.serie,
      ...(conUbicacion ? [b.ubicacion?.nombre ?? ""] : []), b.detalle_ubicacion]),
    horizontal: true,
  });
}
