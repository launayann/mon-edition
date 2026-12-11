// Filtre « publicité / contenu commercial ».
// 1. Des règles simples (titres « [Sponso] », adresses « /bons-plans/ »…).
// 2. Un apprentissage (classifieur bayésien naïf, comme les filtres anti-spam) :
//    il apprend des articles que vous signalez comme pub, de ceux que vous
//    déclarez « pas de la pub », et de ceux que vous lisez jusqu'au bout ou aimez.
// Tout est calculé sur le téléphone : gratuit, rien n'est envoyé ailleurs.

const PRICE = String.raw`\d[\d\s]*(?:[,.]\d+)?\s?€`;
const TITLE_RULES = [
  [/\[\s*(sponso|sponsoris|partenariat|publi|deal|bon plan|bons plans|promo|pr[ée]commande|publicit|offre)|#\s?sponso/i, 'Titre marqué comme contenu sponsorisé ou promotionnel'],
  // (?<!\p{L}) et (?!\p{L}) : « mot entier », y compris avec des lettres accentuées
  [/(?<!\p{L})(codes? promo|bons? plans?|meilleur prix|prix cass[ée]s?|en promo(tion)?|soldes|black friday|cyber monday|french days|prime day|vente flash|deal du jour|offre exclusive|à prix r[ée]duit|pr[ée]command(er|ez))(?!\p{L})/iu, 'Vocabulaire promotionnel dans le titre'],
  [new RegExp(String.raw`au lieu de \d|(moins de|passe à|passe sous|sous les|seulement|dès|à partir de)\s+${PRICE}|${PRICE}\s*(de réduction|de remise|d'économie|\/\s?mois)|perd \d+\s?% de son prix`, 'iu'), 'Prix ou réduction dans le titre'],
];
const TEXT_RULES = [
  [/(article|contenu|publication)[^.]{0,30}(sponsoris[ée]|en (partenariat|collaboration) avec)|publi-?r[ée]dactionnel|publireportage/iu, 'Article réalisé en partenariat avec une marque'],
];
const URL_RULES = [
  [/\/(bons?-plans?|guides?-(d-)?achats?|deals?|promos?|codes?-promo|black-friday|soldes|shopping|comparatifs?-prix)(\/|-|$)/i, 'Rubrique commerciale du site (adresse)'],
];

// Règles fixes : renvoie la raison si l'article est commercial, sinon null.
export function ruleReason(a) {
  const title = a.title || '';
  for (const [re, why] of TITLE_RULES) if (re.test(title)) return why;
  const text = `${title} ${a.summary || ''}`;
  for (const [re, why] of TEXT_RULES) if (re.test(text)) return why;
  let path = '';
  try { path = new URL(a.url).pathname; } catch { /* pas d'adresse */ }
  for (const [re, why] of URL_RULES) if (re.test(path)) return why;
  return null;
}

const STOP = new Set(('les des une dans pour par sur avec est sont aux du au le la un et en de que qui ce cette ces son ses leur leurs pas plus mais ou ont été elle il ils elles nous vous on se sa ne y a à d l qu c s n'
  + ' the and for with you your are this that from has have was will not').split(' '));

// Mots-clés d'un article : mots du titre et du résumé, site, rubrique de l'adresse, source.
export function tokenize(a) {
  const words = `${a.title || ''} ${a.summary || ''}`
    .toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9€%]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));
  const tokens = new Set(words);
  try {
    const u = new URL(a.url);
    tokens.add('site:' + u.hostname.replace(/^www\./, ''));
    const first = u.pathname.split('/').filter(Boolean)[0];
    if (first && !/^\d+$/.test(first)) tokens.add('rubrique:' + first.toLowerCase());
  } catch { /* pas d'adresse */ }
  if (a.feed_title) tokens.add('source:' + a.feed_title.toLowerCase());
  return [...tokens];
}

// Exemples d'apprentissage : commercial_label (true/false) choisi par l'utilisateur,
// ou, à défaut, articles aimés / favoris / bien lus = « pas de la pub ».
export function isPositive(a) { return a.commercial_label === true; }
export function isNegative(a) {
  return a.commercial_label === false
    || (a.commercial_label == null && (a.is_liked || a.is_starred || (a.read_progress || 0) >= 0.6));
}

export const MIN_EXAMPLES = 5; // exemples de chaque sorte avant que l'apprentissage s'active

export function train(examples) {
  const model = { pos: new Map(), neg: new Map(), nPos: 0, nNeg: 0 };
  for (const a of examples) {
    const target = isPositive(a) ? 'pos' : isNegative(a) ? 'neg' : null;
    if (!target) continue;
    if (target === 'pos') model.nPos++; else model.nNeg++;
    for (const t of tokenize(a)) model[target].set(t, (model[target].get(t) || 0) + 1);
  }
  return model;
}

// Probabilité (0 à 1) que l'article soit commercial selon ce qui a été appris,
// ou null si l'apprentissage n'a pas encore assez d'exemples.
export function probability(model, a) {
  if (!model || model.nPos < MIN_EXAMPLES || model.nNeg < MIN_EXAMPLES) return null;
  // Bayes naïf « par document » (présence des mots), lissage de Laplace,
  // a priori neutre (50/50) pour ne pas pencher vers la classe la plus fournie.
  let logOdds = 0;
  for (const t of tokenize(a)) {
    const p = (model.pos.get(t) || 0), n = (model.neg.get(t) || 0);
    if (p + n === 0) continue; // mot jamais vu : n'apprend rien
    logOdds += Math.log((p + 1) / (model.nPos + 2)) - Math.log((n + 1) / (model.nNeg + 2));
  }
  return 1 / (1 + Math.exp(-logOdds));
}

export const THRESHOLD = 0.9;

// Verdict pour un article : { commercial, reason }.
export function classify(a, model) {
  if (a.commercial_label === true) return { commercial: true, reason: 'Vous l’avez signalé comme publicité' };
  if (a.commercial_label === false) return { commercial: false, reason: null };
  const rule = ruleReason(a);
  if (rule) return { commercial: true, reason: rule };
  const p = probability(model, a);
  if (p != null && p >= THRESHOLD) {
    return { commercial: true, reason: `Ressemble aux articles que vous avez signalés comme pub (${Math.round(p * 100)} %)` };
  }
  return { commercial: false, reason: null };
}
