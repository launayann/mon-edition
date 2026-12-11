// Récupération du texte complet d'un article, faite par le téléphone :
// le robot télécharge la page (le navigateur ne peut pas le faire lui-même à
// cause des règles de sécurité des sites), puis l'app en extrait l'article
// avec Readability (le « mode lecture » de Firefox).
import { Readability } from '@mozilla/readability';
import { supabase, callRobot } from './supabase.js';
import { htmlToText, readingMinutes, extractLinks } from '../supabase/functions/fetch-feeds/lib.js';

const TIMEOUT_MS = 25_000;
const inFlight = new Map(); // id → promesse, pour ne pas télécharger deux fois la même page

class Temporary extends Error {}

function withTimeout(promise) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Temporary('Délai dépassé')), TIMEOUT_MS)),
  ]);
}

// Renvoie { html } si le texte complet a été récupéré, sinon { error, retry }.
// retry = true quand l'échec est passager (réseau, délai) : on pourra réessayer.
export function fetchFullText(article) {
  if (!inFlight.has(article.id)) {
    const p = doFetch(article).finally(() => setTimeout(() => inFlight.delete(article.id), 1000));
    inFlight.set(article.id, p);
  }
  return inFlight.get(article.id);
}

async function doFetch(article) {
  try {
    let page;
    try {
      page = await withTimeout(callRobot({ action: 'page', id: article.id }));
    } catch (e) {
      // Pas de réponse du robot (réseau, délai) : échec passager.
      if (e instanceof Temporary || e?.name === 'FunctionsFetchError' || e?.name === 'FunctionsRelayError') throw new Temporary(e.message);
      throw e;
    }
    const { html, url } = page;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    // Pour que les liens et images relatifs pointent vers le bon site
    const base = doc.createElement('base');
    base.href = url;
    doc.head.prepend(base);

    const og = doc.querySelector('meta[property="og:image"], meta[name="twitter:image"]')?.getAttribute('content');
    const result = new Readability(doc, { charThreshold: 300 }).parse();
    if (!result?.content) throw new Error('Texte introuvable dans la page');

    const plain = htmlToText(result.content);
    const patch = {
      full_html: result.content,
      extract_status: 'done',
      reading_minutes: readingMinutes(plain),
    };
    if (!article.image_url && og) {
      try { patch.image_url = new URL(og, url).href; } catch { /* image ignorée */ }
    }
    await supabase.from('articles').update(patch).eq('id', article.id);
    saveLinks(article, result.content, url);
    return { html: result.content };
  } catch (e) {
    const retry = e instanceof Temporary;
    if (!retry) {
      await supabase.from('articles').update({ extract_status: 'failed' }).eq('id', article.id);
      if (article.content_html) saveLinks(article, article.content_html, article.url);
    }
    return { error: e?.message || String(e), retry };
  }
}

// Prépare en arrière-plan le texte complet des articles de la liste,
// pour qu'ils s'ouvrent tout de suite (2 à la fois, les premiers d'abord).
export function prefetchFullText(articles, max = 10) {
  const todo = articles.filter((a) => a.extract_status === 'pending' && a.url && !a.is_read).slice(0, max);
  let i = 0;
  const worker = async () => {
    while (i < todo.length) {
      const a = todo[i++];
      const r = await fetchFullText(a);
      if (r.html) a.extract_status = 'done';
      if (r.retry) return; // réseau indisponible : on arrête là
    }
  };
  worker();
  worker();
}

// Liens cités par l'article (pour les futures recommandations de sources).
export function saveLinks(article, html, baseUrl) {
  if (!html || !baseUrl || !article.user_id) return;
  const links = extractLinks(html, baseUrl, DOMParser);
  if (!links.length) return;
  supabase.from('article_links').upsert(
    links.map((l) => ({ article_id: article.id, user_id: article.user_id, url: l.url, domain: l.domain })),
    { onConflict: 'article_id,url', ignoreDuplicates: true },
  ).then();
}
