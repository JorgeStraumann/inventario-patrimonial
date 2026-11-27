import { useEffect, useRef, useState } from "react";
import { DetectorLector } from "../lib/lector";

/** Evento que recibe el formulario cuando se escanea estando en él. */
export const EVENTO_LECTOR = "inventario:lector";

function esCampoDeTexto(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT";
}

/**
 * Escucha el lector de QR en modo teclado cuando el foco NO está en un campo de texto
 * (si está en un campo, el lector escribe ahí como un teclado común).
 */
export function useLectorTeclado(alLeer: (texto: string) => void, activo = true): void {
  const cb = useRef(alLeer);
  cb.current = alLeer;

  useEffect(() => {
    if (!activo) return;
    const det = new DetectorLector();
    let timer: number | undefined;

    function onKey(e: KeyboardEvent) {
      if (esCampoDeTexto(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const ahora = performance.now();
      const leido = det.tecla(e.key, ahora);
      if (leido) {
        e.preventDefault();
        window.clearTimeout(timer);
        cb.current(leido);
        return;
      }
      if (det.enCurso) {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          const t = det.vaciarSiInactivo(performance.now());
          if (t) cb.current(t);
        }, 250);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(timer);
    };
  }, [activo]);
}

/** Si el navegador tiene el foco (si no, el lector no puede "teclear" en la app). */
export function useConFoco(): boolean {
  const [foco, setFoco] = useState<boolean>(() => document.hasFocus());
  useEffect(() => {
    const actualizar = () => setFoco(document.hasFocus());
    window.addEventListener("focus", actualizar);
    window.addEventListener("blur", actualizar);
    document.addEventListener("visibilitychange", actualizar);
    return () => {
      window.removeEventListener("focus", actualizar);
      window.removeEventListener("blur", actualizar);
      document.removeEventListener("visibilitychange", actualizar);
    };
  }, [setFoco]);
  return foco;
}

