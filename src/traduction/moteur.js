// Moteur de traduction anglais → français : celui de Firefox (projet Bergamot).
// Il tourne sur l'appareil, dans un « worker » (un fil séparé, pour ne pas
// bloquer l'écran). Rien n'est envoyé à un service de traduction.
// Les fichiers sont dans public/traduction/ ; le service worker de l'app les
// garde sur l'appareil après le premier téléchargement (voir vite.config.js).
import { fixThousands } from './nombres.js';

const DOSSIER = `${import.meta.env.BASE_URL}traduction/v1/`;
const PAIR = { from: 'en', to: 'fr' };
const IDLE_MS = 90_000; // au repos, on libère la mémoire du téléphone

let engine = null;   // promesse { call, stop }
let idleTimer = null;
let running = false;
const urgent = [];   // l'article ouvert
const normal = [];   // les titres des listes

async function loadFile(name) {
  const res = await fetch(`${DOSSIER}${name}.en-fr.gz.bin`);
  if (!res.ok) throw new Error(`Téléchargement du traducteur impossible (${res.status})`);
  return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

async function startEngine() {
  const files = Promise.all(['modele', 'lexique', 'vocabulaire'].map(loadFile));
  files.catch(() => {}); // l'erreur est traitée plus bas, au moment du await
  const worker = new Worker(`${DOSSIER}translator-worker.js`);
  const pending = new Map();
  let serial = 0;
  let dead = null;
  const stop = (error = new Error('Traducteur arrêté')) => {
    dead = error;
    worker.terminate();
    for (const p of pending.values()) p.reject(error);
    pending.clear();
  };
  worker.onmessage = ({ data }) => {
    const p = pending.get(data.id);
    pending.delete(data.id);
    if (data.error) p?.reject(new Error(data.error.message)); else p?.resolve(data.result);
  };
  worker.onerror = (e) => stop(new Error(e.message || 'Le traducteur a planté'));
  const call = (name, ...args) => new Promise((resolve, reject) => {
    if (dead) { reject(dead); return; }
    pending.set(++serial, { resolve, reject });
    worker.postMessage({ id: serial, name, args });
  });
  try {
    await call('initialize', {});
    const [model, shortlist, vocab] = await files;
    await call('loadTranslationModel', PAIR, { model, shortlist, vocabs: [vocab] });
  } catch (e) {
    stop(e);
    throw e;
  }
  return { call, stop };
}

function getEngine() {
  engine ??= startEngine().catch((e) => { engine = null; throw e; });
  return engine;
}

async function stopEngine() {
  const e = engine;
  engine = null;
  (await e?.catch(() => null))?.stop();
}

// Télécharge et démarre le traducteur (premier usage : environ 28 Mo).
export async function prepareEngine() {
  await getEngine();
  scheduleStop();
}

function scheduleStop() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (!running) stopEngine(); }, IDLE_MS);
}

async function run(texts, html) {
  const { call } = await getEngine();
  const out = await call('translate', { models: [PAIR], texts: texts.map((text) => ({ text, html })) });
  return out.map((r, i) => fixThousands(texts[i], r.target.text));
}

// Un texte qui fait planter le moteur ne doit pas bloquer les autres : on
// redémarre et on les reprend un par un. Résultat null = laissé en anglais.
async function runSafely({ texts, html }) {
  await getEngine(); // si le traducteur ne démarre pas, l'erreur remonte
  try {
    return await run(texts, html);
  } catch {
    await stopEngine();
  }
  const out = [];
  for (const text of texts) {
    try {
      out.push((await run([text], html))[0]);
    } catch {
      out.push(null);
      await stopEngine();
    }
  }
  return out;
}

async function pump() {
  if (running) return;
  running = true;
  clearTimeout(idleTimer);
  let job;
  while ((job = urgent.shift() || normal.shift())) {
    try { job.resolve(await runSafely(job)); } catch (e) { job.reject(e); }
  }
  running = false;
  scheduleStop();
}

// Traduit quelques textes. urgent = true passe devant les titres en attente.
export function translate(texts, { html = false, urgent: first = false } = {}) {
  return new Promise((resolve, reject) => {
    (first ? urgent : normal).push({ texts, html, resolve, reject });
    pump();
  });
}
