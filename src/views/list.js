// Liste des articles : « À lire » (non lus) ou « Favoris » (sauvegardés).
import { supabase, refreshAll } from '../supabase.js';
import { getPrefs, setPrefs } from '../prefs.js';
import { renderShell } from './shell.js';
import { esc, timeAgo, toast, errorMessage } from '../util.js';
import { prefetchFullText } from '../fulltext.js';
import { splitCommercial, FILTER_COLUMNS } from '../commercial.js';
import { displayTexts, loadTranslations, translateCards } from '../traduction/listes.js';

const PAGE_SIZE = 40;

export async function renderList(app, { mode }) {
  const starred = mode === 'starred';
  const prefs = getPrefs();

  const main = renderShell(app, {
    active: mode,
    title: starred ? 'Favoris' : 'À lire',
    subtitle: starred ? 'Vos articles sauvegardés' : 'Tous les articles non lus',
    actions: `<button class="icon-btn" id="refresh" aria-label="Actualiser les sources" title="Actualiser">⟳</button>`,
  });

  main.innerHTML = `
    <div class="chips" id="chips" role="toolbar" aria-label="Dossiers"></div>
    <div id="list" class="article-list" aria-live="polite"><p class="muted center">Chargement…</p></div>
    <div id="list-footer" class="list-footer"></div>`;

  // Sources et dossiers (pour les filtres)
  const { data: feeds = [] } = await supabase.from('feeds').select('id, folder');
  const { data: stats = [] } = await supabase.from('feed_stats').select('feed_id, unread');
  const unreadByFeed = new Map((stats || []).map((s) => [s.feed_id, s.unread]));
  const folders = new Map();
  for (const f of feeds || []) folders.set(f.folder, (folders.get(f.folder) || 0) + (unreadByFeed.get(f.id) || 0));

  let folder = prefs.folder && folders.has(prefs.folder) ? prefs.folder : null;
  let offset = 0;
  let shown = [];
  let discarded = [];
  let showDiscarded = false;

  const drawChips = () => {
    const chip = (name, label, count) => `
      <button class="chip ${folder === name ? 'active' : ''}" data-folder="${esc(name ?? '')}" aria-pressed="${folder === name}">
        ${esc(label)}${!starred && count ? ` <span class="count">${count}</span>` : ''}
      </button>`;
    const total = [...folders.values()].reduce((a, b) => a + b, 0);
    main.querySelector('#chips').innerHTML =
      chip(null, 'Tout', total) + [...folders.entries()].sort().map(([n, c]) => chip(n, n, c)).join('');
    main.querySelectorAll('.chip').forEach((b) => {
      b.onclick = () => {
        folder = b.dataset.folder || null;
        setPrefs({ folder });
        drawChips();
        load(true);
      };
    });
  };

  const feedIdsInFolder = () => (feeds || []).filter((f) => f.folder === folder).map((f) => f.id);

  async function load(reset) {
    if (reset) { offset = 0; shown = []; discarded = []; }
    const listEl = main.querySelector('#list');
    if (!(feeds || []).length && !starred) {
      listEl.innerHTML = `
        <div class="empty card">
          <p><strong>Bienvenue !</strong></p>
          <p>Commencez par ajouter vos sources ou importer votre fichier OPML.</p>
          <a class="btn btn-primary" href="#/sources">Ajouter mes sources</a>
        </div>`;
      return;
    }

    let q = supabase.from('articles')
      .select(`id, user_id, title, published_at, image_url, reading_minutes, is_read, extract_status, ${FILTER_COLUMNS}`);
    if (starred) q = q.eq('is_starred', true).order('starred_at', { ascending: false });
    else {
      if (!getPrefs().showRead) q = q.eq('is_read', false);
      q = q.order('published_at', { ascending: false });
    }
    if (folder) q = q.in('feed_id', feedIdsInFolder());
    const { data, error } = await q.range(offset, offset + PAGE_SIZE - 1);
    if (error) { listEl.innerHTML = `<p class="error center">${esc(errorMessage(error))}</p>`; return; }

    offset += data.length;
    // Les favoris ne sont jamais filtrés ; ailleurs, la pub est mise de côté.
    if (starred) shown = shown.concat(data);
    else {
      const split = await splitCommercial(data);
      shown = shown.concat(split.kept);
      discarded = discarded.concat(split.discarded);
    }
    sessionStorage.setItem('mon-edition-list', JSON.stringify(shown.map((a) => a.id)));
    if (!starred) prefetchFullText(shown.slice(-PAGE_SIZE));
    await loadTranslations([...shown, ...discarded]);
    draw(data.length === PAGE_SIZE);
  }

  function draw(hasMore) {
    const listEl = main.querySelector('#list');
    if (!shown.length) {
      listEl.innerHTML = starred
        ? `<div class="empty card"><p>Aucun favori pour l'instant.</p><p class="muted">Touchez ⭐ dans un article pour le garder ici.</p></div>`
        : `<div class="empty card"><p class="big">☕</p><p><strong>Vous êtes à jour.</strong></p><p class="muted">Rien de nouveau${folder ? ' dans ce dossier' : ''}.</p></div>`;
    } else {
      listEl.innerHTML = shown.map(card).join('');
    }

    if (showDiscarded && discarded.length) {
      listEl.insertAdjacentHTML('beforeend', `<h2 class="section-title">🚫 Écartés comme publicité</h2>`
        + discarded.map((a) => card({ ...a, summary: a.discardReason })).join(''));
    }

    translateCards(listEl, showDiscarded ? [...shown, ...discarded] : shown, () => renderList(app, { mode }));

    const footer = main.querySelector('#list-footer');
    footer.innerHTML = `
      ${discarded.length && !showDiscarded ? `<button class="btn-link" id="show-discarded">Voir les ${discarded.length} article(s) écarté(s) comme publicité</button>` : ''}
      ${hasMore ? '<button class="btn" id="more">Charger plus</button>' : ''}
      ${!starred && shown.some((a) => !a.is_read) ? '<button class="btn" id="mark-all">Tout marquer comme lu</button>' : ''}`;
    footer.querySelector('#more')?.addEventListener('click', () => load(false));
    footer.querySelector('#show-discarded')?.addEventListener('click', () => {
      showDiscarded = true;
      draw(hasMore);
    });
    footer.querySelector('#mark-all')?.addEventListener('click', markAllRead);
  }

  async function markAllRead() {
    const label = folder ? `tous les articles du dossier « ${folder} »` : 'tous les articles';
    if (!confirm(`Marquer ${label} comme lus ?`)) return;
    let q = supabase.from('articles').update({ is_read: true, read_at: new Date().toISOString() }).eq('is_read', false);
    if (folder) q = q.in('feed_id', feedIdsInFolder());
    const { error } = await q;
    if (error) return toast(errorMessage(error), true);
    toast('Tout est lu ✔');
    renderList(app, { mode });
  }

  app.querySelector('#refresh').onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.classList.add('spinning');
    try {
      const n = await refreshAll((left) => { if (left) toast(`Relève en cours… encore ${left} source(s)`); });
      toast(n ? `${n} nouvel(s) article(s)` : 'Rien de nouveau');
      renderList(app, { mode });
    } catch (err) {
      toast(errorMessage(err), true);
      btn.disabled = false;
      btn.classList.remove('spinning');
    }
  };

  drawChips();
  return load(true);
}

export function card(a) {
  const { title, summary } = displayTexts(a);
  return `
    <a class="article-card ${a.is_read ? 'read' : ''}" data-article="${a.id}" href="#/article/${a.id}">
      <div class="article-card-text">
        <p class="meta">${esc(a.feed_title || '')} · ${esc(timeAgo(a.published_at))}${a.reading_minutes ? ` · ${a.reading_minutes} min` : ''}</p>
        <h2>${esc(title)}</h2>
        ${summary ? `<p class="summary">${esc(summary)}</p>` : ''}
        <p class="badges">${a.is_starred ? '⭐' : ''}${a.is_liked ? '❤️' : ''}</p>
      </div>
      ${a.image_url ? `<img class="thumb" src="${esc(a.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
    </a>`;
}
