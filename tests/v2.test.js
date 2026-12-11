// Tests du filtre pub et du calcul des éditions. Lancer avec : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruleReason, classify, train, probability, tokenize, MIN_EXAMPLES } from '../src/classifier.js';
import { editionWindow, editionTitle, folderAffinity } from '../src/edition.js';

test('règles : repère les contenus commerciaux évidents', () => {
  assert.ok(ruleReason({ title: '[Sponso] Le meilleur VPN de 2026' }));
  assert.ok(ruleReason({ title: '[Deal du jour] Une tablette à petit prix' }));
  assert.ok(ruleReason({ title: 'Black Friday : les offres à ne pas rater' }));
  assert.ok(ruleReason({ title: 'Un test', summary: 'Cet article a été écrit en partenariat avec Acme.' }));
  assert.ok(ruleReason({ title: 'Une souris', url: 'https://www.numerama.com/bons-plans/12345-souris.html' }));
  assert.ok(ruleReason({ title: 'Le casque à 79 € au lieu de 129 €' }));
  assert.ok(ruleReason({ title: 'Une souris gamer à prix cassé' }));
  // Titres réels relevés dans les sources de l'utilisateur
  assert.ok(ruleReason({ title: 'FRITZ!Box 4690 - Le routeur qui donne des ailes à votre box #sponso' }));
  assert.ok(ruleReason({ title: 'realme 16 5G : ce smartphone bien équipé à moins de 255 € sur AliExpress' }));
  assert.ok(ruleReason({ title: 'Dix appareils à protéger ? Avast Premium Security passe à 39,99 € la première année' }));
  assert.ok(ruleReason({ title: 'Avec 350 € de réduction, ce PC portable gamer Lenovo' }));
  assert.ok(ruleReason({ title: 'Fibre Sosh à 24,99 €/mois : que comprend réellement cette offre ?' }));
  assert.ok(ruleReason({ title: 'Pourquoi affronter le froid quand ce chauffage perd 29 % de son prix ?' }));
  assert.ok(ruleReason({ title: 'God of War : voilà où précommander la prochaine exclusivité PS5' }));
  assert.ok(ruleReason({ title: 'Vérifier une voiture', summary: 'Cet article a été réalisé en collaboration avec Zoomcar. Entre les annonces…' }));
  assert.ok(ruleReason({ title: 'Ce clavier est à prix réduit' }));
});

test('règles : ne touche pas aux articles ordinaires', () => {
  for (const title of [
    "L'IA en primaire, la grande oubliée ?",
    'Réforme du collège : ce qui change à la rentrée',
    'Le chômage baisse de 2 % au troisième trimestre',
    'Promotion de la lecture : un plan national',
    'Les soldats de la paix',
    'Un plan pour les bons élèves',
    'Le budget de l’Éducation nationale passe à 64 milliards d’euros',
  ]) {
    assert.equal(ruleReason({ title, url: 'https://www.cafepedagogique.net/2026/12/11/article/' }), null, title);
  }
  // Partenariats institutionnels : pas de la pub
  for (const summary of [
    'Conçu en collaboration avec l’atelier Canopé 74, ce podcast propose un accompagnement.',
    'Les LUDOVIALES reviendront pour une quatrième édition, en partenariat avec le réseau mlfmonde.',
  ]) {
    assert.equal(ruleReason({ title: 'Un projet éducatif', summary }), null, summary);
  }
});

test('mots-clés : titre, résumé, site, rubrique, source', () => {
  const t = tokenize({ title: 'Écrans et élèves', summary: 'Une étude', url: 'https://www.exemple.fr/tests/123', feed_title: 'Numerama' });
  assert.ok(t.includes('ecrans'));
  assert.ok(t.includes('eleves'));
  assert.ok(t.includes('site:exemple.fr'));
  assert.ok(t.includes('rubrique:tests'));
  assert.ok(t.includes('source:numerama'));
});

test("apprentissage : n'agit qu'avec assez d'exemples, puis reconnaît les articles semblables", () => {
  const pub = (i) => ({ title: `Test du smartphone Pixel ${i} : notre avis sur cet appareil`, url: `https://tech.fr/tests/${i}`, commercial_label: true });
  const ok = (i) => ({ title: `Enseignants et intelligence artificielle : retour d'expérience ${i}`, url: `https://edu.fr/article/${i}`, is_liked: true });
  const small = train([pub(1), ok(1)]);
  assert.equal(probability(small, pub(9)), null);

  const model = train([...Array(MIN_EXAMPLES)].flatMap((_, i) => [pub(i), ok(i)]));
  assert.ok(probability(model, { title: 'Test du smartphone Pixel 11 : notre avis', url: 'https://tech.fr/tests/99' }) > 0.9);
  assert.ok(probability(model, { title: "L'intelligence artificielle chez les enseignants", url: 'https://edu.fr/article/99' }) < 0.1);
  assert.equal(classify({ title: 'Test du smartphone Pixel 12 : notre avis', url: 'https://tech.fr/tests/100' }, model).commercial, true);
});

test("le choix de l'utilisateur l'emporte toujours", () => {
  assert.equal(classify({ title: '[Sponso] Un outil utile', commercial_label: false }, null).commercial, false);
  assert.equal(classify({ title: 'Article ordinaire', commercial_label: true }, null).commercial, true);
});

test('éditions : fenêtres du matin et du soir', () => {
  const at = (s) => new Date(s);
  // Jeudi 11 décembre 2026, 10 h : la dernière édition est celle du matin (hier 18 h → aujourd'hui 7 h)
  let w = editionWindow(at('2026-12-11T10:00:00'), 0);
  assert.equal(w.kind, 'matin');
  assert.equal(w.start.getTime(), at('2026-12-10T18:00:00').getTime());
  assert.equal(w.end.getTime(), at('2026-12-11T07:00:00').getTime());
  assert.equal(w.nextAt.getTime(), at('2026-12-11T18:00:00').getTime());
  assert.equal(editionTitle(w).title, 'Édition du matin');

  // La précédente : celle du soir de la veille
  w = editionWindow(at('2026-12-11T10:00:00'), 1);
  assert.equal(w.kind, 'soir');
  assert.equal(w.start.getTime(), at('2026-12-10T07:00:00').getTime());

  // En préparation : depuis 7 h, bouclage à 18 h
  w = editionWindow(at('2026-12-11T10:00:00'), -1);
  assert.ok(w.inProgress);
  assert.equal(w.kind, 'soir');
  assert.equal(w.closesAt.getTime(), at('2026-12-11T18:00:00').getTime());

  // À 21 h : la dernière édition est celle du soir (7 h → 18 h)
  w = editionWindow(at('2026-12-11T21:00:00'), 0, { morning: 6, evening: 19 });
  assert.equal(w.kind, 'soir');
  assert.equal(w.start.getTime(), at('2026-12-11T06:00:00').getTime());
  assert.equal(w.end.getTime(), at('2026-12-11T19:00:00').getTime());
});

test('rubriques : les plus lues d’abord', () => {
  const folders = new Map([[1, 'IA'], [2, 'Éducation']]);
  const s = folderAffinity([
    { feed_id: 1, read_progress: 0.2 },
    { feed_id: 2, read_progress: 1, is_liked: true },
  ], folders);
  assert.ok(s.get('Éducation') > s.get('IA'));
});
