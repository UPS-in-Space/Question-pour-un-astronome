# Format des quiz personnalisés (`.quiz.zip`), version 1

Les quiz créés avec l'éditeur (`editor.html`) sont des fichiers zip.
Le module `quiz-format.js` lit, écrit et valide ce format. L'éditeur s'en sert aujourd'hui, et le jeu s'en servira plus tard.

## Contenu du zip

```
mon-quiz.quiz.zip
├── quiz.json        description complète du quiz (UTF-8)
├── images/…         images de l'écran principal (questions, réponses, plateaux, couverture)
└── phone/…          images allégées envoyées aux téléphones (variante « épingle » seulement)
```

- `quiz.json` peut être à la racine ou dans un unique dossier. Il fait au plus 5 Mo.
- Les chemins d'images sont relatifs au dossier de `quiz.json`. Ils ne contiennent ni `..` ni chemin absolu.
- Extensions acceptées : png, jpg, jpeg, webp, gif, svg, avif.
- Les images importées dans l'éditeur sont redimensionnées à 1920 px de côté au maximum. Elles sont converties en WebP (qualité 0,85), sauf SVG et GIF.
- `phone/…` est régénéré à chaque export. À l'ouverture d'un zip, l'éditeur l'ignore.
- Limites de lecture : 2000 fichiers et 300 Mo décompressés au plus.

## `quiz.json`

```jsonc
{
  "format": "qpa-quiz",
  "version": 1,
  "meta": {
    "title": "Spécial Système solaire",
    "author": "UPS in Space",
    "description": "",
    "cover": "images/i3k2.webp",      // ou null
    "playMode": "teams",               // "teams" | "solo" (ne change que les textes)
    "created": "2026-12-06T10:00:00.000Z",
    "updated": "2026-12-06T10:30:00.000Z"
  },
  "settings": {                        // réglages par défaut des manches à buzzer
    "timer": 20,                       // s pour buzzer (0 = sans limite)
    "stealTimer": 10,                  // s pour voler (0 = sans limite)
    "answerTime": 5,                   // s pour répondre après un buzz (3–30)
    "falseStart": 0                    // 0 désactivé, 1 doux, 2 strict
  },
  "rounds": [ /* manches, dans l'ordre de jeu */ ]
}
```

### Manche

```jsonc
{
  "id": "r8f2k1x",
  "type": "buzzer",          // buzzer | carte | progressive | qcm | truefalse | estimate | image
  "title": "Qualifications",
  "intro": "Texte affiché avant la manche",
  "draw": { "mode": "all", "count": 10, "order": "fixed" },
      // mode : "all" = toutes ; "random" = tirage équilibré de `count` (ignoré pour carte)
      // order : "fixed" = ordre de la liste ; "shuffle" = mélangées à chaque partie (carte : dans chaque thème)
  "settings": { },           // dépend du type, voir ci-dessous
  "questions": [ ]           // ou "themes" pour le type carte
}
```

| type          | `settings`                                          | contenu        |
|---------------|-----------------------------------------------------|----------------|
| `buzzer`      | `{}`                                                | `questions`    |
| `progressive` | `{}`                                                | `questions`    |
| `carte`       | `perTheme` (0 = toutes), `maxTotal`, `steal`, `order` (`lowestFirst` par défaut, `highestFirst`, `random`) | `themes: [{ id, name, questions }]` (`draw` ignoré) |
| `qcm`         | `duration` (s), `speedBonus`, `shuffleChoices` (mélanger les propositions) | `questions`    |
| `truefalse`   | `duration` (s), `speedBonus`                        | `questions`    |
| `estimate`    | `duration` (s)                                      | `questions`    |
| `image`       | `duration` (s)                                      | `questions`    |

`QuizFormat.orderQuestions(liste, manche)` donne les questions dans l'ordre de jeu (tirage, puis ordre), et
`QuizFormat.choiceOrder(question, manche)` l'ordre d'affichage des propositions d'un QCM.

`speedBonus` : une bonne réponse rapporte de 100 % des points (immédiate) à 50 % (à la fin de `duration`), arrondi, au moins 1.
La durée d'une question (`duration` de la question) remplace celle de la manche.

Le **tirage équilibré** fonctionne comme dans le jeu actuel (`QuizFormat.drawQuestions`) :
- on prend 1/3 de questions de chaque difficulté ;
- on complète au hasard avec les questions restantes ;
- on mélange le tout.

### Question : champs communs

```jsonc
{
  "id": "q7a1c9e",
  "q": "Quelle est la plus grosse **planète** ?",  // mini-balisage : **gras**, *italique*, retour à la ligne
  "a": "Jupiter",            // réponse attendue (buzzer, carte, progressive ; facultative pour image)
  "d": "Anecdote…",          // affichée avec la réponse
  "difficulty": 1,           // 1 facile, 2 moyenne, 3 difficile
  "points": null,            // points libres ; null = points = difficulté
  "img": null,               // image de la question (écran principal)
  "imgAnswer": null          // image montrée avec la réponse
}
```

- Le texte n'est jamais interprété comme du HTML : `QuizFormat.formatText()` échappe tout, puis applique le gras, l'italique et les retours à la ligne.
- Les manches `progressive` affichent le texte brut, sans mise en forme.

### Champs propres à chaque type

**`qcm`**
```jsonc
"choices": [ { "text": "Mars", "correct": false }, { "text": "Jupiter", "correct": true } ],  // 2 à 4, plusieurs bonnes possibles
"duration": null             // s, null = durée de la manche
```

**`truefalse`**
```jsonc
"answer": true,
"duration": null
```

**`estimate`**
```jsonc
"value": 384400,
"unit": "km",
"scoring": { "mode": "closest", "tolerance": 10, "toleranceType": "pct" },
"duration": null
```
- `closest` : la réponse la plus proche marque. Toutes les réponses ex æquo marquent.
- `zone` : marquent toutes les réponses qui tombent dans la marge, définie en pourcentage (`pct`) ou en valeur absolue (`abs`).

**`image`** (placer sur l'image, `img` obligatoire)
```jsonc
"variant": "grid",                                      // "grid" | "pin"
"grid": { "rows": 3, "cols": 4, "cells": [5, 6] },     // cases correctes, numérotées ligne par ligne à partir de 0
"pin": { "x": 0.25, "y": 0.75, "radius": 0.06, "outer": 0.2, "aspect": 0.584, "quality": "tiny" },
"phoneImg": "phone/q7a1c9e.webp",                       // rempli à l'export pour la variante pin
"scoring": { "mode": "closest" },                       // pin : "closest" | "zone" | "gradient"
"duration": null
```

**Variante grille**
- Les téléphones n'affichent qu'une grille de boutons, nommés A1, B1… Aucune image n'est envoyée.
- Marquent tous ceux qui choisissent une case correcte.

**Variante épingle**
- Les téléphones reçoivent `phoneImg`, une version allégée de l'image :
  - `tiny` : 480 px de côté ;
  - `light` : 800 px de côté.
- Le joueur y place une épingle.
- `x` et `y` sont normalisés entre 0 et 1 (gauche/haut = 0) ; `radius` et `outer` sont des fractions de la largeur de l'image.
- `aspect` = hauteur / largeur de l'image. La distance vaut `hypot(dx, dy × aspect)`, en fraction de la largeur
  (`QuizFormat.pinScore(question, {x, y})` la calcule avec les points gagnés).
- `closest` : la ou les épingles les plus proches marquent, ex æquo compris.
- `zone` : toutes les épingles à moins de `radius` marquent.
- `gradient` : tous les points (difficulté, ou points libres) à moins de `radius`, puis linéairement de moins en moins
  jusqu'à 0 à la distance `outer` (arrondi à l'entier). Plusieurs joueurs peuvent marquer.

## Compatibilité

- Un lecteur doit ignorer les champs qu'il ne connaît pas. L'éditeur les conserve.
- Si `version` est plus récente que celle prise en charge, le fichier s'ouvre quand même, avec un avertissement.
- Le futur hébergement sur le serveur de l'association n'a besoin d'aucun code serveur : le navigateur lit le zip lui-même.
- On pourra plus tard servir les images directement depuis le zip, par exemple avec un petit script PHP.
