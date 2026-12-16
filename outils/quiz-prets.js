// outils/quiz-prets.js : fabrique les quiz prêts à l'emploi du dossier quizzes/
// ---------------------------------------------------------------------------
// Usage : node outils/quiz-prets.js   (puis node outils/liste-quiz.js) ; node outils/quiz-prets.js banc-essai : ce quiz seul
// Écrit quizzes/systeme-solaire.quiz.zip, missions-spatiales.quiz.zip, constellations.quiz.zip
// et banc-essai.quiz.zip (une manche par type, les 21, pour tester le jeu à la main)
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
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js/quiz-format.js'), 'utf8'), ctx);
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

// ---------------------------------------------------------------------------
// Banc d'essai : une manche par type, réponses écrites dans les questions, pour tester le jeu à la main.
// Image et son fabriqués ici (aucun fichier extérieur, aucun droit à vérifier).
// ---------------------------------------------------------------------------
const zlib = require('zlib');

// Image PNG 960 × 540 : Soleil à gauche, planètes alignées, Saturne et ses anneaux
function benchPng() {
    const W = 960, H = 540;
    const bodies = [
        { x: 90, y: 270, r: 110, c: [255, 205, 60] },     // Soleil (cases de gauche)
        { x: 260, y: 270, r: 14, c: [170, 160, 150] },    // Mercure
        { x: 330, y: 270, r: 22, c: [235, 200, 140] },    // Vénus
        { x: 410, y: 270, r: 24, c: [70, 140, 230] },     // Terre
        { x: 480, y: 270, r: 18, c: [215, 90, 50] },      // Mars
        { x: 590, y: 270, r: 55, c: [220, 170, 120] },    // Jupiter
        { x: 735, y: 270, r: 42, c: [240, 215, 140] },    // Saturne (cible de l'épingle)
        { x: 860, y: 270, r: 30, c: [130, 210, 220] }     // Uranus
    ];
    const raw = Buffer.alloc((W * 3 + 1) * H);
    for (let y = 0; y < H; y++) {
        const row = y * (W * 3 + 1);
        raw[row] = 0;
        for (let x = 0; x < W; x++) {
            let c = [20 + (y * 15 / H) | 0, 18, 45 + (x * 20 / W) | 0];
            if (((x * 7919 + y * 104729) % 977) === 0) c = [255, 255, 255];   // étoiles
            const dxs = x - 735, dys = (y - 270) * 3.2;
            const ring = Math.hypot(dxs, dys);
            if (ring > 55 && ring < 78) c = [200, 180, 130];                  // anneaux de Saturne
            for (const b of bodies) {
                const d = Math.hypot(x - b.x, y - b.y);
                if (d <= b.r) { const k = 1 - 0.35 * (d / b.r); c = b.c.map(v => Math.round(v * k)); }
            }
            raw[row + 1 + x * 3] = c[0]; raw[row + 2 + x * 3] = c[1]; raw[row + 3 + x * 3] = c[2];
        }
    }
    const chunk = (type, data) => {
        const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
        const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
        const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
        return Buffer.concat([len, td, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
        chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// Son WAV : trois bips montants (1,2 s, 22 kHz, mono)
function benchWav() {
    const rate = 22050, notes = [523.25, 659.25, 783.99], dur = 0.4, n = Math.round(rate * dur * notes.length);
    const data = Buffer.alloc(n * 2);
    for (let i = 0; i < n; i++) {
        const t = i / rate, k = Math.floor(t / dur), local = t - k * dur;
        const env = Math.min(1, local / 0.02) * Math.min(1, (dur - local) / 0.08);
        data.writeInt16LE(Math.round(Math.sin(2 * Math.PI * notes[k] * t) * env * 0.5 * 32767), i * 2);
    }
    const h = Buffer.alloc(44);
    h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
    h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
    h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
    return Buffer.concat([h, data]);
}

function benchRound(type, title, rules, questions, settings = {}) {
    const r = round(type, title, '', questions, settings);
    r.rules = rules;
    return r;
}
const IMG = 'images/banc-systeme.png', SON = 'sons/banc-bips.wav';
const it = (q, a) => `${q} (réponse : ${a})`;

// Carte du ciel dans Node (traits des constellations pour « Tracer »), comme dans l'éditeur (js/editor-sky.js, traceFigure)
ctx.document = { currentScript: null };
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'vendor/sky-data.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js/sky-map.js'), 'utf8'), ctx);
const SKY = ctx.window.SKY_DATA, SkyMap = vm.runInContext('SkyMap', ctx);
function traceQuestion(con, q) {
    const c = SKY.cons.find(x => x[0] === con);
    const fig = SkyMap.figure(con, 'simple');
    const pts = fig.segs.flatMap(sg => [[sg[0], sg[1], sg[2]], [sg[3], sg[4], sg[5]]]);
    const R = Math.PI / 180;
    let x = 0, y = 0, z = 0;
    pts.forEach(p => { x += Math.cos(p[1] * R) * Math.cos(p[0] * R); y += Math.cos(p[1] * R) * Math.sin(p[0] * R); z += Math.sin(p[1] * R); });
    const center = { ra: Math.round((((Math.atan2(y, x) / R) % 360) + 360) % 360 * 100) / 100, dec: Math.round(Math.atan2(z, Math.hypot(x, y)) / R * 100) / 100 };
    const far = Math.max(...pts.map(p => QF.skyDistance(center, { ra: p[0], dec: p[1] })));
    const faintest = Math.max(0, ...pts.map(p => p[2]));
    return {
        q, d: '', difficulty: 1, con, conName: c[1], figure: 'simple',
        lines: fig.segs.map(sg => [sg[0], sg[1], sg[3], sg[4]]).slice(0, 80),
        view: { mode: 'free', ra: center.ra, dec: center.dec, fov: Math.max(20, Math.min(70, Math.round(far * 2.6))) },
        show: { lines: false, conNames: false, starNames: false, grid: false, milkyway: true, messier: false, ngc: false, planets: false, mag: Math.min(6, Math.max(5, Math.ceil(faintest * 2) / 2)) },
        scoring: { mode: 'partial' }
    };
}
const star = name => { const s = SKY.names.find(n => n[3] === name); return { ra: s[0], dec: s[1], name }; };
const geoPin = (lat, lon) => ({ x: Math.round(((lon + 180) / 360) * 10000) / 10000, y: Math.round(((90 - lat) / 180) * 10000) / 10000 });
const themed = (type, title, rules, themes, settings = {}) => {
    const r = benchRound(type, title, rules, [], settings);
    r.themes = themes.map(([name, qs]) => ({ id: '', name, questions: qs.map(q => QF.normalizeQuestion(q, type)) }));
    return r;
};

// Une manche par type (les 21), numérotées dans l'ordre ; la réponse est écrite dans chaque question
const BENCH_ROUNDS = [
    benchRound('buzzer', 'Buzzer, son et image', "Le premier qui buzze répond. Une question joue un son, une autre montre une image.", [
        Object.assign(buz(it('Que joue ce son ?', 'trois bips'), 'Trois bips', 'Le son est joué sur l\'écran principal.'), { media: SON }),
        Object.assign(buz(it('Quelle planète a des anneaux sur cette image ?', 'Saturne'), 'Saturne'), { img: IMG }),
        buz(it('Combien font 2 + 2 ?', '4'), '4')
    ]),
    themed('carte', 'À la carte', '', [
        ['Planètes', [buz(it('Planète rouge ?', 'Mars'), 'Mars'), buz(it('Plus grande planète ?', 'Jupiter'), 'Jupiter', '', 2)]],
        ['Étoiles', [buz(it('Étoile du Système solaire ?', 'le Soleil'), 'Le Soleil'), buz(it('Étoile qui indique le nord ?', 'la Polaire'), "L'étoile Polaire", '', 2)]]
    ], { perTheme: 2, steal: true }),
    themed('grid', 'Grille de catégories', "Choisissez une case : plus elle vaut de points, plus la question est dure.", [
        ['Lune', [buz(it('Satellite de la Terre ?', 'la Lune'), 'La Lune'), buz(it('Premier homme sur la Lune ?', 'Neil Armstrong'), 'Neil Armstrong', '', 2)]],
        ['Soleil', [buz(it('Couleur du Soleil sur l\'image ?', 'jaune'), 'Jaune'), buz(it('Le Soleil est-il une étoile ou une planète ?', 'une étoile'), 'Une étoile', '', 2)]],
        ['Fusées', [buz(it('Fusée européenne ?', 'Ariane'), 'Ariane'), buz(it('Centre spatial de Guyane : quelle ville ?', 'Kourou'), 'Kourou', '', 2)]]
    ], { perTheme: 2, first: 'lowest' }),
    benchRound('progressive', 'Texte progressif', '', [
        buz(it('Je suis la planète où nous vivons, la troisième à partir du Soleil', 'la Terre'), 'La Terre'),
        buz(it('Je suis le satellite naturel de la Terre', 'la Lune'), 'La Lune')
    ]),
    benchRound('reveal', 'Image qui se dévoile', '', [
        Object.assign(buz(it('Que montre cette image ?', 'des planètes'), 'Le Système solaire'), { img: IMG })
    ], { duration: 20 }),
    benchRound('qcm', 'QCM', '', [
        qcm(it('Couleur du Soleil sur l\'image ?', 'jaune'), 'Jaune', ['Bleu', 'Vert', 'Violet']),
        qcm(it('Combien de lunes a la Terre ?', '1'), '1', ['0', '2', '3']),
        { q: it('Lesquelles sont des planètes ? (plusieurs réponses)', 'Mars et Vénus'), d: '', difficulty: 2, choices: [{ text: 'Mars', correct: true }, { text: 'Sirius', correct: false }, { text: 'Vénus', correct: true }, { text: 'La Lune', correct: false }] }
    ], { duration: 15, speedBonus: true }),
    benchRound('truefalse', 'Vrai ou faux', '', [
        tf(it('La Terre est ronde.', 'vrai'), true),
        tf(it('La Lune est une étoile.', 'faux'), false)
    ], { duration: 10 }),
    benchRound('estimate', 'Estimation', '', [
        est(it('Combien de planètes dans le Système solaire ?', '8 ; le plus proche gagne'), 8, 'planètes', '', { mode: 'closest' }, 1),
        est(it('Combien de jours dans une année ?', '365 ; à 10 près'), 365, 'jours', '', { mode: 'zone', tolerance: 10, toleranceType: 'abs' }, 1),
        est(it('Distance Terre-Soleil ?', '150 millions de km ; points dégressifs selon l\'ordre de grandeur'), 150000000, 'km', '', { mode: 'log', full: 1.5, zero: 10 }, 2)
    ], { duration: 20 }),
    benchRound('image', 'Placer sur l\'image', '', [
        { q: it('Touchez la case où se trouve le Soleil', 'cases de gauche'), d: '', difficulty: 1, img: IMG, variant: 'grid', grid: { rows: 3, cols: 4, cells: [0, 4, 8] } },
        { q: it('Touchez Saturne', 'la planète à anneaux'), d: '', difficulty: 1, img: IMG, variant: 'pin', pin: { x: 735 / 960, y: 0.5, radius: 0.05, outer: 0.2, aspect: 960 / 540 } }
    ], { duration: 25 }),
    benchRound('sky', 'Carte du ciel', '', [
        { q: it('Placez Sirius sur la carte', 'sous la ceinture d\'Orion, à gauche'), d: '', difficulty: 1, target: star('Sirius'), view: { mode: 'free', ra: 95, dec: -5, fov: 70 }, scoring: { mode: 'gradient', radius: 4, outer: 25 } },
        { q: it('Pointez Véga dans l\'oculaire', 'l\'étoile brillante de la Lyre'), d: '', difficulty: 2, target: star('Véga'), view: { mode: 'eyepiece', ra: 285, dec: 36, fov: 30 }, show: { lines: true, conNames: false, starNames: false, grid: false, milkyway: true, messier: false, ngc: false, planets: false, mag: 5 }, scoring: { mode: 'gradient', radius: 3, outer: 12 } }
    ], { duration: 30 }),
    benchRound('skyid', 'Quel astre ?', '', [
        { q: it('Quelle est cette étoile ?', 'Bételgeuse'), d: '', difficulty: 1, answerMode: 'qcm', target: star('Bételgeuse'), view: { mode: 'fixed', ra: star('Bételgeuse').ra, dec: star('Bételgeuse').dec, fov: 40 },
            choices: [{ text: 'Bételgeuse', correct: true }, { text: 'Sirius', correct: false }, { text: 'Véga', correct: false }, { text: 'Polaris', correct: false }] },
        { q: it('Quelle est cette étoile ? (réponse au clavier)', 'Arcturus'), d: '', difficulty: 2, answerMode: 'text', a: 'Arcturus', accept: ['Arcturus', 'Arcturius'], target: star('Arcturus'), view: { mode: 'fixed', ra: star('Arcturus').ra, dec: star('Arcturus').dec, fov: 40 } }
    ], { duration: 25 }),
    benchRound('trace', 'Tracer la constellation', '', [
        traceQuestion('Cas', it('Reliez les étoiles de Cassiopée', 'un W')),
        traceQuestion('Ori', it('Reliez les étoiles d\'Orion', 'le sablier et la ceinture'))
    ], { duration: 45 }),
    benchRound('geo', 'Géolocalisation', '', [
        { q: it('Où est Toulouse ?', 'sud-ouest de la France'), d: '', difficulty: 1, map: 'terre', place: 'Toulouse', pin: Object.assign(geoPin(43.6, 1.44), { radius: 0.02, outer: 0.1, aspect: 0.5 }), img: IMG },
        { q: it('Où Apollo 11 s\'est-il posé ?', 'mer de la Tranquillité'), d: '', difficulty: 2, map: 'lune', place: 'Mer de la Tranquillité', showNames: true, pin: Object.assign(geoPin(0.67, 23.47), { radius: 0.03, outer: 0.12, aspect: 0.5 }), img: IMG }
    ], { duration: 30 }),
    benchRound('order', 'Remettre dans l\'ordre', '', [
        ord(it('Du plus proche au plus loin du Soleil', 'Mercure, Vénus, Terre, Mars'), ['Mercure', 'Vénus', 'Terre', 'Mars'], '', 1)
    ], { duration: 25 }),
    benchRound('match', 'Associer', '', [
        match(it('Associez chaque planète à sa couleur', 'Mars rouge, Terre bleue, Soleil jaune'), [['Mars', 'Rouge'], ['Terre', 'Bleue'], ['Soleil', 'Jaune']], '', 1)
    ], { duration: 25 }),
    benchRound('sort', 'Classer', '', [
        { q: it('Planète ou étoile ?', 'Mars et Vénus planètes ; Sirius et Véga étoiles'), d: '', difficulty: 1, cats: ['Planète', 'Étoile'],
            items: [{ text: 'Mars', cat: 0 }, { text: 'Sirius', cat: 1 }, { text: 'Vénus', cat: 0 }, { text: 'Véga', cat: 1 }] },
        { q: it('Rangez dans les trois familles', 'Lune satellite, Jupiter planète, Soleil étoile, Titan satellite'), d: '', difficulty: 2, cats: ['Étoile', 'Planète', 'Satellite'],
            items: [{ text: 'Lune', cat: 2 }, { text: 'Jupiter', cat: 1 }, { text: 'Soleil', cat: 0 }, { text: 'Titan', cat: 2 }] }
    ], { duration: 30 }),
    benchRound('text', 'Réponse libre', '', [
        Object.assign(buz(it('Nom de notre galaxie ?', 'Voie lactée'), 'La Voie lactée'), { accept: ['Voie lactée', 'Voie lactee', 'Milky Way'] }),
        buz(it('Planète rouge ? (essayez une faute : « Mras »)', 'Mars'), 'Mars')
    ], { duration: 20 }),
    benchRound('intrus', 'Intrus', '', [
        { q: it('Lequel n\'est pas une planète ?', 'la Lune'), d: '', difficulty: 1, choices: [{ text: 'Mars', correct: false }, { text: 'La Lune', correct: true }, { text: 'Vénus', correct: false }, { text: 'Jupiter', correct: false }] }
    ], { duration: 15 }),
    benchRound('timeline', 'Ligne du temps', '', [
        { q: it('Premier pas sur la Lune ?', '1969 ; avec curseur'), d: '', difficulty: 1, value: 1969, unit: '', min: 1900, max: 2030, scoring: { mode: 'gradient', tolerance: 20 } },
        { q: it('Lancement de Spoutnik ?', '1957 ; sans curseur, au clavier'), d: '', difficulty: 1, value: 1957, unit: '', scoring: { mode: 'zone', tolerance: 5 } }
    ], { duration: 20 }),
    benchRound('rafale', 'Rafale vrai/faux', '', [
        { q: it('Enchaînez !', 'vrai, faux, vrai, faux'), d: '', difficulty: 1, statements: [
            { text: 'Le Soleil est une étoile', answer: true }, { text: 'Mars est bleue', answer: false },
            { text: 'Jupiter est une planète géante', answer: true }, { text: 'La Lune a des anneaux', answer: false }] }
    ], { duration: 25 }),
    benchRound('mixed', 'Manche mixte', "Un peu de tout : selon la question, on buzze ou on répond sur son téléphone.", [
        Object.assign(qcm(it('Planète la plus proche du Soleil ?', 'Mercure'), 'Mercure', ['Mars', 'Neptune']), { type: 'qcm' }),
        Object.assign(buz(it('Couleur de Mars ?', 'rouge'), 'Rouge'), { type: 'buzzer' }),
        Object.assign(tf(it('Saturne a des anneaux.', 'vrai'), true), { type: 'truefalse' }),
        Object.assign(est(it('Combien de lunes a Mars ?', '2'), 2, 'lunes', '', { mode: 'closest' }, 1), { type: 'estimate' }),
        { type: 'sort', q: it('Planète ou étoile ?', 'Terre planète, Rigel étoile'), d: '', difficulty: 1, cats: ['Planète', 'Étoile'], items: [{ text: 'Terre', cat: 0 }, { text: 'Rigel', cat: 1 }, { text: 'Uranus', cat: 0 }] },
        { type: 'skyid', q: it('Quelle est cette étoile ?', 'Sirius'), d: '', difficulty: 1, answerMode: 'qcm', target: star('Sirius'), view: { mode: 'fixed', ra: star('Sirius').ra, dec: star('Sirius').dec, fov: 40 },
            choices: [{ text: 'Sirius', correct: true }, { text: 'Rigel', correct: false }, { text: 'Capella', correct: false }, { text: 'Antarès', correct: false }] }
    ])
];
BENCH_ROUNDS.forEach((r, i) => { r.title = `${i + 1} · ${r.title}`; });
// Chaque type du jeu doit avoir sa manche : un nouveau type oublié ici arrête la fabrication
const missing = QF.TYPE_KEYS.filter(k => !BENCH_ROUNDS.some(r => r.type === k));
if (missing.length) { console.error('✗ banc-essai : types sans manche :', missing.join(', ')); process.exit(1); }

QUIZZES.push({
    file: 'banc-essai.quiz.zip',
    title: "Banc d'essai (test du jeu)",
    description: `Quiz technique : une manche par type de question (les ${QF.TYPE_KEYS.length}), avec la réponse écrite dans chaque question, pour vérifier le jeu à la main avant une soirée.`,
    rules: "**Quiz de test.** Chaque manche essaie un type de question ; la bonne réponse est écrite entre parenthèses.\nÀ vérifier : buzzers, réponses sur les téléphones, points, minuteurs, image, son, carte du ciel, cartes, télécommande.",
    files: { [IMG]: benchPng(), [SON]: benchWav() },
    rounds: BENCH_ROUNDS
});

// « Sons de l'espace » : vrais enregistrements, tous du domaine public (NASA, NASA/JPL-Caltech), pris sur
// Wikimedia Commons et rangés dans outils/sons/ (sources et licences : NOTICE.md)
const sonsDir = path.join(__dirname, 'sons');
const son = f => 'sons/' + f;
const SOURCES = 'Son : NASA, domaine public.';
const MARS = 'Son : NASA/JPL-Caltech/LANL/CNES/CNRS/ISAE-Supaero, domaine public.';
const withMedia = (q, f, credit) => Object.assign(q, { media: son(f), d: (q.d ? q.d + '\n' : '') + '*' + credit + '*' });
QUIZZES.push({
    file: 'sons-espace.quiz.zip',
    title: "Sons de l'espace",
    description: "Son mystère : le bip de Spoutnik, Apollo 11, le vent de Mars, l'hélicoptère Ingenuity… De vrais enregistrements à reconnaître.",
    files: Object.fromEntries(fs.readdirSync(sonsDir).filter(f => /\.(mp3|ogg|oga)$/.test(f)).map(f => [son(f), fs.readFileSync(path.join(sonsDir, f))])),
    rounds: [
        round('buzzer', 'Son mystère', "Écoutez bien : la première équipe qui buzze dit ce qu'on entend.", [
            withMedia(buz('Quel est ce son, capté par les radioamateurs du monde entier en octobre 1957 ?', 'Le « bip-bip » de Spoutnik 1',
                'Le premier satellite artificiel, lancé par l\'URSS le 4 octobre 1957, émettait ce signal sur 20 et 40 MHz.'), 'sputnik.mp3', SOURCES),
            withMedia(buz('Qui parle, et que vient-il de se passer ?', 'Apollo 11 : « The Eagle has landed », le module lunaire s\'est posé',
                'Neil Armstrong, le 20 juillet 1969 : le module lunaire Eagle vient de se poser sur la mer de la Tranquillité.', 2), 'eagle-has-landed.mp3', SOURCES),
            withMedia(buz('Quelle est cette phrase célèbre, et qui la prononce ?', '« One small step for man… » : Neil Armstrong',
                '« C\'est un petit pas pour l\'homme, mais un bond de géant pour l\'humanité », en posant le pied sur la Lune (21 juillet 1969, heure de Paris).'), 'armstrong-small-step.ogg', SOURCES)
        ]),
        round('qcm', "D'où vient ce son ?", 'Écoutez, puis répondez sur votre téléphone.', [
            withMedia(qcm('Où ce son a-t-il été enregistré ?', 'Sur Mars', ['Dans la Station spatiale internationale', 'Au fond de l\'océan', 'Sur la Lune'],
                'Le vent de Mars, enregistré en février 2021 par le micro du rover Perseverance : parmi les premiers sons jamais captés sur une autre planète. Sur la Lune, sans air, aucun son ne se propage.'), 'mars-perseverance.ogg', MARS),
            withMedia(qcm('Quel engin entend-on voler ?', "L'hélicoptère Ingenuity, sur Mars", ['Un drone, sur Terre', 'La sonde Huygens, sur Titan', 'Un ballon, sur Vénus'],
                "Le 30 avril 2021, Perseverance enregistre le bourdonnement des pales d'Ingenuity, à 80 m de là. L'air de Mars, très peu dense, étouffe le son.", 2), 'mars-ingenuity.ogg', MARS),
            withMedia(qcm('Le micro de Perseverance a enregistré un phénomène martien. Lequel ?', 'Un tourbillon de poussière', ['Une avalanche', 'Un orage', 'Une éruption volcanique'],
                'Le 27 septembre 2021, un tourbillon de poussière (« dust devil ») passe sur le rover, dans le cratère Jezero : on entend le vent et les grains qui frappent le micro.', 3), 'mars-dust-devil.oga', MARS)
        ], { duration: 30, speedBonus: true })
    ]
});

const dir = path.join(__dirname, '..', 'quizzes');
// node outils/quiz-prets.js banc-essai : ne refait que ce quiz (les autres fichiers restent tels quels)
const only = process.argv[2];
for (const def of QUIZZES) {
    if (only && !def.file.startsWith(only)) continue;
    const quiz = QF.newQuiz();
    quiz.meta.title = def.title;
    quiz.meta.author = 'Questions pour un Astronome';
    quiz.meta.description = def.description;
    if (def.rules) quiz.meta.rules = def.rules;
    quiz.rounds = def.rounds;
    const files = def.files || {};
    const issues = QF.validateQuiz(quiz, f => f in files).filter(i => i.level === 'error');
    if (issues.length) { console.error(`✗ ${def.file} :`, issues.map(i => i.msg).join(' | ')); process.exitCode = 1; continue; }
    const out = JSON.parse(JSON.stringify(quiz));
    out.meta.updated = new Date().toISOString();
    const entries = { 'quiz.json': [fflate.strToU8(JSON.stringify(out, null, 2)), { level: 6 }] };
    for (const [name, buf] of Object.entries(files)) entries[name] = [new Uint8Array(buf), { level: name.endsWith('.wav') ? 6 : 0 }];
    const zip = fflate.zipSync(entries);
    fs.writeFileSync(path.join(dir, def.file), zip);
    console.log(`✓ ${def.file} : ${QF.countQuestions(quiz)} questions`);
}
console.log('Pensez à lancer : node outils/liste-quiz.js');
