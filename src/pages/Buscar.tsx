import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useSesion } from "../hooks/sesion";
import { useConFoco } from "../hooks/useLectorTeclado";
import { Escaner } from "../components/Escaner";
import { Cargando, Etiqueta, ListaBienes } from "../components/ui";
import { buscarBienes, contarPorOrganismo, contarSinUbicar, FILTROS_VACIOS, listarBienes, ultimosBienes } from "../lib/datos";
import { canonNumero, clavesCandidatas, esNumeroCompleto, extraerNumero } from "../lib/numero";
import { mensajeError } from "../lib/supabase";
import type { BienFila } from "../lib/tipos";

type Resultado =
  | { tipo: "buscando" }
  | { tipo: "varios"; bienes: BienFila[]; porTexto?: string; total?: number }
  | { tipo: "ninguno"; texto: string; numero: string; viaQr: boolean }
  | { tipo: "error"; mensaje: string };

export function Buscar() {
  const { puedeEditar, organismos, ubicaciones } = useSesion();
  const navegar = useNavigate();
  const [params, setParams] = useSearchParams();
  const conFoco = useConFoco();
  const [entrada, setEntrada] = useState("");
  const [camara, setCamara] = useState(false);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [conteo, setConteo] = useState<Record<string, number> | null>(null);
  const [sinUbicar, setSinUbicar] = useState<number | null>(null);
  const virtuales = ubicaciones.filter((u) => u.virtual).map((u) => u.id).join(",");
  const [ultimos, setUltimos] = useState<BienFila[] | null>(null);

  const resolver = useCallback(async (texto: string, viaQr: boolean) => {
    const t = texto.trim();
    if (!t) return;
    setResultado({ tipo: "buscando" });
    try {
      let encontrados = await buscarBienes(clavesCandidatas(t), viaQr ? t : undefined);
      let porTexto: string | undefined;
      let total = encontrados.length;
      // Sin número o sin resultados: se busca por serie, descripción, marca, modelo u observaciones.
      if (!encontrados.length && t.length >= 3) {
        const r = await listarBienes({ ...FILTROS_VACIOS, texto: t }, 0, 50);
        encontrados = r.filas;
        total = r.total;
        porTexto = t;
      }
      const unico = encontrados[0];
      if (encontrados.length === 1 && unico) {
        setResultado(null);
        navegar(`/bien/${unico.numero}`, { state: { via: porTexto ? "texto" : viaQr ? "qr" : "numero" } });
      } else if (encontrados.length > 1) {
        setResultado({ tipo: "varios", bienes: encontrados, porTexto, total });
      } else {
        setResultado({ tipo: "ninguno", texto: t, numero: canonNumero(extraerNumero(t)), viaQr });
      }
    } catch (e) {
      setResultado({ tipo: "error", mensaje: mensajeError(e) });
    }
  }, [navegar]);

  // Lecturas del lector de mano (llegan como ?leer=...).
  const leer = params.get("leer");
  useEffect(() => {
    if (leer === null) return;
    setParams({}, { replace: true });
    void resolver(leer, true);
  }, [leer, resolver, setParams]);

  useEffect(() => {
    let vivo = true;
    contarPorOrganismo().then((c) => vivo && setConteo(c)).catch(() => undefined);
    contarSinUbicar(virtuales ? virtuales.split(",") : []).then((n) => vivo && setSinUbicar(n)).catch(() => undefined);
    ultimosBienes(5).then((u) => vivo && setUltimos(u)).catch(() => vivo && setUltimos([]));
    return () => {
      vivo = false;
    };
  }, [virtuales]);

  function enviar(e: FormEvent) {
    e.preventDefault();
    const t = entrada;
    setEntrada("");
    void resolver(t, t.trim().length > 12);
  }

  const total = conteo ? Object.values(conteo).reduce((a, b) => a + b, 0) : null;

  return (
    <section className="view">
      <div className="scan">
        <div className="eyebrow">Identificar un bien</div>
        <h2>Escaneá la etiqueta</h2>
        <p>Apretá el gatillo del lector apuntando al QR, usá la cámara o escribí el número. Si la etiqueta está rota, buscá por serie o descripción.</p>
        <div className={conFoco ? "reader on" : "reader"} aria-live="polite">
          <span className="dot" />
          <span>{conFoco ? "Lector listo: apretá el gatillo" : "Tocá la pantalla una vez para activar el lector"}</span>
        </div>
        <button type="button" className="btn primary big" onClick={() => setCamara(true)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" />
            <rect x="8" y="8" width="3" height="3" /><rect x="13" y="8" width="3" height="3" /><rect x="8" y="13" width="3" height="3" />
            <path d="M13 13h3v3" />
          </svg>
          Escanear con la cámara
        </button>
        <div className="or">o escribí número, serie o descripción</div>
        <form className="search-row" onSubmit={enviar} autoComplete="off">
          <input type="text" className="mono" value={entrada} onChange={(e) => setEntrada(e.target.value)}
            placeholder="A00000016812, 16812, serie o «monitor viewsonic»" aria-label="Número, serie o descripción" enterKeyHint="search" />
          <button className="btn primary" type="submit">Buscar</button>
        </form>

        {resultado?.tipo === "buscando" && <div className="status"><Cargando texto="Buscando…" /></div>}
        {resultado?.tipo === "error" && <div className="status err"><strong>{resultado.mensaje}</strong></div>}
        {resultado?.tipo === "varios" && (
          <div className="status">
            <strong>{resultado.porTexto
              ? `${(resultado.total ?? resultado.bienes.length).toLocaleString("es-UY")} bienes coinciden con «${resultado.porTexto}»${(resultado.total ?? 0) > resultado.bienes.length ? ` (se muestran ${resultado.bienes.length})` : ""}:`
              : `Hay ${resultado.bienes.length} bienes con ese número en distintos organismos. Elegí cuál:`}</strong>
            {resultado.porTexto && (resultado.total ?? 0) > resultado.bienes.length && (
              <Link className="btn" to={`/listado?q=${encodeURIComponent(resultado.porTexto)}`}>Ver todos en el listado</Link>
            )}
            <ListaBienes bienes={resultado.bienes} />
          </div>
        )}
        {resultado?.tipo === "ninguno" && (
          <div className="status err">
            <strong>No hay ningún bien registrado con ese número.</strong>
            <div className="note">
              {resultado.viaQr ? "Leído: " : "Buscado: "}
              {esNumeroCompleto(resultado.numero) ? <Etiqueta numero={resultado.numero} /> : <code>{resultado.texto}</code>}
            </div>
            {puedeEditar && (
              <div className="actions">
                <Link className="btn primary"
                  to={`/nuevo?numero=${encodeURIComponent(resultado.numero)}${resultado.viaQr ? `&qr=${encodeURIComponent(resultado.texto)}` : ""}`}>
                  Registrar este bien
                </Link>
              </div>
            )}
          </div>
        )}
      </div>

      {puedeEditar && (
        <div className="accesos">
          <Link className="btn" to="/remitos/nuevo">Nuevo remito</Link>
          <Link className="btn" to="/control">Abrir inventario</Link>
          <Link className="btn" to="/actualizar">Actualizar características</Link>
        </div>
      )}

      <div className="panel">
        <div className="list-head"><h2>Resumen</h2><Link className="btn" to="/listado">Ver listado</Link></div>
        <div className="stats">
          <Link className="stat" to="/listado"><b>{total ?? "–"}</b><span>Bienes registrados</span></Link>
          {organismos.map((o) => (
            <Link key={o.codigo} className="stat" to={`/listado?organismo=${o.codigo}`}>
              <b>{conteo?.[o.codigo] ?? "–"}</b>
              <span className={`org-${o.codigo}`}>{o.nombre_corto} ({o.prefijo})</span>
            </Link>
          ))}
          <Link className="stat" to="/listado?ubicacion=pendientes">
            <b className={sinUbicar ? "st-regular" : undefined}>{sinUbicar ?? "–"}</b>
            <span>Sin ubicar (nube o sin lugar)</span>
          </Link>
        </div>
      </div>

      <div className="panel">
        <h2>Últimos cargados</h2>
        {ultimos === null ? <Cargando /> : ultimos.length ? <ListaBienes bienes={ultimos} /> : (
          <div className="empty">
            <h3>Todavía no hay bienes cargados</h3>
            <p>Para cada bien: escaneá la etiqueta, sacale una foto en el lugar y anotá el despacho. Después, con escanear la etiqueta alcanza para saber qué es y dónde está.</p>
            {puedeEditar && <Link className="btn primary" to="/nuevo">Cargar el primero</Link>}
          </div>
        )}
      </div>

      {camara && (
        <Escaner onCerrar={() => setCamara(false)} onLeer={(t) => {
          setCamara(false);
          void resolver(t, true);
        }} />
      )}
    </section>
  );
}
