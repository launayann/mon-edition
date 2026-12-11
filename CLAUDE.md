# Mon Édition — notes pour Claude

Le propriétaire est débutant en code : expliquer simplement, en français, et vérifier avant d'affirmer.

## Contraintes du projet
- **100 % gratuit** : Supabase offre gratuite (2 projets actifs max), GitHub Pages. Pas d'API d'IA payante.
- Lecture sur **Android** (PWA), favoris consultables sur PC (Fedora).
- Textes de l'interface et commentaires en français.

## Architecture
- `src/` : app Vite sans framework. `main.js` = routeur par hash (`#/`, `#/favoris`, `#/article/:id`, `#/sources`, `#/reglages`). Un fichier par écran dans `src/views/`.
- Tout HTML venant des flux passe par DOMPurify (`views/article.js`) ; tout texte inséré passe par `esc()` (`util.js`).
- `supabase/functions/fetch-feeds/` : `index.ts` (Deno, déployé avec verify_jwt = false ; limite gratuite = 2 s de calcul par appel → relève par lots de 5 flux, texte complet extrait par l'app dans `src/fulltext.js` via l'action `page`, auth faite dans le code : utilisateur connecté, ou en-tête `x-cron-secret` vérifié par la fonction SQL `check_cron_secret` contre Supabase Vault), `lib.js` = fonctions pures testées par `npm test` (Node + linkedom).
- `supabase/migrations/` : schéma (RLS sur toutes les tables), tâches pg_cron.
- `src/config.js` : URL et clé *publishable* du projet Supabase (publiques par nature).

## Feuille de route
V2 : éditions matin/soir + filtre commercial appris (règles de départ : URL `/bons-plans/`, `/guides-achat/`, titres `[Sponso]`, `[Deal du jour]`, `[Précommande]`, « en collaboration avec »).
V3 : surveillance de pages sans RSS (modes Liste / Page) + regroupement par sujet.
V4 : recommandations de sources à partir des likes / lectures / liens cités (`article_links`, `cited_domains`), abonnement à l'essai.
