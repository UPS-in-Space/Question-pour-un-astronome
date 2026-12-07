# Serveurs TURN : configuration sécurisée

Le jeu ne contient aucun identifiant TURN en clair. Il récupère les serveurs au
lancement depuis l'adresse indiquée dans [`../config/asso.js`](../../config/asso.js) (`turnCredentialsUrl`),
ou, si elle est vide, dans [`config/turn-config.js`](../../config/turn-config.js) (`TURN_CREDENTIALS_URL`).
Les deux fichiers sont publics : on n'y met qu'une **adresse**, jamais une clé.

Cette adresse est celle d'un petit relais (Worker Cloudflare ou script PHP) qui garde la clé
du fournisseur TURN et renvoie au jeu la liste des serveurs (`[{ urls, username, credential }, …]`).

Fournisseur utilisé : **[turnix.io](https://turnix.io)** (serveurs en Europe). Les deux relais savent
aussi parler à **Metered** : il suffit de remplir ses réglages à la place de ceux de turnix.

Pour vérifier le tout : `installation.html`, ou écran de jeu → **Démarrer** → **Tester la connexion**.

## 1. Obtenir le jeton turnix.io

1. Se connecter sur https://turnix.io → tableau de bord → **API** → créer un jeton.
2. Le garder de côté : il ne va **que** dans les secrets du Worker ou dans le fichier de secrets PHP.
   Jamais dans le dépôt, `config/turn-config.js` ou `config/asso.js`.

turnix.io refuse les appels venant directement d'un navigateur : un relais (3a ou 3c) est obligatoire.

## 3a. Option recommandée : Worker Cloudflare (gratuit)

Le jeton reste chez Cloudflare, jamais dans le dépôt.

1. Créer un compte sur https://dash.cloudflare.com → **Workers & Pages → Create → Create Worker**
   (ou reprendre le Worker existant, ex. `astro-turn`).
2. **Edit code** : coller le contenu de [`worker.js`](worker.js) et **Deploy**.
3. **Settings → Variables and Secrets** :
   - `TURNIX_TOKEN` (**Secret**) : le jeton turnix.io
   - `ALLOWED_ORIGINS` (Text) : `https://ups-in-space.github.io` (domaine seul, sans le chemin ; ajouter
     `,http://localhost:5500` pour tester en local)
   - `TURN_REGION` (Text, facultatif) : région des serveurs, `eu-central` par défaut. Sans elle, turnix choisirait
     d'après l'adresse de Cloudflare (souvent `us-west`), et ces serveurs ne répondent pas depuis la France.
   - `TURN_TTL` (Text, facultatif) : durée de vie des identifiants en secondes (défaut 21600 = 6 h,
     plus longue qu'une soirée : une connexion ouverte garde ses identifiants jusqu'au bout)
4. Copier l'URL du Worker (`https://astro-turn.<compte>.workers.dev`) dans
   `turnCredentialsUrl` de `config/asso.js` (ou `TURN_CREDENTIALS_URL` de `config/turn-config.js`), puis publier le site.
   Si l'adresse du Worker ne change pas, il n'y a rien à republier.

Vérification : ouvrir l'URL du Worker directement dans le navigateur doit répondre
`Forbidden` (normal, l'origine n'est pas le site du jeu). Depuis le jeu, le test de connexion doit
afficher « Identifiants du relais TURN » et « Relais TURN joignable » en vert.
Un jeton refusé donne `Erreur turnix.io (401)`.

**Changer de jeton plus tard** : en créer un nouveau dans turnix.io, remplacer le secret
`TURNIX_TOKEN` dans Cloudflare, supprimer l'ancien jeton. Rien à republier.

**Relais de secours (facultatif)** : définir aussi `METERED_APP` (Text, le `xxx` de `https://xxx.metered.live`) et
`METERED_API_KEY` (**Secret**, l'API Key d'un identifiant TURN Metered). Le Worker essaie turnix.io, puis Metered si
turnix ne répond pas (panne, quota épuisé). Sans `TURNIX_TOKEN`, Metered est utilisé seul.

## 3c. Sur le serveur de l'association (PHP)

Même principe que le Worker, avec [`turn-credentials.php`](turn-credentials.php) :

1. Copier `turn-credentials.php` sur le serveur, par exemple dans `/turn/`.
2. Créer **hors du dossier public** un fichier `turn-secrets.php` (le modèle est en tête du
   script) avec `turnix_token` et l'adresse du site du jeu (`allowed_origins`).
3. Indiquer son chemin dans le script (`$secretsFile`) ou dans la variable d'environnement
   `QPA_TURN_SECRETS`.
4. Mettre l'adresse du script dans `turnCredentialsUrl` de `config/asso.js` (ou `TURN_CREDENTIALS_URL` de `config/turn-config.js`).

Vérification : ouvrir l'adresse du script dans le navigateur doit répondre `Forbidden`.
La réponse du fournisseur est gardée 5 minutes en cache sur le serveur.
Le fichier de secrets ne doit jamais être ajouté au dépôt Git.
Script jamais exécuté sur un vrai serveur (pas de PHP sur le poste de développement) : à tester à l'installation.

## 3b. Option rapide (sans relais, Metered seulement)

Avec Metered, on peut mettre directement dans `config/turn-config.js` :

```js
const TURN_CREDENTIALS_URL = "https://xxx.metered.live/api/v1/turn/credentials?apiKey=LA_CLE";
```

La clé est alors visible dans le dépôt public. Impossible avec turnix.io (jeton secret, appel refusé
depuis un navigateur).

## Limites

Le navigateur doit recevoir les identifiants TURN pour s'en servir : quelqu'un de
déterminé peut toujours les lire pendant une partie. Ils expirent seuls (`TURN_TTL`) et le relais
empêche de trouver le jeton dans le code. Garder un œil sur la consommation dans le
tableau de bord du fournisseur et changer de jeton en cas de doute.

## Consommation (quota du fournisseur)

Les téléphones sur le **même Wi-Fi** que l'écran de jeu se connectent en direct, sans relais :
ils ne consomment rien. Le relais ne sert qu'aux téléphones en 4G/5G ou sur un Wi-Fi qui bloque
les connexions directes.

L'écran de jeu mesure ce qui passe par le relais : **Paramètres (touche S) → Relais TURN**
(nombre d'appareils relayés et volume échangé). À comparer chaque mois avec le tableau de bord turnix.io.
Pour réduire la consommation :

- inviter les joueurs à rejoindre le Wi-Fi de la salle (conseil affiché à l'inscription) ;
- dans l'éditeur, décocher « Image allégée sur les téléphones » pour les grilles, et garder la
  qualité « Très légère » pour les épingles (chaque image n'est envoyée qu'une fois par téléphone) ;
- les images, sons et vidéos des questions ne passent jamais par les téléphones.
