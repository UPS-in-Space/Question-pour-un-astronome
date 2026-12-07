# Banque de quiz - interface commune

Le jeu ne parle jamais directement à un stockage : il passe par cette interface. Chaque façon de stocker les quiz (fichier PHP autonome, Nextcloud, WebDAV…) est un **connecteur** qui répond exactement de la même manière. Le format des quiz est toujours le `.quiz.zip` décrit dans [docs/FORMAT-QUIZ.md](../docs/FORMAT-QUIZ.md).

La banque est **facultative**. Sans elle, le jeu fonctionne comme avant : fichiers `.quiz.zip` ouverts depuis l'ordinateur et dossier public `quizzes/`.

## Activation côté jeu

Dans `config/asso.js` :

```js
bank: { url: 'banque.php', name: 'Banque du club' }   // url '' ou bank absent = pas de banque
```

L'adresse peut être relative (même site, recommandé) ou absolue. Sur un autre site, le connecteur doit autoriser l'origine du jeu (CORS avec `credentials`) ; c'est déconseillé, car le cookie de session doit alors être `SameSite=None`.

## Échanges

- Requêtes HTTPS, réponses JSON en UTF-8 (sauf `get`, qui renvoie le zip).
- L'action est passée dans l'adresse : `banque.php?action=list`.
- Les lectures sont en `GET`, les écritures en `POST`.
- Session par cookie (`HttpOnly`, `Secure`, `SameSite=Strict`). Le navigateur l'envoie tout seul ; le jeu utilise `credentials: 'same-origin'` (ou `include` pour une banque sur un autre site).
- Chaque `POST` porte l'en-tête `X-QPA-CSRF` avec le jeton reçu par `info` ou `login`. Sans lui : erreur `csrf`.
- Corps des `POST` : JSON (`Content-Type: application/json`), sauf `put` (envoi du fichier, `multipart/form-data`).

### Réponse en cas de succès

```json
{ "ok": true, ... }
```

### Réponse en cas d'erreur

```json
{ "ok": false, "error": "auth_required", "message": "Connectez-vous pour voir la banque." }
```

`message` est en français et peut être affiché tel quel. Le code HTTP suit l'erreur.

| Code | HTTP | Sens |
|---|---|---|
| `bad_request` | 400 | Paramètre manquant ou mal formé |
| `auth_required` | 401 | Pas connecté (ou session expirée) |
| `bad_credentials` | 401 | Nom ou mot de passe faux |
| `forbidden` | 403 | Connecté, mais le rôle ne le permet pas |
| `csrf` | 403 | Jeton anti-falsification absent ou faux |
| `not_found` | 404 | Quiz ou compte introuvable |
| `conflict` | 409 | Nom de compte déjà pris, quiz modifié entre-temps |
| `too_large` | 413 | Fichier trop gros |
| `invalid_quiz` | 422 | Le zip n'est pas un quiz valide (détail dans `message`) |
| `rate_limited` | 429 | Trop de tentatives de connexion : attendre |
| `not_installed` | 503 | Banque pas encore installée (aucun compte) |
| `server` | 500 | Erreur du serveur (droits d'écriture, disque plein…) |

## Rôles

| Rôle | Peut |
|---|---|
| `reader` (lecteur) | Voir la liste, télécharger un quiz |
| `editor` (éditeur) | + envoyer, remplacer, supprimer un quiz, le rendre public ou non |
| `admin` | + gérer les comptes |

Pas d'inscription libre : l'admin crée les comptes.

## Actions

### `info` (GET, sans connexion)

```json
{ "ok": true, "api": 1, "name": "Banque du club", "connector": "autonome",
  "installed": true, "user": { "name": "camille", "role": "editor" }, "csrf": "…",
  "limits": { "maxBytes": 31457280 } }
```

`user` vaut `null` si personne n'est connecté. `installed: false` : aucun compte, l'installation reste à faire.

### `login` (POST)

Corps : `{ "user": "camille", "password": "…" }`. Réponse : `{ "ok": true, "user": {…}, "csrf": "…" }` (nouveau jeton). Après 5 échecs en 15 minutes depuis la même adresse : `rate_limited`.

### `logout` (POST)

Réponse : `{ "ok": true }`.

### `list` (GET, lecteur)

```json
{ "ok": true, "quizzes": [
  { "id": "a1b2c3d4e5f6", "title": "Le Système solaire", "author": "…", "description": "…",
    "playMode": "teams", "rounds": 5, "questions": 24, "bytes": 182044,
    "public": false, "updated": "2026-12-06T21:30:00Z", "updatedBy": "camille" } ] }
```

### `get` (GET, lecteur) : `?action=get&id=…`

Renvoie le fichier (`Content-Type: application/zip`). Erreur JSON si introuvable.

### `put` (POST multipart, éditeur)

Champs : `file` (le `.quiz.zip`), `id` (facultatif : remplace ce quiz), `public` (`1` ou `0`, facultatif). Le connecteur **vérifie chaque zip avant de l'écrire** :

- taille maximale (`limits.maxBytes`), et taille décompressée limitée (protection contre les « bombes zip ») ;
- `quiz.json` présent et lisible, avec au moins une manche ;
- seulement des images (`.jpg .jpeg .png .webp .gif`), sons et vidéos (`.mp3 .ogg .m4a .wav .mp4 .webm`) et `quiz.json` : aucun autre fichier (exécutable, page web, script) ;
- aucun chemin dangereux (`..`, chemin absolu) ;
- le nom du fichier stocké est refait par le serveur (l'identifiant), jamais celui envoyé.

Réponse : `{ "ok": true, "id": "…", "replaced": false }`.

### `delete` (POST, éditeur)

Corps : `{ "id": "…" }`. Le quiz part dans une corbeille (gardé 30 jours). Réponse : `{ "ok": true }`.

### `public` (POST, éditeur)

Corps : `{ "id": "…", "public": true }`. Un quiz public apparaît dans `catalog`, sans connexion.

### `catalog` (GET, sans connexion)

Même format que `quizzes/index.json` (liste des quiz publics), pour l'écran d'accueil du jeu. Chaque entrée a en plus `"id"`. Téléchargement : `catalog_get&id=…` (sans connexion, quiz publics seulement).

### Comptes (admin)

| Action | Méthode | Corps | Réponse |
|---|---|---|---|
| `users` | GET | - | `{ "users": [ { "name", "role", "created" } ] }` |
| `user_create` | POST | `{ "name", "password", "role" }` | `{ "ok": true }` |
| `user_password` | POST | `{ "name", "password" }` | `{ "ok": true }` (aussi pour soi-même, sans être admin : `name` = soi) |
| `user_delete` | POST | `{ "name" }` | `{ "ok": true }` (impossible de supprimer le dernier admin) |

Mots de passe : 10 caractères minimum, enregistrés chiffrés (`password_hash`). Noms : lettres, chiffres, `.`, `-`, `_`, 2 à 40 caractères.

## Connecteurs

| Connecteur | État | Fichier |
|---|---|---|
| Fichiers locaux (ouvrir / exporter) | intégré au jeu | - |
| Dossier public `quizzes/` + `index.json` | intégré au jeu | `outils/liste-quiz.js` |
| **Autonome** (PHP, hébergement mutualisé) | écrit, à tester sur le serveur | `serveur/banque.php` |
| Nextcloud, WebDAV, Google Drive | idées | à écrire en respectant cette interface |

Un nouveau connecteur doit répondre aux mêmes actions avec les mêmes formats : le jeu et l'éditeur n'ont rien à changer.
