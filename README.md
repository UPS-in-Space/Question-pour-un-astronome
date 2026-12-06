<p align="center">
  <img src="logo.png" alt="Questions pour un Astronome" width="220">
</p>

<h1 align="center">Questions pour un Astronome</h1>

<p align="center">
  Un jeu de quiz en direct pour les soirées d'astronomie : un grand écran, des téléphones en guise de buzzers,
  et un animateur qui mène la partie.<br>
  Rien à installer : tout se passe dans le navigateur.
</p>

<p align="center">
  <a href="https://loxuskingstar.github.io/Question-pour-un-astronome/"><b>▶ Jouer maintenant</b></a>
</p>

---

## Sommaire

1. [En bref](#en-bref)
2. [Lancer une partie en 5 minutes](#lancer-une-partie-en-5-minutes)
3. [Le déroulement d'une partie](#le-déroulement-dune-partie)
4. [Créer ses propres quiz](#créer-ses-propres-quiz)
5. [Personnaliser pour son association](#personnaliser-pour-son-association)
6. [Héberger sa propre version](#héberger-sa-propre-version)
7. [Réseau : bon à savoir](#réseau--bon-à-savoir)
8. [Fichiers du projet](#fichiers-du-projet)
9. [Navigateurs compatibles](#navigateurs-compatibles)
10. [Vos données](#vos-données)
11. [Tests](#tests)
12. [Documentation détaillée](#documentation-détaillée)
13. [Feuille de route](#feuille-de-route)

---

## En bref

| | Page | Sur quel appareil | Rôle |
|---|---|---|---|
| 🖥️ | `index.html` | Ordinateur branché au vidéoprojecteur ou à la TV | L'écran de jeu, vu par toute la salle |
| 📱 | `buzzer.html` | Le téléphone de chaque équipe | Buzzer et réponses (ouvert en scannant le QR code) |
| 🎛️ | `master.html` | Le téléphone de l'animateur (facultatif) | Télécommande : valider, révéler, passer à la suite |
| ✏️ | `editor.html` | Un ordinateur | Éditeur pour créer ses propres quiz |

**Ce qu'il faut :** un ordinateur avec un grand écran, une connexion Internet, et un téléphone par équipe.
Aucune application, aucun compte : les téléphones rejoignent la partie avec un QR code et un code à 5 chiffres.

**Ce qu'on y trouve :**

- 🏆 Un quiz d'astronomie prêt à jouer en 3 manches (qualifications, thèmes « à la carte », jeu décisif).
- ✏️ Un éditeur pour créer ses quiz, avec 11 types de manches (buzzer, QCM, vrai ou faux, estimation, placer sur une image, remettre dans l'ordre, associer, réponse libre, image qui se dévoile…), des manches mixtes qui mélangent les types, et des sons ou vidéos dans les questions.
- 🎛️ Une télécommande pour animer debout, loin de l'ordinateur, avec ses notes d'animateur sous les yeux.
- 🎉 De l'ambiance : effets sonores, réactions emoji, avatars, jokers, question bonus ×2, podium et statistiques.
- 🧑‍🤝‍🧑 Un mode « chacun pour soi », un mode entraînement et un mode stand (la partie tourne toute seule).
- 🔁 De la robustesse : reprise de la partie après un rechargement, reconnexion automatique des téléphones, annulation de la dernière décision, question ratée que l'on peut passer, nouvelle partie sans recharger, test de la connexion avant la soirée.

---

## Lancer une partie en 5 minutes

1. **Ouvrir le jeu** sur l'ordinateur relié au grand écran, puis cliquer sur **Démarrer**.
2. **Faire rejoindre les équipes** : chacune scanne le QR code affiché, entre son nom d'équipe, choisit un avatar et appuie sur **Jouer**.
   Les équipes apparaissent à l'écran au fur et à mesure. Le lien **Tester la connexion** (sous le QR code) vérifie Internet et le relais TURN en quelques secondes.
3. *(Facultatif)* **Prendre la télécommande** : ouvrir `master.html` sur son téléphone, entrer le code du salon et le code télécommande (touche **P** sur l'écran de jeu pour l'afficher).
4. **Régler la partie** avec le bouton **Paramètres** : nombre de questions, minuteurs, règles, sons…
5. **Voir les règles**, puis jouer !

> 💡 **Astuce :** demandez aux joueurs de se connecter au Wi-Fi de la salle, comme l'ordinateur. Les téléphones communiquent alors en direct avec l'écran, plus vite et sans consommer le quota du relais TURN.

### Pendant la partie

- **Une équipe buzze** : son nom s'affiche, elle répond à voix haute, l'animateur clique **Vrai** ou **Faux** (écran ou télécommande).
- **Questions où tout le monde répond** (QCM, estimation…) : chaque équipe répond sur son téléphone, puis l'animateur clique **Révéler**.
- **Une erreur ?** **Annuler la décision** (bouton, télécommande ou `Ctrl + Z`) remet la question en jeu.
- **Une question ratée ou mal formulée ?** **Passer la question** (deux appuis, écran ou télécommande) : aucun point, rien dans les statistiques.
- **Fin de partie :** depuis le podium, **Rejouer** (mêmes équipes, scores à zéro), **Nouvelle partie** (les téléphones rejoignent à nouveau) ou **Accueil** (changer de quiz), sans recharger la page.

> 📄 Un mémo d'une page à imprimer pour l'animateur : [MEMO-ANIMATEUR.md](MEMO-ANIMATEUR.md).

**Raccourcis clavier de l'écran de jeu**

| Touche | Action | Touche | Action |
|---|---|---|---|
| `S` | Paramètres | `T` | Pause du minuteur |
| `M` | Couper / remettre le son | `O` | Ouvrir les buzzers |
| `E` | Pause / entracte | `P` | Afficher le code télécommande |
| `B` | Question bonus ×2 | `L` | Lire le son / la vidéo de la question |
| `Ctrl + Z` | Annuler la décision | `Espace` | Dévoiler le texte (jeu décisif) |

---

## Le déroulement d'une partie

**Quiz de base** (celui qui se lance par défaut) :

| Manche | Principe |
|---|---|
| **1. Qualifications** | Questions au buzzer. Le premier qui buzze répond ; une mauvaise réponse laisse la main aux autres. |
| **2. À la carte** | Chaque équipe choisit à son tour un thème sur son téléphone (la dernière au classement choisit en premier). Les autres peuvent « voler » la question. |
| **3. Jeu décisif** | De longues énigmes (« Je suis… ») qui se dévoilent petit à petit, jusqu'à ce qu'une équipe buzze et trouve. |

Les questions valent 1, 2 ou 3 points selon leur difficulté, et le tirage mélange les niveaux.
Une égalité avant la manche 2 se règle par une question de départage.

**Quiz personnalisé :** les manches créées dans l'éditeur s'enchaînent dans l'ordre, avec un écran « Manche terminée » entre chacune, puis le podium.
Dans une **manche mixte**, les types de questions se suivent sans écran intermédiaire (par exemple deux QCM, puis une question au buzzer).

**À la fin :** podium, statistiques (question la plus ratée, buzz le plus rapide, plus longue série…), et un récapitulatif de ses réponses sur chaque téléphone.
**Exporter les résultats** télécharge le détail de la partie.

---

## Créer ses propres quiz

Ouvrir l'**éditeur** (`editor.html`, ou le lien **Éditeur de quiz** sur l'accueil).

1. **Commencer** : partir de zéro, ouvrir un quiz existant (`.quiz.zip`), ou importer le quiz de base pour le modifier.
2. **Ajouter des manches**, puis des questions dans chaque manche. Chaque question peut avoir une image, un son ou une vidéo, une anecdote affichée avec la réponse, une difficulté ou des points libres,
   et des **notes de l'animateur** (réponses acceptées, prononciation…) visibles seulement sur la télécommande.
3. **Tester** : le bouton ▶ ouvre un aperçu avec des équipes fictives, pour tout le quiz, une manche ou une seule question.
4. **Vérifier** : la liste des problèmes (réponse manquante, image introuvable…). Un clic sur une ligne y emmène.
5. **Exporter le .zip** : c'est **ce fichier** qu'il faut garder et partager. Le brouillon n'est enregistré que dans ce navigateur, sur cet ordinateur.

Pour jouer le quiz : sur l'accueil du jeu, **Jouer un quiz personnalisé (.zip)**, puis choisir le fichier.

**Types de manches disponibles**

| Les équipes buzzent | Tout le monde répond sur son téléphone |
|---|---|
| Buzzer classique | QCM rapide |
| À la carte (thèmes) | Vrai ou faux |
| Texte progressif | Estimation (le plus proche gagne) |
| Image qui se dévoile (flou ou zoom) | Placer sur l'image (grille ou épingle) |
| | Remettre dans l'ordre |
| | Associer |
| | Réponse libre (fautes de frappe tolérées, correction possible par l'animateur) |

Et la **manche mixte**, qui mélange librement tous ces types (sauf « À la carte » et « Texte progressif »).

L'éditeur sait aussi importer des questions depuis d'autres quiz et imprimer le quiz, avec ou sans les réponses.

> 📄 Le format du fichier `.quiz.zip` est décrit dans [FORMAT-QUIZ.md](FORMAT-QUIZ.md).

---

## Personnaliser pour son association

Tout se fait en déposant ou en modifiant quelques fichiers, sans programmer. Le principal est **[config/asso.js](config/asso.js)**, commenté ligne par ligne :

```js
window.QPA_CONFIG = {
    association: { name: 'Mon asso', logo: 'assets/mon-logo.png', url: 'https://mon-asso.fr' },
    adaptedBy: 'Mon asso',            // obligatoire si vous modifiez le jeu
    sourceUrl: 'https://github.com/mon-asso/mon-fork',
    accentColor: '#4FC3F7',           // '' = jaune de la charte
    turnCredentialsUrl: '',           // adresse qui fournit les identifiants TURN
    peerServer: null                  // votre propre serveur PeerJS (facultatif)
};
```

| Je veux… | Comment |
|---|---|
| **Afficher le logo de mon association** | Déposer le fichier dans `assets/` et indiquer son chemin dans `config/asso.js` (`association.logo`). Il s'affiche en haut à droite de l'écran de jeu et sur l'accueil. |
| **Changer la couleur d'accent** | `accentColor` dans `config/asso.js`. |
| **Signer ma version** | `adaptedBy` et `sourceUrl` dans `config/asso.js` : ils apparaissent dans l'encart « À propos ». |
| **Ajouter une mascotte** | Déposer `assets/mascotte.png` (affichée en bas à droite de l'écran de jeu). |
| **Changer les couleurs** | Modifier les variables en haut de [theme.css](theme.css) (`--navy`, `--slate`, `--ink`, `--cream`, `--sun`…). |
| **Changer le quiz de base** | Modifier [questions.js](questions.js) : une ligne par question (`q` question, `a` réponse, `d` anecdote, `pts` points). Ou, plus simple : créer un quiz dans l'éditeur. |
| **Proposer des quiz en un clic sur l'accueil** | Déposer les `.quiz.zip` dans [quizzes/](quizzes/), puis lancer `node outils/liste-quiz.js` (voir [quizzes/LISEZMOI.md](quizzes/LISEZMOI.md)). ⚠️ Ces quiz sont publics, réponses comprises. |
| **Régler les valeurs par défaut** | Bouton **Paramètres** : les réglages sont mémorisés sur l'ordinateur. |

> 🚧 **Bientôt :** une banque de questions sécurisée sur le serveur de l'association. Voir la [feuille de route](#feuille-de-route).

---

## Héberger sa propre version

Le jeu est un **site statique** : de simples fichiers HTML, CSS et JavaScript, sans compilation ni base de données.

### Le plus simple : GitHub Pages

1. **Forker** ce dépôt sur GitHub, puis adapter [config/asso.js](config/asso.js).
2. Dans le fork : **Settings › Pages**, source **Deploy from a branch**, branche `main`, dossier `/ (root)`.
3. Le jeu est en ligne à l'adresse `https://<votre-compte>.github.io/Question-pour-un-astronome/`.
4. Configurer le relais TURN (voir [la section suivante](#réseau--bon-à-savoir)).

### Sur le serveur de son association

Copier tous les fichiers dans un dossier du site, **en HTTPS**. C'est tout : aucun langage serveur n'est nécessaire pour jouer.
Le seul fichier PHP, facultatif, sert à cacher les identifiants TURN ([turn-worker/README.md](turn-worker/README.md), section 3c).
Un exemple d'en-têtes de sécurité (HTTPS forcé, CSP…) pour Apache est dans [serveur/htaccess-exemple](serveur/htaccess-exemple).

### En local, pour tester ou modifier

```bash
# depuis le dossier du projet, avec Python…
python -m http.server 8000
# …ou avec Node.js
npx serve .
```

Puis ouvrir `http://localhost:8000`. Les pages ne fonctionnent pas en double-cliquant sur le fichier : il faut passer par un petit serveur.

### Après chaque modification

```bash
node outils/maj-version.js 2026.12.07-1   # un nouveau numéro de version, au choix
```

Ce numéro force les navigateurs à recharger les fichiers à jour. Les téléphones et la télécommande restés sur une ancienne version se rechargent seuls en rejoignant la partie.

---

## Réseau : bon à savoir

Les téléphones se connectent directement à l'écran de jeu (WebRTC, via la bibliothèque PeerJS). Rien ne passe par un serveur de jeu.

- **Sur le même Wi-Fi** : connexion directe, rapide, sans rien consommer.
- **Avant la soirée** : **Tester la connexion** (écran d'inscription des équipes) vérifie l'accès à Internet, au serveur de mise en relation et au relais TURN.
- **Un téléphone n'arrive pas à se connecter ?** Il affiche un conseil adapté (pas de réseau, code du salon à vérifier, essayer la 4G…) et réessaie tout seul.
- **En 4G ou sur un réseau restrictif** : il faut un **relais TURN**, qui fait transiter les données. Le jeu utilise [Metered](https://www.metered.ca/) (offre gratuite limitée).
- **Configuration** : l'adresse du relais se règle dans [config/asso.js](config/asso.js) (`turnCredentialsUrl`) ou, à défaut, dans [turn-config.js](turn-config.js). Le guide pas à pas (Worker Cloudflare gratuit ou script PHP) est dans [turn-worker/README.md](turn-worker/README.md).

> ⚠️ **N'écrivez jamais d'identifiants TURN en clair dans le code** : le dépôt est public, n'importe qui pourrait épuiser votre quota.

Une partie consomme peu : les images restent sur l'écran principal, et les téléphones ne reçoivent que des versions allégées, une seule fois. La consommation du relais est visible dans **Paramètres**.

---

## Fichiers du projet

```
index.html / index.js / index.css     Écran de jeu
buzzer.html / buzzer.js / buzzer.css  Téléphones des équipes
master.html / master.js / master.css  Télécommande de l'animateur
editor.html / editor.js / editor.css  Éditeur de quiz
config/asso.js                        Personnalisation : association, logo, couleur, relais
about.js, compat.js                   Encart « À propos », vérification du navigateur
custom-game.js                        Déroulement des quiz personnalisés
quiz-format.js                        Lecture, écriture et vérification des .quiz.zip
network.js, common.js, teams.js       Connexions entre appareils et équipes
settings-ui.js, sounds.js, extras.js  Paramètres, effets sonores, options de jeu
questions.js                          Questions du quiz de base
theme.css                             Charte graphique commune
turn-config.js                        Adresse du relais TURN
assets/                               Logo de l'association, mascotte, décors
quizzes/                              Quiz proposés sur l'accueil
outils/                               maj-version.js, liste-quiz.js (Node.js)
turn-worker/                          Distribution sécurisée des identifiants TURN
serveur/                              Exemple de configuration du serveur web (en-têtes)
tests/                                Tests de bout en bout (npm test)
vendor/                               Bibliothèques et polices embarquées (aucun CDN)
```

Bibliothèques utilisées : [PeerJS](https://peerjs.com/) (connexions), [fflate](https://github.com/101arrowz/fflate) (fichiers zip), [qrcode](https://github.com/davidshimjs/qrcodejs) (QR code), [canvas-confetti](https://github.com/catdad/canvas-confetti) (podium).

---

## Navigateurs compatibles

| Appareil | Navigateurs recommandés |
|---|---|
| Téléphones | Safari sur iOS 15.4 ou plus récent, Chrome sur Android 9 ou plus récent (Chrome 108+), Firefox 121+, Samsung Internet 21+ |
| Écran de jeu, éditeur | Chrome ou Edge 108+, Firefox 121+, Safari 15.4+ |

Sur un navigateur trop ancien, la page affiche un message clair (« Navigateur trop ancien ») au lieu de planter.
Sur iPhone, le téléphone ne vibre pas (Safari ne le permet pas) : le jeu fonctionne normalement sans vibration.

---

## Vos données

Pas de compte, pas de publicité, aucun suivi. Les noms d'équipe, avatars et réglages restent dans le navigateur de chaque appareil.
Les téléphones échangent directement avec l'écran de jeu (connexion chiffrée), avec l'aide d'un serveur de mise en relation (PeerJS) et, si besoin, d'un relais TURN : rien n'y est conservé par le jeu.
Les quiz créés dans l'éditeur restent sur l'ordinateur tant qu'on ne les exporte pas.

---

## Tests

Des tests de bout en bout pilotent un vrai navigateur (Edge ou Chrome installé sur la machine) : écran, téléphones, télécommande et éditeur.

```bash
cd tests
npm install        # une seule fois
npm test           # tous les tests (une dizaine de minutes)
node test14.js     # un seul fichier
```

`QPA_BROWSER=chrome npm test` pour utiliser Chrome. Les captures d'écran sont écrites dans `tests/output/`.

---

## Documentation détaillée

| Document | Contenu |
|---|---|
| [Utilisation.txt](Utilisation.txt) | Le mode d'emploi complet : chaque réglage, chaque type de question, chaque option. |
| [FORMAT-QUIZ.md](FORMAT-QUIZ.md) | Le format des fichiers `.quiz.zip`, pour les outils et les curieux. |
| [turn-worker/README.md](turn-worker/README.md) | Installer le relais TURN sans exposer ses identifiants, et suivre sa consommation. |
| [quizzes/LISEZMOI.md](quizzes/LISEZMOI.md) | Proposer des quiz sur l'accueil du jeu. |
| [MEMO-ANIMATEUR.md](MEMO-ANIMATEUR.md) | Le mémo d'une page à imprimer pour l'animateur. |
| [FICHE-RETOUR.md](FICHE-RETOUR.md) | La fiche à remplir après une soirée, pour améliorer le jeu. |

---

## Feuille de route

La liste complète et à jour est dans [todo.txt](todo.txt). Les grands chantiers :

- **Déploiement par d'autres associations** : une page d'installation pas à pas.
- **Banque de questions sécurisée** : un seul fichier `banque.php` à déposer, avec des comptes lecteur / éditeur, ou un branchement sur le Nextcloud de l'association.
- **Partage entre associations** : chacune publie ses quiz publics, les autres les ouvrent depuis le jeu.
- **Confort** : un affichage adapté à tous les écrans (du petit téléphone à la TV 4K), un éditeur plus rapide, et une télécommande plus simple.

---

## Licence et crédits

Questions pour un Astronome est un projet de l'association **UPS in Space**.
C'est un logiciel libre sous licence **[GNU AGPL-3.0](LICENSE)**.

Vous pouvez l'utiliser, le modifier et l'héberger pour votre association, à trois conditions :

1. **Garder le crédit** : l'encart « À propos » du jeu (crédits, licence, lien vers le code source) reste présent et visible, ainsi que [NOTICE.md](NOTICE.md).
2. **Partager vos modifications** : si vous mettez en ligne une version modifiée, ses joueurs doivent pouvoir accéder à son code source (un lien vers votre dépôt suffit), sous la même licence.
3. **Signaler que c'est une version adaptée** (par exemple « Version adaptée par [votre association] »), sans utiliser le nom ou le logo de UPS in Space comme caution.

Le détail, y compris les licences des bibliothèques et polices utilisées, est dans [NOTICE.md](NOTICE.md).

<p align="center"><sub>Fait avec ✨ pour les soirées d'astronomie.</sub></p>
