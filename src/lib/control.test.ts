import { describe, expect, it } from "vitest";
import { avance, clasificarEscaneo } from "./control";

describe("clasificarEscaneo", () => {
  it("encontrado si está registrado en la ubicación del control", () => {
    expect(clasificarEscaneo({ ubicacion_id: "u1" }, "u1")).toBe("encontrado");
  });
  it("de otra ubicación si está registrado en otro lugar o sin ubicación", () => {
    expect(clasificarEscaneo({ ubicacion_id: "u2" }, "u1")).toBe("sobrante");
    expect(clasificarEscaneo({ ubicacion_id: null }, "u1")).toBe("sobrante");
  });
  it("no registrado si el número no existe", () => {
    expect(clasificarEscaneo(null, "u1")).toBe("no_registrado");
  });
});

describe("avance", () => {
  it("calcula el porcentaje sin pasarse de 100", () => {
    expect(avance(3, 4)).toBe(75);
    expect(avance(5, 4)).toBe(100);
    expect(avance(0, 0)).toBe(0);
    expect(avance(2, 0)).toBe(100);
  });
});
