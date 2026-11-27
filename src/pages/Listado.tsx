import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { useSesion } from "../hooks/sesion";
import { Cargando, ListaBienes, useAviso } from "../components/ui";
import { listarBienes, todosLosBienes, type FiltrosListado } from "../lib/datos";
import { armarCsv } from "../lib/csv";
import { mostrarAtributo, parsearAtributos } from "../lib/campos";
import { mensajeError } from "../lib/supabase";
import { ESTADOS, type BienFila } from "../lib/tipos";

const POR_PAGINA = 50;

export function Listado() {
  const { organismos, categorias } = useSesion();
  const avisar = useAviso();
  const [params, setParams] = useSearchParams();
  const filtros: FiltrosListado = {
    texto: params.get("q") ?? "",
    organismo: params.get("organismo") ?? "",
    categoria: params.get("categoria") ?? "",
    estado: params.get("estado") ?? "",
  };
  const [texto, setTexto] = useState(filtros.texto);
  const [filas, setFilas] = useState<BienFila[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [masCargando, setMasCargando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const claveFiltros = JSON.stringify(filtros);

  function cambiar(k: keyof FiltrosListado | "q", valor: string) {
    const p = new URLSearchParams(params);
    if (valor) p.set(k, valor);
    else p.delete(k);
    setParams(p, { replace: true });
  }

  // El buscador de texto espera a que se deje de escribir.
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (texto !== (params.get("q") ?? "")) cambiar("q", texto.trim());
    }, 350);
    return () => window.clearTimeout(t);
  }, [texto]);

  useEffect(() => {
    let vivo = true;
    setFilas(null);
    setError(null);
    listarBienes(JSON.parse(claveFiltros) as FiltrosListado, 0, POR_PAGINA)
      .then((r) => {
        if (!vivo) return;
        setFilas(r.filas);
        setTotal(r.total);
      })
      .catch((e: unknown) => vivo && setError(mensajeError(e)));
    return () => {
      vivo = false;
    };
  }, [claveFiltros]);

  async function verMas() {
    if (!filas) return;
    setMasCargando(true);
    try {
      const r = await listarBienes(filtros, filas.length, POR_PAGINA);
      setFilas([...filas, ...r.filas]);
      setTotal(r.total);
    } catch (e) {
      avisar(mensajeError(e));
    } finally {
      setMasCargando(false);
    }
  }

  async function exportar() {
    setExportando(true);
    try {
      const todos = await todosLosBienes();
      // Una columna por cada campo propio de las categorías.
      const camposExtra = categorias.flatMap((c) => c.campos.map((campo) => ({ cat: c.id, campo })));
      const etiquetasExtra = [...new Set(camposExtra.map((x) => x.campo.etiqueta))];
      const encabezados = ["Número", "Organismo", "Categoría", "Descripción", "Edificio", "Piso", "Despacho / sala", "A cargo de",
        "Estado", "Fecha de alta", "Expediente / OC", "Observaciones", ...etiquetasExtra, "Fotos", "Última modificación"];
      const filasCsv = todos.map((b) => {
        const cat = categorias.find((c) => c.id === b.categoria_id);
        const attrs = parsearAtributos(b.atributos);
        const extra = etiquetasExtra.map((et) => {
          const campo = cat?.campos.find((c) => c.etiqueta === et);
          return campo ? mostrarAtributo(campo, attrs[campo.clave]) : "";
        });
        return [b.numero, organismos.find((o) => o.codigo === b.organismo)?.nombre ?? b.organismo, cat?.nombre ?? "",
          b.descripcion, b.edificio, b.piso, b.despacho, b.responsable, ESTADOS[b.estado], b.fecha_alta ?? "", b.expediente,
          b.observaciones, ...extra, b.bien_fotos?.length ?? 0, new Date(b.actualizado_en).toLocaleString("es-UY")];
      });
      const blob = new Blob([armarCsv(encabezados, filasCsv)], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `inventario-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) {
      avisar(mensajeError(e));
    } finally {
      setExportando(false);
    }
  }

  return (
    <section className="view">
      <div className="panel">
        <div className="list-head">
          <h2>{filas ? `${total} ${total === 1 ? "bien" : "bienes"}` : "Bienes"}</h2>
          <button type="button" className="btn" onClick={() => void exportar()} disabled={exportando}>
            {exportando ? "Preparando…" : "Exportar planilla (CSV)"}
          </button>
        </div>
        <div className="filters">
          <input className="q" type="search" value={texto} onChange={(e) => setTexto(e.target.value)}
            placeholder="Número, despacho, responsable, color…" aria-label="Buscar en el listado" />
          <select value={filtros.organismo} onChange={(e) => cambiar("organismo", e.target.value)} aria-label="Organismo">
            <option value="">Todos los organismos</option>
            {organismos.map((o) => <option key={o.codigo} value={o.codigo}>{o.nombre_corto} ({o.letra})</option>)}
          </select>
          <select value={filtros.categoria} onChange={(e) => cambiar("categoria", e.target.value)} aria-label="Categoría">
            <option value="">Todas las categorías</option>
            {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
          <select value={filtros.estado} onChange={(e) => cambiar("estado", e.target.value)} aria-label="Estado">
            <option value="">Todos los estados</option>
            {Object.entries(ESTADOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </select>
        </div>
      </div>

      {error ? <div className="panel"><p className="err-text">{error}</p></div>
        : filas === null ? <Cargando />
        : filas.length === 0 ? (
          <div className="panel empty">
            <h3>No hay bienes que coincidan</h3>
            <p>Probá con otro texto o sacá algún filtro.</p>
          </div>
        ) : (
          <>
            <ListaBienes bienes={filas} />
            {filas.length < total && (
              <button type="button" className="btn" onClick={() => void verMas()} disabled={masCargando}>
                {masCargando ? "Cargando…" : `Ver más (${total - filas.length} restantes)`}
              </button>
            )}
          </>
        )}
    </section>
  );
}
