import { useCallback } from "react";
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router";
import { ProveedorSesion, useSesion } from "./hooks/sesion";
import { EVENTO_LECTOR, useLectorTeclado } from "./hooks/useLectorTeclado";
import { Cargando, ListasSugeridas, ProveedorAvisos } from "./components/ui";
import { configuracionFaltante } from "./lib/supabase";
import { Login } from "./pages/Login";
import { Buscar } from "./pages/Buscar";
import { Ficha } from "./pages/Ficha";
import { FormBien } from "./pages/FormBien";
import { Listado } from "./pages/Listado";
import { Admin } from "./pages/Admin";
import { Cuenta } from "./pages/Cuenta";
import { ControlDetalle, Controles } from "./pages/Control";
import { Reportes } from "./pages/Reportes";
import { NuevoRemito, Remitos, VerRemito } from "./pages/Remitos";
import { Actualizar } from "./pages/Actualizar";
import { Planos } from "./pages/Planos";

function Encabezado() {
  const { puedeEditar, esAdmin } = useSesion();
  return (
    <header className="bar">
      <div className="bar-in">
        <div className="brand">
          <h1>Inventario Patrimonial</h1>
          <small>Parlamento del Uruguay</small>
        </div>
        <nav className="tabs" aria-label="Secciones">
          <NavLink to="/" end>Buscar</NavLink>
          <NavLink to="/listado">Listado</NavLink>
          <NavLink to="/remitos">Remitos</NavLink>
          <NavLink to="/control">Inventarios</NavLink>
          <NavLink to="/planos">Planos</NavLink>
          <NavLink to="/reportes">Reportes</NavLink>
          {puedeEditar && <NavLink to="/nuevo">+ Nuevo</NavLink>}
          {esAdmin && <NavLink to="/admin">Admin</NavLink>}
          <NavLink to="/cuenta" aria-label="Mi cuenta">Cuenta</NavLink>
        </nav>
      </div>
    </header>
  );
}

function Rutas() {
  const { cargando, sesion, perfil, puedeEditar, esAdmin, salir } = useSesion();
  const navegar = useNavigate();
  const ubic = useLocation();
  // En el formulario y en un control abierto, las lecturas van a esa pantalla en lugar de abrir una búsqueda.
  const enFormulario = ubic.pathname === "/nuevo" || ubic.pathname.endsWith("/editar") || ubic.pathname.startsWith("/control/") ||
    ubic.pathname === "/remitos/nuevo" || ubic.pathname === "/actualizar";

  // Lector de QR en modo teclado: en el formulario completa el número; en el resto, busca.
  const alLeer = useCallback((texto: string) => {
    if (enFormulario) window.dispatchEvent(new CustomEvent<string>(EVENTO_LECTOR, { detail: texto }));
    else navegar(`/?leer=${encodeURIComponent(texto)}`);
  }, [enFormulario, navegar]);
  useLectorTeclado(alLeer, !!perfil?.activo);

  if (cargando) return <main><Cargando /></main>;
  if (!sesion) return <Login />;
  if (!perfil?.activo) {
    return (
      <main>
        <div className="panel empty">
          <h2>Tu cuenta todavía no está habilitada</h2>
          <p>Pedile a un administrador del inventario que la active y te asigne un rol. Después volvé a entrar.</p>
          <button type="button" className="btn" onClick={() => void salir()}>Salir</button>
        </div>
      </main>
    );
  }

  return (
    <>
      <Encabezado />
      <main>
        <Routes>
          <Route path="/" element={<Buscar />} />
          <Route path="/listado" element={<Listado />} />
          <Route path="/bien/:numero" element={<Ficha />} />
          <Route path="/bien/:numero/editar" element={puedeEditar ? <FormBien /> : <Navigate to="/" replace />} />
          <Route path="/nuevo" element={puedeEditar ? <FormBien /> : <Navigate to="/" replace />} />
          <Route path="/admin" element={esAdmin ? <Admin /> : <Navigate to="/" replace />} />
          <Route path="/cuenta" element={<Cuenta />} />
          <Route path="/control" element={<Controles />} />
          <Route path="/control/:id" element={<ControlDetalle />} />
          <Route path="/reportes" element={<Reportes />} />
          <Route path="/planos" element={<Planos />} />
          <Route path="/remitos" element={<Remitos />} />
          <Route path="/actualizar" element={puedeEditar ? <Actualizar /> : <Navigate to="/" replace />} />
          <Route path="/remitos/nuevo" element={puedeEditar ? <NuevoRemito /> : <Navigate to="/remitos" replace />} />
          <Route path="/remitos/:id" element={<VerRemito />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <ListasSugeridas />
    </>
  );
}

export function App() {
  if (configuracionFaltante) {
    return (
      <main>
        <div className="panel">
          <h2>Falta configurar la conexión</h2>
          <p>Definí <code>VITE_SUPABASE_URL</code> y <code>VITE_SUPABASE_ANON_KEY</code> (ver README).</p>
        </div>
      </main>
    );
  }
  return (
    <BrowserRouter>
      <ProveedorAvisos>
        <ProveedorSesion>
          <Rutas />
        </ProveedorSesion>
      </ProveedorAvisos>
    </BrowserRouter>
  );
}
