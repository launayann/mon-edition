// Réglages de lecture et compte.
import { supabase } from '../supabase.js';
import { getPrefs, setPrefs } from '../prefs.js';
import { renderShell } from './shell.js';
import { esc, toast } from '../util.js';
import { enableTranslation } from '../traduction/listes.js';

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

    <section class="card form">
      <h2>Éditions</h2>
      <p class="muted">Chaque édition rassemble les articles arrivés depuis la précédente.</p>
      <label><span>Bouclage de l'édition du matin</span>
        <select id="morning">${hourOptions(3, 12, p.morningHour)}</select>
      </label>
      <label><span>Bouclage de l'édition du soir</span>
        <select id="evening">${hourOptions(13, 23, p.eveningHour)}</select>
      </label>
    </section>

    <section class="card form">
      <h2>Traduction</h2>
      <label class="switch"><input type="checkbox" id="translate" ${p.translate ? 'checked' : ''}> Traduire automatiquement les articles en anglais</label>
      <p class="muted small">Gratuit. Le traducteur se télécharge une seule fois (environ 28 Mo), puis fonctionne sur cet appareil. L'original reste accessible dans chaque article.</p>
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
    <p class="muted center small">Mon Édition · version 2</p>`;

  main.querySelector('#size').oninput = (e) => {
    setPrefs({ fontSize: Number(e.target.value) });
    main.querySelector('#size-value').textContent = e.target.value;
  };
  main.querySelectorAll('input[name="font"]').forEach((r) => { r.onchange = () => setPrefs({ font: r.value }); });
  main.querySelectorAll('input[name="theme"]').forEach((r) => { r.onchange = () => setPrefs({ theme: r.value }); });
  main.querySelector('#show-read').onchange = (e) => setPrefs({ showRead: e.target.checked });
  main.querySelector('#morning').onchange = (e) => setPrefs({ morningHour: Number(e.target.value) });
  main.querySelector('#evening').onchange = (e) => setPrefs({ eveningHour: Number(e.target.value) });
  main.querySelector('#translate').onchange = async (e) => {
    const box = e.target;
    if (!box.checked) { setPrefs({ translate: false }); return; }
    box.disabled = true;
    toast('Préparation du traducteur…');
    try {
      await enableTranslation();
      toast('Traduction activée');
    } catch {
      box.checked = false;
      toast('Le traducteur n’a pas pu être installé. Vérifiez la connexion et réessayez.', true);
    }
    box.disabled = false;
  };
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

function hourOptions(from, to, current) {
  let html = '';
  for (let h = from; h <= to; h++) html += `<option value="${h}" ${h === current ? 'selected' : ''}>${h} h</option>`;
  return html;
}
