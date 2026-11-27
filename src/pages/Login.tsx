import { useState, type FormEvent } from "react";
import { mensajeError, supabase } from "../lib/supabase";

export function Login() {
  const [email, setEmail] = useState("");
  const [clave, setClave] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function entrar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setEnviando(true);
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password: clave });
    setEnviando(false);
    if (err) setError(mensajeError(err));
  }

  return (
    <main className="login">
      <form className="panel" onSubmit={(e) => void entrar(e)}>
        <div>
          <div className="eyebrow">Parlamento del Uruguay</div>
          <h1>Inventario Patrimonial</h1>
        </div>
        <div className="field">
          <label htmlFor="login-email">Email</label>
          <input id="login-email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="login-clave">Contraseña</label>
          <input id="login-clave" type="password" autoComplete="current-password" required value={clave} onChange={(e) => setClave(e.target.value)} />
        </div>
        {error && <p className="err-text" role="alert">{error}</p>}
        <button className="btn primary" type="submit" disabled={enviando}>{enviando ? "Entrando…" : "Entrar"}</button>
        <p className="note">Las cuentas las crea un administrador del inventario. Si olvidaste la contraseña, pedile que te la cambie.</p>
      </form>
    </main>
  );
}
