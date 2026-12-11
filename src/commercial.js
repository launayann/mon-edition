// Chargement des exemples d'apprentissage du filtre pub (une fois par session).
import { supabase } from './supabase.js';
import { train, classify } from './classifier.js';

let modelPromise = null;

export function getModel() {
  if (!modelPromise) {
    modelPromise = (async () => {
      const cols = 'title, summary, url, feed_title, commercial_label, is_liked, is_starred, read_progress';
      const [labeled, appreciated] = await Promise.all([
        supabase.from('articles').select(cols).not('commercial_label', 'is', null)
          .order('labeled_at', { ascending: false }).limit(1000),
        supabase.from('articles').select(cols).is('commercial_label', null)
          .or('is_liked.eq.true,is_starred.eq.true,read_progress.gte.0.6')
          .order('read_at', { ascending: false, nullsFirst: false }).limit(500),
      ]);
      return train([...(labeled.data || []), ...(appreciated.data || [])]);
    })().catch(() => null);
  }
  return modelPromise;
}

// À appeler après un « c'est de la pub » / « ce n'est pas de la pub ».
export function forgetModel() { modelPromise = null; }

// Enregistre le choix de l'utilisateur (true, false, ou null pour l'annuler).
export async function setCommercialLabel(id, value) {
  const { error } = await supabase.from('articles')
    .update({ commercial_label: value, labeled_at: value == null ? null : new Date().toISOString() })
    .eq('id', id);
  forgetModel();
  if (error) throw error;
}

// Sépare une liste d'articles en { kept, discarded } (discarded avec la raison).
export async function splitCommercial(articles) {
  const model = await getModel();
  const kept = [], discarded = [];
  for (const a of articles) {
    const v = classify(a, model);
    if (v.commercial) discarded.push({ ...a, discardReason: v.reason }); else kept.push(a);
  }
  return { kept, discarded };
}

// Colonnes nécessaires au filtre, à ajouter aux requêtes de liste.
export const FILTER_COLUMNS = 'url, summary, feed_title, commercial_label, is_liked, is_starred, read_progress';
