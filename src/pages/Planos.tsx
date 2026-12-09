import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as PE } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useSesion } from "../hooks/sesion";
import { BotonConfirmar, Cargando, SelectorUbicacion, normalizarBusqueda, useAviso } from "../components/ui";
import { FILTROS_VACIOS, todosLosBienes } from "../lib/datos";
import { iniciarControl } from "../lib/reportes";
import { pdfPlanilla } from "../lib/pdfReportes";
import { fmtFechaHora } from "../lib/descarga";
import { mensajeError } from "../lib/supabase";
import {
  borrarZona, cargarZonas, cargarZonasDe, colorDeZona, crearZona, ESTADOS_ZONA, filtrarZonas, guardarZona, importarPlano,
  listarPlanos, resumirZonas, sugerirUbicaciones, TITULO_ESTADO, urlPlano, validarPaquete,
  type CambiosZona, type ColorZona, type EstadoZona, type Plano, type PlanoPaquete, type Punto, type Resumen, type Zona,
} from "../lib/planos";

/**
 * Planos de los edificios. Cada despacho delineado se pinta según su inventario: verde (realizado),
 * amarillo (empezado, sin terminar), rojo (sin hacer) o gris (no aplica). Se toca una zona para marcarla,
 * anotar algo o vincularla a una ubicación de la lista (así el color sale solo de los inventarios).
 */
export function Planos() {
  const { puedeEditar, esAdmin } = useSesion();
  const avisar = useAviso();
  const [params, setParams] = useSearchParams();
  const [planos, setPlanos] = useState<Plano[] | null>(null);
  const [zonas, setZonas] = useState<Zona[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [buscar, setBuscar] = useState("");
  const [filtro, setFiltro] = useState<EstadoZona | null>(null);
  const [foco, setFoco] = useState<{ id: string; n: number } | null>(null);
  const [dibujo, setDibujo] = useState<{ zonaId: string | null; puntos: Punto[] } | null>(null);

  useEffect(() => {
    let vivo = true;
    Promise.all([listarPlanos(), cargarZonas()])
      .then(([p, z]) => { if (vivo) { setPlanos(p); setZonas(z); } })
      .catch((e: unknown) => vivo && setError(mensajeError(e)));
    return () => { vivo = false; };
  }, []);

  const edificios = useMemo(() => [...new Set((planos ?? []).map((p) => p.edificio))], [planos]);
  const planoId = params.get("plano");
  const plano = planos?.find((p) => p.id === planoId) ?? planos?.[0] ?? null;
  const edificio = plano?.edificio ?? "";
  const zonaId = params.get("zona");

  const colores = useMemo(() => new Map(zonas.map((z) => [z.id, colorDeZona(z)])), [zonas]);
  const zonasPlano = useMemo(() => zonas.filter((z) => z.plano_id === plano?.id), [zonas, plano]);
  const zona = zonasPlano.find((z) => z.id === zonaId) ?? null;
  const resumenDe = useCallback((ids: Set<string>): Resumen =>
    resumirZonas(zonas.filter((z) => ids.has(z.plano_id)).map((z) => colores.get(z.id)?.color ?? "rojo")), [zonas, colores]);

  // En el celular la ficha tapa la mitad de abajo: se sube el plano para que la zona elegida quede a la vista.
  useEffect(() => {
    if (zonaId && window.innerWidth < 1100) document.querySelector(".visor-marco")?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [zonaId]);

  useEffect(() => {
    if (!plano) return;
    let vivo = true;
    setUrl(null);
    urlPlano(plano.imagen).then((u) => vivo && setUrl(u)).catch((e: unknown) => vivo && setError(mensajeError(e)));
    return () => { vivo = false; };
  }, [plano]);

  const ir = useCallback((p: string | null, z: string | null) => {
    setParams((prev) => {
      const n = new URLSearchParams(prev);
      if (p) n.set("plano", p); else n.delete("plano");
      if (z) n.set("zona", z); else n.delete("zona");
      return n;
    }, { replace: true });
  }, [setParams]);

  const recargarPlano = useCallback(async (id: string) => {
    const nuevas = await cargarZonasDe(id);
    setZonas((prev) => [...prev.filter((z) => z.plano_id !== id), ...nuevas]);
  }, []);

  async function cambiar(z: Zona, cambios: CambiosZona, aviso?: string) {
    // Se pinta enseguida y se confirma con lo que devuelve la base (quién marcó, inventarios de la ubicación).
    setZonas((prev) => prev.map((x) => (x.id === z.id ? { ...x, ...cambios } : x)));
    try {
      await guardarZona(z.id, cambios);
      await recargarPlano(z.plano_id);
      if (aviso) avisar(aviso);
    } catch (e) {
      avisar(mensajeError(e));
      await recargarPlano(z.plano_id).catch(() => undefined);
    }
  }

  async function guardarDibujo(codigo: string, nombre: string) {
    if (!dibujo || !plano || dibujo.puntos.length < 3) return;
    try {
      if (dibujo.zonaId) {
        const z = zonas.find((x) => x.id === dibujo.zonaId);
        const xs = dibujo.puntos.map((p) => p[0]), ys = dibujo.puntos.map((p) => p[1]);
        await guardarZona(dibujo.zonaId, {
          poligono: dibujo.puntos, punto: false,
          x: Math.round(xs.reduce((a, b) => a + b, 0) / xs.length), y: Math.round(ys.reduce((a, b) => a + b, 0) / ys.length),
        });
        await recargarPlano(plano.id);
        ir(plano.id, z?.id ?? null);
      } else {
        const id = await crearZona(plano.id, codigo.trim(), nombre.trim(), dibujo.puntos);
        await recargarPlano(plano.id);
        ir(plano.id, id);
      }
      setDibujo(null);
      avisar("Zona guardada.");
    } catch (e) {
      avisar(mensajeError(e));
    }
  }

  if (error) return <section className="view planos"><div className="panel"><p className="err-text">{error}</p></div></section>;
  if (!planos) return <section className="view planos"><Cargando /></section>;
  if (!planos.length || !plano) {
    return (
      <section className="view planos">
        <div className="panel empty">
          <h2>Todavía no hay planos cargados</h2>
          <p className="note">{esAdmin
            ? <>Cargalos desde <Link to="/admin?seccion=planos">Admin → Planos</Link> con el archivo del paquete de planos.</>
            : "Un administrador tiene que cargarlos desde Admin → Planos."}</p>
        </div>
      </section>
    );
  }

  const pisos = planos.filter((p) => p.edificio === edificio);
  const resumenPiso = resumenDe(new Set([plano.id]));
  const resultados = buscar.trim() ? filtrarZonas(zonas, buscar).slice(0, 12) : [];
  const nombrePlano = (id: string) => { const p = planos.find((x) => x.id === id); return p ? `${p.piso} · ${p.edificio}` : ""; };

  return (
    <section className="view planos">
      <div className="planos-cabeza">
        <div className="segmented" role="tablist" aria-label="Edificio">
          {edificios.map((e) => (
            <button key={e} type="button" role="tab" aria-selected={e === edificio}
              onClick={() => ir(planos.find((p) => p.edificio === e)?.id ?? null, null)}>{e}</button>
          ))}
        </div>
        <div className="buscar-zona">
          <label htmlFor="pl-buscar" className="sr-only">Buscar despacho</label>
          <input id="pl-buscar" type="search" placeholder="Buscar despacho: número o nombre" value={buscar} autoComplete="off"
            onChange={(e) => setBuscar(e.target.value)} />
          {resultados.length > 0 && (
            <ul className="combo-lista" role="listbox">
              {resultados.map((z) => (
                <li key={z.id} role="option" aria-selected={false} onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { ir(z.plano_id, z.id); setFoco({ id: z.id, n: Date.now() }); setBuscar(""); }}>
                  <span><b className="mono">{z.codigo}</b> {z.nombre}</span>
                  <span className="combo-det">{nombrePlano(z.plano_id)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <nav className="pisos" aria-label="Pisos">
        {pisos.map((p) => {
          const r = resumenDe(new Set([p.id]));
          return (
            <button key={p.id} type="button" className="piso" aria-current={p.id === plano.id ? "true" : undefined} onClick={() => ir(p.id, null)}>
              <span className="piso-nombre">{p.piso}</span>
              <BarraResumen r={r} />
            </button>
          );
        })}
      </nav>

      <div className="leyenda" role="group" aria-label="Filtrar por estado">
        {ESTADOS_ZONA.map((e) => (
          <button key={e.valor} type="button" className={`ley ley-${e.valor}`} aria-pressed={filtro === e.valor}
            onClick={() => setFiltro((f) => (f === e.valor ? null : e.valor))}>
            <i aria-hidden="true" />{e.titulo}<b>{resumenPiso[e.valor]}</b>
          </button>
        ))}
        <span className="avance" title="Realizado sobre las zonas que cuentan (sin las que no aplican)">
          {resumenPiso.avance}% realizado
        </span>
      </div>

      {dibujo && (
        <BarraDibujo dibujo={dibujo} onDeshacer={() => setDibujo((d) => d && { ...d, puntos: d.puntos.slice(0, -1) })}
          onCancelar={() => setDibujo(null)} onGuardar={(c, n) => void guardarDibujo(c, n)} />
      )}

      <div className={`planos-cuerpo${zona && !dibujo ? " con-ficha" : ""}`}>
      <VisorPlano plano={plano} url={url} zonas={zonasPlano} colores={colores} seleccion={zona?.id ?? null} filtro={filtro}
        foco={foco} dibujo={dibujo?.puntos ?? null}
        onElegir={(id) => ir(plano.id, id)}
        onPunto={(p) => setDibujo((d) => d && { ...d, puntos: [...d.puntos, p] })} />
      {zona && !dibujo && (
        <FichaZona key={zona.id} zona={zona} plano={plano} color={colores.get(zona.id) ?? colorDeZona(zona)}
          puedeEditar={puedeEditar} esAdmin={esAdmin}
          onCerrar={() => ir(plano.id, null)}
          onCambiar={(c, aviso) => void cambiar(zona, c, aviso)}
          onRedibujar={() => setDibujo({ zonaId: zona.id, puntos: [] })}
          onBorrar={async () => {
            try { await borrarZona(zona.id); ir(plano.id, null); await recargarPlano(plano.id); avisar("Zona borrada."); }
            catch (e) { avisar(mensajeError(e)); }
          }} />
      )}
      </div>

      {esAdmin && !dibujo && (
        <div className="actions">
          <button type="button" className="btn" onClick={() => { ir(plano.id, null); setDibujo({ zonaId: null, puntos: [] }); }}>
            + Dibujar una zona nueva</button>
          <span className="note">Para despachos que no aparecen marcados en este plano.</span>
        </div>
      )}

      <ListaZonas zonas={zonasPlano} colores={colores} filtro={filtro} onElegir={(id) => { ir(plano.id, id); setFoco({ id, n: Date.now() }); }} />

    </section>
  );
}

function BarraResumen({ r }: { r: Resumen }) {
  if (!r.total) return <span className="barra-piso vacia" />;
  return (
    <span className="barra-piso" title={`${r.verde} realizados · ${r.amarillo} empezados · ${r.rojo} sin hacer · ${r.no_aplica} no aplica`}>
      {(["verde", "amarillo", "rojo", "no_aplica"] as const).map((c) => r[c] > 0 && (
        <span key={c} className={`seg-${c}`} style={{ flexGrow: r[c] }} />
      ))}
    </span>
  );
}

// ---------- visor con zoom (pellizco, rueda o botones) y arrastre ----------

interface Vista { s: number; x: number; y: number }

function VisorPlano({ plano, url, zonas, colores, seleccion, filtro, foco, dibujo, onElegir, onPunto }: {
  plano: Plano;
  url: string | null;
  zonas: Zona[];
  colores: Map<string, ColorZona>;
  seleccion: string | null;
  filtro: EstadoZona | null;
  foco: { id: string; n: number } | null;
  dibujo: Punto[] | null;
  onElegir: (id: string | null) => void;
  onPunto: (p: Punto) => void;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const [vista, setVista] = useState<Vista>({ s: 0.1, x: 0, y: 0 });
  const vistaRef = useRef(vista);
  useEffect(() => { vistaRef.current = vista; }, [vista]);
  const punteros = useRef(new Map<number, { x: number; y: number }>());
  const gesto = useRef<{ x0: number; y0: number; v0: Vista; movio: boolean; zona: string | null; d0?: number; m0?: { x: number; y: number } } | null>(null);
  const tocado = useRef(false);

  const minimo = useCallback(() => {
    const el = caja.current;
    if (!el) return 0.05;
    return Math.min(el.clientWidth / plano.ancho, el.clientHeight / plano.alto);
  }, [plano]);

  const ajustar = useCallback(() => {
    const el = caja.current;
    if (!el) return;
    const s = minimo();
    setVista({ s, x: (el.clientWidth - plano.ancho * s) / 2, y: (el.clientHeight - plano.alto * s) / 2 });
  }, [plano, minimo]);

  useEffect(() => { tocado.current = false; ajustar(); }, [ajustar]);
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const ro = new ResizeObserver(() => { if (!tocado.current) ajustar(); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ajustar]);

  const zoomEn = useCallback((px: number, py: number, factor: number) => {
    tocado.current = true;
    setVista((v) => {
      const s = Math.min(Math.max(v.s * factor, minimo() * 0.9), 6);
      const k = s / v.s;
      return { s, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
    });
  }, [minimo]);

  // Rueda del mouse: zoom donde está el cursor (listener no pasivo para poder frenar el scroll de la página).
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const rueda = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomEn(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015));
    };
    el.addEventListener("wheel", rueda, { passive: false });
    return () => el.removeEventListener("wheel", rueda);
  }, [zoomEn]);

  // Centrar una zona elegida desde la búsqueda o la lista.
  useEffect(() => {
    if (!foco) return;
    const z = zonas.find((x) => x.id === foco.id);
    const el = caja.current;
    if (!z || !el) return;
    const xs = z.poligono.map((p) => p[0]), ys = z.poligono.map((p) => p[1]);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
    const s = Math.min(Math.max(Math.min((el.clientWidth * 0.35) / Math.max(w, 1), (el.clientHeight * 0.35) / Math.max(h, 1)), minimo()), 3);
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
    tocado.current = true;
    setVista({ s, x: el.clientWidth / 2 - cx * s, y: el.clientHeight * 0.4 - cy * s });
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [foco, zonas, minimo]);

  // Los dos primeros dedos apoyados (si hay uno solo, se repite).
  const dos = (): [{ x: number; y: number }, { x: number; y: number }] => {
    const v = [...punteros.current.values()];
    const a = v[0] ?? { x: 0, y: 0 };
    return [a, v[1] ?? a];
  };

  const local = (e: PE) => {
    const r = caja.current?.getBoundingClientRect();
    return { x: e.clientX - (r?.left ?? 0), y: e.clientY - (r?.top ?? 0) };
  };

  function abajo(e: PE<HTMLDivElement>) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const p = local(e);
    punteros.current.set(e.pointerId, p);
    e.currentTarget.setPointerCapture(e.pointerId);
    const objetivo = (e.target as Element).closest<SVGElement>("[data-zona]");
    if (punteros.current.size === 1) {
      gesto.current = { x0: p.x, y0: p.y, v0: vistaRef.current, movio: false, zona: objetivo?.dataset.zona ?? null };
    } else if (punteros.current.size === 2) {
      const [a, b] = dos();
      gesto.current = { x0: 0, y0: 0, v0: vistaRef.current, movio: true, zona: null,
        d0: Math.hypot(a.x - b.x, a.y - b.y), m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    }
  }

  function mover(e: PE<HTMLDivElement>) {
    if (!punteros.current.has(e.pointerId) || !gesto.current) return;
    const p = local(e);
    punteros.current.set(e.pointerId, p);
    const g = gesto.current;
    if (punteros.current.size >= 2 && g.d0 && g.m0) {
      const [a, b] = dos();
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const s = Math.min(Math.max(g.v0.s * (d / g.d0), minimo() * 0.9), 6);
      const wx = (g.m0.x - g.v0.x) / g.v0.s, wy = (g.m0.y - g.v0.y) / g.v0.s;
      tocado.current = true;
      setVista({ s, x: m.x - wx * s, y: m.y - wy * s });
    } else if (punteros.current.size === 1) {
      const dx = p.x - g.x0, dy = p.y - g.y0;
      if (!g.movio && Math.hypot(dx, dy) > 6) g.movio = true;
      if (g.movio) {
        tocado.current = true;
        setVista({ s: g.v0.s, x: g.v0.x + dx, y: g.v0.y + dy });
      }
    }
  }

  function arriba(e: PE<HTMLDivElement>) {
    if (!punteros.current.has(e.pointerId)) return;
    const p = local(e);
    punteros.current.delete(e.pointerId);
    const g = gesto.current;
    if (punteros.current.size === 0) {
      if (g && !g.movio && e.type === "pointerup") {
        const v = vistaRef.current;
        if (dibujo) onPunto([Math.round((p.x - v.x) / v.s), Math.round((p.y - v.y) / v.s)]);
        else onElegir(g.zona);
      }
      gesto.current = null;
    } else if (punteros.current.size === 1) {
      // Termina el pellizco: el dedo que queda sigue arrastrando desde donde está.
      const [q] = dos();
      gesto.current = { x0: q.x, y0: q.y, v0: vistaRef.current, movio: true, zona: null };
    }
  }

  const centro = () => {
    const el = caja.current;
    return { x: (el?.clientWidth ?? 0) / 2, y: (el?.clientHeight ?? 0) / 2 };
  };

  return (
    <div className="visor-marco">
      <div ref={caja} className={`visor${dibujo ? " dibujando" : ""}`} onPointerDown={abajo} onPointerMove={mover} onPointerUp={arriba}
        onPointerCancel={arriba} role="application" aria-label={`Plano: ${plano.piso}, ${plano.edificio}`}>
        <svg width="100%" height="100%">
          <g transform={`translate(${vista.x} ${vista.y}) scale(${vista.s})`}>
            <rect width={plano.ancho} height={plano.alto} fill="#fff" />
            {url && <image href={url} width={plano.ancho} height={plano.alto} />}
            {zonas.map((z) => {
              const c = colores.get(z.id)?.color ?? "rojo";
              const cls = `zona z-${c}${z.id === seleccion ? " sel" : ""}${filtro && filtro !== c ? " atenuada" : ""}`;
              const titulo = `${z.codigo} ${z.nombre} — ${TITULO_ESTADO[c]}`;
              return z.punto ? (
                <circle key={z.id} data-zona={z.id} className={cls} cx={z.x} cy={z.y} r={Math.max(...z.poligono.map((p) => Math.hypot(p[0] - z.x, p[1] - z.y)))}>
                  <title>{titulo}</title>
                </circle>
              ) : (
                <polygon key={z.id} data-zona={z.id} className={cls} points={z.poligono.map((p) => p.join(",")).join(" ")}>
                  <title>{titulo}</title>
                </polygon>
              );
            })}
            {dibujo && dibujo.length > 0 && (
              <g className="trazo">
                <polygon points={dibujo.map((p) => p.join(",")).join(" ")} />
                {dibujo.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={5 / vista.s} />)}
              </g>
            )}
          </g>
        </svg>
        {!url && <div className="visor-cargando"><Cargando texto="Cargando plano…" /></div>}
      </div>
      <div className="visor-botones">
        <button type="button" className="btn" aria-label="Acercar" onClick={() => { const c = centro(); zoomEn(c.x, c.y, 1.5); }}>+</button>
        <button type="button" className="btn" aria-label="Alejar" onClick={() => { const c = centro(); zoomEn(c.x, c.y, 1 / 1.5); }}>−</button>
        <button type="button" className="btn" onClick={() => { tocado.current = false; ajustar(); }}>Ver todo</button>
      </div>
    </div>
  );
}

function BarraDibujo({ dibujo, onDeshacer, onCancelar, onGuardar }: {
  dibujo: { zonaId: string | null; puntos: Punto[] };
  onDeshacer: () => void;
  onCancelar: () => void;
  onGuardar: (codigo: string, nombre: string) => void;
}) {
  const [codigo, setCodigo] = useState("");
  const [nombre, setNombre] = useState("");
  const listo = dibujo.puntos.length >= 3 && (dibujo.zonaId !== null || codigo.trim() !== "");
  return (
    <div className="panel dibujo">
      <p className="banner">
        {dibujo.zonaId ? "Redibujando el contorno. " : "Zona nueva. "}
        Tocá las esquinas del despacho en orden, siguiendo las paredes ({dibujo.puntos.length} puntos). Podés acercar y mover el plano mientras tanto.
      </p>
      {dibujo.zonaId === null && (
        <div className="grid2">
          <div className="field"><label htmlFor="dz-cod">Número</label>
            <input id="dz-cod" value={codigo} maxLength={30} onChange={(e) => setCodigo(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} /></div>
          <div className="field"><label htmlFor="dz-nom">Nombre</label>
            <input id="dz-nom" value={nombre} maxLength={150} onChange={(e) => setNombre(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} /></div>
        </div>
      )}
      <div className="actions">
        <button type="button" className="btn" disabled={!dibujo.puntos.length} onClick={onDeshacer}>Deshacer punto</button>
        <button type="button" className="btn" onClick={onCancelar}>Cancelar</button>
        <button type="button" className="btn primary" disabled={!listo} onClick={() => onGuardar(codigo, nombre)}>Guardar zona</button>
      </div>
    </div>
  );
}

function ListaZonas({ zonas, colores, filtro, onElegir }: {
  zonas: Zona[]; colores: Map<string, ColorZona>; filtro: EstadoZona | null; onElegir: (id: string) => void;
}) {
  const ordenadas = useMemo(() => [...zonas]
    .filter((z) => !filtro || colores.get(z.id)?.color === filtro)
    .sort((a, b) => a.codigo.localeCompare(b.codigo, "es", { numeric: true })), [zonas, colores, filtro]);
  return (
    <details className="panel lista-zonas">
      <summary>Lista de despachos de este piso ({ordenadas.length}{filtro ? `, solo «${TITULO_ESTADO[filtro]}»` : ""})</summary>
      <ul className="zonas">
        {ordenadas.map((z) => {
          const c = colores.get(z.id);
          return (
            <li key={z.id}>
              <button type="button" onClick={() => onElegir(z.id)}>
                <i className={`punto-${c?.color ?? "rojo"}`} aria-label={TITULO_ESTADO[c?.color ?? "rojo"]} />
                <b className="mono">{z.codigo}</b>
                <span>{z.nombre || <span className="muted">Sin nombre</span>}</span>
                {z.ubicacion_nombre && <span className="zona-ubic">{z.ubicacion_nombre}</span>}
                {z.nota && <span className="zona-nota" title={z.nota}>Nota</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

// ---------- ficha de la zona ----------

function FichaZona({ zona, plano, color, puedeEditar, esAdmin, onCerrar, onCambiar, onRedibujar, onBorrar }: {
  zona: Zona;
  plano: Plano;
  color: ColorZona;
  puedeEditar: boolean;
  esAdmin: boolean;
  onCerrar: () => void;
  onCambiar: (c: CambiosZona, aviso?: string) => void;
  onRedibujar: () => void;
  onBorrar: () => Promise<void>;
}) {
  const { ubicaciones, categorias } = useSesion();
  const avisar = useAviso();
  const navegar = useNavigate();
  const [nota, setNota] = useState(zona.nota);
  const [nombre, setNombre] = useState(zona.nombre);
  const [renombrando, setRenombrando] = useState(false);
  const [ubic, setUbic] = useState("");
  const [vinculando, setVinculando] = useState(!zona.ubicacion_id);
  const [ocupado, setOcupado] = useState(false);
  const sugeridas = useMemo(() => (zona.ubicacion_id ? [] : sugerirUbicaciones(zona, plano.edificio, ubicaciones)),
    [zona, plano.edificio, ubicaciones]);
  const elegida = ubicaciones.find((u) => normalizarBusqueda(u.nombre) === normalizarBusqueda(ubic));

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onCerrar(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onCerrar]);

  function vincular(id: string | null) {
    onCambiar({ ubicacion_id: id }, id ? "Ubicación vinculada: el color sigue a sus inventarios." : "Se quitó el vínculo.");
    setVinculando(!id);
    setUbic("");
  }

  async function empezarInventario() {
    if (!zona.ubicacion_id) return;
    setOcupado(true);
    try {
      navegar(`/control/${await iniciarControl(zona.ubicacion_id)}`);
    } catch (e) {
      avisar(mensajeError(e));
      setOcupado(false);
    }
  }

  async function planilla() {
    const u = ubicaciones.find((x) => x.id === zona.ubicacion_id);
    if (!u) return;
    setOcupado(true);
    try {
      const cat = new Map(categorias.map((c) => [c.id, c.nombre]));
      const bienes = (await todosLosBienes({ ...FILTROS_VACIOS, ubicacion: u.id })).sort((a, b) =>
        (cat.get(a.categoria_id) ?? "").localeCompare(cat.get(b.categoria_id) ?? "", "es") || a.numero.localeCompare(b.numero));
      if (!bienes.length) avisar("Esta ubicación no tiene bienes registrados.");
      else await pdfPlanilla(u, bienes, (id) => cat.get(id));
    } catch (e) {
      avisar(mensajeError(e));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <aside className="hoja-zona" role="dialog" aria-label={`Despacho ${zona.codigo}`}>
      <div className="hoja-cabeza">
        <div className="hoja-titulo">
          <span className={`zona-chip z-${color.color}`}>{zona.codigo || "—"}</span>
          {renombrando ? (
            <span className="renombrar">
              <input value={nombre} maxLength={150} autoFocus aria-label="Nombre del despacho" onChange={(e) => setNombre(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
              <button type="button" className="btn primary" onClick={() => { onCambiar({ nombre: nombre.trim() }, "Nombre guardado."); setRenombrando(false); }}>OK</button>
            </span>
          ) : (
            <h2>{zona.nombre || "Sin nombre"}{puedeEditar && (
              <button type="button" className="link renombrar-btn" onClick={() => setRenombrando(true)}>Cambiar</button>
            )}</h2>
          )}
          <span className="note">{plano.piso} · {plano.edificio}</span>
        </div>
        <button type="button" className="btn cerrar" aria-label="Cerrar" onClick={onCerrar}>×</button>
      </div>

      <div className={`estado-actual e-${color.color}`}>
        <b>{TITULO_ESTADO[color.color]}</b>
        <span>{color.automatico ? `Automático: ${color.motivo}` : `Marcado por ${zona.actualizado_por_nombre ?? "alguien"} el ${fmtFechaHora(zona.actualizado_en)}`}</span>
      </div>

      {puedeEditar && (
        <div className="marcar" role="group" aria-label="Marcar">
          {ESTADOS_ZONA.map((e) => (
            <button key={e.valor} type="button" className={`marca m-${e.valor}`} aria-pressed={zona.estado === e.valor}
              onClick={() => onCambiar({ estado: zona.estado === e.valor ? null : e.valor }, `Marcado: ${e.titulo}.`)}>
              <b>{e.titulo}</b><small>{e.detalle}</small>
            </button>
          ))}
          {zona.estado && (
            <button type="button" className="link" onClick={() => onCambiar({ estado: null }, "Vuelve a automático.")}>
              Volver a automático {zona.ubicacion_id ? "(según los inventarios de la ubicación)" : "(sin ubicación vinculada queda en rojo)"}
            </button>
          )}
        </div>
      )}

      <div className="field">
        <label htmlFor="zn-nota">Notas</label>
        {puedeEditar ? (
          <>
            <textarea id="zn-nota" rows={3} maxLength={1000} value={nota} placeholder="Algo a aclarar de este despacho…"
              onChange={(e) => setNota(e.target.value)} />
            {nota !== zona.nota && (
              <div className="actions">
                <button type="button" className="btn primary" onClick={() => onCambiar({ nota: nota.trim() }, "Nota guardada.")}>Guardar nota</button>
                <button type="button" className="btn" onClick={() => setNota(zona.nota)}>Descartar</button>
              </div>
            )}
          </>
        ) : <p className="nota-texto">{zona.nota || <span className="muted">Sin notas.</span>}</p>}
      </div>

      <div className="field">
        <span className="eyebrow">Ubicación en el inventario</span>
        {zona.ubicacion_id && !vinculando ? (
          <div className="vinculo">
            <p><b>{zona.ubicacion_nombre}</b> · {zona.bienes} {zona.bienes === 1 ? "bien" : "bienes"}</p>
            <div className="actions">
              <Link className="btn" to={`/listado?ubicacion=${zona.ubicacion_id}`}>Ver bienes</Link>
              {zona.control_estado === "abierto" && zona.control_id ? (
                <Link className="btn primary" to={`/control/${zona.control_id}`}>Seguir inventario</Link>
              ) : puedeEditar && (
                <button type="button" className="btn primary" disabled={ocupado} onClick={() => void empezarInventario()}>Hacer inventario</button>
              )}
              {zona.control_estado === "cerrado" && zona.control_id && (
                <Link className="btn" to={`/control/${zona.control_id}`}>Último inventario</Link>
              )}
              <button type="button" className="btn" disabled={ocupado || !zona.bienes} onClick={() => void planilla()}>Planilla PDF</button>
            </div>
            {puedeEditar && (
              <div className="actions">
                <button type="button" className="link" onClick={() => setVinculando(true)}>Cambiar ubicación</button>
                <button type="button" className="link" onClick={() => vincular(null)}>Quitar vínculo</button>
              </div>
            )}
          </div>
        ) : puedeEditar ? (
          <div className="vinculo">
            <p className="note">Vinculala a la ubicación de la lista que corresponde a este despacho: el color va a salir solo de sus inventarios y vas a poder ver sus bienes desde acá.</p>
            {sugeridas.length > 0 && (
              <div className="sugeridas">
                <span className="note">¿Es alguna de estas?</span>
                {sugeridas.map((u) => (
                  <button key={u.id} type="button" className="fc" onClick={() => vincular(u.id)}>{u.nombre}</button>
                ))}
              </div>
            )}
            <SelectorUbicacion id="zn-ubic" valor={ubic} onCambio={setUbic} edificio={plano.edificio} />
            <div className="actions">
              <button type="button" className="btn primary" disabled={!elegida} onClick={() => elegida && vincular(elegida.id)}>Vincular</button>
              {zona.ubicacion_id && <button type="button" className="btn" onClick={() => setVinculando(false)}>Cancelar</button>}
            </div>
          </div>
        ) : <p className="note">Sin ubicación vinculada.</p>}
      </div>

      {esAdmin && (
        <div className="actions admin-zona">
          <button type="button" className="btn" onClick={onRedibujar}>Redibujar contorno</button>
          <BotonConfirmar confirmar="¿Borrar la zona?" onConfirm={() => void onBorrar()}>Borrar zona</BotonConfirmar>
        </div>
      )}
    </aside>
  );
}

// ---------- Admin → Planos: cargar el paquete ----------

export function ImportarPlanos() {
  const avisar = useAviso();
  const [paquete, setPaquete] = useState<PlanoPaquete[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [cargando, setCargando] = useState(false);

  async function leer(f: File | undefined) {
    setError(null); setLog([]); setPaquete(null);
    if (!f) return;
    try {
      setPaquete(validarPaquete(JSON.parse(await f.text()) as unknown));
    } catch (e) {
      setError(e instanceof SyntaxError ? "El archivo no es un JSON válido." : mensajeError(e));
    }
  }

  async function cargar() {
    if (!paquete) return;
    setCargando(true);
    const salida: string[] = [];
    for (const p of paquete) {
      try {
        const n = await importarPlano(p);
        salida.push(`${p.edificio} · ${p.piso}: ${n ? `${n} zonas cargadas` : "ya estaba; se actualizó la imagen y se conservaron sus marcas"}`);
      } catch (e) {
        salida.push(`${p.edificio} · ${p.piso}: ERROR — ${mensajeError(e)}`);
      }
      setLog([...salida]);
    }
    setCargando(false);
    avisar("Planos cargados.");
  }

  return (
    <div className="panel">
      <h2>Planos de los edificios</h2>
      <p className="note">
        Cargá el archivo <b>planos-parlamento.json</b> (imágenes y despachos de cada planta). Los planos quedan guardados en la base,
        visibles solo para usuarios de la app. Si un plano ya estaba cargado, se actualiza la imagen y se conservan sus marcas y notas.
      </p>
      <label className="btn filebtn">Elegir archivo…
        <input type="file" accept=".json,application/json" onChange={(e) => void leer(e.target.files?.[0])} />
      </label>
      {error && <p className="err-text">{error}</p>}
      {paquete && (
        <>
          <p>{paquete.length} plantas, {paquete.reduce((a, p) => a + p.zonas.length, 0)} zonas.</p>
          <ul className="lista-simple">{paquete.map((p) => <li key={p.clave}>{p.edificio} · {p.piso} ({p.zonas.length})</li>)}</ul>
          <div className="actions">
            <button type="button" className="btn primary" disabled={cargando} onClick={() => void cargar()}>
              {cargando ? `Cargando… (${log.length}/${paquete.length})` : "Cargar planos"}</button>
          </div>
        </>
      )}
      {log.length > 0 && <ul className="lista-simple">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>}
      {!cargando && log.length > 0 && <Link className="btn" to="/planos">Ver los planos</Link>}
    </div>
  );
}
