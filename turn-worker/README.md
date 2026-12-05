# Serveurs TURN : configuration sécurisée

Le jeu ne contient plus aucun identifiant TURN en clair. Il récupère les serveurs au
lancement depuis l'adresse indiquée dans [`../turn-config.js`](../turn-config.js).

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
   `TURN_CREDENTIALS_URL` de `turn-config.js`, puis publier le site.

Vérification : ouvrir l'URL du Worker directement dans le navigateur doit répondre
`Forbidden` (normal, l'origine n'est pas le site du jeu). Depuis le jeu, la console
du navigateur ne doit plus afficher « TURN non configuré ».

**Changer de clé plus tard** : créer un nouvel identifiant dans Metered, remplacer le
secret `METERED_API_KEY` dans Cloudflare, supprimer l'ancien identifiant. Rien à republier.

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
