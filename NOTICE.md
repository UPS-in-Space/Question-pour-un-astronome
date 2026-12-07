# Questions pour un Astronome - mentions légales et attribution

Copyright © 2026 UPS in Space et les contributeurs du projet.

Ce programme est un logiciel libre : vous pouvez le redistribuer et/ou le modifier selon les termes
de la **GNU Affero General Public License version 3** (AGPL-3.0), telle que publiée par la Free Software
Foundation. Le texte complet est dans le fichier [LICENSE](LICENSE).

Ce programme est distribué dans l'espoir qu'il sera utile, mais SANS AUCUNE GARANTIE, sans même la
garantie implicite de QUALITÉ MARCHANDE ou d'ADÉQUATION À UN USAGE PARTICULIER. Voir la licence pour
plus de détails.

## Conditions additionnelles (article 7 de l'AGPL-3.0)

En application de l'article 7, paragraphes b) et c), de l'AGPL-3.0, les conditions suivantes
s'ajoutent à la licence pour toute copie, version modifiée ou mise en ligne de ce programme :

1. **Attribution conservée.** La mention « Questions pour un Astronome - un projet UPS in Space »,
   le lien vers le code source et la mention de la licence AGPL-3.0 doivent rester présents et lisibles
   dans les « Mentions légales appropriées » affichées par le programme (encart « À propos » / crédits
   du site) ainsi que dans ce fichier.
2. **Versions modifiées identifiées.** Une version modifiée doit indiquer qu'elle est modifiée
   (par exemple « Version adaptée par [nom de votre association] ») et ne doit pas se présenter comme
   la version d'origine.
3. **Pas d'usage du nom ni du logo comme caution.** Le nom et le logo de UPS in Space ne peuvent pas
   être utilisés pour présenter une version modifiée comme approuvée par l'association, sans son accord.
   Le logo de l'association (`assets/ups-in-space.png`) peut être retiré ou remplacé par le vôtre.

## Code source (article 13 de l'AGPL-3.0)

Si vous mettez ce programme, modifié ou non, à disposition d'utilisateurs à travers un réseau
(par exemple en l'hébergeant sur un site web), vous devez leur offrir l'accès au code source
correspondant de votre version, par exemple avec un lien visible vers votre dépôt.

Code source de la version d'origine : https://github.com/loxuskingstar/Question-pour-un-astronome

## Composants tiers

Les bibliothèques et polices du dossier `vendor/` gardent leur propre licence :

| Composant | Licence |
|---|---|
| PeerJS | MIT |
| fflate | MIT (voir `vendor/fflate.LICENSE`) |
| qrcode.js | MIT |
| canvas-confetti | ISC |
| Données de la carte du ciel (`vendor/sky-data.js`, tirées de d3-celestial) | BSD 3-Clause (voir `vendor/d3-celestial.LICENSE`) |
| Polices Chau Philomene One et Josefin Sans | SIL Open Font License 1.1 |
| Cartes `assets/maps/lune.jpg` (NASA SVS, LRO / LROC), `mars.jpg` (USGS Astrogeology, Viking MDIM 2.1), `terre.jpg` (NASA Visible Earth, Blue Marble) | Domaine public (œuvres du gouvernement des États-Unis) |
| `assets/maps/systeme-solaire.svg` (schéma dessiné pour le projet) | Même licence que le code |
| Positions des planètes (`js/sky-astro.js`) : éléments képlériens approchés de E. M. Standish, JPL (« Approximate Positions of the Planets ») ; Lune : formules à faible précision de l'Astronomical Almanac | Formules publiées, code écrit pour le projet (même licence que le code) |

### Sons du quiz « Sons de l'espace » (`outils/sons/`, `quizzes/sons-espace.quiz.zip`)

Tous dans le domaine public (œuvres de la NASA, agence du gouvernement des États-Unis), d'après leur page Wikimedia Commons,
vérifiée le 7 décembre 2026 :

| Fichier | Enregistrement | Auteur / source | Page Commons |
|---|---|---|---|
| `sputnik.mp3` | Signal de Spoutnik 1 (1957) | NASA | File:Sputnik_-_Beep.mp3 |
| `eagle-has-landed.mp3` | Apollo 11, « The Eagle has landed » (1969) | NASA | File:Apollo_11_Eagle_Has_Landed.mp3 |
| `armstrong-small-step.ogg` | Apollo 11, « One small step » (1969) | Neil Armstrong / NASA | File:Armstrong_Small_Step.ogg |
| `mars-perseverance.ogg` | Vent de Mars, micro de Perseverance (2021) | NASA/JPL-Caltech | File:NASA's_Perseverance_Rover_Microphone_Captures_Sounds_from_Mars.ogg |
| `mars-ingenuity.ogg` | Vol de l'hélicoptère Ingenuity (2021) | NASA/JPL-Caltech/LANL/CNES/CNRS/ISAE-Supaéro | File:Sounds-of-Mars_-Helicopter_Flying_on_Mars.ogg |
| `mars-dust-devil.oga` | Tourbillon de poussière martien (2021) | NASA/JPL-Caltech/LANL/CNES/CNRS/INTA-CSIC/Space Science Institute/ISAE-Supaero | File:NASA's_Perseverance_Records_a_Martian_Dust_Devil.oga |

L'usage des contenus de la NASA ne doit pas laisser croire à un soutien de la NASA ; le logo de la NASA n'est pas utilisé.

## Contenu des quiz

Les questions du quiz de base (`js/questions.js`) sont distribuées sous la même licence que le code.
Une licence Creative Commons dédiée aux quiz partagés (par exemple CC BY-SA 4.0) est envisagée.
