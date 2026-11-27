import { describe, expect, it } from "vitest";
import { canonNumero, claveDe, clavesCandidatas, esNumeroCompleto, extraerNumero, organismoDeNumero, partesNumero } from "./numero";

describe("canonNumero", () => {
  it("respeta un número completo de 11 dígitos", () => {
    expect(canonNumero("A00000016812")).toBe("A00000016812");
  });
  it("respeta las etiquetas viejas de 15 dígitos", () => {
    expect(canonNumero("A000000000009330")).toBe("A000000000009330");
  });
  it("completa ceros según el prefijo", () => {
    expect(canonNumero(" s16812 ")).toBe("S00000016812");
    expect(canonNumero("pa1046")).toBe("PA0000001046");
  });
  it("usa el prefijo por defecto si falta", () => {
    expect(canonNumero("16812", "R")).toBe("R00000016812");
  });
  it("sin prefijo devuelve solo los dígitos significativos", () => {
    expect(canonNumero("0016812")).toBe("16812");
  });
});

describe("validación y organismo", () => {
  it("acepta los tres formatos reales", () => {
    expect(esNumeroCompleto("A00000016812")).toBe(true);
    expect(esNumeroCompleto("S000000000005401")).toBe(true);
    expect(esNumeroCompleto("PA0000001046")).toBe(true);
  });
  it("rechaza prefijos desconocidos o números sin prefijo", () => {
    expect(esNumeroCompleto("X00000016812")).toBe(false);
    expect(esNumeroCompleto("LR00000007143")).toBe(false);
    expect(esNumeroCompleto("3634")).toBe(false);
  });
  it("deduce el organismo por el prefijo", () => {
    expect(organismoDeNumero("A00000016812")).toBe("CA");
    expect(organismoDeNumero("S00000000001")).toBe("CS");
    expect(organismoDeNumero("R00000000001")).toBe("CR");
    expect(organismoDeNumero("PA0000001046")).toBe("PA");
    expect(organismoDeNumero("Z1")).toBeNull();
  });
});

describe("búsqueda por clave", () => {
  it("la clave no depende del largo de la etiqueta", () => {
    expect(claveDe("A000000000009330")).toBe("A9330");
    expect(claveDe("A00000009330")).toBe("A9330");
    expect(claveDe("PA0000001046")).toBe("PA1046");
  });
  it("un número con prefijo da una sola clave", () => {
    expect(clavesCandidatas("A00000016812")).toEqual(["A16812"]);
    expect(clavesCandidatas("a9330")).toEqual(["A9330"]);
  });
  it("solo dígitos da una clave por prefijo", () => {
    expect(clavesCandidatas("0016812")).toEqual(["A16812", "S16812", "R16812", "PA16812"]);
  });
  it("texto sin número no da claves", () => {
    expect(clavesCandidatas("hola")).toEqual([]);
  });
});

describe("extraerNumero", () => {
  it("toma el número aunque venga dentro de otro texto", () => {
    expect(extraerNumero("https://inventario.example/item/S00000000123")).toBe("S00000000123");
    expect(extraerNumero("Cuadro PA0000001046 sala")).toBe("PA0000001046");
  });
});

describe("partesNumero", () => {
  it("separa el relleno", () => {
    expect(partesNumero("A00000016812")).toEqual({ relleno: "A000000", significativo: "16812" });
    expect(partesNumero("PA0000001046")).toEqual({ relleno: "PA000000", significativo: "1046" });
  });
});
