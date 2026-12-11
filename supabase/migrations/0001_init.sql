-- Mon Édition : structure de la base de données (V1)

-- Les sources (flux RSS/Atom) suivies
create table public.feeds (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null,
  feed_url text not null,
  site_url text,
  folder text not null default 'Non classé',
  last_fetched_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  error_count int not null default 0,
  etag text,
  last_modified text,
  created_at timestamptz not null default now(),
  unique (user_id, feed_url)
);

-- Les articles. feed_id passe à null si on supprime la source :
-- les favoris sont ainsi conservés.
create table public.articles (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  feed_id bigint references public.feeds on delete set null,
  feed_title text,
  guid text not null,
  url text,
  title text not null,
  author text,
  published_at timestamptz not null default now(),
  fetched_at timestamptz not null default now(),
  summary text,
  content_html text,
  full_html text,
  extract_status text not null default 'pending', -- pending | done | feed | failed
  image_url text,
  reading_minutes int,
  -- Signaux de lecture (serviront aux recommandations)
  is_read boolean not null default false,
  read_at timestamptz,
  read_progress real not null default 0,      -- 0 à 1 : jusqu'où l'article a été lu
  is_starred boolean not null default false,  -- sauvegardé
  starred_at timestamptz,
  is_liked boolean not null default false,
  shared_count int not null default 0,
  unique (feed_id, guid)
);

create index articles_unread_idx on public.articles (user_id, is_read, published_at desc);
create index articles_starred_idx on public.articles (user_id, is_starred, starred_at desc);
create index articles_feed_idx on public.articles (feed_id, published_at desc);
create index articles_extract_idx on public.articles (extract_status) where extract_status = 'pending';

-- Liens cités dans les articles (pour la future découverte de sources)
create table public.article_links (
  article_id bigint not null references public.articles on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  url text not null,
  domain text not null,
  primary key (article_id, url)
);
create index article_links_domain_idx on public.article_links (user_id, domain);

-- Sécurité : chacun ne voit que ses propres données
alter table public.feeds enable row level security;
alter table public.articles enable row level security;
alter table public.article_links enable row level security;

create policy "Mes sources" on public.feeds for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Mes articles" on public.articles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Mes liens" on public.article_links for select to authenticated
  using (user_id = (select auth.uid()));

-- Nombre d'articles non lus par source (pour l'écran Sources)
create view public.feed_stats with (security_invoker = on) as
  select f.id as feed_id,
         count(a.id) filter (where not a.is_read) as unread,
         max(a.published_at) as last_article_at
  from public.feeds f
  left join public.articles a on a.feed_id = f.id
  group by f.id;

-- Ménage : supprime les articles lus de plus de 90 jours qui ne sont ni sauvegardés ni likés.
-- Les liens cités sont gardés à part dans un résumé par domaine avant suppression.
create table public.cited_domains (
  user_id uuid not null references auth.users on delete cascade,
  domain text not null,
  citations int not null default 0,
  primary key (user_id, domain)
);
alter table public.cited_domains enable row level security;
create policy "Mes domaines cités" on public.cited_domains for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.cleanup_old_articles()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  with old as (
    select id from public.articles
    where is_read and not is_starred and not is_liked
      and published_at < now() - interval '90 days'
  ), agg as (
    select l.user_id, l.domain, count(*) as n
    from public.article_links l join old on old.id = l.article_id
    group by l.user_id, l.domain
  )
  insert into public.cited_domains (user_id, domain, citations)
  select user_id, domain, n from agg
  on conflict (user_id, domain) do update
    set citations = public.cited_domains.citations + excluded.citations;

  delete from public.articles
  where is_read and not is_starred and not is_liked
    and published_at < now() - interval '90 days';
end;
$$;
revoke execute on function public.cleanup_old_articles() from public, anon, authenticated;
