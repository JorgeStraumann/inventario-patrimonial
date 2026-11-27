import { useState, type FormEvent } from "react";
import { useSesion } from "../hooks/sesion";
import { useAviso } from "../components/ui";
import { mensajeError, supabase } from "../lib/supabase";
import { ROLES } from "../lib/tipos";

export function Cuenta() {
  const { sesion, perfil, salir } = useSesion();
  const avisar = useAviso();
  const [clave, setClave] = useState("");
  const [repetir, setRepetir] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function cambiarClave(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (clave.length < 10) return setError("La contraseña tiene que tener al menos 10 caracteres.");
    if (clave !== repetir) return setError("Las dos contraseñas no coinciden.");
    setGuardando(true);
    const { error: err } = await supabase.auth.updateUser({ password: clave });
    setGuardando(false);
    if (err) return setError(mensajeError(err));
    setClave("");
    setRepetir("");
    avisar("Contraseña cambiada");
  }

  return (
    <section className="view">
      <div className="panel">
        <h2>Mi cuenta</h2>
        <dl className="kv">
          <div className="kv-row"><dt>Nombre</dt><dd>{perfil?.nombre || "—"}</dd></div>
          <div className="kv-row"><dt>Email</dt><dd>{sesion?.user.email}</dd></div>
          <div className="kv-row"><dt>Rol</dt><dd>{perfil ? ROLES[perfil.rol] : ""}</dd></div>
        </dl>
        <div className="actions"><button type="button" className="btn" onClick={() => void salir()}>Salir</button></div>
      </div>
      <form className="panel" onSubmit={(e) => void cambiarClave(e)}>
        <h2>Cambiar contraseña</h2>
        <div className="grid2">
          <div className="field">
            <label htmlFor="c-nueva">Nueva contraseña</label>
            <input id="c-nueva" type="password" autoComplete="new-password" value={clave} onChange={(e) => setClave(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="c-repetir">Repetila</label>
            <input id="c-repetir" type="password" autoComplete="new-password" value={repetir} onChange={(e) => setRepetir(e.target.value)} />
          </div>
        </div>
        {error && <p className="err-text" role="alert">{error}</p>}
        <div className="actions"><button className="btn primary" type="submit" disabled={guardando}>Cambiar contraseña</button></div>
      </form>
    </section>
  );
}
