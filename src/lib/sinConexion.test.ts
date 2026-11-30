import { describe, expect, it } from "vitest";
import { buscarEnLista, esErrorDeRed } from "./sinConexion";

describe("esErrorDeRed", () => {
  it("reconoce cortes de red", () => {
    expect(esErrorDeRed(new TypeError("Failed to fetch"), true)).toBe(true);
    expect(esErrorDeRed({ message: "NetworkError when attempting to fetch resource." }, true)).toBe(true);
    expect(esErrorDeRed(new Error("Load failed"), true)).toBe(true);
  });
  it("sin conexión siempre es error de red", () => {
    expect(esErrorDeRed(new Error("cualquier cosa"), false)).toBe(true);
  });
  it("no confunde errores de datos o permisos", () => {
    expect(esErrorDeRed({ message: "new row violates row-level security policy", code: "42501" }, true)).toBe(false);
  });
});

describe("buscarEnLista", () => {
  const oficina = [{ numero: "A00000016812" }, { numero: "S000000000005401" }, { numero: "PA0000001046" }];
  it("encuentra por número completo, sin ceros o sin letra", () => {
    expect(buscarEnLista("A00000016812", oficina)?.numero).toBe("A00000016812");
    expect(buscarEnLista("S5401", oficina)?.numero).toBe("S000000000005401");
    expect(buscarEnLista("1046", oficina)?.numero).toBe("PA0000001046");
  });
  it("no adivina si no está o es ambiguo", () => {
    expect(buscarEnLista("A00000099999", oficina)).toBeNull();
    expect(buscarEnLista("5401", [{ numero: "A00000005401" }, { numero: "S00000005401" }])).toBeNull();
    expect(buscarEnLista("hola", oficina)).toBeNull();
  });
});

import { conTiempo } from "./sinConexion";
describe("conTiempo", () => {
  it("corta una espera colgada como error de red", async () => {
    const colgada = new Promise<never>(() => undefined);
    await expect(conTiempo(colgada, 20)).rejects.toThrow(/timeout/);
    let error: unknown;
    try { await conTiempo(colgada, 20); } catch (e) { error = e; }
    expect(esErrorDeRed(error, true)).toBe(true);
  });
  it("deja pasar lo que responde a tiempo", async () => {
    await expect(conTiempo(Promise.resolve(5), 100)).resolves.toBe(5);
  });
});
