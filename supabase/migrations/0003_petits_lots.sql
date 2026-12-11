-- L'offre gratuite limite chaque appel du robot à 2 secondes de calcul.
-- Le robot relève donc 5 sources par appel, et le planificateur l'appelle
-- toutes les 2 minutes, seulement si des sources sont « en retard ».

select cron.unschedule('releve-flux');

select cron.schedule(
  'releve-flux',
  '*/2 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/fetch-feeds',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := '{"action":"refresh"}'::jsonb,
    timeout_milliseconds := 60000
  )
  where exists (
    select 1 from public.feeds
    where (last_fetched_at is null or last_fetched_at < now() - interval '25 minutes')
      and (error_count < 5 or last_fetched_at < now() - interval '6 hours')
  );
  $$
);

-- Le texte complet est désormais extrait par l'app : elle enregistre elle-même
-- les liens cités par les articles.
create policy "Ajouter mes liens" on public.article_links for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.articles a where a.id = article_id and a.user_id = (select auth.uid()))
  );
