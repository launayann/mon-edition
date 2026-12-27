// Reconnaît si un texte est en anglais ou en français, en comptant les petits
// mots très courants de chaque langue. Fonctions pures, testées par `npm test`.
// Les mots qui existent dans les deux langues (« on », « a », « or »…) sont absents.
const EN = new Set(('the of and in to for with from by is are was were be been this that these those between among '
  + 'their its it we our you your not has have had can how what why when who which during after before through '
  + 'using than more into about at as they will should does new study effects association associations').split(' '));
const FR = new Set(('le la les un une des du de et en au aux pour avec dans par sur est sont été être ce cette ces entre '
  + 'leur leurs nous vous votre vos notre nos ne pas qui que quoi dont où plus chez sans sous après avant pendant '
  + 'comment pourquoi quand selon vers il elle ils elles une étude effets').split(' '));

// 'en', 'fr', ou null quand on ne peut pas trancher.
export function detectLanguage(text) {
  const words = String(text || '').slice(0, 5000).toLowerCase()
    .replace(/\b(l|d|qu|n|s|c|j|m)['’]/g, 'le ')
    .match(/\p{L}+/gu) || [];
  let en = 0, fr = 0;
  for (const w of words) {
    if (EN.has(w)) en++;
    else if (FR.has(w)) fr++;
  }
  if (en === fr) return null;
  return en > fr ? 'en' : 'fr';
}

// Identifiants des articles en anglais d'une liste. Un titre trop court pour
// trancher (« Alcohol consumption trends ») suit la langue habituelle de sa source.
export function englishIds(articles) {
  const votes = new Map();
  const langs = articles.map((a) => {
    const lang = detectLanguage(`${a.title || ''} ${a.discardReason ? '' : a.summary || ''}`);
    if (lang) votes.set(a.feed_title, (votes.get(a.feed_title) || 0) + (lang === 'en' ? 1 : -1));
    return lang;
  });
  return new Set(articles
    .filter((a, i) => (langs[i] || ((votes.get(a.feed_title) || 0) > 0 ? 'en' : 'fr')) === 'en')
    .map((a) => a.id));
}
