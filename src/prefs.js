// Réglages de lecture, gardés sur l'appareil.
// translate : null = pas encore choisi, true / false = traduction activée ou non.
const KEY = 'mon-edition-prefs';
const DEFAULTS = { fontSize: 19, font: 'serif', theme: 'auto', showRead: false, folder: null, morningHour: 7, eveningHour: 18,
  translate: null };

export function getPrefs() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export function setPrefs(patch) {
  const next = { ...getPrefs(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(next));
  applyPrefs(next);
  return next;
}

export function applyPrefs(p = getPrefs()) {
  const root = document.documentElement;
  root.style.setProperty('--reader-size', `${p.fontSize}px`);
  root.dataset.font = p.font;
  root.dataset.theme = p.theme;
}
