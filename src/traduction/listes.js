// Traduction des titres et résumés dans les listes d'articles.
import { getPrefs, setPrefs } from '../prefs.js';
import { toast } from '../util.js';
import { englishIds } from './langue.js';
import { prepareEngine, translate } from './moteur.js';
import { readMany, write } from './memoire.js';

const done = new Map(); // id → { title, summary } en français
const key = (id) => `titre:${id}`;

export const translationOn = () => getPrefs().translate === true;
export const translationUndecided = () => getPrefs().translate === null;

// Titre et résumé à afficher : en français si la traduction est prête.
export function displayTexts(a) {
  const t = translationOn() ? done.get(a.id) : null;
  return {
    title: t?.title || a.title,
    summary: a.discardReason ? a.summary : t?.summary || a.summary, // la raison d'écart est déjà en français
  };
}

// À appeler avant d'afficher une liste : reprend les traductions déjà faites.
export async function loadTranslations(articles) {
  if (!translationOn()) return;
  const ids = articles.map((a) => a.id).filter((id) => !done.has(id));
  const found = await readMany(ids.map(key));
  for (const id of ids) if (found.has(key(id))) done.set(id, found.get(key(id)));
}

export async function translateTexts(a, options) {
  if (!done.has(a.id)) {
    const [title, summary] = await translate([a.title, a.summary || ''], options);
    const t = { title, summary };
    done.set(a.id, t);
    if (title) write(key(a.id), t);
  }
  return done.get(a.id);
}

// À appeler après l'affichage : traduit les cartes visibles (et les suivantes au
// fil du défilement), ou propose d'activer la traduction. onEnabled réaffiche l'écran.
let observer = null;
export function translateCards(root, articles, onEnabled) {
  observer?.disconnect();
  observer = null;
  if (!translationOn() && !translationUndecided()) return;
  const english = englishIds(articles);
  if (!english.size) return;
  if (translationUndecided()) {
    if (!root.querySelector('.offer')) root.prepend(offerCard(onEnabled));
    return;
  }

  const byId = new Map(articles.map((a) => [a.id, a]));
  const obs = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      obs.unobserve(target);
      const a = byId.get(Number(target.dataset.article));
      translateTexts(a).then(() => {
        const t = displayTexts(a);
        target.querySelector('h2').textContent = t.title;
        const s = target.querySelector('.summary');
        if (s) s.textContent = t.summary;
      }).catch(() => obs.disconnect()); // pas de réseau : les titres restent en anglais
    }
  }, { rootMargin: '600px' });
  observer = obs;
  root.querySelectorAll('[data-article]').forEach((card) => {
    const id = Number(card.dataset.article);
    if (english.has(id) && !done.has(id)) obs.observe(card);
  });
}

// Active la traduction ; le premier usage télécharge le traducteur.
export async function enableTranslation() {
  await prepareEngine();
  setPrefs({ translate: true });
}

// Carte affichée une seule fois par appareil, tant qu'on n'a pas choisi.
export function offerCard(onEnabled) {
  const el = document.createElement('div');
  el.className = 'card offer';
  el.innerHTML = `
    <p><strong>Traduire automatiquement les articles en anglais ?</strong></p>
    <p class="muted small">Gratuit. Le traducteur se télécharge une seule fois (environ 28 Mo, de préférence en Wi-Fi), puis fonctionne sur cet appareil.</p>
    <button class="btn btn-primary" data-yes>Activer</button>
    <button class="btn-link" data-no>Non merci</button>`;
  const yes = el.querySelector('[data-yes]');
  yes.onclick = async () => {
    yes.disabled = true;
    yes.textContent = 'Téléchargement…';
    try {
      await enableTranslation();
      toast('Traduction activée');
      if (el.isConnected) onEnabled();
      el.remove();
    } catch {
      toast('Le traducteur n’a pas pu être installé. Vérifiez la connexion et réessayez.', true);
      yes.disabled = false;
      yes.textContent = 'Activer';
    }
  };
  el.querySelector('[data-no]').onclick = () => {
    setPrefs({ translate: false });
    el.remove();
    toast('Vous pourrez l’activer dans Réglages');
  };
  return el;
}
