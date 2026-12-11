// Robot de relève de Mon Édition (fonction Supabase, Deno).
//
// Deux usages :
//  - { action: "refresh" } : relève les flux, enregistre les nouveaux articles,
//    puis récupère le texte complet des articles (mode lecture).
//    Appelé toutes les 30 min par pg_cron (en-tête x-cron-secret),
//    ou depuis l'app par l'utilisateur connecté (bouton « Actualiser »).
//  - { action: "discover", url } : trouve le flux RSS d'un site.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { DOMParser } from 'npm:linkedom@0.18';
import { Readability } from 'npm:@mozilla/readability@0.6';
import {
  parseFeed, htmlToText, readingMinutes, makeSummary, extractLinks,
  absolutizeHtml, discoverFeeds, pageImage,
} from './lib.js';

const USER_AGENT = 'MonEdition/1.0 (lecteur RSS personnel)';
const TIME_BUDGET_MS = 110_000;      // on s'arrête avant la limite de la plateforme
const FEED_TIMEOUT_MS = 15_000;
const MAX_ITEMS_PER_FEED = 30;
const MAX_EXTRACTIONS = 40;          // textes complets récupérés par passage
const FULL_TEXT_THRESHOLD = 1500;    // au-delà, le flux contient déjà l'article entier

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function secretKey(): string {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (keys) {
    try { return JSON.parse(keys)['default']; } catch { /* clé historique ci-dessous */ }
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
}

const admin = createClient(Deno.env.get('SUPABASE_URL')!, secretKey(), {
  auth: { persistSession: false, autoRefreshToken: false },
});

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = FEED_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, {
      ...init,
      signal: ctrl.signal,
      redirect: 'follow',
      headers: { 'User-Agent': USER_AGENT, ...(init.headers || {}) },
    });
  } finally {
    clearTimeout(timer);
  }
}

// Exécute des tâches avec au plus `limit` en parallèle.
async function pool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>, deadline: number) {
  let i = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length && Date.now() < deadline) {
      const item = items[i++];
      try { await worker(item); } catch (e) { console.error(e); }
    }
  });
  await Promise.all(runners);
}

// ---------- Relève d'un flux ----------
type Feed = {
  id: number; user_id: string; title: string; feed_url: string; site_url: string | null;
  etag: string | null; last_modified: string | null; last_success_at: string | null; error_count: number;
};

async function refreshFeed(feed: Feed, stats: Record<string, number>) {
  const now = new Date().toISOString();
  try {
    const headers: Record<string, string> = {
      Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
    };
    if (feed.etag) headers['If-None-Match'] = feed.etag;
    if (feed.last_modified) headers['If-Modified-Since'] = feed.last_modified;

    const res = await fetchWithTimeout(feed.feed_url, { headers });
    if (res.status === 304) {
      await admin.from('feeds').update({ last_fetched_at: now, last_success_at: now, last_error: null, error_count: 0 }).eq('id', feed.id);
      return;
    }
    if (!res.ok) throw new Error(`Le site répond ${res.status}`);

    const parsed = parseFeed(await res.text(), DOMParser, feed.feed_url);
    const firstFetch = !feed.last_success_at;
    const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;

    const rows = parsed.items.slice(0, MAX_ITEMS_PER_FEED).filter((it) => it.guid).map((it) => {
      const plain = htmlToText(it.contentHtml, DOMParser);
      const published = it.published || now;
      const hasFullText = plain.length >= FULL_TEXT_THRESHOLD;
      return {
        user_id: feed.user_id,
        feed_id: feed.id,
        feed_title: it.source || feed.title,
        guid: it.guid.slice(0, 1000),
        url: it.url,
        title: it.title.slice(0, 500),
        author: it.author,
        published_at: published,
        summary: makeSummary(plain),
        content_html: it.contentHtml ? absolutizeHtml(it.contentHtml, it.url || feed.site_url, DOMParser) : null,
        image_url: it.imageUrl,
        reading_minutes: readingMinutes(plain),
        // Si le flux donne déjà tout le texte, pas besoin d'aller chercher la page.
        extract_status: hasFullText || !it.url ? 'feed' : 'pending',
        // Première relève : les vieux articles sont marqués lus pour ne pas tout inonder.
        is_read: firstFetch && new Date(published).getTime() < weekAgo,
      };
    });

    if (rows.length) {
      const { data, error } = await admin
        .from('articles')
        .upsert(rows, { onConflict: 'feed_id,guid', ignoreDuplicates: true })
        .select('id, url, content_html, extract_status, user_id');
      if (error) throw error;
      stats.newArticles += data?.length || 0;
      // Liens cités, pour les articles dont le flux contient déjà le texte complet
      for (const a of data || []) {
        if (a.extract_status === 'feed') await saveLinks(a.id, a.user_id, a.content_html, a.url);
      }
    }

    await admin.from('feeds').update({
      last_fetched_at: now, last_success_at: now, last_error: null, error_count: 0,
      etag: res.headers.get('etag'), last_modified: res.headers.get('last-modified'),
      site_url: feed.site_url || parsed.siteUrl,
    }).eq('id', feed.id);
    stats.feedsOk++;
  } catch (e) {
    const msg = e instanceof Error ? (e.name === 'AbortError' ? 'Délai dépassé' : e.message) : String(e);
    await admin.from('feeds').update({
      last_fetched_at: now, last_error: msg.slice(0, 300), error_count: (feed.error_count || 0) + 1,
    }).eq('id', feed.id);
    stats.feedsFailed++;
  }
}

async function saveLinks(articleId: number, userId: string, html: string | null, baseUrl: string | null) {
  if (!html || !baseUrl) return;
  const links = extractLinks(html, baseUrl, DOMParser);
  if (!links.length) return;
  await admin.from('article_links').upsert(
    links.map((l) => ({ article_id: articleId, user_id: userId, url: l.url, domain: l.domain })),
    { onConflict: 'article_id,url', ignoreDuplicates: true },
  );
}

// ---------- Texte complet (mode lecture) ----------
type PendingArticle = { id: number; user_id: string; url: string; image_url: string | null; content_html: string | null };

async function extractArticle(a: PendingArticle, stats: Record<string, number>) {
  try {
    const res = await fetchWithTimeout(a.url, { headers: { Accept: 'text/html' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = res.headers.get('content-type') || '';
    if (!type.includes('html')) throw new Error('Pas une page HTML');
    const html = await res.text();
    const pageUrl = res.url || a.url;

    const doc = new DOMParser().parseFromString(html, 'text/html');
    const article = new Readability(doc as unknown as Document, { charThreshold: 300 }).parse();
    if (!article?.content) throw new Error('Texte introuvable');

    const full = absolutizeHtml(article.content, pageUrl, DOMParser);
    const plain = htmlToText(full, DOMParser);
    await admin.from('articles').update({
      full_html: full,
      extract_status: 'done',
      reading_minutes: readingMinutes(plain),
      image_url: a.image_url || pageImage(html, pageUrl, DOMParser),
      summary: makeSummary(plain),
    }).eq('id', a.id);
    await saveLinks(a.id, a.user_id, full, pageUrl);
    stats.extracted++;
  } catch (_e) {
    // On garde le contenu du flux : l'article reste lisible, en version courte.
    await admin.from('articles').update({ extract_status: 'failed' }).eq('id', a.id);
    await saveLinks(a.id, a.user_id, a.content_html, a.url);
  }
}

async function refresh(userId: string | null) {
  const deadline = Date.now() + TIME_BUDGET_MS;
  const stats = { feedsOk: 0, feedsFailed: 0, newArticles: 0, extracted: 0 };

  let q = admin.from('feeds')
    .select('id, user_id, title, feed_url, site_url, etag, last_modified, last_success_at, error_count')
    .order('last_fetched_at', { ascending: true, nullsFirst: true })
    .limit(300);
  if (userId) q = q.eq('user_id', userId);
  const { data: feeds, error } = await q;
  if (error) throw error;

  // Une source en erreur depuis longtemps n'est retentée qu'une fois sur 6 environ.
  const toFetch = (feeds || []).filter((f) => f.error_count < 5 || Math.random() < 0.17);
  await pool(toFetch as Feed[], 8, (f) => refreshFeed(f, stats), deadline - 20_000);

  let pq = admin.from('articles')
    .select('id, user_id, url, image_url, content_html')
    .eq('extract_status', 'pending')
    .order('published_at', { ascending: false })
    .limit(MAX_EXTRACTIONS);
  if (userId) pq = pq.eq('user_id', userId);
  const { data: pending } = await pq;
  await pool((pending || []) as PendingArticle[], 6, (a) => extractArticle(a, stats), deadline);

  return stats;
}

// ---------- Trouver le flux d'un site ----------
async function discover(url: string) {
  const res = await fetchWithTimeout(url);
  if (!res.ok) throw new Error(`Le site répond ${res.status}`);
  const body = await res.text();
  const finalUrl = res.url || url;

  try {
    const feed = parseFeed(body, DOMParser, finalUrl);
    return [{ url: finalUrl, title: feed.title }];
  } catch { /* ce n'est pas un flux : on cherche dans la page */ }

  const found = discoverFeeds(body, finalUrl, DOMParser);
  if (found.length) return found;

  for (const path of ['/feed/', '/rss.xml', '/index.xml', '/feed.xml', '/atom.xml', '/rss']) {
    const candidate = new URL(path, finalUrl).href;
    try {
      const r = await fetchWithTimeout(candidate, {}, 8000);
      if (!r.ok) continue;
      const feed = parseFeed(await r.text(), DOMParser, candidate);
      return [{ url: candidate, title: feed.title }];
    } catch { /* suivant */ }
  }
  return [];
}

// ---------- Point d'entrée ----------
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  // Qui appelle ? Le planificateur (secret partagé) ou l'utilisateur connecté.
  // Le secret du planificateur est rangé dans Supabase Vault ; la base le vérifie.
  let userId: string | null = null;
  const given = req.headers.get('x-cron-secret');
  let isCron = false;
  if (given) {
    const { data } = await admin.rpc('check_cron_secret', { given });
    isCron = data === true;
  }
  if (!isCron) {
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data } = token ? await admin.auth.getUser(token) : { data: { user: null } };
    if (!data.user) return json({ error: 'Non autorisé' }, 401);
    userId = data.user.id;
  }

  try {
    const body = await req.json().catch(() => ({}));
    if (body.action === 'discover') {
      if (!userId) return json({ error: 'Non autorisé' }, 401);
      return json({ feeds: await discover(String(body.url || '')) });
    }
    return json(await refresh(userId));
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
