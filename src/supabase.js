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
