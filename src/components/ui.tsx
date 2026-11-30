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
export function ListaBienes({ bienes }: { bienes: BienFila[] }) {
  const { categorias } = useSesion();
  const portadas = useMemo(() => bienes.map((b) => b.bien_fotos?.[0]?.ruta).filter((r): r is string => !!r), [bienes]);
  const urls = useUrlsFotos(portadas);
  return (
    <div className="rows">
      {bienes.map((b) => {
        const r = b.bien_fotos?.[0]?.ruta;
        return (
          <FilaBien key={b.id} bien={b} urlFoto={r ? urls.get(r) : undefined}
            categoria={categorias.find((c) => c.id === b.categoria_id)?.nombre} />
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

/**
 * Campo de ubicación con la lista de lugares como sugerencias. Si se escribe un nombre que no
 * existe, avisa que se va a crear (lo crea quien guarda, con `resolverUbicacion`).
 */
export function SelectorUbicacion({ id, valor, onCambio, autoFocus, edificio }: {
  id: string;
  valor: string;
  onCambio: (nombre: string) => void;
  autoFocus?: boolean;
  /** Si se indica, solo sugiere las ubicaciones de ese edificio. */
  edificio?: string;
}) {
  const { ubicaciones } = useSesion();
  const t = valor.trim().toLowerCase();
  const encontrada = t ? ubicaciones.find((u) => u.nombre.toLowerCase() === t) : undefined;
  const lista = edificio ? `${id}-dl` : "dl-ubicaciones";
  return (
    <>
      <input id={id} type="text" list={lista} value={valor} autoFocus={autoFocus} autoComplete="off"
        placeholder={edificio ? "Escribí para buscar en ese edificio…" : "Escribí para buscar: despacho, sala, depósito…"}
        onChange={(e) => onCambio(e.target.value)} />
      {edificio && (
        <datalist id={lista}>
          {ubicaciones.filter((u) => u.activa && enEdificio(u, edificio)).map((u) => <option key={u.id} value={u.nombre} />)}
        </datalist>
      )}
      {encontrada && edificio && !enEdificio(encontrada, edificio) && <span className="hint aviso">Esta ubicación es de otro edificio.</span>}
      {t && !encontrada && <span className="hint aviso">No existe en la lista: al guardar se crea «{valor.trim()}».</span>}
      {encontrada && (encontrada.piso || encontrada.edificio) && (
        <span className="hint">{[encontrada.piso, encontrada.edificio].filter(Boolean).join(" · ")}</span>
      )}
      {encontrada?.virtual && <span className="hint aviso">Ubicación virtual: el bien queda como "sin ubicar".</span>}
    </>
  );
}
