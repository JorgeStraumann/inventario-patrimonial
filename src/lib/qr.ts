// Lectura de QR desde la cámara. Usa el detector nativo del navegador cuando existe
// (Chrome en Android) y si no, jsQR.

interface CodigoDetectado {
  rawValue: string;
}
interface DetectorNativo {
  detect(fuente: CanvasImageSource): Promise<CodigoDetectado[]>;
}
type ConstructorDetector = new (opciones: { formats: string[] }) => DetectorNativo;

let nativo: DetectorNativo | null | undefined;

function detectorNativo(): DetectorNativo | null {
  if (nativo !== undefined) return nativo;
  const Ctor = (window as unknown as { BarcodeDetector?: ConstructorDetector }).BarcodeDetector;
  try {
    nativo = Ctor ? new Ctor({ formats: ["qr_code"] }) : null;
  } catch {
    nativo = null;
  }
  return nativo;
}

export async function leerQr(canvas: HTMLCanvasElement): Promise<string | null> {
  const det = detectorNativo();
  if (det) {
    try {
      const r = await det.detect(canvas);
      const valor = r[0]?.rawValue;
      if (valor) return valor;
      return null;
    } catch {
      // Si el detector nativo falla, se prueba con jsQR.
    }
  }
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const datos = ctx.getImageData(0, 0, canvas.width, canvas.height);
  // jsQR se carga recién cuando hace falta (pesa ~250 KB).
  const { default: jsQR } = await import("jsqr");
  const r = jsQR(datos.data, canvas.width, canvas.height, { inversionAttempts: "attemptBoth" });
  return r?.data || null;
}
