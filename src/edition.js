// Calcul des éditions du matin et du soir.
// Une édition rassemble les articles arrivés entre deux heures de bouclage
// (par défaut 7 h et 18 h, heure du téléphone).

function cutsAround(now, morning, evening) {
  // Toutes les heures de bouclage de quelques jours autour de « now », triées.
  const cuts = [];
  for (let d = -4; d <= 1; d++) {
    for (const h of [morning, evening]) {
      const c = new Date(now);
      c.setDate(c.getDate() + d);
      c.setHours(h, 0, 0, 0);
      cuts.push({ at: c, kind: h === morning ? 'matin' : 'soir' });
    }
  }
  return cuts.sort((a, b) => a.at - b.at);
}

// Édition n° k : 0 = la dernière bouclée, 1 = la précédente…, -1 = celle en
// préparation (articles arrivés depuis le dernier bouclage).
export function editionWindow(now, k = 0, { morning = 7, evening = 18 } = {}) {
  const cuts = cutsAround(now, morning, evening);
  const last = cuts.filter((c) => c.at <= now);
  const lastIdx = last.length - 1;
  const next = cuts[lastIdx + 1];
  if (k < 0) {
    return { start: last[lastIdx].at, end: now, kind: next.kind, inProgress: true, closesAt: next.at };
  }
  const end = cuts[lastIdx - k];
  const start = cuts[lastIdx - k - 1];
  return { start: start.at, end: end.at, kind: end.kind, inProgress: false, nextAt: next.at };
}

// « Édition du matin · jeudi 11 décembre »
export function editionTitle(w) {
  const day = (w.inProgress ? w.closesAt : w.end)
    .toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  return { title: `Édition du ${w.kind}`, day };
}

export function hourLabel(d) {
  return `${d.getHours()} h${d.getMinutes() ? String(d.getMinutes()).padStart(2, '0') : ''}`;
}

// Ordre des rubriques : celles que vous lisez le plus d'abord.
// signals = articles récents avec feed_id, is_liked, is_starred, read_progress.
export function folderAffinity(signals, folderOfFeed) {
  const score = new Map();
  for (const s of signals) {
    const f = folderOfFeed.get(s.feed_id);
    if (!f) continue;
    const v = (s.read_progress || 0) + (s.is_liked ? 2 : 0) + (s.is_starred ? 2 : 0);
    score.set(f, (score.get(f) || 0) + v);
  }
  return score;
}
