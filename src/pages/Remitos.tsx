import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { useSesion } from "../hooks/sesion";
import { EVENTO_LECTOR, useConFoco } from "../hooks/useLectorTeclado";
import { Escaner } from "../components/Escaner";
import { BotonConfirmar, Cargando, Etiqueta, SelectorEdificio, SelectorUbicacion, useAviso } from "../components/ui";
import { bienesPorIds, buscarBienes, nombresDe } from "../lib/datos";
import { emitirRemito, listarRemitos, obtenerRemito, type FiltrosRemitos, type ItemRemito, type Remito } from "../lib/remitos";
import { clavesCandidatas } from "../lib/numero";
import { descargarCsv, fmtFecha, fmtFechaHora, hoy, pitido } from "../lib/descarga";
import { mensajeError } from "../lib/supabase";
import { textoUbicacion, type BienFila } from "../lib/tipos";

const fmtDia = (d: string) => fmtFecha(d + "T12:00");

// ---------- remitos emitidos ----------

export function Remitos() {
  const { puedeEditar, ubicaciones } = useSesion();
  const navegar = useNavigate();
  const [f, setF] = useState<FiltrosRemitos>({ desde: hoy(-90), hasta: hoy(), nro: "", incidente: "", observaciones: "", ubicacion: "" });
  const [ubicTexto, setUbicTexto] = useState("");
  const [lista, setLista] = useState<Remito[] | null>(null);
  const [nombres, setNombres] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const clave = JSON.stringify(f);

  useEffect(() => {
    let vivo = true;
    const t = window.setTimeout(() => {
      setError(null);
      listarRemitos(f)
        .then(async (r) => {
          if (!vivo) return;
          setLista(r);
          setNombres(new Map(await nombresDe(r.map((x) => x.usuario))));
        })
        .catch((e: unknown) => vivo && setError(mensajeError(e)));
    }, 300);
    return () => {
      vivo = false;
      window.clearTimeout(t);
    };
  }, [clave]);

  const set = (k: keyof FiltrosRemitos, v: string) => setF((prev) => ({ ...prev, [k]: v }));

  return (
    <section className="view">
      <div className="panel">
        <div className="list-head">
          <h2>Remitos emitidos {lista ? `(${lista.length})` : ""}</h2>
          <div className="actions">
            {puedeEditar && <Link className="btn primary" to="/remitos/nuevo">+ Nuevo remito</Link>}
            <button type="button" className="btn" disabled={!lista?.length}
              onClick={() => lista && descargarCsv("remitos", ["N°", "Fecha", "Destino", "Bienes", "Incidente", "Observaciones", "Usuario"],
                lista.map((r) => [r.nro, fmtDia(r.fecha), r.ubicacion_nombre, r.cantidad, r.incidente, r.observaciones, nombres.get(r.usuario ?? "") ?? ""]))}>
              Exportar (CSV)</button>
          </div>
        </div>
        <div className="filters">
          <label className="field"><span className="hint">Fecha desde</span><input type="date" value={f.desde} onChange={(e) => set("desde", e.target.value)} /></label>
          <label className="field"><span className="hint">hasta</span><input type="date" value={f.hasta} onChange={(e) => set("hasta", e.target.value)} /></label>
          <label className="field"><span className="hint">N° de remito</span><input type="search" inputMode="numeric" value={f.nro} onChange={(e) => set("nro", e.target.value)} /></label>
          <label className="field"><span className="hint">N° de incidente</span><input type="search" value={f.incidente} onChange={(e) => set("incidente", e.target.value)} /></label>
          <label className="field"><span className="hint">Observaciones</span><input type="search" value={f.observaciones} onChange={(e) => set("observaciones", e.target.value)} /></label>
          <div className="field"><span className="hint">Destino</span>
            <SelectorUbicacion id="rm-filtro-destino" valor={ubicTexto} placeholder="Todos" onCambio={(x) => {
              setUbicTexto(x);
              const u = ubicaciones.find((y) => y.nombre.toLowerCase() === x.trim().toLowerCase());
              set("ubicacion", x.trim() ? (u?.id ?? "x") : "");
            }} />
          </div>
        </div>
      </div>
      {error ? <div className="panel"><p className="err-text">{error}</p></div> : lista === null ? <Cargando /> : lista.length === 0 ? (
        <div className="panel empty">
          <h3>No hay remitos con esos filtros</h3>
          <p>Un remito traslada varios bienes juntos a un mismo destino y queda listo para imprimir y firmar.</p>
          {puedeEditar && <Link className="btn primary" to="/remitos/nuevo">Hacer el primero</Link>}
        </div>
      ) : (
        <div className="tabla-scroll alto">
          <table className="tabla">
            <thead><tr><th className="num">N°</th><th>Fecha</th><th>Destino</th><th className="num">Bienes</th><th>Incidente</th><th>Observaciones</th><th>Usuario</th></tr></thead>
            <tbody>
              {lista.map((r) => (
                <tr key={r.id} className="clic" onClick={() => navegar(`/remitos/${r.id}`)}>
                  <td className="num"><Link to={`/remitos/${r.id}`} onClick={(e) => e.stopPropagation()}>{r.nro}</Link></td>
                  <td className="nowrap">{fmtDia(r.fecha)}</td>
                  <td>{r.ubicacion_nombre}</td>
                  <td className="num">{r.cantidad}</td>
                  <td>{r.incidente}</td>
                  <td>{r.observaciones}</td>
                  <td>{nombres.get(r.usuario ?? "") ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------- nuevo remito ----------

type Lectura = { tipo: "ok" | "aviso" | "error"; texto: string };

export function NuevoRemito() {
  const { ubicaciones, categorias, resolverUbicacion } = useSesion();
  const navegar = useNavigate();
  const avisar = useAviso();
  const conFoco = useConFoco();
  const [destino, setDestino] = useState("");
  const [edifDestino, setEdifDestino] = useState("");
  const [fecha, setFecha] = useState(hoy());
  const [incidente, setIncidente] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [cambiarResponsable, setCambiarResponsable] = useState(false);
  const [responsable, setResponsable] = useState("");
  const [items, setItems] = useState<BienFila[]>([]);
  const itemsRef = useRef<BienFila[]>([]);
  itemsRef.current = items;
  // Bienes elegidos en el Listado ("Trasladar con remito").
  const precargados = (useLocation().state as { bienes?: string[] } | null)?.bienes;
  useEffect(() => {
    if (!precargados?.length) return;
    bienesPorIds(precargados)
      .then((bs) => { setItems(bs); setUltima({ tipo: "ok", texto: `${bs.length} bienes cargados desde el listado` }); })
      .catch((e: unknown) => setUltima({ tipo: "error", texto: mensajeError(e) }));
  }, [precargados]);
  const [manual, setManual] = useState("");
  const [camara, setCamara] = useState(false);
  const [ultima, setUltima] = useState<Lectura | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [emitiendo, setEmitiendo] = useState(false);
  const destinoUbic = ubicaciones.find((u) => u.nombre.toLowerCase() === destino.trim().toLowerCase());
  const cat = useMemo(() => new Map(categorias.map((c) => [c.id, c.nombre])), [categorias]);

  const agregar = useCallback(async (texto: string) => {
    const t = texto.trim();
    if (!t) return;
    try {
      const encontrados = await buscarBienes(clavesCandidatas(t), t);
      if (encontrados.length === 0) {
        pitido("error");
        setUltima({ tipo: "error", texto: `${t}: no está registrado en el inventario` });
        return;
      }
      if (encontrados.length > 1) {
        pitido("aviso");
        setUltima({ tipo: "aviso", texto: `Hay ${encontrados.length} bienes con ese número en distintos organismos. Escribilo con la letra (A, S, R o PA).` });
        return;
      }
      const b = encontrados[0];
      if (!b) return;
      if (itemsRef.current.some((x) => x.id === b.id)) {
        pitido("aviso");
        setUltima({ tipo: "aviso", texto: `${b.numero} ya está en el remito` });
        return;
      }
      pitido("ok");
      setUltima({ tipo: "ok", texto: `${b.numero} agregado` });
      setItems((prev) => (prev.some((x) => x.id === b.id) ? prev : [b, ...prev]));
    } catch (e) {
      pitido("error");
      setUltima({ tipo: "error", texto: mensajeError(e) });
    }
  }, []);

  useEffect(() => {
    const on = (e: Event) => void agregar((e as CustomEvent<string>).detail);
    window.addEventListener(EVENTO_LECTOR, on);
    return () => window.removeEventListener(EVENTO_LECTOR, on);
  }, [agregar]);

  async function emitir() {
    setError(null);
    if (!destino.trim()) return setError("Elegí la ubicación de destino.");
    if (!items.length) return setError("Agregá al menos un bien.");
    setEmitiendo(true);
    try {
      const ubicacion_id = destinoUbic?.id ?? (await resolverUbicacion(destino));
      const r = await emitirRemito({
        ubicacion_id, bienes: items.map((b) => b.id), fecha, incidente, observaciones,
        responsable: cambiarResponsable ? responsable : null,
      });
      avisar(`Remito N° ${r.nro} emitido`);
      navegar(`/remitos/${r.id}`, { replace: true });
    } catch (e) {
      setError(mensajeError(e));
      setEmitiendo(false);
    }
  }

  const yaEnDestino = destinoUbic ? items.filter((b) => b.ubicacion_id === destinoUbic.id).length : 0;

  return (
    <form className="formulario" onSubmit={(e: FormEvent) => e.preventDefault()}
      onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }}>
      <h2 className="titulo">Nuevo remito</h2>
      <fieldset>
        <legend>Destino</legend>
        <div className="grid2">
          <div className="field">
            <label htmlFor="rm-destino">Ubicación de destino *</label>
            <SelectorEdificio valor={edifDestino} onCambio={setEdifDestino} todos="Cualquier edificio" />
            <SelectorUbicacion id="rm-destino" valor={destino} onCambio={setDestino} edificio={edifDestino} permitirNueva />
          </div>
          <div className="field">
            <label htmlFor="rm-fecha">Fecha</label>
            <input id="rm-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </div>
        </div>
        <div className="grid2">
          <div className="field">
            <label htmlFor="rm-incidente">N° de incidente</label>
            <input id="rm-incidente" type="text" value={incidente} onChange={(e) => setIncidente(e.target.value)} />
          </div>
          <div className="field">
            <label className="check"><input type="checkbox" checked={cambiarResponsable} onChange={(e) => setCambiarResponsable(e.target.checked)} />Cambiar "a cargo de" de todos los bienes</label>
            {cambiarResponsable && <input type="text" aria-label="A cargo de" value={responsable} onChange={(e) => setResponsable(e.target.value)} placeholder="Nuevo responsable (vacío = sin responsable)" />}
          </div>
        </div>
        <div className="field">
          <label htmlFor="rm-obs">Observaciones</label>
          <textarea id="rm-obs" value={observaciones} onChange={(e) => setObservaciones(e.target.value)} placeholder="Motivo del traslado, quién lo pidió, etc." />
        </div>
      </fieldset>

      <fieldset>
        <legend>Bienes ({items.length})</legend>
        <div className={conFoco ? "reader on" : "reader"}>
          <span className="dot" />
          <span>{conFoco ? "Lector listo: escaneá cada bien que se lleva" : "Tocá la pantalla una vez para activar el lector"}</span>
        </div>
        {ultima && <div className={`lectura lectura-${ultima.tipo}`} role="status"><strong>{ultima.texto}</strong></div>}
        <div className="actions">
          <button type="button" className="btn" onClick={() => setCamara(true)}>Escanear con la cámara</button>
        </div>
        <div className="search-row">
          <input type="text" className="mono" value={manual} onChange={(e) => setManual(e.target.value)} aria-label="Número"
            placeholder="O escribí el número" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const t = manual; setManual(""); void agregar(t); } }} />
          <button type="button" className="btn" onClick={() => { const t = manual; setManual(""); void agregar(t); }}>Agregar</button>
        </div>
        {yaEnDestino > 0 && <p className="note aviso">{yaEnDestino} de estos bienes ya están en el destino.</p>}
        {items.length > 0 && (
          <div className="tabla-scroll">
            <table className="tabla">
              <thead><tr><th>Número</th><th>Bien</th><th>Serie</th><th>Está en</th><th /></tr></thead>
              <tbody>
                {items.map((b) => (
                  <tr key={b.id}>
                    <td><Etiqueta numero={b.numero} /></td>
                    <td>{[cat.get(b.categoria_id), b.descripcion, [b.marca, b.modelo].filter(Boolean).join(" ")].filter(Boolean).join(" — ")}</td>
                    <td className="mono">{b.serie}</td>
                    <td>{textoUbicacion(b.ubicacion) || "Sin ubicación"}</td>
                    <td><button type="button" className="link" onClick={() => setItems((prev) => prev.filter((x) => x.id !== b.id))}>Quitar</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </fieldset>

      {error && <p className="err-text" role="alert">{error}</p>}
      <div className="form-foot">
        <Link className="btn" to="/remitos">Cancelar</Link>
        <BotonConfirmar confirmar={`Confirmar: trasladar ${items.length} bienes`} onConfirm={() => void emitir()} disabled={emitiendo || !items.length} principal>
          {emitiendo ? "Emitiendo…" : `Emitir remito (${items.length})`}
        </BotonConfirmar>
      </div>
      {camara && <Escaner onCerrar={() => setCamara(false)} onLeer={(t) => { setCamara(false); void agregar(t); }} />}
    </form>
  );
}

// ---------- ver / imprimir un remito ----------

export function VerRemito() {
  const { id = "" } = useParams();
  const { categorias, ubicaciones } = useSesion();
  const [datos, setDatos] = useState<{ remito: Remito; items: ItemRemito[] } | null | undefined>(undefined);
  const [usuario, setUsuario] = useState("");
  const [error, setError] = useState<string | null>(null);
  const cat = useMemo(() => new Map(categorias.map((c) => [c.id, c.nombre])), [categorias]);

  useEffect(() => {
    obtenerRemito(id)
      .then(async (d) => {
        setDatos(d);
        if (d?.remito.usuario) setUsuario((await nombresDe([d.remito.usuario])).get(d.remito.usuario) ?? "");
      })
      .catch((e: unknown) => setError(mensajeError(e)));
  }, [id]);

  if (error) return <div className="panel"><p className="err-text">{error}</p></div>;
  if (datos === undefined) return <Cargando />;
  if (datos === null) return <div className="panel empty"><h3>No encontré ese remito</h3><Link className="btn" to="/remitos">Volver</Link></div>;
  const { remito: r, items } = datos;
  const destino = ubicaciones.find((u) => u.id === r.ubicacion_id);

  return (
    <section className="view">
      <div className="panel remito">
        <div className="list-head">
          <div>
            <div className="eyebrow">Inventario Patrimonial · Parlamento del Uruguay</div>
            <h2 className="remito-titulo">Remito N° {r.nro}</h2>
          </div>
          <div className="actions no-print">
            <button type="button" className="btn primary" onClick={() => window.print()}>Imprimir / PDF</button>
            <button type="button" className="btn" onClick={() => descargarCsv(`remito-${r.nro}`, ["Número", "Categoría", "Descripción", "Marca", "Modelo", "Serie", "Origen"],
              items.map((i) => [i.numero, cat.get(i.bien?.categoria_id ?? "") ?? "", i.bien?.descripcion ?? "", i.bien?.marca ?? "", i.bien?.modelo ?? "", i.bien?.serie ?? "", i.origen_nombre]))}>
              Exportar (CSV)</button>
          </div>
        </div>
        <dl className="kv">
          <div className="kv-row"><dt>Fecha</dt><dd>{fmtDia(r.fecha)}</dd></div>
          <div className="kv-row"><dt>Destino</dt><dd>{destino ? textoUbicacion(destino) : r.ubicacion_nombre}</dd></div>
          {r.responsable && <div className="kv-row"><dt>A cargo de</dt><dd>{r.responsable}</dd></div>}
          {r.incidente && <div className="kv-row"><dt>N° de incidente</dt><dd>{r.incidente}</dd></div>}
          {r.observaciones && <div className="kv-row"><dt>Observaciones</dt><dd>{r.observaciones}</dd></div>}
          <div className="kv-row"><dt>Emitido</dt><dd>{fmtFechaHora(r.creado_en)}{usuario ? ` por ${usuario}` : ""}</dd></div>
          <div className="kv-row"><dt>Cantidad de bienes</dt><dd>{r.cantidad}</dd></div>
        </dl>
        <div className="tabla-scroll alto">
          <table className="tabla">
            <thead><tr><th className="num">#</th><th>Número</th><th>Bien</th><th>Marca / modelo</th><th>Serie</th><th>Origen</th></tr></thead>
            <tbody>
              {items.map((i, n) => (
                <tr key={i.id}>
                  <td className="num">{n + 1}</td>
                  <td><Link to={`/bien/${i.numero}`}><Etiqueta numero={i.numero} /></Link></td>
                  <td>{[cat.get(i.bien?.categoria_id ?? ""), i.bien?.descripcion].filter(Boolean).join(" — ")}</td>
                  <td>{[i.bien?.marca, i.bien?.modelo].filter(Boolean).join(" ")}</td>
                  <td className="mono">{i.bien?.serie}</td>
                  <td>{i.origen_nombre || "Sin ubicación"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="firmas">
          <div><span />Entregó (firma y aclaración)</div>
          <div><span />Recibió (firma y aclaración)</div>
        </div>
      </div>
      <div className="actions no-print">
        <Link className="btn" to="/remitos">Volver a remitos</Link>
      </div>
    </section>
  );
}
