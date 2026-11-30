import { useMemo, useState } from "react";
import { useSesion } from "../hooks/sesion";
import { BotonConfirmar, enEdificio, SelectorEdificio, SIN_EDIFICIO, useAviso, useEdificios } from "../components/ui";
import { actualizarUbicacion, actualizarUbicaciones } from "../lib/datos";
import { mensajeError } from "../lib/supabase";
import type { Ubicacion } from "../lib/tipos";

const MAX_VISIBLES = 150;

/**
 * Lista de ubicaciones: separar por edificio (Palacio, Anexo...), asignar el edificio a varias de una vez,
 * completar piso, marcar las virtuales y desactivar las que ya no existen.
 */
export function Ubicaciones() {
  const { ubicaciones, recargarCatalogos } = useSesion();
  const edificios = useEdificios();
  const avisar = useAviso();
  const [filtro, setFiltro] = useState("");
  const [edif, setEdif] = useState("");
  const [elegidas, setElegidas] = useState<Set<string>>(new Set());
  const [destino, setDestino] = useState("");

  const visibles = useMemo(() => {
    const t = filtro.trim().toLowerCase();
    return ubicaciones.filter((u) => (!t || u.nombre.toLowerCase().includes(t)) && enEdificio(u, edif));
  }, [ubicaciones, filtro, edif]);
  const sinEdificio = ubicaciones.filter((u) => u.activa && !u.virtual && !u.edificio).length;

  async function guardar(u: Ubicacion, cambios: Partial<Omit<Ubicacion, "id">>) {
    try {
      await actualizarUbicacion(u.id, cambios);
      await recargarCatalogos();
      avisar("Ubicación actualizada");
    } catch (e) {
      avisar(mensajeError(e));
    }
  }

  async function asignarEdificio() {
    const nombre = destino.trim();
    if (!nombre || !elegidas.size) return;
    try {
      await actualizarUbicaciones([...elegidas], { edificio: nombre });
      await recargarCatalogos();
      avisar(`${elegidas.size} ubicaciones pasadas a ${nombre}`);
      setElegidas(new Set());
    } catch (e) {
      avisar(mensajeError(e));
    }
  }

  const alternar = (id: string) => setElegidas((prev) => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  const mostradas = visibles.slice(0, MAX_VISIBLES);
  const todasElegidas = mostradas.length > 0 && mostradas.every((u) => elegidas.has(u.id));

  return (
    <div className="panel">
      <div className="list-head">
        <h2>{ubicaciones.length.toLocaleString("es-UY")} ubicaciones</h2>
      </div>
      <div className="chips-edificios">
        {edificios.map((e) => (
          <button key={e.nombre} type="button" className="fc" aria-pressed={edif === e.nombre} onClick={() => setEdif(edif === e.nombre ? "" : e.nombre)}>
            {e.nombre} ({e.ubicaciones})
          </button>
        ))}
        {sinEdificio > 0 && (
          <button type="button" className="fc fc-amarillo" aria-pressed={edif === SIN_EDIFICIO} onClick={() => setEdif(edif === SIN_EDIFICIO ? "" : SIN_EDIFICIO)}>
            Sin edificio ({sinEdificio})
          </button>
        )}
      </div>
      <p className="note">
        El <b>edificio</b> separa los despachos del Palacio, del Anexo y de las otras sucursales; con él se filtran el listado, los reportes y los inventarios.
        Marcá varias ubicaciones y asignales el edificio de una vez. Las <b>virtuales</b> (como la nube) cuentan como "sin ubicar".
      </p>
      <div className="grid2">
        <SelectorEdificio valor={edif} onCambio={setEdif} />
        <input type="search" value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Buscar ubicación…" aria-label="Buscar ubicación" />
      </div>

      <div className="asignar">
        <label className="check">
          <input type="checkbox" checked={todasElegidas} onChange={(e) => setElegidas(e.target.checked ? new Set([...elegidas, ...mostradas.map((u) => u.id)]) : new Set())} />
          {elegidas.size ? `${elegidas.size} marcadas` : "Marcar todas las que se ven"}
        </label>
        <input type="text" list="dl-edif" value={destino} onChange={(e) => setDestino(e.target.value)} placeholder="Edificio a asignar (ej. Anexo Palacio Legislativo)" aria-label="Edificio a asignar" />
        <BotonConfirmar principal confirmar={`Confirmar: ${elegidas.size} → ${destino.trim()}`} disabled={!elegidas.size || !destino.trim()} onConfirm={() => void asignarEdificio()}>
          Asignar edificio
        </BotonConfirmar>
      </div>

      <div className="usuarios">
        {mostradas.map((u) => (
          <div className="ubicacion" key={`${u.id}-${u.edificio}`}>
            <input type="checkbox" checked={elegidas.has(u.id)} onChange={() => alternar(u.id)} aria-label={`Marcar ${u.nombre}`} />
            <input type="text" defaultValue={u.nombre} aria-label="Nombre"
              onBlur={(e) => { const n = e.target.value.trim(); if (n && n !== u.nombre) void guardar(u, { nombre: n }); }} />
            <input type="text" defaultValue={u.piso} list="dl-piso" placeholder="Piso" aria-label={`Piso de ${u.nombre}`}
              onBlur={(e) => { const x = e.target.value.trim(); if (x !== u.piso) void guardar(u, { piso: x }); }} />
            <input type="text" defaultValue={u.edificio} list="dl-edif" placeholder="Edificio" aria-label={`Edificio de ${u.nombre}`}
              onBlur={(e) => { const x = e.target.value.trim(); if (x !== u.edificio) void guardar(u, { edificio: x }); }} />
            <label className="check"><input type="checkbox" checked={u.virtual} onChange={(e) => void guardar(u, { virtual: e.target.checked })} />Virtual</label>
            <label className="check"><input type="checkbox" checked={u.activa} onChange={(e) => void guardar(u, { activa: e.target.checked })} />Activa</label>
          </div>
        ))}
      </div>
      {visibles.length > MAX_VISIBLES && <p className="note">Se muestran {MAX_VISIBLES} de {visibles.length}. Usá el buscador o el filtro de edificio para encontrar otras.</p>}
    </div>
  );
}
