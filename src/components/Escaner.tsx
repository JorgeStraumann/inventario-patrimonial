import { useEffect, useRef, useState } from "react";
import { leerQr } from "../lib/qr";

/** Cámara a pantalla completa que lee el QR sola y devuelve el texto. */
export function Escaner({ onLeer, onCerrar }: { onLeer: (texto: string) => void; onCerrar: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const cbLeer = useRef(onLeer);
  cbLeer.current = onLeer;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let vivo = true;
    const canvas = document.createElement("canvas");

    async function iniciar() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError("Este navegador no permite usar la cámara. Usá el lector o escribí el número.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (e) {
        const nombre = e instanceof DOMException ? e.name : "";
        setError(nombre === "NotAllowedError"
          ? "No hay permiso para usar la cámara. Habilitalo en la configuración del navegador para este sitio."
          : "No se pudo abrir la cámara.");
        return;
      }
      if (!vivo || !video.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      video.current.srcObject = stream;
      await video.current.play().catch(() => undefined);
      void ciclo();
    }

    async function ciclo() {
      const v = video.current;
      if (!vivo || !v) return;
      if (v.readyState >= 2 && v.videoWidth) {
        // Se analiza el centro del cuadro, donde está la guía, a una resolución moderada.
        const lado = Math.min(v.videoWidth, v.videoHeight) * 0.8;
        const sx = (v.videoWidth - lado) / 2;
        const sy = (v.videoHeight - lado) / 2;
        const salida = Math.min(640, lado);
        canvas.width = salida;
        canvas.height = salida;
        canvas.getContext("2d", { willReadFrequently: true })?.drawImage(v, sx, sy, lado, lado, 0, 0, salida, salida);
        const texto = await leerQr(canvas);
        if (texto && vivo) {
          navigator.vibrate?.(80);
          cbLeer.current(texto);
          return;
        }
      }
      timer = window.setTimeout(() => void ciclo(), 180);
    }

    void iniciar();
    return () => {
      vivo = false;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCerrar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCerrar]);

  return (
    <div className="escaner" role="dialog" aria-modal="true" aria-label="Escanear QR con la cámara">
      <video ref={video} playsInline muted />
      <div className="escaner-guia" aria-hidden="true" />
      <div className="escaner-pie">
        <p>{error ?? "Apuntá al QR de la etiqueta. Se lee solo."}</p>
        <button type="button" className="btn" onClick={onCerrar}>Cerrar</button>
      </div>
    </div>
  );
}
