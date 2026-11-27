import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { cargarCategorias, cargarOrganismos, miPerfil } from "../lib/datos";
import { parsearCampos, type Campo } from "../lib/campos";
import type { Organismo, Perfil } from "../lib/tipos";

export interface Categoria {
  id: string;
  nombre: string;
  campos: Campo[];
  activa: boolean;
}

interface EstadoSesion {
  cargando: boolean;
  sesion: Session | null;
  perfil: Perfil | null;
  puedeEditar: boolean;
  esAdmin: boolean;
  organismos: Organismo[];
  categorias: Categoria[];
  recargarCatalogos: () => Promise<void>;
  salir: () => Promise<void>;
}

const Ctx = createContext<EstadoSesion | null>(null);

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [sesion, setSesion] = useState<Session | null>(null);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [organismos, setOrganismos] = useState<Organismo[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [cargando, setCargando] = useState(true);
  const usuarioActual = useRef<string | null>(null);

  const recargarCatalogos = useCallback(async () => {
    const [orgs, cats] = await Promise.all([cargarOrganismos(), cargarCategorias()]);
    setOrganismos(orgs);
    setCategorias(cats.map((c) => ({ id: c.id, nombre: c.nombre, activa: c.activa, campos: parsearCampos(c.campos) })));
  }, []);

  useEffect(() => {
    let vivo = true;
    async function aplicar(s: Session | null) {
      setSesion(s);
      usuarioActual.current = s?.user.id ?? null;
      if (!s) {
        setPerfil(null);
        setCargando(false);
        return;
      }
      try {
        const p = await miPerfil(s.user.id);
        if (!vivo) return;
        setPerfil(p);
        if (p?.activo) await recargarCatalogos();
      } catch {
        if (vivo) setPerfil(null);
      } finally {
        if (vivo) setCargando(false);
      }
    }
    void supabase.auth.getSession().then(({ data }) => aplicar(data.session));
    const { data } = supabase.auth.onAuthStateChange((evento, s) => {
      // Supabase repite SIGNED_IN al volver a la pestaña (por ejemplo, después de sacar una foto):
      // solo se recarga si cambió el usuario, para no perder un formulario a medio llenar.
      const otroUsuario = (s?.user.id ?? null) !== usuarioActual.current;
      if (evento === "SIGNED_OUT" || (evento === "SIGNED_IN" && otroUsuario)) {
        setCargando(evento === "SIGNED_IN");
        void aplicar(s);
      } else if (s) {
        setSesion(s);
      }
    });
    return () => {
      vivo = false;
      data.subscription.unsubscribe();
    };
  }, [recargarCatalogos]);

  const salir = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  const valor = useMemo<EstadoSesion>(() => {
    const activo = !!perfil?.activo;
    return {
      cargando,
      sesion,
      perfil,
      puedeEditar: activo && (perfil?.rol === "admin" || perfil?.rol === "editor"),
      esAdmin: activo && perfil?.rol === "admin",
      organismos,
      categorias,
      recargarCatalogos,
      salir,
    };
  }, [cargando, sesion, perfil, organismos, categorias, recargarCatalogos, salir]);

  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function useSesion(): EstadoSesion {
  const v = useContext(Ctx);
  if (!v) throw new Error("useSesion fuera de ProveedorSesion");
  return v;
}

export function useOrganismo(codigo: string | undefined): Organismo | undefined {
  const { organismos } = useSesion();
  return organismos.find((o) => o.codigo === codigo);
}
