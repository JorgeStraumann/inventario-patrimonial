import { describe, expect, it } from "vitest";
import { claveDesdeEtiqueta, mostrarAtributo, normalizarAtributos, parsearAtributos, parsearCampos } from "./campos";

describe("parsearCampos", () => {
  it("acepta campos válidos y descarta los rotos", () => {
    const campos = parsearCampos([
      { clave: "largo_cm", etiqueta: "Largo", tipo: "numero", unidad: "cm" },
      { clave: "x", etiqueta: "X", tipo: "fecha" },
      "basura",
      { clave: "material", etiqueta: "Material", tipo: "opciones", opciones: ["Lana", 3] },
    ]);
    expect(campos).toEqual([
      { clave: "largo_cm", etiqueta: "Largo", tipo: "numero", unidad: "cm" },
      { clave: "material", etiqueta: "Material", tipo: "opciones", opciones: ["Lana"] },
    ]);
  });
  it("devuelve vacío si no es una lista", () => {
    expect(parsearCampos({})).toEqual([]);
  });
});

describe("atributos", () => {
  it("parsea solo textos y números", () => {
    expect(parsearAtributos({ a: "x", b: 2, c: null, d: [1] })).toEqual({ a: "x", b: 2 });
  });
  it("convierte números con coma y descarta vacíos", () => {
    const campos = parsearCampos([
      { clave: "largo_cm", etiqueta: "Largo", tipo: "numero" },
      { clave: "color", etiqueta: "Color", tipo: "texto" },
    ]);
    expect(normalizarAtributos(campos, { largo_cm: "2,5", color: "  " })).toEqual({ largo_cm: 2.5 });
  });
  it("muestra la unidad", () => {
    expect(mostrarAtributo({ clave: "l", etiqueta: "L", tipo: "numero", unidad: "cm" }, 300)).toBe("300 cm");
  });
});

describe("claveDesdeEtiqueta", () => {
  it("genera claves técnicas", () => {
    expect(claveDesdeEtiqueta("Ancho (cm)")).toBe("ancho_cm");
    expect(claveDesdeEtiqueta("Año de fabricación")).toBe("ano_de_fabricacion");
  });
});
