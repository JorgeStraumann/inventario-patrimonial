import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useSesion } from "../hooks/sesion";
import { EVENTO_LECTOR } from "../hooks/useLectorTeclado";
import { Escaner } from "../components/Escaner";
import { BotonConfirmar, Cargando, Etiqueta, SelectorUbicacion, useAviso, useUrlsFotos } from "../components/ui";
import { actualizarBien, borrarFoto, buscarBienes, cargarMarcas, crearBien, guardarCategoria, obtenerBien, ponerPortada, subirFoto } from "../lib/datos";
import { normalizarAtributos, parsearAtributos } from "../lib/campos";
import { canonNumero, esNumeroCompleto, extraerNumero, organismoDeNumero, ORGANISMO_A_PREFIJO, type CodigoOrganismo } from "../lib/numero";
import { mensajeError } from "../lib/supabase";
import { ESTADOS, SITUACIONES, UNIDADES, type BienFila, type Estado, type FotoFila } from "../lib/tipos";

interface Valores {
  numero: string;
  organismo: CodigoOrganismo | "";
  categoria_id: string;
  descripcion: string;
  marca: string;
  modelo: string;
  serie: string;
  /** Nombre de la ubicación (se busca o se crea al guardar). */
  ubicacion: string;
  detalle_ubicacion: string;
  /** Vacío = según el prefijo de la etiqueta (lo completa la base). */
  unidad_ejecutora: string;
  responsable: string;
  estado: Estado;
  fecha_alta: string;
  expediente: string;
  observaciones: string;
  qr_texto: string;
}

interface FotoNueva {
  archivo: File;
  vista: string;
}

const CLAVE_RECORDAR = "inventario:ultimo";

function recordados(): Partial<Valores> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(CLAVE_RECORDAR) ?? "{}");
    return typeof v === "object" && v !== null ? (v as Partial<Valores>) : {};
  } catch {
    return {};
  }
}

function vacio(categoriaPorDefecto: string): Valores {
  const r = recordados();
  return {
    numero: "", organismo: r.organismo ?? "", categoria_id: r.categoria_id ?? categoriaPorDefecto,
    descripcion: "", marca: "", modelo: "", serie: "", ubicacion: r.ubicacion ?? "", detalle_ubicacion: "", unidad_ejecutora: "", responsable: "",
    estado: "bueno", fecha_alta: "", expediente: "", observaciones: "", qr_texto: "",
  };
}

function desdeBien(b: BienFila): Valores {
  return {
    numero: b.numero, organismo: b.organismo, categoria_id: b.categoria_id, descripcion: b.descripcion,
    marca: b.marca, modelo: b.modelo, serie: b.serie, ubicacion: b.ubicacion?.nombre ?? "", detalle_ubicacion: b.detalle_ubicacion,
    unidad_ejecutora: b.unidad_ejecutora, responsable: b.responsable, estado: b.estado,
    fecha_alta: b.fecha_alta ?? "", expediente: b.expediente, observaciones: b.observaciones, qr_texto: b.qr_texto,
  };
}

export function FormBien() {
  const { numero: numeroEditar } = useParams();
  const editando = !!numeroEditar;
  const [params] = useSearchParams();
  const navegar = useNavigate();
  const avisar = useAviso();
  const { categorias, organismos, esAdmin, recargarCatalogos, resolverUbicacion } = useSesion();
  const activas = useMemo(() => categorias.filter((c) => c.activa), [categorias]);

  const [bien, setBien] = useState<BienFila | null>(null);
  const [v, setV] = useState<Valores>(() => vacio(""));
  const [attrs, setAttrs] = useState<Record<string, string>>({});
  const [nuevas, setNuevas] = useState<FotoNueva[]>([]);
  const [existentes, setExistentes] = useState<FotoFila[]>([]);
  const [cargando, setCargando] = useState(editando);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [duplicado, setDuplicado] = useState<string | null>(null);
  const [camara, setCamara] = useState(false);
  const inputNumero = useRef<HTMLInputElement>(null);
  const [nuevaCategoria, setNuevaCategoria] = useState<string | null>(null);
  const [marcas, setMarcas] = useState<string[]>([]);
  useEffect(() => {
    cargarMarcas().then(setMarcas).catch(() => undefined);
  }, []);
  const [creandoCategoria, setCreandoCategoria] = useState(false);
  const siguienteRef = useRef<"ficha" | "otro">("ficha");
  const nuevasRef = useRef<FotoNueva[]>([]);
  nuevasRef.current = nuevas;
  // Libera las vistas previas al salir de la pantalla.
  useEffect(() => () => nuevasRef.current.forEach((n) => URL.revokeObjectURL(n.vista)), []);

  // Carga inicial.
  useEffect(() => {
    let vivo = true;
    if (editando && numeroEditar) {
      obtenerBien(numeroEditar).then((b) => {
        if (!vivo) return;
        setBien(b);
        if (b) {
          setV(desdeBien(b));
          const a = parsearAtributos(b.atributos);
          setAttrs(Object.fromEntries(Object.entries(a).map(([k, x]) => [k, String(x)])));
          setExistentes(b.bien_fotos ?? []);
        }
        setCargando(false);
      }).catch((e: unknown) => {
        if (vivo) {
          setError(mensajeError(e));
          setCargando(false);
        }
      });
    } else {
      const base = vacio(activas[0]?.id ?? "");
      const n = params.get("numero") ?? "";
      const qr = params.get("qr") ?? "";
      const numero = n ? canonNumero(n, base.organismo ? ORGANISMO_A_PREFIJO[base.organismo] : undefined) : "";
      setV({ ...base, numero, qr_texto: qr, organismo: organismoDeNumero(numero) ?? base.organismo });
    }
    return () => {
      vivo = false;
    };
    // Solo al entrar a la pantalla (o cambiar de bien).
  }, [numeroEditar]);

  // Si todavía no había categoría elegida (catálogo cargando), usar la primera.
  useEffect(() => {
    if (!v.categoria_id && activas[0]) setV((x) => ({ ...x, categoria_id: activas[0]?.id ?? "" }));
  }, [activas, v.categoria_id]);

  const categoria = categorias.find((c) => c.id === v.categoria_id);
  const organismoPorLetra = organismoDeNumero(v.numero);
  const set = <K extends keyof Valores>(k: K, x: Valores[K]) => setV((prev) => ({ ...prev, [k]: x }));

  // Aviso de número repetido al crear.
  useEffect(() => {
    if (editando || !esNumeroCompleto(v.numero)) {
      setDuplicado(null);
      return;
    }
    let vivo = true;
    buscarBienes([v.numero]).then((r) => vivo && setDuplicado(r[0]?.numero ?? null)).catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [v.numero, editando]);

  const aplicarEscaneo = useCallback((texto: string) => {
    const t = texto.trim();
    if (!t) return;
    setV((prev) => {
      if (editando) return { ...prev, qr_texto: t };
      const numero = extraerNumero(t);
      return { ...prev, qr_texto: t, numero, organismo: organismoDeNumero(numero) ?? prev.organismo };
    });
    setAviso("Etiqueta leída. Revisá que el número coincida con el impreso.");
    document.getElementById("f-ubicacion")?.focus();
  }, [editando]);

  useEffect(() => {
    const on = (e: Event) => aplicarEscaneo((e as CustomEvent<string>).detail);
    window.addEventListener(EVENTO_LECTOR, on);
    return () => window.removeEventListener(EVENTO_LECTOR, on);
  }, [aplicarEscaneo]);

  const vistasExistentes = useUrlsFotos(existentes.map((f) => f.ruta));

  function completarNumero() {
    if (editando || !v.numero.trim()) return;
    const prefijo = v.organismo ? ORGANISMO_A_PREFIJO[v.organismo] : undefined;
    const numero = canonNumero(v.numero, prefijo);
    setV((prev) => ({ ...prev, numero, organismo: organismoDeNumero(numero) ?? prev.organismo }));
  }

  function enterEnNumero(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const x = e.currentTarget.value.trim();
    if (x.length > 12) aplicarEscaneo(x);
    else {
      completarNumero();
      document.getElementById("f-ubicacion")?.focus();
    }
  }

  function agregarFotos(lista: FileList | null) {
    if (!lista) return;
    const archivos = [...lista].filter((f) => f.type.startsWith("image/"));
    setNuevas((prev) => [...prev, ...archivos.map((archivo) => ({ archivo, vista: URL.createObjectURL(archivo) }))]);
  }

  async function guardar(e: FormEvent<HTMLFormElement>, siguiente: "ficha" | "otro") {
    e.preventDefault();
    setError(null);
    const prefijo = v.organismo ? ORGANISMO_A_PREFIJO[v.organismo] : undefined;
    const numero = editando ? v.numero : canonNumero(v.numero, prefijo);
    if (!esNumeroCompleto(numero)) {
      setError("El número tiene que empezar con el prefijo (A, S, R o PA) seguido de los dígitos, como en la etiqueta. Si escribiste solo los dígitos, elegí el organismo.");
      return;
    }
    if (!v.categoria_id) return setError("Elegí la categoría.");
    if (!v.ubicacion.trim()) return setError("Indicá la ubicación donde está.");
    if (!editando && duplicado) return setError(`Ya existe un bien con el número ${duplicado}.`);

    setGuardando(true);
    try {
      const ubicacion_id = await resolverUbicacion(v.ubicacion);
      const entrada = {
        numero,
        categoria_id: v.categoria_id,
        descripcion: v.descripcion.trim(),
        marca: v.marca.trim(),
        modelo: v.modelo.trim(),
        serie: v.serie.trim(),
        ubicacion_id,
        detalle_ubicacion: v.detalle_ubicacion.trim(),
        unidad_ejecutora: v.unidad_ejecutora,
        responsable: v.responsable.trim(),
        estado: v.estado,
        atributos: normalizarAtributos(categoria?.campos ?? [], attrs),
        fecha_alta: v.fecha_alta || null,
        expediente: v.expediente.trim(),
        observaciones: v.observaciones.trim(),
        qr_texto: v.qr_texto.trim(),
      };
      let id: string;
      if (editando && bien) {
        await actualizarBien(bien.id, entrada);
        id = bien.id;
      } else {
        id = (await crearBien(entrada)).id;
      }
      let fallidas = 0;
      for (const [i, n] of nuevas.entries()) {
        try {
          await subirFoto(id, n.archivo, existentes.length + i);
        } catch {
          fallidas++;
        }
      }
      try {
        localStorage.setItem(CLAVE_RECORDAR, JSON.stringify({
          organismo: organismoDeNumero(numero), categoria_id: v.categoria_id, ubicacion: v.ubicacion.trim(),
        }));
      } catch {
        // sin almacenamiento local no pasa nada
      }
      avisar(fallidas ? `Guardado, pero ${fallidas} foto(s) no se pudieron subir. Probá agregarlas de nuevo.` : editando ? "Cambios guardados" : `Bien ${numero} registrado`);
      if (siguiente === "otro") {
        setV(vacio(v.categoria_id));
        setAttrs({});
        nuevas.forEach((n) => URL.revokeObjectURL(n.vista));
        setNuevas([]);
        setAviso(null);
        setGuardando(false);
        window.scrollTo(0, 0);
        inputNumero.current?.focus();
      } else {
        navegar(`/bien/${numero}`, { replace: true });
      }
    } catch (err) {
      setError(mensajeError(err));
      setGuardando(false);
    }
  }

  // Alta rápida de categoría sin salir del formulario (los datos propios se agregan después en Admin).
  async function crearCategoriaRapida() {
    const nombre = (nuevaCategoria ?? "").trim();
    if (nombre.length < 2) return;
    const existente = categorias.find((c) => c.nombre.toLowerCase() === nombre.toLowerCase());
    if (existente) {
      set("categoria_id", existente.id);
      setNuevaCategoria(null);
      return;
    }
    setCreandoCategoria(true);
    try {
      const id = await guardarCategoria({ nombre, campos: [], activa: true });
      await recargarCatalogos();
      set("categoria_id", id);
      setNuevaCategoria(null);
      avisar(`Categoría "${nombre}" creada`);
    } catch (e) {
      avisar(mensajeError(e));
    } finally {
      setCreandoCategoria(false);
    }
  }

  async function quitarExistente(f: FotoFila) {
    try {
      await borrarFoto(f);
      setExistentes((prev) => prev.filter((x) => x.id !== f.id));
    } catch (e) {
      avisar(mensajeError(e));
    }
  }

  async function portada(f: FotoFila) {
    try {
      await ponerPortada(existentes, f.id);
      setExistentes((prev) => [f, ...prev.filter((x) => x.id !== f.id)].map((x, i) => ({ ...x, orden: i })));
      avisar("Foto principal cambiada");
    } catch (e) {
      avisar(mensajeError(e));
    }
  }

  if (cargando) return <Cargando />;
  if (editando && !bien) {
    return <div className="panel empty"><h3>No encontré ese bien</h3><Link className="btn" to="/">Volver</Link></div>;
  }

  return (
    <form className="formulario" noValidate autoComplete="off"
      onSubmit={(e) => void guardar(e, siguienteRef.current)}
      onKeyDown={(e) => {
        // El Enter de un lector o del teclado no debe guardar el formulario por accidente.
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
      }}>
      <h2 className="titulo">{editando ? <>Editar <Etiqueta numero={v.numero} /></> : "Nuevo bien"}</h2>

      <fieldset>
        <legend>Etiqueta</legend>
        <div className="grid2">
          <div className="field">
            <label htmlFor="f-numero">Número de inventario *</label>
            <input ref={inputNumero} id="f-numero" type="text" className="mono" value={v.numero} readOnly={editando}
              placeholder="A00000016812" onChange={(e) => {
                const numero = e.target.value.toUpperCase();
                setV((prev) => ({ ...prev, numero, organismo: organismoDeNumero(numero) ?? prev.organismo }));
              }}
              onBlur={completarNumero} onKeyDown={enterEnNumero} />
            <span className="hint">A = Comisión Administrativa · S = Senadores · R = Diputados · PA = Patrimonio Artístico.</span>
            {duplicado && <span className="err-text">Ya existe: <Link to={`/bien/${duplicado}`}>ver la ficha de {duplicado}</Link></span>}
          </div>
          <div className="field">
            <label htmlFor="f-organismo">Organismo *</label>
            <select id="f-organismo" value={v.organismo} disabled={!!organismoPorLetra || editando}
              onChange={(e) => {
                const org = e.target.value as CodigoOrganismo | "";
                setV((prev) => {
                  const soloDigitos = /^\d+$/.test(prev.numero.trim());
                  const numero = soloDigitos && org ? canonNumero(prev.numero, ORGANISMO_A_PREFIJO[org]) : prev.numero;
                  return { ...prev, organismo: org, numero };
                });
              }}>
              <option value="">Elegí…</option>
              {organismos.map((o) => <option key={o.codigo} value={o.codigo}>{o.nombre} ({o.prefijo})</option>)}
            </select>
            {organismoPorLetra && <span className="hint">Según el prefijo de la etiqueta.</span>}
          </div>
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={() => setCamara(true)}>Escanear con la cámara</button>
        </div>
        {aviso && <p className="note" role="status">{aviso}</p>}
      </fieldset>

      <fieldset>
        <legend>Qué es</legend>
        <div className="grid2">
          <div className="field">
            <label htmlFor="f-categoria">Categoría *</label>
            <select id="f-categoria" value={v.categoria_id} onChange={(e) => set("categoria_id", e.target.value)}>
              {categorias.filter((c) => c.activa || c.id === v.categoria_id).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
            {esAdmin && nuevaCategoria === null && (
              <button type="button" className="link" onClick={() => setNuevaCategoria("")}>+ Crear otra categoría</button>
            )}
            {esAdmin && nuevaCategoria !== null && (
              <div className="search-row">
                <input type="text" autoFocus value={nuevaCategoria} placeholder="Ej. Silla, Escritorio, Monitor"
                  aria-label="Nombre de la categoría nueva" onChange={(e) => setNuevaCategoria(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void crearCategoriaRapida(); } }} />
                <button type="button" className="btn primary" disabled={creandoCategoria || (nuevaCategoria ?? "").trim().length < 2}
                  onClick={() => void crearCategoriaRapida()}>Crear</button>
                <button type="button" className="btn" onClick={() => setNuevaCategoria(null)}>Cancelar</button>
              </div>
            )}
            {esAdmin && nuevaCategoria !== null && (
              <span className="hint">Sus datos propios (medidas, modelo, etc.) se agregan después en Admin → Categorías.</span>
            )}
          </div>
          <div className="field">
            <label htmlFor="f-estado">Estado</label>
            <select id="f-estado" value={v.estado} onChange={(e) => set("estado", e.target.value as Estado)}>
              {Object.entries(ESTADOS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
            </select>
          </div>
        </div>
        <div className="grid3">
          <div className="field">
            <label htmlFor="f-marca">Marca / autor</label>
            <input id="f-marca" type="text" list="dl-marcas" value={v.marca} onChange={(e) => set("marca", e.target.value)} />
            <datalist id="dl-marcas">{marcas.map((m) => <option key={m} value={m} />)}</datalist>
          </div>
          <div className="field">
            <label htmlFor="f-modelo">Modelo</label>
            <input id="f-modelo" type="text" value={v.modelo} onChange={(e) => set("modelo", e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="f-serie">N° de serie</label>
            <input id="f-serie" type="text" value={v.serie} onChange={(e) => set("serie", e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="f-descripcion">Descripción</label>
          <input id="f-descripcion" type="text" value={v.descripcion} onChange={(e) => set("descripcion", e.target.value)}
            placeholder="Ej. Alfombra persa bordó con guarda" />
        </div>
        {categoria && categoria.campos.length > 0 && (
          <div className="grid3">
            {categoria.campos.map((c) => {
              const id = `f-attr-${c.clave}`;
              const val = attrs[c.clave] ?? "";
              const cambiar = (x: string) => setAttrs((prev) => ({ ...prev, [c.clave]: x }));
              return (
                <div className="field" key={c.clave}>
                  <label htmlFor={id}>{c.etiqueta}{c.unidad ? ` (${c.unidad})` : ""}</label>
                  {c.tipo === "opciones" ? (
                    <>
                      <input id={id} type="text" list={`${id}-dl`} value={val} onChange={(e) => cambiar(e.target.value)} />
                      <datalist id={`${id}-dl`}>{(c.opciones ?? []).map((o) => <option key={o} value={o} />)}</datalist>
                    </>
                  ) : (
                    <input id={id} type={c.tipo === "numero" ? "number" : "text"} inputMode={c.tipo === "numero" ? "decimal" : undefined}
                      value={val} onChange={(e) => cambiar(e.target.value)} />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend>Dónde está</legend>
        <div className="grid2">
          <div className="field">
            <label htmlFor="f-ubicacion">Ubicación *</label>
            <SelectorUbicacion id="f-ubicacion" valor={v.ubicacion} onCambio={(x) => set("ubicacion", x)} permitirNueva />
          </div>
          <div className="field">
            <label htmlFor="f-responsable">A cargo de</label>
            <input id="f-responsable" type="text" value={v.responsable} onChange={(e) => set("responsable", e.target.value)}
              placeholder="Legislador, oficina o funcionario" />
          </div>
        </div>
        {editando && <p className="note">Si cambiás la ubicación acá queda como corrección. Para una mudanza usá "Registrar traslado" en la ficha.</p>}
      
        <div className="field">
          <label htmlFor="f-detalle">Situación / detalle</label>
          <input id="f-detalle" type="text" list="dl-situaciones" value={v.detalle_ubicacion}
            onChange={(e) => set("detalle_ubicacion", e.target.value.toUpperCase())}
            placeholder="Ej. NO SE ENCONTRO EN EL LUGAR, FUTURAS DONACIONES (opcional)" />
          <datalist id="dl-situaciones">{SITUACIONES.map((x) => <option key={x} value={x} />)}</datalist>
        </div>
      </fieldset>

      <fieldset>
        <legend>Administrativo</legend>
        <div className="grid3">
          <div className="field">
            <label htmlFor="f-unidad">Unidad ejecutora</label>
            <select id="f-unidad" value={v.unidad_ejecutora} onChange={(e) => set("unidad_ejecutora", e.target.value)}>
              <option value="">Según la etiqueta</option>
              {Object.entries(UNIDADES).map(([k, t]) => <option key={k} value={k}>{t} ({k})</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="f-fecha">Fecha de alta / compra</label>
            <input id="f-fecha" type="date" value={v.fecha_alta} onChange={(e) => set("fecha_alta", e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="f-expediente">Expediente / sol. de gasto</label>
            <input id="f-expediente" type="text" value={v.expediente} onChange={(e) => set("expediente", e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="f-observaciones">Observaciones</label>
          <textarea id="f-observaciones" value={v.observaciones} onChange={(e) => set("observaciones", e.target.value)}
            placeholder="Manchas, reparaciones, si está bajo un escritorio, etc." />
        </div>
      </fieldset>

      <fieldset>
        <legend>Fotos</legend>
        <p className="note">Una foto del bien entero en el lugar y otra de la etiqueta pegada ayudan a reconocerlo. La primera es la principal.</p>
        <div className="photos">
          {existentes.map((f, i) => (
            <div className="ph" key={f.id}>
              {vistasExistentes.get(f.ruta) ? <img src={vistasExistentes.get(f.ruta)} alt={`Foto ${i + 1}`} /> : <span className="spinner" />}
              <div className="ph-acciones">
                {i > 0 && <button type="button" onClick={() => void portada(f)}>Principal</button>}
                <BotonConfirmar confirmar="¿Borrar?" onConfirm={() => void quitarExistente(f)}>×</BotonConfirmar>
              </div>
            </div>
          ))}
          {nuevas.map((n, i) => (
            <div className="ph" key={n.vista}>
              <img src={n.vista} alt={`Foto nueva ${i + 1}`} />
              <div className="ph-acciones">
                <button type="button" aria-label="Quitar foto" onClick={() => {
                  URL.revokeObjectURL(n.vista);
                  setNuevas((prev) => prev.filter((x) => x !== n));
                }}>×</button>
              </div>
            </div>
          ))}
        </div>
        <div className="actions">
          <label className="btn filebtn">Sacar foto
            <input type="file" accept="image/*" capture="environment" onChange={(e) => { agregarFotos(e.target.files); e.target.value = ""; }} />
          </label>
          <label className="btn filebtn">Elegir de la galería
            <input type="file" accept="image/*" multiple onChange={(e) => { agregarFotos(e.target.files); e.target.value = ""; }} />
          </label>
        </div>
        {nuevas.length > 0 && <p className="note">{nuevas.length} foto(s) se suben al guardar.</p>}
      </fieldset>

      {error && <p className="err-text" role="alert">{error}</p>}
      <div className="form-foot">
        <Link className="btn" to={editando ? `/bien/${v.numero}` : "/"}>Cancelar</Link>
        {!editando && (
          <button type="submit" className="btn" disabled={guardando} onClick={() => { siguienteRef.current = "otro"; }}>
            Guardar y cargar otro
          </button>
        )}
        <button type="submit" className="btn primary" disabled={guardando} onClick={() => { siguienteRef.current = "ficha"; }}>
          {guardando ? "Guardando…" : "Guardar"}
        </button>
      </div>

      {camara && <Escaner onCerrar={() => setCamara(false)} onLeer={(t) => { setCamara(false); aplicarEscaneo(t); }} />}
    </form>
  );
}
