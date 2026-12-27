# Moteur de traduction anglais → français

Ces fichiers ne sont pas écrits pour Mon Édition : ils viennent de Mozilla et du projet
Bergamot (le traducteur intégré à Firefox), sous licence MPL-2.0
(https://www.mozilla.org/MPL/2.0/). Ils ne sont pas modifiés, seulement renommés.

| Fichier (dossier `v1/`) | Origine |
|---|---|
| `translator-worker.js`, `bergamot-translator-worker.js`, `.wasm` | paquet npm `@browsermt/bergamot-translator` 0.4.9 |
| `modele`, `lexique`, `vocabulaire` | https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/models/en-fr/retrain_hr_NLIxDbE1TBGyOTI-zwZagw/exported/ |

Ils sont hébergés avec l'app car le serveur de Mozilla n'autorise pas un autre site à les lire.
L'app les garde sur l'appareil sans les revérifier : pour changer de modèle, créer un
dossier `v2/` et mettre à jour `DOSSIER` dans `src/traduction/moteur.js`.
