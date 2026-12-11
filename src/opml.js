import { esc } from './util.js';

// Lit un fichier OPML (export de Capy Reader, Feedly, etc.).
// Les dossiers OPML (outline sans xmlUrl) deviennent des dossiers de l'app.
export function parseOpml(text) {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  if (doc.querySelector('parsererror')) throw new Error("Ce fichier n'est pas un OPML valide");
  const feeds = [];
  const walk = (node, folder) => {
    for (const o of node.children) {
      if (o.tagName.toLowerCase() !== 'outline') continue;
      const xmlUrl = o.getAttribute('xmlUrl');
      const title = o.getAttribute('title') || o.getAttribute('text') || xmlUrl;
      if (xmlUrl) {
        feeds.push({ feed_url: xmlUrl.trim(), title: title.trim(), site_url: o.getAttribute('htmlUrl') || null, folder: folder || 'Non classé' });
      } else {
        walk(o, title);
      }
    }
  };
  const body = doc.querySelector('body');
  if (body) walk(body, null);
  return feeds;
}

export function buildOpml(feeds) {
  const byFolder = new Map();
  for (const f of feeds) {
    if (!byFolder.has(f.folder)) byFolder.set(f.folder, []);
    byFolder.get(f.folder).push(f);
  }
  const outline = (f) =>
    `      <outline type="rss" text="${esc(f.title)}" title="${esc(f.title)}" xmlUrl="${esc(f.feed_url)}"${f.site_url ? ` htmlUrl="${esc(f.site_url)}"` : ''}/>`;
  const folders = [...byFolder.entries()].map(([name, list]) =>
    `    <outline text="${esc(name)}" title="${esc(name)}">\n${list.map(outline).join('\n')}\n    </outline>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head><title>Mon Édition – mes sources</title></head>
  <body>
${folders.join('\n')}
  </body>
</opml>
`;
}
