// Fonctions "pures" partagées : lecture des flux RSS/Atom, nettoyage des liens,
// temps de lecture… Elles ne dépendent pas de Deno ni de Node : on leur passe
// le DOMParser à utiliser. Ça permet de les tester sur le PC avec `npm test`.

// Cherche les enfants directs d'un élément XML par nom (avec ou sans préfixe).
function children(el, ...names) {
  const wanted = names.map((n) => n.toLowerCase());
  return [...(el?.children || [])].filter((c) => {
    const tag = (c.tagName || '').toLowerCase();
    const local = tag.includes(':') ? tag.split(':').pop() : tag;
    return wanted.includes(tag) || wanted.includes(local);
  });
}
function child(el, ...names) {
  return children(el, ...names)[0] || null;
}
function text(el) {
  return (el?.textContent || '').trim();
}

// Transforme une date de flux en ISO, ou null si illisible.
export function toIsoDate(value) {
  if (!value) return null;
  const d = new Date(value.trim());
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// Résout une adresse relative par rapport à une base.
export function absoluteUrl(href, base) {
  if (!href) return null;
  try {
    return new URL(href.trim(), base || undefined).href;
  } catch {
    return null;
  }
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', laquo: '«', raquo: '»', hellip: '…', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç' };

// Texte brut d'un fragment HTML. Volontairement sans DOM : c'est beaucoup moins
// coûteux en calcul (l'offre gratuite de Supabase limite le temps de calcul).
export function htmlToText(html) {
  if (!html) return '';
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    // Un espace à la place des balises de bloc, pour que « </p><p> » ne colle pas deux mots.
    .replace(/<\/?(p|div|li|ul|ol|h[1-6]|tr|td|th|blockquote|section|article|figure|figcaption|br|hr|img)\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

// Durée de lecture en minutes (environ 230 mots par minute).
export function readingMinutes(plainText) {
  const words = plainText ? plainText.split(/\s+/).filter(Boolean).length : 0;
  return Math.max(1, Math.round(words / 230));
}

// Premier paragraphe court, pour l'aperçu dans la liste.
export function makeSummary(plainText, max = 280) {
  if (!plainText) return '';
  if (plainText.length <= max) return plainText;
  const cut = plainText.slice(0, max);
  return cut.slice(0, cut.lastIndexOf(' ')) + '…';
}

// Lit un flux RSS 2.0, RSS 1.0 (RDF) ou Atom.
export function parseFeed(xmlText, DOMParser, feedUrl = '') {
  const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
  const root = doc.documentElement;
  const rootTag = (root?.tagName || '').toLowerCase();

  if (rootTag === 'feed') return parseAtom(root, feedUrl);
  if (rootTag === 'rss' || rootTag.endsWith('rdf')) return parseRss(root, feedUrl);
  throw new Error("Ce n'est pas un flux RSS ou Atom reconnu");
}

function firstImageFrom(item, contentHtml, base) {
  // media:content / media:thumbnail / enclosure image
  for (const m of [...children(item, 'media:thumbnail'), ...children(item, 'media:content')]) {
    const url = m.getAttribute('url');
    const type = m.getAttribute('type') || m.getAttribute('medium') || 'image';
    if (url && /image/.test(type)) return absoluteUrl(url, base);
  }
  for (const g of children(item, 'media:group')) {
    const img = firstImageFrom(g, '', base);
    if (img) return img;
  }
  for (const e of children(item, 'enclosure')) {
    if ((e.getAttribute('type') || '').startsWith('image')) return absoluteUrl(e.getAttribute('url'), base);
  }
  const m = /<img[^>]+src=["']([^"']+)["']/i.exec(contentHtml || '');
  return m ? absoluteUrl(m[1], base) : null;
}

function parseRss(root, feedUrl) {
  const channel = child(root, 'channel') || root;
  const siteUrl = absoluteUrl(text(child(channel, 'link')), feedUrl) || null;
  // En RSS 1.0, les <item> sont frères du <channel>.
  const itemEls = [...children(channel, 'item'), ...(channel !== root ? children(root, 'item') : [])];

  const items = itemEls.map((item) => {
    const link = absoluteUrl(text(child(item, 'link')) || child(item, 'link')?.getAttribute('href'), siteUrl || feedUrl);
    const contentHtml = text(child(item, 'content:encoded')) || text(child(item, 'description'));
    const guid = text(child(item, 'guid')) || item.getAttribute('rdf:about') || link || text(child(item, 'title'));
    return {
      guid,
      url: link,
      title: text(child(item, 'title')) || '(Sans titre)',
      author: text(child(item, 'dc:creator')) || text(child(item, 'author')) || null,
      published: toIsoDate(text(child(item, 'pubDate')) || text(child(item, 'dc:date'))),
      contentHtml,
      imageUrl: firstImageFrom(item, contentHtml, link || siteUrl),
      // Flux agrégés (ex. Veille RSS) : <source> donne le vrai site d'origine.
      source: text(child(item, 'source')) || null,
      categories: children(item, 'category').map(text).filter(Boolean),
    };
  });
  return { title: text(child(channel, 'title')) || null, siteUrl, items };
}

function atomLink(el, rel = 'alternate') {
  const links = children(el, 'link');
  const found = links.find((l) => (l.getAttribute('rel') || 'alternate') === rel);
  return found?.getAttribute('href') || null;
}

function parseAtom(root, feedUrl) {
  const siteUrl = absoluteUrl(atomLink(root), feedUrl);
  const items = children(root, 'entry').map((entry) => {
    const url = absoluteUrl(atomLink(entry) || child(entry, 'link')?.getAttribute('href'), siteUrl || feedUrl);
    const contentEl = child(entry, 'content') || child(entry, 'summary');
    const contentHtml = text(contentEl);
    return {
      guid: text(child(entry, 'id')) || url,
      url,
      title: text(child(entry, 'title')) || '(Sans titre)',
      author: text(child(child(entry, 'author'), 'name')) || text(child(child(root, 'author'), 'name')) || null,
      published: toIsoDate(text(child(entry, 'published')) || text(child(entry, 'updated'))),
      contentHtml,
      imageUrl: firstImageFrom(entry, contentHtml, url || siteUrl),
    };
  });
  return { title: text(child(root, 'title')) || null, siteUrl, items };
}

// Domaines qu'on ne compte pas comme « sources citées » (réseaux sociaux, partage…).
const IGNORED_DOMAINS = [
  'twitter.com', 'x.com', 'facebook.com', 'linkedin.com', 'instagram.com', 'bsky.app',
  'mastodon.social', 'threads.net', 'pinterest.com', 'reddit.com', 'whatsapp.com',
  't.me', 'feedburner.com', 'google.com', 'gravatar.com', 'wordpress.com', 'wp.me',
  'doubleclick.net', 'amazon.fr', 'amazon.com', 'amzn.to',
];

export function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
}

// Liens externes cités dans un article (base de la future « découverte de sources »).
export function extractLinks(html, baseUrl, DOMParser) {
  if (!html) return [];
  const doc = new DOMParser().parseFromString(`<!doctype html><html><body>${html}</body></html>`, 'text/html');
  const ownDomain = domainOf(baseUrl);
  const seen = new Map();
  for (const a of doc.querySelectorAll('a[href]')) {
    const url = absoluteUrl(a.getAttribute('href'), baseUrl);
    if (!url || !/^https?:/.test(url)) continue;
    const domain = domainOf(url);
    if (!domain || domain === ownDomain) continue;
    if (IGNORED_DOMAINS.some((d) => domain === d || domain.endsWith('.' + d))) continue;
    if (!seen.has(url)) seen.set(url, { url: url.slice(0, 2000), domain });
  }
  return [...seen.values()].slice(0, 100);
}

// Rend absolues les adresses (images, liens) d'un fragment HTML.
export function absolutizeHtml(html, baseUrl, DOMParser) {
  if (!html || !baseUrl) return html;
  const doc = new DOMParser().parseFromString(`<!doctype html><html><body><div id="__root">${html}</div></body></html>`, 'text/html');
  const root = doc.getElementById('__root') || doc.body;
  for (const el of root.querySelectorAll('[href]')) {
    const abs = absoluteUrl(el.getAttribute('href'), baseUrl);
    if (abs) el.setAttribute('href', abs);
  }
  for (const el of root.querySelectorAll('[src]')) {
    const abs = absoluteUrl(el.getAttribute('src'), baseUrl);
    if (abs) el.setAttribute('src', abs);
  }
  for (const el of root.querySelectorAll('[srcset]')) el.removeAttribute('srcset');
  return root.innerHTML;
}

// Trouve les flux annoncés dans une page HTML (<link rel="alternate" …>).
export function discoverFeeds(html, pageUrl, DOMParser) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const found = [];
  for (const l of doc.querySelectorAll('link[rel~="alternate"]')) {
    const type = (l.getAttribute('type') || '').toLowerCase();
    if (!/rss|atom|xml/.test(type)) continue;
    const url = absoluteUrl(l.getAttribute('href'), pageUrl);
    if (url) found.push({ url, title: l.getAttribute('title') || null });
  }
  return found;
}

// Image principale annoncée par la page (og:image).
export function pageImage(html, pageUrl, DOMParser) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const meta = doc.querySelector('meta[property="og:image"], meta[name="twitter:image"]');
  return meta ? absoluteUrl(meta.getAttribute('content'), pageUrl) : null;
}
