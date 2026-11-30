import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { useSesion } from "../hooks/sesion";
import { BotonConfirmar, Cargando, ChipOrganismo, Etiqueta, PillEstado, SelectorUbicacion, useAviso, useUrlsFotos } from "../components/ui";
import { borrarBien, cargarMovimientos, nombresDe, obtenerBien, trasladarBien } from "../lib/datos";
import { mostrarAtributo, parsearAtributos } from "../lib/campos";
import { mensajeError } from "../lib/supabase";
import { nombreUnidad, textoUbicacion, type BienFila, type Movimiento } from "../lib/tipos";

const fmtFecha = (iso: string) => new Date(iso).toLocaleString("es-UY", { dateStyle: "medium", timeStyle: "short" });
const fmtDia = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("es-UY", { dateStyle: "medium" });
const TIPO_MOV = { alta: "Alta en ", traslado: "Traslado a ", correccion: "Corrección: ", importacion: "Importado en " } as const;

export function Ficha() {
  const { numero = "" } = useParams();
  const { puedeEditar, esAdmin, categorias, organismos } = useSesion();
  const navegar = useNavigate();
  const via = (useLocation().state as { via?: string } | null)?.via;
  const avisar = useAviso();
  const [bien, setBien] = useState<BienFila | null | undefined>(undefined);
  const [movs, setMovs] = useState<Movimiento[]>([]);
  const [nombres, setNombres] = useState<Map<string, string>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [fotoActiva, setFotoActiva] = useState(0);
  const [ampliada, setAmpliada] = useState<string | null>(null);
  const [traslado, setTraslado] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const b = await obtenerBien(numero);
      setBien(b);
      if (b) {
        const m = await cargarMovimientos(b.id);
        setMovs(m);
        setNombres(new Map(await nombresDe([...m.map((x) => x.usuario), b.actualizado_por])));
      }
    } catch (e) {
      setError(mensajeError(e));
    }
  }, [numero]);

  useEffect(() => {
    setBien(undefined);
    setFotoActiva(0);
    setTraslado(false);
    void cargar();
  }, [cargar]);

  const fotos = useMemo(() => bien?.bien_fotos ?? [], [bien]);
  const urls = useUrlsFotos(fotos.map((f) => f.ruta));

  if (error) return <div className="panel"><p className="err-text">{error}</p></div>;
  if (bien === undefined) return <Cargando />;
  if (bien === null) {
    return (
      <div className="panel empty">
        <h3>No encontré el bien <Etiqueta numero={numero} /></h3>
        <p>Puede que no esté registrado todavía o que lo hayan eliminado.</p>
        <div className="actions">
          {puedeEditar && <Link className="btn primary" to={`/nuevo?numero=${encodeURIComponent(numero)}`}>Registrarlo</Link>}
          <Link className="btn" to="/">Volver a buscar</Link>
        </div>
      </div>
    );
  }

  const categoria = categorias.find((c) => c.id === bien.categoria_id);
  const organismo = organismos.find((o) => o.codigo === bien.organismo);
  const atributos = parsearAtributos(bien.atributos);
  const fotoUrl = fotos[fotoActiva] ? urls.get(fotos[fotoActiva].ruta) : undefined;

  const ubic = bien.ubicacion;
  const codigoAnterior = typeof bien.origen?.codigo_ubicacion === "string" ? bien.origen.codigo_ubicacion : "";
  const fotoEnSistemaAnterior = bien.origen?.imagen === "SI" && fotos.length === 0;
  const datos: [string, string][] = [
    ["Organismo (etiqueta)", organismo?.nombre ?? bien.organismo],
    ["Unidad ejecutora", nombreUnidad(bien.unidad_ejecutora)],
    ["Categoría", categoria?.nombre ?? ""],
    ["Descripción", bien.descripcion],
    ["Marca / autor", bien.marca],
    ["Modelo", bien.modelo],
    ["N° de serie", bien.serie],
    ["Ubicación", ubic?.nombre ?? ""],
    ["Situación", bien.detalle_ubicacion],
    ["Piso", ubic?.piso ?? ""],
    ["Edificio", ubic?.edificio ?? ""],
    ["A cargo de", bien.responsable],
    ...(categoria?.campos ?? []).map((c): [string, string] => [c.etiqueta, mostrarAtributo(c, atributos[c.clave])]),
    ["Fecha de alta", bien.fecha_alta ? fmtDia(bien.fecha_alta) : ""],
    ["Expediente / sol. de gasto", bien.expediente],
    ["Observaciones", bien.observaciones],
    ["Código de ubicación (sistema anterior)", codigoAnterior !== bien.detalle_ubicacion ? codigoAnterior : ""],
  ];

  return (
    <section className="view">
      {via && <div className="banner">{via === "qr" ? "Encontrado por el código QR." : "Encontrado por número."}</div>}

      <div className="ficha-head">
        <div className="line">
          <Etiqueta numero={bien.numero} grande />
          <ChipOrganismo codigo={bien.organismo} largo />
          <PillEstado estado={bien.estado} />
        </div>
        <div className="muted">{[categoria?.nombre, bien.descripcion].filter(Boolean).join(" — ")}</div>
        <div className="eyebrow">Está en</div>
        <div className={ubic?.virtual || !ubic ? "loc-big sin-ubicar" : "loc-big"}>
          {ubic?.virtual ? `Sin ubicar — ${ubic.nombre}` : textoUbicacion(ubic) || "Sin ubicación cargada"}
        </div>
        {bien.detalle_ubicacion && <div><span className="situacion">{bien.detalle_ubicacion}</span></div>}
        {bien.responsable && <div className="muted">A cargo de {bien.responsable}</div>}
      </div>

      {fotos.length ? (
        <div className="gallery">
          <button type="button" className="main" onClick={() => fotoUrl && setAmpliada(fotoUrl)} aria-label="Ampliar foto">
            {fotoUrl ? <img src={fotoUrl} alt={`Foto del bien ${bien.numero}`} /> : <span className="spinner" />}
          </button>
          {fotos.length > 1 && (
            <div className="strip">
              {fotos.map((f, i) => (
                <button key={f.id} type="button" aria-pressed={i === fotoActiva} aria-label={`Foto ${i + 1}`} onClick={() => setFotoActiva(i)}>
                  {urls.get(f.ruta) ? <img src={urls.get(f.ruta)} alt="" loading="lazy" /> : <span className="thumb" />}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="nophoto">
          {fotoEnSistemaAnterior ? "Este bien tiene foto en el sistema anterior, pero todavía no en esta app." : "Este bien todavía no tiene foto."}
        </div>
      )}

      {(puedeEditar || esAdmin) && (
        <div className="actions">
          {puedeEditar && <button type="button" className="btn primary" onClick={() => setTraslado(true)}>Registrar traslado</button>}
          {puedeEditar && <Link className="btn" to={`/bien/${bien.numero}/editar`}>Editar ficha y fotos</Link>}
          {esAdmin && (
            <BotonConfirmar confirmar="Tocá de nuevo para eliminar" onConfirm={() => {
              borrarBien(bien)
                .then(() => {
                  avisar(`Bien ${bien.numero} eliminado`);
                  navegar("/listado");
                })
                .catch((e: unknown) => avisar(mensajeError(e)));
            }}>Eliminar</BotonConfirmar>
          )}
        </div>
      )}

      {traslado && (
        <FormTraslado bien={bien} onCancelar={() => setTraslado(false)} onListo={() => {
          setTraslado(false);
          avisar("Traslado registrado");
          void cargar();
        }} />
      )}

      <div className="panel">
        <h2>Datos</h2>
        <dl className="kv">
          {datos.filter(([, v]) => v).map(([k, v]) => (
            <div key={k} className="kv-row"><dt>{k}</dt><dd>{v}</dd></div>
          ))}
          {bien.qr_texto && bien.qr_texto !== bien.numero && (
            <div className="kv-row"><dt>Contenido del QR</dt><dd className="mono">{bien.qr_texto}</dd></div>
          )}
        </dl>
        <p className="note">
          Última modificación: {fmtFecha(bien.actualizado_en)}
          {bien.actualizado_por && nombres.get(bien.actualizado_por) ? ` por ${nombres.get(bien.actualizado_por)}` : ""}
        </p>
      </div>

      {movs.length > 0 && (
        <div className="panel">
          <h2>Historial de ubicaciones</h2>
          <ol className="hist">
            {movs.map((m) => (
              <li key={m.id}>
                <div>
                  <div>
                    <strong>{TIPO_MOV[m.tipo]}</strong>
                    {m.ubicacion_nombre || "sin ubicación"}{m.responsable ? ` — ${m.responsable}` : ""}
                  </div>
                  {m.nota && <div className="note">{m.remito_id ? <Link to={`/remitos/${m.remito_id}`}>{m.nota}</Link> : m.nota}</div>}
                  <div className="when">
                    {fmtFecha(m.fecha)}{m.usuario && nombres.get(m.usuario) ? ` · ${nombres.get(m.usuario)}` : ""}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}

      <Link className="btn" to="/">Escanear otro</Link>

      {ampliada && (
        <div className="lightbox" onClick={() => setAmpliada(null)} role="dialog" aria-label="Foto ampliada">
          <img src={ampliada} alt={`Foto ampliada del bien ${bien.numero}`} />
        </div>
      )}
    </section>
  );
}

function FormTraslado({ bien, onCancelar, onListo }: { bien: BienFila; onCancelar: () => void; onListo: () => void }) {
  const { resolverUbicacion } = useSesion();
  const [ubicacion, setUbicacion] = useState("");
  const [responsable, setResponsable] = useState(bien.responsable);
  const [nota, setNota] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (!ubicacion.trim()) {
      setError("Indicá a qué ubicación se lleva.");
      return;
    }
    setGuardando(true);
    try {
      const ubicacion_id = await resolverUbicacion(ubicacion);
      await trasladarBien(bien.id, { ubicacion_id, responsable, nota });
      onListo();
    } catch (err) {
      setError(mensajeError(err));
      setGuardando(false);
    }
  }

  return (
    <form className="panel" onSubmit={(e) => void guardar(e)}
      onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }}>
      <h2>Registrar traslado</h2>
      <p className="note">La ubicación actual ({textoUbicacion(bien.ubicacion) || "sin ubicación"}) queda en el historial.</p>
      <div className="field">
        <label htmlFor="tr-ubicacion">Nueva ubicación *</label>
        <SelectorUbicacion id="tr-ubicacion" valor={ubicacion} onCambio={setUbicacion} permitirNueva />
      </div>
      <div className="grid2">
        <div className="field">
          <label htmlFor="tr-responsable">A cargo de</label>
          <input id="tr-responsable" type="text" value={responsable} onChange={(e) => setResponsable(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="tr-nota">Motivo o nota</label>
          <input id="tr-nota" type="text" value={nota} onChange={(e) => setNota(e.target.value)}
            placeholder="Ej. Cambio de despacho, apareció en otra sala" />
        </div>
      </div>
      {error && <p className="err-text" role="alert">{error}</p>}
      <div className="actions">
        <button className="btn primary" type="submit" disabled={guardando}>{guardando ? "Guardando…" : "Guardar traslado"}</button>
        <button className="btn" type="button" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  );
}
