# Checklist de tests en conditions réelles - Questions pour un Astronome

*Pour une ou deux séances de test avec le vrai matériel, avant une soirée publique. Cochez au fur et à mesure et
notez dans la marge le modèle de l'appareil quand quelque chose cloche (capture d'écran si possible).*

Légende : ⭐ = nouveauté récente, à regarder en priorité.

---

## 0. Matériel à réunir

- [ ] L'ordinateur de la soirée, branché au **vrai vidéoprojecteur** (ou à la télé), sur secteur.
- [ ] Au moins **4 téléphones différents** : un iPhone récent, un vieil iPhone (Safari), un Android récent, un vieil Android ou un petit écran (≈ 5 pouces).
- [ ] **1 tablette** (iPad ou Android).
- [ ] Le téléphone de l'animateur pour la **télécommande** (`master.html`).
- [ ] Un quiz personnalisé qui contient **tous les types de questions** (le « Banc d'essai » de l'accueil, ou un quiz fait exprès dans l'éditeur).
- [ ] La salle réelle si possible (Wi-Fi de la salle, distance de l'écran, son de la sono).

---

## 1. Installation et réseau

- [ ] La page du jeu s'ouvre depuis l'adresse en ligne, sans erreur.
- [ ] **Démarrer** → **Tester la connexion** : tout est ✓ (serveur de mise en relation, STUN, relais TURN).
- [ ] Un téléphone **en 4G, Wi-Fi coupé** rejoint la partie.
- [ ] Un téléphone **sur le Wi-Fi de la salle** rejoint la partie (certains Wi-Fi publics bloquent les connexions directes).
- [ ] Le QR code de l'écran se scanne **depuis le fond de la salle**.
- [ ] Le code du salon (5 chiffres) tapé à la main fonctionne aussi.
- [ ] Jeu installé comme application (écran d'accueil du téléphone / de l'ordinateur) : il s'ouvre et se met à jour (après `node outils/maj-version.js`, la nouvelle version arrive sans vider le cache).
- [ ] Jouer sans serveur (voir l'aide › « Jouer sans serveur ») si c'est un cas prévu pour vous.
- [ ] Coupure réseau de 30 s sur un téléphone en pleine question : il se reconnecte seul, garde son équipe et ses points.
- [ ] Téléphone verrouillé 2 minutes puis rallumé : il revient dans la partie.

---

## 2. Écran de jeu (ordinateur + vidéoprojecteur)

- [ ] Tout est lisible depuis le fond de la salle : questions, choix, scores, minuteur.
- [ ] Les couleurs restent lisibles au vidéoprojecteur (vert juste / rouge faux, texte gris clair).
- [ ] Rien ne déborde ni n'est coupé en 16:9 **et** en 4:3 (selon le projecteur), en plein écran (F11).
- [ ] Le tableau des scores en haut tient avec le nombre d'équipes réel (8, 10, 12 équipes, noms longs).
- [ ] Les animations sont fluides **sur cet ordinateur** ; sinon Paramètres › Animations : couper celles qui saccadent.
- [ ] Le son sort bien de la sono ; volume réglable ; touche **M** coupe / remet.
- [ ] Musique d'ambiance : se lance, volume correct, s'arrête pendant les questions.
- [ ] Écran de veille (si activé) : apparaît après 3 min d'inactivité à l'accueil, disparaît au moindre geste.
- [ ] Écran d'attente (touche **A**) : QR code, équipes qui arrivent, compte à rebours.
- [ ] Raccourcis clavier : **?** affiche la liste ; essayer chacun au moins une fois (P, A, T, + / -, O, 1 à 9, B, L, E, M, S, X, J, D, ⭐ R, Ctrl+Z).

---

## 3. Téléphones des joueurs

Sur **chaque** téléphone de la liste :

- [ ] Rejoindre avec un nom d'équipe ; emoji attribué ; nom refusé s'il est déjà pris.
- [ ] Le gros bouton buzzer réagit immédiatement (pas de double appui, pas de zoom).
- [ ] Vibrations (Android) sur buzz, bonne réponse, etc.
- [ ] Score et rang affichés en haut, à jour après chaque question.
- [ ] Rotation portrait ↔ paysage sans perdre l'écran en cours.
- [ ] Mode sombre / grande police du téléphone : rien d'illisible.
- [ ] Réactions (emojis) : arrivent sur l'écran, rafale = grande animation.
- [ ] Historique des questions sur le téléphone, récapitulatif personnel en fin de partie.
- [ ] Recharger la page en pleine partie : l'équipe retrouve son nom et ses points.

---

## 4. Télécommande de l'animateur

- [ ] Connexion avec le code télécommande (touche **P**) ; mauvais code refusé.
- [ ] Une fois connectée, l'écran de jeu masque ses boutons ; le bouton « 📱 Télécommande connectée » les réaffiche.
- [ ] Vrai / Faux, Révéler, Passer (deux appuis), Annuler la décision.
- [ ] Bouton de transition (« Lancer la partie », « Manche suivante »…) toujours juste.
- [ ] Scores : +1 / −1, +10 / −10 sur une équipe.
- [ ] ⭐ Onglets **Jeu / Équipes / Spéciaux / Paramètres** en bas : faciles à toucher au pouce, l'onglet ouvert est visible ; toucher l'onglet ouvert ramène au Jeu.
- [ ] ⭐ En-tête : « Manche x / n · Question y / m » et minuteur justes ; ligne de consigne au-dessus du grand bouton (« 3 / 5 ont répondu », « Réponses closes », « Alpha choisit une case »).
- [ ] ⭐ Tablette, puis téléphone à l'horizontale : commandes à droite, rien de coupé.
- [ ] ⭐ Onglet Équipes : ±5 / ±10, **Ajouter** une équipe sans téléphone, badge rouge des équipes hors ligne.
- [ ] ⭐ Réponse **Masquer** : floutée, visible en appuyant longuement ; le choix reste après rechargement.
- [ ] ⭐ **Terminer la manche** (deux appuis) : fin de manche propre, la manche suivante démarre normalement.
- [ ] ⭐ Téléphone : on voit la question et la réponse sans faire défiler ; « Plus » replie le reste et dit ce qu'il contient ; il se replie à la question suivante.
- [ ] ⭐ **Pause** (en-tête) : seule « Reprendre la partie » reste ; révéler / passer depuis une 2e télécommande est refusé ; scores et questions du public restent possibles.
- [ ] ⭐ Toucher le minuteur de l'en-tête : pause / reprise du minuteur.
- [ ] Carte **Déroulé** : ce qu'elle dit correspond à l'écran.
- [ ] ✦ Spéciaux : bonus ×2, tout ou rien, paris, duel, mort subite, rattrapage.
- [ ] Carte Public : questions proposées par le public, les afficher / les rejeter.
- [ ] Télécommande en **lecture seule** (code spectateur) : ne peut rien piloter.
- [ ] Téléphone de l'animateur verrouillé puis rallumé : la télécommande se reconnecte.
- [ ] Zone de danger : Rejouer / Accueil depuis la télécommande.

---

## 5. ⭐ Composer la partie (écran des règles)

À faire **depuis la télécommande** puis **depuis l'écran** (télécommande déconnectée).

- [ ] La carte « Composer la partie » apparaît sur l'écran des règles et disparaît une fois la partie lancée.
- [ ] Total de questions + / − : réparti entre les manches ; les règles à l'écran se mettent à jour.
- [ ] Nombre par manche, par type (manche mixte), par thème (À la carte) ; une manche à 0 disparaît des règles.
- [ ] ⭐ **Durée visée ± 5 min** : la durée annoncée change et le nombre de questions suit.
- [ ] Puis jouer réellement la partie et **chronométrer** : la durée réelle est-elle proche de l'estimation ? (noter l'écart)
- [ ] Difficulté : préréglages (Équilibré, Plutôt facile, Plutôt difficile, Débutants) et réglage fin.
- [ ] ⭐ **Mots-clés** : cocher un mot-clé → seules ses questions restent ; « Tous » annule.
- [ ] ⭐ **Difficulté d'après les parties jouées** : la case n'est proposée que si des statistiques existent ; l'activer change le tirage.
- [ ] ⭐ **Composition enregistrée** (préparée dans l'éditeur) : un appui l'applique, elle apparaît comme active.
- [ ] ⭐ **Aperçu** « Voir les questions tirées » sur la télécommande : liste lisible sur le téléphone.
- [ ] ⭐ ↻ échange une question par une autre de même difficulté.
- [ ] ⭐ Les questions jouées sont **exactement** celles de l'aperçu (vérifier les 3 premières de chaque manche).
- [ ] ⭐ Aperçu demandé depuis l'écran projeté : avertissement avant d'afficher les réponses.
- [ ] « Revenir au quiz tel quel » remet tout à zéro.
- [ ] Quiz de base (sans quiz personnalisé) : nombre de questions des 3 manches et difficulté.
- [ ] Recharger l'écran après avoir composé, puis « Reprendre la partie » : la composition est gardée.

---

## 6. Types de questions (quiz personnalisé)

Pour chaque type : affichage à l'écran, réponse sur **un petit téléphone, un grand téléphone et la tablette**,
révélation, points.

- [ ] **Buzzer** : premier qui buzze, réponse orale, Vrai / Faux, vol après une erreur.
- [ ] **À la carte** : choix du thème par l'équipe, ordre des équipes, vol.
- [ ] **Jeu décisif / progressif** : texte qui se dévoile (Espace maintenu).
- [ ] **Révélation d'image** (flou / tuiles) : l'image se dévoile au rythme prévu.
- [ ] **QCM** simple : bonus de rapidité, 50/50.
- [ ] ⭐ **QCM à plusieurs bonnes réponses** :
  - [ ] le téléphone indique « Plusieurs bonnes réponses (n) » et permet de cocher / décocher ;
  - [ ] « Valider (n cochées) » puis confirmation ;
  - [ ] tout juste = tous les points ; à moitié = points partiels ; une fausse cochée retire ;
  - [ ] le joueur comprend la règle **sans explication orale** (à demander aux testeurs) ;
  - [ ] pas de 50/50 ni de vote du public sur cette question ;
  - [ ] sélection non validée à la fin du temps : comptée quand même.
- [ ] **Vrai ou faux**, **Vrai/faux en rafale**.
- [ ] **Estimation** : clavier numérique, unités, classement par écart.
- [ ] **Placer sur l'image** : précision du doigt, zoom.
- [ ] **Carte du ciel**, **Quel astre ?**, **Tracer la constellation**.
- [ ] **Géolocalisation** : carte lisible, placement au doigt.
- [ ] **Remettre dans l'ordre** : glisser-déposer fluide.
- [ ] ⭐ **Associer** :
  - [ ] relier **en glissant** d'une étiquette à l'autre ;
  - [ ] relier en **touchant l'une puis l'autre** ;
  - [ ] retoucher une étiquette reliée / glisser un lien dans le vide le retire ; « Tout effacer » ;
  - [ ] le défilement de la page ne se déclenche pas en reliant ;
  - [ ] ⭐ **petit téléphone** (iPhone SE…) : pas besoin de faire défiler ;
  - [ ] ⭐ **téléphone en paysage** : plateau à gauche, Valider à droite, tout visible ;
  - [ ] ⭐ **tablette** portrait et paysage : grandes étiquettes, traits épais ;
  - [ ] révélation à l'écran : les bons liens se tracent, **sans** texte « X = Y » ;
  - [ ] sur le téléphone : liens justes en vert, faux en rouge, oubliés en pointillés.
- [ ] **Réponse libre** : correction ✓ / ✗ par l'animateur (télécommande), les points suivent.
- [ ] **Intrus**, **Ligne du temps**.
- [ ] ⭐ **Classer** : un élément à la fois sur le téléphone, toucher la catégorie ; reprendre un élément rangé ; « Valider » ; à la révélation, colonnes à l'écran avec les équipes qui ont bien rangé chaque élément ; points au prorata.
- [ ] ⭐ **Grille de catégories** : grille lisible au fond de la salle ; l'équipe qui a la main choisit sur son téléphone (les autres voient « X choisit une case ») ; case jouée grisée avec ✓ ou — ; la main passe à l'équipe qui trouve ; choix et « donner la main » depuis la télécommande ; fin de manche quand toutes les cases sont jouées.
- [ ] **Manche mixte** : enchaînement des types sans écran de transition.
- [ ] Médias : image de question / de réponse, **son et vidéo** (touche L), crédit d'image.

---

## 7. Règles du buzzer, jokers, spéciaux

- [ ] Faux départ : doux, strict, verrouillé pendant la lecture (bouton « O » pour ouvrir).
- [ ] Mauvaise réponse au buzzer : sans pénalité / −10 / − les points.
- [ ] Minuteurs : pour buzzer, pour voler, pour répondre ; pause (T) et ± 10 s.
- [ ] Jokers sur le téléphone : 50/50, deuxième chance, temps +10 s, indice, vol, bouclier (compteur qui baisse).
- [ ] Bonus ×2 (B), tout ou rien ×3 (X), paris (J), duel (D).
- [ ] Mort subite, rattrapage (en direct et prévus dans le quiz), grand pari final.
- [ ] Version enfants : pas de points négatifs, textes adaptés.
- [ ] Éviter les questions déjà jouées : deux parties de suite ne reposent pas les mêmes questions.

---

## 7 bis. ⭐ Mode survie

- [ ] Paramètres › Spéciaux › Mode survie, 2 vies : cœurs sur le tableau des scores et sur chaque téléphone.
- [ ] Mauvaise réponse au buzzer, mauvaise réponse sur le téléphone, pas de réponse du tout : une vie de moins à chaque fois (cœur qui se brise).
- [ ] Équipe éliminée : son téléphone affiche « Plus de vies », buzz et réponses refusés, grisée à l'écran.
- [ ] Toutes les équipes en lice se trompent sur la même question : personne n'est éliminé.
- [ ] Dernière équipe en lice : annonce à l'écran, « Terminer : podium » et « Continuer » fonctionnent.
- [ ] Annuler la révélation (Ctrl + Z) rend les vies ; la télécommande rend / retire une vie (onglet Équipes) et termine la partie (onglet Spéciaux).

---

## 8. ⭐ Série en feu

- [ ] 3 bonnes réponses d'affilée → la flamme s'allume sur le badge de l'équipe : visible de loin, **sans gêner** la lecture de la réponse ?
- [ ] Fluide sur le vidéoprojecteur (sinon Paramètres › Animations › Série en feu).
- [ ] Contour enflammé et badge 🔥 n sur le tableau des scores, lisible de loin.
- [ ] Plusieurs équipes en feu en même temps : chaque badge s'allume.
- [ ] Le téléphone de l'équipe affiche 🔥 n (et vibre au passage en feu).
- [ ] Bonus +5 / +10 ajouté à chaque bonne réponse en feu (vérifier le score à la main).
- [ ] Une erreur éteint la série : fumée et « Série éteinte » sous l'équipe.
- [ ] Une question où l'équipe ne joue pas (À la carte d'une autre équipe) ne coupe **pas** la série.
- [ ] Correction après coup (réponse libre corrigée, annulation Ctrl+Z) : bonus repris si la série tombe.
- [ ] Réglage « Aucun » : animation sans bonus ; interrupteur coupé : plus rien.
- [ ] Ressenti du public : le bonus est-il trop fort / pas assez ? (noter)

---

## 9. ⭐ Roue des événements

- [ ] La carte « 🎡 Roue des événements » apparaît sur la télécommande **seulement entre deux manches** (règles, présentation, fin de manche).
- [ ] Touche **R** sur l'écran, aux mêmes moments ; ailleurs : rien (ou message).
- [ ] La roue tourne de façon fluide, les **libellés sont lisibles** au vidéoprojecteur, le « tic » et la musique passent.
- [ ] Le résultat s'affiche clairement, avec les points gagnés / perdus par équipe.
- [ ] Un clic (ou 6 s) ferme la roue.
- [ ] Les téléphones reçoivent l'annonce de l'événement.
- [ ] Tester chaque case de la roue par défaut au moins une fois (relancer si besoin) :
  - [ ] ✨ Manche en or / 💥 Supernova : pastille pendant la manche suivante, **points ×2 / ×3** (vérifier) ;
  - [ ] 🕳️ Trou noir (−25 % au leader) ; 🪐 Taxe cosmique (20 % du leader au dernier) ; 🌘 Éclipse ; ☄️ Impact de météorite ;
  - [ ] 🔄 Inversion des pôles : les scores du leader et du dernier sont bien échangés ;
  - [ ] 💀 Mort subite / 🛟 Rattrapage : actifs **à la manche suivante** seulement (bandeau à l'écran) ;
  - [ ] 🃏 Jokers rechargés (seulement si des jokers sont en jeu) : compteurs remis sur les téléphones.
- [ ] Ressenti : la roue par défaut est-elle trop punitive pour le leader ? (noter)
- [ ] Égalités (toutes les équipes à 0 en début de partie) : messages « personne n'en profite » cohérents.
- [ ] **Roue prévue dans le quiz** (case cochée sur une manche) : la présentation propose « Lancer la roue », puis « Commencer la manche » ; pas reproposée après une reprise.
- [ ] Roue personnalisée dans l'éditeur : seules ses cases sortent, avec ses noms, emojis et textes.
- [ ] Mode stand / partie automatique : la roue prévue tourne seule et la partie continue.

---

## 10. Public

- [ ] « Je suis dans le public » sur un téléphone : vote aux QCM et vrai/faux, paris sur les questions au buzzer.
- [ ] À la révélation : comparaison public / équipes lisible.
- [ ] Questions du public : arrivent sur la télécommande, s'affichent seulement si l'animateur le veut.
- [ ] ⭐ Question au buzzer : le public a 4 propositions crédibles (dont la bonne), votes clos au premier buzz ; sondage en barres à l'écran à la révélation.
- [ ] ⭐ Téléphone du public : « Vos bonnes réponses : x / n · ke sur m » ; bilan du public au podium.
- [ ] ⭐ Paramètres › Public › « Pour l'équipe qui trouvera » : retour au pari sur l'équipe.

---

## 11. Éditeur de quiz

- [ ] Créer un quiz depuis un modèle ; coller des questions depuis un tableur.
- [ ] Enregistrement automatique : fermer l'onglet, rouvrir, tout est là ; versions à restaurer.
- [ ] ⭐ QCM : cocher 2 bonnes réponses → l'indication « plusieurs bonnes réponses » apparaît.
- [ ] ⭐ Mots-clés sur les questions (pour le filtre de la composition).
- [ ] ⭐ **Compositions** : nouvelle, renommer, modifier (fenêtre avec le même panneau que le jeu), dupliquer, supprimer.
- [ ] ⭐ Roue : case sur une manche ; panneau du quiz › « Personnaliser la roue de ce quiz ».
- [ ] ⭐ Modifier une case (emoji, nom, effet, réglages, texte), en ajouter, en supprimer, en déplacer ; l'aperçu suit.
- [ ] ⭐ « Faire tourner » dans l'éditeur ; « Revenir à la roue par défaut ».
- [ ] « Voir l'écran des règles » ; barème (points / pourcentage).
- [ ] Le ciel : date et lieu, « Le ciel de ce soir ».
- [ ] **Exporter** le `.quiz.zip`, l'ouvrir sur l'écran de jeu : compositions, roue, QCM multiples et associations sont bien là.
- [ ] Éditeur sur tablette : utilisable au doigt.
- [ ] ⭐ Manche avec des questions : « Réglages de la manche » replié (résumé lisible), se déplie d'un appui ; « + Question » en tête de liste.
- [ ] ⭐ Tablette : en-tête sur une ligne, « Nouveau » et « Ouvrir un .zip » dans le menu ⋯.
- [ ] ⭐ Téléphone : barre d'actions en bas (Annuler, Refaire, Chercher, Tester, Vérifier, Exporter, Plus), le clavier ne la fait pas passer par-dessus les champs.
- [ ] ⭐ Classer (catégories, éléments, coller « Catégorie : a, b ») et Grille (cases par thème, qui choisit la première case).
- [ ] « Ajouter une manche » : fonds des familles de types sans couleur parasite.
- [ ] ⭐ Plus › « Fusionner des quiz » : choisir 2 .zip, leurs manches arrivent à la suite, images correctes, titre gardé.
- [ ] ⭐ « Ouvrir un .zip » sur un pack : liste des quiz ; « Ouvrir » l'un ; « Tout réunir » ; « Ajouter tout au quiz ouvert ».

### 11 bis. ⭐ Bibliothèque de quiz (accueil)

- [ ] « Ouvrir des quiz (.zip) » : choisir 3 fichiers d'un coup → « Vos quiz (3) » sur l'accueil, rien de chargé.
- [ ] Glisser 2 .zip sur l'accueil → ajoutés (cadre de dépôt visible pendant le glisser).
- [ ] Un appui sur un quiz le charge (« Chargé ») ; ✕ le retire après confirmation.
- [ ] Fermer et rouvrir le navigateur : la liste est toujours là ; les quiz se chargent sans le fichier.
- [ ] Ouvrir un pack (zip de .quiz.zip) → tous ses quiz ajoutés, sans doublon si on le rouvre.
- [ ] « Fusionner / choisir… » : numéros dans l'ordre des appuis ; « Jouer ces quiz ensemble » → une seule partie, manches à la suite, images correctes.
- [ ] « Exporter en pack » : le fichier s'ouvre sur un autre ordinateur ; décompressé dans `quizzes/`, les quiz apparaissent dans la liste de l'association.
- [ ] Grosse bibliothèque (10 quiz avec images) : l'accueil reste fluide.

---

## 12. Reprise après incident

- [ ] Fermer l'onglet du jeu en pleine question → rouvrir → « Reprendre la partie » : scores, équipes, question, composition, ⭐ série en feu et ⭐ manche en or retrouvés.
- [ ] Les téléphones se reconnectent seuls après la reprise.
- [ ] Ordinateur mis en veille 1 minute puis réveillé.
- [ ] Batterie : tenir 2 h de partie sur un téléphone joueur et sur la télécommande (noter le niveau restant).

---

## 13. Fin de partie

- [ ] Départage en cas d'égalité.
- [ ] Podium et confettis ; résultat sur chaque téléphone.
- [ ] Statistiques (question la plus ratée, plus longue série, plus rapide…).
- [ ] Exporter les résultats ; carte souvenir et diplômes.
- [ ] Historique et tournoi : la partie apparaît dans l'historique.
- [ ] **Rejouer** (mêmes équipes) : scores, séries, roue et jokers remis à zéro.
- [ ] **Nouvelle partie** / **Accueil** sans recharger la page.

---

## 14. Séance complète « comme le jour J »

- [ ] Une partie **entière**, chronométrée, avec de vrais joueurs qui n'ont **pas** lu les règles.
- [ ] L'animateur ne touche **que la télécommande** du début à la fin.
- [ ] Noter : moments de flottement, questions posées par les joueurs, écrans incompris.
- [ ] Mode stand / partie automatique : 2 parties de suite sans personne.
- [ ] Remplir la [fiche de retour](FICHE-RETOUR.md).

---

### Notes de la séance

| Appareil | Navigateur | Problème constaté | Gravité (bloquant / gênant / détail) |
|---|---|---|---|
| | | | |
| | | | |
| | | | |
