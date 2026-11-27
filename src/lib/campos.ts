// Campos propios de cada categoría (medidas de una alfombra, modelo de una silla, etc.).
// Vienen de la base como JSON, así que se validan antes de usarlos.

export type TipoCampo = "texto" | "numero" | "opciones";

export interface Campo {
  clave: string;
  etiqueta: string;
  tipo: TipoCampo;
  unidad?: string;
  opciones?: string[];
}

export type Atributos = Record<string, string | number>;

const TIPOS: readonly TipoCampo[] = ["texto", "numero", "opciones"];

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function parsearCampos(valor: unknown): Campo[] {
  if (!Array.isArray(valor)) return [];
  const campos: Campo[] = [];
  for (const v of valor) {
    if (!esObjeto(v)) continue;
    const { clave, etiqueta, tipo, unidad, opciones } = v;
    if (typeof clave !== "string" || typeof etiqueta !== "string") continue;
    if (typeof tipo !== "string" || !TIPOS.includes(tipo as TipoCampo)) continue;
    const campo: Campo = { clave, etiqueta, tipo: tipo as TipoCampo };
    if (typeof unidad === "string" && unidad) campo.unidad = unidad;
    if (Array.isArray(opciones)) campo.opciones = opciones.filter((o): o is string => typeof o === "string");
    campos.push(campo);
  }
  return campos;
}

export function parsearAtributos(valor: unknown): Atributos {
  if (!esObjeto(valor)) return {};
  const out: Atributos = {};
  for (const [k, v] of Object.entries(valor)) {
    if (typeof v === "string" || (typeof v === "number" && Number.isFinite(v))) out[k] = v;
  }
  return out;
}

/** Clave técnica a partir de la etiqueta: "Ancho (cm)" → "ancho_cm". */
export function claveDesdeEtiqueta(etiqueta: string): string {
  return etiqueta
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

/** Valor listo para mostrar, con su unidad. */
export function mostrarAtributo(campo: Campo, valor: string | number | undefined): string {
  if (valor === undefined || valor === "") return "";
  return campo.unidad ? `${valor} ${campo.unidad}` : String(valor);
}

/** Convierte lo que viene del formulario (siempre texto) al tipo del campo; descarta vacíos. */
export function normalizarAtributos(campos: Campo[], crudos: Record<string, string>): Atributos {
  const out: Atributos = {};
  for (const c of campos) {
    const v = (crudos[c.clave] ?? "").trim();
    if (!v) continue;
    if (c.tipo === "numero") {
      const n = Number(v.replace(",", "."));
      if (Number.isFinite(n)) out[c.clave] = n;
    } else {
      out[c.clave] = v.slice(0, 200);
    }
  }
  return out;
}
