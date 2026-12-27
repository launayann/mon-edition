// Écran d'accueil : l'Édition du matin ou du soir.
// Une liste finie, rangée par rubriques, avec une fin claire.
import { supabase, refreshAll } from '../supabase.js';
import { getPrefs } from '../prefs.js';
import { renderShell } from './shell.js';
import { card } from './list.js';
import { esc, toast, errorMessage } from '../util.js';
import { editionWindow, editionTitle, hourLabel, folderAffinity } from '../edition.js';
import { splitCommercial, setCommercialLabel, FILTER_COLUMNS } from '../commercial.js';
import { prefetchFullText } from '../fulltext.js';
import { displayTexts, loadTranslations, translateCards } from '../traduction/listes.js';

const MAX_ARTICLES = 400;

export async function renderEdition(app, k = 0) {
  const prefs = getPrefs();
  const hours = { morning: prefs.morningHour, evening: prefs.eveningHour };
  const now = new Date();
  const w = editionWindow(now, k, hours);
  const { title, day } = editionTitle(w);

  const main = renderShell(app, {
    active: 'edition',
    title: w.inProgress ? `${title} (en préparation)` : title,
    subtitle: w.inProgress ? `Bouclage à ${hourLabel(w.closesAt)}` : day,
    actions: `<button class="icon-btn" id="refresh" aria-label="Actualiser les sources" title="Actualiser">⟳</button>`,
  });
  main.innerHTML = '<p class="muted center">Préparation de l’édition…</p>';

  const listCols = `id, user_id, title, published_at, image_url, reading_minutes, is_read, extract_status, feed_id, fetched_at, ${FILTER_COLUMNS}`;
  const since30 = new Date(now - 30 * 864e5).toISOString();
  const [feedsRes, artRes, waitingRes, signalsRes] = await Promise.all([
    supabase.from('feeds').select('id, folder'),
    supabase.from('articles').select(listCols)
      .gte('fetched_at', w.start.toISOString()).lt('fetched_at', w.end.toISOString())
      .order('published_at', { ascending: false }).limit(MAX_ARTICLES),
    w.inProgress ? Promise.resolve({ count: 0 })
      : supabase.from('articles').select('id', { count: 'exact', head: true })
        .gte('fetched_at', editionWindow(now, 0, hours).end.toISOString()).eq('is_read', false),
    supabase.from('articles').select('feed_id, read_progress, is_liked, is_starred').gte('read_at', since30).lt('read_at', w.start.toISOString()).limit(1000),
  ]);
  if (artRes.error) {
    main.innerHTML = `<p class="error center">${esc(errorMessage(artRes.error))}</p>`;
    return;
  }

  const folderOf = new Map((feedsRes.data || []).map((f) => [f.id, f.folder]));
  const { kept, discarded } = await splitCommercial(artRes.data || []);
  await loadTranslations([...kept, ...discarded]);
  const readCount = kept.filter((a) => a.is_read).length;
  const affinity = folderAffinity(signalsRes.data || [], folderOf);

  // Rubriques : les plus lues d'abord (selon les lectures d'avant cette édition,
  // pour que l'ordre ne bouge pas pendant qu'on lit). Articles : du plus récent au plus ancien.
  const sections = new Map();
  for (const a of kept) {
    const f = folderOf.get(a.feed_id) || 'Autres';
    if (!sections.has(f)) sections.set(f, []);
    sections.get(f).push(a);
  }
  const ordered = [...sections.entries()].sort((x, y) =>
    (affinity.get(y[0]) || 0) - (affinity.get(x[0]) || 0) || x[0].localeCompare(y[0], 'fr'));

  // « Article suivant » suit l'ordre de l'édition
  const flat = ordered.flatMap(([, list]) => list);
  sessionStorage.setItem('mon-edition-list', JSON.stringify(flat.map((a) => a.id)));

  const waiting = waitingRes.count || 0;
  const done = kept.length > 0 && readCount === kept.length;
  const pct = kept.length ? Math.round((readCount / kept.length) * 100) : 0;

  main.innerHTML = `
    <nav class="edition-nav" aria-label="Autres éditions">
      <button class="btn-link" id="prev">← Précédente</button>
      ${k > 0 ? '<button class="btn-link" id="latest">Dernière édition</button>' : ''}
      ${k === 0 && waiting ? `<button class="btn-link" id="in-progress">En préparation (${waiting}) →</button>` : ''}
    </nav>

    ${kept.length ? `
      <div class="edition-progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Progression de l'édition">
        <div style="width:${pct}%"></div>
      </div>
      <p class="meta center">${readCount} lu${readCount > 1 ? 's' : ''} sur ${kept.length} · ${ordered.length} rubrique${ordered.length > 1 ? 's' : ''}</p>` : ''}

    ${done ? endCard(w, waiting) : ''}
    ${!kept.length ? emptyCard(w, waiting) : ''}

    ${ordered.map(([name, list]) => `
      <section class="edition-section">
        <h2 class="section-title">${esc(name)} <span class="count">${list.filter((a) => !a.is_read).length || ''}</span></h2>
        <div class="article-list">${list.map(card).join('')}</div>
      </section>`).join('')}

    ${kept.length && !done ? `
      <div class="list-footer">
        <button class="btn" id="finish">J'ai fini : marquer le reste comme lu</button>
      </div>` : ''}

    ${discarded.length ? `
      <details class="discarded card">
        <summary>🚫 Écartés comme publicité (${discarded.length})</summary>
        <p class="muted small">Vérifiez de temps en temps : si un article n'est pas de la pub, dites-le, l'app apprendra.</p>
        ${discarded.map((a) => `
          <div class="discarded-item">
            <a href="#/article/${a.id}"><strong>${esc(displayTexts(a).title)}</strong></a>
            <p class="meta">${esc(a.feed_title || '')} · ${esc(a.discardReason)}</p>
            <button class="btn btn-small" data-notpub="${a.id}">Ce n'est pas de la pub</button>
          </div>`).join('')}
      </details>` : ''}`;

  prefetchFullText(flat);
  translateCards(main, flat, () => renderEdition(app, k));

  // --- Actions ---
  // Chaque édition a sa propre adresse : le bouton Retour y ramène.
  const go = (n) => { location.hash = n === 0 ? '#/' : `#/edition/${n}`; };
  main.querySelector('#prev').onclick = () => go(k + 1);
  main.querySelector('#latest')?.addEventListener('click', () => go(0));
  main.querySelector('#in-progress')?.addEventListener('click', () => go(-1));
  main.querySelector('#to-in-progress')?.addEventListener('click', () => go(-1));
  if (k < 0) {
    main.querySelector('.edition-nav').insertAdjacentHTML('beforeend', '<button class="btn-link" id="back-latest">Dernière édition bouclée</button>');
    main.querySelector('#back-latest').onclick = () => go(0);
  }

  main.querySelector('#finish')?.addEventListener('click', async () => {
    const ids = kept.filter((a) => !a.is_read).map((a) => a.id);
    if (!confirm(`Marquer les ${ids.length} articles restants de l'édition comme lus ?`)) return;
    const { error } = await supabase.from('articles')
      .update({ is_read: true, read_at: new Date().toISOString() }).in('id', ids);
    if (error) return toast(errorMessage(error), true);
    renderEdition(app, k);
  });

  main.querySelectorAll('[data-notpub]').forEach((b) => {
    b.onclick = async () => {
      try {
        await setCommercialLabel(Number(b.dataset.notpub), false);
        toast('Noté : ce n’est pas de la pub');
        renderEdition(app, k);
      } catch (err) { toast(errorMessage(err), true); }
    };
  });

  app.querySelector('#refresh').onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.classList.add('spinning');
    try {
      const n = await refreshAll((left) => { if (left) toast(`Relève en cours… encore ${left} source(s)`); });
      toast(n ? `${n} nouvel(s) article(s) : ils iront dans la prochaine édition` : 'Rien de nouveau');
      renderEdition(app, k);
    } catch (err) {
      toast(errorMessage(err), true);
      btn.disabled = false;
      btn.classList.remove('spinning');
    }
  };
}

function endCard(w, waiting) {
  const next = w.inProgress ? null : w.nextAt;
  return `
    <div class="empty card">
      <p class="big">✅</p>
      <p><strong>Édition terminée.</strong></p>
      ${next ? `<p class="muted">Prochaine édition à ${hourLabel(next)}.</p>` : ''}
      ${waiting ? `<button class="btn" id="to-in-progress">Voir les ${waiting} articles déjà arrivés</button>` : ''}
    </div>`;
}

function emptyCard(w, waiting) {
  return `
    <div class="empty card">
      <p class="big">☕</p>
      <p><strong>${w.inProgress ? 'Rien de nouveau pour l’instant.' : 'Cette édition est vide.'}</strong></p>
      ${!w.inProgress ? `<p class="muted">Prochaine édition à ${hourLabel(w.nextAt)}.</p>` : ''}
      ${waiting ? `<button class="btn" id="to-in-progress">Voir les ${waiting} articles déjà arrivés</button>` : ''}
    </div>`;
}
