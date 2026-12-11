// Cadre commun des écrans principaux : en-tête + contenu + barre de navigation en bas.
import { esc } from '../util.js';

const NAV = [
  { key: 'edition', href: '#/', icon: '🗞️', label: 'Édition' },
  { key: 'unread', href: '#/tout', icon: '📰', label: 'À lire' },
  { key: 'starred', href: '#/favoris', icon: '⭐', label: 'Favoris' },
  { key: 'sources', href: '#/sources', icon: '📚', label: 'Sources' },
  { key: 'settings', href: '#/reglages', icon: '⚙️', label: 'Réglages' },
];

export function renderShell(app, { active, title, subtitle = '', actions = '' }) {
  app.innerHTML = `
    <header class="topbar">
      <div class="topbar-titles">
        <h1>${esc(title)}</h1>
        ${subtitle ? `<p class="subtitle">${esc(subtitle)}</p>` : ''}
      </div>
      <div class="topbar-actions">${actions}</div>
    </header>
    <main id="main" class="page"></main>
    <nav class="bottomnav" aria-label="Navigation principale">
      ${NAV.map((n) => `
        <a href="${n.href}" class="${n.key === active ? 'active' : ''}" ${n.key === active ? 'aria-current="page"' : ''}>
          <span aria-hidden="true">${n.icon}</span><span>${n.label}</span>
        </a>`).join('')}
    </nav>`;
  return app.querySelector('#main');
}
