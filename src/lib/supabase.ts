import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** Falta configurar las variables de entorno (se muestra un aviso en lugar de la app). */
export const configuracionFaltante = !url || !anonKey;

// La anon key es pública: lo que cada usuario puede ver o cambiar lo deciden las políticas RLS.
export const supabase: SupabaseClient = createClient(url ?? "http://localhost", anonKey ?? "sin-configurar", {
  auth: { persistSession: true, autoRefreshToken: true },
});

/** Mensaje entendible para errores de la base. */
export function mensajeError(e: unknown): string {
  const msg = typeof e === "object" && e !== null && "message" in e ? String((e as { message: unknown }).message) : "";
  const code = typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : "";
  if (code === "23505") return /categorias/.test(msg) ? "Ya existe una categoría con ese nombre." : "Ya existe un bien con ese número.";
  if (code === "42501" || /row-level security/i.test(msg)) return "No tenés permiso para hacer esto.";
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return "Sin conexión. Revisá la red y probá de nuevo.";
  if (/Invalid login credentials/i.test(msg)) return "Email o contraseña incorrectos.";
  if (/Email not confirmed/i.test(msg)) {
    return "Tu email todavía no está confirmado. En Supabase → Authentication → Users, confirmá el usuario (o crealo de nuevo marcando Auto Confirm User).";
  }
  if (/secret API key|service_role/i.test(msg)) {
    return "En Netlify se cargó la clave secreta de Supabase. Cambiá VITE_SUPABASE_ANON_KEY por la clave pública (anon o publishable), volvé a publicar y, por seguridad, regenerá la clave secreta en Supabase.";
  }
  if (/Invalid API key|No API key|apikey/i.test(msg)) {
    return "La app no tiene bien configurada la clave de Supabase. Revisá la variable VITE_SUPABASE_ANON_KEY en Netlify y volvé a publicar.";
  }
  if (/Email logins are disabled/i.test(msg)) {
    return "El ingreso con email está apagado en Supabase. En Authentication → Sign In / Providers → Email, encendé \"Enable Email provider\" (lo que va apagado es solo \"Allow new users to sign up\").";
  }
  if (code === "57014" || /statement timeout/i.test(msg)) {
    return "La base tardó demasiado en responder. Probá de nuevo en un momento.";
  }
  if (/rate limit|too many/i.test(msg)) return "Demasiados intentos seguidos. Esperá unos minutos y probá de nuevo.";
  // Mensajes propios de la base (triggers y funciones) ya vienen en español.
  if (/[áéíóúñ]|No (tenés|existe|podés)|Falta|letra/i.test(msg)) return msg;
  // Si no se reconoce, se muestra el detalle para poder diagnosticarlo.
  return `Algo salió mal. Detalle: ${msg || code || "sin información"}`;
}
