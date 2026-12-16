# Quiz partagés

Les quiz déposés ici apparaissent sur l'écran d'accueil du jeu, dans « Quiz de l'association ».
Un clic suffit pour les charger, sans passer par un fichier.

## Ajouter un quiz

1. Créez le quiz dans l'éditeur (`editor.html`), puis « Exporter le .zip ».
2. Copiez le fichier `.quiz.zip` dans ce dossier `quizzes/`.
   Utilisez un nom simple : lettres, chiffres, tirets, points ou espaces, par exemple `nuit-des-etoiles-2026.quiz.zip`.
3. Mettez la liste à jour : `node outils/liste-quiz.js` (depuis la racine du site).
4. Publiez le dossier `quizzes/` avec le reste du site (index.json compris).

Pour retirer un quiz, supprimez son fichier puis relancez `node outils/liste-quiz.js`.

Depuis l'écran de jeu, « Vos quiz » › « Exporter en pack » fournit un zip avec les `.quiz.zip` **et** leur `index.json` :
le décompresser ici suffit (relancer quand même `node outils/liste-quiz.js` s'il y avait déjà d'autres quiz).

## Quiz prêts à jouer

`systeme-solaire`, `missions-spatiales`, `constellations`, `sons-espace` et `banc-essai` sont fabriqués par `node outils/quiz-prets.js`
(questions écrites dans ce script). Après une correction dans le script : relancer `node outils/quiz-prets.js`,
puis `node outils/liste-quiz.js`. Ils sont aussi proposés dans l'éditeur (« Partir d'un modèle ») pour être adaptés.
`banc-essai` (« Banc d'essai ») sert à tester le jeu à la main : une manche pour chacun des 21 types (grille, carte du
ciel, quel astre ?, tracer, géolocalisation et classer compris), la réponse écrite dans chaque question, une image et un
son fabriqués par le script. `node outils/quiz-prets.js banc-essai` ne refait que lui ; le script s'arrête si un type du
jeu n'a pas sa manche. Pour ne pas le montrer au public, supprimez-le puis relancez
`node outils/liste-quiz.js`.

## Quiz privés

Pour des quiz qui ne doivent pas être publics, utilisez la banque de quiz (facultative, `serveur/INSTALLATION.md`) :
comptes, quiz rangés hors du site public, et un quiz peut y être rendu « public » pour apparaître ici sur l'accueil.

## Bon à savoir

- Le fichier `index.json` est lu par le navigateur : s'il manque ou s'il est vide, rien ne s'affiche.
- Les quiz sont publics : toute personne qui connaît l'adresse du site peut les télécharger
  (réponses comprises). N'y mettez pas un quiz qui doit rester secret avant la soirée.
- Un quiz lourd (beaucoup d'images, vidéos) met plus de temps à se charger sur l'écran de jeu,
  mais il n'est jamais envoyé aux téléphones.
