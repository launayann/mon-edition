// Lecture d'un article en mode lecture confortable.
import DOMPurify from 'dompurify';
import { supabase } from '../supabase.js';
import { esc, longDate, toast, errorMessage } from '../util.js';
import { fetchFullText, saveLinks } from '../fulltext.js';
import { getModel, setCommercialLabel } from '../commercial.js';
import { classify } from '../classifier.js';
import { articleTranslator } from '../traduction/article.js';

// Nettoie le HTML venu des sites (sécurité : pas de scripts, pas de formulaires…).
// baseUrl sert à corriger les liens et images relatifs.
function cleanHtml(html, baseUrl) {
  const safe = DOMPurify.sanitize(html || '', {
    FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'object', 'embed', 'script'],
    FORBID_ATTR: ['style', 'class', 'id', 'width', 'height'],
  });
  const tpl = document.createElement('template');
  tpl.innerHTML = safe;
  const fix = (el, attr) => {
    try { el.setAttribute(attr, new URL(el.getAttribute(attr), baseUrl || undefined).href); } catch { /* laissé tel quel */ }
  };
  tpl.content.querySelectorAll('[srcset]').forEach((el) => el.removeAttribute('srcset'));
  tpl.content.querySelectorAll('img[src]').forEach((img) => fix(img, 'src'));
  tpl.content.querySelectorAll('a[href]').forEach((a) => {
    fix(a, 'href');
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  });
  tpl.content.querySelectorAll('img').forEach((img) => {
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.setAttribute('onerror', 'this.remove()');
  });
  return tpl.innerHTML;
}

export async function renderArticle(app, id) {
  sessionStorage.setItem('mon-edition-dernier-article', String(id));
  app.innerHTML = '<p class="loading">Chargement…</p>';
  const { data: a, error } = await supabase.from('articles')
    .select('id, user_id, title, url, author, feed_title, summary, commercial_label, published_at, content_html, full_html, extract_status, image_url, reading_minutes, is_read, is_starred, is_liked, read_progress, shared_count')
    .eq('id', id).single();
  if (error || !a) {
    app.innerHTML = `<p class="error center">Article introuvable.</p><p class="center"><a href="#/">Retour</a></p>`;
    return;
  }

  const body = a.full_html || a.content_html || '';
  const fetching = a.extract_status === 'pending' && a.url;
  const notice = fetching ? 'Récupération du texte complet…'
    : a.extract_status === 'failed' && !a.full_html ? "Le texte complet n'a pas pu être récupéré. Ouvrez l'article original pour tout lire."
    : '';
  const verdict = classify(a, await getModel());
  const hasLeadImage = a.image_url && !body.includes(a.image_url);

  app.innerHTML = `
    <header class="reader-bar">
      <button class="icon-btn" id="back" aria-label="Retour à la liste">←</button>
      <div class="reader-actions">
        <button class="icon-btn" id="like" aria-pressed="${a.is_liked}" aria-label="J'aime" title="J'aime">${a.is_liked ? '❤️' : '🤍'}</button>
        <button class="icon-btn" id="star" aria-pressed="${a.is_starred}" aria-label="Sauvegarder dans les favoris" title="Favori">${a.is_starred ? '⭐' : '☆'}</button>
        <button class="icon-btn" id="share" aria-label="Partager" title="Partager">↗</button>
      </div>
    </header>
    <div class="progress" aria-hidden="true"><div id="progress-bar"></div></div>
    <article class="reader">
      <p class="meta">${esc(a.feed_title || '')}${a.reading_minutes ? ` · ${a.reading_minutes} min de lecture` : ''}</p>
      <h1>${esc(a.title)}</h1>
      <p class="meta">${esc(longDate(a.published_at))}${a.author ? ` · ${esc(a.author)}` : ''}</p>
      ${verdict.commercial ? `<p class="notice notice-pub">🚫 Écarté comme publicité : ${esc(verdict.reason)}. <button class="btn btn-small" id="not-pub">Ce n'est pas de la pub</button></p>` : ''}
      ${notice ? `<p class="notice" id="notice">${esc(notice)}</p>` : ''}
      <div id="translation"></div>
      ${hasLeadImage ? `<img class="lead" src="${esc(a.image_url)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
      <div class="reader-content" id="content"></div>
      <footer class="reader-footer">
        ${a.url ? `<a class="btn" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">Lire sur le site d'origine</a>` : ''}
        <button class="btn btn-primary" id="next">Article suivant →</button>
        ${verdict.commercial ? '' : '<button class="btn-link" id="is-pub">🚫 C’est de la pub : ne plus me montrer ce genre d’article</button>'}
      </footer>
    </article>`;

  // Affiche le texte, puis le traduit s'il est en anglais
  const translator = articleTranslator(app, a, (html) => cleanHtml(html, a.url));
  translator.show(cleanHtml(body, a.url) || '<p class="muted">Pas de contenu dans le flux.</p>');

  // Texte complet : récupéré maintenant si le flux n'en donne qu'un extrait
  const getFull = () => {
    const n = app.querySelector('#notice');
    if (n) n.textContent = 'Récupération du texte complet…';
    fetchFullText(a).then((r) => {
      const content = app.querySelector('#content');
      if (!content) return; // on a changé de page entre-temps
      const notice = app.querySelector('#notice');
      if (r.html) {
        translator.show(cleanHtml(r.html, a.url));
        notice?.remove();
      } else if (notice) {
        notice.innerHTML = r.retry
          ? 'Connexion trop lente : le texte complet n’a pas pu être récupéré. <button class="btn" id="retry">Réessayer</button>'
          : 'Le texte complet n’a pas pu être récupéré (le site le bloque ou la page est inhabituelle). Ouvrez l’article original pour tout lire. <button class="btn" id="retry">Réessayer</button>';
        notice.querySelector('#retry').onclick = getFull;
      }
    });
  };
  if (fetching) getFull();
  else if (a.extract_status === 'feed' && !a.is_read) saveLinks(a, a.content_html, a.url);
  else if (a.extract_status === 'failed' && !a.full_html && a.url) {
    const n = app.querySelector('#notice');
    if (n) {
      n.insertAdjacentHTML('beforeend', ' <button class="btn" id="retry">Réessayer</button>');
      n.querySelector('#retry').onclick = getFull;
    }
  }

  // Marquer comme lu dès l'ouverture
  if (!a.is_read) {
    supabase.from('articles').update({ is_read: true, read_at: new Date().toISOString() }).eq('id', id).then();
  }

  // Jusqu'où l'article a été lu (signal pour les recommandations futures)
  let maxProgress = a.read_progress || 0;
  const bar = app.querySelector('#progress-bar');
  const onScroll = () => {
    const doc = document.documentElement;
    const total = doc.scrollHeight - doc.clientHeight;
    const p = total > 0 ? Math.min(1, doc.scrollTop / total) : 1;
    bar.style.width = `${Math.round(p * 100)}%`;
    if (p > maxProgress) maxProgress = p;
  };
  const saveProgress = () => {
    if (maxProgress > (a.read_progress || 0) + 0.05) {
      a.read_progress = maxProgress;
      supabase.from('articles').update({ read_progress: Math.round(maxProgress * 100) / 100 }).eq('id', id).then();
    }
  };
  const onHidden = () => { if (document.visibilityState === 'hidden') saveProgress(); };
  window.addEventListener('scroll', onScroll, { passive: true });
  document.addEventListener('visibilitychange', onHidden);
  window.addEventListener('leave-page', () => {
    saveProgress();
    window.removeEventListener('scroll', onScroll);
    document.removeEventListener('visibilitychange', onHidden);
  }, { once: true });

  // Boutons
  const toggle = async (field, btn, on, off) => {
    const value = !a[field];
    const patch = { [field]: value };
    if (field === 'is_starred') patch.starred_at = value ? new Date().toISOString() : null;
    const { error: err } = await supabase.from('articles').update(patch).eq('id', id);
    if (err) return toast(errorMessage(err), true);
    a[field] = value;
    btn.textContent = value ? on : off;
    btn.setAttribute('aria-pressed', value);
    if (field === 'is_starred') toast(value ? 'Ajouté aux favoris' : 'Retiré des favoris');
  };
  app.querySelector('#like').onclick = (e) => toggle('is_liked', e.currentTarget, '❤️', '🤍');
  app.querySelector('#star').onclick = (e) => toggle('is_starred', e.currentTarget, '⭐', '☆');
  app.querySelector('#back').onclick = () => {
    if (history.length > 1) history.back(); else location.hash = '#/';
  };
  app.querySelector('#share').onclick = async () => {
    const shareData = { title: a.title, url: a.url || location.href };
    try {
      if (navigator.share) await navigator.share(shareData);
      else {
        await navigator.clipboard.writeText(shareData.url);
        toast('Lien copié');
      }
      supabase.from('articles').update({ shared_count: (a.shared_count || 0) + 1 }).eq('id', id).then();
      a.shared_count = (a.shared_count || 0) + 1;
    } catch { /* partage annulé */ }
  };
  app.querySelector('#is-pub')?.addEventListener('click', async () => {
    try {
      await setCommercialLabel(id, true);
      toast('Noté : les articles de ce genre seront écartés');
      app.querySelector('#next').click();
    } catch (err) { toast(errorMessage(err), true); }
  });
  app.querySelector('#not-pub')?.addEventListener('click', async (e) => {
    try {
      await setCommercialLabel(id, false);
      e.currentTarget.closest('.notice').remove();
      toast('Noté : ce n’est pas de la pub');
    } catch (err) { toast(errorMessage(err), true); }
  });
  app.querySelector('#next').onclick = () => {
    const ids = JSON.parse(sessionStorage.getItem('mon-edition-list') || '[]');
    const next = ids[ids.indexOf(id) + 1];
    if (next) location.replace(`#/article/${next}`);
    else location.hash = '#/';
  };
}
