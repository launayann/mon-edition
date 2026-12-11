// Tests de la lecture des flux. Lancer avec : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser } from 'linkedom';
import {
  parseFeed, extractLinks, absolutizeHtml, discoverFeeds, htmlToText, readingMinutes, makeSummary,
} from '../supabase/functions/fetch-feeds/lib.js';

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/">
<channel>
  <title>Le Café pédagogique</title>
  <link>https://www.cafepedagogique.net/</link>
  <item>
    <title>L'IA en classe : premiers retours</title>
    <link>https://www.cafepedagogique.net/2026/12/10/ia-classe/</link>
    <guid isPermaLink="false">https://www.cafepedagogique.net/?p=123</guid>
    <pubDate>Wed, 10 Dec 2026 08:00:00 +0000</pubDate>
    <dc:creator><![CDATA[Jeanne Martin]]></dc:creator>
    <description><![CDATA[<p>Résumé court</p>]]></description>
    <content:encoded><![CDATA[<p>Texte complet avec <a href="https://eduscol.education.gouv.fr/ia">un lien</a> et <a href="/interne">un lien interne</a>.</p><img src="/img/photo.jpg">]]></content:encoded>
  </item>
  <item>
    <title>Podcast</title>
    <link>https://www.cafepedagogique.net/podcast</link>
    <enclosure url="https://cdn.example.org/cover.png" type="image/png" length="1"/>
  </item>
</channel></rss>`;

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Blog de Stéphane Bortzmeyer</title>
  <link href="https://www.bortzmeyer.org/" rel="alternate"/>
  <link href="https://www.bortzmeyer.org/feed-full.atom" rel="self"/>
  <author><name>Stéphane Bortzmeyer</name></author>
  <entry>
    <title>RFC 9999 : un exemple</title>
    <link href="https://www.bortzmeyer.org/9999.html"/>
    <id>https://www.bortzmeyer.org/9999.html</id>
    <updated>2026-12-09T10:00:00Z</updated>
    <content type="html">&lt;p&gt;Contenu &lt;a href="https://www.rfc-editor.org/rfc/rfc9999"&gt;RFC&lt;/a&gt;&lt;/p&gt;</content>
  </entry>
</feed>`;

const RDF = `<?xml version="1.0"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel rdf:about="https://exemple.fr/"><title>Exemple RDF</title><link>https://exemple.fr/</link></channel>
  <item rdf:about="https://exemple.fr/a1"><title>Article RDF</title><link>https://exemple.fr/a1</link><dc:date>2026-12-01T12:00:00Z</dc:date></item>
</rdf:RDF>`;

test('lit un flux RSS 2.0', () => {
  const feed = parseFeed(RSS, DOMParser);
  assert.equal(feed.title, 'Le Café pédagogique');
  assert.equal(feed.siteUrl, 'https://www.cafepedagogique.net/');
  assert.equal(feed.items.length, 2);
  const [a, b] = feed.items;
  assert.equal(a.title, "L'IA en classe : premiers retours");
  assert.equal(a.guid, 'https://www.cafepedagogique.net/?p=123');
  assert.equal(a.author, 'Jeanne Martin');
  assert.equal(a.published, '2026-12-10T08:00:00.000Z');
  assert.match(a.contentHtml, /Texte complet/);
  assert.equal(a.imageUrl, 'https://www.cafepedagogique.net/img/photo.jpg');
  assert.equal(b.guid, 'https://www.cafepedagogique.net/podcast');
  assert.equal(b.imageUrl, 'https://cdn.example.org/cover.png');
});

test('lit un flux Atom', () => {
  const feed = parseFeed(ATOM, DOMParser);
  assert.equal(feed.siteUrl, 'https://www.bortzmeyer.org/');
  assert.equal(feed.items.length, 1);
  const e = feed.items[0];
  assert.equal(e.url, 'https://www.bortzmeyer.org/9999.html');
  assert.equal(e.author, 'Stéphane Bortzmeyer');
  assert.equal(e.published, '2026-12-09T10:00:00.000Z');
  assert.match(e.contentHtml, /<a href="https:\/\/www.rfc-editor.org/);
});

test('lit un flux RSS 1.0 (RDF)', () => {
  const feed = parseFeed(RDF, DOMParser);
  assert.equal(feed.title, 'Exemple RDF');
  assert.equal(feed.items.length, 1);
  assert.equal(feed.items[0].url, 'https://exemple.fr/a1');
});

test('refuse une page qui n’est pas un flux', () => {
  assert.throws(() => parseFeed('<html><body>Bonjour</body></html>', DOMParser));
});

test('extrait les liens externes et ignore les liens internes et réseaux sociaux', () => {
  const html = '<a href="https://eduscol.education.gouv.fr/ia">a</a><a href="/interne">b</a><a href="https://twitter.com/x">c</a><a href="mailto:a@b.c">d</a>';
  const links = extractLinks(html, 'https://www.cafepedagogique.net/2026/x', DOMParser);
  assert.deepEqual(links, [{ url: 'https://eduscol.education.gouv.fr/ia', domain: 'eduscol.education.gouv.fr' }]);
});

test('rend absolues les adresses d’un article', () => {
  const out = absolutizeHtml('<p><img src="/a.jpg"><a href="b.html">x</a></p>', 'https://site.fr/blog/post', DOMParser);
  assert.match(out, /src="https:\/\/site.fr\/a.jpg"/);
  assert.match(out, /href="https:\/\/site.fr\/blog\/b.html"/);
});

test('découvre le flux annoncé dans une page', () => {
  const html = '<html><head><link rel="alternate" type="application/rss+xml" title="Flux" href="/feed/"></head></html>';
  assert.deepEqual(discoverFeeds(html, 'https://site.fr/', DOMParser), [{ url: 'https://site.fr/feed/', title: 'Flux' }]);
});

test('texte, résumé et temps de lecture', () => {
  const t = htmlToText('<p>Un   <b>deux</b></p><p>trois &amp; l&#8217;<em>IA</em></p>');
  assert.equal(t, 'Un deux trois & l’IA');
  assert.equal(readingMinutes('mot '.repeat(690)), 3);
  assert.equal(readingMinutes(''), 1);
  assert.ok(makeSummary('mot '.repeat(200), 50).endsWith('…'));
});

import { readFileSync } from 'node:fs';
test('lit le flux agrégé Veille RSS (source d’origine, catégorie, titres sur plusieurs lignes)', () => {
  const xml = readFileSync(new URL('./fixtures/veille-rss.xml', import.meta.url), 'utf8');
  const feed = parseFeed(xml, DOMParser);
  assert.equal(feed.title, 'Veille RSS');
  assert.equal(feed.items.length, 2);
  const [deal, edubase] = feed.items;
  assert.equal(deal.source, 'Numerama');
  assert.deepEqual(deal.categories, ['Numérique et sciences']);
  assert.ok(deal.title.startsWith('L’enceinte-réveil'));
  assert.ok(deal.url.startsWith('https://www.numerama.com/tech/'));
  assert.equal(deal.imageUrl, 'https://img.numerama.com/a.png');
  assert.equal(edubase.source, 'Édubase');
  assert.equal(edubase.imageUrl, null);
});
