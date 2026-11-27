import { useMemo, useState } from "react";
import { useSesion } from "../hooks/sesion";
import { useAviso } from "../components/ui";
import { actualizarUbicacion } from "../lib/datos";
import { mensajeError } from "../lib/supabase";
import type { Ubicacion } from "../lib/tipos";

const MAX_VISIBLES = 100;

/** Lista de ubicaciones: completar piso y edificio, marcar virtuales y desactivar las que ya no existen. */
export function Ubicaciones() {
  const { ubicaciones, recargarCatalogos } = useSesion();
  const avisar = useAviso();
  const [filtro, setFiltro] = useState("");

  const visibles = useMemo(() => {
    const t = filtro.trim().toLowerCase();
    return ubicaciones.filter((u) => !t || u.nombre.toLowerCase().includes(t));
  }, [ubicaciones, filtro]);

  async function guardar(u: Ubicacion, cambios: Partial<Omit<Ubicacion, "id">>) {
    try {
      await actualizarUbicacion(u.id, cambios);
      await recargarCatalogos();
      avisar("Ubicación actualizada");
    } catch (e) {
      avisar(mensajeError(e));
    }
  }

  return (
    <div className="panel">
      <div className="list-head">
        <h2>{ubicaciones.length.toLocaleString("es-UY")} ubicaciones</h2>
      </div>
      <p className="note">
        Las ubicaciones nuevas se crean solas al cargar o trasladar un bien. Acá podés corregir el nombre, completar piso y
        edificio, marcar las <b>virtuales</b> (como la nube: lo que está ahí cuenta como "sin ubicar") y desactivar las que ya no existen.
      </p>
      <input type="search" value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Buscar ubicación…" aria-label="Buscar ubicación" />
      <div className="usuarios">
        {visibles.slice(0, MAX_VISIBLES).map((u) => (
          <div className="ubicacion" key={u.id}>
            <input type="text" defaultValue={u.nombre} aria-label="Nombre"
              onBlur={(e) => { const n = e.target.value.trim(); if (n && n !== u.nombre) void guardar(u, { nombre: n }); }} />
            <input type="text" defaultValue={u.piso} list="dl-piso" placeholder="Piso" aria-label={`Piso de ${u.nombre}`}
              onBlur={(e) => { const x = e.target.value.trim(); if (x !== u.piso) void guardar(u, { piso: x }); }} />
            <input type="text" defaultValue={u.edificio} list="dl-edif" placeholder="Sucursal / edificio" aria-label={`Edificio de ${u.nombre}`}
              onBlur={(e) => { const x = e.target.value.trim(); if (x !== u.edificio) void guardar(u, { edificio: x }); }} />
            <label className="check"><input type="checkbox" checked={u.virtual} onChange={(e) => void guardar(u, { virtual: e.target.checked })} />Virtual</label>
            <label className="check"><input type="checkbox" checked={u.activa} onChange={(e) => void guardar(u, { activa: e.target.checked })} />Activa</label>
          </div>
        ))}
      </div>
      {visibles.length > MAX_VISIBLES && <p className="note">Se muestran {MAX_VISIBLES} de {visibles.length}. Escribí en el buscador para encontrar otras.</p>}
    </div>
  );
}
