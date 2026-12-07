# Installer le jeu sur le serveur de l'association

Le jeu est un **site statique** : le navigateur fait tout. Un simple hébergement de pages suffit (même GitHub Pages). Tout ce qui suit est **facultatif** et s'ajoute par étapes ; à chaque étape, le jeu continue de marcher sans la suivante.

| Étape | Apporte | Demande |
|---|---|---|
| 1. Copier le site en HTTPS | Le jeu à votre adresse | N'importe quel hébergement + certificat |
| 2. Relais TURN | Téléphones en 4G et Wi-Fi publics | Compte chez un fournisseur TURN, ou PHP |
| 3. Banque de quiz | Quiz privés, comptes, envoi depuis l'éditeur | PHP 7.4+ avec l'extension zip |
| 4. Serveur PeerJS | Ne plus dépendre du serveur public gratuit | Node.js (VPS) |
| 5. Relais coturn | Ne plus dépendre d'un quota mensuel | VPS avec ports UDP ouverts |

Après chaque étape : ouvrir **`installation.html`** sur le serveur. La page vérifie HTTPS, types de fichiers, en-têtes de sécurité, connexion PeerJS, relais TURN et banque.

---

## 1. Copier le site

1. Copier tout le dossier du jeu (sauf `tests/` et `.github/`, inutiles en ligne) dans le dossier public, par exemple `/www/quiz/`.
2. **HTTPS obligatoire** (certificat Let's Encrypt, souvent un bouton chez l'hébergeur). Sans HTTPS : pas d'écran qui reste allumé, pas de copie hors ligne, sons limités sur iPhone.
3. Choisir l'adresse définitive (ex. `quiz.mon-asso.fr`) **avant** d'imprimer des QR codes ou des affiches.
4. Copier `serveur/htaccess-exemple` sous le nom `.htaccess` (Apache). Il force le HTTPS, pose les en-têtes de sécurité, corrige les types de fichiers et **bloque les dossiers internes** (`serveur/`, `serveur/turn-worker/`, `tests/`, `outils/`). Y ajouter l'adresse TURN dans `connect-src`.
5. Mettre le nom et le logo de l'association dans `config/asso.js`.
6. À chaque mise en ligne : `node outils/maj-version.js <version>` (les navigateurs prennent alors la nouvelle version), puis `installation.html`.

**Ancienne adresse sur GitHub Pages** : remplacer le contenu de la branche publiée par `serveur/redirection-github-pages/index.html`, copié aussi sous le nom `404.html` ; mettre la nouvelle adresse dans la balise `qpa-new-home`. Les anciens liens et QR codes (`buzzer.html?code=…`) arrivent au bon endroit.

**Hors ligne** : une fois une page ouverte en HTTPS, le site est gardé en copie de secours dans le navigateur. Si Internet est lent ou coupé, les pages se chargent quand même (la mise en relation des téléphones a toujours besoin d'Internet). Désactivable : `offlineCache: false` dans `config/asso.js`.

## 2. Relais TURN

Voir [serveur/turn-worker/README.md](turn-worker/README.md). Deux façons : Worker Cloudflare (gratuit), ou `serveur/turn-worker/turn-credentials.php` sur le serveur. Dans les deux cas, le secret reste hors du site public et n'est **jamais** mis dans le dépôt.

**Suivre la consommation** chaque mois (section « Consommation » du même fichier). La télécommande affiche pendant la partie les données échangées et le nombre de téléphones passant par le relais.

## 3. Banque de quiz (`serveur/banque.php`)

Tout ce qui est dans `quizzes/` est téléchargeable par n'importe qui, réponses comprises. Les quiz à garder privés vont dans la banque.

1. Copier `serveur/banque.php` **à côté de `index.html`**.
2. Vérifier `DATA_DIR` en haut du fichier : par défaut `../qpa-banque-donnees`, c'est-à-dire **à côté** du dossier du site, donc pas accessible depuis le web. Le dossier doit être accessible en écriture par PHP.
3. Ouvrir `https://…/banque.php?action=install` : la page vérifie HTTPS, PHP, l'extension zip et les droits, puis crée le compte administrateur.
4. Dans `config/asso.js` : `bank: { url: 'banque.php', name: 'Banque du club' }`.
5. Créer les comptes sur `banque.php?action=admin` :
   - **lecteur** : ouvre les quiz (animateurs) ;
   - **éditeur** : envoie, remplace, supprime, rend public ;
   - **administrateur** : gère les comptes.

Ensuite : bouton « Banque du club » sur l'accueil du jeu, et « Ouvrir depuis la banque » / « Envoyer dans la banque » dans le menu « Plus » de l'éditeur. Un quiz marqué **public** apparaît sur l'accueil sans connexion (comme ceux de `quizzes/`).

Sécurité : mots de passe chiffrés (`password_hash`), session `HttpOnly` + `Secure` + `SameSite=Strict`, jeton anti-falsification, 5 essais de connexion par quart d'heure, chaque zip contrôlé avant écriture (taille, `quiz.json`, seulement images, sons et vidéos, aucun chemin dangereux), journal des actions (`journal.log`), corbeille de 30 jours. L'interface est décrite dans [BANQUE-INTERFACE.md](BANQUE-INTERFACE.md) : d'autres connecteurs (Nextcloud, WebDAV…) peuvent la reprendre sans toucher au jeu.

> Note : `banque.php` n'a pas encore été exécuté sur un vrai serveur PHP (pas de PHP sur le poste de développement). La partie navigateur est testée avec un faux connecteur (`tests/mock-banque.js`). À tester à l'installation.

## 4. Serveur de mise en relation PeerJS (Node.js)

Par défaut le jeu utilise le serveur public gratuit de PeerJS ; s'il tombe, plus aucune partie n'est possible.

```sh
cd serveur/peerserver
npm install
PORT=9000 npm start
```

Mettre devant un proxy HTTPS qui transmet les WebSocket (Apache `mod_proxy_wstunnel`, Nginx, Caddy…), puis dans `config/asso.js` :

```js
peerServer: { host: 'peer.mon-asso.fr', port: 443, path: '/', secure: true }
```

et ajouter `https://peer.mon-asso.fr wss://peer.mon-asso.fr` à `connect-src` dans `.htaccess`. Pour qu'il redémarre seul : un service `systemd` ou `pm2`.

## 5. Tout en une commande (VPS avec Docker)

`serveur/docker/` : site + banque (Apache, PHP), serveur PeerJS et HTTPS automatique (Caddy) ; relais **coturn** en option (`turnserver.conf`, ports UDP 3478 et 49160 à 49200 à ouvrir). Mode d'emploi en tête de `docker-compose.yml`.

> Écrit d'après la documentation des images, pas encore lancé : à vérifier à la première installation.

## Sauvegardes

À sauvegarder régulièrement (par exemple chaque semaine, et avant chaque mise à jour) :

- le dossier `quizzes/` (quiz publics) ;
- le dossier de la banque (`DATA_DIR` : quiz, comptes, corbeille, journal) ;
- `config/asso.js` ;
- les fichiers de secrets (TURN, `turnserver.conf` rempli), **jamais** dans le dépôt.

Exemple (cron, tous les lundis à 4 h) :

```sh
0 4 * * 1 tar czf /sauvegardes/qpa-$(date +\%F).tgz /home/asso/www/quiz/quizzes /home/asso/www/quiz/config /home/asso/www/qpa-banque-donnees
```

## Entretien

- Après chaque mise à jour du site : `installation.html`, puis une partie d'essai avec un téléphone en 4G.
- Chaque mois : consommation TURN, journal de la banque (`journal.log`), espace disque.
- Mentions légales et données personnelles : le jeu ne stocke que des noms d'équipe (sur l'ordinateur de l'écran de jeu) et, si la banque est installée, des noms de compte. Rien d'autre n'est envoyé au serveur.
