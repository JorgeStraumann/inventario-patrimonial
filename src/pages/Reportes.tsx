import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useSesion } from "../hooks/sesion";
import { Cargando, enEdificio, Etiqueta, SelectorEdificio, SelectorUbicacion, SIN_EDIFICIO, useAviso } from "../components/ui";
import { bienesPorIds, FILTROS_VACIOS, nombresDe, todosLosBienes } from "../lib/datos";
import { filasInventarioCerrado, pdfInventario, pdfPlanilla } from "../lib/pdfReportes";
import { DIMENSIONES, iniciarControl, listarControles, obtenerControl, reporteAgrupado, reporteMovimientos, reporteNube, ubicacionesSinControl,
  type Control, type Dimension, type FilaAgrupada, type FilaMovimiento, type FilaNube, type FiltrosReporte, type UbicacionSinControl } from "../lib/reportes";
import { descargarCsv, fmtFecha, fmtFechaHora, hoy, rangoMes } from "../lib/descarga";
import { mensajeError } from "../lib/supabase";
import { ESTADOS, nombreUnidad, SITUACIONES, UNIDADES, type BienFila, type Estado } from "../lib/tipos";

type Pestana = "resumen" | "movimientos" | "planilla" | "controles" | "nube";
const PESTANAS: [Pestana, string][] = [["resumen", "Resumen"], ["movimientos", "Movimientos"], ["planilla", "Planilla por ubicación"], ["controles", "Inventarios"], ["nube", "Nube"]];

export function Reportes() {
  const [params, setParams] = useSearchParams();
  const pestana = PESTANAS.find(([k]) => k === params.get("r"))?.[0] ?? "resumen";
  return (
    <section className="view">
      <div className="segmented no-print" role="tablist">
        {PESTANAS.map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={pestana === k} onClick={() => setParams({ r: k }, { replace: true })}>{t}</button>
        ))}
      </div>
      {pestana === "resumen" && <Resumen />}
      {pestana === "movimientos" && <Movimientos />}
      {pestana === "planilla" && <Planilla />}
      {pestana === "controles" && <ReporteControles />}
      {pestana === "nube" && <ReporteNube />}
    </section>
  );
}

/** Encabezado que solo aparece al imprimir. */
function TituloImpresion({ titulo, detalle }: { titulo: string; detalle?: string }) {
  return (
    <div className="solo-imprimir">
      <div className="eyebrow">Inventario Patrimonial · Parlamento del Uruguay</div>
      <h1>{titulo}</h1>
      <p className="note">{detalle ? `${detalle} · ` : ""}Emitido el {fmtFechaHora(new Date().toISOString())}</p>
    </div>
  );
}

// ---------- resumen agrupado ----------

const SIN_UBICAR = "Sin ubicar (nube o sin lugar)";

function Resumen() {
  const { organismos, categorias, ubicaciones } = useSesion();
  const [ubicTexto, setUbicTexto] = useState("");
  const navegar = useNavigate();
  const [dim, setDim] = useState<Dimension>("ubicacion");
  const [f, setF] = useState<FiltrosReporte>({});
  const [filas, setFilas] = useState<FilaAgrupada[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const clave = JSON.stringify([dim, f]);

  useEffect(() => {
    let vivo = true;
    setFilas(null);
    setError(null);
    reporteAgrupado(dim, f).then((r) => vivo && setFilas(r)).catch((e: unknown) => vivo && setError(mensajeError(e)));
    return () => {
      vivo = false;
    };
  }, [clave]);

  const etiqueta = (r: FilaAgrupada): string => {
    switch (dim) {
      case "categoria": return categorias.find((c) => c.id === r.clave)?.nombre ?? r.etiqueta;
      case "unidad": return r.clave ? nombreUnidad(r.clave) : "Sin unidad";
      case "organismo": return organismos.find((o) => o.codigo === r.clave)?.nombre ?? r.clave;
      case "estado": return ESTADOS[r.clave as Estado] ?? r.clave;
      case "situacion": return r.clave || "Sin situación";
      case "ubicacion": return r.etiqueta || "Sin ubicación";
      case "edificio": return r.etiqueta || "Sin sucursal";
      case "mes": return new Date(r.clave + "-15").toLocaleDateString("es-UY", { month: "long", year: "numeric" });
    }
  };

  // Al tocar una fila se abre el listado con ese filtro (y los del reporte).
  const enlace = (r: FilaAgrupada): string | null => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v) p.set(k, v);
    switch (dim) {
      case "categoria": p.set("categoria", r.clave); break;
      case "unidad": p.set("unidad", r.clave); break;
      case "organismo": p.set("organismo", r.clave); break;
      case "estado": p.set("estado", r.clave); break;
      case "situacion": if (!r.clave) return null; p.set("situacion", r.clave); break;
      case "ubicacion": p.set("ubicacion", r.clave || "pendientes"); break;
      case "mes": { const m = rangoMes(r.clave); p.set("desde", m.desde); p.set("hasta", m.hasta); break; }
      case "edificio": p.set("edificio", r.clave || SIN_EDIFICIO); break;
    }
    return `/listado?${p.toString()}`;
  };

  const total = filas?.reduce((a, r) => a + r.cantidad, 0) ?? 0;
  const max = filas?.reduce((a, r) => Math.max(a, r.cantidad), 0) ?? 0;
  const titulo = `Bienes por ${DIMENSIONES.find((d) => d.valor === dim)?.titulo.toLowerCase()}`;
  const set = (k: keyof FiltrosReporte, v: string) => setF((prev) => ({ ...prev, [k]: v }));

  return (
    <div className="panel">
      <TituloImpresion titulo={titulo} detalle={descripcionFiltros(f, organismos, categorias, (id) => ubicaciones.find((u) => u.id === id)?.nombre ?? "")} />
      <div className="list-head no-print">
        <h2>Resumen</h2>
        <div className="actions">
          <button type="button" className="btn" disabled={!filas?.length}
            onClick={() => filas && descargarCsv(titulo.replace(/\s+/g, "-").toLowerCase(), [DIMENSIONES.find((d) => d.valor === dim)?.titulo ?? "", "Cantidad", "%"],
              filas.map((r) => [etiqueta(r), r.cantidad, total ? ((r.cantidad / total) * 100).toFixed(1) : "0"]))}>Exportar (CSV)</button>
          <button type="button" className="btn" onClick={() => window.print()}>Imprimir / PDF</button>
        </div>
      </div>
      <div className="filters no-print">
        <label className="field q">
          <span className="hint">Agrupar por</span>
          <select value={dim} onChange={(e) => setDim(e.target.value as Dimension)}>
            {DIMENSIONES.map((d) => <option key={d.valor} value={d.valor}>{d.titulo}</option>)}
          </select>
        </label>
        <SelectorEdificio valor={f.edificio ?? ""} onCambio={(e) => set("edificio", e)} />
        <select value={f.unidad ?? ""} onChange={(e) => set("unidad", e.target.value)} aria-label="Unidad ejecutora">
          <option value="">Todas las unidades</option>
          {Object.entries(UNIDADES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select>
        <select value={f.organismo ?? ""} onChange={(e) => set("organismo", e.target.value)} aria-label="Organismo">
          <option value="">Todos los organismos</option>
          {organismos.map((o) => <option key={o.codigo} value={o.codigo}>{o.nombre_corto} ({o.prefijo})</option>)}
        </select>
        <select value={f.categoria ?? ""} onChange={(e) => set("categoria", e.target.value)} aria-label="Categoría">
          <option value="">Todas las categorías</option>
          {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>
        <select value={f.estado ?? ""} onChange={(e) => set("estado", e.target.value)} aria-label="Estado">
          <option value="">Todos los estados</option>
          {Object.entries(ESTADOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </select>
        <select value={f.situacion ?? ""} onChange={(e) => set("situacion", e.target.value)} aria-label="Situación">
          <option value="">Cualquier situación</option>
          {SITUACIONES.map((x) => <option key={x} value={x}>{x.charAt(0) + x.slice(1).toLowerCase()}</option>)}
        </select>
        <div className="field q">
          <span className="hint">Ubicación (opcional)</span>
          <SelectorUbicacion id="res-ubic" valor={ubicTexto} edificio={f.edificio} extras={[SIN_UBICAR]} placeholder="Todas las ubicaciones"
            onCambio={(x) => {
              setUbicTexto(x);
              const t = x.trim().toLowerCase();
              if (!t) set("ubicacion", "");
              else if (x === SIN_UBICAR) set("ubicacion", "pendientes");
              else {
                const u = ubicaciones.find((y) => y.nombre.toLowerCase() === t);
                if (u) set("ubicacion", u.id);
              }
            }} />
        </div>
        <label className="field"><span className="hint">Registrados desde</span>
          <input type="date" value={f.desde ?? ""} onChange={(e) => set("desde", e.target.value)} /></label>
        <label className="field"><span className="hint">hasta</span>
          <input type="date" value={f.hasta ?? ""} onChange={(e) => set("hasta", e.target.value)} /></label>
      </div>
      <p className="note no-print">Las fechas son de registro en esta app (lo importado tiene la fecha de importación).</p>

      {error ? <p className="err-text">{error}</p> : filas === null ? <Cargando /> : filas.length === 0 ? <p className="note">No hay bienes con esos filtros.</p> : (
        <div className="tabla-scroll alto">
          <table className="tabla">
            <thead><tr><th>{DIMENSIONES.find((d) => d.valor === dim)?.titulo}</th><th className="num">Cantidad</th><th className="num">%</th><th className="no-print barra-col" /></tr></thead>
            <tbody>
              {filas.map((r) => {
                const href = enlace(r);
                return (
                  <tr key={r.clave || "vacio"} className={href ? "clic" : undefined} onClick={() => href && navegar(href)}>
                    <td>{href ? <Link to={href} onClick={(e) => e.stopPropagation()}>{etiqueta(r)}</Link> : etiqueta(r)}</td>
                    <td className="num">{r.cantidad.toLocaleString("es-UY")}</td>
                    <td className="num">{total ? ((r.cantidad / total) * 100).toFixed(1) : "0"}</td>
                    <td className="no-print barra-col"><span className="barra" style={{ width: `${max ? (r.cantidad / max) * 100 : 0}%` }} /></td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr><th>Total ({filas.length} grupos)</th><th className="num">{total.toLocaleString("es-UY")}</th><th className="num">100</th><th className="no-print" /></tr></tfoot>
          </table>
        </div>
      )}
    </div>
  );
}

function descripcionFiltros(f: FiltrosReporte, organismos: { codigo: string; nombre: string }[], categorias: { id: string; nombre: string }[],
  ubicacionNombre: (id: string) => string = () => ""): string {
  const partes: string[] = [];
  if (f.edificio) partes.push(`Edificio: ${f.edificio === SIN_EDIFICIO ? "sin asignar" : f.edificio}`);
  if (f.unidad) partes.push(`Unidad: ${nombreUnidad(f.unidad)}`);
  if (f.organismo) partes.push(`Organismo: ${organismos.find((o) => o.codigo === f.organismo)?.nombre ?? f.organismo}`);
  if (f.categoria) partes.push(`Categoría: ${categorias.find((c) => c.id === f.categoria)?.nombre ?? ""}`);
  if (f.estado) partes.push(`Estado: ${ESTADOS[f.estado as Estado] ?? f.estado}`);
  if (f.situacion) partes.push(`Situación: ${f.situacion}`);
  if (f.ubicacion === "pendientes") partes.push("Solo sin ubicar");
  else if (f.ubicacion) partes.push(`Ubicación: ${ubicacionNombre(f.ubicacion)}`);
  if (f.desde || f.hasta) partes.push(`Registrados ${f.desde ? `desde ${fmtFecha(f.desde + "T12:00")}` : ""} ${f.hasta ? `hasta ${fmtFecha(f.hasta + "T12:00")}` : ""}`.trim());
  return partes.join(" · ") || "Todos los bienes";
}

// ---------- movimientos ----------

const TIPOS_MOV: [string, string][] = [["traslado", "Traslados"], ["alta", "Altas"], ["correccion", "Correcciones"], ["importacion", "Importaciones"]];
const NOMBRE_TIPO: Record<string, string> = { traslado: "Traslado", alta: "Alta", correccion: "Corrección", importacion: "Importación" };

function Movimientos() {
  const { ubicaciones } = useSesion();
  const [desde, setDesde] = useState(hoy(-30));
  const [hasta, setHasta] = useState(hoy());
  const [tipos, setTipos] = useState<string[]>(["traslado", "alta", "correccion"]);
  const [ubic, setUbic] = useState("");
  const [filas, setFilas] = useState<FilaMovimiento[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ubicId = ubicaciones.find((u) => u.nombre.toLowerCase() === ubic.trim().toLowerCase())?.id ?? null;
  const clave = JSON.stringify([desde, hasta, tipos, ubicId]);

  useEffect(() => {
    if (!desde || !hasta || !tipos.length) return;
    let vivo = true;
    setFilas(null);
    setError(null);
    reporteMovimientos(desde, hasta, tipos, ubicId).then((r) => vivo && setFilas(r)).catch((e: unknown) => vivo && setError(mensajeError(e)));
    return () => {
      vivo = false;
    };
  }, [clave]);

  const detalle = `${fmtFecha(desde + "T12:00")} a ${fmtFecha(hasta + "T12:00")}${ubicId ? ` · ${ubic}` : ""}`;
  return (
    <div className="panel">
      <TituloImpresion titulo="Movimientos de bienes" detalle={detalle} />
      <div className="list-head no-print">
        <h2>Movimientos</h2>
        <div className="actions">
          <button type="button" className="btn" disabled={!filas?.length}
            onClick={() => filas && descargarCsv("movimientos", ["Fecha", "Tipo", "Número", "Categoría", "Descripción", "Ubicación", "A cargo de", "Nota", "Usuario"],
              filas.map((m) => [fmtFechaHora(m.fecha), NOMBRE_TIPO[m.tipo] ?? m.tipo, m.numero, m.categoria, m.descripcion, m.ubicacion, m.responsable, m.nota, m.usuario]))}>
            Exportar (CSV)</button>
          <button type="button" className="btn" onClick={() => window.print()}>Imprimir / PDF</button>
        </div>
      </div>
      <div className="filters no-print">
        <label className="field"><span className="hint">Desde</span><input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
        <label className="field"><span className="hint">Hasta</span><input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
        <div className="field"><span className="hint">Ubicación (opcional)</span><SelectorUbicacion id="mov-ubic" valor={ubic} onCambio={setUbic} /></div>
        <div className="actions q">
          {TIPOS_MOV.map(([k, t]) => (
            <label key={k} className="check">
              <input type="checkbox" checked={tipos.includes(k)} onChange={(e) => setTipos((prev) => (e.target.checked ? [...prev, k] : prev.filter((x) => x !== k)))} />{t}
            </label>
          ))}
        </div>
      </div>
      {error ? <p className="err-text">{error}</p> : !tipos.length ? <p className="note">Elegí al menos un tipo.</p> : filas === null ? <Cargando /> : filas.length === 0 ? <p className="note">No hubo movimientos en ese período.</p> : (
        <>
          <p className="note">{filas.length.toLocaleString("es-UY")} movimientos{filas.length === 5000 ? " (se muestran los 5000 más recientes; acotá las fechas)" : ""}.</p>
          <div className="tabla-scroll alto">
            <table className="tabla">
              <thead><tr><th>Fecha</th><th>Tipo</th><th>Número</th><th>Bien</th><th>Ubicación</th><th>A cargo de</th><th>Nota</th><th>Usuario</th></tr></thead>
              <tbody>
                {filas.map((m, i) => (
                  <tr key={i}>
                    <td className="nowrap">{fmtFechaHora(m.fecha)}</td>
                    <td>{NOMBRE_TIPO[m.tipo] ?? m.tipo}</td>
                    <td><Link to={`/bien/${m.numero}`}><span className="mono">{m.numero}</span></Link></td>
                    <td>{[m.categoria, m.descripcion].filter(Boolean).join(" — ")}</td>
                    <td>{m.ubicacion}</td>
                    <td>{m.responsable}</td>
                    <td>{m.nota}</td>
                    <td>{m.usuario}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

// ---------- planilla para recorrer una ubicación ----------

function Planilla() {
  const { ubicaciones, categorias } = useSesion();
  const avisar = useAviso();
  const [ubic, setUbic] = useState("");
  const [edif, setEdif] = useState("");
  const [bienes, setBienes] = useState<BienFila[] | null>(null);
  const [cargando, setCargando] = useState(false);
  const [generando, setGenerando] = useState(false);
  const u = ubicaciones.find((x) => x.nombre.toLowerCase() === ubic.trim().toLowerCase());

  useEffect(() => {
    if (!u) {
      setBienes(null);
      return;
    }
    let vivo = true;
    setCargando(true);
    todosLosBienes({ ...FILTROS_VACIOS, ubicacion: u.id })
      .then((b) => vivo && setBienes(b))
      .catch((e: unknown) => avisar(mensajeError(e)))
      .finally(() => vivo && setCargando(false));
    return () => {
      vivo = false;
    };
  }, [u, avisar]);

  const cat = useMemo(() => new Map(categorias.map((c) => [c.id, c.nombre])), [categorias]);
  const ordenados = useMemo(() => [...(bienes ?? [])].sort((a, b) =>
    (cat.get(a.categoria_id) ?? "").localeCompare(cat.get(b.categoria_id) ?? "", "es") || a.numero.localeCompare(b.numero)), [bienes, cat]);

  return (
    <div className="panel">
      {u && <TituloImpresion titulo={`Planilla de control: ${u.nombre}`} detalle={[u.piso, u.edificio, `${ordenados.length} bienes registrados`].filter(Boolean).join(" · ")} />}
      <div className="list-head no-print">
        <h2>Planilla por ubicación</h2>
        <div className="actions">
          <button type="button" className="btn" disabled={!ordenados.length}
            onClick={() => descargarCsv(`planilla-${u?.nombre.replace(/[^\w]+/g, "-") ?? ""}`, ["Número", "Categoría", "Descripción", "Marca", "Modelo", "Serie", "Situación", "Estado"],
              ordenados.map((b) => [b.numero, cat.get(b.categoria_id) ?? "", b.descripcion, b.marca, b.modelo, b.serie, b.detalle_ubicacion, ESTADOS[b.estado]]))}>
            Exportar (CSV)</button>
          <button type="button" className="btn" disabled={!ordenados.length} onClick={() => window.print()}>Imprimir</button>
          <button type="button" className="btn primary" disabled={!u || !ordenados.length || generando} onClick={() => {
            if (!u) return;
            setGenerando(true);
            pdfPlanilla(u, ordenados, (id) => cat.get(id)).catch((e: unknown) => avisar(mensajeError(e))).finally(() => setGenerando(false));
          }}>{generando ? "Generando…" : "Descargar PDF"}</button>
        </div>
      </div>
      <div className="grid2 no-print">
        <div className="field"><label htmlFor="pl-edif">Edificio</label><SelectorEdificio id="pl-edif" valor={edif} onCambio={setEdif} /></div>
        <div className="field"><label htmlFor="pl-ubic">Ubicación</label><SelectorUbicacion id="pl-ubic" valor={ubic} onCambio={setUbic} edificio={edif} /></div>
      </div>
      <div className="field no-print">
        <span className="hint">Lista para imprimir y recorrer el lugar tildando lo que está. Para hacerlo con el lector, usá <Link to="/control">Inventarios</Link>.</span>
      </div>
      {cargando ? <Cargando /> : bienes && (
        ordenados.length === 0 ? <p className="note">No hay bienes registrados en esa ubicación.</p> : (
          <div className="tabla-scroll alto">
            <table className="tabla planilla">
              <thead><tr><th className="tilde">✓</th><th>Número</th><th>Categoría</th><th>Descripción</th><th>Marca / modelo</th><th>Serie</th><th>Situación</th></tr></thead>
              <tbody>
                {ordenados.map((b) => (
                  <tr key={b.id}>
                    <td className="tilde"><span className="casilla" /></td>
                    <td><Etiqueta numero={b.numero} /></td>
                    <td>{cat.get(b.categoria_id)}</td>
                    <td>{b.descripcion}</td>
                    <td>{[b.marca, b.modelo].filter(Boolean).join(" ")}</td>
                    <td className="mono">{b.serie}</td>
                    <td>{b.detalle_ubicacion}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </div>
  );
}

// ---------- controles realizados y ubicaciones pendientes ----------

function ReporteControles() {
  const { puedeEditar } = useSesion();
  const navegar = useNavigate();
  const avisar = useAviso();
  const [controles, setControles] = useState<Control[] | null>(null);
  const [meses, setMeses] = useState(12);
  const [pendientes, setPendientes] = useState<UbicacionSinControl[] | null>(null);
  const [fDesde, setFDesde] = useState(hoy(-365));
  const [fHasta, setFHasta] = useState(hoy());
  const [fNro, setFNro] = useState("");
  const [fUbic, setFUbic] = useState("");
  const [fEdif, setFEdif] = useState("");
  const [generando, setGenerando] = useState<string | null>(null);
  const { ubicaciones, categorias } = useSesion();
  const edificioDe = (ubicacionId: string) => ubicaciones.find((u) => u.id === ubicacionId) ?? { edificio: "" };

  useEffect(() => {
    listarControles(1000).then(setControles).catch(() => setControles([]));
  }, []);
  useEffect(() => {
    setPendientes(null);
    ubicacionesSinControl(meses).then(setPendientes).catch(() => setPendientes([]));
  }, [meses]);

  const cerrados = (controles?.filter((c) => c.estado === "cerrado") ?? []).filter((c) => {
    const fin = (c.cerrado_en ?? c.iniciado_en).slice(0, 10);
    if (fNro.trim()) return String(c.nro) === fNro.trim();
    if (fDesde && fin < fDesde) return false;
    if (fHasta && fin > fHasta) return false;
    if (fUbic.trim() && !c.ubicacion_nombre.toLowerCase().includes(fUbic.trim().toLowerCase())) return false;
    return enEdificio(edificioDe(c.ubicacion_id), fEdif);
  });
  const pendientesFiltrados = pendientes?.filter((p) => enEdificio(p, fEdif)) ?? null;

  // PDF con el resultado de un inventario (la "imagen" de esa oficina en verde, amarillo y rojo).
  async function descargarInventario(id: string) {
    setGenerando(id);
    try {
      const r = await obtenerControl(id);
      if (!r) throw new Error("No encontré ese inventario.");
      const ids = [...new Set(r.items.map((i) => i.bien_id).filter((x): x is string => !!x))];
      const [bienes, nombres] = await Promise.all([bienesPorIds(ids), nombresDe([r.control.usuario])]);
      const porId = new Map(bienes.map((b) => [b.id, b]));
      const nombreCat = (cid: string) => categorias.find((c) => c.id === cid)?.nombre;
      await pdfInventario(r.control, filasInventarioCerrado(r.control, r.items, porId, nombreCat), {
        usuario: r.control.usuario ? nombres.get(r.control.usuario) : undefined,
        ubicacion: ubicaciones.find((x) => x.id === r.control.ubicacion_id) ?? null,
      });
    } catch (e) {
      avisar(mensajeError(e));
    } finally {
      setGenerando(null);
    }
  }

  async function controlar(ubicacionId: string) {
    try {
      navegar(`/control/${await iniciarControl(ubicacionId)}`);
    } catch (e) {
      avisar(mensajeError(e));
    }
  }

  return (
    <>
      <div className="panel">
        <TituloImpresion titulo="Inventarios realizados" detalle={`Finalizados del ${fmtFecha(fDesde + "T12:00")} al ${fmtFecha(fHasta + "T12:00")}`} />
        <div className="list-head no-print">
          <h2>Inventarios realizados ({cerrados.length})</h2>
          <div className="actions">
            <button type="button" className="btn" disabled={!cerrados.length}
              onClick={() => descargarCsv("inventarios", ["N°", "Inicio", "Finalización", "Ubicación", "Esperados", "Verdes", "Rojos", "Amarillos", "No registrados"],
                cerrados.map((c) => [c.nro, fmtFechaHora(c.iniciado_en), fmtFechaHora(c.cerrado_en ?? c.iniciado_en), c.ubicacion_nombre, c.esperados, c.encontrados, c.faltantes, c.sobrantes, c.no_registrados]))}>
              Exportar (CSV)</button>
            <button type="button" className="btn" onClick={() => window.print()}>Imprimir / PDF</button>
          </div>
        </div>
        <div className="filters no-print">
          <label className="field"><span className="hint">Finalizados desde</span><input type="date" value={fDesde} onChange={(e) => setFDesde(e.target.value)} /></label>
          <label className="field"><span className="hint">hasta</span><input type="date" value={fHasta} onChange={(e) => setFHasta(e.target.value)} /></label>
          <label className="field"><span className="hint">N° de inventario</span><input type="search" inputMode="numeric" value={fNro} onChange={(e) => setFNro(e.target.value)} /></label>
          <label className="field"><span className="hint">Edificio</span><SelectorEdificio valor={fEdif} onCambio={setFEdif} /></label>
          <label className="field q"><span className="hint">Ubicación</span><input type="search" value={fUbic} onChange={(e) => setFUbic(e.target.value)} placeholder="Parte del nombre" /></label>
        </div>
        {controles === null ? <Cargando /> : cerrados.length === 0 ? <p className="note">No hay inventarios cerrados con esos filtros. Se hacen desde <Link to="/control">Inventarios</Link>.</p> : (
          <div className="tabla-scroll alto">
            <table className="tabla">
              <thead><tr><th className="num">N°</th><th>Inicio</th><th>Finalización</th><th>Ubicación</th><th className="num">Esperados</th><th className="num t-verde">Verdes</th><th className="num t-rojo">Rojos</th><th className="num t-amarillo">Amarillos</th><th className="num">No regist.</th><th className="no-print" /></tr></thead>
              <tbody>
                {cerrados.map((c) => (
                  <tr key={c.id} className="clic" onClick={() => navegar(`/control/${c.id}`)}>
                    <td className="num"><Link to={`/control/${c.id}`} onClick={(e) => e.stopPropagation()}>{c.nro}</Link></td>
                    <td className="nowrap">{fmtFechaHora(c.iniciado_en)}</td>
                    <td className="nowrap">{fmtFechaHora(c.cerrado_en ?? c.iniciado_en)}</td>
                    <td>{c.ubicacion_nombre}</td>
                    <td className="num">{c.esperados}</td><td className="num">{c.encontrados}</td>
                    <td className="num">{c.faltantes}</td><td className="num">{c.sobrantes}</td><td className="num">{c.no_registrados}</td>
                    <td className="no-print" onClick={(e) => e.stopPropagation()}>
                      <button type="button" className="link nowrap" disabled={generando !== null} onClick={() => void descargarInventario(c.id)}>
                        {generando === c.id ? "Generando…" : "PDF"}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="panel">
        <div className="list-head">
          <h2>Inventarios pendientes {pendientesFiltrados ? `(${pendientesFiltrados.length})` : ""}{fEdif ? ` · ${fEdif === SIN_EDIFICIO ? "sin edificio" : fEdif}` : ""}</h2>
          <select value={meses} onChange={(e) => setMeses(Number(e.target.value))} aria-label="Período" className="no-print">
            <option value={6}>en los últimos 6 meses</option>
            <option value={12}>en el último año</option>
            <option value={24}>en los últimos 2 años</option>
          </select>
        </div>
        <p className="note">Lugares con bienes sin inventario cerrado en ese período (los que nunca se inventariaron, primero).</p>
        {pendientesFiltrados === null ? <Cargando /> : pendientesFiltrados.length === 0 ? <p className="note">Todas las ubicaciones están al día.</p> : (
          <div className="tabla-scroll alto">
            <table className="tabla">
              <thead><tr><th>Ubicación</th><th>Sucursal</th><th className="num">Bienes</th><th>Último control</th><th className="no-print" /></tr></thead>
              <tbody>
                {pendientesFiltrados.map((p) => (
                  <tr key={p.id}>
                    <td>{p.nombre}</td><td>{p.edificio}</td><td className="num">{p.bienes}</td>
                    <td>{p.ultimo_control ? fmtFecha(p.ultimo_control) : "Nunca"}</td>
                    <td className="no-print">{puedeEditar && <button type="button" className="link" onClick={() => void controlar(p.id)}>Hacer inventario</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

// ---------- lo que está en la Nube ----------

const diasDesde = (iso: string | null) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)) : null);

function ReporteNube() {
  const [filas, setFilas] = useState<FilaNube[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [texto, setTexto] = useState("");
  const [antiguedad, setAntiguedad] = useState(0);

  useEffect(() => {
    reporteNube().then(setFilas).catch((e: unknown) => setError(mensajeError(e)));
  }, []);

  const visibles = useMemo(() => {
    const t = texto.trim().toLowerCase();
    return (filas ?? []).filter((f) => {
      const d = diasDesde(f.desde) ?? 0;
      if (antiguedad && d < antiguedad) return false;
      if (!t) return true;
      return [f.numero, f.categoria, f.descripcion, f.origen, f.nota].join(" ").toLowerCase().includes(t);
    });
  }, [filas, texto, antiguedad]);

  return (
    <div className="panel">
      <TituloImpresion titulo="Bienes en la Nube de inventarios" detalle={`${visibles.length} bienes`} />
      <div className="list-head no-print">
        <h2>En la Nube {filas ? `(${visibles.length.toLocaleString("es-UY")})` : ""}</h2>
        <div className="actions">
          <button type="button" className="btn" disabled={!visibles.length}
            onClick={() => descargarCsv("nube-inventarios", ["Número", "Categoría", "Descripción", "En la nube desde", "Días", "Salió de", "Nota", "Situación"],
              visibles.map((f) => [f.numero, f.categoria, f.descripcion, f.desde ? fmtFecha(f.desde) : "", diasDesde(f.desde) ?? "", f.origen, f.nota, f.situacion]))}>
            Exportar (CSV)</button>
          <button type="button" className="btn" onClick={() => window.print()}>Imprimir / PDF</button>
        </div>
      </div>
      <p className="note no-print">Bienes que no aparecieron y se mandaron a la nube (u otra ubicación virtual): desde cuándo están y de qué oficina salieron.
        Cuando aparecen en otro inventario quedan en amarillo y, al cerrarlo, pasan a esa oficina.</p>
      <div className="filters no-print">
        <input className="q" type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar por número, bien u oficina de origen…" aria-label="Buscar" />
        <select value={antiguedad} onChange={(e) => setAntiguedad(Number(e.target.value))} aria-label="Antigüedad">
          <option value={0}>Cualquier antigüedad</option>
          <option value={30}>Más de 30 días</option>
          <option value={90}>Más de 90 días</option>
          <option value={365}>Más de un año</option>
        </select>
      </div>
      {error ? <p className="err-text">{error}</p> : filas === null ? <Cargando /> : visibles.length === 0 ? <p className="note">No hay bienes en la nube con esos filtros.</p> : (
        <div className="tabla-scroll alto">
          <table className="tabla">
            <thead><tr><th>Número</th><th>Bien</th><th>Desde</th><th className="num">Días</th><th>Salió de</th><th>Nota</th></tr></thead>
            <tbody>
              {visibles.slice(0, 2000).map((f) => (
                <tr key={f.numero}>
                  <td><Link to={`/bien/${f.numero}`}><span className="mono">{f.numero}</span></Link></td>
                  <td>{[f.categoria, f.descripcion].filter(Boolean).join(" — ")}</td>
                  <td className="nowrap">{f.desde ? fmtFecha(f.desde) : "—"}</td>
                  <td className="num">{diasDesde(f.desde) ?? "—"}</td>
                  <td>{f.origen || "—"}</td>
                  <td>{f.nota}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {visibles.length > 2000 && <p className="note">Se muestran 2000 de {visibles.length}. Exportá para ver todos.</p>}
    </div>
  );
}
