// Robot de relève de Mon Édition (fonction Supabase, Deno).
//
// L'offre gratuite de Supabase limite chaque appel à 2 secondes de calcul.
// Le robot travaille donc par petits lots, et le gros du travail (le texte
// complet des articles) est fait par le téléphone.
//
// Usages :
//  - { action: "refresh" } : relève un lot de flux « en retard » et renvoie
//    combien il en reste. Appelé toutes les 2 min par pg_cron (en-tête
//    x-cron-secret) quand des flux sont en retard, ou en boucle par l'app
//    (bouton « Actualiser »).
//  - { action: "page", id } : télécharge la page d'un article de l'utilisateur
//    et la renvoie telle quelle ; l'app en extrait le texte (Readability).
//  - { action: "discover", url } : trouve le flux RSS d'un site.

import { createClient } from 'npm:@supabase/supabase-js@2';
import { DOMParser } from 'npm:linkedom@0.18';
import {
  parseFeed, htmlToText, readingMinutes, makeSummary, discoverFeeds,
} from './lib.js';

const USER_AGENT = 'Mozilla/5.0 (compatible; MonEdition/1.0; lecteur RSS personnel)';
const FEED_TIMEOUT_MS = 15_000;
const MAX_ITEMS_PER_FEED = 30;
const FEEDS_PER_CALL = 5;            // petit lot : reste sous la limite de calcul
const REFRESH_EVERY_MIN = 25;        // un flux est « en retard » après 25 min
const FULL_TEXT_THRESHOLD = 1500;    // au-delà, le flux contient déjà l'article entier
const MAX_PAGE_BYTES = 3_000_000;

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
      const plain = htmlToText(it.contentHtml);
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
        content_html: it.contentHtml || null,
        image_url: it.imageUrl,
        reading_minutes: readingMinutes(plain),
        // Si le flux donne déjà tout le texte, pas besoin d'aller chercher la page
        // (sinon, l'app la récupère à l'ouverture de l'article).
        extract_status: hasFullText || !it.url ? 'feed' : 'pending',
        // Première relève : les vieux articles sont marqués lus pour ne pas tout inonder.
        is_read: firstFetch && new Date(published).getTime() < weekAgo,
      };
    });

    if (rows.length) {
      const { data, error } = await admin
        .from('articles')
        .upsert(rows, { onConflict: 'feed_id,guid', ignoreDuplicates: true })
        .select('id');
      if (error) throw error;
      stats.newArticles += data?.length || 0;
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

async function refresh(userId: string | null) {
  const stats = { feedsOk: 0, feedsFailed: 0, newArticles: 0, remaining: 0 };
  const due = new Date(Date.now() - REFRESH_EVERY_MIN * 60_000).toISOString();

  let q = admin.from('feeds')
    .select('id, user_id, title, feed_url, site_url, etag, last_modified, last_success_at, last_fetched_at, error_count')
    .or(`last_fetched_at.is.null,last_fetched_at.lt.${due}`)
    .order('last_fetched_at', { ascending: true, nullsFirst: true })
    .limit(300);
  if (userId) q = q.eq('user_id', userId);
  const { data, error } = await q;
  if (error) throw error;

  // Une source en erreur depuis longtemps n'est retentée qu'une fois toutes les 6 h.
  const sixHoursAgo = Date.now() - 6 * 3600_000;
  const late = ((data || []) as (Feed & { last_fetched_at: string | null })[]).filter((f) =>
    f.error_count < 5 || !f.last_fetched_at || new Date(f.last_fetched_at).getTime() < sixHoursAgo);

  const batch = late.slice(0, FEEDS_PER_CALL);
  stats.remaining = late.length - batch.length;
  await Promise.all(batch.map((f) => refreshFeed(f, stats)));
  return stats;
}

// ---------- Télécharger la page d'un article (pour l'app) ----------
function isPublicHttpUrl(raw: string) {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (!/^https?:$/.test(u.protocol)) return false;
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || !h.includes('.')) return false;
  if (/^[\d.]+$/.test(h) || h.includes(':')) return false; // pas d'adresse IP brute
  return true;
}

async function getPage(userId: string, id: number) {
  const { data: art } = await admin.from('articles').select('url').eq('id', id).eq('user_id', userId).single();
  if (!art?.url || !isPublicHttpUrl(art.url)) throw new Error('Adresse non prise en charge');
  const res = await fetchWithTimeout(art.url, { headers: { Accept: 'text/html' } }, 12_000);
  if (!res.ok) throw new Error(`Le site répond ${res.status}`);
  if (!(res.headers.get('content-type') || '').includes('html')) throw new Error('Pas une page web');
  const html = await res.text();
  if (html.length > MAX_PAGE_BYTES) throw new Error('Page trop lourde');
  return { html, url: res.url || art.url };
}

// ---------- Trouver le flux d'un site ----------
async function discover(url: string) {
  if (!isPublicHttpUrl(url)) throw new Error('Adresse non valide');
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
    if (body.action === 'page') {
      if (!userId) return json({ error: 'Non autorisé' }, 401);
      return json(await getPage(userId, Number(body.id)));
    }
    if (body.action === 'discover') {
      if (!userId) return json({ error: 'Non autorisé' }, 401);
      return json({ feeds: await discover(String(body.url || '')) });
    }
    return json(await refresh(userId));
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
