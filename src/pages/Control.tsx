import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useSesion } from "../hooks/sesion";
import { EVENTO_LECTOR, useConFoco } from "../hooks/useLectorTeclado";
import { Escaner } from "../components/Escaner";
import { BotonConfirmar, Cargando, Etiqueta, SelectorEdificio, SelectorUbicacion, useAviso } from "../components/ui";
import { buscarBienes, FILTROS_VACIOS, nombresDe, todosLosBienes, trasladarBien } from "../lib/datos";
import { borrarControl, cerrarControl, iniciarControl, listarControles, obtenerControl, quitarItem, registrarItem,
  type Control as TControl, type ItemControl, type OpcionesCierre } from "../lib/reportes";
import { avance, clasificarEscaneo, TEXTO_RESULTADO } from "../lib/control";
import { canonNumero, claveDe, clavesCandidatas, extraerNumero } from "../lib/numero";
import { descargarCsv, fmtFechaHora, pitido } from "../lib/descarga";
import { mensajeError } from "../lib/supabase";
import type { BienFila } from "../lib/tipos";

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
  descripcion: string;
  detalle: string;
}

export function ControlDetalle() {
  const { id = "" } = useParams();
  const { puedeEditar, esAdmin, perfil, categorias } = useSesion();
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
    try {
      const candidatos = await buscarBienes(clavesCandidatas(t), t);
      const bien = candidatos.find((b) => b.ubicacion_id === control.ubicacion_id) ?? (candidatos.length === 1 ? candidatos[0] : undefined) ?? null;
      const numero = bien?.numero ?? canonNumero(extraerNumero(t));
      const previo = porNumero.get(numero);
      if (previo) {
        pitido("aviso");
        setUltima({ tipo: "aviso", texto: "Ya estaba escaneado", numero });
        return;
      }
      const resultado = clasificarEscaneo(bien, control.ubicacion_id);
      const item = await registrarItem(control.id, numero, bien?.id ?? null, resultado);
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
      pitido("error");
      setUltima({ tipo: "error", texto: mensajeError(e) });
    }
  }, [control, porNumero]);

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

  async function quitar(item: ItemControl) {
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
        clave: `i${i.id}`, numero: i.numero, color: "amarillo", item: i, descripcion: descripcionDe(i.bien_id),
        detalle: `registrado en ${bienesEscaneados.get(i.bien_id ?? "")?.ubicacion?.nombre ?? "otra ubicación"}`,
      })),
      ...items.filter((i) => i.resultado === "no_registrado").map((i): FilaImagen => ({
        clave: `i${i.id}`, numero: i.numero, color: "gris", item: i, descripcion: "No está registrado en el inventario", detalle: "",
      })),
      ...esperados.map((b): FilaImagen => {
        const it = items.find((i) => i.bien_id === b.id && i.resultado === "encontrado");
        return { clave: `b${b.id}`, numero: b.numero, color: it ? "verde" : "gris", item: it, descripcion: descripcionDe(b.id), detalle: it ? "" : "sin leer" };
      }),
    ]
    : items.map((i): FilaImagen => ({
      clave: `i${i.id}`, numero: i.numero, color: colorDe(i), item: i,
      descripcion: i.resultado === "no_registrado" ? "No está registrado en el inventario" : descripcionDe(i.bien_id),
      detalle: i.accion === "trasladado" ? `pasado a ${control.ubicacion_nombre}` : i.accion === "enviado_a_nube" ? "enviado a la nube de inventarios" : "",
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
        <p className="note no-print">
          <b className="t-verde">Verde</b>: leído y es de acá. <b className="t-amarillo">Amarillo</b>: está acá pero es de otro lugar (al cerrar pasa a esta oficina).{" "}
          {control.estado === "abierto" ? <><b className="t-gris">Sin leer</b>: falta leer (al cerrar queda <b className="t-rojo">rojo</b> y va a la nube).</>
            : <><b className="t-rojo">Rojo</b>: era de acá y no apareció.</>}
        </p>
        {filasVisibles.length === 0 ? <p className="note">Nada para mostrar.</p> : (
          <ul className="imagen">
            {filasVisibles.slice(0, 1000).map((f) => (
              <li key={f.clave} className={`im im-${f.color}`}>
                <Link to={`/bien/${f.numero}`}><Etiqueta numero={f.numero} /></Link>
                <span className="im-desc">{f.descripcion}</span>
                {f.detalle && <span className="muted im-det">{f.detalle}</span>}
                <span className="im-acciones">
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
          {abierto && <BotonConfirmar confirmar="Tocá de nuevo para cerrar" onConfirm={() => void cerrar()} disabled={cerrando} principal>Cerrar inventario</BotonConfirmar>}
          <button type="button" className="btn" onClick={exportar}>Exportar (CSV)</button>
          <button type="button" className="btn" onClick={() => window.print()}>Imprimir</button>
          {(esAdmin || (control.estado === "abierto" && control.usuario === perfil?.id)) && (
            <BotonConfirmar confirmar="¿Eliminar el inventario?" onConfirm={() => void eliminar()}>Eliminar</BotonConfirmar>
          )}
          <Link className="btn" to="/control">Volver</Link>
        </div>
      </div>

      {camara && <Escaner onCerrar={() => setCamara(false)} onLeer={(t) => { setCamara(false); void escanear(t); }} />}
    </section>
  );
}
