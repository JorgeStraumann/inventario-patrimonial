import { describe, expect, it } from "vitest";
import { centro, colorDeZona, filtrarZonas, resumirZonas, sugerirUbicaciones, validarPaquete } from "./planos";

const base = { estado: null, ubicacion_id: null, control_estado: null, control_cerrado: null, control_iniciado: null } as const;
const hoy = new Date("2026-12-09T12:00:00Z");

describe("colorDeZona", () => {
  it("sin marca ni ubicación queda en rojo", () => {
    expect(colorDeZona(base, hoy)).toMatchObject({ color: "rojo", automatico: true });
  });
  it("la marca a mano manda", () => {
    expect(colorDeZona({ ...base, estado: "no_aplica", ubicacion_id: "u", control_estado: "cerrado", control_cerrado: "2026-12-01T00:00:00Z" }, hoy))
      .toMatchObject({ color: "no_aplica", automatico: false });
  });
  it("sigue los inventarios de la ubicación", () => {
    expect(colorDeZona({ ...base, ubicacion_id: "u", control_estado: "abierto", control_iniciado: "2026-12-08T10:00:00Z" }, hoy).color).toBe("amarillo");
    expect(colorDeZona({ ...base, ubicacion_id: "u", control_estado: "cerrado", control_cerrado: "2026-03-01T10:00:00Z" }, hoy).color).toBe("verde");
    expect(colorDeZona({ ...base, ubicacion_id: "u", control_estado: "cerrado", control_cerrado: "2025-11-01T10:00:00Z" }, hoy).color).toBe("rojo");
    expect(colorDeZona({ ...base, ubicacion_id: "u" }, hoy).color).toBe("rojo");
  });
});

describe("resumen y búsqueda", () => {
  it("el avance no cuenta las zonas que no aplican", () => {
    expect(resumirZonas(["verde", "verde", "rojo", "no_aplica", "amarillo"])).toMatchObject({ total: 5, verde: 2, avance: 50 });
    expect(resumirZonas([]).avance).toBe(0);
  });
  it("busca por número exacto o por nombre sin tildes", () => {
    const zs = [{ codigo: "105", nombre: "Núñez, Gerardo", ubicacion_nombre: null }, { codigo: "1105", nombre: "", ubicacion_nombre: "Sala" }];
    expect(filtrarZonas(zs, "105").map((z) => z.codigo)).toEqual(["105", "1105"]);
    expect(filtrarZonas(zs, "nunez").map((z) => z.codigo)).toEqual(["105"]);
    expect(filtrarZonas(zs, "sala").map((z) => z.codigo)).toEqual(["1105"]);
  });
  it("sugiere ubicaciones con el número como palabra suelta", () => {
    const us = [
      { id: "1", nombre: "Despacho 105", edificio: "Anexo Palacio Legislativo", virtual: false, activa: true },
      { id: "2", nombre: "Despacho 1050", edificio: "Anexo Palacio Legislativo", virtual: false, activa: true },
      { id: "3", nombre: "105 NUÑEZ", edificio: "Palacio Legislativo", virtual: false, activa: true },
      { id: "4", nombre: "NUBE 105", edificio: "", virtual: true, activa: true },
    ];
    expect(sugerirUbicaciones({ codigo: "105", nombre: "" }, "Anexo Palacio Legislativo", us).map((u) => u.id)).toEqual(["1", "3"]);
  });
  it("centro de un polígono", () => {
    expect(centro([[0, 0], [10, 0], [10, 10], [0, 10]])).toEqual([5, 5]);
  });
});

describe("validarPaquete", () => {
  const plano = { clave: "anexo-1", edificio: "Anexo", piso: "1", orden: 0, ancho: 10, alto: 10, imagen: "data:image/webp;base64,AAAA",
    zonas: [{ codigo: "101", nombre: "X", poligono: [[0, 0], [1, 0], [1, 1]], x: 0, y: 0 }] };
  it("acepta un paquete bien armado", () => {
    expect(validarPaquete({ formato: "planos-parlamento", version: 1, planos: [plano] })[0]?.zonas[0]?.punto).toBe(false);
  });
  it("rechaza otros archivos y zonas rotas", () => {
    expect(() => validarPaquete({ planos: [] })).toThrow(/paquete de planos/);
    expect(() => validarPaquete({ formato: "planos-parlamento", planos: [{ ...plano, clave: "../x" }] })).toThrow(/incompleto/);
    expect(() => validarPaquete({ formato: "planos-parlamento", planos: [{ ...plano, zonas: [{ codigo: "1", poligono: [[0, 0]], x: 0, y: 0 }] }] }))
      .toThrow(/mal armada/);
  });
});
