import { describe, expect, it } from "vitest";
import { canonNumero, candidatos, esNumeroCompleto, extraerNumero, organismoDeNumero, partesNumero } from "./numero";

describe("canonNumero", () => {
  it("respeta un número completo", () => {
    expect(canonNumero("A00000016812")).toBe("A00000016812");
  });
  it("completa ceros y mayúscula", () => {
    expect(canonNumero(" s16812 ")).toBe("S00000016812");
  });
  it("usa la letra por defecto si falta", () => {
    expect(canonNumero("16812", "R")).toBe("R00000016812");
  });
  it("sin letra devuelve solo los dígitos significativos", () => {
    expect(canonNumero("0016812")).toBe("16812");
  });
  it("no recorta números con dígitos de más", () => {
    expect(canonNumero("A000000168120")).toBe("A000000168120");
  });
});

describe("validación y organismo", () => {
  it("reconoce números completos de organismos conocidos", () => {
    expect(esNumeroCompleto("A00000016812")).toBe(true);
    expect(esNumeroCompleto("X00000016812")).toBe(false);
    expect(esNumeroCompleto("A0000016812")).toBe(false);
  });
  it("deduce el organismo por la letra", () => {
    expect(organismoDeNumero("A00000016812")).toBe("CA");
    expect(organismoDeNumero("S00000000001")).toBe("CS");
    expect(organismoDeNumero("R00000000001")).toBe("CR");
    expect(organismoDeNumero("Z1")).toBeNull();
  });
});

describe("candidatos", () => {
  it("un número completo da un solo candidato", () => {
    expect(candidatos("A00000016812")).toEqual(["A00000016812"]);
  });
  it("solo dígitos da uno por organismo", () => {
    expect(candidatos("16812")).toEqual(["A00000016812", "S00000016812", "R00000016812"]);
  });
  it("texto sin número no da candidatos", () => {
    expect(candidatos("hola")).toEqual([]);
  });
});

describe("extraerNumero", () => {
  it("toma el número aunque venga dentro de otro texto", () => {
    expect(extraerNumero("https://inventario.example/item/S00000000123")).toBe("S00000000123");
  });
});

describe("partesNumero", () => {
  it("separa el relleno", () => {
    expect(partesNumero("A00000016812")).toEqual({ relleno: "A000000", significativo: "16812" });
  });
});
