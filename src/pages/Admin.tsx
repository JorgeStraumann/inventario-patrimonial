import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";
import { useSesion, type Categoria } from "../hooks/sesion";
import { Cargando, useAviso } from "../components/ui";
import { actualizarUsuario, guardarCategoria, listarUsuarios } from "../lib/datos";
import { claveDesdeEtiqueta, type Campo, type TipoCampo } from "../lib/campos";
import { mensajeError } from "../lib/supabase";
import { ROLES, type Rol, type UsuarioAdmin } from "../lib/tipos";
import { Importar } from "./Importar";
import { Ubicaciones } from "./Ubicaciones";
import { ImportarPlanos } from "./Planos";

type Pestana = "usuarios" | "categorias" | "ubicaciones" | "importar" | "planos";
const PESTANAS: [Pestana, string][] = [["usuarios", "Usuarios"], ["categorias", "Categorías"], ["ubicaciones", "Ubicaciones"], ["importar", "Importar"], ["planos", "Planos"]];

export function Admin() {
  const [params] = useSearchParams();
  const inicial = PESTANAS.find(([k]) => k === params.get("seccion"))?.[0] ?? "usuarios";
  const [pestana, setPestana] = useState<Pestana>(inicial);
  return (
    <section className="view">
      <div className="segmented" role="tablist">
        {PESTANAS.map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={pestana === k} onClick={() => setPestana(k)}>{t}</button>
        ))}
      </div>
      {pestana === "usuarios" && <Usuarios />}
      {pestana === "categorias" && <Categorias />}
      {pestana === "ubicaciones" && <Ubicaciones />}
      {pestana === "importar" && <Importar />}
      {pestana === "planos" && <ImportarPlanos />}
    </section>
  );
}

// ---------- usuarios ----------

function Usuarios() {
  const { perfil } = useSesion();
  const avisar = useAviso();
  const [lista, setLista] = useState<UsuarioAdmin[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(() => {
    listarUsuarios().then(setLista).catch((e: unknown) => setError(mensajeError(e)));
  }, []);
  useEffect(cargar, [cargar]);

  async function guardar(u: UsuarioAdmin, cambios: { nombre?: string; rol?: Rol; activo?: boolean }) {
    try {
      await actualizarUsuario(u.id, cambios);
      setLista((prev) => prev?.map((x) => (x.id === u.id ? { ...x, ...cambios } : x)) ?? null);
      avisar("Usuario actualizado");
    } catch (e) {
      avisar(mensajeError(e));
    }
  }

  const pendientes = lista?.filter((u) => !u.activo).length ?? 0;

  return (
    <>
      <div className="panel">
        <h2>Cómo agregar a un compañero</h2>
        <ol className="pasos">
          <li>En Supabase, entrá a <b>Authentication → Users → Add user → Create new user</b>.</li>
          <li>Poné su email y una contraseña inicial, y marcá <b>Auto Confirm User</b>.</li>
          <li>Volvé acá: aparece como <b>pendiente</b>. Poné su nombre, elegí el rol y activalo.</li>
          <li>Pasale el enlace de la app, su email y la contraseña. Puede cambiarla en <b>Cuenta</b>.</li>
        </ol>
        <p className="note"><b>Editor</b> carga, edita y traslada bienes. <b>Consulta</b> solo mira. <b>Administrador</b> además maneja usuarios, categorías y puede eliminar.</p>
      </div>
      {error && <div className="panel"><p className="err-text">{error}</p></div>}
      {!lista && !error && <Cargando />}
      {lista && (
        <div className="panel">
          <div className="list-head">
            <h2>{lista.length} usuarios</h2>
            {pendientes > 0 && <span className="pill st-regular">{pendientes} pendiente(s)</span>}
          </div>
          <div className="usuarios">
            {lista.map((u) => {
              const yo = u.id === perfil?.id;
              return (
                <div className="usuario" key={u.id}>
                  <div className="usuario-id">
                    <input type="text" defaultValue={u.nombre} aria-label={`Nombre de ${u.email}`} placeholder="Nombre"
                      onBlur={(e) => { const n = e.target.value.trim(); if (n !== u.nombre) void guardar(u, { nombre: n }); }} />
                    <span className="note">{u.email}</span>
                  </div>
                  <select value={u.rol} disabled={yo} aria-label={`Rol de ${u.email}`}
                    onChange={(e) => void guardar(u, { rol: e.target.value as Rol })}>
                    {Object.entries(ROLES).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                  </select>
                  <button type="button" className={u.activo ? "btn" : "btn primary"} disabled={yo}
                    onClick={() => void guardar(u, { activo: !u.activo })}>
                    {u.activo ? "Desactivar" : "Activar"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

// ---------- categorías ----------

interface CampoEditable extends Campo {
  nuevo: boolean;
  opcionesTexto: string;
}

function Categorias() {
  const { categorias, recargarCatalogos } = useSesion();
  const [editando, setEditando] = useState<Categoria | "nueva" | null>(null);

  if (editando) {
    return <EditorCategoria categoria={editando === "nueva" ? null : editando} onCerrar={async (cambio) => {
      if (cambio) await recargarCatalogos();
      setEditando(null);
    }} />;
  }
  return (
    <div className="panel">
      <div className="list-head">
        <h2>Categorías de bienes</h2>
        <button type="button" className="btn primary" onClick={() => setEditando("nueva")}>+ Nueva categoría</button>
      </div>
      <p className="note">Cada categoría tiene sus propios datos (por ejemplo, medidas para alfombras o modelo para sillas).</p>
      <div className="rows">
        {categorias.map((c) => (
          <button type="button" key={c.id} className="row row-btn" onClick={() => setEditando(c)}>
            <div className="row-main">
              <div className="row-top"><strong>{c.nombre}</strong>{!c.activa && <span className="pill st-baja">Inactiva</span>}</div>
              <div className="row-sub">{c.campos.length ? c.campos.map((x) => x.etiqueta).join(" · ") : "Sin datos propios"}</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function EditorCategoria({ categoria, onCerrar }: { categoria: Categoria | null; onCerrar: (cambio: boolean) => Promise<void> }) {
  const avisar = useAviso();
  const [nombre, setNombre] = useState(categoria?.nombre ?? "");
  const [activa, setActiva] = useState(categoria?.activa ?? true);
  const [campos, setCampos] = useState<CampoEditable[]>(
    (categoria?.campos ?? []).map((c) => ({ ...c, nuevo: false, opcionesTexto: (c.opciones ?? []).join(", ") })),
  );
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const cambiarCampo = (i: number, cambios: Partial<CampoEditable>) =>
    setCampos((prev) => prev.map((c, j) => (j === i ? { ...c, ...cambios } : c)));
  const mover = (i: number, d: -1 | 1) => setCampos((prev) => {
    const out = [...prev];
    const j = i + d;
    const a = out[i];
    const b = out[j];
    if (!a || !b) return prev;
    out[i] = b;
    out[j] = a;
    return out;
  });

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (nombre.trim().length < 2) return setError("Poné un nombre para la categoría.");
    const finales: Campo[] = [];
    const claves = new Set<string>();
    for (const c of campos) {
      const etiqueta = c.etiqueta.trim();
      if (!etiqueta) continue;
      // La clave de un campo existente no cambia, para no perder los datos ya cargados.
      const clave = c.nuevo ? claveDesdeEtiqueta(etiqueta) : c.clave;
      if (!clave || claves.has(clave)) return setError(`Hay dos datos con un nombre parecido a "${etiqueta}". Cambiá uno.`);
      claves.add(clave);
      const campo: Campo = { clave, etiqueta, tipo: c.tipo };
      if (c.unidad?.trim()) campo.unidad = c.unidad.trim();
      if (c.tipo === "opciones") campo.opciones = c.opcionesTexto.split(",").map((o) => o.trim()).filter(Boolean);
      finales.push(campo);
    }
    setGuardando(true);
    try {
      await guardarCategoria({ id: categoria?.id, nombre, campos: finales, activa });
      avisar("Categoría guardada");
      await onCerrar(true);
    } catch (err) {
      setError(mensajeError(err));
      setGuardando(false);
    }
  }

  return (
    <form className="panel" onSubmit={(e) => void guardar(e)}>
      <h2>{categoria ? `Editar ${categoria.nombre}` : "Nueva categoría"}</h2>
      <div className="grid2">
        <div className="field">
          <label htmlFor="cat-nombre">Nombre *</label>
          <input id="cat-nombre" type="text" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej. Silla, Escritorio, Cuadro" />
        </div>
        <label className="check">
          <input type="checkbox" checked={activa} onChange={(e) => setActiva(e.target.checked)} />
          Activa (aparece al cargar bienes nuevos)
        </label>
      </div>

      <h3>Datos propios</h3>
      {campos.length === 0 && <p className="note">Sin datos propios: solo se cargan los datos comunes (descripción, ubicación, estado…).</p>}
      <div className="campos">
        {campos.map((c, i) => (
          <div className="campo" key={i}>
            <div className="field">
              <label htmlFor={`cp-et-${i}`}>Nombre del dato</label>
              <input id={`cp-et-${i}`} type="text" value={c.etiqueta} onChange={(e) => cambiarCampo(i, { etiqueta: e.target.value })} placeholder="Ej. Modelo" />
            </div>
            <div className="field">
              <label htmlFor={`cp-tipo-${i}`}>Tipo</label>
              <select id={`cp-tipo-${i}`} value={c.tipo} onChange={(e) => cambiarCampo(i, { tipo: e.target.value as TipoCampo })}>
                <option value="texto">Texto</option>
                <option value="numero">Número</option>
                <option value="opciones">Lista de opciones</option>
              </select>
            </div>
            {c.tipo === "numero" && (
              <div className="field">
                <label htmlFor={`cp-un-${i}`}>Unidad</label>
                <input id={`cp-un-${i}`} type="text" value={c.unidad ?? ""} onChange={(e) => cambiarCampo(i, { unidad: e.target.value })} placeholder="cm, kg…" />
              </div>
            )}
            {c.tipo === "opciones" && (
              <div className="field">
                <label htmlFor={`cp-op-${i}`}>Opciones (separadas por coma)</label>
                <input id={`cp-op-${i}`} type="text" value={c.opcionesTexto} onChange={(e) => cambiarCampo(i, { opcionesTexto: e.target.value })} />
              </div>
            )}
            <div className="actions campo-acciones">
              <button type="button" className="btn" onClick={() => mover(i, -1)} disabled={i === 0} aria-label="Subir">↑</button>
              <button type="button" className="btn" onClick={() => mover(i, 1)} disabled={i === campos.length - 1} aria-label="Bajar">↓</button>
              <button type="button" className="btn danger" onClick={() => setCampos((prev) => prev.filter((_, j) => j !== i))}>Quitar</button>
            </div>
          </div>
        ))}
      </div>
      <div className="actions">
        <button type="button" className="btn" onClick={() => setCampos((prev) => [...prev, { clave: "", etiqueta: "", tipo: "texto", nuevo: true, opcionesTexto: "" }])}>
          + Agregar dato
        </button>
      </div>
      {categoria && <p className="note">Quitar un dato no borra lo ya cargado, solo deja de mostrarse.</p>}
      {error && <p className="err-text" role="alert">{error}</p>}
      <div className="actions">
        <button className="btn primary" type="submit" disabled={guardando}>{guardando ? "Guardando…" : "Guardar categoría"}</button>
        <button className="btn" type="button" onClick={() => void onCerrar(false)}>Cancelar</button>
      </div>
    </form>
  );
}
