import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useSesion } from "../hooks/sesion";
import { Cargando, ListaBienes, SelectorEdificio, SelectorUbicacion, useAviso } from "../components/ui";
import { listarBienes, todosLosBienes, type FiltrosListado } from "../lib/datos";
import { armarCsv } from "../lib/csv";
import { mostrarAtributo, parsearAtributos } from "../lib/campos";
import { mensajeError } from "../lib/supabase";
import { pdfListado } from "../lib/pdfReportes";
import { ESTADOS, SITUACIONES, UNIDADES, nombreUnidad, type BienFila } from "../lib/tipos";

const SIN_UBICAR = "Sin ubicar (nube o sin lugar)";

const POR_PAGINA = 50;
/** Más que esto no entra razonablemente en un PDF (serían cientos de páginas). */
const MAX_PDF = 3000;

export function Listado() {
  const { organismos, categorias, ubicaciones, puedeEditar } = useSesion();
  const navegar = useNavigate();
  const [seleccionando, setSeleccionando] = useState(false);
  const [elegidos, setElegidos] = useState<Set<string>>(new Set());
  const [eligiendoTodos, setEligiendoTodos] = useState(false);
  const virtuales = ubicaciones.filter((u) => u.virtual).map((u) => u.id);
  const avisar = useAviso();
  const [params, setParams] = useSearchParams();
  const filtros: FiltrosListado = {
    texto: params.get("q") ?? "",
    organismo: params.get("organismo") ?? "",
    categoria: params.get("categoria") ?? "",
    estado: params.get("estado") ?? "",
    ubicacion: params.get("ubicacion") ?? "",
    unidad: params.get("unidad") ?? "",
    situacion: params.get("situacion") ?? "",
    edificio: params.get("edificio") ?? "",
    desde: params.get("desde") ?? "",
    hasta: params.get("hasta") ?? "",
  };
  const [ubicTexto, setUbicTexto] = useState(() =>
    filtros.ubicacion === "pendientes" ? SIN_UBICAR : ubicaciones.find((u) => u.id === filtros.ubicacion)?.nombre ?? "");
  const [texto, setTexto] = useState(filtros.texto);
  const [filas, setFilas] = useState<BienFila[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [masCargando, setMasCargando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [generandoPdf, setGenerandoPdf] = useState(false);
  const claveFiltros = JSON.stringify(filtros) + virtuales.length;

  function cambiarUbicacion(x: string) {
    setUbicTexto(x);
    const t = x.trim().toLowerCase();
    if (!t) return cambiar("ubicacion", "");
    if (x === SIN_UBICAR) return cambiar("ubicacion", "pendientes");
    const u = ubicaciones.find((y) => y.nombre.toLowerCase() === t);
    if (u) cambiar("ubicacion", u.id);
  }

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
    listarBienes(filtros, 0, POR_PAGINA, virtuales)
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

  async function elegirTodos() {
    setEligiendoTodos(true);
    try {
      const todos: BienFila[] = [];
      for (let desde = 0; desde < 2000; desde += 1000) {
        const r = await listarBienes(filtros, desde, 1000, virtuales);
        todos.push(...r.filas);
        if (r.filas.length < 1000) break;
      }
      setElegidos(new Set(todos.slice(0, 2000).map((b) => b.id)));
      if (total > 2000) avisar("Se seleccionaron los primeros 2000 (máximo por remito).");
    } catch (e) {
      avisar(mensajeError(e));
    } finally {
      setEligiendoTodos(false);
    }
  }

  async function verMas() {
    if (!filas) return;
    setMasCargando(true);
    try {
      const r = await listarBienes(filtros, filas.length, POR_PAGINA, virtuales);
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
      const todos = await todosLosBienes(filtros, virtuales);
      // Una columna por cada campo propio de las categorías.
      const camposExtra = categorias.flatMap((c) => c.campos.map((campo) => ({ cat: c.id, campo })));
      const etiquetasExtra = [...new Set(camposExtra.map((x) => x.campo.etiqueta))];
      const encabezados = ["Número", "Organismo", "Categoría", "Descripción", "Marca / autor", "Modelo", "N° de serie", "Ubicación", "Situación", "Piso",
        "Edificio", "Unidad ejecutora", "A cargo de", "Estado", "Fecha de alta", "Expediente / sol. de gasto", "Observaciones", ...etiquetasExtra,
        "Código de ubicación anterior", "Fotos", "Última modificación"];
      const filasCsv = todos.map((b) => {
        const cat = categorias.find((c) => c.id === b.categoria_id);
        const attrs = parsearAtributos(b.atributos);
        const extra = etiquetasExtra.map((et) => {
          const campo = cat?.campos.find((c) => c.etiqueta === et);
          return campo ? mostrarAtributo(campo, attrs[campo.clave]) : "";
        });
        const codigoAnterior = typeof b.origen?.codigo_ubicacion === "string" ? b.origen.codigo_ubicacion : "";
        return [b.numero, organismos.find((o) => o.codigo === b.organismo)?.nombre ?? b.organismo, cat?.nombre ?? "",
          b.descripcion, b.marca, b.modelo, b.serie, b.ubicacion?.nombre ?? "", b.detalle_ubicacion, b.ubicacion?.piso ?? "", b.ubicacion?.edificio ?? "",
          nombreUnidad(b.unidad_ejecutora), b.responsable, ESTADOS[b.estado], b.fecha_alta ?? "", b.expediente, b.observaciones, ...extra, codigoAnterior,
          b.bien_fotos?.length ?? 0, new Date(b.actualizado_en).toLocaleString("es-UY")];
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

  // PDF de lo que se está viendo (ej. todo lo de una oficina), con los filtros aplicados.
  async function descargarPdf() {
    if (total > MAX_PDF) {
      avisar(`Son ${total.toLocaleString("es-UY")} bienes: el PDF admite hasta ${MAX_PDF.toLocaleString("es-UY")}. Elegí una ubicación u otro filtro.`);
      return;
    }
    setGenerandoPdf(true);
    try {
      const todos = await todosLosBienes(filtros, virtuales);
      const u = ubicaciones.find((x) => x.id === filtros.ubicacion);
      const titulo = u ? `Bienes en ${u.nombre}` : filtros.ubicacion === "pendientes" ? "Bienes sin ubicar" : "Listado de bienes";
      const lineas = [
        u ? [u.piso, u.edificio].filter(Boolean).join(" · ") : "",
        [
          !u && filtros.edificio ? `Edificio: ${filtros.edificio}` : "",
          filtros.organismo ? `Organismo: ${organismos.find((o) => o.codigo === filtros.organismo)?.nombre ?? filtros.organismo}` : "",
          filtros.unidad ? `Unidad: ${nombreUnidad(filtros.unidad)}` : "",
          filtros.categoria ? `Categoría: ${categorias.find((c) => c.id === filtros.categoria)?.nombre ?? ""}` : "",
          filtros.estado ? `Estado: ${ESTADOS[filtros.estado as keyof typeof ESTADOS] ?? filtros.estado}` : "",
          filtros.situacion ? `Situación: ${filtros.situacion}` : "",
          filtros.texto ? `Búsqueda: "${filtros.texto}"` : "",
          filtros.desde || filtros.hasta ? `Registrados ${filtros.desde ? `desde ${filtros.desde}` : ""} ${filtros.hasta ? `hasta ${filtros.hasta}` : ""}`.trim() : "",
        ].filter(Boolean).join(" · "),
      ].filter(Boolean);
      const cat = new Map(categorias.map((c) => [c.id, c.nombre]));
      const ordenados = [...todos].sort((a, b) =>
        (u ? 0 : (a.ubicacion?.nombre ?? "").localeCompare(b.ubicacion?.nombre ?? "", "es"))
        || (cat.get(a.categoria_id) ?? "").localeCompare(cat.get(b.categoria_id) ?? "", "es") || a.numero.localeCompare(b.numero));
      await pdfListado(titulo, lineas, ordenados, (id) => cat.get(id), !u);
    } catch (e) {
      avisar(mensajeError(e));
    } finally {
      setGenerandoPdf(false);
    }
  }

  return (
    <section className="view">
      <div className="panel">
        <div className="list-head">
          <h2>{filas ? `${total} ${total === 1 ? "bien" : "bienes"}` : "Bienes"}</h2>
          <div className="actions">
            {puedeEditar && (
              <button type="button" className={seleccionando ? "btn primary" : "btn"} onClick={() => { setSeleccionando(!seleccionando); setElegidos(new Set()); }}>
                {seleccionando ? "Terminar selección" : "Seleccionar para trasladar"}
              </button>
            )}
            <button type="button" className="btn" onClick={() => void exportar()} disabled={exportando}>
              {exportando ? "Preparando…" : "Exportar planilla (CSV)"}
            </button>
            <button type="button" className="btn primary" onClick={() => void descargarPdf()} disabled={generandoPdf || filas === null || total === 0}>
              {generandoPdf ? "Generando…" : "Descargar PDF"}
            </button>
          </div>
        </div>
        {seleccionando && (
          <div className="barra-seleccion">
            <strong>{elegidos.size} seleccionados</strong>
            <button type="button" className="link" onClick={() => setElegidos(new Set([...elegidos, ...(filas ?? []).map((b) => b.id)]))}>Todos los de la página</button>
            <button type="button" className="link" disabled={eligiendoTodos} onClick={() => void elegirTodos()}>
              {eligiendoTodos ? "Seleccionando…" : `Todos los filtrados (${Math.min(total, 2000)})`}
            </button>
            {elegidos.size > 0 && <button type="button" className="link" onClick={() => setElegidos(new Set())}>Limpiar</button>}
            <button type="button" className="btn primary" disabled={!elegidos.size}
              onClick={() => navegar("/remitos/nuevo", { state: { bienes: [...elegidos] } })}>Trasladar con remito →</button>
          </div>
        )}
        <div className="filters">
          <input className="q" type="search" value={texto} onChange={(e) => setTexto(e.target.value)}
            placeholder="Número, descripción, marca, serie, responsable…" aria-label="Buscar en el listado" />
          <SelectorEdificio valor={filtros.edificio ?? ""} onCambio={(e) => cambiar("edificio", e)} />
          <SelectorUbicacion id="f-ubic-filtro" valor={ubicTexto} onCambio={cambiarUbicacion} edificio={filtros.edificio}
            extras={[SIN_UBICAR]} placeholder="Todas las ubicaciones" />
          <select value={filtros.organismo} onChange={(e) => cambiar("organismo", e.target.value)} aria-label="Organismo">
            <option value="">Todos los organismos</option>
            {organismos.map((o) => <option key={o.codigo} value={o.codigo}>{o.nombre_corto} ({o.prefijo})</option>)}
          </select>
          <select value={filtros.unidad} onChange={(e) => cambiar("unidad", e.target.value)} aria-label="Unidad ejecutora">
            <option value="">Todas las unidades ejecutoras</option>
            {Object.entries(UNIDADES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </select>
          <select value={filtros.situacion} onChange={(e) => cambiar("situacion", e.target.value)} aria-label="Situación">
            <option value="">Cualquier situación</option>
            {SITUACIONES.map((x) => <option key={x} value={x}>{x.charAt(0) + x.slice(1).toLowerCase()}</option>)}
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
        {(filtros.desde || filtros.hasta) && (
          <div className="actions">
            <span className="chip">Registrados {filtros.desde ? `desde ${filtros.desde}` : ""} {filtros.hasta ? `hasta ${filtros.hasta}` : ""}</span>
            <button type="button" className="link" onClick={() => { const p = new URLSearchParams(params); p.delete("desde"); p.delete("hasta"); setParams(p, { replace: true }); }}>Quitar</button>
          </div>
        )}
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
            <ListaBienes bienes={filas} elegidos={seleccionando ? elegidos : undefined}
              onAlternar={(id) => setElegidos((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; })} />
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
