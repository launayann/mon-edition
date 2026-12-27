import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { detectLanguage, englishIds } from '../src/traduction/langue.js';
import { translatableBlocks } from '../src/traduction/blocs.js';
import { fixThousands } from '../src/traduction/nombres.js';

test('reconnaît l’anglais et le français', () => {
  assert.equal(detectLanguage('Sleep duration and all-cause mortality: a prospective study'), 'en');
  assert.equal(detectLanguage('Consommation d’alcool chez les adultes en France'), 'fr');
  assert.equal(detectLanguage('L’IA à l’école : le machine learning expliqué'), 'fr');
  assert.equal(detectLanguage('Alcohol consumption trends'), null);
  assert.equal(detectLanguage(''), null);
});

test('un titre ambigu suit la langue de sa source', () => {
  const ids = englishIds([
    { id: 1, feed_title: 'Appetite', title: 'The role of fibre in satiety' },
    { id: 2, feed_title: 'Appetite', title: 'Alcohol consumption trends' },
    { id: 3, feed_title: 'SPF', title: 'Le sommeil des adolescents' },
    { id: 4, feed_title: 'SPF', title: 'Alcool' },
  ]);
  assert.deepEqual([...ids], [1, 2]);
});

const blocks = (html) => {
  const { document } = parseHTML(`<html><body><div id="r">${html}</div></body></html>`);
  const root = document.getElementById('r');
  return { root, list: translatableBlocks(root).map((b) => b.innerHTML) };
};

test('découpe l’article en paragraphes sans casser les phrases', () => {
  const { list } = blocks('<h2>Methods</h2><p>We <b>asked</b> <code>npm</code> users.</p><ul><li>One item</li><li>Two items</li></ul>');
  assert.deepEqual(list, ['Methods', 'We <b>asked</b> <code>npm</code> users.', 'One item', 'Two items']);
});

test('laisse de côté images et code, et n’oublie pas le texte isolé', () => {
  const { root, list } = blocks('Loose text<p>Before <img src="a.png"> after</p><pre>const x = data</pre><p>12 %</p>');
  assert.deepEqual(list, ['Loose text', 'Before ', ' after']);
  assert.ok(root.querySelector('p img'));
});

test('écrit les milliers à la française sans toucher aux décimales', () => {
  assert.equal(fixThousands('1,204 adults (p = 0.001)', '1.204 adultes (p = 0,001)'), '1\u00a0204 adultes (p = 0,001)');
  assert.equal(fixThousands('2,345,678 people', '2.345.678 personnes'), '2\u00a0345\u00a0678 personnes');
  assert.equal(fixThousands('a ratio of 1.204', 'un ratio de 1,204'), 'un ratio de 1,204');
});
