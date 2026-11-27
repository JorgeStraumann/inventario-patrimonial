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
      descripcion: "ESTUFA", marca: "", modelo: "", serie: "X1", ubicacion: "DEPOSITO DE INFORMATICA -1/29",
      sucursal: "", unidad_ejecutora: "", detalle_ubicacion: "NO SE ENCONTRO EN EL LUGAR",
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

describe("leerHoja con el reporte por unidad ejecutora", () => {
  const r = leerHoja([
    ["TODOS POR UNI. EJECUTORA (POR NOMBRE)"],
    ["UNIDAD EJECUTORA:", "CRR", "REPRESENTATES"],
    ["Registros: 2"],
    ["TIPO", "ID", "SERIE", "DESCRIPCION", "MARCA", "MODELO", "SUCURSAL", "DEPOSITO", "UBICACION", "UNI.EJECUTORA", "IMAGEN"],
    ["ESCRITORIO", "S000000000005564", null, "DE MADERA", null, null, "PALACIO LEGISLATIVO ", "S82 SAS", null, "CRR", "NO"],
    ["ACCESORIOS DE FOTOGRAFIA ", "R00000007065", "S016818055J", "LENTE", "SONY", "FE 24-70", "TALLERS HOCQUART", "31B INFORMACIÓN", "NO SE ENCONTRO EN EL LUGAR", "CRR", "SI"],
  ]);
  it("lee las columnas de este formato", () => {
    expect(r.filas[1]).toEqual({
      fila: 6, numero: "R00000007065", tipo: "Accesorios de fotografia", tipo_codigo: "", descripcion: "LENTE",
      marca: "SONY", modelo: "FE 24-70", serie: "S016818055J", ubicacion: "31B INFORMACIÓN", sucursal: "Tallers Hocquart",
      unidad_ejecutora: "CRR", detalle_ubicacion: "NO SE ENCONTRO EN EL LUGAR",
      origen: { codigo_ubicacion: "NO SE ENCONTRO EN EL LUGAR", imagen: "SI" },
    });
    expect(r.filas[0]?.sucursal).toBe("Palacio Legislativo");
    expect(r.filas[0]?.origen).toBeNull();
  });
});

describe("nombreCategoria", () => {
  it("pasa a minúsculas con mayúscula inicial", () => {
    expect(nombreCategoria("ADORNOS  EN GENERAL")).toBe("Adornos en general");
  });
});
