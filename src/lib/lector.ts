// Detección de lecturas de un lector de QR/código de barras en "modo teclado"
// (por ejemplo los Bluebird): el lector teclea el código muy rápido y termina con Enter o Tab.
// Una persona escribiendo nunca llega a esa velocidad, así que se distingue por el tiempo.

export interface OpcionesLector {
  /** Máximo de milisegundos entre teclas para considerarlas parte de la misma lectura. */
  maxEntreTeclas?: number;
  /** Largo mínimo de una lectura válida. */
  minLargo?: number;
}

export class DetectorLector {
  private buffer = "";
  private ultima = -Infinity;
  private readonly maxEntreTeclas: number;
  private readonly minLargo: number;

  constructor(opciones: OpcionesLector = {}) {
    this.maxEntreTeclas = opciones.maxEntreTeclas ?? 60;
    this.minLargo = opciones.minLargo ?? 4;
  }

  /**
   * Procesa una tecla. Devuelve el texto leído cuando la ráfaga termina con Enter/Tab,
   * o null mientras tanto.
   */
  tecla(key: string, ahora: number): string | null {
    if (key === "Enter" || key === "Tab") {
      const texto = this.buffer;
      const reciente = ahora - this.ultima <= this.maxEntreTeclas * 5;
      this.buffer = "";
      return texto.length >= this.minLargo && reciente ? texto : null;
    }
    if (key.length !== 1) return null;
    if (ahora - this.ultima > this.maxEntreTeclas) this.buffer = "";
    this.buffer += key;
    this.ultima = ahora;
    return null;
  }

  /** Para lectores configurados sin Enter final: cierra la ráfaga tras un silencio. */
  vaciarSiInactivo(ahora: number, silencioMs = 200): string | null {
    if (!this.buffer || ahora - this.ultima < silencioMs) return null;
    const texto = this.buffer;
    this.buffer = "";
    return texto.length >= this.minLargo ? texto : null;
  }

  get enCurso(): boolean {
    return this.buffer.length > 0;
  }
}
