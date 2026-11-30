import { describe, expect, it } from "vitest";
import { armarCsv, celdaCsv } from "./csv";

describe("csv", () => {
  it("escapa separadores, comillas y saltos", () => {
    expect(celdaCsv('Sala "A"; 2do')).toBe('"Sala ""A""; 2do"');
    expect(celdaCsv("simple")).toBe("simple");
    expect(celdaCsv(null)).toBe("");
  });
  it("arma la planilla con BOM", () => {
    expect(armarCsv(["Número", "Piso"], [["A00000016812", 2]])).toBe("﻿Número;Piso\r\nA00000016812;2");
  });
});

import { rangoMes } from "./descarga";
describe("rangoMes", () => {
  it("devuelve el primer y último día del mes", () => {
    expect(rangoMes("2026-02")).toEqual({ desde: "2026-02-01", hasta: "2026-02-28" });
    expect(rangoMes("2026-12")).toEqual({ desde: "2026-12-01", hasta: "2026-12-31" });
  });
});
