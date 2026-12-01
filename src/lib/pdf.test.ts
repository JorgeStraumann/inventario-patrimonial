import { describe, expect, it } from "vitest";
import { nombreArchivo, textoPdf } from "./pdf";

describe("textoPdf", () => {
  it("conserva acentos, eñes y signos del español", () => {
    expect(textoPdf("Ñandú — ¿Dónde está? · 2,40 × 1,70 m")).toBe("Ñandú — ¿Dónde está? · 2,40 × 1,70 m");
  });
  it("cambia lo que la fuente del PDF no puede dibujar", () => {
    expect(textoPdf("Pasa → Anexo ✓")).toBe("Pasa -> Anexo ");
    expect(textoPdf("Mesa 会议")).toBe("Mesa ??");
    expect(textoPdf("línea\nnueva")).toBe("línea nueva");
  });
});

describe("nombreArchivo", () => {
  it("deja un nombre de archivo simple", () => {
    expect(nombreArchivo("planilla-Despacho 214 — Sen. Fernández")).toBe("planilla-despacho-214-sen-fernandez");
    expect(nombreArchivo("···")).toBe("reporte");
  });
});
