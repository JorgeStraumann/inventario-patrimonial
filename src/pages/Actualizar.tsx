import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useSesion } from "../hooks/sesion";
import { EVENTO_LECTOR, useConFoco } from "../hooks/useLectorTeclado";
import { Escaner } from "../components/Escaner";
import { Etiqueta, useAviso } from "../components/ui";
import { actualizarCaracteristicas, buscarBienes, type Caracteristicas } from "../lib/datos";
import { clavesCandidatas } from "../lib/numero";
import { pitido } from "../lib/descarga";
import { mensajeError } from "../lib/supabase";
import { ESTADOS, textoUbicacion, UNIDADES, type BienFila, type Estado } from "../lib/tipos";

/** Cambio rápido de observaciones, solicitud de gasto, unidad ejecutora y estado: escanear, cambiar, guardar, siguiente. */
export function Actualizar() {
  const { categorias } = useSesion();
  const avisar = useAviso();
  const conFoco = useConFoco();
  const [bien, setBien] = useState<BienFila | null>(null);
  const [varios, setVarios] = useState<BienFila[]>([]);
  const [v, setV] = useState<Caracteristicas>({ observaciones: "", expediente: "", unidad_ejecutora: "", estado: "bueno" });
  const [manual, setManual] = useState("");
  const [camara, setCamara] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const primerCampo = useRef<HTMLInputElement>(null);

  const elegir = useCallback((b: BienFila) => {
    setBien(b);
    setVarios([]);
    setV({ observaciones: b.observaciones, expediente: b.expediente, unidad_ejecutora: b.unidad_ejecutora, estado: b.estado });
    setMensaje(null);
    window.setTimeout(() => primerCampo.current?.focus(), 50);
  }, []);

  const buscar = useCallback(async (texto: string) => {
    const t = texto.trim();
    if (!t) return;
    try {
      const r = await buscarBienes(clavesCandidatas(t), t);
      if (r.length === 1 && r[0]) {
        pitido("ok");
        elegir(r[0]);
      } else if (r.length > 1) {
        pitido("aviso");
        setBien(null);
        setVarios(r);
        setMensaje("Hay más de un bien con ese número. Elegí cuál:");
      } else {
        pitido("error");
        setBien(null);
        setVarios([]);
        setMensaje(`${t}: no está registrado en el inventario.`);
      }
    } catch (e) {
      setMensaje(mensajeError(e));
    }
  }, [elegir]);

  useEffect(() => {
    const on = (e: Event) => void buscar((e as CustomEvent<string>).detail);
    window.addEventListener(EVENTO_LECTOR, on);
    return () => window.removeEventListener(EVENTO_LECTOR, on);
  }, [buscar]);

  async function guardar() {
    if (!bien) return;
    setGuardando(true);
    try {
      await actualizarCaracteristicas(bien.id, v);
      avisar(`${bien.numero} actualizado`);
      setBien(null);
      setMensaje("Guardado. Escaneá el siguiente.");
      (document.activeElement as HTMLElement | null)?.blur();
    } catch (e) {
      avisar(mensajeError(e));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section className="view">
      <div className="scan">
        <div className="eyebrow">Actualizar características</div>
        <h2>Escaneá el bien a actualizar</h2>
        <div className={conFoco ? "reader on" : "reader"}>
          <span className="dot" />
          <span>{conFoco ? "Lector listo: apretá el gatillo" : "Tocá la pantalla una vez para activar el lector"}</span>
        </div>
        <div className="actions"><button type="button" className="btn" onClick={() => setCamara(true)}>Escanear con la cámara</button></div>
        <form className="search-row" onSubmit={(e) => { e.preventDefault(); const t = manual; setManual(""); void buscar(t); }}>
          <input type="text" className="mono" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="O escribí el número" aria-label="Número" />
          <button type="submit" className="btn">Buscar</button>
        </form>
        {mensaje && <p className="note" role="status">{mensaje}</p>}
        {varios.length > 0 && (
          <div className="rows">
            {varios.map((b) => <button key={b.id} type="button" className="row row-btn" onClick={() => elegir(b)}><Etiqueta numero={b.numero} /> {b.descripcion}</button>)}
          </div>
        )}
      </div>

      {bien && (
        <form className="panel" onSubmit={(e) => { e.preventDefault(); void guardar(); }}
          onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }}>
          <div className="line"><Etiqueta numero={bien.numero} grande /></div>
          <p className="muted">
            {[categorias.find((c) => c.id === bien.categoria_id)?.nombre, bien.descripcion].filter(Boolean).join(" — ")}
            {" · "}{textoUbicacion(bien.ubicacion) || "Sin ubicación"}
          </p>
          <div className="grid2">
            <div className="field">
              <label htmlFor="ac-obs">Observaciones</label>
              <input ref={primerCampo} id="ac-obs" type="text" value={v.observaciones} onChange={(e) => setV({ ...v, observaciones: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="ac-exp">Sol. de gasto / expediente</label>
              <input id="ac-exp" type="text" value={v.expediente} onChange={(e) => setV({ ...v, expediente: e.target.value })} />
            </div>
          </div>
          <div className="grid2">
            <div className="field">
              <label htmlFor="ac-unidad">Unidad ejecutora</label>
              <select id="ac-unidad" value={v.unidad_ejecutora} onChange={(e) => setV({ ...v, unidad_ejecutora: e.target.value })}>
                <option value="">Sin definir</option>
                {Object.entries(UNIDADES).map(([k, t]) => <option key={k} value={k}>{t} ({k})</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ac-estado">Estado</label>
              <select id="ac-estado" value={v.estado} onChange={(e) => setV({ ...v, estado: e.target.value as Estado })}>
                {Object.entries(ESTADOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
              </select>
            </div>
          </div>
          <div className="actions">
            <button type="submit" className="btn primary" disabled={guardando}>{guardando ? "Guardando…" : "Guardar"}</button>
            <button type="button" className="btn" onClick={() => setBien(null)}>Cancelar</button>
            <Link className="btn" to={`/bien/${bien.numero}/editar`}>Editar todo</Link>
          </div>
        </form>
      )}
      {!bien && varios.length === 0 && <ListaVacia />}
      {camara && <Escaner onCerrar={() => setCamara(false)} onLeer={(t) => { setCamara(false); void buscar(t); }} />}
    </section>
  );
}

function ListaVacia() {
  return <p className="note">Sirve para cambiar rápido observaciones, solicitud de gasto, unidad ejecutora o estado de muchos bienes, uno tras otro.</p>;
}
