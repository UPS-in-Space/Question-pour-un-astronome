// outils/quiz-prets.js : fabrique les quiz prêts à l'emploi du dossier quizzes/
// ---------------------------------------------------------------------------
// Usage : node outils/quiz-prets.js   (puis node outils/liste-quiz.js)
// Écrit quizzes/systeme-solaire.quiz.zip, missions-spatiales.quiz.zip et constellations.quiz.zip
// à partir des questions ci-dessous. Ils apparaissent dans « Quiz de l'association » sur l'écran
// d'accueil, et dans l'éditeur (« Partir d'un modèle »). Sans images : ils restent légers.
// Pour les modifier : changer ce fichier et relancer, ou les ouvrir dans l'éditeur.
// ---------------------------------------------------------------------------
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const fflate = require('../vendor/fflate.min.js');

const ctx = { window: {}, fflate, console, Blob: global.Blob, TextEncoder, TextDecoder };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'quiz-format.js'), 'utf8'), ctx);
const QF = ctx.window.QuizFormat;

// --- Aides de saisie
const qcm = (q, good, bad, d = '', difficulty = 1) => ({ q, d, difficulty, choices: [{ text: good, correct: true }, ...bad.map(text => ({ text, correct: false }))] });
const tf = (q, answer, d = '', difficulty = 1) => ({ q, answer, d, difficulty });
const est = (q, value, unit, d = '', scoring = { mode: 'closest' }, difficulty = 2) => ({ q, value, unit, d, scoring: Object.assign({ tolerance: 10, toleranceType: 'pct' }, scoring), difficulty });
const ord = (q, items, d = '', difficulty = 2) => ({ q, items, d, difficulty });
const match = (q, pairs, d = '', difficulty = 2) => ({ q, pairs: pairs.map(([left, right]) => ({ left, right })), d, difficulty });
const buz = (q, a, d = '', difficulty = 1) => ({ q, a, d, difficulty });

function round(type, title, intro, questions, settings = {}) {
    const r = QF.newRound(type);
    r.title = title;
    r.intro = intro;
    Object.assign(r.settings, settings);
    r.questions = questions.map(raw => QF.normalizeQuestion(raw, type));
    return r;
}

const QUIZZES = [
    {
        file: 'systeme-solaire.quiz.zip',
        title: 'Le Système solaire',
        description: 'Planètes, lunes et records du Système solaire : un quiz pour tous les publics.',
        rounds: [
            round('qcm', 'Les planètes', 'Quatre propositions, une seule bonne réponse.', [
                qcm('Quelle est la planète la plus proche du Soleil ?', 'Mercure', ['Vénus', 'Mars', 'La Terre'], 'Mercure fait le tour du Soleil en 88 jours.'),
                qcm('Quelle planète est surnommée « la planète rouge » ?', 'Mars', ['Jupiter', 'Vénus', 'Saturne'], "Sa couleur vient de l'oxyde de fer (la rouille) de son sol."),
                qcm('Quelle est la plus grande planète du Système solaire ?', 'Jupiter', ['Saturne', 'Neptune', 'Uranus'], 'Plus de 1 300 Terres tiendraient dans Jupiter.'),
                qcm('Quelle planète tourne « couchée » sur le côté ?', 'Uranus', ['Neptune', 'Saturne', 'Mars'], "Son axe de rotation est incliné d'environ 98°.", 2),
                qcm('Quel est le plus grand satellite de Saturne ?', 'Titan', ['Encelade', 'Europe', 'Phobos'], 'Titan a une atmosphère épaisse et des lacs de méthane.', 2),
                qcm('Quelle est la planète la plus chaude du Système solaire ?', 'Vénus', ['Mercure', 'Mars', 'Jupiter'], "Son effet de serre fait monter sa surface vers 465 °C, plus que Mercure pourtant plus proche du Soleil.", 2)
            ]),
            round('truefalse', 'Vrai ou faux ?', 'Une affirmation : vrai ou faux ?', [
                tf('La Lune montre toujours la même face à la Terre.', true, 'Elle tourne sur elle-même en autant de temps qu\'elle fait le tour de la Terre.'),
                tf('Pluton est classée « planète naine » depuis 2006.', true, "L'Union astronomique internationale a créé cette catégorie en 2006."),
                tf('Le Soleil est une étoile.', true, "C'est une étoile naine jaune, âgée d'environ 4,6 milliards d'années."),
                tf('Saturne est la seule planète qui possède des anneaux.', false, 'Jupiter, Uranus et Neptune ont aussi des anneaux, bien plus discrets.'),
                tf('Sur Vénus, un jour dure plus longtemps qu\'une année.', true, 'Vénus tourne sur elle-même en 243 jours et autour du Soleil en 225 jours.', 3),
                tf('Mars possède trois lunes.', false, 'Mars a deux petites lunes : Phobos et Déimos.')
            ]),
            round('estimate', 'Estimations', 'Le plus proche de la bonne valeur gagne.', [
                est('Quelle est la distance moyenne entre la Terre et la Lune ?', 384400, 'km', 'Environ 30 fois le diamètre de la Terre.'),
                est('Combien de minutes la lumière du Soleil met-elle pour arriver jusqu\'à nous ?', 8.3, 'min', 'Environ 8 minutes et 20 secondes.'),
                est('Combien de jours dure une année sur Mars ?', 687, 'jours', 'Presque deux années terrestres.', undefined, 3),
                est('Quel est le diamètre de la Terre ?', 12742, 'km', 'Un peu plus de 40 000 km de tour à l\'équateur.')
            ]),
            round('order', "Dans l'ordre", "Remettez les éléments dans le bon ordre sur votre téléphone.", [
                ord('Du plus proche au plus éloigné du Soleil :', ['Mercure', 'Vénus', 'La Terre', 'Mars', 'Jupiter']),
                ord('De la plus petite à la plus grande :', ['Mercure', 'Mars', 'Vénus', 'La Terre'], 'Diamètres : Mercure 4 879 km, Mars 6 779 km, Vénus 12 104 km, Terre 12 742 km.', 3)
            ]),
            round('buzzer', 'Au buzzer', 'La première équipe qui buzze répond.', [
                buz('Quelle planète possède la Grande Tache rouge ?', 'Jupiter', 'Une tempête géante observée depuis plus de 150 ans.'),
                buz('Quel est le plus gros objet de la ceinture d\'astéroïdes, entre Mars et Jupiter ?', 'Cérès', "C'est une planète naine, visitée par la sonde Dawn.", 2),
                buz('Quel volcan martien est le plus haut du Système solaire ?', 'Olympus Mons', 'Il culmine à plus de 20 km au-dessus des plaines voisines.', 2),
                buz('Quelle sonde a survolé Pluton en 2015 ?', 'New Horizons', 'Elle a révélé un grand glacier en forme de cœur.', 2),
                buz('Comment appelle-t-on les quatre grandes lunes de Jupiter découvertes en 1610 ?', 'Les satellites galiléens', 'Io, Europe, Ganymède et Callisto, découvertes par Galilée.', 3),
                buz('Combien de planètes compte le Système solaire ?', '8', 'Mercure, Vénus, la Terre, Mars, Jupiter, Saturne, Uranus et Neptune.')
            ])
        ]
    },
    {
        file: 'missions-spatiales.quiz.zip',
        title: 'Missions spatiales',
        description: "De Spoutnik à James Webb : les grandes dates de la conquête spatiale.",
        rounds: [
            round('qcm', 'Les pionniers', 'Quatre propositions, une seule bonne réponse.', [
                qcm('Qui a été le premier humain dans l\'espace ?', 'Youri Gagarine', ['Neil Armstrong', 'Alan Shepard', 'John Glenn'], 'Le 12 avril 1961, à bord de Vostok 1.'),
                qcm('En quelle année l\'Homme a-t-il marché sur la Lune pour la première fois ?', '1969', ['1965', '1972', '1961'], 'Le 21 juillet 1969 (heure française), avec Apollo 11.'),
                qcm('Comment s\'appelait le premier satellite artificiel ?', 'Spoutnik 1', ['Explorer 1', 'Vostok 1', 'Luna 1'], 'Lancé par l\'URSS le 4 octobre 1957.'),
                qcm('Quel télescope spatial a été lancé en décembre 2021 ?', 'James Webb', ['Hubble', 'Kepler', 'Gaia'], 'Il observe en infrarouge, à 1,5 million de km de la Terre.'),
                qcm('Quel astronaute français a commandé la Station spatiale internationale en 2021 ?', 'Thomas Pesquet', ['Jean-Loup Chrétien', 'Claudie Haigneré', 'Philippe Perrin'], 'Pendant sa mission Alpha.', 2),
                qcm('Quel rover de la NASA s\'est posé sur Mars en février 2021 ?', 'Perseverance', ['Curiosity', 'Opportunity', 'Spirit'], 'Il était accompagné du petit hélicoptère Ingenuity.', 2)
            ]),
            round('truefalse', 'Vrai ou faux ?', 'Une affirmation : vrai ou faux ?', [
                tf('La Station spatiale internationale fait le tour de la Terre en environ 90 minutes.', true, 'Soit environ 16 tours par jour.'),
                tf('Laïka, la chienne envoyée en orbite en 1957, est revenue sur Terre.', false, 'Le retour n\'était pas prévu : elle est morte pendant le vol.', 2),
                tf('La mission Apollo 13 s\'est posée sur la Lune.', false, 'Après l\'explosion d\'un réservoir, l\'équipage a contourné la Lune et est rentré sain et sauf.'),
                tf('Les sondes Voyager 1 et 2 sont sorties de l\'héliosphère.', true, 'Voyager 1 en 2012, Voyager 2 en 2018.', 3),
                tf('Valentina Terechkova a été la première femme dans l\'espace.', true, 'En juin 1963, à bord de Vostok 6.')
            ]),
            round('order', 'La frise', 'Remettez les événements dans l\'ordre chronologique.', [
                ord('Du plus ancien au plus récent :', ['Spoutnik 1', 'Vol de Gagarine', 'Premiers pas sur la Lune', 'Lancement de Hubble', 'Lancement de James Webb'], '1957, 1961, 1969, 1990, 2021.'),
                ord('Du plus ancien au plus récent :', ['Premier vol de la navette spatiale', 'Lancement de la station Mir', 'Premier module de l\'ISS', 'Philae se pose sur une comète'], '1981, 1986, 1998, 2014.', 3)
            ]),
            round('buzzer', 'Au buzzer', 'La première équipe qui buzze répond.', [
                buz('Depuis quelle ville de Guyane décollent les fusées Ariane ?', 'Kourou', 'Proche de l\'équateur, ce qui aide les fusées.'),
                buz('Comment s\'appelait le module lunaire d\'Apollo 11 ?', 'Eagle', '« The Eagle has landed. »', 2),
                buz('Quelle sonde européenne a accompagné la comète Tchourioumov-Guérassimenko ?', 'Rosetta', 'Elle a déposé l\'atterrisseur Philae en novembre 2014.', 2),
                buz('Quel programme de la NASA doit ramener des humains sur la Lune ?', 'Artemis', 'Artemis est la sœur jumelle d\'Apollon dans la mythologie grecque.'),
                buz('Quelle fusée européenne succède à Ariane 5 ?', 'Ariane 6', 'Son premier vol a eu lieu en juillet 2024.')
            ]),
            round('estimate', 'Estimations', 'Le plus proche de la bonne valeur gagne.', [
                est('À quelle altitude orbite la Station spatiale internationale ?', 400, 'km', 'Entre 370 et 460 km selon les périodes.', { mode: 'zone', tolerance: 15 }),
                est('Combien de personnes ont marché sur la Lune ?', 12, 'personnes', 'Entre 1969 et 1972, lors de six missions Apollo.'),
                est('En quelle année Spoutnik 1 a-t-il été lancé ?', 1957, '', 'Le 4 octobre 1957 : le début de l\'ère spatiale.')
            ])
        ]
    },
    {
        file: 'constellations.quiz.zip',
        title: 'Étoiles et constellations',
        description: 'Repérer les étoiles et les constellations du ciel nocturne : idéal pour une soirée d\'observation.',
        rounds: [
            round('qcm', 'Le ciel du soir', 'Quatre propositions, une seule bonne réponse.', [
                qcm('Quelle étoile indique à peu près la direction du nord ?', 'L\'étoile Polaire', ['Sirius', 'Véga', 'Bételgeuse'], 'Elle est presque alignée avec l\'axe de rotation de la Terre.'),
                qcm('Dans quelle constellation se trouve Bételgeuse ?', 'Orion', ['Le Taureau', 'Le Cygne', 'La Lyre'], 'C\'est l\'épaule rouge du chasseur Orion.'),
                qcm('Quelle est l\'étoile la plus brillante du ciel nocturne ?', 'Sirius', ['Véga', 'L\'étoile Polaire', 'Arcturus'], 'Elle se trouve dans le Grand Chien, à 8,6 années-lumière.'),
                qcm('Combien de constellations officielles compte le ciel ?', '88', ['12', '48', '110'], 'Leurs limites ont été fixées par l\'Union astronomique internationale en 1930.', 2),
                qcm('Quel astérisme célèbre fait partie de la Grande Ourse ?', 'Le Grand Chariot', ['La Ceinture d\'Orion', 'Le Triangle d\'été', 'La Croix du Sud'], 'On l\'appelle aussi la Grande Casserole.'),
                qcm('Quelle est l\'étoile la plus brillante de la constellation de la Lyre ?', 'Véga', ['Deneb', 'Altaïr', 'Rigel'], 'Elle brille au-dessus de nos têtes les soirs d\'été.', 2)
            ]),
            round('truefalse', 'Vrai ou faux ?', 'Une affirmation : vrai ou faux ?', [
                tf('Les étoiles d\'une même constellation sont toutes à la même distance de la Terre.', false, 'Elles semblent proches vues d\'ici, mais peuvent être à des distances très différentes.', 2),
                tf('Le Triangle d\'été est formé de Véga, Deneb et Altaïr.', true, 'Trois étoiles de la Lyre, du Cygne et de l\'Aigle.'),
                tf('L\'étoile Polaire est l\'étoile la plus brillante du ciel.', false, 'Elle est assez modeste : c\'est sa position qui la rend utile.'),
                tf('Les Pléiades sont un amas d\'étoiles visible à l\'œil nu.', true, 'Dans la constellation du Taureau, on en voit 6 ou 7 sans instrument.'),
                tf('La Croix du Sud est bien visible depuis la France métropolitaine.', false, 'Elle se voit dans l\'hémisphère sud (et depuis les régions proches de l\'équateur).', 2)
            ]),
            round('match', 'Chaque étoile à sa place', 'Associez chaque étoile à sa constellation.', [
                match('Associez chaque étoile à sa constellation :', [['Bételgeuse', 'Orion'], ['Véga', 'La Lyre'], ['Deneb', 'Le Cygne'], ['Aldébaran', 'Le Taureau'], ['Antarès', 'Le Scorpion']])
            ]),
            round('buzzer', 'Au buzzer', 'La première équipe qui buzze répond.', [
                buz('Comment appelle-t-on les trois étoiles alignées au centre d\'Orion ?', 'La Ceinture d\'Orion', 'On les appelle aussi « les Trois Rois ».'),
                buz('Quelle galaxie voisine peut-on voir à l\'œil nu depuis l\'hémisphère nord ?', 'La galaxie d\'Andromède', 'Elle est à environ 2,5 millions d\'années-lumière.', 2),
                buz('Comment s\'appelle la bande lumineuse qui traverse le ciel par une nuit bien noire ?', 'La Voie lactée', 'C\'est notre galaxie, vue par la tranche.'),
                buz('Quelle constellation en forme de W se trouve près de l\'étoile Polaire ?', 'Cassiopée', 'Elle est visible toute l\'année en France.'),
                buz('Quelle pluie d\'étoiles filantes a lieu chaque année vers le 12 août ?', 'Les Perséides', 'Des poussières laissées par la comète Swift-Tuttle.', 2)
            ]),
            round('estimate', 'Estimations', 'Le plus proche de la bonne valeur gagne.', [
                est('À combien d\'années-lumière se trouve Proxima du Centaure, l\'étoile la plus proche du Soleil ?', 4.24, 'années-lumière', 'Sa lumière met un peu plus de 4 ans à nous parvenir.', { mode: 'zone', tolerance: 0.5, toleranceType: 'abs' }, 3),
                est('En quelle année Galilée a-t-il commencé à observer le ciel avec une lunette ?', 1609, '', 'Il découvre ensuite les lunes de Jupiter et les phases de Vénus.')
            ])
        ]
    }
];

const dir = path.join(__dirname, '..', 'quizzes');
for (const def of QUIZZES) {
    const quiz = QF.newQuiz();
    quiz.meta.title = def.title;
    quiz.meta.author = 'Questions pour un Astronome';
    quiz.meta.description = def.description;
    quiz.rounds = def.rounds;
    const issues = QF.validateQuiz(quiz, () => true).filter(i => i.level === 'error');
    if (issues.length) { console.error(`✗ ${def.file} :`, issues.map(i => i.msg).join(' | ')); process.exitCode = 1; continue; }
    const out = JSON.parse(JSON.stringify(quiz));
    out.meta.updated = new Date().toISOString();
    const zip = fflate.zipSync({ 'quiz.json': [fflate.strToU8(JSON.stringify(out, null, 2)), { level: 6 }] });
    fs.writeFileSync(path.join(dir, def.file), zip);
    console.log(`✓ ${def.file} : ${QF.countQuestions(quiz)} questions`);
}
console.log('Pensez à lancer : node outils/liste-quiz.js');
