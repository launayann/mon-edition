# Mon Édition — notes pour Claude

Le propriétaire est débutant en code : expliquer simplement, en français, et vérifier avant d'affirmer.

## Contraintes du projet
- **100 % gratuit** : Supabase offre gratuite (2 projets actifs max), GitHub Pages. Pas d'API d'IA payante.
- Lecture sur **Android** (PWA), favoris consultables sur PC (Fedora).
- Textes de l'interface et commentaires en français.

## Architecture
- `src/` : app Vite sans framework. `main.js` = routeur par hash (`#/` = Édition, `#/tout` = À lire, `#/favoris`, `#/article/:id`, `#/sources`, `#/reglages`). Un fichier par écran dans `src/views/`.
- Tout HTML venant des flux passe par DOMPurify (`views/article.js`) ; tout texte inséré passe par `esc()` (`util.js`).
- `supabase/functions/fetch-feeds/` : `index.ts` (Deno, déployé avec verify_jwt = false ; limite gratuite = 2 s de calcul par appel → relève par lots de 5 flux, texte complet extrait par l'app dans `src/fulltext.js` via l'action `page`, auth faite dans le code : utilisateur connecté, ou en-tête `x-cron-secret` vérifié par la fonction SQL `check_cron_secret` contre Supabase Vault), `lib.js` = fonctions pures testées par `npm test` (Node + linkedom).
- `supabase/migrations/` : schéma (RLS sur toutes les tables), tâches pg_cron.
- `src/config.js` : URL et clé *publishable* du projet Supabase (publiques par nature).

- V2 (faite) : `src/edition.js` (fenêtres des éditions, heures dans les préférences de l'appareil), `src/classifier.js` (règles + Bayes naïf, testés dans `tests/v2.test.js`), `src/commercial.js` (chargement des exemples, colonne `articles.commercial_label`). Tout le filtrage se fait dans l'app.

- Traduction anglais → français : `src/traduction/` (`moteur.js` = moteur Bergamot de Firefox, exécuté sur l'appareil ; `langue.js` et `blocs.js` = fonctions pures testées ; `memoire.js` = traductions gardées dans IndexedDB). Fichiers de Mozilla dans `public/traduction/` (voir LISEZMOI.md). Le HTML traduit repasse par DOMPurify. La base garde toujours les textes originaux (le filtre pub en dépend).

## Feuille de route
V3 : surveillance de pages sans RSS (modes Liste / Page) + regroupement par sujet.
V4 : recommandations de sources à partir des likes / lectures / liens cités (`article_links`, `cited_domains`), abonnement à l'essai.
