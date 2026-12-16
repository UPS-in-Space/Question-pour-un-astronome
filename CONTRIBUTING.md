# Contribuer

Merci de vouloir améliorer Questions pour un Astronome ! Toute aide est bienvenue : signaler un bug, proposer des questions, corriger une erreur, traduire, coder.

## Signaler un bug

Ouvrez un ticket (« Issues » › « New issue » › **Signaler un bug**) en indiquant :

- ce que vous faisiez, ce qui s'est passé, ce que vous attendiez ;
- les appareils et navigateurs (écran de jeu, téléphones, télécommande) ;
- si possible, le **journal technique** : sur l'écran de jeu, « Historique » › « Télécharger le journal technique ».

## Proposer des questions

Deux façons :

- un ticket **Proposer des questions** (question, réponse, explication, source) ;
- ou un quiz complet : créez-le dans l'éditeur (`editor.html`), exportez le `.quiz.zip` et joignez-le au ticket.

Vérifiez les faits (une source sérieuse par question) et les droits des images (vos photos, ou images libres avec leur crédit dans le champ « Crédit »).

## Modifier le code

Le jeu est en JavaScript « vanilla » : pas de framework, pas d'étape de compilation. Il suffit d'un navigateur et d'un petit serveur local.

```sh
# Lancer le site en local (depuis le dossier du projet)
python -m http.server 8000      # ou : npx serve
# puis http://localhost:8000
```

### Règles

- **Le jeu doit toujours marcher sans serveur** : en ouvrant un `.quiz.zip` depuis l'ordinateur, sur un hébergement statique. Toute fonction serveur (banque, PeerJS maison…) reste facultative.
- **Aucun secret dans le dépôt** (identifiants TURN, mots de passe, clés) : voir `serveur/turn-worker/README.md`.
- Textes de l'interface en français, simples, sans jargon. Un mot = une action, partout pareil (« Valider », « Révéler », « Suivant »).
- Les images des quiz ne vont que sur l'écran de jeu ; les téléphones ne reçoivent que des images allégées.
- Nouvelle fonctionnalité : mettre à jour `docs/Utilisation.txt`, `aide.html` et, si le format change, `docs/FORMAT-QUIZ.md`.
- Les fichiers `.js` et `.css` sont appelés avec un numéro `?v=` : après modification, `node outils/maj-version.js`.
- Animations : js/fx.js et la fin de css/index.css. Une nouvelle animation a son interrupteur dans la section « Animations » de js/settings-ui.js (clé `animXxx`, `inFold: true`, `dependsOn: 'animAll'`) : le CSS la coupe avec `body.no-animXxx` (et `body.no-anim` coupe tout), le JavaScript vérifie `animOn('animXxx')`.
- Carte du ciel : `vendor/sky-data.js` est généré par `node outils/sky-data.js <dossier> vendor/sky-data.js` à partir des fichiers de d3-celestial (adresses en tête du script). Le dessin est dans js/sky-map.js (aucune bibliothèque).
- Ciel d'une date : js/sky-astro.js (Soleil, Lune, planètes, temps sidéral, hauteur / azimut ; vérifié par test32 sur l'éclipse du 8 avril 2024). La vue horizon est une projection en (-azimut, hauteur) dans js/sky-map.js (`site`). Types `skyid` (joué en QCM ou réponse libre, `simEngineOf`) et `trace` (moteur à part, `QuizFormat.traceScore`) ; leur éditeur et « Le ciel de ce soir » sont dans js/editor-sky.js.
- Éditeur, création rapide : js/editor-flow.js (mode tableau, collage « Q : / R : », types les plus utilisés, modèles avec barème, aperçu à côté). Il enveloppe les fonctions de editor.js et editor-tools.js (questionCardHtml, roundViewHtml, renderMain, afterChange, importRows, showTypePicker, templateQuiz) : les nouveaux réglages doivent passer par elles. « À compléter » (question vide, manche vide, titre) : markTodo() dans editor.js ; vérifié par test43.
- Sons des quiz prêts à jouer : dans `outils/sons/`, seulement des fichiers dont la licence est vérifiée (domaine public ou licence libre), avec leur source dans NOTICE.md.
- Géolocalisation : cartes dans `assets/maps/` (équirectangulaires, 2048 × 1024, longitude 0 au centre) et lieux connus dans js/geo-maps.js (`ll(nom, latitude, longitude)`). Une nouvelle carte : une entrée dans `GEO_MAPS`, sa clé dans `GEO_MAP_KEYS` (js/quiz-format.js), et le fichier dans la liste de `sw.js`. La partie la joue comme l'épingle du type `image` (`SIM_ENGINE`, `geoSimQuestion` dans js/custom-game.js).
- Ajouter un comportement avant ou après une fonction du jeu : `gameHooks.before('nom', fn)` / `gameHooks.after('nom', fn)` (js/common.js) plutôt que de réenrober la fonction à la main. Une accroche qui plante est notée dans le journal sans bloquer le jeu ; une accroche « avant » qui renvoie `false` annule l'appel. Un nouveau fichier de script : l'ajouter aussi à la liste de `sw.js`.
- Ajouter un joker : une ligne dans `JOKERS` (js/extras.js, ou `Object.assign(JOKERS, …)` comme js/specials.js), un réglage dans js/settings-ui.js (et `QUIZ_JOKERS` de js/quiz-format.js pour le prévoir dans un quiz), puis son effet. Un joker de la barre du téléphone : l'ajouter à `PHONE_JOKERS` et à `JOKER_READY` (quand il peut servir) dans js/specials.js.

### Tests

Tests de bout en bout avec Playwright et le navigateur installé (Edge par défaut) :

```sh
cd tests
npm install
npm test                      # tout
node run-all.js test18.js     # un seul fichier
QPA_BROWSER=chrome npm test   # avec Chrome
npm run test:firefox          # test rapide sous Firefox (après npx playwright-core install firefox)
```

Les tests se lancent aussi automatiquement sur GitHub à chaque envoi (`.github/workflows/tests.yml`). Une nouvelle fonctionnalité vient avec son test (`tests/testN.js`, un port par fichier).

### Proposer la modification

1. Créez une branche, faites vos changements, lancez `npm test`.
2. Ouvrez une « pull request » qui explique le pourquoi, avec une capture d'écran si l'affichage change.

## Licence

En contribuant, vous acceptez que votre contribution soit publiée sous la licence du projet (AGPL-3.0, voir `LICENSE` et `NOTICE.md`).
