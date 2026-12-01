import { useRef, useState } from "react";
import { useSesion } from "../hooks/sesion";
import { importarLote, type ModoImportacion, type ResultadoLote } from "../lib/datos";
import { FormatoNoReconocido, leerHoja, type FilaImportacion, type HojaLeida } from "../lib/importar";
import { mensajeError } from "../lib/supabase";
import { nombreUnidad } from "../lib/tipos";

const MODOS: { valor: ModoImportacion; titulo: string; detalle: string }[] = [
  { valor: "sincronizar", titulo: "Sincronizar con Easy Management (recomendado)",
    detalle: "Agrega los nuevos. En los que ya existen, aplica lo que cambió en Easy desde la importación anterior (incluidos los traslados) y respeta lo que se hizo en la app. La primera vez solo completa datos vacíos y guarda el punto de partida." },
  { valor: "completar", titulo: "Agregar los nuevos y completar datos que falten",
    detalle: "En los que ya existen completa lo vacío (modelo, serie, situación…) y toma la unidad ejecutora del archivo. Nunca cambia una ubicación ya cargada." },
  { valor: "nuevos", titulo: "Solo agregar los nuevos", detalle: "Los que ya existen quedan exactamente como están." },
  { valor: "actualizar", titulo: "Agregar los nuevos y pisar los existentes con el Excel",
    detalle: "Ojo: si un bien se trasladó en la app, vuelve a la ubicación del Excel. Usalo solo mientras se siga trabajando en el sistema anterior." },
];

// Tandas chicas: cada una corre en la base en ~1 segundo, lejos del límite de tiempo de la API.
const TAMANO_LOTE = 100;
const LOTE_MINIMO = 5;

/** La base cortó la consulta por tiempo (límite de la API de Supabase). */
function esTiempoAgotado(e: unknown): boolean {
  const o = typeof e === "object" && e !== null ? (e as { code?: unknown; message?: unknown }) : {};
  return o.code === "57014" || /statement timeout/i.test(String(o.message ?? ""));
}

/**
 * Envía una tanda. Si la base la corta por tiempo, la parte al medio y reintenta cada mitad
 * (cada tanda es atómica: si falla, no queda nada a medias). Un corte de red se reintenta una vez.
 */
async function enviarLote(lote: FilaImportacion[], modo: ModoImportacion): Promise<ResultadoLote> {
  try {
    return await importarLote(lote, modo);
  } catch (e) {
    if (esTiempoAgotado(e) && lote.length > LOTE_MINIMO) {
      const mitad = Math.ceil(lote.length / 2);
      const a = await enviarLote(lote.slice(0, mitad), modo);
      const b = await enviarLote(lote.slice(mitad), modo);
      return {
        insertados: a.insertados + b.insertados,
        actualizados: a.actualizados + b.actualizados,
        omitidos: a.omitidos + b.omitidos,
        errores: [...a.errores, ...b.errores],
      };
    }
    if (esTiempoAgotado(e)) throw e;
    await new Promise((res) => setTimeout(res, 2000));
    return importarLote(lote, modo);
  }
}

type Estado =
  | { paso: "elegir" }
  | { paso: "leyendo" }
  | { paso: "revisar"; archivo: string; hoja: HojaLeida }
  | { paso: "importando"; hoja: HojaLeida; hechas: number }
  | { paso: "listo"; hoja: HojaLeida; resultado: ResultadoLote; interrumpido?: string };

/** Corta la espera si una promesa no responde (para no dejar la pantalla colgada). */
function conLimite<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error("tiempo")), ms);
    p.then((v) => { window.clearTimeout(t); resolve(v); }, (e: unknown) => { window.clearTimeout(t); reject(e); });
  });
}

export function Importar() {
  const { recargarCatalogos } = useSesion();
  const [estado, setEstado] = useState<Estado>({ paso: "elegir" });
  const [modo, setModo] = useState<ModoImportacion>("sincronizar");
  const [error, setError] = useState<string | null>(null);
  const cancelar = useRef(false);

  async function leer(archivo: File) {
    setError(null);
    if (!/\.xlsx$/i.test(archivo.name)) {
      setError("El archivo tiene que ser un Excel .xlsx (el que exporta Easy Management).");
      return;
    }
    setEstado({ paso: "leyendo" });
    try {
      // Versión "universal": lee en la misma página. La versión "browser" crea un worker desde un blob:
      // y la política de seguridad (CSP) lo bloquea, con lo que se quedaba esperando para siempre.
      const { readSheet } = await import("read-excel-file/universal");
      const contenido = await archivo.arrayBuffer();
      const datos = await conLimite(readSheet(contenido), 120_000);
      const hoja = leerHoja(datos);
      setEstado({ paso: "revisar", archivo: archivo.name, hoja });
    } catch (e) {
      setError(e instanceof FormatoNoReconocido ? e.message
        : e instanceof Error && e.message === "tiempo" ? "El Excel tardó demasiado en leerse. Probá de nuevo desde una computadora."
        : "No se pudo leer el Excel. Verificá que sea el reporte exportado, sin modificar.");
      setEstado({ paso: "elegir" });
    }
  }

  async function importar(hoja: HojaLeida) {
    cancelar.current = false;
    const total: ResultadoLote = { insertados: 0, actualizados: 0, omitidos: 0, errores: [] };
    setEstado({ paso: "importando", hoja, hechas: 0 });
    let interrumpido: string | undefined;
    for (let i = 0; i < hoja.filas.length; i += TAMANO_LOTE) {
      if (cancelar.current) {
        interrumpido = "Importación detenida. Lo ya importado quedó guardado; podés volver a importar el mismo archivo para completar.";
        break;
      }
      const lote = hoja.filas.slice(i, i + TAMANO_LOTE);
      try {
        const r = await enviarLote(lote, modo);
        total.insertados += r.insertados;
        total.actualizados += r.actualizados;
        total.omitidos += r.omitidos;
        total.errores.push(...r.errores);
      } catch (e) {
        interrumpido = `Se interrumpió en la fila ${lote[0]?.fila ?? "?"}: ${mensajeError(e)} Lo anterior quedó guardado; volvé a importar el mismo archivo para seguir.`;
        break;
      }
      setEstado({ paso: "importando", hoja, hechas: Math.min(i + TAMANO_LOTE, hoja.filas.length) });
    }
    await recargarCatalogos().catch(() => undefined);
    setEstado({ paso: "listo", hoja, resultado: total, interrumpido });
  }

  return (
    <div className="panel">
      <h2>Importar desde Easy Management</h2>

      {(estado.paso === "elegir" || estado.paso === "leyendo") && (
        <>
          <ol className="pasos">
            <li>En Easy Management exportá a Excel el reporte <b>Todos los Activos desde 2017</b> o
              <b>Todos por Uni. Ejecutora</b> (uno por unidad). Sirven los dos.</li>
            <li>Elegí ese archivo acá. Se lee en tu navegador y te muestro un resumen antes de cargar nada.</li>
          </ol>
          <p className="note">
            Los tipos se convierten en categorías y los depósitos en ubicaciones ("NUBE INVENTARIOS" queda como "sin ubicar").
            Los bienes que ya existen en la app no se tocan, salvo que lo pidas. Podés importar el mismo archivo
            más de una vez: nunca duplica.
          </p>
          <label className="btn primary filebtn">
            {estado.paso === "leyendo" ? "Leyendo el Excel…" : "Elegir el Excel (.xlsx)"}
            <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={estado.paso === "leyendo"} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void leer(f); }} />
          </label>
        </>
      )}

      {estado.paso === "revisar" && (
        <>
          <p><b>{estado.archivo}</b></p>
          <dl className="kv">
            <div className="kv-row"><dt>Bienes para importar</dt><dd>{estado.hoja.filas.length.toLocaleString("es-UY")}</dd></div>
            <div className="kv-row"><dt>Categorías distintas</dt><dd>{new Set(estado.hoja.filas.map((f) => f.tipo)).size}</dd></div>
            <div className="kv-row"><dt>Ubicaciones distintas</dt><dd>{new Set(estado.hoja.filas.map((f) => f.ubicacion.toLowerCase())).size}</dd></div>
            <div className="kv-row"><dt>Unidad ejecutora</dt><dd>{[...new Set(estado.hoja.filas.map((f) => f.unidad_ejecutora).filter(Boolean))].map(nombreUnidad).join(", ") || "No viene en este reporte"}</dd></div>
            <div className="kv-row"><dt>Con foto en el sistema anterior</dt><dd>{estado.hoja.filas.filter((f) => f.origen?.imagen === "SI").length.toLocaleString("es-UY")}</dd></div>
            <div className="kv-row"><dt>Números repetidos</dt><dd>{estado.hoja.repetidos.length} (se importa solo la primera fila de cada uno)</dd></div>
            <div className="kv-row"><dt>Filas sin número</dt><dd>{estado.hoja.sinNumero.length} (no se importan)</dd></div>
          </dl>
          <Repetidos hoja={estado.hoja} />
          <fieldset className="modos">
            <legend>Qué hacer con los bienes que ya están en la app</legend>
            {MODOS.map((m) => (
              <label key={m.valor} className="modo">
                <input type="radio" name="modo" checked={modo === m.valor} onChange={() => setModo(m.valor)} />
                <span><b>{m.titulo}</b><br /><span className={m.valor === "actualizar" ? "note aviso" : "note"}>{m.detalle}</span></span>
              </label>
            ))}
          </fieldset>
          <div className="actions">
            <button type="button" className="btn primary" onClick={() => void importar(estado.hoja)}>
              Importar {estado.hoja.filas.length.toLocaleString("es-UY")} bienes
            </button>
            <button type="button" className="btn" onClick={() => setEstado({ paso: "elegir" })}>Elegir otro archivo</button>
          </div>
        </>
      )}

      {estado.paso === "importando" && (
        <>
          <p>Importando… {estado.hechas.toLocaleString("es-UY")} de {estado.hoja.filas.length.toLocaleString("es-UY")}</p>
          <progress className="progreso" max={estado.hoja.filas.length} value={estado.hechas} />
          <p className="note">Dejá esta pantalla abierta hasta que termine (unos minutos para miles de bienes).</p>
          <div className="actions"><button type="button" className="btn" onClick={() => { cancelar.current = true; }}>Detener</button></div>
        </>
      )}

      {estado.paso === "listo" && (
        <>
          {estado.interrumpido ? <p className="err-text" role="alert">{estado.interrumpido}</p> : <div className="banner">Importación terminada.</div>}
          <dl className="kv">
            <div className="kv-row"><dt>Nuevos</dt><dd>{estado.resultado.insertados.toLocaleString("es-UY")}</dd></div>
            <div className="kv-row"><dt>{modo === "completar" ? "Completados" : modo === "sincronizar" ? "Con cambios desde Easy" : "Actualizados"}</dt><dd>{estado.resultado.actualizados.toLocaleString("es-UY")}</dd></div>
            <div className="kv-row"><dt>Ya existían (sin cambios)</dt><dd>{estado.resultado.omitidos.toLocaleString("es-UY")}</dd></div>
            <div className="kv-row"><dt>Con error</dt><dd>{estado.resultado.errores.length}</dd></div>
          </dl>
          {estado.resultado.errores.length > 0 && (
            <>
              <h3>Filas que no se importaron</h3>
              <p className="note">Corregilas en el sistema anterior (o cargalas a mano en la app con el número correcto).</p>
              <div className="tabla-scroll">
                <table className="tabla">
                  <thead><tr><th>Fila</th><th>Número</th><th>Motivo</th></tr></thead>
                  <tbody>
                    {estado.resultado.errores.map((e, i) => (
                      <tr key={i}><td>{e.fila ?? ""}</td><td className="mono">{e.numero ?? ""}</td><td>{e.motivo}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <Repetidos hoja={estado.hoja} />
          <div className="actions"><button type="button" className="btn" onClick={() => setEstado({ paso: "elegir" })}>Importar otro archivo</button></div>
        </>
      )}

      {error && <p className="err-text" role="alert">{error}</p>}
    </div>
  );
}

function Repetidos({ hoja }: { hoja: HojaLeida }) {
  if (!hoja.repetidos.length) return null;
  return (
    <details>
      <summary>Ver los {hoja.repetidos.length} números repetidos (dos bienes con la misma etiqueta)</summary>
      <p className="note">Se importó la primera fila de cada uno. Revisá físicamente cuál es cuál y re-etiquetá el otro.</p>
      <ul className="lista-simple">
        {hoja.repetidos.map((r) => <li key={r.numero}><span className="mono">{r.numero}</span> — filas {r.filas.join(", ")}</li>)}
      </ul>
    </details>
  );
}
