-- Relève automatique toutes les 30 minutes + ménage quotidien.
-- Le secret du planificateur est créé dans Vault (jamais affiché) et vérifié
-- par la fonction check_cron_secret, appelée par le robot avec la clé secrète.

create extension if not exists pg_cron;
create extension if not exists pg_net;
create extension if not exists pgcrypto;

select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'cron_secret');
-- À adapter si le projet change :
select vault.create_secret('https://jakkvtbygrhlgiptngmn.supabase.co', 'project_url');

create or replace function public.check_cron_secret(given text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'cron_secret' and decrypted_secret = given);
$$;
revoke execute on function public.check_cron_secret(text) from public, anon, authenticated;
grant execute on function public.check_cron_secret(text) to service_role;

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
