-- Relève automatique toutes les 30 minutes + ménage quotidien.
-- À exécuter une fois, après avoir enregistré dans Vault :
--   select vault.create_secret('https://<projet>.supabase.co', 'project_url');
--   select vault.create_secret('<secret aléatoire>', 'cron_secret');
-- et la même valeur de cron_secret dans les secrets de la fonction (CRON_SECRET).

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'releve-flux',
  '*/30 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/fetch-feeds',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{"action":"refresh"}'::jsonb,
    timeout_milliseconds := 150000
  );
  $$
);

select cron.schedule('menage-articles', '15 3 * * *', $$ select public.cleanup_old_articles(); $$);
