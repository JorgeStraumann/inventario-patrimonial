import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useSesion } from "../hooks/sesion";
import { EVENTO_LECTOR, useConFoco } from "../hooks/useLectorTeclado";
import { Escaner } from "../components/Escaner";
import { BotonConfirmar, Cargando, DeslizarParaConfirmar, Etiqueta, SelectorEdificio, SelectorUbicacion, useAviso, useUrlsFotos } from "../components/ui";
import { actualizarDatosRapidos, buscarBienes, FILTROS_VACIOS, nombresDe, obtenerBien, subirFoto, todosLosBienes, trasladarBien,
  type DatosRapidos } from "../lib/datos";
import { borrarControl, cerrarControl, iniciarControl, listarControles, obtenerControl, quitarItem, registrarItem,
  type Control as TControl, type ItemControl, type OpcionesCierre } from "../lib/reportes";
import { avance, clasificarEscaneo, TEXTO_RESULTADO } from "../lib/control";
import { buscarEnLista, cargarPendientes, conTiempo, esErrorDeRed, guardarPendientes, type LecturaPendiente } from "../lib/sinConexion";
import { canonNumero, claveDe, clavesCandidatas, extraerNumero } from "../lib/numero";
import { descargarCsv, fmtFechaHora, pitido } from "../lib/descarga";
import { mensajeError } from "../lib/supabase";
import { pdfInventario } from "../lib/pdfReportes";
import { ESTADOS, SITUACIONES, textoUbicacion, UNIDADES, type BienFila, type Estado } from "../lib/tipos";

// ---------- lista de controles + iniciar uno nuevo ----------

export function Controles() {
  const { puedeEditar, ubicaciones } = useSesion();
  const navegar = useNavigate();
  const avisar = useAviso();
  const [lista, setLista] = useState<TControl[] | null>(null);
  const [ubic, setUbic] = useState("");
  const [edif, setEdif] = useState("");
  const [iniciando, setIniciando] = useState(false);

  useEffect(() => {
    listarControles(100).then(setLista).catch(() => setLista([]));
  }, []);

  async function iniciar(e: FormEvent) {
    e.preventDefault();
    const u = ubicaciones.find((x) => x.nombre.toLowerCase() === ubic.trim().toLowerCase());
    if (!u) {
      avisar("Elegí una ubicación de la lista.");
      return;
    }
    setIniciando(true);
    try {
      const id = await iniciarControl(u.id);
      navegar(`/control/${id}`);
    } catch (err) {
      avisar(mensajeError(err));
      setIniciando(false);
    }
  }

  const abiertos = lista?.filter((c) => c.estado === "abierto") ?? [];
  const cerrados = lista?.filter((c) => c.estado === "cerrado") ?? [];

  return (
    <section className="view">
      {puedeEditar && (
        <form className="scan" onSubmit={(e) => void iniciar(e)}
          onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }}>
          <div className="eyebrow">Inventarios</div>
          <h2>Inventario de una oficina</h2>
          <p>Elegí la oficina y escaneá todo lo que hay. Verde: es de acá. Amarillo: es de otro lugar (al cerrar pasa a esta oficina).
            Rojo: era de acá y no apareció (al cerrar va a NUBE INVENTARIOS).</p>
          <div className="grid2">
            <div className="field">
              <label htmlFor="ctl-edif">Edificio</label>
              <SelectorEdificio id="ctl-edif" valor={edif} onCambio={setEdif} />
            </div>
            <div className="field">
              <label htmlFor="ctl-ubic">Oficina / ubicación</label>
              <SelectorUbicacion id="ctl-ubic" valor={ubic} onCambio={setUbic} edificio={edif} />
            </div>
          </div>
          <button type="submit" className="btn primary big" disabled={iniciando || !ubic.trim()}>
            {iniciando ? "Abriendo…" : "Abrir inventario"}
          </button>
        </form>
      )}

      {lista === null ? <Cargando /> : (
        <>
          {abiertos.length > 0 && (
            <div className="panel">
              <h2>En curso</h2>
              <div className="rows">{abiertos.map((c) => <FilaControl key={c.id} c={c} />)}</div>
            </div>
          )}
          <div className="panel">
            <div className="list-head">
              <h2>Inventarios realizados</h2>
              <Link className="btn" to="/reportes?r=controles">Lista de inventarios</Link>
            </div>
            {cerrados.length ? <div className="rows">{cerrados.slice(0, 30).map((c) => <FilaControl key={c.id} c={c} />)}</div>
              : <p className="note">Todavía no se cerró ningún inventario.</p>}
          </div>
        </>
      )}
    </section>
  );
}

function FilaControl({ c }: { c: TControl }) {
  return (
    <Link className="row row-btn" to={`/control/${c.id}`}>
      <div className="row-main">
        <div className="row-top">
          <strong>N° {c.nro} · {c.ubicacion_nombre}</strong>
          <span className={c.estado === "abierto" ? "pill st-regular" : "pill st-bueno"}>{c.estado === "abierto" ? "En curso" : "Cerrado"}</span>
        </div>
        <div className="row-sub">
          <span>{fmtFechaHora(c.cerrado_en ?? c.iniciado_en)}</span>
          {c.estado === "cerrado" && <span>{c.encontrados} de {c.esperados} encontrados · {c.faltantes} faltantes · {c.sobrantes} de otro lugar</span>}
        </div>
      </div>
    </Link>
  );
}

// ---------- un control: escanear y cerrar ----------

type Lectura = { tipo: "ok" | "aviso" | "error"; texto: string; numero?: string };
type Color = "verde" | "amarillo" | "rojo" | "gris";
const NOMBRE_COLOR: Record<Color, string> = { verde: "Verdes", amarillo: "Amarillos", rojo: "Rojos", gris: "Sin leer / no registrados" };
interface FilaImagen {
  clave: string;
  numero: string;
  color: Color;
  item?: ItemControl;
  bienId?: string;
  descripcion: string;
  detalle: string;
}

export function ControlDetalle() {
  const { id = "" } = useParams();
  const { puedeEditar, esAdmin, perfil, categorias, ubicaciones } = useSesion();
  const [generandoPdf, setGenerandoPdf] = useState(false);
  const navegar = useNavigate();
  const avisar = useAviso();
  const conFoco = useConFoco();
  const [control, setControl] = useState<TControl | null | undefined>(undefined);
  const [items, setItems] = useState<ItemControl[]>([]);
  const [esperados, setEsperados] = useState<BienFila[]>([]);
  const [bienesEscaneados, setBienesEscaneados] = useState<Map<string, BienFila>>(new Map());
  const [ultima, setUltima] = useState<Lectura | null>(null);
  const [manual, setManual] = useState("");
  const [camara, setCamara] = useState(false);
  const [opciones, setOpciones] = useState<OpcionesCierre>({ trasladarSobrantes: true, faltantesANube: true, marcarSituacion: true });
  const [filtroColor, setFiltroColor] = useState<Color | "todos">("todos");
  const [detalle, setDetalle] = useState<FilaImagen | null>(null);
  // Lecturas hechas sin conexión, que se suben cuando vuelve la señal.
  const [pendientes, setPendientesEstado] = useState<LecturaPendiente[]>(() => cargarPendientes(id));
  const pendientesRef = useRef(pendientes);
  const setPendientes = useCallback((f: (prev: LecturaPendiente[]) => LecturaPendiente[]) => {
    const n = f(pendientesRef.current);
    pendientesRef.current = n;
    guardarPendientes(id, n);
    setPendientesEstado(n);
  }, [id]);
  const [subiendo, setSubiendo] = useState(false);
  const [sinRed, setSinRed] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [cerrando, setCerrando] = useState(false);
  const [usuario, setUsuario] = useState("");
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      const r = await obtenerControl(id);
      if (!r) {
        setControl(null);
        return;
      }
      setControl(r.control);
      setItems(r.items);
      const esp = await todosLosBienes({ ...FILTROS_VACIOS, ubicacion: r.control.ubicacion_id });
      setEsperados(esp);
      // Datos de lo escaneado que está registrado en otro lugar (para mostrar dónde y poder trasladarlo).
      const claves = r.items.filter((i) => i.resultado === "sobrante").map((i) => claveDe(i.numero)).filter((c): c is string => !!c);
      if (claves.length) {
        const otros = await buscarBienes(claves.slice(0, 500));
        setBienesEscaneados(new Map(otros.map((b) => [b.id, b])));
      }
      if (r.control.usuario) nombresDe([r.control.usuario]).then((m) => setUsuario(m.get(r.control.usuario ?? "") ?? "")).catch(() => undefined);
    } catch (e) {
      setError(mensajeError(e));
    }
  }, [id]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const abierto = control?.estado === "abierto" && puedeEditar;
  const porNumero = useMemo(() => new Map(items.map((i) => [i.numero, i])), [items]);
  const encontradosIds = useMemo(() => new Set(items.filter((i) => i.resultado === "encontrado").map((i) => i.bien_id)), [items]);
  const faltan = esperados.filter((b) => !encontradosIds.has(b.id));
  const nEncontrados = items.filter((i) => i.resultado === "encontrado").length;

  const escanear = useCallback(async (texto: string) => {
    if (!control || control.estado !== "abierto") return;
    const t = texto.trim();
    if (!t) return;
    if (!navigator.onLine) {
      guardarSinConexion(t);
      return;
    }
    try {
      const candidatos = await conTiempo(buscarBienes(clavesCandidatas(t), t));
      const bien = candidatos.find((b) => b.ubicacion_id === control.ubicacion_id) ?? (candidatos.length === 1 ? candidatos[0] : undefined) ?? null;
      const numero = bien?.numero ?? canonNumero(extraerNumero(t));
      const previo = porNumero.get(numero);
      if (previo) {
        pitido("aviso");
        setUltima({ tipo: "aviso", texto: "Ya estaba escaneado", numero });
        return;
      }
      const resultado = clasificarEscaneo(bien, control.ubicacion_id);
      const item = await conTiempo(registrarItem(control.id, numero, bien?.id ?? null, resultado));
      setItems((prev) => [item, ...prev.filter((x) => x.numero !== numero)]);
      if (bien) setBienesEscaneados((prev) => new Map(prev).set(bien.id, bien));
      if (resultado === "encontrado") {
        pitido("ok");
        setUltima({ tipo: "ok", texto: "Encontrado", numero });
      } else if (resultado === "sobrante") {
        pitido("aviso");
        setUltima({ tipo: "aviso", texto: `Es de otra ubicación: ${bien?.ubicacion?.nombre ?? "sin ubicación"}`, numero });
      } else {
        pitido("error");
        setUltima({ tipo: "error", texto: "No está registrado en el inventario", numero });
      }
    } catch (e) {
      if (esErrorDeRed(e)) {
        guardarSinConexion(t);
        return;
      }
      pitido("error");
      setUltima({ tipo: "error", texto: mensajeError(e) });
    }
  }, [control, porNumero, esperados]);

  /** Sin señal: si es de la oficina se marca verde ya; si no, queda pendiente para clasificar después. */
  function guardarSinConexion(t: string) {
    setSinRed(true);
    const bien = buscarEnLista(t, esperados);
    const ya = pendientesRef.current.some((p) => p.texto === t || (bien && p.bienId === bien.id)) || (bien && porNumero.has(bien.numero));
    if (ya) {
      pitido("aviso");
      setUltima({ tipo: "aviso", texto: "Ya estaba escaneado", numero: bien?.numero });
      return;
    }
    const ahora = new Date().toISOString();
    if (bien) {
      setPendientes((prev) => [...prev, { texto: t, numero: bien.numero, bienId: bien.id, resultado: "encontrado", guardadaEn: ahora }]);
      setItems((prev) => [{ id: -Date.now(), numero: bien.numero, bien_id: bien.id, resultado: "encontrado", escaneado_en: ahora, accion: "", manual: false }, ...prev]);
      pitido("ok");
      setUltima({ tipo: "ok", texto: "Encontrado (sin señal: se sube cuando vuelva)", numero: bien.numero });
    } else {
      setPendientes((prev) => [...prev, { texto: t, guardadaEn: ahora }]);
      pitido("aviso");
      setUltima({ tipo: "aviso", texto: "Sin señal: guardado, se revisa cuando vuelva la conexión", numero: canonNumero(extraerNumero(t)) });
    }
  }

  /** Sube lo pendiente, en orden. Se corta si se vuelve a perder la señal. */
  const sincronizar = useCallback(async () => {
    if (!control || control.estado !== "abierto" || subiendo || !pendientesRef.current.length) return;
    setSubiendo(true);
    let subidas = 0;
    try {
      for (const p of [...pendientesRef.current]) {
        try {
          if (p.bienId && p.numero && p.resultado) {
            await conTiempo(registrarItem(control.id, p.numero, p.bienId, p.resultado));
          } else {
            const candidatos = await conTiempo(buscarBienes(clavesCandidatas(p.texto), p.texto));
            const bien = candidatos.find((b) => b.ubicacion_id === control.ubicacion_id) ?? (candidatos.length === 1 ? candidatos[0] : undefined) ?? null;
            await conTiempo(registrarItem(control.id, bien?.numero ?? canonNumero(extraerNumero(p.texto)), bien?.id ?? null, clasificarEscaneo(bien, control.ubicacion_id)));
          }
          subidas++;
          setPendientes((prev) => prev.filter((x) => x !== p));
        } catch (e) {
          if (esErrorDeRed(e)) break;
          setPendientes((prev) => prev.filter((x) => x !== p));
          avisar(`${p.texto}: ${mensajeError(e)}`);
        }
      }
    } finally {
      setSubiendo(false);
    }
    if (subidas) {
      setSinRed(false);
      avisar(`Se subieron ${subidas} lecturas hechas sin señal`);
      await cargar();
    }
  }, [control, subiendo, setPendientes, avisar, cargar]);

  useEffect(() => {
    const alVolver = () => void sincronizar();
    window.addEventListener("online", alVolver);
    const t = pendientes.length ? window.setInterval(alVolver, 15000) : undefined;
    return () => {
      window.removeEventListener("online", alVolver);
      window.clearInterval(t);
    };
  }, [sincronizar, pendientes.length]);

  // Lector Bluebird (modo teclado): la app manda acá las lecturas mientras esta pantalla está abierta.
  useEffect(() => {
    const on = (e: Event) => void escanear((e as CustomEvent<string>).detail);
    window.addEventListener(EVENTO_LECTOR, on);
    return () => window.removeEventListener(EVENTO_LECTOR, on);
  }, [escanear]);

  async function trasladarAca(item: ItemControl) {
    if (!control || !item.bien_id) return;
    const bien = bienesEscaneados.get(item.bien_id);
    try {
      await trasladarBien(item.bien_id, {
        ubicacion_id: control.ubicacion_id,
        responsable: bien?.responsable ?? "",
        nota: "Encontrado en control de inventario",
      });
      const nuevo = await registrarItem(control.id, item.numero, item.bien_id, "encontrado");
      setItems((prev) => prev.map((x) => (x.id === item.id ? nuevo : x)));
      avisar(`${item.numero} trasladado a ${control.ubicacion_nombre}`);
    } catch (e) {
      avisar(mensajeError(e));
    }
  }

  async function marcarVerde(numero: string, bienId: string) {
    if (!control) return;
    try {
      const item = await registrarItem(control.id, numero, bienId, "encontrado", true);
      setItems((prev) => [item, ...prev.filter((x) => x.numero !== numero)]);
      pitido("ok");
      avisar(`${numero} marcado como encontrado`);
    } catch (e) {
      avisar(mensajeError(e));
    }
  }

  function bienActualizado(b: BienFila) {
    setEsperados((prev) => prev.map((x) => (x.id === b.id ? b : x)));
    setBienesEscaneados((prev) => (prev.has(b.id) ? new Map(prev).set(b.id, b) : prev));
  }

  async function quitar(item: ItemControl) {
    if (item.id < 0) {
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      setPendientes((prev) => prev.filter((p) => p.bienId !== item.bien_id));
      return;
    }
    try {
      await quitarItem(item.id);
      setItems((prev) => prev.filter((x) => x.id !== item.id));
    } catch (e) {
      avisar(mensajeError(e));
    }
  }

  async function cerrar() {
    if (!control) return;
    setCerrando(true);
    try {
      const r = await cerrarControl(control.id, opciones);
      avisar(`Inventario N° ${control.nro} cerrado: ${r.encontrados ?? 0} verdes, ${r.sobrantes ?? 0} amarillos, ${r.faltantes ?? 0} rojos`);
      await cargar();
    } catch (e) {
      avisar(mensajeError(e));
    } finally {
      setCerrando(false);
    }
  }

  function exportar() {
    if (!control) return;
    const nombreCat = (b?: BienFila) => categorias.find((c) => c.id === b?.categoria_id)?.nombre ?? "";
    const todos = new Map([...esperados, ...bienesEscaneados.values()].map((b) => [b.id, b]));
    const filas = items.map((i) => {
      const b = i.bien_id ? todos.get(i.bien_id) : undefined;
      return [i.numero, TEXTO_RESULTADO[i.resultado], nombreCat(b), b?.descripcion ?? "", b?.ubicacion?.nombre ?? "", fmtFechaHora(i.escaneado_en)];
    });
    if (control.estado === "abierto") {
      for (const b of faltan) filas.push([b.numero, "Todavía no escaneado", nombreCat(b), b.descripcion, b.ubicacion?.nombre ?? "", ""]);
    }
    descargarCsv(`control-${control.ubicacion_nombre.replace(/[^\w]+/g, "-")}`, ["Número", "Resultado", "Categoría", "Descripción", "Ubicación registrada", "Escaneado"], filas);
  }

  async function eliminar() {
    if (!control) return;
    try {
      await borrarControl(control.id);
      navegar("/control", { replace: true });
    } catch (e) {
      avisar(mensajeError(e));
    }
  }

  if (error) return <div className="panel"><p className="err-text">{error}</p></div>;
  if (control === undefined) return <Cargando />;
  if (control === null) return <div className="panel empty"><h3>No encontré ese inventario</h3><Link className="btn" to="/control">Volver</Link></div>;

  const pct = avance(nEncontrados, Math.max(esperados.length, control.esperados));

  // "Imagen" de la oficina: todo lo que debería haber más lo que apareció, con su color.
  const descripcionDe = (bienId: string | null) => {
    const b = bienId ? (bienesEscaneados.get(bienId) ?? esperados.find((x) => x.id === bienId)) : undefined;
    return b ? [categorias.find((c) => c.id === b.categoria_id)?.nombre, b.descripcion, [b.marca, b.modelo].filter(Boolean).join(" ")].filter(Boolean).join(" — ") : "";
  };
  const colorDe = (i: ItemControl): Color =>
    i.resultado === "encontrado" ? "verde" : i.resultado === "sobrante" ? "amarillo" : i.resultado === "faltante" ? "rojo" : "gris";
  const filas: FilaImagen[] = control.estado === "abierto"
    ? [
      ...items.filter((i) => i.resultado === "sobrante").map((i): FilaImagen => ({
        clave: `i${i.id}`, numero: i.numero, color: "amarillo", item: i, bienId: i.bien_id ?? undefined, descripcion: descripcionDe(i.bien_id),
        detalle: `registrado en ${bienesEscaneados.get(i.bien_id ?? "")?.ubicacion?.nombre ?? "otra ubicación"}`,
      })),
      ...pendientes.filter((p) => !p.bienId).map((p, n): FilaImagen => ({
        clave: `p${n}${p.texto}`, numero: canonNumero(extraerNumero(p.texto)), color: "gris",
        descripcion: "Leído sin señal: se clasifica cuando vuelva la conexión", detalle: "pendiente de subir",
      })),
      ...items.filter((i) => i.resultado === "no_registrado").map((i): FilaImagen => ({
        clave: `i${i.id}`, numero: i.numero, color: "gris", item: i, descripcion: "No está registrado en el inventario", detalle: "",
      })),
      ...esperados.map((b): FilaImagen => {
        const it = items.find((i) => i.bien_id === b.id && i.resultado === "encontrado");
        return { clave: `b${b.id}`, numero: b.numero, color: it ? "verde" : "gris", item: it, bienId: b.id, descripcion: descripcionDe(b.id),
          detalle: it ? (it.manual ? "marcado a mano" : "") : "sin leer" };
      }),
    ]
    : items.map((i): FilaImagen => ({
      clave: `i${i.id}`, numero: i.numero, color: colorDe(i), item: i,
      descripcion: i.resultado === "no_registrado" ? "No está registrado en el inventario" : descripcionDe(i.bien_id),
      bienId: i.bien_id ?? undefined,
      detalle: i.accion === "trasladado" ? `pasado a ${control.ubicacion_nombre}` : i.accion === "enviado_a_nube" ? "enviado a la nube de inventarios"
        : i.manual ? "marcado a mano" : "",
    }));
  const orden: Record<Color, number> = { rojo: 0, amarillo: 1, gris: 2, verde: 3 };
  filas.sort((a, b) => orden[a.color] - orden[b.color] || a.numero.localeCompare(b.numero));
  const filasVisibles = filtroColor === "todos" ? filas : filas.filter((f) => f.color === filtroColor);
  const cuenta = {
    amarillo: filas.filter((f) => f.color === "amarillo").length,
    gris: filas.filter((f) => f.color === "gris" && f.item?.resultado !== "no_registrado").length,
  };
  const sobrantes = items.filter((i) => i.resultado === "sobrante");
  const noRegistrados = items.filter((i) => i.resultado === "no_registrado");
  const faltantesCerrado = items.filter((i) => i.resultado === "faltante");

  return (
    <section className="view">
      <div className="ficha-head">
        <div className="eyebrow">Inventario N° {control.nro} · {control.estado === "abierto" ? "en curso" : `cerrado el ${fmtFechaHora(control.cerrado_en ?? "")}`}</div>
        <div className="loc-big">{control.ubicacion_nombre}</div>
        <div className="muted">Iniciado {fmtFechaHora(control.iniciado_en)}{usuario ? ` por ${usuario}` : ""}</div>
      </div>

      <div className="panel">
        <div className="list-head">
          <h2>{nEncontrados} de {Math.max(esperados.length, control.esperados)} encontrados</h2>
          <span className="muted">{pct}%</span>
        </div>
        <progress className="progreso" max={100} value={pct} />
        <div className="row-sub">
          <span className="t-verde">Verdes: {nEncontrados}</span>
          <span className="t-amarillo">Amarillos: {sobrantes.length}</span>
          <span className={control.estado === "abierto" ? "t-gris" : "t-rojo"}>{control.estado === "abierto" ? `Sin leer: ${faltan.length}` : `Rojos: ${faltantesCerrado.length}`}</span>
          {noRegistrados.length > 0 && <span>No registrados: {noRegistrados.length}</span>}
        </div>
      </div>

      {abierto && (pendientes.length > 0 || sinRed) && (
        <div className={pendientes.length ? "banner warn" : "banner"} role="status">
          {pendientes.length
            ? <>Sin señal: <b>{pendientes.length}</b> {pendientes.length === 1 ? "lectura guardada" : "lecturas guardadas"} en este aparato. Se suben solas cuando vuelve la conexión. No cierres la sesión.{" "}
              <button type="button" className="link" disabled={subiendo} onClick={() => void sincronizar()}>{subiendo ? "Subiendo…" : "Subir ahora"}</button></>
            : "Volvió la conexión."}
        </div>
      )}

      {abierto && (
        <div className="scan">
          <div className={conFoco ? "reader on" : "reader"}>
            <span className="dot" />
            <span>{conFoco ? "Lector listo: escaneá cada etiqueta" : "Tocá la pantalla una vez para activar el lector"}</span>
          </div>
          {ultima && (
            <div className={`lectura lectura-${ultima.tipo}`} role="status">
              {ultima.numero && <Etiqueta numero={ultima.numero} />}
              <strong>{ultima.texto}</strong>
            </div>
          )}
          <div className="actions">
            <button type="button" className="btn primary" onClick={() => setCamara(true)}>Escanear con la cámara</button>
          </div>
          <form className="search-row" onSubmit={(e) => { e.preventDefault(); const t = manual; setManual(""); void escanear(t); }}>
            <input type="text" className="mono" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="O escribí el número" aria-label="Número" />
            <button type="submit" className="btn">Agregar</button>
          </form>
        </div>
      )}

      <div className="panel">
        <div className="list-head">
          <h2>Imagen de la oficina</h2>
          <div className="filtro-colores no-print" role="group" aria-label="Mostrar">
            {(["todos", "verde", "amarillo", "rojo", "gris"] as const).map((k) => (
              <button key={k} type="button" aria-pressed={filtroColor === k} className={`fc fc-${k}`} onClick={() => setFiltroColor(k)}>
                {k === "todos" ? `Todos (${filas.length})` : `${NOMBRE_COLOR[k]} (${filas.filter((x) => x.color === k).length})`}
              </button>
            ))}
          </div>
        </div>
        <p className="note no-print">Tocá un bien para ver sus datos, corregirlos, sacarle una foto o marcarlo en verde a mano.</p>
        <p className="note no-print">
          <b className="t-verde">Verde</b>: leído y es de acá. <b className="t-amarillo">Amarillo</b>: está acá pero es de otro lugar (al cerrar pasa a esta oficina).{" "}
          {control.estado === "abierto" ? <><b className="t-gris">Sin leer</b>: falta leer (al cerrar queda <b className="t-rojo">rojo</b> y va a la nube).</>
            : <><b className="t-rojo">Rojo</b>: era de acá y no apareció.</>}
        </p>
        {filasVisibles.length === 0 ? <p className="note">Nada para mostrar.</p> : (
          <ul className="imagen">
            {filasVisibles.slice(0, 1000).map((f) => (
              <li key={f.clave} className={`im im-${f.color} clic`} role="button" tabIndex={0}
                onClick={() => setDetalle(f)} onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) setDetalle(f); }}>
                <Etiqueta numero={f.numero} />
                <span className="im-desc">{f.descripcion}</span>
                {f.detalle && <span className="muted im-det">{f.detalle}</span>}
                <span className="im-acciones" onClick={(e) => e.stopPropagation()}>
                  {abierto && f.color === "gris" && f.bienId && <button type="button" className="btn" onClick={() => f.bienId && void marcarVerde(f.numero, f.bienId)}>Marcar verde</button>}
                  {abierto && f.item?.resultado === "sobrante" && <button type="button" className="btn" onClick={() => f.item && void trasladarAca(f.item)}>Pasar acá ahora</button>}
                  {abierto && f.item?.resultado === "no_registrado" && puedeEditar && <Link className="btn" to={`/nuevo?numero=${encodeURIComponent(f.numero)}`}>Registrar</Link>}
                  {abierto && f.item && <button type="button" className="link" onClick={() => f.item && void quitar(f.item)}>Quitar</button>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {filasVisibles.length > 1000 && <p className="note">Se muestran 1000 de {filasVisibles.length}. Usá "Exportar" para ver todo.</p>}
      </div>

      <div className="panel no-print">
        {abierto && (
          <>
            <h2>Cerrar el inventario</h2>
            <label className="check">
              <input type="checkbox" checked={opciones.trasladarSobrantes} onChange={(e) => setOpciones({ ...opciones, trasladarSobrantes: e.target.checked })} />
              Pasar a {control.ubicacion_nombre} los {cuenta.amarillo} amarillos
            </label>
            <label className="check">
              <input type="checkbox" checked={opciones.faltantesANube} onChange={(e) => setOpciones({ ...opciones, faltantesANube: e.target.checked })} />
              Enviar a NUBE INVENTARIOS los {cuenta.gris} que no se leyeron (quedan en rojo)
            </label>
            <label className="check">
              <input type="checkbox" checked={opciones.marcarSituacion} onChange={(e) => setOpciones({ ...opciones, marcarSituacion: e.target.checked })} />
              Marcarlos como "No se encontró en el lugar" (y quitar esa marca a los verdes)
            </label>
          </>
        )}
        <div className="actions">
          {abierto && <button type="button" className="btn primary" onClick={() => setConfirmando(true)} disabled={cerrando || pendientes.length > 0}>Cerrar inventario…</button>}
          {abierto && pendientes.length > 0 && <span className="note aviso">Para cerrar, primero tienen que subirse las {pendientes.length} lecturas hechas sin señal.</span>}
          <button type="button" className="btn" onClick={exportar}>Exportar (CSV)</button>
          <button type="button" className="btn" onClick={() => window.print()}>Imprimir</button>
          <button type="button" className="btn" disabled={generandoPdf} onClick={() => {
            setGenerandoPdf(true);
            pdfInventario(control, filas.map((f) => ({
              numero: f.numero, color: f.color, descripcion: f.descripcion, detalle: f.detalle,
              resultado: f.color === "verde" ? "Verde" : f.color === "amarillo" ? "Amarillo" : f.color === "rojo" ? "Rojo"
                : f.item?.resultado === "no_registrado" ? "No registrado" : f.bienId ? "Sin leer" : "Pendiente de subir",
            })), { usuario, ubicacion: ubicaciones.find((u) => u.id === control.ubicacion_id) ?? null })
              .catch((e: unknown) => avisar(mensajeError(e))).finally(() => setGenerandoPdf(false));
          }}>{generandoPdf ? "Generando…" : "Descargar PDF"}</button>
          {(esAdmin || (control.estado === "abierto" && control.usuario === perfil?.id)) && (
            <BotonConfirmar confirmar="¿Eliminar el inventario?" onConfirm={() => void eliminar()}>Eliminar</BotonConfirmar>
          )}
          <Link className="btn" to="/control">Volver</Link>
        </div>
      </div>

      {camara && <Escaner onCerrar={() => setCamara(false)} onLeer={(t) => { setCamara(false); void escanear(t); }} />}

      {detalle && (
        <FichaRapida fila={detalle} abierto={!!abierto} puedeEditar={puedeEditar} ubicacionControl={control.ubicacion_id}
          onCerrar={() => setDetalle(null)}
          onMarcarVerde={(numero, bienId) => { void marcarVerde(numero, bienId); setDetalle(null); }}
          onDesmarcar={(item) => { void quitar(item); setDetalle(null); }}
          onPasarAca={(item) => { void trasladarAca(item); setDetalle(null); }}
          onActualizado={bienActualizado} />
      )}

      {confirmando && (
        <div className="modal-fondo" role="dialog" aria-modal="true" aria-labelledby="conf-titulo">
          <div className="modal">
            <h2 id="conf-titulo">¿Cerrar el inventario N° {control.nro}?</h2>
            <p><b>{control.ubicacion_nombre}</b></p>
            <ul className="resumen-cierre">
              <li className="t-verde">{nEncontrados} verdes (encontrados)</li>
              <li className="t-amarillo">{cuenta.amarillo} amarillos{opciones.trasladarSobrantes ? ` → pasan a ${control.ubicacion_nombre}` : " (quedan donde están registrados)"}</li>
              <li className="t-rojo">{cuenta.gris} sin leer → quedan en rojo{opciones.faltantesANube ? " y se envían a NUBE INVENTARIOS" : ""}{opciones.marcarSituacion ? ", marcados \"No se encontró en el lugar\"" : ""}</li>
            </ul>
            <p className="note">Después de cerrar ya no se puede seguir escaneando en este inventario. Para confirmar, arrastrá el círculo hasta el final.</p>
            <div className="modal-botones">
              <button type="button" className="btn" autoFocus onClick={() => setConfirmando(false)}>Cancelar</button>
            </div>
            <DeslizarParaConfirmar texto="Deslizá para cerrar" disabled={cerrando} onConfirm={() => { setConfirmando(false); void cerrar(); }} />
          </div>
        </div>
      )}
    </section>
  );
}

// ---------- ficha rápida de un bien dentro del inventario ----------

function FichaRapida({ fila, abierto, puedeEditar, ubicacionControl, onCerrar, onMarcarVerde, onDesmarcar, onPasarAca, onActualizado }: {
  fila: FilaImagen;
  abierto: boolean;
  puedeEditar: boolean;
  ubicacionControl: string;
  onCerrar: () => void;
  onMarcarVerde: (numero: string, bienId: string) => void;
  onDesmarcar: (item: ItemControl) => void;
  onPasarAca: (item: ItemControl) => void;
  onActualizado: (b: BienFila) => void;
}) {
  const { categorias } = useSesion();
  const avisar = useAviso();
  const [bien, setBien] = useState<BienFila | null | undefined>(undefined);
  const [editando, setEditando] = useState(false);
  const [d, setD] = useState<DatosRapidos | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const fotos = bien?.bien_fotos ?? [];
  const urls = useUrlsFotos(fotos.map((f) => f.ruta));

  const cargar = useCallback(async () => {
    const b = fila.item?.resultado === "no_registrado" ? null : await obtenerBien(fila.numero);
    setBien(b);
    if (b) setD({ descripcion: b.descripcion, marca: b.marca, modelo: b.modelo, serie: b.serie, detalle_ubicacion: b.detalle_ubicacion,
      observaciones: b.observaciones, expediente: b.expediente, unidad_ejecutora: b.unidad_ejecutora, estado: b.estado });
    return b;
  }, [fila]);

  useEffect(() => {
    cargar().catch((e: unknown) => { avisar(mensajeError(e)); setBien(null); });
  }, [cargar, avisar]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === "Escape") onCerrar(); };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onCerrar]);

  async function guardar() {
    if (!bien || !d) return;
    setGuardando(true);
    try {
      await actualizarDatosRapidos(bien.id, d);
      const b = await cargar();
      if (b) onActualizado(b);
      setEditando(false);
      avisar("Datos guardados");
    } catch (e) {
      avisar(mensajeError(e));
    } finally {
      setGuardando(false);
    }
  }

  async function agregarFoto(archivo: File | undefined) {
    if (!bien || !archivo) return;
    setSubiendo(true);
    try {
      await subirFoto(bien.id, archivo, fotos.length);
      const b = await cargar();
      if (b) onActualizado(b);
      avisar("Foto agregada");
    } catch (e) {
      avisar(mensajeError(e));
    } finally {
      setSubiendo(false);
    }
  }

  const set = <K extends keyof DatosRapidos>(k: K, v: DatosRapidos[K]) => setD((prev) => (prev ? { ...prev, [k]: v } : prev));
  const primeraFoto = fotos[0] ? urls.get(fotos[0].ruta) : undefined;
  const esDeAca = bien?.ubicacion_id === ubicacionControl;

  return (
    <div className="modal-fondo" role="dialog" aria-modal="true" aria-label={`Bien ${fila.numero}`} onClick={onCerrar}>
      <div className="modal hoja" onClick={(e) => e.stopPropagation()}>
        <div className="list-head">
          <Etiqueta numero={fila.numero} grande />
          <button type="button" className="btn" onClick={onCerrar} aria-label="Cerrar">✕</button>
        </div>
        <div><span className={`im-chip im-${fila.color}`}>{fila.color === "verde" ? "Verde · encontrado" : fila.color === "amarillo" ? "Amarillo · de otro lugar"
          : fila.color === "rojo" ? "Rojo · no apareció" : fila.item?.resultado === "no_registrado" ? "No registrado" : "Sin leer"}</span>
          {fila.item?.manual && <span className="muted"> · marcado a mano</span>}</div>

        {bien === undefined ? <Cargando /> : bien === null ? (
          <>
            <p>Este número no está registrado en el inventario.</p>
            {puedeEditar && <Link className="btn primary" to={`/nuevo?numero=${encodeURIComponent(fila.numero)}`}>Registrarlo</Link>}
          </>
        ) : (
          <>
            {primeraFoto ? <img className="hoja-foto" src={primeraFoto} alt={`Foto del bien ${bien.numero}`} />
              : <div className="nophoto chica">Sin foto</div>}

            {abierto && (
              <div className="actions">
                {fila.color === "gris" && esDeAca && <button type="button" className="btn primary" onClick={() => onMarcarVerde(bien.numero, bien.id)}>Marcar verde (encontrado)</button>}
                {fila.color === "amarillo" && fila.item && <button type="button" className="btn primary" onClick={() => fila.item && onPasarAca(fila.item)}>Pasar a esta oficina ahora</button>}
                {(fila.color === "verde" || fila.color === "amarillo") && fila.item && <button type="button" className="btn" onClick={() => fila.item && onDesmarcar(fila.item)}>Desmarcar</button>}
              </div>
            )}

            {!editando ? (
              <dl className="kv">
                <div className="kv-row"><dt>Categoría</dt><dd>{categorias.find((c) => c.id === bien.categoria_id)?.nombre}</dd></div>
                {bien.descripcion && <div className="kv-row"><dt>Descripción</dt><dd>{bien.descripcion}</dd></div>}
                {(bien.marca || bien.modelo) && <div className="kv-row"><dt>Marca / modelo</dt><dd>{[bien.marca, bien.modelo].filter(Boolean).join(" ")}</dd></div>}
                {bien.serie && <div className="kv-row"><dt>Serie</dt><dd className="mono">{bien.serie}</dd></div>}
                <div className="kv-row"><dt>Registrado en</dt><dd>{textoUbicacion(bien.ubicacion) || "Sin ubicación"}</dd></div>
                {bien.detalle_ubicacion && <div className="kv-row"><dt>Situación</dt><dd>{bien.detalle_ubicacion}</dd></div>}
                <div className="kv-row"><dt>Estado</dt><dd>{ESTADOS[bien.estado]}</dd></div>
                {bien.unidad_ejecutora && <div className="kv-row"><dt>Unidad ejecutora</dt><dd>{UNIDADES[bien.unidad_ejecutora] ?? bien.unidad_ejecutora}</dd></div>}
                {bien.expediente && <div className="kv-row"><dt>Sol. de gasto</dt><dd>{bien.expediente}</dd></div>}
                {bien.observaciones && <div className="kv-row"><dt>Observaciones</dt><dd>{bien.observaciones}</dd></div>}
              </dl>
            ) : d && (
              <div className="formulario" onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }}>
                <div className="field"><label htmlFor="fr-desc">Descripción</label><input id="fr-desc" type="text" value={d.descripcion} onChange={(e) => set("descripcion", e.target.value)} /></div>
                <div className="grid3">
                  <div className="field"><label htmlFor="fr-marca">Marca</label><input id="fr-marca" type="text" value={d.marca} onChange={(e) => set("marca", e.target.value)} /></div>
                  <div className="field"><label htmlFor="fr-modelo">Modelo</label><input id="fr-modelo" type="text" value={d.modelo} onChange={(e) => set("modelo", e.target.value)} /></div>
                  <div className="field"><label htmlFor="fr-serie">Serie</label><input id="fr-serie" type="text" value={d.serie} onChange={(e) => set("serie", e.target.value)} /></div>
                </div>
                <div className="grid2">
                  <div className="field"><label htmlFor="fr-estado">Estado</label>
                    <select id="fr-estado" value={d.estado} onChange={(e) => set("estado", e.target.value as Estado)}>
                      {Object.entries(ESTADOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                    </select></div>
                  <div className="field"><label htmlFor="fr-unidad">Unidad ejecutora</label>
                    <select id="fr-unidad" value={d.unidad_ejecutora} onChange={(e) => set("unidad_ejecutora", e.target.value)}>
                      <option value="">Sin definir</option>
                      {Object.entries(UNIDADES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                    </select></div>
                </div>
                <div className="field"><label htmlFor="fr-sit">Situación</label>
                  <select id="fr-sit" value={d.detalle_ubicacion} onChange={(e) => set("detalle_ubicacion", e.target.value)}>
                    <option value="">Sin situación</option>
                    {[...new Set([...SITUACIONES, d.detalle_ubicacion].filter(Boolean))].map((x) => <option key={x} value={x}>{x}</option>)}
                  </select></div>
                <div className="grid2">
                  <div className="field"><label htmlFor="fr-exp">Sol. de gasto</label><input id="fr-exp" type="text" value={d.expediente} onChange={(e) => set("expediente", e.target.value)} /></div>
                  <div className="field"><label htmlFor="fr-obs">Observaciones</label><input id="fr-obs" type="text" value={d.observaciones} onChange={(e) => set("observaciones", e.target.value)} /></div>
                </div>
              </div>
            )}

            {puedeEditar && (
              <div className="actions">
                {editando ? (
                  <>
                    <button type="button" className="btn primary" disabled={guardando} onClick={() => void guardar()}>{guardando ? "Guardando…" : "Guardar cambios"}</button>
                    <button type="button" className="btn" onClick={() => setEditando(false)}>Cancelar</button>
                  </>
                ) : (
                  <>
                    <button type="button" className="btn" onClick={() => setEditando(true)}>Editar datos</button>
                    <label className="btn filebtn">{subiendo ? "Subiendo…" : "Sacar foto"}
                      <input type="file" accept="image/*" capture="environment" disabled={subiendo}
                        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void agregarFoto(f); }} />
                    </label>
                    <Link className="btn" to={`/bien/${bien.numero}`}>Ficha completa</Link>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
