// Traduction d'un article ouvert, avec un bouton pour revoir l'original.
import { detectLanguage } from './langue.js';
import { translatableBlocks } from './blocs.js';
import { translate } from './moteur.js';
import { readMany, write } from './memoire.js';
import { translationOn, translationUndecided, translateTexts, offerCard } from './listes.js';

const BATCH = 4; // paragraphes traduits à la fois

// Petite empreinte du texte : si le contenu change (texte complet arrivé après
// l'extrait), l'ancienne traduction n'est pas réutilisée.
function fingerprint(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return `${s.length}-${h}`;
}

// clean : la fonction de nettoyage du HTML. Le résultat du traducteur y repasse
// toujours avant d'être affiché.
export function articleTranslator(app, a, clean) {
  const h1 = app.querySelector('.reader h1');
  const content = app.querySelector('#content');
  const bar = app.querySelector('#translation');
  let html = '';
  let showOriginal = false;
  let run = 0; // un nouvel affichage annule la traduction en cours

  async function show(newHtml = html) {
    html = newHtml;
    const mine = ++run;
    const current = () => mine === run && content.isConnected;
    h1.textContent = a.title;
    content.innerHTML = html;
    content.removeAttribute('lang');
    bar.replaceChildren();

    const lang = detectLanguage(`${a.title} ${content.textContent}`);
    if (lang !== 'en') return;
    h1.lang = 'en';
    content.lang = 'en';
    if (translationUndecided()) { bar.append(offerCard(() => show())); return; }
    if (!translationOn()) return;
    if (showOriginal) { status('Texte original en anglais.', 'Voir la traduction'); return; }

    try {
      status('Traduction en cours…', 'Voir l’original');
      const { title } = await translateTexts(a, { urgent: true });
      if (!current()) return;
      if (title) { h1.textContent = title; h1.lang = 'fr'; }

      const key = `texte:${a.id}:${fingerprint(html)}`;
      const saved = (await readMany([key])).get(key);
      if (!current()) return;
      let missing = 0;
      if (saved) {
        content.innerHTML = clean(saved);
        content.lang = 'fr';
      } else {
        const blocks = translatableBlocks(content);
        for (let i = 0; i < blocks.length; i += BATCH) {
          const part = blocks.slice(i, i + BATCH);
          const out = await translate(part.map((b) => b.innerHTML), { html: true, urgent: true });
          if (!current()) return;
          part.forEach((b, j) => {
            if (out[j] == null) { missing++; return; }
            b.innerHTML = clean(out[j]);
            b.lang = 'fr';
          });
        }
        if (!missing) write(key, content.innerHTML);
      }
      status(missing ? 'Traduit automatiquement de l’anglais (certains passages n’ont pas pu l’être).'
        : 'Traduit automatiquement de l’anglais.', 'Voir l’original');
    } catch {
      if (current()) status('La traduction n’a pas pu se faire.', 'Réessayer', () => show());
    }
  }

  function status(text, label, action = () => { showOriginal = !showOriginal; show(); }) {
    const p = document.createElement('p');
    p.className = 'notice notice-translation';
    const btn = document.createElement('button');
    btn.className = 'btn btn-small';
    btn.textContent = label;
    btn.onclick = action;
    p.append(`${text} `, btn);
    bar.replaceChildren(p);
  }

  return { show };
}
