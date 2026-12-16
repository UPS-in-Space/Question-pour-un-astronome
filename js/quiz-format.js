// js/quiz-format.js
// ---------------------------------------------------------------------------
// Format de fichier des quiz personnalisés (.quiz.zip) : modèle, valeurs par
// défaut, validation, lecture / écriture du zip, mise en forme du texte.
// Partagé entre l'éditeur (editor.html) et, plus tard, le jeu lui-même.
//
// Un .quiz.zip contient :
//   quiz.json          la description du quiz (voir docs/FORMAT-QUIZ.md)
//   images/…           les images affichées sur l'écran principal
//   phone/…            les images allégées envoyées aux téléphones (épingle)
//
// Dépend de vendor/fflate.min.js (global `fflate`) pour le zip.
// ---------------------------------------------------------------------------
(function () {
    'use strict';

    const FORMAT = 'qpa-quiz';
    // v2 : points ×10 (une question vaut 10, 20 ou 30 points selon sa difficulté), barème en pourcentage par manche
    const VERSION = 2;
    const POINT_SCALE = 10;     // Points par niveau de difficulté (Facile 10, Moyenne 20, Difficile 30)

    // Limites de sécurité à la lecture d'un zip (évite les « bombes zip »)
    const MAX_FILES = 2000;
    const MAX_TOTAL_BYTES = 300 * 1024 * 1024;
    const MAX_JSON_BYTES = 5 * 1024 * 1024;

    const IMAGE_TYPES = {
        png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
        gif: 'image/gif', svg: 'image/svg+xml', avif: 'image/avif'
    };
    // Sons et vidéos d'une question (champ « media »), joués sur l'écran principal uniquement
    const MEDIA_TYPES = {
        mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4',
        mp4: 'video/mp4', webm: 'video/webm', m4v: 'video/mp4'
    };
    const FILE_TYPES = Object.assign({}, IMAGE_TYPES, MEDIA_TYPES);

    // Types de manche. `perQuestionTime` : la question a sa propre durée de réponse
    // (tout le monde répond en même temps sur son téléphone).
    const TYPES = {
        buzzer: {
            label: 'Buzzer classique', short: 'Buzzer',
            desc: "La question est lue, le premier qui buzze répond. Le maître du jeu valide la réponse à l'oral.",
            hasAnswerText: true, buzzer: true
        },
        carte: {
            label: 'À la carte', short: 'À la carte',
            desc: "Des thèmes choisis à tour de rôle. Les questions du thème sont réservées à celui qui l'a choisi, les autres peuvent voler les points.",
            hasAnswerText: true, buzzer: true, themes: true
        },
        grid: {
            label: 'Grille de catégories', short: 'Grille',
            desc: "Une grille thèmes × valeurs : l'équipe qui a la main choisit une case, tout le monde buzze, et celle qui trouve choisit la suivante.",
            hasAnswerText: true, buzzer: true, themes: true
        },
        progressive: {
            label: 'Texte progressif', short: 'Progressif',
            desc: "La question s'écrit lettre par lettre : plus on buzze tôt, plus c'est risqué.",
            hasAnswerText: true, buzzer: true, plainText: true
        },
        qcm: {
            label: 'QCM rapide', short: 'QCM',
            desc: 'De 2 à 4 propositions. Tout le monde répond sur son téléphone, la rapidité peut rapporter un bonus.',
            perQuestionTime: true
        },
        truefalse: {
            label: 'Vrai ou faux', short: 'Vrai / Faux',
            desc: 'Une affirmation, tout le monde répond vrai ou faux sur son téléphone.',
            perQuestionTime: true
        },
        estimate: {
            label: 'Estimation', short: 'Estimation',
            desc: 'Une valeur numérique à estimer (distance, date, masse…). Le plus proche gagne, ou tous ceux dans la marge.',
            perQuestionTime: true
        },
        image: {
            label: "Placer sur l'image", short: 'Image',
            desc: "Une image sur l'écran : chacun choisit une case de la grille ou place une épingle sur son téléphone.",
            perQuestionTime: true
        },
        sky: {
            label: 'Carte du ciel', short: 'Ciel',
            desc: "Une carte du ciel : chacun place l'objet demandé (étoile, constellation, galaxie…) sur son téléphone. Carte libre ou champ fixe.",
            perQuestionTime: true
        },
        skyid: {
            label: 'Quelle est cette étoile ?', short: 'Quel astre ?',
            desc: "Un astre est entouré sur la carte du ciel de l'écran : chacun le reconnaît sur son téléphone (QCM ou réponse libre).",
            perQuestionTime: true
        },
        trace: {
            label: 'Tracer la constellation', short: 'Tracer',
            desc: "Les étoiles sans les traits : chacun relie les étoiles de la constellation demandée sur son téléphone, des points pour chaque bon trait.",
            perQuestionTime: true
        },
        geo: {
            label: 'Géolocalisation', short: 'Géo',
            desc: "Une photo ou une vidéo (prise sur la Lune, sur Mars, depuis l'espace…) : chacun place sur la carte de son téléphone l'endroit où elle a été faite.",
            perQuestionTime: true
        },
        order: {
            label: "Remettre dans l'ordre", short: 'Ordre',
            desc: "Des éléments à classer (dates, tailles, distances…). Chacun remet l'ordre sur son téléphone.",
            perQuestionTime: true
        },
        match: {
            label: 'Associer', short: 'Associer',
            desc: 'Relier chaque élément de gauche à son partenaire de droite, sur le téléphone.',
            perQuestionTime: true
        },
        sort: {
            label: 'Classer', short: 'Classer',
            desc: "Des éléments à ranger dans 2 ou 3 catégories (planète / étoile, gazeuse / rocheuse…), sur le téléphone.",
            perQuestionTime: true
        },
        text: {
            label: 'Réponse libre', short: 'Réponse libre',
            desc: "Chacun tape sa réponse. Les petites fautes de frappe sont acceptées ; le maître du jeu peut corriger avant de révéler.",
            perQuestionTime: true, hasAnswerText: true
        },
        reveal: {
            label: "Image qui se dévoile", short: 'Dévoilement',
            desc: "Une image floue (ou très zoomée) devient nette au fil du temps : le premier qui buzze répond.",
            hasAnswerText: true, buzzer: true
        },
        intrus: {
            label: 'Intrus', short: 'Intrus',
            desc: "Quatre éléments, un seul n'a rien à faire là : chacun trouve l'intrus sur son téléphone.",
            perQuestionTime: true
        },
        timeline: {
            label: 'Ligne du temps', short: 'Frise',
            desc: "Placer un événement sur la frise : plus on est près de la bonne date, plus on gagne de points.",
            perQuestionTime: true
        },
        rafale: {
            label: 'Vrai/faux en rafale', short: 'Rafale',
            desc: "Une série d'affirmations à enchaîner sur le téléphone avant la fin du temps : des points pour chaque bonne réponse.",
            perQuestionTime: true
        },
        mixed: {
            label: 'Manche mixte', short: 'Mixte',
            desc: "Chaque question a son propre type (buzzer, QCM, estimation…), dans l'ordre que vous voulez.",
            mixed: true
        }
    };
    // Types de question possibles dans une manche mixte (pas « À la carte » ni « Texte progressif »)
    const MIX_TYPES = ['buzzer', 'reveal', 'qcm', 'truefalse', 'estimate', 'image', 'sky', 'skyid', 'trace', 'geo', 'order', 'match', 'sort', 'text', 'intrus', 'timeline', 'rafale'];
    // Carte du ciel : vue libre (le joueur se déplace et zoome) ou champ fixe ; ce qui est dessiné ; points
    // Oculaire : petit champ rond d'un télescope, le joueur pointe (glisser) puis valide le centre du champ
    const SKY_VIEWS = { free: 'Carte libre', fixed: 'Champ fixe', eyepiece: 'Oculaire (télescope)' };
    const SKY_SHOW = { lines: 'Tracés des constellations', conNames: 'Noms des constellations', starNames: 'Noms des étoiles', grid: 'Quadrillage', milkyway: 'Voie lactée', messier: 'Catalogue Messier', ngc: 'Catalogue NGC / IC', planets: 'Planètes, Lune et Soleil (date choisie)' };
    // Astres du Système solaire qu'on peut choisir comme objet (positions calculées à la date : js/sky-astro.js)
    const SKY_BODIES = { sun: 'Soleil', moon: 'Lune', mercury: 'Mercure', venus: 'Vénus', mars: 'Mars', jupiter: 'Jupiter', saturn: 'Saturne', uranus: 'Uranus', neptune: 'Neptune' };
    const SKY_MAGS = [2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6];   // Étoiles affichées jusqu'à cette magnitude (le catalogue va jusqu'à 6)
    // « Où est-ce ? » : cartes intégrées (js/geo-maps.js) ou carte importée dans le quiz
    const GEO_MAP_KEYS = ['lune', 'mars', 'terre', 'systeme-solaire', 'custom'];
    const REVEAL_MODES = { blur: 'Flou', zoom: 'Zoom' };
    // Spéciaux prévus dans le quiz : question bonus ou pariée, manche en duel
    const QUESTION_SPECIALS = { '': 'Normale', bonus: 'Bonus ×2', bet: 'Pariée', allin: 'Tout ou rien ×3' };
    // Jokers réglables dans le quiz (absent = réglage de l'animateur)
    const QUIZ_JOKERS = ['jokerFifty', 'jokerSecond', 'jokerTime', 'jokerHint', 'jokerSteal', 'jokerShield'];
    const DUEL_MODES = { '': 'Non', top2: 'Les 2 premiers', bottom2: 'Les 2 derniers', pick: "Au choix de l'animateur" };
    const TYPE_KEYS = Object.keys(TYPES);

    // Ordre de choix des thèmes (manche À la carte)
    // Grille de catégories : qui choisit la première case
    const GRID_FIRST = { lowest: 'Le moins de points', highest: 'Le plus de points', random: 'Au hasard' };
    const ORDER_MODES = {
        lowestFirst: "Moins de points d'abord",
        highestFirst: "Meilleur score d'abord",
        random: 'Au hasard'
    };

    const DIFFICULTY_LABELS = { 1: 'Facile', 2: 'Moyenne', 3: 'Difficile' };

    // Roue des événements, lancée entre deux manches (prévue dans une manche de l'éditeur, ou depuis la télécommande).
    // `quiz.wheel.events` : les cases de la roue du quiz (absent = roue par défaut) ; `round.wheel` : la roue tourne avant cette manche.
    // Une case : { id, emoji, label, desc, effect, ...paramètres de l'effet } ; `desc` vide = description automatique.
    const WHEEL_TARGETS = {
        all: 'toutes les équipes', leader: "l'équipe en tête", last: "l'équipe dernière", random: 'une équipe au hasard',
        notLeader: "toutes sauf l'équipe en tête", topHalf: 'la première moitié du classement', bottomHalf: 'la seconde moitié du classement'
    };
    const WHEEL_ONE = { leader: "l'équipe en tête", last: "l'équipe dernière", random: 'une équipe au hasard' };
    const WHEEL_EFFECTS = {
        points: { label: 'Gagner / perdre des points', fields: ['target', 'amount', 'unit'] },
        transfer: { label: 'Prendre des points à une équipe pour les donner', fields: ['from', 'to', 'amount', 'unit'] },
        swap: { label: 'Échanger les scores', fields: ['who'] },
        multiplier: { label: 'Points multipliés à la manche suivante', fields: ['factor'] },
        sudden: { label: 'Mort subite à la manche suivante', fields: [] },
        catchup: { label: 'Rattrapage à la manche suivante', fields: [] },
        jokers: { label: 'Jokers rechargés', fields: [] },
        none: { label: 'Rien ne se passe', fields: [] }
    };
    const WHEEL_SWAP = { leaderLast: "l'équipe en tête et l'équipe dernière", random: 'deux équipes au hasard', firstSecond: 'la 1re et la 2e équipe' };
    // Roue par défaut : des événements qui bousculent vraiment le classement
    const WHEEL_DEFAULT = [
        { id: 'gold', emoji: '✨', label: 'Manche en or', effect: 'multiplier', factor: 2 },
        { id: 'supernova', emoji: '💥', label: 'Supernova', effect: 'multiplier', factor: 3 },
        { id: 'hole', emoji: '🕳️', label: 'Trou noir', effect: 'points', target: 'leader', amount: -25, unit: 'pct' },
        { id: 'tax', emoji: '🪐', label: 'Taxe cosmique', effect: 'transfer', from: 'leader', to: 'last', amount: 20, unit: 'pct' },
        { id: 'poles', emoji: '🔄', label: 'Inversion des pôles', effect: 'swap', who: 'leaderLast' },
        { id: 'sudden', emoji: '💀', label: 'Mort subite', effect: 'sudden' },
        { id: 'catchup', emoji: '🛟', label: 'Rattrapage', effect: 'catchup' },
        { id: 'meteor', emoji: '☄️', label: 'Impact de météorite', effect: 'points', target: 'random', amount: -30, unit: 'pts' },
        { id: 'eclipse', emoji: '🌘', label: 'Éclipse', effect: 'points', target: 'topHalf', amount: -15, unit: 'pct' },
        { id: 'jokers', emoji: '🃏', label: 'Jokers rechargés', effect: 'jokers' }
    ];
    // Anciennes cases (quiz enregistrés avec une liste d'identifiants)
    const WHEEL_LEGACY = {
        rain: { emoji: '☄️', label: 'Pluie de météorites', effect: 'points', target: 'all', amount: 10, unit: 'pts' },
        boost: { emoji: '🚀', label: 'Coup de pouce', effect: 'points', target: 'last', amount: 20, unit: 'pts' },
        lucky: { emoji: '🌠', label: 'Étoile filante', effect: 'points', target: 'random', amount: 30, unit: 'pts' },
        calm: { emoji: '🌙', label: 'Nuit calme', effect: 'none' },
        tax: { emoji: '🪐', label: 'Taxe cosmique', effect: 'transfer', from: 'leader', to: 'last', amount: 10, unit: 'pct' },
        hole: { emoji: '🕳️', label: 'Trou noir', effect: 'points', target: 'leader', amount: -20, unit: 'pts' }
    };
    const WHEEL_MAX = 16;

    function normalizeWheelEvent(raw) {
        if (typeof raw === 'string') {
            const base = WHEEL_LEGACY[raw] || WHEEL_DEFAULT.find(e => e.id === raw);
            return base ? normalizeWheelEvent(Object.assign({ id: raw }, base)) : null;
        }
        if (!isPlainObject(raw)) return null;
        const effect = WHEEL_EFFECTS[raw.effect] ? raw.effect : 'none';
        const pick = (v, list, def) => Object.prototype.hasOwnProperty.call(list, v) ? v : def;
        const num = (v, min, max, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def; };
        const e = {
            id: str(raw.id).slice(0, 30) || uid('w'),
            emoji: (str(raw.emoji).trim() || '🎲').slice(0, 8),
            label: str(raw.label).trim().slice(0, 40) || WHEEL_EFFECTS[effect].label,
            desc: str(raw.desc).trim().slice(0, 160),
            effect
        };
        const f = WHEEL_EFFECTS[effect].fields;
        const pct = raw.unit === 'pct';
        if (f.includes('target')) e.target = pick(raw.target, WHEEL_TARGETS, 'all');
        if (f.includes('from')) e.from = pick(raw.from, WHEEL_ONE, 'leader');
        if (f.includes('to')) e.to = pick(raw.to, WHEEL_ONE, 'last');
        if (f.includes('unit')) e.unit = pct ? 'pct' : 'pts';
        if (f.includes('amount')) e.amount = effect === 'transfer' ? num(raw.amount, 1, pct ? 100 : 1000, 10) : num(raw.amount, pct ? -100 : -1000, pct ? 100 : 1000, 10);
        if (f.includes('who')) e.who = pick(raw.who, WHEEL_SWAP, 'leaderLast');
        if (f.includes('factor')) e.factor = [2, 3].includes(Number(raw.factor)) ? Number(raw.factor) : 2;
        return e;
    }
    function defaultWheel() { return WHEEL_DEFAULT.map(e => normalizeWheelEvent(e)); }
    // Cases de la roue du quiz (ou roue par défaut)
    function wheelEventsOf(quiz) {
        return quiz && quiz.wheel && Array.isArray(quiz.wheel.events) && quiz.wheel.events.length ? quiz.wheel.events : defaultWheel();
    }
    // Description lisible d'une case (la description écrite par l'auteur passe avant)
    function wheelEventDesc(e) {
        if (e.desc) return e.desc;
        const amt = (n, unit) => unit === 'pct' ? Math.abs(n) + ' %' : Math.abs(n) + ' points';
        const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
        switch (e.effect) {
            case 'points': {
                const plural = ['all', 'notLeader', 'topHalf', 'bottomHalf'].includes(e.target);
                if (!e.amount) return 'Rien ne change.';
                return cap(WHEEL_TARGETS[e.target]) + (e.amount > 0 ? (plural ? ' gagnent ' : ' gagne ') : (plural ? ' perdent ' : ' perd ')) + amt(e.amount, e.unit) + (e.unit === 'pct' ? ' de ses points.' : '.').replace('ses', plural ? 'leurs' : 'ses');
            }
            case 'transfer': return cap(WHEEL_ONE[e.from]) + ' donne ' + (e.unit === 'pct' ? e.amount + ' % de ses points' : e.amount + ' points') + ' à ' + WHEEL_ONE[e.to] + '.';
            case 'swap': return cap(WHEEL_SWAP[e.who]) + ' échangent leurs scores.';
            case 'multiplier': return 'Tous les points de la prochaine manche sont ' + (e.factor === 3 ? 'triplés' : 'doublés') + '.';
            case 'sudden': return 'Prochaine manche en mort subite : une erreur et l\'équipe ne joue plus de la manche.';
            case 'catchup': return 'Prochaine manche : seule la seconde moitié du classement joue.';
            case 'jokers': return 'Chaque équipe récupère les jokers déjà utilisés.';
            default: return 'Rien ne se passe… cette fois !';
        }
    }
    const WHEEL_COLORS = ['#3b2a7a', '#1f4e8c', '#1b6b6b', '#7a2a5c', '#5a3a8c', '#22507a', '#6b4a1b', '#2d6b3b', '#7a3a2a', '#2a5c7a'];
    const wheelColor = (i, n) => WHEEL_COLORS[(i === n - 1 && n % WHEEL_COLORS.length === 1) ? 4 : i % WHEEL_COLORS.length];

    // Roue en SVG (écran de jeu et aperçu de l'éditeur)
    function wheelSvg(events) {
        const n = events.length, R = 100, step = 360 / n;
        const pt = a => { const r = (a - 90) * Math.PI / 180; return [(R * Math.cos(r)).toFixed(2), (R * Math.sin(r)).toFixed(2)]; };
        const parts = events.map((e, i) => {
            const a0 = i * step, a1 = (i + 1) * step, [x0, y0] = pt(a0), [x1, y1] = pt(a1);
            const mid = a0 + step / 2;
            const d = n === 1 ? `M0,-${R} A${R},${R} 0 1 1 -0.01,-${R} Z` : `M0,0 L${x0},${y0} A${R},${R} 0 ${step > 180 ? 1 : 0} 1 ${x1},${y1} Z`;
            return `<path d="${d}" fill="${wheelColor(i, n)}" stroke="rgba(255,255,255,0.25)" stroke-width="0.8"/>
                <g transform="rotate(${mid})"><text x="0" y="-82" text-anchor="middle" dominant-baseline="middle" font-size="${n > 6 ? 14 : 18}">${escapeHtml(e.emoji)}</text>
                <text transform="translate(0,-44) rotate(-90)" text-anchor="middle" dominant-baseline="middle" font-size="${Math.min(7.5, 100 / Math.max(1, e.label.length)).toFixed(2)}" fill="#fff" font-weight="700">${escapeHtml(e.label)}</text></g>`;
        }).join('');
        return `<svg viewBox="-104 -104 208 208" class="wheel-svg" aria-hidden="true">
            <circle r="103" fill="none" stroke="rgba(255,222,140,0.6)" stroke-width="3"/>${parts}
            <circle r="14" fill="#fff3c4" stroke="#c9a24a" stroke-width="2"/></svg>`;
    }

    // Compatibilité : liste des cases par défaut
    const WHEEL_EVENTS = WHEEL_DEFAULT;

    // Barème : « points » = les points des questions s'additionnent tels quels ;
    // « percent » = chaque manche pèse un pourcentage de la partie, notée sur `total` points
    const SCORING_MODES = { points: 'Points des questions', percent: 'Pourcentage par manche' };
    const SCORING_TOTAL = 1000;
    // Manche en duel ou en rattrapage : part de la partie conseillée au plus (seules certaines équipes la jouent)
    const PARTIAL_ROUND_MAX_SHARE = 15;

    // Qualité des images envoyées aux téléphones (variante « épingle »)
    const PHONE_QUALITY = {
        tiny: { label: 'Très légère', maxSide: 480, quality: 0.5 },
        light: { label: 'Légère', maxSide: 800, quality: 0.62 }
    };

    // ---------------------------------------------------------------- utilitaires
    function uid(prefix) {
        const rnd = (window.crypto && crypto.getRandomValues)
            ? Array.from(crypto.getRandomValues(new Uint8Array(6)), b => (b % 36).toString(36)).join('')
            : Math.random().toString(36).slice(2, 8);
        return (prefix || 'x') + rnd;
    }

    function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

    function isPlainObject(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }

    function clampInt(v, min, max, fallback) {
        const n = Math.round(Number(v));
        if (!Number.isFinite(n)) return fallback;
        return Math.min(max, Math.max(min, n));
    }

    function str(v) { return typeof v === 'string' ? v : (v == null ? '' : String(v)); }

    function nowIso() { return new Date().toISOString(); }

    // ------------------------------------------------------------------- modèles
    function newQuiz() {
        const t = nowIso();
        return {
            format: FORMAT,
            version: VERSION,
            meta: { title: '', author: '', description: '', rules: '', cover: null, playMode: 'teams', created: t, updated: t },
            settings: { timer: 20, stealTimer: 10, answerTime: 5, falseStart: 3 },
            scoring: { mode: 'points', total: SCORING_TOTAL },
            rounds: []
        };
    }

    // Réglages par défaut d'une manche ; avec le bonus de rapidité, son plancher (50 % des points à la dernière seconde)
    function defaultRoundSettings(type) {
        const s = defaultRoundSettingsBase(type);
        if ('speedBonus' in s) s.speedFloor = 50;
        return s;
    }
    function defaultRoundSettingsBase(type) {
        switch (type) {
            case 'carte': return { perTheme: 5, maxTotal: 30, steal: true, order: 'lowestFirst' };
            case 'grid': return { perTheme: 5, first: 'lowest' };
            case 'qcm': return { duration: 20, speedBonus: true, shuffleChoices: false };
            case 'truefalse': return { duration: 10, speedBonus: false };
            case 'estimate': return { duration: 30 };
            case 'intrus': return { duration: 20, speedBonus: true, shuffleChoices: true };
            case 'timeline': return { duration: 30 };
            case 'rafale': return { duration: 30 };
            case 'image': return { duration: 30 };
            case 'sky': return { duration: 40 };
            case 'skyid': return { duration: 25, speedBonus: true, shuffleChoices: true };
            case 'trace': return { duration: 60 };
            case 'geo': return { duration: 45 };
            case 'order': return { duration: 30 };
            case 'match': return { duration: 40 };
            case 'sort': return { duration: 40 };
            case 'text': return { duration: 30 };
            case 'reveal': return { duration: 30, revealMode: 'blur' };
            case 'mixed': return { speedBonus: true, shuffleChoices: false, revealMode: 'blur' };
            default: return {};
        }
    }

    function newRound(type) {
        if (!TYPES[type]) type = 'buzzer';
        const round = {
            id: uid('r'),
            type,
            title: TYPES[type].label,
            intro: '',
            rules: '',
            duel: '', sudden: false, catchup: false,
            weight: null,      // Barème en pourcentage : part de la partie (%) ; null = part égale du reste
            draw: { mode: 'all', count: 10, order: 'fixed' },
            settings: defaultRoundSettings(type)
        };
        if (TYPES[type].themes) round.themes = [];
        else round.questions = [];
        return round;
    }

    function newTheme(name) {
        return { id: uid('t'), name: name || '', questions: [] };
    }

    // `inMixed` : la question appartient à une manche mixte et garde son type dans le champ `type`
    function newQuestion(type, inMixed) {
        // `notes` : notes privées de l'animateur (télécommande seulement)
        // `tags` : mots-clés libres (filtrer, retrouver) ; `credit` : source / crédit des images
        const q = { id: uid('q'), q: '', a: '', d: '', notes: '', difficulty: 1, points: null, img: null, imgAnswer: null, media: null, tags: [], credit: '', special: '', hint: '' };
        if (inMixed) q.type = MIX_TYPES.includes(type) ? type : 'buzzer';
        switch (type) {
            case 'qcm':
                q.choices = [
                    { text: '', correct: true }, { text: '', correct: false },
                    { text: '', correct: false }, { text: '', correct: false }
                ];
                q.duration = null;
                break;
            case 'truefalse':
                q.answer = true;
                q.duration = null;
                break;
            case 'intrus':
                // `correct` = l'intrus
                q.choices = [
                    { text: '', correct: true }, { text: '', correct: false },
                    { text: '', correct: false }, { text: '', correct: false }
                ];
                q.duration = null;
                break;
            case 'timeline':
                // Une date (année) ; points dégressifs selon l'écart (« gradient »), ou le plus proche, ou dans la marge
                q.value = null;
                q.unit = '';
                q.min = null;
                q.max = null;
                q.scoring = { mode: 'gradient', tolerance: 50, toleranceType: 'abs' };
                q.duration = null;
                break;
            case 'rafale':
                // Points de la question = points de CHAQUE bonne réponse
                q.statements = [{ text: '', answer: true }, { text: '', answer: false }, { text: '', answer: true }];
                q.duration = null;
                break;
            case 'estimate':
                q.value = null;
                q.unit = '';
                q.scoring = { mode: 'closest', tolerance: 10, toleranceType: 'pct' };
                q.duration = null;
                break;
            case 'image':
                q.variant = 'grid';
                q.grid = { rows: 3, cols: 4, cells: [], phone: true };
                q.pin = { x: null, y: null, radius: 0.06, outer: 0.2, aspect: null, quality: 'tiny' };
                q.phoneImg = null;
                q.scoring = { mode: 'closest' };
                q.duration = null;
                break;
            case 'sky':
                // Position en degrés (ascension droite 0–360, déclinaison −90–90) ; `name` : objet choisi dans le catalogue ;
                // `body` : planète, Lune ou Soleil (position calculée à la date de `site`)
                q.target = { ra: null, dec: null, name: '', body: '' };
                q.view = { mode: 'free', ra: 90, dec: 20, fov: 100 };
                q.show = { lines: true, conNames: true, starNames: false, grid: false, milkyway: true, messier: false, ngc: false, planets: false, mag: 5 };
                q.site = newSite();
                q.scoring = { mode: 'gradient', radius: 4, outer: 25 };
                q.duration = null;
                break;
            case 'skyid':
                // L'astre entouré sur la carte (target), reconnu en QCM (choices) ou en réponse libre (a + accept)
                q.answerMode = 'qcm';
                q.choices = [
                    { text: '', correct: true }, { text: '', correct: false },
                    { text: '', correct: false }, { text: '', correct: false }
                ];
                q.accept = [];
                q.target = { ra: null, dec: null, name: '', body: '' };
                q.view = { mode: 'fixed', ra: 90, dec: 20, fov: 40 };
                q.show = { lines: false, conNames: false, starNames: false, grid: false, milkyway: true, messier: false, ngc: false, planets: false, mag: 5 };
                q.site = newSite();
                q.duration = null;
                break;
            case 'trace':
                // Constellation à tracer : `con` (abréviation), `lines` : les bons traits [ra1, dec1, ra2, dec2] (copiés du catalogue)
                q.con = '';
                q.conName = '';
                q.figure = 'simple';   // 'simple' = figure habituelle (étoiles brillantes) ; 'full' = tracé complet du catalogue
                q.lines = [];
                q.view = { mode: 'free', ra: 90, dec: 20, fov: 60 };
                q.show = { lines: false, conNames: false, starNames: false, grid: false, milkyway: true, messier: false, ngc: false, planets: false, mag: 5 };
                q.site = newSite();
                q.scoring = { mode: 'partial' };
                q.duration = null;
                break;
            case 'geo':
                // Carte (intégrée ou importée : mapImg), lieu à trouver (épingle en fraction de la carte) ;
                // la photo ou la vidéo à situer : img et media, comme toute question
                q.map = 'lune';
                q.mapImg = null;
                q.place = '';
                q.showNames = false;
                q.pin = { x: null, y: null, radius: 0.02, outer: 0.1, aspect: 0.5, quality: 'light' };
                q.phoneImg = null;
                q.scoring = { mode: 'gradient' };
                q.duration = null;
                break;
            case 'order':
                q.items = ['', '', ''];
                q.scoring = { mode: 'partial' };
                q.duration = null;
                break;
            case 'match':
                q.pairs = [{ left: '', right: '' }, { left: '', right: '' }, { left: '', right: '' }];
                q.scoring = { mode: 'partial' };
                q.duration = null;
                break;
            case 'sort':
                // Classer : chaque élément appartient à une des 2 ou 3 catégories (indice dans q.cats)
                q.cats = ['', ''];
                q.items = [{ text: '', cat: 0 }, { text: '', cat: 1 }, { text: '', cat: 0 }, { text: '', cat: 1 }];
                q.scoring = { mode: 'partial' };
                q.duration = null;
                break;
            case 'text':
                q.accept = [];
                q.duration = null;
                break;
        }
        return q;
    }

    // Ciel d'une date et d'un lieu (désactivé par défaut) : planètes à leur place, et vue horizon (le ciel vu de ce lieu)
    // `date` : ISO en temps universel ; `az`, `alt` : direction du regard en vue horizon (180 = sud)
    function newSite() {
        return { on: false, date: '', lat: 43.6, lon: 1.44, place: 'Toulouse', horizon: false, az: 180, alt: 30 };
    }
    function normalizeSite(raw) {
        const b = newSite();
        if (!isPlainObject(raw)) return b;
        const num = (v, lo, hi, def) => { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) ? round2(Math.max(lo, Math.min(hi, n))) : def; };
        const d = str(raw.date);
        return {
            on: raw.on === true,
            date: d && !isNaN(new Date(d)) ? new Date(d).toISOString().slice(0, 16) + 'Z' : '',
            lat: num(raw.lat, -90, 90, b.lat),
            lon: num(raw.lon, -180, 180, b.lon),
            place: str(raw.place).slice(0, 60),
            horizon: raw.horizon === true,
            az: num(raw.az, 0, 360, 180),
            alt: num(raw.alt, -20, 90, 30)
        };
    }
    // Objet, vue, affichage et date des questions sur carte du ciel (sky, skyid, trace)
    function normalizeSkyCommon(q, raw, base) {
        const t = isPlainObject(raw.target) ? raw.target : {};
        const ra = Number(t.ra), dec = Number(t.dec);
        const ok = t.ra != null && t.dec != null && t.ra !== '' && t.dec !== '' && Number.isFinite(ra) && Number.isFinite(dec);
        if (base.target) q.target = { ra: ok ? round2(((ra % 360) + 360) % 360) : null, dec: ok ? round2(Math.max(-90, Math.min(90, dec))) : null, name: str(t.name).slice(0, 80), body: SKY_BODIES[t.body] ? t.body : '' };
        const v = Object.assign({}, base.view, isPlainObject(raw.view) ? raw.view : {});
        v.mode = SKY_VIEWS[v.mode] ? v.mode : base.view.mode;
        v.ra = Number.isFinite(Number(v.ra)) ? round2(((Number(v.ra) % 360) + 360) % 360) : 90;
        v.dec = Number.isFinite(Number(v.dec)) ? round2(Math.max(-90, Math.min(90, Number(v.dec)))) : 20;
        v.fov = v.mode === 'eyepiece' ? clampInt(v.fov, 1, 30, 5) : clampInt(v.fov, 10, 180, base.view.fov);
        q.view = { mode: v.mode, ra: v.ra, dec: v.dec, fov: v.fov };
        const sh = Object.assign({}, base.show, isPlainObject(raw.show) ? raw.show : {});
        Object.keys(SKY_SHOW).forEach(k => { sh[k] = sh[k] === true; });
        // Demi-magnitudes de 2 à 6 (une valeur intermédiaire est arrondie à la plus proche)
        sh.mag = Number.isFinite(Number(sh.mag)) && sh.mag !== null && sh.mag !== '' ? Math.min(6, Math.max(2, Math.round(Number(sh.mag) * 2) / 2)) : 5;
        Object.keys(sh).forEach(k => { if (!(k in SKY_SHOW) && k !== 'mag') delete sh[k]; });
        q.show = sh;
        q.site = normalizeSite(raw.site);
    }

    // --------------------------------------------------------------- normalisation
    // Complète un quiz lu depuis un fichier avec les valeurs par défaut, corrige les
    // valeurs hors bornes. Les champs inconnus sont conservés (compatibilité future).
    function normalizeQuiz(raw) {
        if (!isPlainObject(raw)) throw new Error("Le fichier quiz.json n'est pas un objet JSON.");
        const base = newQuiz();
        const quiz = Object.assign({}, raw);
        quiz.format = FORMAT;
        quiz.version = VERSION;
        quiz.meta = Object.assign(base.meta, isPlainObject(raw.meta) ? raw.meta : {});
        quiz.meta.title = str(quiz.meta.title);
        quiz.meta.author = str(quiz.meta.author);
        quiz.meta.description = str(quiz.meta.description);
        quiz.meta.rules = str(quiz.meta.rules).slice(0, 1500);
        quiz.meta.cover = cleanPath(quiz.meta.cover);
        quiz.meta.playMode = quiz.meta.playMode === 'solo' ? 'solo' : 'teams';

        const s = Object.assign(base.settings, isPlainObject(raw.settings) ? raw.settings : {});
        s.timer = clampInt(s.timer, 0, 120, 20);
        s.stealTimer = clampInt(s.stealTimer, 0, 120, 10);
        s.answerTime = clampInt(s.answerTime, 3, 30, 5);
        s.falseStart = clampInt(s.falseStart, 0, 3, 3);
        // Jokers par équipe : absent = laissé au réglage de l'animateur
        QUIZ_JOKERS.forEach(k => {
            if (s[k] == null || s[k] === '') delete s[k];
            else s[k] = clampInt(s[k], 0, 3, 0);
        });
        // Grand pari final : absent = réglage de l'animateur, 0 = non, 1 = oui
        if (s.finalBet == null || s.finalBet === '') delete s.finalBet;
        else s.finalBet = s.finalBet === true || Number(s.finalBet) === 1 ? 1 : 0;
        delete s.jokers;
        quiz.settings = s;

        const sc = Object.assign({}, base.scoring, isPlainObject(raw.scoring) ? raw.scoring : {});
        sc.mode = SCORING_MODES[sc.mode] ? sc.mode : 'points';
        sc.total = clampInt(sc.total, 10, 100000, SCORING_TOTAL);
        quiz.scoring = sc;

        quiz.rounds = Array.isArray(raw.rounds) ? raw.rounds.filter(isPlainObject).map(normalizeRound) : [];
        // Compositions de partie préparées par l'auteur (choisies le soir dans « Composer la partie »)
        quiz.compositions = (Array.isArray(raw.compositions) ? raw.compositions : []).filter(isPlainObject).slice(0, 20)
            .map(c => ({ id: str(c.id) || uid('c'), name: str(c.name).slice(0, 60), setup: isPlainObject(c.setup) ? c.setup : {} }));
        // Roue des événements : événements possibles (absent = tous)
        // Roue des événements du quiz (absent = roue par défaut). Ancien format : liste d'identifiants.
        if (isPlainObject(raw.wheel) && Array.isArray(raw.wheel.events)) {
            const seen = new Set();
            const events = raw.wheel.events.map(normalizeWheelEvent).filter(e => e && !seen.has(e.id) && seen.add(e.id)).slice(0, WHEEL_MAX);
            if (events.length) quiz.wheel = { events }; else delete quiz.wheel;
        } else delete quiz.wheel;
        // Quiz de la v1 (points de 1 à 3) : les points libres passent à la nouvelle échelle (×10)
        if (Number(raw.version) === 1) {
            forEachQuestion(quiz, q => { if (q.points != null) q.points = Math.min(10000, q.points * POINT_SCALE); });
        }
        return quiz;
    }

    function normalizeRound(raw) {
        const type = TYPES[raw.type] ? raw.type : 'buzzer';
        const base = newRound(type);
        const r = Object.assign({}, raw);
        r.id = str(raw.id) || base.id;
        r.type = type;
        r.title = str(raw.title);
        r.intro = str(raw.intro);
        r.rules = str(raw.rules).slice(0, 400);
        r.duel = DUEL_MODES[raw.duel] && raw.duel ? raw.duel : '';
        r.sudden = raw.sudden === true;     // Mort subite : une erreur et l'équipe ne joue plus de la manche
        r.catchup = raw.catchup === true;   // Rattrapage : seule la moitié la moins bien classée joue
        r.wheel = raw.wheel === true;       // Roue des événements avant la manche
        r.weight = (raw.weight == null || raw.weight === '') ? null : clampInt(raw.weight, 0, 100, null);
        r.draw = Object.assign(base.draw, isPlainObject(raw.draw) ? raw.draw : {});
        r.draw.mode = r.draw.mode === 'random' ? 'random' : 'all';
        r.draw.count = clampInt(r.draw.count, 1, 500, 10);
        r.draw.order = r.draw.order === 'shuffle' ? 'shuffle' : 'fixed';
        r.settings = Object.assign(base.settings, isPlainObject(raw.settings) ? raw.settings : {});
        if ('duration' in r.settings) r.settings.duration = clampInt(r.settings.duration, 3, 300, base.settings.duration);
        if ('perTheme' in r.settings) r.settings.perTheme = clampInt(r.settings.perTheme, 0, 50, 5);
        if ('maxTotal' in r.settings) r.settings.maxTotal = clampInt(r.settings.maxTotal, 1, 300, 30);
        if ('speedBonus' in r.settings) {
            r.settings.speedBonus = !!r.settings.speedBonus;
            // Bonus de rapidité : part des points gagnée à la dernière seconde (100 % = pas d'effet de la vitesse)
            r.settings.speedFloor = clampInt(r.settings.speedFloor, 0, 100, 50);
        }
        if ('shuffleChoices' in r.settings) r.settings.shuffleChoices = !!r.settings.shuffleChoices;
        if ('steal' in r.settings) r.settings.steal = r.settings.steal !== false;
        if ('order' in r.settings) r.settings.order = ORDER_MODES[r.settings.order] ? r.settings.order : 'lowestFirst';
        if ('first' in r.settings) r.settings.first = GRID_FIRST[r.settings.first] ? r.settings.first : 'lowest';
        if ('revealMode' in r.settings) r.settings.revealMode = REVEAL_MODES[r.settings.revealMode] ? r.settings.revealMode : 'blur';

        if (TYPES[type].themes) {
            r.themes = (Array.isArray(raw.themes) ? raw.themes : []).filter(isPlainObject).map(t => ({
                ...t,
                id: str(t.id) || uid('t'),
                name: str(t.name),
                questions: (Array.isArray(t.questions) ? t.questions : []).filter(isPlainObject).map(q => normalizeQuestion(q, type))
            }));
            delete r.questions;
        } else {
            r.questions = (Array.isArray(raw.questions) ? raw.questions : []).filter(isPlainObject).map(q => normalizeQuestion(q, type));
            delete r.themes;
        }
        return r;
    }

    function normalizeQuestion(raw, type) {
        // Manche mixte : chaque question est normalisée selon son propre type
        if (type === 'mixed') {
            const sub = MIX_TYPES.includes(raw.type) ? raw.type : 'buzzer';
            const mq = normalizeQuestion(raw, sub);
            mq.type = sub;
            return mq;
        }
        const base = newQuestion(type);
        const q = Object.assign({}, base, raw);
        delete q.type;
        q.id = str(raw.id) || base.id;
        q.q = str(raw.q);
        q.a = str(raw.a);
        q.d = str(raw.d);
        q.notes = str(raw.notes);
        q.difficulty = clampInt(raw.difficulty != null ? raw.difficulty : raw.pts, 1, 3, 1);
        q.points = (raw.points == null || raw.points === '') ? null : clampInt(raw.points, 0, 10000, null);
        q.img = cleanPath(raw.img);
        q.imgAnswer = cleanPath(raw.imgAnswer);
        q.media = cleanMediaPath(raw.media);
        q.tags = (Array.isArray(raw.tags) ? raw.tags : []).map(str).map(t => t.trim().slice(0, 30)).filter(Boolean).slice(0, 12);
        q.credit = str(raw.credit).slice(0, 200);
        q.special = QUESTION_SPECIALS[raw.special] !== undefined ? raw.special || '' : '';
        q.hint = str(raw.hint).slice(0, 200);   // Indice (joker indice), facultatif
        delete q.pts;
        if ('duration' in base) q.duration = (raw.duration == null || raw.duration === '') ? null : clampInt(raw.duration, 3, 300, null);

        switch (type) {
            case 'qcm':
                q.choices = (Array.isArray(raw.choices) ? raw.choices : base.choices)
                    .filter(c => c != null)
                    .slice(0, 4)
                    .map(c => isPlainObject(c) ? { text: str(c.text), correct: !!c.correct } : { text: str(c), correct: false });
                while (q.choices.length < 2) q.choices.push({ text: '', correct: false });
                break;
            case 'truefalse':
                q.answer = raw.answer !== false && raw.answer !== 'false';
                break;
            case 'intrus':
                q.choices = (Array.isArray(raw.choices) ? raw.choices : base.choices)
                    .filter(c => c != null).slice(0, 4)
                    .map(c => isPlainObject(c) ? { text: str(c.text), correct: !!c.correct } : { text: str(c), correct: false });
                while (q.choices.length < 3) q.choices.push({ text: '', correct: false });
                break;
            case 'timeline': {
                const v = Number(raw.value);
                q.value = (raw.value === null || raw.value === '' || !Number.isFinite(v)) ? null : v;
                q.unit = str(raw.unit);
                const num = x => (x === null || x === undefined || x === '' || !Number.isFinite(Number(x))) ? null : Number(x);
                q.min = num(raw.min);
                q.max = num(raw.max);
                q.scoring = Object.assign(base.scoring, isPlainObject(raw.scoring) ? raw.scoring : {});
                q.scoring.mode = ['closest', 'zone'].includes(q.scoring.mode) ? q.scoring.mode : 'gradient';
                q.scoring.toleranceType = 'abs';
                const tl = Number(q.scoring.tolerance);
                q.scoring.tolerance = Number.isFinite(tl) && tl >= 0 ? tl : 50;
                break;
            }
            case 'rafale':
                q.statements = (Array.isArray(raw.statements) ? raw.statements : base.statements).filter(isPlainObject)
                    .map(x => ({ text: str(x.text).slice(0, 200), answer: x.answer !== false && x.answer !== 'false' })).slice(0, 20);
                while (q.statements.length < 2) q.statements.push({ text: '', answer: true });
                break;
            case 'estimate': {
                const v = Number(raw.value);
                q.value = (raw.value === null || raw.value === '' || !Number.isFinite(v)) ? null : v;
                q.unit = str(raw.unit);
                q.scoring = Object.assign(base.scoring, isPlainObject(raw.scoring) ? raw.scoring : {});
                q.scoring.mode = ['zone', 'log'].includes(q.scoring.mode) ? q.scoring.mode : 'closest';
                q.scoring.toleranceType = q.scoring.toleranceType === 'abs' ? 'abs' : 'pct';
                const tol = Number(q.scoring.tolerance);
                q.scoring.tolerance = Number.isFinite(tol) && tol >= 0 ? tol : 10;
                // Dégradé selon l'ordre de grandeur : tous les points jusqu'à ×full, plus rien à partir de ×zero
                const full = Number(q.scoring.full), zero = Number(q.scoring.zero);
                q.scoring.full = Number.isFinite(full) && full >= 1 ? Math.min(1000, Math.round(full * 100) / 100) : 1.5;
                q.scoring.zero = Number.isFinite(zero) && zero > q.scoring.full ? Math.min(1e6, Math.round(zero * 100) / 100) : Math.max(10, q.scoring.full * 2);
                break;
            }
            case 'image': {
                q.variant = raw.variant === 'pin' ? 'pin' : 'grid';
                const g = Object.assign(base.grid, isPlainObject(raw.grid) ? raw.grid : {});
                g.rows = clampInt(g.rows, 1, 12, 3);
                g.cols = clampInt(g.cols, 1, 12, 4);
                g.cells = (Array.isArray(g.cells) ? g.cells : [])
                    .map(n => Math.round(Number(n)))
                    .filter((n, i, arr) => Number.isFinite(n) && n >= 0 && n < g.rows * g.cols && arr.indexOf(n) === i);
                q.grid = g;
                const p = Object.assign(base.pin, isPlainObject(raw.pin) ? raw.pin : {});
                p.x = normCoord(p.x);
                p.y = normCoord(p.y);
                const rad = Number(p.radius);
                p.radius = Number.isFinite(rad) ? Math.min(0.5, Math.max(0.005, rad)) : 0.06;
                const out = Number(p.outer);
                p.outer = Number.isFinite(out) ? Math.min(1, Math.max(0.01, out)) : 0.2;
                const asp = Number(p.aspect);
                p.aspect = Number.isFinite(asp) && asp > 0 ? asp : null;
                p.quality = PHONE_QUALITY[p.quality] ? p.quality : 'tiny';
                q.pin = p;
                q.phoneImg = cleanPath(raw.phoneImg);
                q.scoring = Object.assign(base.scoring, isPlainObject(raw.scoring) ? raw.scoring : {});
                q.scoring.mode = ['zone', 'gradient'].includes(q.scoring.mode) ? q.scoring.mode : 'closest';
                // Grille : image allégée aussi sur les téléphones (désactivable)
                q.grid.phone = q.grid.phone !== false;
                break;
            }
            case 'sky': {
                normalizeSkyCommon(q, raw, base);
                const sc = Object.assign(base.scoring, isPlainObject(raw.scoring) ? raw.scoring : {});
                sc.mode = ['zone', 'closest'].includes(sc.mode) ? sc.mode : 'gradient';
                sc.radius = clampInt(sc.radius, 1, 60, 4);
                sc.outer = clampInt(sc.outer, 2, 120, 25);
                q.scoring = { mode: sc.mode, radius: sc.radius, outer: sc.outer };
                break;
            }
            case 'skyid': {
                normalizeSkyCommon(q, raw, base);
                if (q.view.mode === 'free') q.view.mode = 'fixed';
                q.answerMode = raw.answerMode === 'text' ? 'text' : 'qcm';
                q.choices = (Array.isArray(raw.choices) ? raw.choices : base.choices)
                    .filter(c => c != null).slice(0, 4)
                    .map(c => isPlainObject(c) ? { text: str(c.text), correct: !!c.correct } : { text: str(c), correct: false });
                while (q.choices.length < 2) q.choices.push({ text: '', correct: false });
                q.accept = (Array.isArray(raw.accept) ? raw.accept : []).map(str).map(s => s.trim()).filter(Boolean).slice(0, 30);
                break;
            }
            case 'trace': {
                normalizeSkyCommon(q, raw, base);
                if (q.view.mode === 'eyepiece') q.view.mode = 'free';
                q.con = str(raw.con).slice(0, 8);
                q.conName = str(raw.conName).slice(0, 60);
                // Quiz plus anciens (sans `figure`) : leurs traits venaient du tracé complet
                q.figure = raw.figure === 'full' || raw.figure === 'simple' ? raw.figure : (Array.isArray(raw.lines) && raw.lines.length ? 'full' : 'simple');
                const okNum = x => Number.isFinite(Number(x));
                q.lines = (Array.isArray(raw.lines) ? raw.lines : [])
                    .filter(l => Array.isArray(l) && l.length === 4 && l.every(okNum))
                    .map(l => l.map(Number).map(round2)).slice(0, 80);
                q.scoring = { mode: isPlainObject(raw.scoring) && raw.scoring.mode === 'exact' ? 'exact' : 'partial' };
                break;
            }
            case 'geo': {
                q.map = GEO_MAP_KEYS.includes(raw.map) ? raw.map : 'lune';
                q.mapImg = cleanPath(raw.mapImg);
                q.place = str(raw.place).slice(0, 80);
                q.showNames = raw.showNames === true;
                const p = Object.assign(base.pin, isPlainObject(raw.pin) ? raw.pin : {});
                p.x = normCoord(p.x);
                p.y = normCoord(p.y);
                const rad = Number(p.radius);
                p.radius = Number.isFinite(rad) ? Math.min(0.5, Math.max(0.002, rad)) : 0.02;
                const out = Number(p.outer);
                p.outer = Number.isFinite(out) ? Math.min(1, Math.max(0.005, out)) : 0.1;
                const asp = Number(p.aspect);
                p.aspect = Number.isFinite(asp) && asp > 0 ? asp : (q.map === 'custom' ? null : 0.5);
                p.quality = PHONE_QUALITY[p.quality] ? p.quality : 'light';
                q.pin = p;
                q.phoneImg = cleanPath(raw.phoneImg);
                const mode = isPlainObject(raw.scoring) ? raw.scoring.mode : '';
                q.scoring = { mode: ['zone', 'closest'].includes(mode) ? mode : 'gradient' };
                break;
            }
            case 'order':
                q.items = (Array.isArray(raw.items) ? raw.items : base.items).map(str).slice(0, 8);
                while (q.items.length < 2) q.items.push('');
                q.scoring = { mode: isPlainObject(raw.scoring) && raw.scoring.mode === 'exact' ? 'exact' : 'partial' };
                break;
            case 'match':
                q.pairs = (Array.isArray(raw.pairs) ? raw.pairs : base.pairs).filter(isPlainObject)
                    .map(p => ({ left: str(p.left), right: str(p.right) })).slice(0, 6);
                while (q.pairs.length < 2) q.pairs.push({ left: '', right: '' });
                q.scoring = { mode: isPlainObject(raw.scoring) && raw.scoring.mode === 'exact' ? 'exact' : 'partial' };
                break;
            case 'sort': {
                q.cats = (Array.isArray(raw.cats) ? raw.cats : base.cats).map(x => str(x).slice(0, 40)).slice(0, 3);
                while (q.cats.length < 2) q.cats.push('');
                const nc = q.cats.length;
                q.items = (Array.isArray(raw.items) ? raw.items : base.items).filter(isPlainObject)
                    .map(x => ({ text: str(x.text).slice(0, 80), cat: Math.min(nc - 1, Math.max(0, Math.round(Number(x.cat)) || 0)) })).slice(0, 12);
                while (q.items.length < 2) q.items.push({ text: '', cat: q.items.length % nc });
                q.scoring = { mode: isPlainObject(raw.scoring) && raw.scoring.mode === 'exact' ? 'exact' : 'partial' };
                break;
            }
            case 'text':
                q.accept = (Array.isArray(raw.accept) ? raw.accept : []).map(str).map(s => s.trim()).filter(Boolean).slice(0, 30);
                break;
        }
        return q;
    }

    function round2(n) { return Math.round(n * 100) / 100; }

    function normCoord(v) {
        if (v === null || v === undefined || v === '') return null;
        const n = Number(v);
        return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : null;
    }

    // Chemin interne au zip : relatif, sans « .. », avec une extension d'image connue
    function cleanPath(p) {
        if (typeof p !== 'string' || !p) return null;
        const path = p.replace(/\\/g, '/').replace(/^\.\//, '');
        if (path.startsWith('/') || path.split('/').some(seg => seg === '..' || seg === '') || /^[a-z]+:/i.test(path)) return null;
        return IMAGE_TYPES[extOf(path)] ? path : null;
    }

    // Même règle pour un son ou une vidéo
    function cleanMediaPath(p) {
        if (typeof p !== 'string' || !p) return null;
        const path = p.replace(/\\/g, '/').replace(/^\.\//, '');
        if (path.startsWith('/') || path.split('/').some(seg => seg === '..' || seg === '') || /^[a-z]+:/i.test(path)) return null;
        return MEDIA_TYPES[extOf(path)] ? path : null;
    }

    function cleanFilePath(p) { return cleanPath(p) || cleanMediaPath(p); }
    function isMediaPath(p) { return !!MEDIA_TYPES[extOf(p || '')]; }

    function extOf(path) {
        const m = /\.([a-z0-9]+)$/i.exec(path || '');
        return m ? m[1].toLowerCase() : '';
    }

    // ---------------------------------------------------------------- parcours
    // Appelle fn(question, round, theme) pour chaque question du quiz
    function forEachQuestion(quiz, fn) {
        quiz.rounds.forEach(round => {
            if (round.themes) round.themes.forEach(theme => theme.questions.forEach(q => fn(q, round, theme)));
            else (round.questions || []).forEach(q => fn(q, round, null));
        });
    }

    function roundQuestions(round) {
        return round.themes ? round.themes.flatMap(t => t.questions) : (round.questions || []);
    }

    function countQuestions(quiz) {
        return quiz.rounds.reduce((n, r) => n + roundQuestions(r).length, 0);
    }

    // Toutes les images utilisées par le quiz (chemins internes au zip)
    function collectImagePaths(quiz) {
        const paths = new Set();
        if (quiz.meta.cover) paths.add(quiz.meta.cover);
        forEachQuestion(quiz, q => {
            if (q.img) paths.add(q.img);
            if (q.imgAnswer) paths.add(q.imgAnswer);
            if (q.phoneImg) paths.add(q.phoneImg);
            if (q.media) paths.add(q.media);
            if (q.mapImg) paths.add(q.mapImg);
        });
        return paths;
    }

    // Points d'une question : points libres s'ils sont renseignés, sinon la difficulté × 10
    function questionPoints(q) {
        return (q.points != null && q.points !== '') ? Number(q.points) : q.difficulty * POINT_SCALE;
    }

    // Points multipliés par le coefficient d'une manche (barème en pourcentage), arrondis ; au moins 1 si le coefficient n'est pas nul
    function scaledPoints(points, coef) {
        if (!(points > 0)) return 0;
        if (coef == null || coef === 1) return points;
        return coef > 0 ? Math.max(1, Math.round(points * coef)) : 0;
    }

    // Maximum qu'une équipe peut gagner dans une manche, en points de base (sans spéciaux ni vol).
    // Tirage au sort : nombre tiré × valeur moyenne. À la carte : questions de son thème (dépend du nombre d'équipes).
    function roundMaxPoints(round, nTeams) {
        const sum = list => list.reduce((t, q) => t + questionPoints(q), 0);
        // Grille : les cases jouées, partagées entre les équipes (chaque case ne rapporte qu'à une équipe)
        if (round.type === 'grid') return sum(gridQuestions(round)) / Math.max(1, nTeams || 1);
        if (round.themes) {
            const themes = round.themes.filter(t => t.questions.length);
            const all = themes.flatMap(t => t.questions);
            if (!all.length) return 0;
            const longest = Math.max(...themes.map(t => t.questions.length));
            const per = round.settings.perTheme > 0 ? round.settings.perTheme : longest;
            const n = Math.max(1, Math.min(per, longest, Math.floor((round.settings.maxTotal || 30) / Math.max(1, nTeams || 1))));
            return sum(all) / all.length * n;
        }
        const list = round.questions || [];
        if (!list.length) return 0;
        const d = round.draw || {};
        // Tirage selon une répartition des difficultés : valeur moyenne de chaque difficulté × nombre tiré
        const drawn = (pool, count) => {
            if (!d.mix) return sum(pool) / pool.length * Math.min(count, pool.length);
            const byDiff = [1, 2, 3].map(k => pool.filter(q => drawDifficulty(q, d.diffOf) === k));
            const quotas = diffQuotas(byDiff.map(p => p.length), count, d.mix);
            return byDiff.reduce((t, p, i) => t + (p.length ? sum(p) / p.length * quotas[i] : 0), 0);
        };
        if (d.mode === 'random' && d.types) return Object.keys(d.types).reduce((t, k) => {
            const pool = list.filter(q => questionType(q, round) === k);
            return t + (pool.length ? drawn(pool, d.types[k]) : 0);
        }, 0);
        if (d.mode === 'random') return drawn(list, d.count);
        return sum(list);
    }

    // Barème de la partie : pour chaque manche, maximum par équipe, part de la partie (%) et coefficient des points.
    // Mode « points » : coefficient 1, la part est celle des maximums. Mode « percent » : les manches sans poids se
    // partagent ce que laissent les autres ; si le total n'est pas 100 %, les parts sont ramenées à 100 %.
    function scoringPlan(quiz, nTeams) {
        const sc = quiz.scoring || { mode: 'points', total: SCORING_TOTAL };
        const percent = sc.mode === 'percent';
        const rows = quiz.rounds.map(r => ({ id: r.id, max: roundMaxPoints(r, nTeams), weight: r.weight == null ? null : r.weight, share: 0, coef: 1 }));
        const playable = rows.filter(x => x.max > 0);
        if (!percent) {
            const tot = playable.reduce((t, x) => t + x.max, 0);
            playable.forEach(x => { x.share = tot ? x.max / tot * 100 : 0; });
            return { percent, total: Math.round(tot), rows, setSum: 0, normalized: false };
        }
        const set = playable.filter(x => x.weight != null), free = playable.filter(x => x.weight == null);
        const setSum = set.reduce((t, x) => t + x.weight, 0);
        const rest = Math.max(0, 100 - setSum);
        playable.forEach(x => { x.w = x.weight != null ? x.weight : (free.length ? rest / free.length : 0); });
        const sumW = playable.reduce((t, x) => t + x.w, 0);
        playable.forEach(x => {
            x.share = sumW ? x.w / sumW * 100 : 0;
            x.coef = x.share / 100 * sc.total / x.max;
            delete x.w;
        });
        return { percent, total: sc.total, rows, setSum, normalized: playable.length > 0 && Math.abs(sumW - 100) > 0.01 };
    }

    // Grille : questions jouées (au plus « perTheme » par thème, les premières dans l'ordre de la manche)
    function gridQuestions(round) {
        const per = round.settings && round.settings.perTheme > 0 ? round.settings.perTheme : Infinity;
        return (round.themes || []).flatMap(t => t.questions.slice(0, per));
    }
    // Cases d'un thème : valeur croissante (points de la question), ordre de la liste à égalité
    function gridColumn(questions, round) {
        const per = round.settings && round.settings.perTheme > 0 ? round.settings.perTheme : Infinity;
        return orderQuestions(questions, round).slice(0, per)
            .map((q, i) => ({ q, i })).sort((a, b) => questionPoints(a.q) - questionPoints(b.q) || a.i - b.i).map(x => x.q);
    }

    // Nombre de questions jouées dans une manche
    function playedCount(round) {
        if (round.type === 'grid') return gridQuestions(round).length;
        const all = roundQuestions(round).length;
        if (round.themes) return all;
        if (round.draw.mode === 'random' && round.draw.types) return Object.keys(round.draw.types).reduce((t, k) => t + Math.min(round.draw.types[k], round.questions.filter(q => questionType(q, round) === k).length), 0);
        return round.draw.mode === 'random' ? Math.min(round.draw.count, all) : all;
    }

    function shuffle(arr) {
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
        }
        return arr;
    }

    // Questions d'une liste dans l'ordre où elles seront jouées : tirage éventuel, puis ordre de la liste ou mélange.
    // Pour une manche À la carte, appeler avec la liste d'un thème (le tirage est alors ignoré).
    // Réglages de la partie (« Composition ») : `draw.mix` = répartition des difficultés, `draw.types` = nombre
    // de questions par type dans une manche mixte, `draw.perTheme` = questions par thème (À la carte, tirées
    // selon `mix` et jouées en premier, les autres restent pour rouvrir les thèmes).
    function orderQuestions(list, round) {
        const d = round.draw || {};
        let picked;
        if (round.themes) {
            if (d.mix && d.perTheme > 0 && d.perTheme < list.length) {
                const first = drawQuestions(list, d.perTheme, d.mix, d.diffOf);
                const sort = arr => d.order === 'shuffle' ? shuffle(arr) : arr.sort((a, b) => list.indexOf(a) - list.indexOf(b));
                return sort(first).concat(sort(list.filter(q => !first.includes(q))));
            }
            picked = list.slice();
        } else if (d.mode === 'random' && d.types) {
            picked = Object.keys(d.types).flatMap(t => drawQuestions(list.filter(q => questionType(q, round) === t), d.types[t], d.mix, d.diffOf));
        } else if (d.mode === 'random') picked = drawQuestions(list, d.count, d.mix, d.diffOf);
        else picked = list.slice();
        if (d.order === 'shuffle') return shuffle(picked);
        return picked.sort((a, b) => list.indexOf(a) - list.indexOf(b));
    }

    // Type réel d'une question (dans une manche mixte, chaque question a le sien)
    function questionType(q, round) {
        return round.type === 'mixed' ? (MIX_TYPES.includes(q.type) ? q.type : 'buzzer') : round.type;
    }

    // Manche « équivalente » pour jouer ou éditer une question d'une manche mixte : même manche,
    // avec le type de la question et ses réglages par défaut (bonus, mélange, effet repris de la manche).
    function subRound(round, type) {
        const settings = defaultRoundSettings(type);
        ['speedBonus', 'speedFloor', 'shuffleChoices', 'revealMode'].forEach(k => {
            if (k in settings && round.settings && k in round.settings) settings[k] = round.settings[k];
        });
        // Réglages valables pour tous les types de la manche (points négatifs au buzzer)
        ['negative'].forEach(k => {
            if (round.settings && round.settings[k] != null) settings[k] = round.settings[k];
        });
        return Object.assign({}, round, { type, settings, mixedFrom: round.id });
    }
    function effectiveRound(round, q) {
        return round.type === 'mixed' ? subRound(round, questionType(q, round)) : round;
    }

    // Ordre d'affichage des propositions d'un QCM (indices dans q.choices, propositions vides retirées)
    function choiceOrder(q, round) {
        const idx = q.choices.map((c, i) => i).filter(i => q.choices[i].text.trim());
        return round.settings.shuffleChoices ? shuffle(idx) : idx;
    }

    // Placer sur l'image (épingle) : distance à la bonne position, en fraction de la largeur de l'image,
    // et points gagnés selon le mode (« closest » : à départager entre joueurs, donc points = null ici)
    // Estimation, dégradé par ordre de grandeur : rapport r = max(réponse / valeur, valeur / réponse).
    // Tous les points si r ≤ full, rien si r ≥ zero, entre les deux de moins en moins (échelle logarithmique).
    function estimateLogScore(q, guess, points) {
        if (points == null) points = questionPoints(q);
        const v = Number(q.value), g = Number(guess);
        if (!(v > 0) || !(g > 0)) return { ratio: Infinity, points: g === v ? points : 0 };
        const r = Math.max(g / v, v / g);
        const { full, zero } = q.scoring;
        let share = 0;
        if (r <= full + 1e-9) share = 1;
        else if (r < zero) share = (Math.log(zero) - Math.log(r)) / (Math.log(zero) - Math.log(full));
        return { ratio: r, points: share > 0 ? Math.max(1, Math.round(points * share)) : 0 };
    }

    // `full` : points de la question pendant la partie (coefficient de la manche, bonus), par défaut ses points
    function pinScore(q, guess, full) {
        const p = q.pin;
        const aspect = p.aspect || 1;
        const distance = Math.hypot(guess.x - p.x, (guess.y - p.y) * aspect);
        if (full == null) full = questionPoints(q);
        let points = null;
        if (q.scoring.mode === 'zone') points = distance <= p.radius ? full : 0;
        else if (q.scoring.mode === 'gradient') {
            if (distance <= p.radius) points = full;
            else if (distance >= p.outer || p.outer <= p.radius) points = 0;
            else points = Math.round(full * (p.outer - distance) / (p.outer - p.radius));
        }
        return { distance, points };
    }

    // Carte du ciel : distance angulaire (degrés) entre la réponse et la bonne position, et points
    // (« closest » : à départager entre joueurs, donc points = null ici)
    function skyDistance(a, b) {
        const R = Math.PI / 180;
        const c = Math.sin(a.dec * R) * Math.sin(b.dec * R) + Math.cos(a.dec * R) * Math.cos(b.dec * R) * Math.cos((a.ra - b.ra) * R);
        return Math.acos(Math.max(-1, Math.min(1, c))) / R;
    }
    function skyScore(q, guess, full) {
        const distance = skyDistance(q.target, guess);
        if (full == null) full = questionPoints(q);
        const { mode, radius, outer } = q.scoring;
        let points = null;
        if (mode === 'zone') points = distance <= radius ? full : 0;
        else if (mode === 'gradient') {
            if (distance <= radius) points = full;
            else if (distance >= outer || outer <= radius) points = 0;
            else points = Math.round(full * (outer - distance) / (outer - radius));
        }
        return { distance, points };
    }

    // Tracer la constellation : traits du joueur comparés aux bons traits (extrémités à moins de 0,4°, dans un sens
    // ou dans l'autre). ratio = F1 (justesse × complétude) : tracer n'importe quoi ne rapporte pas plus.
    function traceScore(q, segs) {
        const good = q.lines || [];
        const near = (a, b, c, d) => skyDistance({ ra: a, dec: b }, { ra: c, dec: d }) < 0.4;
        const same = (s, g) => (near(s[0], s[1], g[0], g[1]) && near(s[2], s[3], g[2], g[3])) || (near(s[0], s[1], g[2], g[3]) && near(s[2], s[3], g[0], g[1]));
        const used = new Set();
        let matched = 0;
        (Array.isArray(segs) ? segs : []).forEach(s => {
            const i = good.findIndex((g, k) => !used.has(k) && same(s, g));
            if (i >= 0) { used.add(i); matched++; }
        });
        const n = Array.isArray(segs) ? segs.length : 0;
        const ratio = good.length && n ? 2 * matched / (good.length + n) : 0;
        return { matched, total: good.length, drawn: n, ratio };
    }

    // Combien de questions de chaque difficulté tirer : `avail` = nombre disponible par difficulté [F, M, D],
    // `weights` = répartition voulue (ex. [50, 30, 20]). Méthode du plus fort reste, dans la limite des stocks ;
    // s'il manque des questions d'une difficulté, on complète avec la difficulté voisine.
    function diffQuotas(avail, count, weights) {
        const total = avail.reduce((t, n) => t + n, 0);
        count = Math.max(0, Math.min(count, total));
        const w = [0, 1, 2].map(i => Math.max(0, Number(weights && weights[i]) || 0));
        const sumW = w.reduce((t, x) => t + x, 0) || 3;
        if (!w.some(x => x > 0)) w.fill(1);
        const exact = w.map(x => count * x / sumW);
        const out = exact.map((x, i) => Math.min(avail[i], Math.floor(x)));
        let left = count - out.reduce((t, n) => t + n, 0);
        // Plus fort reste d'abord, puis les difficultés les plus demandées, puis les voisines
        const byRest = [0, 1, 2].sort((a, b) => (exact[b] - Math.floor(exact[b])) - (exact[a] - Math.floor(exact[a])) || w[b] - w[a]);
        byRest.forEach(i => { if (left > 0 && w[i] > 0 && out[i] < avail[i] && out[i] < Math.ceil(exact[i])) { out[i]++; left--; } });
        while (left > 0) {
            // Difficulté encore disponible la plus proche de ce qui est demandé (moyenne pondérée)
            const target = w.reduce((t, x, i) => t + x * i, 0) / sumW;
            const free = [0, 1, 2].filter(i => out[i] < avail[i]);
            if (!free.length) break;
            free.sort((a, b) => (w[b] > 0) - (w[a] > 0) || Math.abs(a - target) - Math.abs(b - target));
            out[free[0]]++;
            left--;
        }
        return out;
    }

    // QCM à plusieurs bonnes réponses : le joueur coche toutes les bonnes propositions
    function isMultiChoice(q) {
        return !!q && Array.isArray(q.choices) && q.choices.filter(c => c.correct && str(c.text).trim()).length > 1;
    }

    // Score d'une réponse à plusieurs bonnes propositions : (bonnes cochées − fausses cochées) / nombre de bonnes,
    // entre 0 et 1. `exact` : toutes les bonnes et aucune fausse.
    function multiChoiceScore(q, picked) {
        const set = new Set(Array.isArray(picked) ? picked : [picked]);
        const good = q.choices.map((c, i) => i).filter(i => q.choices[i].correct && str(q.choices[i].text).trim());
        const right = good.filter(i => set.has(i)).length;
        const wrong = [...set].filter(i => !good.includes(i)).length;
        return { ratio: good.length ? Math.max(0, (right - wrong) / good.length) : 0, exact: right === good.length && wrong === 0, right, wrong, total: good.length };
    }

    // Difficulté utilisée pour le tirage : `diffOf` (id → 1..3, difficulté d'après les parties jouées) l'emporte
    // sur celle de l'auteur ; les points de la question ne changent pas
    function drawDifficulty(q, diffOf) { return (diffOf && diffOf[q.id]) || q.difficulty; }

    function diffCounts(list, diffOf) {
        return [1, 2, 3].map(d => list.filter(q => drawDifficulty(q, diffOf) === d).length);
    }

    // Tirage : 1/3 de chaque difficulté, complété au hasard, puis mélangé.
    // Avec `weights` ([F, M, D], réglage « Composition de la partie ») : la répartition demandée.
    function drawQuestions(list, count, weights, diffOf) {
        count = Math.min(count, list.length);
        if (weights) {
            const pools = [1, 2, 3].map(d => shuffle(list.filter(q => drawDifficulty(q, diffOf) === d)));
            const quotas = diffQuotas(pools.map(p => p.length), count, weights);
            return shuffle(pools.flatMap((p, i) => p.slice(0, quotas[i])));
        }
        const byDiff = [1, 2, 3].map(d => shuffle(list.filter(q => drawDifficulty(q, diffOf) === d)));
        const third = Math.floor(count / 3);
        const picked = [];
        byDiff.forEach(pool => picked.push(...pool.splice(0, Math.min(third, pool.length))));
        const rest = shuffle(byDiff.flat());
        picked.push(...rest.slice(0, count - picked.length));
        return shuffle(picked);
    }

    // ----------------------------------------------------------------- texte
    // Mini-balisage : **gras**, *italique*, retours à la ligne. Tout le reste est échappé.
    function escapeHtml(s) {
        return str(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function formatText(s) {
        return escapeHtml(s)
            .replace(/\*\*(\S(?:[\s\S]*?\S)?)\*\*/g, '<strong>$1</strong>')
            .replace(/\*(\S(?:[\s\S]*?\S)?)\*/g, '<em>$1</em>')
            .replace(/\r?\n/g, '<br>');
    }

    function plainText(s) {
        return str(s).replace(/\*\*(\S(?:[\s\S]*?\S)?)\*\*/g, '$1').replace(/\*(\S(?:[\s\S]*?\S)?)\*/g, '$1').replace(/\s*\r?\n\s*/g, ' ');
    }

    // Clé d'une question pour les statistiques gardées sur l'ordinateur (même texte = même question)
    function statKey(s) {
        return plainText(s).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 120);
    }

    function hasMarkup(s) { return /\*|\n/.test(str(s)); }

    // Réponse affichée au tableau pour les types où elle se déduit des données
    function answerText(q, type) {
        switch (type) {
            case 'qcm': return q.choices.filter(c => c.correct).map(c => c.text).join(' / ');
            case 'truefalse': return q.answer ? 'Vrai' : 'Faux';
            case 'estimate': return q.value == null ? '' : formatNumber(q.value) + (q.unit ? ' ' + q.unit : '');
            case 'intrus': return q.choices.filter(c => c.correct).map(c => c.text).join(' / ');
            case 'timeline': return q.value == null ? '' : String(q.value) + (q.unit ? ' ' + q.unit : '');
            case 'rafale': { const n = (q.statements || []).filter(x => x.text.trim()).length; return n ? `${n} affirmation${n > 1 ? 's' : ''}` : ''; }
            case 'order': return (q.items || []).filter(s => s.trim()).join(' → ');
            case 'match': return (q.pairs || []).filter(p => p.left.trim() && p.right.trim()).map(p => p.left + ' → ' + p.right).join(' · ');
            case 'sort': return (q.cats || []).map((c, k) => {
                const list = (q.items || []).filter(x => x.text.trim() && x.cat === k).map(x => x.text.trim());
                return list.length ? (c.trim() || 'Catégorie ' + (k + 1)) + ' : ' + list.join(', ') : '';
            }).filter(Boolean).join(' · ');
            case 'sky': return [q.target && q.target.name, q.a].filter(Boolean).join(' · ');
            case 'skyid': return q.answerMode === 'text' ? (q.a || (q.target && q.target.name) || '') : q.choices.filter(c => c.correct).map(c => c.text).join(' / ');
            case 'trace': return q.conName || q.a || '';
            case 'geo': return [q.place, q.a].filter(Boolean).join(' · ');
            default: return q.a;
        }
    }

    // ------------------------------------------------- réponses libres, ordre, association
    // Texte comparable : minuscules, sans accents ni ponctuation, sans article au début
    function normalizeAnswer(s) {
        return str(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
            .replace(/['’`´]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim()
            .replace(/^(le|la|les|l|un|une|des|du|de la|de|d|the|a|an) /, '').replace(/\s+/g, ' ');
    }

    function levenshtein(a, b) {
        if (a === b) return 0;
        if (!a.length) return b.length;
        if (!b.length) return a.length;
        let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
        for (let i = 1; i <= a.length; i++) {
            const cur = [i];
            for (let j = 1; j <= b.length; j++) {
                cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            }
            prev = cur;
        }
        return prev[b.length];
    }

    // Réponse libre juste ? (réponse attendue ou variante acceptée, petites fautes tolérées)
    function textAnswerMatches(q, answer) {
        const given = normalizeAnswer(answer);
        if (!given) return false;
        const targets = [q.a].concat(q.accept || []).map(normalizeAnswer).filter(Boolean);
        return targets.some(t => {
            if (t === given) return true;
            // Nombres : pas de tolérance (1969 ≠ 1968)
            if (/\d/.test(t)) return t.replace(/ /g, '') === given.replace(/ /g, '');
            const allowed = t.length >= 9 ? 2 : t.length >= 5 ? 1 : 0;
            return levenshtein(t, given) <= allowed;
        });
    }

    // Ordre / association : part de bonnes positions (0 à 1). `value` : indices d'origine dans l'ordre donné
    // (ordre) ou, pour chaque élément de gauche, l'indice de l'élément de droite choisi (association).
    function sequenceScore(value, n) {
        if (!Array.isArray(value) || value.length !== n) return 0;
        let ok = 0;
        value.forEach((v, i) => { if (v === i) ok++; });
        return ok / n;
    }

    function formatNumber(n) {
        return Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 6 });
    }

    // --------------------------------------------------------------- validation
    // Renvoie une liste de { level: 'error'|'warning', msg, roundId, themeId, questionId }.
    // `hasImage(path)` indique si une image existe dans le paquet.
    function validateQuiz(quiz, hasImage) {
        hasImage = hasImage || (() => true);
        const issues = [];
        const add = (level, msg, where) => issues.push(Object.assign({ level, msg }, where || {}));

        if (!quiz.meta.title.trim()) add('warning', 'Le quiz n\'a pas de titre.');
        if (quiz.meta.cover && !hasImage(quiz.meta.cover)) add('error', 'L\'image de couverture est introuvable.');
        if (!quiz.rounds.length) add('error', 'Le quiz ne contient aucune manche.');
        if (quiz.scoring && quiz.scoring.mode === 'percent' && quiz.rounds.length) {
            const plan = scoringPlan(quiz, 6);
            if (plan.normalized) add('warning', `Barème : les poids des manches font ${plan.setSum} % ; ils sont ramenés à 100 %.`);
            // Duel ou rattrapage : seule une partie des équipes peut gagner les points de la manche
            quiz.rounds.forEach((r, i) => {
                const row = plan.rows[i];
                if (!row || row.share <= PARTIAL_ROUND_MAX_SHARE) return;
                if (r.duel) add('warning', `Manche ${i + 1} : en duel, elle pèse ${Math.round(row.share)} % de la partie alors que seules 2 équipes la jouent ; ${PARTIAL_ROUND_MAX_SHARE} % au plus est conseillé.`, { roundId: r.id });
                else if (r.catchup) add('warning', `Manche ${i + 1} : en rattrapage, elle pèse ${Math.round(row.share)} % de la partie alors que seule la moitié des équipes la joue ; ${PARTIAL_ROUND_MAX_SHARE} % au plus est conseillé.`, { roundId: r.id });
            });
        }

        quiz.rounds.forEach((round, ri) => {
            const where = { roundId: round.id };
            const name = `Manche ${ri + 1}`;
            const questions = roundQuestions(round);
            if (!round.title.trim()) add('warning', `${name} : pas de titre.`, where);
            // Règle trop longue : la carte de la manche devient illisible sur l'écran des règles (plus encore avec beaucoup de manches)
            if (round.duel && round.catchup) add('warning', `${name} : duel et rattrapage à la fois ; le duel l'emporte.`, where);
            if (ri === 0 && questions.some(q => q.special === 'bet')) add('warning', `${name} : question pariée dans la première manche ; les équipes n'ont encore aucun point à miser.`, where);
            const ruleMax = quiz.rounds.length > 6 ? 120 : 220;
            if (round.rules && round.rules.trim().length > ruleMax) add('warning', `${name} : règle longue (${round.rules.trim().length} caractères) ; au-delà de ${ruleMax}, elle risque d'être illisible sur l'écran des règles.`, where);

            if (round.themes) {
                if (!round.themes.length) add('error', `${name} : aucun thème.`, where);
                round.themes.forEach((theme, ti) => {
                    const tw = { roundId: round.id, themeId: theme.id };
                    const tname = theme.name.trim() || `thème ${ti + 1}`;
                    if (!theme.name.trim()) add('error', `${name} : le thème ${ti + 1} n'a pas de nom.`, tw);
                    if (!theme.questions.length) add('error', `${name} : le thème « ${tname} » est vide.`, tw);
                    else if (round.settings.perTheme > 0 && theme.questions.length < round.settings.perTheme) {
                        add('warning', `${name} : « ${tname} » n'a que ${theme.questions.length} question(s) pour ${round.settings.perTheme} prévue(s) par thème.`, tw);
                    }
                });
                if (round.type === 'grid') {
                    if (round.themes.length > 6) add('warning', `${name} : ${round.themes.length} thèmes ; au-delà de 6 colonnes, la grille devient serrée sur l'écran.`, where);
                    const rows = Math.max(0, ...round.themes.map(t => Math.min(t.questions.length, round.settings.perTheme > 0 ? round.settings.perTheme : Infinity)));
                    if (rows > 6) add('warning', `${name} : ${rows} questions par thème ; au-delà de 6 lignes, la grille devient serrée (réglez « Questions par thème »).`, where);
                }
                const names = round.themes.map(t => t.name.trim().toLowerCase()).filter(Boolean);
                if (new Set(names).size !== names.length) add('warning', `${name} : deux thèmes portent le même nom.`, where);
            } else {
                if (!questions.length) add('error', `${name} : aucune question.`, where);
                else if (round.draw.mode === 'random' && round.draw.count > questions.length) {
                    add('warning', `${name} : tirage de ${round.draw.count} questions demandé, seulement ${questions.length} disponible(s).`, where);
                }
            }

            const forEach = round.themes
                ? fn => round.themes.forEach(t => t.questions.forEach((q, i) => fn(q, i, t)))
                : fn => round.questions.forEach((q, i) => fn(q, i, null));
            forEach((q, i, theme) => {
                validateQuestion(q, questionType(q, round), hasImage).forEach(issue => {
                    const label = theme ? `${name}, « ${theme.name.trim() || 'thème'} » Q${i + 1}` : `${name}, Q${i + 1}`;
                    add(issue.level, `${label} : ${issue.msg}`, { roundId: round.id, themeId: theme ? theme.id : undefined, questionId: q.id });
                });
            });
        });
        return issues;
    }

    function validateQuestion(q, type, hasImage) {
        hasImage = hasImage || (() => true);
        const out = [];
        // `field` : champ en cause (souligné dans l'éditeur)
        const err = (msg, field) => out.push({ level: 'error', msg, field });
        const warn = (msg, field) => out.push({ level: 'warning', msg, field });

        if (!q.q.trim()) err(type === 'truefalse' ? "l'affirmation est vide." : 'la question est vide.', 'q');
        if (TYPES[type].hasAnswerText && !q.a.trim()) err('la réponse est vide.', 'a');
        if (TYPES[type].hasAnswerText && q.a.trim().length > 120) warn("réponse longue : elle risque de déborder de l'écran (120 caractères conseillés).", 'a');
        if (TYPES[type].plainText && (hasMarkup(q.q))) warn("le texte progressif s'affiche sans mise en forme (gras, italique et retours à la ligne ignorés).", 'q');
        if (q.points != null && !(q.points >= 0)) err('points invalides.', 'points');
        if (q.img && !hasImage(q.img)) err("l'image de la question est introuvable.", 'img');
        if (q.imgAnswer && !hasImage(q.imgAnswer)) err("l'image de la réponse est introuvable.", 'imgAnswer');
        if (q.media && !hasImage(q.media)) err('le son ou la vidéo est introuvable.', 'media');

        switch (type) {
            case 'qcm': {
                const filled = q.choices.filter(c => c.text.trim());
                if (filled.length < 2) err('il faut au moins 2 propositions remplies.', 'choices');
                if (q.choices.some(c => !c.text.trim() && c.correct)) err('une bonne réponse est vide.', 'choices');
                if (!q.choices.some(c => c.correct && c.text.trim())) err('aucune proposition n\'est marquée comme bonne réponse.', 'choices');
                const texts = filled.map(c => c.text.trim().toLowerCase());
                if (new Set(texts).size !== texts.length) warn('deux propositions sont identiques.');
                break;
            }
            case 'intrus': {
                const filled = q.choices.filter(c => c.text.trim());
                if (filled.length < 3) err("il faut au moins 3 éléments (dont l'intrus).", 'choices');
                if (!q.choices.some(c => c.correct && c.text.trim())) err("il manque l'intrus (cochez-le).", 'choices');
                if (q.choices.filter(c => c.correct).length > 1) err('un seul intrus possible.', 'choices');
                break;
            }
            case 'timeline':
                if (q.value == null || !Number.isFinite(q.value)) err('la bonne date est manquante.', 'value');
                if (q.scoring.mode !== 'closest' && !(q.scoring.tolerance > 0)) err("l'écart maximal doit être supérieur à 0.");
                if (q.min != null && q.max != null && q.min >= q.max) err('le début de la frise doit être avant la fin.');
                if (q.value != null && ((q.min != null && q.value < q.min) || (q.max != null && q.value > q.max))) err('la bonne date est en dehors de la frise.', 'value');
                break;
            case 'rafale': {
                const filled = q.statements.filter(x => x.text.trim());
                if (filled.length < 2) err('il faut au moins 2 affirmations.', 'statements');
                if (filled.length !== q.statements.length) warn('des affirmations vides seront ignorées.', 'statements');
                break;
            }
            case 'estimate':
                if (q.value == null || !Number.isFinite(q.value)) err('la valeur exacte est manquante.', 'value');
                if (q.scoring.mode === 'zone' && !(q.scoring.tolerance > 0)) err('la marge doit être supérieure à 0.');
                if (q.scoring.mode === 'log' && q.value != null && !(q.value > 0)) err("le dégradé par ordre de grandeur demande une valeur exacte positive.", 'value');
                break;
            case 'image':
                if (!q.img) err("il faut une image sur laquelle placer la réponse.", 'img');
                if (q.variant === 'grid') {
                    if (!q.grid.cells.length) err('aucune case correcte n\'est sélectionnée sur la grille.');
                    if (q.grid.rows * q.grid.cols < 2) err('la grille doit avoir au moins 2 cases.');
                } else {
                    if (q.pin.x == null || q.pin.y == null) err("la position correcte n'est pas placée sur l'image.");
                    if (q.scoring.mode === 'gradient') {
                        if (q.pin.outer <= q.pin.radius) err('le cercle du dégradé doit être plus grand que le cercle des points max.');
                        if (questionPoints(q) < 5) warn('avec si peu de points, le dégradé est grossier : mettez au moins 5 points (points libres).');
                    }
                }
                break;
            case 'sky':
                if (q.target.ra == null || q.target.dec == null) err("l'objet à placer n'est pas choisi (catalogue ou clic sur la carte).", 'target');
                else if (q.view.mode === 'fixed' && skyDistance(q.view, q.target) > q.view.fov / 2) warn("l'objet à placer est hors du champ affiché : les joueurs ne pourront pas le trouver.");
                if (q.view.mode === 'eyepiece' && q.scoring.mode !== 'closest' && q.scoring.radius > q.view.fov) warn("la zone juste est plus grande que le champ de l'oculaire : pointer à peu près suffit.");
                if (q.site.on && q.site.horizon && !q.site.date) err('choisissez la date pour la vue horizon.');
                else if (q.site.on && q.site.horizon && q.target.ra != null && typeof SkyAstro !== 'undefined'
                    && SkyAstro.observer(q.site.date, q.site.lat, q.site.lon).toHor(q.target.ra, q.target.dec).alt < 0) warn("l'objet est sous l'horizon à cette date : les joueurs ne le verront pas.");
                if (q.scoring.mode === 'gradient') {
                    if (q.scoring.outer <= q.scoring.radius) err('le cercle du dégradé doit être plus grand que la zone juste.');
                    if (questionPoints(q) < 5) warn('avec si peu de points, le dégradé est grossier : mettez au moins 5 points (points libres).');
                }
                break;
            case 'skyid': {
                if (q.target.ra == null || q.target.dec == null) err("l'astre à entourer n'est pas choisi (catalogue ou clic sur la carte).", 'target');
                if (q.answerMode === 'text') {
                    if (!q.a.trim() && !(q.target.name || '').trim()) err('la réponse attendue est vide.', 'a');
                } else {
                    const filled = q.choices.filter(c => c.text.trim());
                    if (filled.length < 2) err('il faut au moins 2 propositions remplies.', 'choices');
                    if (!q.choices.some(c => c.correct && c.text.trim())) err("aucune proposition n'est marquée comme bonne réponse.", 'choices');
                }
                if (q.show.starNames || q.show.planets) warn("les noms affichés sur la carte risquent de donner la réponse.");
                break;
            }
            case 'trace':
                if (!q.con || !q.lines.length) err('la constellation à tracer n\'est pas choisie.', 'con');
                if (q.show.lines) warn('les tracés des constellations sont affichés : la réponse est sur la carte.');
                break;
            case 'geo':
                if (q.map === 'custom' && !q.mapImg) err('il faut importer la carte (ou choisir une carte intégrée).', 'mapImg');
                else if (q.mapImg && q.map === 'custom' && !hasImage(q.mapImg)) err('la carte importée est introuvable.', 'mapImg');
                if (!q.img && !q.media) warn('ajoutez la photo ou la vidéo à situer (sinon seule la question est affichée).', 'img');
                if (q.pin.x == null || q.pin.y == null) err("le bon endroit n'est pas placé sur la carte.");
                if (q.scoring.mode === 'gradient') {
                    if (q.pin.outer <= q.pin.radius) err('le cercle du dégradé doit être plus grand que le cercle des points max.');
                    if (questionPoints(q) < 5) warn('avec si peu de points, le dégradé est grossier : mettez au moins 5 points (points libres).');
                }
                break;
            case 'order': {
                const filled = q.items.filter(s => s.trim());
                if (filled.length < 2) err('il faut au moins 2 éléments à remettre dans l\'ordre.', 'items');
                if (filled.length !== q.items.length) warn('des éléments vides seront ignorés.');
                if (new Set(filled.map(s => s.trim().toLowerCase())).size !== filled.length) warn('deux éléments sont identiques.');
                break;
            }
            case 'sort': {
                const filled = q.items.filter(x => x.text.trim());
                if (q.cats.some(c => !c.trim())) err('chaque catégorie doit avoir un nom.', 'cats');
                if (new Set(q.cats.map(c => c.trim().toLowerCase())).size !== q.cats.length) warn('deux catégories ont le même nom.', 'cats');
                if (filled.length < 2) err('il faut au moins 2 éléments à classer.', 'items');
                if (filled.length !== q.items.length) warn('des éléments vides seront ignorés.', 'items');
                if (q.cats.some((_, k) => !filled.some(x => x.cat === k))) warn('une catégorie est vide : est-ce voulu ?', 'items');
                if (new Set(filled.map(x => x.text.trim().toLowerCase())).size !== filled.length) warn('deux éléments sont identiques.', 'items');
                break;
            }
            case 'match': {
                const full = q.pairs.filter(p => p.left.trim() && p.right.trim());
                if (full.length < 2) err('il faut au moins 2 paires complètes.', 'pairs');
                if (q.pairs.some(p => !!p.left.trim() !== !!p.right.trim())) err('une paire est à moitié remplie.', 'pairs');
                if (new Set(full.map(p => p.right.trim().toLowerCase())).size !== full.length) warn('deux éléments de droite sont identiques.');
                break;
            }
            case 'reveal':
                if (!q.img) err("il faut une image à dévoiler.", 'img');
                break;
        }
        return out;
    }

    // ------------------------------------------------------- import de la banque de base
    // Convertit window.QUESTION_BANK (js/questions.js) en quiz au nouveau format
    function fromQuestionBank(bank) {
        const quiz = newQuiz();
        quiz.meta.title = 'Questions pour un Astronome';
        quiz.meta.author = 'UPS in Space';
        quiz.meta.description = 'Le quiz de base : qualifications, à la carte et jeu décisif.';
        const toQ = (src, type) => normalizeQuestion({ q: src.q, a: src.a, d: src.d, difficulty: src.pts }, type);

        const r1 = newRound('buzzer');
        r1.title = 'Qualifications';
        r1.intro = 'La première équipe qui buzze répond. Le classement donne l\'ordre de passage de la manche suivante.';
        r1.draw = { mode: 'random', count: 15, order: 'shuffle' };
        r1.questions = (bank.phase1 || []).map(q => toQ(q, 'buzzer'));

        const r2 = newRound('carte');
        r2.title = 'À la carte';
        r2.intro = 'Chaque équipe choisit un thème à son tour. En cas d\'erreur, les autres peuvent voler les points.';
        r2.settings = { perTheme: 5, maxTotal: 30, steal: true, order: 'lowestFirst' };
        r2.themes = Object.keys(bank.phase2 || {}).map(name => {
            const t = newTheme(name);
            t.questions = bank.phase2[name].map(q => toQ(q, 'carte'));
            return t;
        });

        const r3 = newRound('progressive');
        r3.title = 'Le jeu décisif';
        r3.intro = 'La question s\'écrit lettre par lettre : buzzez dès que vous avez la réponse.';
        r3.draw = { mode: 'random', count: 5, order: 'shuffle' };
        r3.questions = (bank.phase3 || []).map(q => toQ(q, 'progressive'));

        quiz.rounds = [r1, r2, r3];
        return quiz;
    }

    // ------------------------------------------------------------------ zip
    function requireZipLib() {
        if (typeof fflate === 'undefined') throw new Error('La bibliothèque zip (vendor/fflate.min.js) n\'est pas chargée.');
    }

    // Lit un .quiz.zip. Renvoie { quiz, images: Map(chemin → Blob), warnings: [] }
    async function readQuizZip(input) {
        requireZipLib();
        const buf = input instanceof Uint8Array ? input
            : new Uint8Array(input instanceof Blob ? await input.arrayBuffer() : input);

        let count = 0;
        let total = 0;
        const files = fflate.unzipSync(buf, {
            filter(file) {
                if (file.name.endsWith('/')) return false;
                if (/(^|\/)(__MACOSX|\.DS_Store)/.test(file.name)) return false;
                count++;
                total += file.originalSize || 0;
                if (count > MAX_FILES) throw new Error('Le zip contient trop de fichiers.');
                if (total > MAX_TOTAL_BYTES) throw new Error('Le zip est trop volumineux une fois décompressé.');
                const name = file.name.replace(/\\/g, '/');
                return /(^|\/)quiz\.json$/i.test(name) || !!FILE_TYPES[extOf(name)];
            }
        });

        // quiz.json à la racine, ou dans un unique dossier (zip créé « à la main »)
        const jsonNames = Object.keys(files).filter(n => /(^|\/)quiz\.json$/i.test(n.replace(/\\/g, '/')));
        if (!jsonNames.length) throw new Error('Ce zip ne contient pas de fichier quiz.json : ce n\'est pas un quiz.');
        jsonNames.sort((a, b) => a.split('/').length - b.split('/').length);
        const jsonName = jsonNames[0];
        const prefix = jsonName.replace(/\\/g, '/').replace(/quiz\.json$/i, '');
        if (files[jsonName].length > MAX_JSON_BYTES) throw new Error('Le fichier quiz.json est trop volumineux.');

        let raw;
        try {
            raw = JSON.parse(fflate.strFromU8(files[jsonName]).replace(/^﻿/, ''));
        } catch (e) {
            throw new Error('Le fichier quiz.json est illisible (JSON invalide) : ' + e.message);
        }
        const warnings = [];
        if (raw && raw.format && raw.format !== FORMAT) throw new Error('Ce fichier n\'est pas un quiz « Questions pour un Astronome ».');
        if (raw && raw.version > VERSION) warnings.push(`Ce quiz a été créé avec une version plus récente du format (v${raw.version}). Certaines options peuvent être ignorées.`);
        const quiz = normalizeQuiz(raw);

        const images = new Map();
        Object.keys(files).forEach(name => {
            const norm = name.replace(/\\/g, '/');
            if (norm === jsonName.replace(/\\/g, '/') || !norm.startsWith(prefix)) return;
            const path = cleanFilePath(norm.slice(prefix.length));
            if (!path) return;
            images.set(path, new Blob([files[name]], { type: FILE_TYPES[extOf(path)] }));
        });

        // Références vers des images absentes : on les signale (la validation les listera)
        collectImagePaths(quiz).forEach(p => {
            if (!images.has(p)) warnings.push(`${isMediaPath(p) ? 'Son ou vidéo' : 'Image'} manquant(e) dans le zip : ${p}`);
        });
        return { quiz, images, warnings };
    }

    // Écrit le .quiz.zip. `images` : Map(chemin → Blob). Seules les images
    // utilisées par le quiz sont incluses. Renvoie un Uint8Array.
    async function writeQuizZip(quiz, images) {
        requireZipLib();
        const out = clone(quiz);
        out.format = FORMAT;
        out.version = VERSION;
        out.meta.updated = nowIso();

        const entries = {
            'quiz.json': [fflate.strToU8(JSON.stringify(out, null, 2)), { level: 6 }]
        };
        for (const path of collectImagePaths(out)) {
            const blob = images.get(path);
            if (!blob) continue;
            const data = new Uint8Array(await blob.arrayBuffer());
            // Les images sont déjà compressées : on les stocke telles quelles (sauf SVG)
            entries[path] = [data, { level: extOf(path) === 'svg' ? 6 : 0 }];
        }
        return fflate.zipSync(entries, { mtime: new Date() });
    }

    // ------------------------------------------------------------- fusion et packs
    // Fiche d'un quiz pour une liste (même forme que quizzes/index.json, voir outils/liste-quiz.js)
    function quizInfo(quiz, file) {
        const m = quiz.meta || {};
        return {
            file: file || '',
            title: String(m.title || (file || '').replace(/\.quiz\.zip$|\.zip$/i, '') || 'Sans titre').slice(0, 120),
            author: String(m.author || '').slice(0, 80),
            description: String(m.description || '').slice(0, 300),
            playMode: m.playMode === 'solo' ? 'solo' : 'teams',
            rounds: quiz.rounds.length,
            questions: countQuestions(quiz)
        };
    }

    // Plusieurs quiz → un seul : les manches s'enchaînent dans l'ordre de la liste.
    // list : [{ quiz, images: Map }]. Le premier quiz donne les réglages, le barème, la roue et les compositions
    // (qui désignent ses manches) ; les identifiants en double sont renouvelés, les fichiers de même nom renommés.
    // Renvoie { quiz, images }.
    const FILE_FIELDS = ['img', 'imgAnswer', 'phoneImg', 'media', 'mapImg'];
    function mergeQuizzes(list, opts) {
        const o = opts || {};
        if (!Array.isArray(list) || !list.length) throw new Error('Aucun quiz à fusionner.');
        const first = list[0].quiz;
        const out = clone(first);
        out.rounds = [];
        const images = new Map();
        const ids = new Set();
        const freshId = (id, prefix) => { let v = id; while (!v || ids.has(v)) v = uid(prefix); ids.add(v); return v; };
        list.forEach((src, si) => {
            const imgs = src.images || new Map();
            const rename = new Map();   // ancien chemin → chemin dans le quiz fusionné
            const mapPath = p => {
                if (!p) return p;
                if (rename.has(p)) return rename.get(p);
                let np = p;
                const blob = imgs.get(p);
                if (images.has(np) && images.get(np) !== blob) {
                    const slash = p.lastIndexOf('/');
                    const dir = p.slice(0, slash + 1), base = p.slice(slash + 1);
                    let k = si + 1;
                    do { np = `${dir}q${k}-${base}`; k++; } while (images.has(np));
                }
                if (blob) images.set(np, blob);
                rename.set(p, np);
                return np;
            };
            const quiz = clone(src.quiz);
            if (si === 0 && quiz.meta.cover) out.meta.cover = mapPath(quiz.meta.cover);
            quiz.rounds.forEach(round => {
                round.id = freshId(round.id, 'r');
                (round.themes || []).forEach(t => { t.id = freshId(t.id, 't'); });
                roundQuestions(round).forEach(q => {
                    q.id = freshId(q.id, 'q');
                    FILE_FIELDS.forEach(f => { if (typeof q[f] === 'string' && q[f]) q[f] = mapPath(q[f]); });
                });
                // Manches des quiz suivants : le titre du quiz d'origine en introduction si elle est vide (repère à l'écran)
                if (si > 0 && o.tagRounds && !round.intro && quiz.meta.title) round.intro = 'Quiz « ' + quiz.meta.title + ' »';
                out.rounds.push(round);
            });
        });
        const titles = list.map(x => x.quiz.meta.title).filter(Boolean);
        out.meta.title = String(o.title || (titles.length > 1 ? titles.join(' + ') : titles[0] || 'Quiz fusionné')).slice(0, 120);
        if (titles.length > 1 && !o.keepDescription) out.meta.description = ('Réunit : ' + titles.join(', ') + '.').slice(0, 500);
        out.meta.created = nowIso();
        out.meta.updated = out.meta.created;
        return { quiz: normalizeQuiz(out), images };
    }

    // Pack : un zip qui contient plusieurs .quiz.zip (et un index.json, comme le dossier quizzes/ du serveur).
    // Renvoie null si ce n'est pas un pack (c'est alors un quiz : quiz.json), sinon [{ name, bytes }].
    const MAX_PACK_QUIZZES = 100, MAX_PACK_BYTES = 600 * 1024 * 1024;
    function readQuizPack(input) {
        requireZipLib();
        const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
        let hasJson = false, count = 0, total = 0;
        const files = fflate.unzipSync(buf, {
            filter(file) {
                const name = file.name.replace(/\\/g, '/');
                if (name.endsWith('/') || /(^|\/)(__MACOSX|\.DS_Store)/.test(name)) return false;
                if (/(^|\/)quiz\.json$/i.test(name)) { hasJson = true; return false; }
                if (!/\.zip$/i.test(name)) return false;
                if (++count > MAX_PACK_QUIZZES) throw new Error(`Le pack contient trop de quiz (${MAX_PACK_QUIZZES} au plus).`);
                total += file.originalSize || 0;
                if (total > MAX_PACK_BYTES) throw new Error('Le pack est trop volumineux.');
                return true;
            }
        });
        if (hasJson) return null;
        const list = Object.keys(files).sort().map(name => ({ name: name.replace(/\\/g, '/').split('/').pop(), bytes: files[name] }));
        return list.length ? list : null;
    }

    // Écrit un pack : list [{ name, bytes, info }] → Uint8Array (les quiz + index.json, prêt pour le dossier quizzes/)
    function writeQuizPack(list) {
        requireZipLib();
        const entries = {};
        const index = [];
        const used = new Set();
        list.forEach((x, i) => {
            let name = String(x.name || `quiz-${i + 1}.quiz.zip`).replace(/[^\w .-]+/g, '-').replace(/^[^\w]+/, '') || `quiz-${i + 1}.quiz.zip`;
            if (!/\.zip$/i.test(name)) name += '.quiz.zip';
            let n = name, k = 2;
            while (used.has(n.toLowerCase())) n = name.replace(/(\.quiz)?\.zip$/i, `-${k++}$&`);
            used.add(n.toLowerCase());
            entries[n] = [x.bytes, { level: 0 }];
            index.push(Object.assign({}, x.info || {}, { file: n }));
        });
        entries['index.json'] = [fflate.strToU8(JSON.stringify(index, null, 2)), { level: 6 }];
        return fflate.zipSync(entries, { mtime: new Date() });
    }

    // ------------------------------------------------------------- images (navigateur)
    function loadBitmap(blob) {
        // createImageBitmap ne sait pas décoder les SVG : on passe alors par <img>
        if (window.createImageBitmap && blob.type !== 'image/svg+xml') return createImageBitmap(blob);
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(blob);
            const img = new Image();
            img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
            img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Image illisible.')); };
            img.src = url;
        });
    }

    function canvasToBlob(canvas, type, quality) {
        return new Promise(resolve => canvas.toBlob(resolve, type, quality));
    }

    async function encode(bitmap, maxSide, quality) {
        const w0 = bitmap.width, h0 = bitmap.height;
        const scale = Math.min(1, maxSide / Math.max(w0, h0));
        const w = Math.max(1, Math.round(w0 * scale)), h = Math.max(1, Math.round(h0 * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, w, h);
        let blob = await canvasToBlob(canvas, 'image/webp', quality);
        let ext = 'webp';
        if (!blob || blob.type !== 'image/webp') {
            blob = await canvasToBlob(canvas, 'image/jpeg', quality);
            ext = 'jpg';
        }
        return { blob, ext, width: w, height: h };
    }

    // Prépare une image importée : redimensionnée à 1920 px max et compressée.
    // Les SVG et GIF (animés) sont gardés tels quels.
    async function prepareImage(file) {
        const ext = extOf(file.name || '') || ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg' }[file.type] || '');
        if (!IMAGE_TYPES[ext]) throw new Error('Format d\'image non pris en charge (PNG, JPG, WebP, GIF, SVG, AVIF).');
        if (file.size > 40 * 1024 * 1024) throw new Error('Image trop lourde (40 Mo maximum).');
        const typed = new Blob([file], { type: IMAGE_TYPES[ext] });
        const bitmap = await loadBitmap(typed);
        const size = { width: bitmap.width, height: bitmap.height };
        if (ext === 'svg' || ext === 'gif') {
            if (bitmap.close) bitmap.close();
            return { blob: typed, ext, ...size };
        }
        const res = await encode(bitmap, 1920, 0.85);
        if (bitmap.close) bitmap.close();
        // Si l'original est déjà petit et plus léger, on le garde
        if (Math.max(size.width, size.height) <= 1920 && typed.size <= res.blob.size && ext !== 'avif') {
            return { blob: typed, ext, ...size };
        }
        return res;
    }

    // Version allégée pour les téléphones (variante épingle)
    async function makePhoneImage(blob, qualityKey) {
        const preset = PHONE_QUALITY[qualityKey] || PHONE_QUALITY.tiny;
        const bitmap = await loadBitmap(blob);
        const res = await encode(bitmap, preset.maxSide, preset.quality);
        if (bitmap.close) bitmap.close();
        return res;
    }

    function formatBytes(n) {
        if (n < 1024) return n + ' o';
        if (n < 1024 * 1024) return Math.round(n / 1024) + ' Ko';
        return (n / 1024 / 1024).toFixed(1).replace('.', ',') + ' Mo';
    }

    window.QuizFormat = {
        statKey, WHEEL_EVENTS, WHEEL_EFFECTS, WHEEL_TARGETS, WHEEL_ONE, WHEEL_SWAP, WHEEL_MAX, normalizeWheelEvent, defaultWheel, wheelEventsOf, wheelEventDesc, wheelSvg, FORMAT, VERSION, POINT_SCALE, SCORING_MODES, SCORING_TOTAL, PARTIAL_ROUND_MAX_SHARE, TYPES, TYPE_KEYS, MIX_TYPES, DIFFICULTY_LABELS, ORDER_MODES, GRID_FIRST, PHONE_QUALITY, IMAGE_TYPES, MEDIA_TYPES, REVEAL_MODES, QUESTION_SPECIALS, DUEL_MODES, QUIZ_JOKERS,
        uid, clone, extOf, cleanPath, cleanMediaPath, isMediaPath,
        normalizeAnswer, textAnswerMatches, sequenceScore, gridQuestions, gridColumn,
        newQuiz, newRound, newTheme, newQuestion,
        normalizeQuiz, normalizeRound, normalizeQuestion,
        forEachQuestion, roundQuestions, countQuestions, collectImagePaths,
        questionPoints, scaledPoints, estimateLogScore, roundMaxPoints, scoringPlan, playedCount, drawQuestions, diffQuotas, diffCounts, drawDifficulty, isMultiChoice, multiChoiceScore, orderQuestions, choiceOrder, pinScore, skyScore, skyDistance, traceScore, newSite, normalizeSite, SKY_VIEWS, SKY_SHOW, SKY_MAGS, SKY_BODIES, GEO_MAP_KEYS,
        questionType, subRound, effectiveRound,
        escapeHtml, formatText, plainText, hasMarkup, answerText, formatNumber, formatBytes,
        validateQuiz, validateQuestion,
        fromQuestionBank,
        readQuizZip, writeQuizZip, quizInfo, mergeQuizzes, readQuizPack, writeQuizPack,
        prepareImage, makePhoneImage
    };
})();
