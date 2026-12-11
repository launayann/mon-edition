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

function route() {
  window.dispatchEvent(new Event('leave-page'));
  if (!session) return renderLogin(app);

  const [page = '', id] = location.hash.replace(/^#\/?/, '').split('/');
  window.scrollTo(0, 0);
  switch (page) {
    case 'article': return renderArticle(app, Number(id));
    case 'tout': return renderList(app, { mode: 'unread' });
    case 'favoris': return renderList(app, { mode: 'starred' });
    case 'sources': return renderSources(app);
    case 'reglages': return renderSettings(app, session);
    default: return renderEdition(app);
  }
}

supabase.auth.onAuthStateChange((_event, newSession) => {
  const changed = !!newSession !== !!session || !started;
  session = newSession;
  started = true;
  if (changed) route();
});

window.addEventListener('hashchange', route);
