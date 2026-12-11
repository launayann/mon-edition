// Réglages de lecture et compte.
import { supabase } from '../supabase.js';
import { getPrefs, setPrefs } from '../prefs.js';
import { renderShell } from './shell.js';
import { esc } from '../util.js';

export function renderSettings(app, session) {
  const main = renderShell(app, { active: 'settings', title: 'Réglages' });
  const p = getPrefs();
  const radio = (name, value, label, current) =>
    `<label class="radio"><input type="radio" name="${name}" value="${value}" ${current === value ? 'checked' : ''}> ${label}</label>`;

  main.innerHTML = `
    <section class="card form">
      <h2>Lecture</h2>
      <label><span>Taille du texte : <strong id="size-value">${p.fontSize}</strong> px</span>
        <input type="range" id="size" min="15" max="26" step="1" value="${p.fontSize}">
      </label>
      <p class="reader-sample" id="sample">Voici à quoi ressemblera le texte de vos articles.</p>
      <fieldset><legend>Police</legend>
        ${radio('font', 'serif', 'Avec empattements (journal)', p.font)}
        ${radio('font', 'sans', 'Sans empattements (écran)', p.font)}
      </fieldset>
      <fieldset><legend>Thème</legend>
        ${radio('theme', 'auto', 'Comme le téléphone', p.theme)}
        ${radio('theme', 'light', 'Clair', p.theme)}
        ${radio('theme', 'sepia', 'Sépia', p.theme)}
        ${radio('theme', 'dark', 'Sombre', p.theme)}
      </fieldset>
      <label class="switch"><input type="checkbox" id="show-read" ${p.showRead ? 'checked' : ''}> Afficher aussi les articles déjà lus dans « À lire »</label>
    </section>

    <section class="card form" id="install-card" hidden>
      <h2>Installer l'app</h2>
      <p class="muted">Ajoute Mon Édition à l'écran d'accueil, comme une vraie application.</p>
      <button class="btn btn-primary" id="install">Installer</button>
    </section>

    <section class="card form">
      <h2>Compte</h2>
      <p>Connecté avec <strong>${esc(session.user.email)}</strong></p>
      <button class="btn" id="logout">Se déconnecter</button>
    </section>
    <p class="muted center small">Mon Édition · version 1</p>`;

  main.querySelector('#size').oninput = (e) => {
    setPrefs({ fontSize: Number(e.target.value) });
    main.querySelector('#size-value').textContent = e.target.value;
  };
  main.querySelectorAll('input[name="font"]').forEach((r) => { r.onchange = () => setPrefs({ font: r.value }); });
  main.querySelectorAll('input[name="theme"]').forEach((r) => { r.onchange = () => setPrefs({ theme: r.value }); });
  main.querySelector('#show-read').onchange = (e) => setPrefs({ showRead: e.target.checked });
  main.querySelector('#logout').onclick = () => supabase.auth.signOut();

  if (window.__installPrompt) {
    main.querySelector('#install-card').hidden = false;
    main.querySelector('#install').onclick = async () => {
      window.__installPrompt.prompt();
      await window.__installPrompt.userChoice;
      window.__installPrompt = null;
      main.querySelector('#install-card').hidden = true;
    };
  }
}
