import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

// Appelle le robot de relève (fonction Supabase « fetch-feeds »).
export async function callRobot(body) {
  const { data, error } = await supabase.functions.invoke('fetch-feeds', { body });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data;
}

// Relève toutes les sources « en retard », par petits lots (un appel = un lot,
// pour rester dans les limites gratuites de Supabase). onProgress(n) reçoit le
// nombre de sources restantes.
export async function refreshAll(onProgress = () => {}) {
  let total = 0;
  for (let i = 0; i < 60; i++) {
    const r = await callRobot({ action: 'refresh' });
    total += r.newArticles || 0;
    onProgress(r.remaining || 0);
    if (!r.remaining) break;
  }
  return total;
}
