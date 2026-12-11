-- V2 : filtre publicité appris + éditions du matin et du soir.

-- Choix de l'utilisateur : true = « c'est de la pub », false = « ce n'est pas
-- de la pub », null = pas d'avis (l'app décide avec ses règles et ce qu'elle a appris).
alter table public.articles add column commercial_label boolean;
alter table public.articles add column labeled_at timestamptz;

create index articles_labeled_idx on public.articles (user_id, labeled_at desc) where commercial_label is not null;
-- Les éditions regroupent les articles par heure d'arrivée
create index articles_fetched_idx on public.articles (user_id, fetched_at desc);
