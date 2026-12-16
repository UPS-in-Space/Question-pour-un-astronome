<p align="center">
  <img src="assets/logo.png" alt="Questions pour un Astronome" width="220">
</p>

<h1 align="center">Questions pour un Astronome</h1>

<p align="center">
  Un jeu de quiz en direct pour les soirées d'astronomie : un grand écran, des téléphones en guise de buzzers,
  et un animateur qui mène la partie.<br>
  Rien à installer : tout se passe dans le navigateur.
</p>

<p align="center">
  <a href="https://ups-in-space.github.io/Question-pour-un-astronome/"><b>▶ Jouer maintenant</b></a>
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
- ✏️ Un éditeur pour créer ses quiz, avec 20 types de manches (buzzer, grille de catégories, QCM, vrai ou faux, estimation, ligne du temps, intrus, vrai/faux en rafale, placer sur une image, remettre dans l'ordre, classer, associer, réponse libre, image qui se dévoile, géolocalisation…), des manches mixtes, des sons ou vidéos, des modèles de soirée, l'import depuis un tableur, annuler / refaire et des versions.
- 🔭 Le ciel en vrai, sans Internet : carte du ciel interactive, oculaire de télescope à pointer, « Quel astre ? », constellations à tracer du doigt, positions du Soleil, de la Lune et des planètes à n'importe quelle date, vue depuis l'horizon d'un lieu, et une manche « Le ciel de ce soir » fabriquée en un clic.
- 📚 Quatre quiz prêts à jouer (Système solaire, missions spatiales, constellations, sons de l'espace avec de vrais enregistrements de la NASA).
- 🎛️ Une télécommande pour animer debout, loin de l'ordinateur, avec ses notes d'animateur sous les yeux et un déroulé guidé (quoi dire, quoi faire ensuite) pour une première animation.
- 👥 Le public aussi joue : écran d'attente avec grand QR code, vote des spectateurs à chaque question (comparé aux équipes), questions proposées par la salle.
- 🎉 De l'ambiance : effets sonores, musique d'ambiance, réactions emoji (grandes animations quand un emoji arrive en rafale), animations réglables une par une, avatars, six jokers (50/50, deuxième chance, temps, indice, vol, bouclier), paris et grand pari final, duels, question bonus ×2 ou tout ou rien ×3, manches en mort subite ou de rattrapage, mode survie (des vies, la dernière équipe en lice gagne), série en feu, roue des événements, classement animé, podium, statistiques, diplômes et carte souvenir.
- 🧑‍🤝‍🧑 Un mode « chacun pour soi », une version enfants, un mode entraînement, une répétition automatique (le quiz se joue tout seul, avec un rapport), un mode stand (la partie tourne toute seule, avec écran de veille), un historique des parties et des tournois sur plusieurs soirées, et les statistiques de chaque question (trop facile, trop dure).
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

> 📄 Un mémo d'une page à imprimer pour l'animateur : [docs/MEMO-ANIMATEUR.md](docs/MEMO-ANIMATEUR.md).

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

Les questions valent 10, 20 ou 30 points selon leur difficulté, et le tirage mélange les niveaux.
Dans un quiz personnalisé, l'éditeur peut aussi noter la partie en pourcentage par manche (par exemple sur 1000 points).
Une égalité avant la manche 2 se règle par une question de départage.

**Quiz personnalisé :** les manches créées dans l'éditeur s'enchaînent dans l'ordre, avec un écran « Manche terminée » entre chacune, puis le podium.
Dans une **manche mixte**, les types de questions se suivent sans écran intermédiaire (par exemple deux QCM, puis une question au buzzer).

**À la fin :** podium, statistiques (question la plus ratée, buzz le plus rapide, plus longue série…), et un récapitulatif de ses réponses sur chaque téléphone.
**Exporter les résultats** télécharge le détail de la partie.

---

## Créer ses propres quiz

Ouvrir l'**éditeur** (`editor.html`, ou le lien **Éditeur de quiz** sur l'accueil).

1. **Commencer** : partir de zéro, ouvrir un quiz existant (`.quiz.zip`), ou importer le quiz de base pour le modifier.
2. **Ajouter des manches**, puis des questions dans chaque manche (en fiches, ou en **tableau** pour les saisir à la chaîne). Chaque question peut avoir une image, un son ou une vidéo, une anecdote affichée avec la réponse, une difficulté ou des points libres,
   et des **notes de l'animateur** (réponses acceptées, prononciation…) visibles seulement sur la télécommande.
3. **Tester** : le bouton ▶ ouvre un aperçu avec des équipes fictives, pour tout le quiz, une manche ou une seule question.
4. **Vérifier** : la liste des problèmes (réponse manquante, image introuvable…). Un clic sur une ligne y emmène.
5. **Exporter le .zip** : c'est **ce fichier** qu'il faut garder et partager. Le brouillon n'est enregistré que dans ce navigateur, sur cet ordinateur.

Pour jouer le quiz : sur l'accueil du jeu, **Ouvrir des quiz (.zip)**, puis choisir le ou les fichiers (ou un pack de quiz). Ils restent ensuite dans « Vos quiz » sur l'accueil, à un appui, et peuvent être fusionnés pour être joués à la suite.

**Types de manches disponibles**

| Les équipes buzzent | Tout le monde répond sur son téléphone |
|---|---|
| Buzzer classique | QCM rapide |
| À la carte (thèmes) | Vrai ou faux |
| Texte progressif | Estimation (le plus proche gagne) |
| Image qui se dévoile (flou ou zoom) | Placer sur l'image (grille ou épingle) |
| | Carte du ciel (placer une étoile, une constellation, un objet Messier ou NGC) |
| | Géolocalisation (situer une photo ou une vidéo sur la Lune, Mars, la Terre, le Système solaire ou sa propre carte) |
| | Remettre dans l'ordre |
| | Associer |
| | Réponse libre (fautes de frappe tolérées, correction possible par l'animateur) |

Et la **manche mixte**, qui mélange librement tous ces types (sauf « À la carte » et « Texte progressif »).

L'éditeur sait aussi importer des questions depuis d'autres quiz et imprimer le quiz, avec ou sans les réponses.

> 📄 Le format du fichier `.quiz.zip` est décrit dans [docs/FORMAT-QUIZ.md](docs/FORMAT-QUIZ.md).

---

## Personnaliser pour son association

Tout se fait en déposant ou en modifiant quelques fichiers, sans programmer. Le principal est **[config/asso.js](config/asso.js)**, commenté ligne par ligne :

```js
window.QPA_CONFIG = {
    association: { name: 'Mon asso', logo: 'assets/mon-logo.png', url: 'https://mon-asso.fr' },
    adaptedBy: 'Mon asso',            // obligatoire si vous modifiez le jeu
    sourceUrl: 'https://github.com/mon-asso/mon-fork',
    accentColor: '#4FC3F7',           // '' = jaune de la charte
    theme: null,                      // thème complet du club : couleurs, image de fond, police des titres
    turnCredentialsUrl: '',           // adresse qui fournit les identifiants TURN
    peerServer: null,                 // votre propre serveur PeerJS (facultatif)
    bank: null,                       // banque de quiz du club (facultative) : { url: 'banque.php', name: '…' }
    offlineCache: true                // copie de secours du site dans le navigateur (HTTPS)
};
```

| Je veux… | Comment |
|---|---|
| **Afficher le logo de mon association** | Déposer le fichier dans `assets/` et indiquer son chemin dans `config/asso.js` (`association.logo`). Il s'affiche en haut à droite de l'écran de jeu et sur l'accueil. |
| **Changer la couleur d'accent** | `accentColor` dans `config/asso.js`. |
| **Signer ma version** | `adaptedBy` et `sourceUrl` dans `config/asso.js` : ils apparaissent dans l'encart « À propos ». |
| **Ajouter une mascotte** | Déposer `assets/mascotte.png` (affichée en bas à droite de l'écran de jeu). |
| **Mettre le thème du club** | `theme` dans `config/asso.js` : palette complète, image de fond, police des titres (exemple commenté dans le fichier). |
| **Changer le quiz de base** | Modifier [js/questions.js](js/questions.js) : une ligne par question (`q` question, `a` réponse, `d` anecdote, `pts` points). Ou, plus simple : créer un quiz dans l'éditeur. |
| **Proposer des quiz en un clic sur l'accueil** | Déposer les `.quiz.zip` dans [quizzes/](quizzes/), puis lancer `node outils/liste-quiz.js` (voir [quizzes/LISEZMOI.md](quizzes/LISEZMOI.md)). ⚠️ Ces quiz sont publics, réponses comprises. |
| **Régler les valeurs par défaut** | Bouton **Paramètres** : les réglages sont mémorisés sur l'ordinateur. |
| **Garder des quiz privés, avec des comptes** | La banque de quiz (facultative, PHP) : voir [serveur/INSTALLATION.md](serveur/INSTALLATION.md). |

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
Tout le reste est facultatif et s'ajoute par étapes, expliquées dans **[serveur/INSTALLATION.md](serveur/INSTALLATION.md)** :
relais TURN (identifiants cachés), banque de quiz avec comptes (`serveur/banque.php`), serveur PeerJS de l'association,
installation Docker complète, sauvegardes. Après chaque mise en ligne, ouvrir **`installation.html`** : la page vérifie
HTTPS, types de fichiers, en-têtes de sécurité, connexions et banque. Exemple d'en-têtes pour Apache :
[serveur/htaccess-exemple](serveur/htaccess-exemple).

Le jeu peut toujours fonctionner **sans aucun serveur à soi** : un hébergement statique (même GitHub Pages) et des fichiers `.quiz.zip` suffisent.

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
- **En 4G ou sur un réseau restrictif** : il faut un **relais TURN**, qui fait transiter les données. Le jeu utilise [turnix.io](https://turnix.io) (offre gratuite limitée) ; [Metered](https://www.metered.ca/) reste possible.
- **Configuration** : l'adresse du relais se règle dans [config/asso.js](config/asso.js) (`turnCredentialsUrl`) ou, à défaut, dans [config/turn-config.js](config/turn-config.js). Le guide pas à pas (Worker Cloudflare gratuit ou script PHP) est dans [serveur/turn-worker/README.md](serveur/turn-worker/README.md).

> ⚠️ **N'écrivez jamais d'identifiants TURN en clair dans le code** : le dépôt est public, n'importe qui pourrait épuiser votre quota.

Une partie consomme peu : les images restent sur l'écran principal, et les téléphones ne reçoivent que des versions allégées, une seule fois. La consommation du relais est visible dans **Paramètres**.

---

## Fichiers du projet

```
index.html, buzzer.html, master.html   Pages : écran de jeu, téléphones, télécommande
editor.html                            Éditeur de quiz
aide.html, installation.html           Aide dans le site ; vérification d'une installation
presentation.html                      Page de présentation pour les autres clubs
sw.js, manifest.webmanifest            Copie hors ligne, installation comme une application (restent à la racine)

js/                                    Scripts du site
  index.js, buzzer.js, master.js, editor.js   un par page
  custom-game.js, quiz-format.js       quiz personnalisés : déroulement ; lecture et vérification des .quiz.zip, packs, fusion
  quiz-library.js                      « Vos quiz » : bibliothèque locale de l'écran de jeu, packs, fusion, export
  network.js, common.js, teams.js      connexions entre appareils, équipes
  settings-ui.js, sounds.js, extras.js paramètres, effets sonores, options de jeu
  host-tools.js, game-extras.js        outils de l'animateur ; paris, duel, historique, souvenirs, veille…
  specials.js                          jokers temps / indice / vol / bouclier, tout ou rien, mort subite, rattrapage, grand pari final
  lobby.js, host-guide.js              écran d'attente ; déroulé guidé de la télécommande
  public.js, public-phone.js           vote et questions du public (écran ; téléphone d'un spectateur)
  question-stats.js                    statistiques des questions (réussite, trop facile / trop dure)
  sky-map.js, sky-astro.js             carte du ciel (dessin) ; Soleil, Lune, planètes, vue horizon (calculs)
  rehearsal.js                         répétition automatique (quiz joué seul, rapport de fin)
  editor-tools.js                      éditeur : annuler, versions, recherche, CSV, modèles…
  editor-sky.js                        éditeur : date et lieu, quel astre ?, tracer, le ciel de ce soir
  editor-flow.js                       éditeur : mode tableau, collage Q / R, types courants, modèles, aperçu à côté
  phone-prefs.js, bank.js              réglages des téléphones ; banque de quiz (facultative)
  about.js, compat.js, questions.js    « À propos », vérification du navigateur, quiz de base
css/                                   Feuilles de style (theme.css : charte commune)
assets/                                Logos, icônes, décors
config/                                Personnalisation : asso.js (association, logo, couleurs, banque…), turn-config.js (relais TURN)
quizzes/                               Quiz proposés sur l'accueil
docs/                                  Utilisation.txt, FORMAT-QUIZ.md, MEMO-ANIMATEUR.md, FICHE-RETOUR.md, todo.txt
outils/                                maj-version.js, liste-quiz.js, quiz-prets.js (Node.js) ; sons/ (sons du quiz « Sons de l'espace »)
serveur/                               Installation serveur : banque.php, PeerJS, Docker, en-têtes, turn-worker/ (relais TURN)
tests/                                 Tests de bout en bout (npm test)
vendor/                                Bibliothèques et polices embarquées (aucun CDN)
```

Bibliothèques utilisées : [PeerJS](https://peerjs.com/) (connexions), [fflate](https://github.com/101arrowz/fflate) (fichiers zip), [qrcode](https://github.com/davidshimjs/qrcodejs) (QR code), [canvas-confetti](https://github.com/catdad/canvas-confetti) (podium). Carte du ciel : données de [d3-celestial](https://github.com/ofrohn/d3-celestial) (Olaf Frohn, BSD 3-Clause : étoiles jusqu'à la magnitude 6, constellations, Voie lactée, Messier, NGC / IC), converties par `outils/sky-data.js`. Géolocalisation : cartes de la Lune (NASA LRO / SVS), de Mars (USGS, mosaïque Viking MDIM 2.1) et de la Terre (NASA Blue Marble), domaine public, dans `assets/maps/`. Positions des planètes : éléments képlériens approchés de E. M. Standish (JPL). Sons de l'espace : enregistrements NASA et NASA/JPL-Caltech du domaine public (liste dans NOTICE.md).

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
Test rapide sous Firefox : `npx playwright-core install firefox` (une fois), puis `npm run test:firefox`.
Les tests se lancent aussi à chaque envoi sur GitHub ([.github/workflows/tests.yml](.github/workflows/tests.yml)).
La banque de quiz est testée avec un faux connecteur (`tests/mock-banque.js`).

---

## Documentation détaillée

| Document | Contenu |
|---|---|
| [aide.html](aide.html) | L'aide dans le site (bouton « Aide » de l'accueil). |
| [docs/Utilisation.txt](docs/Utilisation.txt) | Le mode d'emploi complet : chaque réglage, chaque type de question, chaque option. |
| [docs/FORMAT-QUIZ.md](docs/FORMAT-QUIZ.md) | Le format des fichiers `.quiz.zip`, pour les outils et les curieux. |
| [serveur/turn-worker/README.md](serveur/turn-worker/README.md) | Installer le relais TURN sans exposer ses identifiants, et suivre sa consommation. |
| [quizzes/LISEZMOI.md](quizzes/LISEZMOI.md) | Proposer des quiz sur l'accueil du jeu. |
| [docs/MEMO-ANIMATEUR.md](docs/MEMO-ANIMATEUR.md) | Le mémo d'une page à imprimer pour l'animateur. |
| [docs/FICHE-RETOUR.md](docs/FICHE-RETOUR.md) | La fiche à remplir après une soirée, pour améliorer le jeu. |
| [serveur/INSTALLATION.md](serveur/INSTALLATION.md) | Installer sur le serveur de l'association : HTTPS, TURN, banque, PeerJS, Docker, sauvegardes. |
| [serveur/BANQUE-INTERFACE.md](serveur/BANQUE-INTERFACE.md) | L'interface commune des banques de quiz, pour écrire un autre connecteur. |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Signaler un bug, proposer des questions, modifier le code. |

---

## Feuille de route

La liste complète et à jour est dans [docs/todo.txt](docs/todo.txt). Les grands chantiers :

- **Mise en service** : installer le jeu, le relais TURN et la banque sur le serveur de l'association, puis les essais en conditions réelles.
- **Banque** : connecteur Nextcloud ou WebDAV (même interface que `banque.php`).
- **Partage entre associations** : chacune publie ses quiz publics, les autres les ouvrent depuis le jeu.
- **Idées** : version anglaise.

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
