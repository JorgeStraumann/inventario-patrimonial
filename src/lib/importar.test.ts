import { describe, expect, it } from "vitest";
import { FormatoNoReconocido, leerHoja, nombreCategoria } from "./importar";

const hoja = [
  ["TODOS LOS ACTIVOS DESDE 2017", null],
  ["FECHA:", new Date("2026-11-27")],
  [],
  ["Registros: 4"],
  ["NOMBRE DEL TIPO", "ID DEL TIPO", "ID DE ACTIVO", "DESCRIPCION", "MARCA", "SERIE", "UBICACION", "DEPOSITO"],
  ["ARTE", 127, "PA0000001046", "LA LEYENDA 1.69 X 0.98", "MONEGAL JOSÉ ", null, null, "-SIN DEPOSITO ASIGNADO-"],
  ["ARTEFACTOS  DE CALEFACCION", "10", "A000000000009330", "  ESTUFA ", null, "X1", "03", "DEPOSITO DE INFORMATICA -1/29"],
  ["ARMARIOS", "55", "A00000006515", "4 PUERTAS", null, null, null, "NUBE INVENTARIOS"],
  ["ARTEFACTOS DE VENTILACION", "12", "A00000006515", "VENTILADOR", null, null, null, "NUBE INVENTARIOS"],
  ["SILLAS", "52", null, "GIRATORIA", null, null, null, "NUBE INVENTARIOS"],
  [null, null, null],
];

describe("leerHoja", () => {
  const r = leerHoja(hoja);

  it("encuentra el encabezado y lee las filas", () => {
    expect(r.filas.map((f) => f.numero)).toEqual(["PA0000001046", "A000000000009330", "A00000006515"]);
  });

  it("mapea columnas, limpia espacios y conserva el código de ubicación anterior", () => {
    expect(r.filas[1]).toEqual({
      fila: 7, numero: "A000000000009330", tipo: "Artefactos de calefaccion", tipo_codigo: "10",
      descripcion: "ESTUFA", marca: "", serie: "X1", ubicacion: "DEPOSITO DE INFORMATICA -1/29",
      origen: { codigo_ubicacion: "03" },
    });
    expect(r.filas[0]?.tipo_codigo).toBe("127");
    expect(r.filas[0]?.marca).toBe("MONEGAL JOSÉ");
  });

  it("informa números repetidos e importa solo la primera aparición", () => {
    expect(r.repetidos).toEqual([{ numero: "A00000006515", filas: [8, 9] }]);
  });

  it("informa filas sin número", () => {
    expect(r.sinNumero).toEqual([10]);
  });

  it("rechaza un Excel que no es el reporte esperado", () => {
    expect(() => leerHoja([["A", "B"], [1, 2]])).toThrow(FormatoNoReconocido);
  });
});

describe("nombreCategoria", () => {
  it("pasa a minúsculas con mayúscula inicial", () => {
    expect(nombreCategoria("ADORNOS  EN GENERAL")).toBe("Adornos en general");
  });
});
