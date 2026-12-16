# Format des quiz personnalisés (`.quiz.zip`), version 1

Les quiz créés avec l'éditeur (`editor.html`) sont des fichiers zip.
Le module `js/quiz-format.js` lit, écrit et valide ce format. L'éditeur et le jeu s'en servent.

## Contenu du zip

```
mon-quiz.quiz.zip
├── quiz.json        description complète du quiz (UTF-8)
├── images/…         images de l'écran principal (questions, réponses, plateaux, couverture)
├── media/…          sons et vidéos des questions (écran principal uniquement)
└── phone/…          images allégées envoyées aux téléphones (variante « épingle » seulement)
```

- `quiz.json` peut être à la racine ou dans un unique dossier. Il fait au plus 5 Mo.
- Les chemins d'images sont relatifs au dossier de `quiz.json`. Ils ne contiennent ni `..` ni chemin absolu.
- Extensions acceptées : png, jpg, jpeg, webp, gif, svg, avif ; pour `media` : mp3, ogg, oga, wav, m4a, mp4, webm, m4v.
- Les images importées dans l'éditeur sont redimensionnées à 1920 px de côté au maximum. Elles sont converties en WebP (qualité 0,85), sauf SVG et GIF.
- `phone/…` est régénéré à chaque export. À l'ouverture d'un zip, l'éditeur l'ignore.
- Limites de lecture : 2000 fichiers et 300 Mo décompressés au plus.

## `quiz.json`

```jsonc
{
  "format": "qpa-quiz",
  "version": 2,                        // v2 : points ×10 (voir « Barème » plus bas)
  "meta": {
    "title": "Spécial Système solaire",
    "author": "UPS in Space",
    "description": "",
    "rules": "",                       // règles du jeu écrites par l'auteur (1 500 caractères au plus), écran des règles
    "cover": "images/i3k2.webp",      // ou null
    "playMode": "teams",               // "teams" | "solo" (ne change que les textes)
    "created": "2026-12-06T10:00:00.000Z",
    "updated": "2026-12-06T10:30:00.000Z"
  },
  "settings": {                        // réglages par défaut des manches à buzzer
    "timer": 20,                       // s pour buzzer (0 = sans limite)
    "stealTimer": 10,                  // s pour voler (0 = sans limite)
    "answerTime": 5,                   // s pour répondre après un buzz (3–30)
    "falseStart": 0,                   // 0 désactivé, 1 doux, 2 strict, 3 verrouillé pendant la lecture
    "jokerFifty": 1,                   // facultatif : jokers 50/50 par équipe (0 à 3) ; absent = réglage de l'animateur
    "jokerSecond": 1,                  // facultatif : jokers « deuxième chance » par équipe (0 à 3) ; absent = réglage de l'animateur
    "jokerTime": 1,                    // facultatif : jokers « temps +10 s » (0 à 3)
    "jokerHint": 1,                    // facultatif : jokers « indice » (0 à 3) ; servent si les questions ont un `hint`
    "jokerSteal": 1,                   // facultatif : jokers « vol » (0 à 3)
    "jokerShield": 1,                  // facultatif : jokers « bouclier » (0 à 3)
    "finalBet": 1                      // facultatif : 1 = paris ouverts sur la dernière question, 0 = non ; absent = réglage de l'animateur
  },
  "scoring": {                         // barème (voir plus bas)
    "mode": "points",                  // "points" : les points des questions s'additionnent ; "percent" : pourcentage par manche
    "total": 1000                      // mode "percent" : la partie est notée sur ce total (10 à 100 000)
  },
  "compositions": [                    // facultatif : réglages de partie enregistrés (20 au plus), voir plus bas
    { "id": "c1", "name": "Soirée courte", "setup": { "counts": { "r8f2k1x": 5 }, "diff": [50, 30, 20], "tags": ["planètes"] } }
  ],
  "wheel": { "events": [ /* cases de la roue, voir plus bas */ ] },  // facultatif ; absent = roue par défaut
  "rounds": [ /* manches, dans l'ordre de jeu */ ]
}
```

### Compositions

Une composition reprend les choix de « Composer la partie » ; elle se choisit d'un appui au début de la partie.
Tous les champs de `setup` sont facultatifs :

```jsonc
{
  "counts": { "<id de manche>": 5 },               // questions jouées par manche (0 = manche retirée) ; carte : par thème
  "types": { "<id de manche mixte>": { "qcm": 3, "buzzer": 2 } },  // manche mixte : questions de chaque type
  "diff": [50, 30, 20],                             // % facile / moyenne / difficile ; absent = équilibré
  "tags": ["planètes"],                             // ne garder que les questions qui portent l'un de ces mots-clés
  "statsDiff": false                                // true = difficulté d'après les parties déjà jouées (tirage seulement)
}
```

### Roue des événements

`wheel.events` : les cases de la roue du quiz (16 au plus ; absent ou vide = roue par défaut du jeu).

```jsonc
{ "id": "tax", "emoji": "🪐", "label": "Taxe cosmique", "desc": "",   // desc vide = texte automatique
  "effect": "transfer", "from": "leader", "to": "last", "amount": 20, "unit": "pct" }
```

| `effect` | Réglages |
|---|---|
| `points` | `target` (`all`, `leader`, `last`, `random`, `notLeader`, `topHalf`, `bottomHalf`), `amount` (−1000 à 1000, négatif = perdre), `unit` (`pts` ou `pct` = % du score) |
| `transfer` | `from` et `to` (`leader`, `last`, `random`), `amount` (positif), `unit` |
| `swap` | `who` : `leaderLast`, `firstSecond` ou `random` (échange des scores) |
| `multiplier` | `factor` : 2 ou 3 (points de la manche suivante) |
| `sudden`, `catchup` | mort subite / rattrapage pendant la manche suivante |
| `jokers` | jokers rechargés (case retirée si aucun joker n'est en jeu) |
| `none` | rien |

Les points (`pts`) suivent le barème de la manche ; un score ne descend jamais sous 0. Ancien format accepté :
une liste d'identifiants (`["gold", "rain", …]`). Une manche avec `"wheel": true` fait tourner la roue avant de commencer.

## Barème

- Une question vaut `difficulty × 10` points (facile 10, moyenne 20, difficile 30), ou ses `points` libres.
  `QuizFormat.questionPoints(question)` donne cette valeur ; `QuizFormat.POINT_SCALE` vaut 10.
- Toute réponse rapporte une part de cette valeur, entre 0 et 1 : juste ou faux, dégradé selon l'écart, bonus de rapidité,
  part de bonnes places, de bons traits ou de bonnes réponses (rafale). Bonus ×2 et tout ou rien multiplient le résultat.
- Mode `points` : les points s'additionnent tels quels. Mode `percent` : chaque manche a un `weight` (pourcentage de la
  partie, 0 à 100) ; une manche sans `weight` prend une part égale de ce que laissent les autres, et si le total n'est pas
  100 %, les parts sont ramenées à 100 %. Les points de la manche sont multipliés par un coefficient pour qu'une équipe
  qui répond juste à tout y gagne sa part de `total` (arrondi, au moins 1 point par bonne réponse).
- `QuizFormat.roundMaxPoints(manche, nombreEquipes)` : ce qu'une équipe peut gagner au plus dans une manche, en points des
  questions, sans spéciaux ni vol. Tirage au sort : nombre tiré × valeur moyenne. À la carte : les questions d'un thème,
  dont le nombre dépend du nombre d'équipes (`maxTotal`).
- `QuizFormat.scoringPlan(quiz, nombreEquipes)` : pour chaque manche, `{ id, max, weight, share, coef }`. Pendant la partie,
  les coefficients sont calculés une fois, au premier besoin, avec les équipes inscrites.
- La pénalité fixe d'un buzz faux (−10 points) et le coût du joker indice (10 points) suivent le coefficient de la manche.
- Manche en duel ou en rattrapage : la vérification signale une part de plus de 15 % (`QuizFormat.PARTIAL_ROUND_MAX_SHARE`),
  puisque seules certaines équipes peuvent gagner ces points.
- Mode `percent` : le podium et le classement final affichent « score / total ».
- Compatibilité : à l'ouverture d'un quiz `"version": 1` (points de 1 à 3), les `points` libres sont multipliés par 10.

### Manche

```jsonc
{
  "id": "r8f2k1x",
  "type": "buzzer",          // buzzer | carte | grid | progressive | reveal | qcm | truefalse | estimate | image | sky | skyid | trace | geo | order | sort | match | text | intrus | timeline | rafale | mixed
  "title": "Qualifications",
  "intro": "Texte affiché avant la manche",
  "rules": "",               // règle de la manche (400 caractères au plus) ; vide = explication automatique selon le type
  "weight": null,            // barème "percent" : part de la partie (%), null = part égale du reste
  "duel": "",                // "" | "top2" (les 2 premiers) | "bottom2" (les 2 derniers) | "pick" (au choix de l'animateur) : seules 2 équipes jouent
  "sudden": false,           // mort subite : une erreur et l'équipe ne joue plus de la manche
  "wheel": false,            // true = roue des événements avant la manche (voir « Roue des événements »)
  "catchup": false,          // rattrapage : seule la moitié la moins bien classée joue (au moins 3 équipes ; le duel l'emporte)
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
| `grid`        | `perTheme` (cases par thème, 0 = toutes), `first` (qui a la main au départ : `lowest` par défaut, `highest`, `random`) | `themes: [{ id, name, questions }]` |
| `qcm`         | `duration` (s), `speedBonus`, `shuffleChoices` (mélanger les propositions) | `questions`    |
| `truefalse`   | `duration` (s), `speedBonus`                        | `questions`    |
| `estimate`    | `duration` (s)                                      | `questions`    |
| `image`       | `duration` (s)                                      | `questions`    |
| `sky`         | `duration` (s)                                      | `questions`    |
| `skyid`       | `duration` (s), `speedBonus`, `shuffleChoices`      | `questions`    |
| `trace`       | `duration` (s)                                      | `questions`    |
| `geo`         | `duration` (s)                                      | `questions`    |
| `order`       | `duration` (s)                                      | `questions`    |
| `sort`        | `duration` (s)                                      | `questions`    |
| `match`       | `duration` (s)                                      | `questions`    |
| `text`        | `duration` (s)                                      | `questions`    |
| `reveal`      | `duration` (s, durée du dévoilement), `revealMode` (`blur` par défaut, `zoom`) | `questions` |
| `intrus`      | `duration` (s), `speedBonus`, `shuffleChoices`      | `questions`    |
| `timeline`    | `duration` (s)                                      | `questions`    |
| `rafale`      | `duration` (s, pour toute la série)                 | `questions`    |
| `mixed`       | `speedBonus`, `shuffleChoices`, `revealMode` (appliqués aux questions du type concerné) | `questions`, chacune avec son `type` |

`QuizFormat.orderQuestions(liste, manche)` donne les questions dans l'ordre de jeu (tirage, puis ordre), et
`QuizFormat.choiceOrder(question, manche)` l'ordre d'affichage des propositions d'un QCM.

`reveal` (image qui se dévoile) se joue au buzzer comme `buzzer` ; `img` est obligatoire. L'image est nette à la fin de `duration`.

**Manche mixte (`mixed`)** : chaque question porte en plus un champ `"type"` parmi `buzzer`, `reveal`, `qcm`, `truefalse`,
`estimate`, `image`, `sky`, `skyid`, `trace`, `geo`, `order`, `sort`, `match`, `text`, `intrus`, `timeline`, `rafale` (`carte`, `grid` et `progressive` sont exclus ; type absent ou inconnu = `buzzer`).
Les champs de la question sont ceux de son type. Pendant la partie, les questions consécutives d'un même type forment
un « segment » joué comme une manche de ce type, sans écran « Manche terminée » entre deux segments.
`QuizFormat.questionType(question, manche)` donne le type effectif d'une question, et
`QuizFormat.effectiveRound(manche, question)` la manche équivalente (type et réglages) pour la jouer ou la vérifier.
Dans les autres manches, un champ `type` sur une question est ignoré et retiré.

```jsonc
{ "type": "mixed", "title": "Un peu de tout", "settings": { "speedBonus": true, "shuffleChoices": false, "revealMode": "blur" },
  "questions": [
    { "type": "qcm", "q": "Planète rouge ?", "choices": [ { "text": "Mars", "correct": true }, { "text": "Vénus", "correct": false } ] },
    { "type": "buzzer", "q": "Satellite de la Terre ?", "a": "La Lune" }
  ] }
```

`speedBonus` : une bonne réponse rapporte de 100 % des points (immédiate) à `speedFloor` % (à la fin de `duration`), arrondi,
au moins 1. `speedFloor` (0 à 100, 50 par défaut) est un réglage de la manche ; 100 = la vitesse ne compte pas.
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
  "notes": "",               // notes privées de l'animateur : seulement sur la télécommande, jamais à l'écran ni sur les téléphones
  "difficulty": 1,           // 1 facile, 2 moyenne, 3 difficile
  "points": null,            // points libres (0 à 10 000) ; null = difficulté × 10
  "img": null,               // image de la question (écran principal)
  "imgAnswer": null,         // image montrée avec la réponse
  "media": null,             // son ou vidéo (chemin media/…), joué sur l'écran principal ; pas pour progressive
  "tags": ["planètes", "famille"],  // mots-clés libres (12 au plus, 30 caractères chacun) : filtrer et retrouver dans l'éditeur
  "credit": "NASA/JPL",      // source ou crédit des images (200 caractères au plus), affiché en petit avec la réponse
  "special": "",             // "" | "bonus" (points doublés) | "bet" (question pariée) | "allin" (tout ou rien : ×3, une erreur coûte autant)
  "hint": ""                 // indice (200 caractères au plus) montré à l'équipe qui prend son joker indice
}
```

`meta.rules` et la `rules` d'une manche sont facultatifs (ajoutés en v1.1, `**gras**` et `*italique*` possibles).
`tags` et `credit` sont facultatifs (ajoutés en v1.1) : un quiz plus ancien reste valide, un lecteur plus ancien les ignore.
`special`, `duel`, `settings.jokerFifty` et `settings.jokerSecond` sont facultatifs (ajoutés en v1.3). Désactivés par
l'animateur (Paramètres › Jokers, Paramètres › Spéciaux), ils sont ignorés. L'ancien réglage `settings.jokers` (0 ou 1, tout ou rien)
est encore lu : 1 = un 50/50 et une deuxième chance.
`special: "allin"`, `hint`, `sudden`, `catchup`, `settings.jokerTime`, `jokerHint`, `jokerSteal`, `jokerShield` et
`finalBet` sont facultatifs (ajoutés en v1.3, deuxième temps) : un lecteur plus ancien les ignore (`allin` y devient une
question normale).

- Le texte n'est jamais interprété comme du HTML : `QuizFormat.formatText()` échappe tout, puis applique le gras, l'italique et les retours à la ligne.
- Les manches `progressive` affichent le texte brut, sans mise en forme.

### Champs propres à chaque type

**`qcm`**
```jsonc
"choices": [ { "text": "Mars", "correct": false }, { "text": "Jupiter", "correct": true } ],  // 2 à 4, plusieurs bonnes possibles
"duration": null             // s, null = durée de la manche
```
- Plusieurs `correct: true` : QCM à plusieurs bonnes réponses. Le joueur coche puis valide ; il marque
  `points × (bonnes cochées − fausses cochées) / nombre de bonnes` (au moins 1 point si le résultat est positif,
  0 sinon). La réponse n'est « juste » (série, statistiques) que si la sélection est exacte. Pas de joker 50/50.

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
- `log` : dégradé selon l'ordre de grandeur, pour les grands nombres. `"scoring": { "mode": "log", "full": 1.5, "zero": 10 }` :
  r = max(réponse / valeur, valeur / réponse) ; tous les points si r ≤ `full`, aucun si r ≥ `zero`, et entre les deux
  `points × (ln zero − ln r) / (ln zero − ln full)`, arrondi (au moins 1). La valeur exacte doit être positive ; une
  réponse nulle ou négative ne marque pas. `QuizFormat.estimateLogScore(question, réponse)` fait le calcul.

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
- Les téléphones affichent une grille de boutons, nommés A1, B1…, posée sur une version allégée de l'image
  (480 px, envoyée une fois par téléphone). `grid.phone: false` : grille seule, aucune image envoyée.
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
- `gradient` : tous les points (difficulté × 10, ou points libres) à moins de `radius`, puis linéairement de moins en moins
  jusqu'à 0 à la distance `outer` (arrondi à l'entier). Plusieurs joueurs peuvent marquer.

**`sky`** (carte du ciel : placer un objet du ciel)
```jsonc
"target": { "ra": 279.23, "dec": 38.78, "name": "Véga", "body": "" }, // position juste, en degrés (ascension droite 0-360, déclinaison -90..90)
"view": { "mode": "fixed", "ra": 275, "dec": 35, "fov": 40 }, // "free" | "fixed" | "eyepiece" ; fov = champ en degrés (10 à 180, oculaire 1 à 30)
"show": { "lines": true, "conNames": true, "starNames": false, "grid": false,
          "milkyway": true, "messier": false, "ngc": false, "planets": false, "mag": 5 },  // mag : étoiles jusqu'à cette magnitude (2 à 6, par demi-magnitude)
"site": { "on": false, "date": "", "lat": 43.6, "lon": 1.44, "place": "Toulouse", "horizon": false, "az": 180, "alt": 30 },
"scoring": { "mode": "gradient", "radius": 4, "outer": 25 },  // "closest" | "zone" | "gradient", rayons en degrés
"duration": null
```
- La carte est dessinée sur chaque appareil à partir de `vendor/sky-data.js` (aucune image envoyée).
  Projection stéréographique, nord en haut, est à gauche (comme le ciel vu de la Terre).
- `view.mode` :
  - `fixed` : le téléphone montre seulement le champ `fov` centré sur `view.ra` / `view.dec`, sans déplacement
    (plus facile) ; l'objet doit être dans ce champ (sinon l'éditeur prévient) ;
  - `free` : le joueur part de cette vue et peut se déplacer et zoomer sur tout le ciel (plus difficile) ;
  - `eyepiece` : oculaire de télescope (champ rond de `fov` 1 à 30°, réticule) qui part de `view.ra` / `view.dec` ;
    le joueur glisse pour pointer (pas de zoom, un « chercheur » 6 fois plus large) et la réponse est le centre du champ.
- `show` : ce qui est dessiné chez les joueurs (tracés et noms des constellations, noms des étoiles, quadrillage,
  Voie lactée, objets Messier, catalogue NGC / IC, et avec `site` le Soleil, la Lune et les planètes : `planets`) ;
  `mag` : étoiles jusqu'à cette magnitude (3 à 6).
- `site` (facultatif, `on: false` par défaut) : le ciel d'une date (`date` ISO en temps universel, ex.
  `"2026-12-07T21:00Z"`) et d'un lieu (`lat`, `lon` en degrés, est positif ; `place` : nom affiché). Les positions du
  Soleil, de la Lune et des planètes sont calculées par `js/sky-astro.js` (éléments képlériens approchés du JPL,
  sans Internet). `horizon: true` : vue depuis ce lieu (sol, horizon, points cardinaux), le regard tourné vers
  l'azimut `az` (0 = nord, 90 = est, 180 = sud) à la hauteur `alt` (-20 à 90°).
- `target.body` (facultatif) : `sun`, `moon`, `mercury`, `venus`, `mars`, `jupiter`, `saturn`, `uranus`, `neptune` ;
  `ra` / `dec` sont alors la position de l'astre à `site.date` (recalculée par l'éditeur quand la date change).
- La distance est l'angle sur la sphère céleste entre la réponse et `target`
  (`QuizFormat.skyScore(question, {ra, dec})` la renvoie avec les points gagnés).
- `closest`, `zone`, `gradient` : comme l'épingle, avec `radius` et `outer` en degrés.

**`skyid`** (quel astre ? : un astre entouré sur la carte, à reconnaître)
```jsonc
"target": { "ra": 88.79, "dec": 7.41, "name": "Bételgeuse", "body": "" }, // l'astre entouré (carte centrée dessus)
"view": { "mode": "fixed", "ra": 88.79, "dec": 7.41, "fov": 40 },        // "fixed" (carte) | "eyepiece" (oculaire)
"show": { … }, "site": { … },                                            // comme sky
"answerMode": "qcm",                                                     // "qcm" | "text"
"choices": [{ "text": "Bételgeuse", "correct": true }, { "text": "Rigel", "correct": false }],
"a": "", "accept": [],                                                   // "text" : réponse attendue (vide = target.name), variantes
"duration": null
```
- Se joue comme un QCM (`answerMode: "qcm"`, bonus de rapidité et mélange des propositions comme `qcm`) ou comme une
  réponse libre (`"text"`, petites fautes pardonnées, correction à la main possible).

**`trace`** (tracer la constellation : relier les étoiles)
```jsonc
"con": "Ori", "conName": "Orion",                // abréviation et nom (montré avec la réponse)
"figure": "simple",           // "simple" = figure habituelle (étoiles brillantes), "full" = tracé complet du catalogue ; absent = "full" si `lines` est rempli
"lines": [[88.79, 7.41, 81.28, 6.35], …],        // les bons traits : [ra1, dec1, ra2, dec2] en degrés, extrémités sur les étoiles du catalogue
"view": { "mode": "fixed", "ra": 83, "dec": 3, "fov": 45 }, // "fixed" | "free"
"show": { … }, "site": { … },                    // comme sky (les tracés des constellations ne sont jamais montrés aux joueurs)
"scoring": { "mode": "partial" },                // "partial" (part de bons traits) | "exact" (tout ou rien)
"duration": null
```
- Le joueur envoie ses traits (`[[ra1, dec1, ra2, dec2], …]`, 80 au plus). Un trait est bon si ses deux extrémités sont à
  moins de 0,4° de celles d'un bon trait, dans un sens ou dans l'autre (`QuizFormat.traceScore`).
- `partial` : points × F1 = 2 × bons / (nombre de bons traits + nombre de traits tracés) : les traits en trop comptent
  contre. `exact` : tous les points seulement si le tracé est parfait.

**`geo`** (géolocalisation : situer une photo ou une vidéo sur une carte)
```jsonc
"img": "images/i8f2.jpg",            // la photo à situer (ou "media": une vidéo), comme pour toute question
"map": "mars",                       // "lune" | "mars" | "terre" | "systeme-solaire" | "custom"
"mapImg": null,                      // "custom" : la carte importée (images/…)
"place": "Cratère Gale (Curiosity)", // nom du lieu, montré avec la réponse
"showNames": false,                  // noms des lieux connus dessinés sur la carte des joueurs
"pin": { "x": 0.8818, "y": 0.5255, "radius": 0.02, "outer": 0.1, "aspect": 0.5, "quality": "light" },
"scoring": { "mode": "gradient" },   // "closest" | "zone" | "gradient", comme l'épingle
"duration": null
```
- Cartes intégrées : `assets/maps/` (projection équirectangulaire, longitude 0 au centre ; `x` = (longitude + 180) / 360,
  `y` = (90 - latitude) / 180). Les lieux connus sont dans `js/geo-maps.js`. Chaque téléphone charge la carte depuis
  le site : rien n'est envoyé par la connexion de la partie.
- `custom` : la carte est une image du zip ; une version allégée (`pin.quality`) est mise dans `phone/…` à l'export.
- `pin` et `scoring` : comme l'épingle de `image` (même calcul, `QuizFormat.pinScore`).

**`order`** (remettre dans l'ordre)
```jsonc
"items": ["Mercure", "Vénus", "Terre"],    // 2 à 8, dans le BON ordre (mélangés pendant le jeu ; vides ignorés)
"scoring": { "mode": "partial" },           // "partial" : points × part d'éléments bien placés ; "exact" : tout ou rien
"duration": null
```

**`sort`** (classer dans des catégories)
```jsonc
"cats": ["Planète tellurique", "Géante gazeuse"],     // 2 ou 3 catégories (40 caractères au plus)
"items": [ { "text": "Mars", "cat": 0 }, { "text": "Jupiter", "cat": 1 } ],  // 2 à 12 éléments, `cat` = indice de la catégorie
"scoring": { "mode": "partial" },                    // "partial" : points × part d'éléments bien rangés ; "exact" : tout ou rien
"duration": null
```
- Les éléments sont présentés un par un, dans un ordre mélangé. Réponse d'un joueur : pour chaque élément (ordre de `items`), l'indice de la catégorie choisie.
- Une catégorie sans nom est une erreur ; moins de 2 éléments aussi.

**`grid`** (grille de catégories) : manche à thèmes comme `carte` (`themes`), questions de type buzzer (`q`, `a`, `difficulty`, `points`).
- Chaque thème est une colonne ; `QuizFormat.gridColumn(questions, manche)` en donne les cases (ordre de `draw.order`, limite `perTheme`, puis rangées par points croissants). `QuizFormat.gridQuestions(manche)` : toutes les cases.
- Une case vaut les points de sa question. L'équipe qui a la main choisit une case, la question se joue au buzzer, l'équipe qui trouve prend la main (personne ne trouve : la main reste).
- Plus de 6 colonnes ou de 6 lignes : avertissement (la grille devient difficile à lire).

**`match`** (associer)
```jsonc
"pairs": [ { "left": "Mars", "right": "Phobos" }, { "left": "Jupiter", "right": "Europe" } ],  // 2 à 6
"scoring": { "mode": "partial" },
"duration": null
```
- La colonne de droite est mélangée. Réponse d'un joueur : pour chaque élément de gauche, l'indice de la paire choisie à droite.
- `QuizFormat.sequenceScore(réponse, n)` donne la part de bonnes positions (ordre et association).
- `speedBonus` n'existe pas pour ces types ; une réponse parfaite rapporte tous les points.

**`text`** (réponse libre)
```jsonc
"a": "Neil Armstrong",
"accept": ["Armstrong"],    // autres réponses acceptées (facultatif)
"duration": null
```
- `QuizFormat.textAnswerMatches(question, réponse)` : comparaison sans majuscules, accents, ponctuation ni article
  initial, avec 1 faute tolérée à partir de 5 lettres et 2 à partir de 9. Pas de tolérance si la réponse contient un chiffre.
- Le maître du jeu peut corriger chaque verdict après la révélation.

**`intrus`** : se joue comme un QCM ; `correct` marque l'intrus (un seul).
```jsonc
"choices": [ { "text": "Mars", "correct": false }, { "text": "Pluton", "correct": true }, { "text": "Vénus", "correct": false } ],  // 3 ou 4
"duration": null
```

**`timeline`** (ligne du temps) : placer une année sur une frise.
```jsonc
"value": 1969,               // la bonne année
"unit": "",
"min": 1900, "max": 2030,    // bornes de la frise (facultatives, voir ci-dessous)
"scoring": { "mode": "gradient", "tolerance": 50, "toleranceType": "abs" },
"duration": null
```
- `gradient` : `points × (1 - écart / tolerance)`, arrondi, 0 au-delà de `tolerance` années.
- `closest` : la ou les réponses les plus proches marquent ; `zone` : toutes celles à moins de `tolerance` années.
- Avec `min` et `max`, les téléphones affichent un curseur entre ces bornes (la saisie au clavier reste possible) ;
  sans elles, seulement la saisie au clavier, et la frise de l'écran est calculée autour des réponses.

**`rafale`** (vrai/faux en rafale) : une série d'affirmations à enchaîner avant la fin du temps.
```jsonc
"statements": [ { "text": "Mars est rouge", "answer": true }, { "text": "La Lune est une étoile", "answer": false } ],  // 2 à 20
"duration": null
```
- Les points de la question sont partagés entre les affirmations : `points × bonnes / nombre d'affirmations`, arrondi.
  Une rafale vaut donc une question, comme les autres types. Chaque réponse part du téléphone dès qu'elle est
  donnée : une série non terminée compte quand même ses bonnes réponses.

## Partage sur le serveur

Les `.quiz.zip` déposés dans `quizzes/` sont proposés sur l'accueil du jeu. `node outils/liste-quiz.js` génère
`quizzes/index.json` : `[{ "file", "title", "author", "description", "playMode", "rounds", "questions" }]`.
Les noms de fichiers sont limités à lettres, chiffres, espaces, `.`, `-` et `_`.

## Pack de quiz

Un pack est un zip **sans** `quiz.json` à la racine, qui contient des `.quiz.zip` (rangés n'importe où dans le zip ;
100 quiz et 600 Mo au plus). Il peut contenir un `index.json` au format ci-dessus : il est fourni par
« Exporter en pack » pour pouvoir décompresser le pack tel quel dans `quizzes/`, mais n'est pas nécessaire à la lecture.
Le jeu (accueil) ajoute chaque quiz du pack à sa bibliothèque locale ; l'éditeur propose d'en ouvrir un ou de les réunir.

## Fusion de quiz

`QuizFormat.mergeQuizzes([{ quiz, images }, …], { title, keepDescription })` réunit plusieurs quiz en un seul :

- les manches sont mises à la suite, dans l'ordre de la liste ;
- le premier quiz donne les réglages, le barème, la roue, les compositions et la couverture ;
- titre par défaut : les titres joints par « + » ; description « Réunit : … » (sauf `keepDescription`) ;
- les id de manches, thèmes et questions déjà pris sont renouvelés ;
- un fichier (image, son, vidéo) dont le chemin est déjà pris par un autre contenu est renommé `dossier/q{n}-nom`,
  et les champs qui le citent (`img`, `imgAnswer`, `phoneImg`, `media`, `mapImg`) sont mis à jour.

Banque de quiz (facultative) : le même `.quiz.zip`, stocké par un connecteur qui respecte
[serveur/BANQUE-INTERFACE.md](../serveur/BANQUE-INTERFACE.md). Le connecteur refuse tout zip contenant autre chose que
`quiz.json`, des images (`.jpg .jpeg .png .webp .gif`), des sons et des vidéos (`.mp3 .ogg .m4a .wav .mp4 .webm`).

## Compatibilité

- Un lecteur doit ignorer les champs qu'il ne connaît pas. L'éditeur les conserve.
- Si `version` est plus récente que celle prise en charge, le fichier s'ouvre quand même, avec un avertissement.
- L'hébergement sur le serveur de l'association n'a besoin d'aucun code serveur : le navigateur lit le zip lui-même.
- On pourra plus tard servir les images directement depuis le zip, par exemple avec un petit script PHP.
