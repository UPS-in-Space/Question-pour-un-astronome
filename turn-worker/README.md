# Serveurs TURN : configuration sécurisée

Le jeu ne contient plus aucun identifiant TURN en clair. Il récupère les serveurs au
lancement depuis l'adresse indiquée dans [`../config/asso.js`](../config/asso.js) (`turnCredentialsUrl`),
ou, si elle est vide, dans [`../turn-config.js`](../turn-config.js) (`TURN_CREDENTIALS_URL`).
Les deux fichiers sont publics : on n'y met qu'une **adresse**, jamais une clé.

Pour vérifier le tout : écran de jeu → **Démarrer** → lien **Tester la connexion**.

## 1. Supprimer les anciens identifiants (indispensable)

Les anciens identifiants étaient dans le dépôt public : ils sont considérés comme compromis,
même après ce changement (ils restent dans l'historique Git).

1. Se connecter sur https://dashboard.metered.ca
2. **TURN Server → Credentials**
3. Supprimer l'identifiant dont le nom d'utilisateur commence par `0907d928…`

## 2. Créer un nouvel identifiant

1. **TURN Server → Credentials → Create Credential** (tous les champs sont facultatifs ;
   mettre un libellé comme `quiz-astro`).
2. Sur la ligne créée : **Get credential** → noter l'**API Key** de cet identifiant.
   Elle ne vaut que pour cet identifiant : le supprimer révoque aussi la clé.
3. Noter aussi le nom de l'application (le `xxx` de `https://xxx.metered.live`).

> Compter jusqu'à 2 minutes avant qu'un nouvel identifiant fonctionne.

## 3a. Option recommandée : Worker Cloudflare (gratuit)

La clé reste chez Cloudflare, jamais dans le dépôt.

1. Créer un compte sur https://dash.cloudflare.com → **Workers & Pages → Create → Create Worker**.
2. Nommer le Worker (ex. `astro-turn`), **Deploy**, puis **Edit code** : coller le contenu de
   [`worker.js`](worker.js) et **Deploy**.
3. **Settings → Variables and Secrets** :
   - `METERED_APP` (Text) : le nom de l'application Metered
   - `METERED_API_KEY` (**Secret**) : l'API Key de l'étape 2
   - `ALLOWED_ORIGINS` (Text) : `https://loxuskingstar.github.io` (ajouter
     `,http://localhost:5500` pour tester en local)
4. Copier l'URL du Worker (`https://astro-turn.<compte>.workers.dev`) dans
   `turnCredentialsUrl` de `config/asso.js` (ou `TURN_CREDENTIALS_URL` de `turn-config.js`), puis publier le site.

Vérification : ouvrir l'URL du Worker directement dans le navigateur doit répondre
`Forbidden` (normal, l'origine n'est pas le site du jeu). Depuis le jeu, la console
du navigateur ne doit plus afficher « TURN non configuré ».

**Changer de clé plus tard** : créer un nouvel identifiant dans Metered, remplacer le
secret `METERED_API_KEY` dans Cloudflare, supprimer l'ancien identifiant. Rien à republier.

## 3c. Sur le serveur de l'association (PHP)

Même principe que le Worker, avec [`turn-credentials.php`](turn-credentials.php) :

1. Copier `turn-credentials.php` sur le serveur, par exemple dans `/turn/`.
2. Créer **hors du dossier public** un fichier `turn-secrets.php` (le modèle est en tête du
   script) avec le nom de l'application Metered, la clé API et l'adresse du site du jeu.
3. Indiquer son chemin dans le script (`$secretsFile`) ou dans la variable d'environnement
   `QPA_TURN_SECRETS`.
4. Mettre l'adresse du script dans `turnCredentialsUrl` de `config/asso.js` (ou `TURN_CREDENTIALS_URL` de `turn-config.js`).

Vérification : ouvrir l'adresse du script dans le navigateur doit répondre `Forbidden`.
La réponse de Metered est gardée 5 minutes en cache sur le serveur.
Le fichier de secrets ne doit jamais être ajouté au dépôt Git.

## 3b. Option rapide (sans Worker)

Mettre directement dans `turn-config.js` :

```js
const TURN_CREDENTIALS_URL = "https://xxx.metered.live/api/v1/turn/credentials?apiKey=LA_CLE";
```

C'est la méthode prévue par Metered pour un site web, mais la clé est visible dans le
dépôt public. En cas d'abus, supprimer l'identifiant dans Metered et en créer un autre.

## Limites

Le navigateur doit recevoir les identifiants TURN pour s'en servir : quelqu'un de
déterminé peut toujours les lire pendant une partie. Le Worker empêche de les trouver dans
le code et de les réutiliser facilement. Garder un œil sur la consommation dans le
tableau de bord Metered et changer d'identifiant en cas de doute.

## Consommation (quota Metered)

Les téléphones sur le **même Wi-Fi** que l'écran de jeu se connectent en direct, sans relais :
ils ne consomment rien. Le relais ne sert qu'aux téléphones en 4G/5G ou sur un Wi-Fi qui bloque
les connexions directes.

L'écran de jeu mesure ce qui passe par le relais : **Paramètres (touche S) → Relais TURN**
(nombre d'appareils relayés et volume échangé). Pour réduire la consommation :

- inviter les joueurs à rejoindre le Wi-Fi de la salle (conseil affiché à l'inscription) ;
- dans l'éditeur, décocher « Image allégée sur les téléphones » pour les grilles, et garder la
  qualité « Très légère » pour les épingles (chaque image n'est envoyée qu'une fois par téléphone) ;
- les images, sons et vidéos des questions ne passent jamais par les téléphones.
