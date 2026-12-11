// Gestion des sources : ajout, import/export OPML, dossiers, suppression.
import { supabase, callRobot } from '../supabase.js';
import { renderShell } from './shell.js';
import { parseOpml, buildOpml } from '../opml.js';
import { esc, timeAgo, toast, errorMessage } from '../util.js';

const DEFAULT_FOLDERS = ['Éducation', 'IA', 'Formation', 'Numérique', 'Institutions', 'Non classé'];

export async function renderSources(app) {
  const main = renderShell(app, { active: 'sources', title: 'Sources' });
  main.innerHTML = '<p class="muted center">Chargement…</p>';

  const { data: { user } } = await supabase.auth.getUser();
  const [{ data: feeds, error }, { data: stats }] = await Promise.all([
    supabase.from('feeds').select('*').order('title'),
    supabase.from('feed_stats').select('*'),
  ]);
  if (error) { main.innerHTML = `<p class="error center">${esc(errorMessage(error))}</p>`; return; }
  const statsById = new Map((stats || []).map((s) => [s.feed_id, s]));
  const folders = [...new Set([...feeds.map((f) => f.folder), ...DEFAULT_FOLDERS])].sort((a, b) => a.localeCompare(b, 'fr'));

  const folderOptions = (selected) =>
    folders.map((f) => `<option ${f === selected ? 'selected' : ''}>${esc(f)}</option>`).join('') +
    '<option value="__new__">➕ Nouveau dossier…</option>';

  const byFolder = new Map();
  for (const f of feeds) {
    if (!byFolder.has(f.folder)) byFolder.set(f.folder, []);
    byFolder.get(f.folder).push(f);
  }

  main.innerHTML = `
    <section class="card form">
      <h2>Ajouter une source</h2>
      <form id="add-form">
        <label>Adresse du site ou du flux RSS
          <input type="url" name="url" placeholder="https://www.exemple.fr" required inputmode="url">
        </label>
        <label>Dossier
          <select name="folder">${folderOptions('Non classé')}</select>
        </label>
        <button class="btn btn-primary" type="submit">Ajouter</button>
        <div id="add-result" role="status"></div>
      </form>
    </section>

    <section class="card form">
      <h2>Importer / exporter</h2>
      <p class="muted">Fichier OPML exporté depuis Capy Reader, Feedly, Inoreader…</p>
      <label class="btn">📥 Importer un fichier OPML
        <input type="file" id="opml-file" accept=".opml,.xml,text/xml,text/x-opml" hidden>
      </label>
      <button class="btn" id="export">📤 Exporter mes sources</button>
    </section>

    <h2 class="section-title">${feeds.length} source${feeds.length > 1 ? 's' : ''}</h2>
    ${[...byFolder.entries()].sort(([a], [b]) => a.localeCompare(b, 'fr')).map(([folder, list]) => `
      <section class="feed-group">
        <h3>${esc(folder)}</h3>
        <ul class="feed-list">
          ${list.map((f) => {
            const s = statsById.get(f.id);
            return `
            <li class="feed-item" data-id="${f.id}">
              <div class="feed-item-text">
                <strong>${esc(f.title)}</strong>
                <span class="meta">
                  ${s?.unread ? `${s.unread} non lu${s.unread > 1 ? 's' : ''} · ` : ''}
                  ${s?.last_article_at ? `dernier article ${esc(timeAgo(s.last_article_at))}` : f.last_fetched_at ? 'aucun article' : 'pas encore relevée'}
                </span>
                ${f.last_error ? `<span class="feed-error">⚠️ ${esc(f.last_error)}</span>` : ''}
              </div>
              <div class="feed-item-actions">
                <select class="move" aria-label="Dossier de ${esc(f.title)}">${folderOptions(f.folder)}</select>
                <button class="icon-btn delete" aria-label="Supprimer ${esc(f.title)}" title="Supprimer">🗑️</button>
              </div>
            </li>`;
          }).join('')}
        </ul>
      </section>`).join('')}`;

  const askFolder = (select, previous) => {
    if (select.value !== '__new__') return select.value;
    const name = (prompt('Nom du nouveau dossier :') || '').trim();
    if (!name) { select.value = previous; return null; }
    return name.slice(0, 60);
  };

  // --- Ajouter une source ---
  const addForm = main.querySelector('#add-form');
  addForm.folder.onchange = () => {
    const name = askFolder(addForm.folder, 'Non classé');
    if (name && !folders.includes(name)) {
      addForm.folder.insertAdjacentHTML('afterbegin', `<option selected>${esc(name)}</option>`);
    }
  };
  addForm.onsubmit = async (e) => {
    e.preventDefault();
    const result = main.querySelector('#add-result');
    const button = addForm.querySelector('button');
    button.disabled = true;
    result.innerHTML = '<p class="muted">Recherche du flux…</p>';
    try {
      const { feeds: found } = await callRobot({ action: 'discover', url: addForm.url.value.trim() });
      if (!found.length) {
        result.innerHTML = '<p class="error">Aucun flux RSS trouvé sur ce site.</p>';
      } else if (found.length === 1) {
        await addFeeds([{ feed_url: found[0].url, title: found[0].title || addForm.url.value, folder: addForm.folder.value }]);
      } else {
        result.innerHTML = `<p>Plusieurs flux trouvés, choisissez :</p>` + found.map((f, i) =>
          `<button class="btn choose" data-i="${i}">${esc(f.title || f.url)}</button>`).join('');
        result.querySelectorAll('.choose').forEach((b) => {
          b.onclick = () => {
            const f = found[Number(b.dataset.i)];
            addFeeds([{ feed_url: f.url, title: f.title || f.url, folder: addForm.folder.value }]);
          };
        });
      }
    } catch (err) {
      result.innerHTML = `<p class="error">${esc(errorMessage(err))}</p>`;
    } finally {
      button.disabled = false;
    }
  };

  async function addFeeds(list) {
    const rows = list.map((f) => ({ ...f, user_id: user.id }));
    const { data, error: err } = await supabase.from('feeds')
      .upsert(rows, { onConflict: 'user_id,feed_url', ignoreDuplicates: true }).select('id');
    if (err) return toast(errorMessage(err), true);
    const added = data?.length || 0;
    toast(added ? `${added} source(s) ajoutée(s). Première relève en cours…` : 'Déjà dans vos sources');
    if (added) callRobot({ action: 'refresh' }).catch(() => {});
    renderSources(app);
  }

  // --- Import / export OPML ---
  main.querySelector('#opml-file').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const list = parseOpml(await file.text());
      if (!list.length) return toast('Aucune source trouvée dans ce fichier', true);
      if (!confirm(`Importer ${list.length} source(s) ?`)) return;
      await addFeeds(list);
    } catch (err) {
      toast(errorMessage(err), true);
    }
  };
  main.querySelector('#export').onclick = () => {
    const blob = new Blob([buildOpml(feeds)], { type: 'text/x-opml' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `mon-edition-sources-${new Date().toISOString().slice(0, 10)}.opml`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  // --- Changer de dossier / supprimer ---
  main.querySelectorAll('.feed-item').forEach((li) => {
    const id = Number(li.dataset.id);
    const feed = feeds.find((f) => f.id === id);
    li.querySelector('.move').onchange = async (e) => {
      const name = askFolder(e.target, feed.folder);
      if (!name) return;
      const { error: err } = await supabase.from('feeds').update({ folder: name }).eq('id', id);
      if (err) return toast(errorMessage(err), true);
      toast(`Rangé dans « ${name} »`);
      renderSources(app);
    };
    li.querySelector('.delete').onclick = async () => {
      if (!confirm(`Supprimer « ${feed.title} » ?\nVos favoris venant de cette source sont conservés.`)) return;
      const { error: err } = await supabase.from('feeds').delete().eq('id', id);
      if (err) return toast(errorMessage(err), true);
      // Les articles non sauvegardés de cette source ne servent plus à rien.
      await supabase.from('articles').delete().is('feed_id', null).eq('is_starred', false).eq('is_liked', false);
      toast('Source supprimée');
      renderSources(app);
    };
  });
}
