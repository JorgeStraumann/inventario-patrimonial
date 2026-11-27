// Fotos: se achican y se re-codifican en el teléfono antes de subir. Re-codificar con canvas
// elimina los metadatos EXIF (incluida la ubicación GPS) y ahorra datos móviles y espacio.

const MAX_LADO = 1600;
const MAX_ENTRADA = 25 * 1024 * 1024;

function cargarImagen(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("No se pudo abrir la imagen."));
    img.src = src;
  });
}

export async function archivoACanvas(archivo: Blob, maxLado = MAX_LADO): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(archivo);
  try {
    const img = await cargarImagen(url);
    const escala = Math.min(1, maxLado / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * escala));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * escala));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("El navegador no permite procesar imágenes.");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasABlob(canvas: HTMLCanvasElement, tipo: string, calidad: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, tipo, calidad));
}

/** Devuelve la foto lista para subir (WebP, o JPEG si el navegador no sabe hacer WebP). */
export async function prepararFoto(archivo: File): Promise<{ blob: Blob; extension: "webp" | "jpg" }> {
  if (!archivo.type.startsWith("image/")) throw new Error("El archivo no es una imagen.");
  if (archivo.size > MAX_ENTRADA) throw new Error("La foto es demasiado grande.");
  const canvas = await archivoACanvas(archivo);
  const webp = await canvasABlob(canvas, "image/webp", 0.82);
  if (webp && webp.type === "image/webp") return { blob: webp, extension: "webp" };
  const jpg = await canvasABlob(canvas, "image/jpeg", 0.85);
  if (!jpg) throw new Error("No se pudo procesar la foto.");
  return { blob: jpg, extension: "jpg" };
}
