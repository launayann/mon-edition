// Écran de connexion (e-mail + mot de passe).
import { supabase } from '../supabase.js';
import { esc, errorMessage } from '../util.js';

export function renderLogin(app) {
  let signup = false;

  const draw = (message = '', isError = false) => {
    app.innerHTML = `
      <main class="login">
        <img src="${import.meta.env.BASE_URL}icon.svg" alt="" width="72" height="72">
        <h1>Mon Édition</h1>
        <p class="muted">Ma veille personnelle : éducation, IA, formation.</p>
        <form id="login-form" class="card form">
          <label>Adresse e-mail
            <input type="email" name="email" autocomplete="email" required>
          </label>
          <label>Mot de passe
            <input type="password" name="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="8" required>
          </label>
          <button class="btn btn-primary" type="submit">${signup ? 'Créer mon compte' : 'Se connecter'}</button>
          <p class="form-message ${isError ? 'error' : ''}" role="status">${esc(message)}</p>
        </form>
        <button class="btn-link" id="toggle">${signup ? "J'ai déjà un compte" : 'Première fois ? Créer mon compte'}</button>
      </main>`;

    app.querySelector('#toggle').onclick = () => { signup = !signup; draw(); };
    app.querySelector('#login-form').onsubmit = async (e) => {
      e.preventDefault();
      const form = new FormData(e.target);
      const email = String(form.get('email')).trim();
      const password = String(form.get('password'));
      e.target.querySelector('button').disabled = true;
      try {
        if (signup) {
          const { data, error } = await supabase.auth.signUp({ email, password });
          if (error) throw error;
          if (!data.session) draw('Compte créé ! Il doit être activé avant la première connexion.');
        } else {
          const { error } = await supabase.auth.signInWithPassword({ email, password });
          if (error) throw error;
        }
      } catch (err) {
        const msg = /Invalid login/i.test(err.message) ? 'E-mail ou mot de passe incorrect.'
          : /not confirmed/i.test(err.message) ? "Ce compte n'est pas encore activé."
          : errorMessage(err);
        draw(msg, true);
      }
    };
  };
  draw();
}
