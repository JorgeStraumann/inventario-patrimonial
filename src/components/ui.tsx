import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { partesNumero } from "../lib/numero";
import { ESTADOS, textoUbicacion, type BienFila, type Estado } from "../lib/tipos";
import { urlsDeFotos } from "../lib/datos";
import { useSesion } from "../hooks/sesion";

/** Número de inventario con el estilo de la etiqueta: relleno atenuado y parte significativa resaltada. */
export function Etiqueta({ numero, grande }: { numero: string; grande?: boolean }) {
  const { relleno, significativo } = partesNumero(numero);
  return (
    <span className={grande ? "tag xl" : "tag"} aria-label={`Número ${numero}`}>
      {relleno && <span className="tz">{relleno}</span>}
      {significativo}
    </span>
  );
}

export function ChipOrganismo({ codigo, largo }: { codigo: string; largo?: boolean }) {
  const { organismos } = useSesion();
  const o = organismos.find((x) => x.codigo === codigo);
  return <span className={`chip org-${codigo}`}>{o ? (largo ? o.nombre : o.nombre_corto) : codigo}</span>;
}

export function PillEstado({ estado }: { estado: Estado }) {
  return <span className={`pill st-${estado}`}>{ESTADOS[estado]}</span>;
}

/** URLs firmadas de las fotos (el bucket es privado). */
export function useUrlsFotos(rutas: string[]): Map<string, string> {
  const [urls, setUrls] = useState<Map<string, string>>(new Map());
  const clave = rutas.join("|");
  useEffect(() => {
    if (!clave) return;
    let vivo = true;
    urlsDeFotos(clave.split("|"))
      .then((m) => {
        if (vivo) setUrls(new Map(m));
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [clave]);
  return urls;
}

export function FilaBien({ bien, urlFoto, categoria }: { bien: BienFila; urlFoto?: string; categoria?: string }) {
  const ubic = textoUbicacion(bien.ubicacion);
  return (
    <Link className="row" to={`/bien/${bien.numero}`}>
      {urlFoto ? <img className="thumb" src={urlFoto} alt="" loading="lazy" /> : <div className="thumb">sin foto</div>}
      <div className="row-main">
        <div className="row-top">
          <Etiqueta numero={bien.numero} />
          <ChipOrganismo codigo={bien.organismo} />
          <PillEstado estado={bien.estado} />
          {bien.detalle_ubicacion && <span className="situacion">{bien.detalle_ubicacion}</span>}
        </div>
        <div className={bien.ubicacion?.virtual || !ubic ? "row-loc sin-ubicar" : "row-loc"}>
          {bien.ubicacion?.virtual ? `Sin ubicar (${bien.ubicacion.nombre})` : ubic || "Sin ubicación"}
        </div>
        <div className="row-sub">
          {categoria && <span>{categoria}</span>}
          {bien.descripcion && <span>{bien.descripcion}</span>}
          {bien.marca && <span>{bien.marca}</span>}
        </div>
      </div>
    </Link>
  );
}

/** Lista de bienes con su miniatura. */
export function ListaBienes({ bienes, elegidos, onAlternar }: {
  bienes: BienFila[];
  /** Si se pasan, cada fila tiene una casilla para seleccionarla. */
  elegidos?: Set<string>;
  onAlternar?: (id: string) => void;
}) {
  const { categorias } = useSesion();
  const portadas = useMemo(() => bienes.map((b) => b.bien_fotos?.[0]?.ruta).filter((r): r is string => !!r), [bienes]);
  const urls = useUrlsFotos(portadas);
  return (
    <div className="rows">
      {bienes.map((b) => {
        const r = b.bien_fotos?.[0]?.ruta;
        const fila = (
          <FilaBien key={b.id} bien={b} urlFoto={r ? urls.get(r) : undefined}
            categoria={categorias.find((c) => c.id === b.categoria_id)?.nombre} />
        );
        if (!elegidos || !onAlternar) return fila;
        return (
          <div key={b.id} className={elegidos.has(b.id) ? "row-sel elegido" : "row-sel"}>
            <label className="row-check"><input type="checkbox" checked={elegidos.has(b.id)} onChange={() => onAlternar(b.id)}
              aria-label={`Seleccionar ${b.numero}`} /></label>
            {fila}
          </div>
        );
      })}
    </div>
  );
}

export function Cargando({ texto = "Cargando…" }: { texto?: string }) {
  return (
    <p className="cargando" role="status">
      <span className="spinner" aria-hidden="true" />
      {texto}
    </p>
  );
}

/** Botón que pide un segundo toque antes de hacer algo irreversible. */
export function BotonConfirmar({ children, confirmar, onConfirm, disabled, principal }: {
  children: ReactNode;
  confirmar: string;
  onConfirm: () => void;
  disabled?: boolean;
  /** Acción principal (no destructiva): se ve con el color de la app en lugar de rojo. */
  principal?: boolean;
}) {
  const [armado, setArmado] = useState(false);
  const t = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(t.current), []);
  return (
    <button type="button" className={principal ? (armado ? "btn primary armed" : "btn primary") : armado ? "btn danger armed" : "btn danger"} disabled={disabled}
      onClick={() => {
        if (!armado) {
          setArmado(true);
          t.current = window.setTimeout(() => setArmado(false), 4000);
          return;
        }
        window.clearTimeout(t.current);
        setArmado(false);
        onConfirm();
      }}>
      {armado ? confirmar : children}
    </button>
  );
}

// ---------- avisos breves ----------

const ToastCtx = createContext<(msg: string) => void>(() => undefined);

export function ProveedorAvisos({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null);
  const t = useRef<number | undefined>(undefined);
  const avisar = useCallback((m: string) => {
    setMsg(m);
    window.clearTimeout(t.current);
    t.current = window.setTimeout(() => setMsg(null), 3500);
  }, []);
  return (
    <ToastCtx.Provider value={avisar}>
      {children}
      <div className="toast" role="status" aria-live="polite" hidden={!msg}>{msg}</div>
    </ToastCtx.Provider>
  );
}

export function useAviso(): (msg: string) => void {
  return useContext(ToastCtx);
}

// Sucursales del sistema anterior.
export const EDIFICIOS = ["Palacio Legislativo", "Anexo Palacio Legislativo"];

/** Valor del filtro de edificio para las ubicaciones que todavía no tienen edificio asignado. */
export const SIN_EDIFICIO = "__sin__";

/** Edificios (sucursales) que hay en la lista de ubicaciones, con cuántas ubicaciones tiene cada uno. */
export function useEdificios(): { nombre: string; ubicaciones: number }[] {
  const { ubicaciones } = useSesion();
  return useMemo(() => {
    const m = new Map<string, number>();
    for (const u of ubicaciones) if (u.activa && !u.virtual && u.edificio) m.set(u.edificio, (m.get(u.edificio) ?? 0) + 1);
    return [...m.entries()].map(([nombre, n]) => ({ nombre, ubicaciones: n }))
      .sort((a, b) => b.ubicaciones - a.ubicaciones || a.nombre.localeCompare(b.nombre, "es"));
  }, [ubicaciones]);
}

/** ¿La ubicación pertenece al edificio elegido en un filtro ("" = todos)? */
export function enEdificio(u: { edificio: string }, filtro: string | undefined): boolean {
  if (!filtro) return true;
  return filtro === SIN_EDIFICIO ? !u.edificio : u.edificio === filtro;
}

export function SelectorEdificio({ id, valor, onCambio, todos = "Todos los edificios" }: {
  id?: string;
  valor: string;
  onCambio: (edificio: string) => void;
  todos?: string;
}) {
  const edificios = useEdificios();
  const { ubicaciones } = useSesion();
  const sinEdificio = ubicaciones.filter((u) => u.activa && !u.virtual && !u.edificio).length;
  return (
    <select id={id} value={valor} onChange={(e) => onCambio(e.target.value)} aria-label="Edificio">
      <option value="">{todos}</option>
      {edificios.map((e) => <option key={e.nombre} value={e.nombre}>{e.nombre} ({e.ubicaciones})</option>)}
      {sinEdificio > 0 && <option value={SIN_EDIFICIO}>Sin edificio asignado ({sinEdificio})</option>}
    </select>
  );
}
export const PISOS = ["Subsuelo", "Planta baja", "Entrepiso", "1er piso", "2do piso", "3er piso", "4to piso", "5to piso"];

export function ListasSugeridas() {
  const { ubicaciones } = useSesion();
  return (
    <>
      <datalist id="dl-edif">
        {[...new Set([...EDIFICIOS, ...ubicaciones.map((u) => u.edificio).filter(Boolean)])].sort().map((e) => <option key={e} value={e} />)}
      </datalist>
      <datalist id="dl-piso">{PISOS.map((p) => <option key={p} value={p} />)}</datalist>
      <datalist id="dl-ubicaciones">
        {ubicaciones.filter((u) => u.activa).map((u) => <option key={u.id} value={u.nombre} />)}
      </datalist>
    </>
  );
}

/** Quita tildes y pasa a minúsculas para buscar ("Taquigrafía" = "taquigrafia"). */
export function normalizarBusqueda(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

const MAX_OPCIONES = 200;

/**
 * Campo de ubicación con lista desplegable propia (no usa <datalist>, que en muchos Android —como los
 * Bluebird— no se despliega). Al tocarlo muestra las ubicaciones (solo las del edificio, si se indica);
 * al escribir se filtran sin importar mayúsculas ni tildes; se elige tocando o con flechas + Enter.
 */
export function SelectorUbicacion({ id, valor, onCambio, autoFocus, edificio, extras = [], permitirNueva = false, placeholder }: {
  id: string;
  valor: string;
  onCambio: (nombre: string) => void;
  autoFocus?: boolean;
  /** Si se indica, solo muestra las ubicaciones de ese edificio. */
  edificio?: string;
  /** Opciones especiales que van primero (por ejemplo "Sin ubicar"). */
  extras?: string[];
  /** Si se puede escribir una ubicación que no existe (se crea al guardar). */
  permitirNueva?: boolean;
  placeholder?: string;
}) {
  const { ubicaciones } = useSesion();
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const lista = useRef<HTMLUListElement>(null);
  const t = normalizarBusqueda(valor);
  const encontrada = t ? ubicaciones.find((u) => normalizarBusqueda(u.nombre) === t) : undefined;

  const opciones = useMemo(() => {
    const base = ubicaciones.filter((u) => u.activa && enEdificio(u, edificio));
    // Si el texto ya es una ubicación elegida, al volver a abrir se muestran todas.
    const filtrar = t && !base.some((u) => normalizarBusqueda(u.nombre) === t);
    const coincide = filtrar ? base.filter((u) => normalizarBusqueda(u.nombre).includes(t)) : base;
    const ex = extras.filter((x) => !filtrar || normalizarBusqueda(x).includes(t));
    return [...ex.map((nombre) => ({ clave: `x:${nombre}`, nombre, detalle: "" })),
      ...coincide.slice(0, MAX_OPCIONES).map((u) => ({ clave: u.id, nombre: u.nombre, detalle: [u.piso, u.edificio].filter(Boolean).join(" · ") }))];
  }, [ubicaciones, edificio, t, extras]);

  useEffect(() => setActivo(0), [t, edificio]);
  useEffect(() => {
    lista.current?.querySelector<HTMLElement>(`[data-i="${activo}"]`)?.scrollIntoView({ block: "nearest" });
  }, [activo]);

  function elegir(nombre: string) {
    onCambio(nombre);
    setAbierto(false);
  }

  return (
    <div className="combo">
      <div className="combo-campo">
        <input id={id} type="text" value={valor} autoFocus={autoFocus} autoComplete="off" role="combobox"
          aria-expanded={abierto} aria-controls={`${id}-lista`} aria-autocomplete="list"
          placeholder={placeholder ?? (edificio ? "Tocá para ver las de ese edificio o escribí…" : "Tocá para elegir o escribí: despacho, sala…")}
          onFocus={() => setAbierto(true)}
          onClick={() => setAbierto(true)}
          onBlur={() => window.setTimeout(() => setAbierto(false), 150)}
          onChange={(e) => { onCambio(e.target.value); setAbierto(true); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setAbierto(true); setActivo((a) => Math.min(a + 1, opciones.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActivo((a) => Math.max(a - 1, 0)); }
            else if (e.key === "Enter" && abierto && opciones[activo]) { e.preventDefault(); elegir(opciones[activo].nombre); }
            else if (e.key === "Escape") setAbierto(false);
          }} />
        {valor && (
          <button type="button" className="combo-borrar" aria-label="Borrar" tabIndex={-1}
            onMouseDown={(e) => e.preventDefault()} onClick={() => { onCambio(""); setAbierto(true); }}>×</button>
        )}
      </div>
      {abierto && (
        <ul className="combo-lista" id={`${id}-lista`} role="listbox" ref={lista}>
          {opciones.length === 0 ? (
            <li className="combo-vacio">{permitirNueva && valor.trim() ? `No existe: al guardar se crea «${valor.trim()}».` : "No hay ubicaciones que coincidan."}</li>
          ) : opciones.map((o, i) => (
            <li key={o.clave} data-i={i} role="option" aria-selected={i === activo} className={i === activo ? "activo" : undefined}
              onMouseDown={(e) => e.preventDefault()} onClick={() => elegir(o.nombre)}>
              <span>{o.nombre}</span>{o.detalle && <span className="combo-det">{o.detalle}</span>}
            </li>
          ))}
          {opciones.length >= MAX_OPCIONES && <li className="combo-vacio">Escribí para ver más…</li>}
        </ul>
      )}
      {!abierto && t && !encontrada && !extras.some((x) => normalizarBusqueda(x) === t) && (
        <span className={permitirNueva ? "hint aviso" : "hint aviso"}>
          {permitirNueva ? `No existe en la lista: al guardar se crea «${valor.trim()}».` : "Elegí una ubicación de la lista."}
        </span>
      )}
      {encontrada && edificio && !enEdificio(encontrada, edificio) && <span className="hint aviso">Esta ubicación es de otro edificio.</span>}
      {!abierto && encontrada && (encontrada.piso || encontrada.edificio) && (
        <span className="hint">{[encontrada.piso, encontrada.edificio].filter(Boolean).join(" · ")}</span>
      )}
      {encontrada?.virtual && <span className="hint aviso">Ubicación virtual: el bien queda como "sin ubicar".</span>}
    </div>
  );
}

/**
 * Confirmación deslizando: hay que arrastrar el círculo hasta el final de la barra.
 * Si se suelta antes, vuelve al inicio. Con teclado: flechas → / ←.
 */
export function DeslizarParaConfirmar({ texto, onConfirm, disabled }: { texto: string; onConfirm: () => void; disabled?: boolean }) {
  const pista = useRef<HTMLDivElement>(null);
  const [x, setX] = useState(0);
  const [arrastrando, setArrastrando] = useState(false);
  const inicio = useRef<{ puntero: number; x: number } | null>(null);
  const MANIJA = 56;

  const maximo = () => Math.max(1, (pista.current?.clientWidth ?? 300) - MANIJA - 8);
  const confirmar = () => {
    setX(maximo());
    navigator.vibrate?.(60);
    window.setTimeout(onConfirm, 150);
  };
  const soltar = () => {
    setArrastrando(false);
    inicio.current = null;
    if (x >= maximo() * 0.92) confirmar();
    else setX(0);
  };
  const pct = Math.min(1, x / maximo());

  return (
    <div ref={pista} className={disabled ? "deslizar deshabilitado" : "deslizar"} aria-disabled={disabled}>
      <div className="deslizar-relleno" style={{ width: `${x + MANIJA}px`, transition: arrastrando ? "none" : undefined }} />
      <span className="deslizar-texto" style={{ opacity: 1 - pct }}>{texto}</span>
      <button type="button" className="deslizar-manija" disabled={disabled} aria-label={`${texto} (deslizá hacia la derecha)`}
        style={{ transform: `translateX(${x}px)`, transition: arrastrando ? "none" : undefined }}
        onPointerDown={(e) => {
          if (disabled) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          inicio.current = { puntero: e.clientX, x };
          setArrastrando(true);
        }}
        onPointerMove={(e) => {
          if (!inicio.current) return;
          setX(Math.min(maximo(), Math.max(0, inicio.current.x + e.clientX - inicio.current.puntero)));
        }}
        onPointerUp={soltar}
        onPointerCancel={() => { setArrastrando(false); inicio.current = null; setX(0); }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === "ArrowRight") {
            e.preventDefault();
            const n = Math.min(maximo(), x + maximo() / 5);
            if (n >= maximo()) confirmar();
            else setX(n);
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            setX(Math.max(0, x - maximo() / 5));
          }
        }}>
        →
      </button>
    </div>
  );
}
