// Récupération du texte complet d'un article, faite par le téléphone :
// le robot télécharge la page (le navigateur ne peut pas le faire lui-même à
// cause des règles de sécurité des sites), puis l'app en extrait l'article
// avec Readability (le « mode lecture » de Firefox).
import { Readability } from '@mozilla/readability';
import { supabase, callRobot } from './supabase.js';
import { htmlToText, readingMinutes, extractLinks } from '../supabase/functions/fetch-feeds/lib.js';

// Renvoie le HTML de l'article complet, ou null si la page n'a pas pu être lue.
export async function fetchFullText(article) {
  try {
    const { html, url } = await callRobot({ action: 'page', id: article.id });
    const doc = new DOMParser().parseFromString(html, 'text/html');
    // Pour que les liens et images relatifs pointent vers le bon site
    const base = doc.createElement('base');
    base.href = url;
    doc.head.prepend(base);

    const og = doc.querySelector('meta[property="og:image"], meta[name="twitter:image"]')?.getAttribute('content');
    const result = new Readability(doc, { charThreshold: 300 }).parse();
    if (!result?.content) throw new Error('Texte introuvable');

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
    return result.content;
  } catch {
    await supabase.from('articles').update({ extract_status: 'failed' }).eq('id', article.id);
    saveLinks(article, article.content_html, article.url);
    return null;
  }
}

// Liens cités par l'article (pour les futures recommandations de sources).
export function saveLinks(article, html, baseUrl) {
  if (!html || !baseUrl) return;
  const links = extractLinks(html, baseUrl, DOMParser);
  if (!links.length) return;
  supabase.from('article_links').upsert(
    links.map((l) => ({ article_id: article.id, user_id: article.user_id, url: l.url, domain: l.domain })),
    { onConflict: 'article_id,url', ignoreDuplicates: true },
  ).then();
}
