import type { CodigoOrganismo } from "./numero";

export type Rol = "admin" | "editor" | "consulta";
export type Estado = "bueno" | "regular" | "malo" | "baja";

export const ESTADOS: Readonly<Record<Estado, string>> = {
  bueno: "Bueno",
  regular: "Regular",
  malo: "Malo",
  baja: "Dado de baja",
};

/** Unidades ejecutoras del sistema anterior. */
export const UNIDADES: Readonly<Record<string, string>> = {
  CA: "Comisión Administrativa",
  CSS: "Cámara de Senadores",
  CRR: "Cámara de Representantes",
};

/** Situaciones que se usaban en el sistema anterior (campo "Ubicación"). */
export const SITUACIONES = [
  "NO SE ENCONTRO EN EL LUGAR",
  "FUTURAS DONACIONES",
  "ESTACION DE TRABAJO",
  "MAL INGRESADO",
  "ETIQUETA ROTA",
  "CONSERVACION EDILICIA",
];

export const nombreUnidad = (codigo: string) => UNIDADES[codigo] ?? codigo;

export const ROLES: Readonly<Record<Rol, string>> = {
  admin: "Administrador",
  editor: "Editor",
  consulta: "Consulta",
};

export interface Organismo {
  codigo: CodigoOrganismo;
  prefijo: string;
  nombre: string;
  nombre_corto: string;
}

export interface CategoriaFila {
  id: string;
  nombre: string;
  campos: unknown;
  activa: boolean;
  codigo_externo: string | null;
}

/** Texto de una ubicación para mostrar: "137 PRESIDENCIA CCRR · 1er piso · Palacio Legislativo". */
export function textoUbicacion(u: Pick<Ubicacion, "nombre" | "piso" | "edificio"> | null | undefined): string {
  return u ? [u.nombre, u.piso, u.edificio].filter(Boolean).join(" · ") : "";
}

export interface Ubicacion {
  id: string;
  nombre: string;
  edificio: string;
  piso: string;
  virtual: boolean;
  activa: boolean;
}

export type UbicacionResumen = Pick<Ubicacion, "id" | "nombre" | "edificio" | "piso" | "virtual">;

export interface FotoFila {
  id: string;
  ruta: string;
  orden: number;
}

export interface BienFila {
  id: string;
  numero: string;
  organismo: CodigoOrganismo;
  categoria_id: string;
  descripcion: string;
  marca: string;
  modelo: string;
  serie: string;
  ubicacion_id: string | null;
  ubicacion?: UbicacionResumen | null;
  detalle_ubicacion: string;
  unidad_ejecutora: string;
  responsable: string;
  estado: Estado;
  atributos: unknown;
  origen: Record<string, unknown> | null;
  numeros_anteriores?: string[];
  fecha_alta: string | null;
  expediente: string;
  observaciones: string;
  qr_texto: string;
  creado_en: string;
  creado_por: string | null;
  actualizado_en: string;
  actualizado_por: string | null;
  bien_fotos?: FotoFila[];
}

export interface Movimiento {
  id: number;
  fecha: string;
  tipo: "alta" | "traslado" | "correccion" | "importacion" | "renumeracion";
  ubicacion_id: string | null;
  ubicacion_nombre: string;
  responsable: string;
  nota: string;
  usuario: string | null;
  remito_id?: string | null;
}

export interface Perfil {
  id: string;
  nombre: string;
  rol: Rol;
  activo: boolean;
}

export interface UsuarioAdmin extends Perfil {
  email: string;
  creado_en: string;
}

/** Datos editables de un bien (lo que manda el formulario). */
export interface BienEntrada {
  numero: string;
  categoria_id: string;
  descripcion: string;
  marca: string;
  modelo: string;
  serie: string;
  ubicacion_id: string;
  detalle_ubicacion: string;
  unidad_ejecutora: string;
  responsable: string;
  estado: Estado;
  atributos: Record<string, string | number>;
  fecha_alta: string | null;
  expediente: string;
  observaciones: string;
  qr_texto: string;
}
