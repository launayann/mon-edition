# Mon Édition

Ma veille personnelle (éducation, IA, formation) : une application de lecture RSS
installable sur Android, gratuite, que j'ai construite avec Claude.

## Ce que fait la version 1

- Relève automatique de mes sources toutes les 30 minutes
- Texte complet des articles en mode lecture (taille du texte, police, thème clair / sépia / sombre)
- Dossiers, import et export OPML
- Favoris ⭐, « j'aime » ❤️, partage Android
- Accessible aussi sur PC à la même adresse : mes favoris sont synchronisés
- Enregistrement discret de ce que je lis et des liens cités (pour les recommandations à venir)
- Traduction automatique des articles en anglais, gratuite et faite sur l'appareil (moteur de Firefox)

## Comment c'est construit

| Partie | Outil | Dossier |
|---|---|---|
| L'application (ce que je vois) | Vite + JavaScript, PWA | `src/` |
| Le robot de relève | Fonction Supabase (Deno) | `supabase/functions/fetch-feeds/` |
| La base de données | Supabase (Postgres) | `supabase/migrations/` |
| La mise en ligne | GitHub Pages (automatique) | `.github/workflows/deploy.yml` |

## Commandes utiles

```bash
npm install      # installer les outils (une seule fois)
npm run dev      # lancer l'app sur le PC pour la tester
npm test         # vérifier la lecture des flux
npm run build    # préparer la version en ligne
```

## Feuille de route

1. **V1 – Le lecteur** ✅
2. **V2 – L'Édition** : éditions du matin et du soir, filtre des contenus commerciaux (rubrique « Écartés »)
3. **V3 – La veille** : surveillance de pages sans flux RSS, regroupement par sujet
4. **V4 – La découverte** : recommandations de sources (sites cités par mes favoris…), abonnement à l'essai
