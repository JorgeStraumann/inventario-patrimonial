import { describe, expect, it } from "vitest";
import { DetectorLector } from "./lector";

function teclear(d: DetectorLector, texto: string, inicio: number, paso: number): number {
  let t = inicio;
  for (const c of texto) {
    expect(d.tecla(c, t)).toBeNull();
    t += paso;
  }
  return t;
}

describe("DetectorLector", () => {
  it("reconoce una ráfaga rápida terminada en Enter", () => {
    const d = new DetectorLector();
    const t = teclear(d, "A00000016812", 0, 5);
    expect(d.tecla("Enter", t)).toBe("A00000016812");
  });

  it("ignora a una persona escribiendo despacio", () => {
    const d = new DetectorLector();
    const t = teclear(d, "A0000", 0, 200);
    expect(d.tecla("Enter", t)).toBeNull();
  });

  it("descarta lecturas demasiado cortas", () => {
    const d = new DetectorLector();
    const t = teclear(d, "ab", 0, 5);
    expect(d.tecla("Enter", t)).toBeNull();
  });

  it("cierra la lectura por silencio si el lector no manda Enter", () => {
    const d = new DetectorLector();
    const t = teclear(d, "S00000000001", 0, 5);
    expect(d.vaciarSiInactivo(t + 50)).toBeNull();
    expect(d.vaciarSiInactivo(t + 300)).toBe("S00000000001");
    expect(d.enCurso).toBe(false);
  });

  it("una pausa larga reinicia la lectura", () => {
    const d = new DetectorLector();
    let t = teclear(d, "basura", 0, 5);
    t += 1000;
    t = teclear(d, "R00000000007", t, 5);
    expect(d.tecla("Tab", t)).toBe("R00000000007");
  });
});
