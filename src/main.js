// Point d'entrée de l'app : choisit l'écran à afficher selon l'adresse (#/…).
import './style.css';
import { registerSW } from 'virtual:pwa-register';
import { supabase } from './supabase.js';
import { applyPrefs } from './prefs.js';
import { renderLogin } from './views/login.js';
import { renderList } from './views/list.js';
import { renderEdition } from './views/edition.js';
import { renderArticle } from './views/article.js';
import { renderSources } from './views/sources.js';
import { renderSettings } from './views/settings.js';

applyPrefs();
registerSW({ immediate: true });

const app = document.getElementById('app');
let session = null;
let started = false;

// Garde l'invitation « Installer l'app » d'Android pour l'écran Réglages.
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  window.__installPrompt = e;
});

// Retour à l'endroit de la lecture : quand on ouvre un article depuis une liste,
// on note la liste et la position ; en revenant, on y retourne.
const RETURN_KEY = 'mon-edition-retour';
let currentHash = null;

function render(page, id) {
  switch (page) {
    case 'article': return renderArticle(app, Number(id));
    case 'tout': return renderList(app, { mode: 'unread' });
    case 'favoris': return renderList(app, { mode: 'starred' });
    case 'sources': return renderSources(app);
    case 'reglages': return renderSettings(app, session);
    case 'edition': return renderEdition(app, Number(id) || 0);
    default: return renderEdition(app, 0);
  }
}

async function route() {
  window.dispatchEvent(new Event('leave-page'));
  if (!session) return renderLogin(app);

  const fromHash = currentHash;
  currentHash = location.hash || '#/';
  const [page = '', id] = currentHash.replace(/^#\/?/, '').split('/');
  const fromArticle = fromHash?.startsWith('#/article/');

  if (page === 'article') {
    if (fromHash && !fromArticle) {
      sessionStorage.setItem(RETURN_KEY, JSON.stringify({ hash: fromHash, y: window.scrollY }));
    }
    window.scrollTo(0, 0);
    return render(page, id);
  }

  const back = fromArticle ? JSON.parse(sessionStorage.getItem(RETURN_KEY) || 'null') : null;
  window.scrollTo(0, 0);
  await render(page, id);
  if (back && back.hash === currentHash && (location.hash || '#/') === currentHash) {
    const last = Number(sessionStorage.getItem('mon-edition-dernier-article'));
    const card = last && app.querySelector(`a[href="#/article/${last}"]`);
    // On se place sur le dernier article lu (même après « Article suivant ») ;
    // à défaut, là où on était.
    if (card) card.scrollIntoView({ block: 'center' });
    else window.scrollTo(0, back.y);
  }
}

supabase.auth.onAuthStateChange((_event, newSession) => {
  const changed = !!newSession !== !!session || !started;
  session = newSession;
  started = true;
  if (changed) route();
});

window.addEventListener('hashchange', route);
