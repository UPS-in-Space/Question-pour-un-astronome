// js/settings-ui.js : liste des paramètres et panneau d'affichage, communs à l'écran de jeu et à la télécommande.
// ---------------------------------------------------------------------------
// Pas de champ à taper : boutons − / + (maintenir pour aller vite), interrupteurs et choix à
// boutons. Les valeurs restent toujours dans leurs limites, et les réglages qui fixent la
// partie (nombre de questions) sont verrouillés une fois la partie lancée.
// ---------------------------------------------------------------------------
'use strict';

const SETTINGS_SCHEMA = [
    {
        id: 'game', title: 'Nombre de questions', short: 'Questions', baseOnly: true, lockedInGame: true,
        note: 'Quiz de base uniquement (un quiz personnalisé a ses propres questions). Fixé au lancement de la partie.',
        items: [
            { key: 'p1', label: 'Qualifications', type: 'stepper', min: 1, max: 100, def: 15, unit: 'questions' },
            { key: 'p2', label: 'À la carte, par thème', type: 'stepper', min: 1, max: 100, def: 5, unit: 'questions' },
            { key: 'p2max', label: 'À la carte, au total', type: 'stepper', min: 1, max: 300, def: 30, step: 5, unit: 'questions',
              hint: "Avec beaucoup d'équipes, chaque thème a moins de questions pour garder une partie courte." },
            { key: 'p3', label: 'Jeu décisif', type: 'stepper', min: 1, max: 100, def: 5, unit: 'questions' },
            { key: 'baseScoring', label: 'Barème', type: 'choice', def: 0, options: [[0, 'Points des questions'], [1, 'Sur 1000 (30 / 40 / 30 %)']],
              hint: "Sur 1000 : les qualifications comptent pour 30 % de la partie, À la carte 40 %, le jeu décisif 30 %, quel que soit le nombre de questions." }
        ]
    },
    {
        id: 'time', title: 'Temps', note: "S'applique à partir de la question suivante.",
        items: [
            { key: 'timer', label: 'Pour buzzer', type: 'stepper', min: 0, max: 120, def: 20, step: 5, unit: 's', zero: 'Sans minuteur' },
            { key: 'stealTimer', label: 'Pour voler (À la carte)', type: 'stepper', min: 0, max: 120, def: 10, step: 5, unit: 's', zero: 'Sans minuteur' },
            { key: 'answerTime', label: 'Pour répondre après un buzz', type: 'stepper', min: 3, max: 30, def: 5, unit: 's' }
        ]
    },
    {
        id: 'buzz', title: 'Règles du buzzer', short: 'Règles',
        items: [
            { key: 'falseStart', label: 'Faux départ', type: 'choice', def: 3, options: [[0, 'Désactivé'], [1, 'Doux'], [2, 'Strict'], [3, 'Verrouillé']],
              hint: "Les buzzers s'ouvrent après le temps de lecture de la question. Doux : buzzer trop tôt = 2 s de pénalité. Strict : buzzer trop tôt = bloqué pour la question. Verrouillé : le bouton ne réagit pas pendant la lecture, sans pénalité." },
            { key: 'negative', label: 'Mauvaise réponse au buzzer', type: 'choice', def: 0, options: [[0, 'Sans pénalité'], [1, '−10 points'], [2, '− les points']],
              hint: "Points retirés à l'équipe qui se trompe (pas au départage), sans jamais descendre sous 0. Un quiz personnalisé peut le régler manche par manche." },
            { key: 'kids', label: 'Version enfants', type: 'toggle', def: 0,
              hint: 'Minuteurs 50 % plus longs, jamais de points négatifs, textes plus gros sur les téléphones.' },
            { key: 'noRepeat', label: 'Éviter les questions déjà jouées', type: 'toggle', def: 1,
              hint: "Avec le même public : les questions déjà posées sur cet ordinateur sont tirées en dernier (Historique › « Nouveau public » pour repartir de zéro)." }
        ]
    },
    {
        id: 'jokers', title: 'Jokers', short: 'Jokers',
        note: "Nombre par équipe, utilisés depuis le téléphone. Un quiz personnalisé peut les prévoir (éditeur) ; le réglage fait ici l'emporte.",
        items: [
            { key: 'jokerFifty', label: 'Joker 50/50', type: 'stepper', min: 0, max: 3, def: 0, unit: '/ équipe', zero: 'Aucun',
              hint: "Sur un QCM, depuis le téléphone : il ne reste que deux propositions dont la bonne." },
            { key: 'jokerSecond', label: 'Joker deuxième chance', type: 'stepper', min: 0, max: 3, def: 0, unit: '/ équipe', zero: 'Aucun',
              hint: "Après une erreur au buzzer, depuis le téléphone : l'équipe peut buzzer de nouveau sur la même question." },
            { key: 'jokerTime', label: 'Joker temps (+10 s)', type: 'stepper', min: 0, max: 3, def: 0, unit: '/ équipe', zero: 'Aucun',
              hint: "Question où chacun répond sur son téléphone : 10 secondes de plus pour cette équipe." },
            { key: 'jokerHint', label: 'Joker indice', type: 'stepper', min: 0, max: 3, def: 0, unit: '/ équipe', zero: 'Aucun',
              hint: "Affiche sur le téléphone l'indice prévu dans le quiz (éditeur), contre 10 points." },
            { key: 'jokerSteal', label: 'Joker vol', type: 'stepper', min: 0, max: 3, def: 0, unit: '/ équipe', zero: 'Aucun',
              hint: "Après l'erreur d'une autre équipe au buzzer : l'équipe prend la main sans attendre de buzzer." },
            { key: 'stealWait', label: 'Temps réservé au vol', type: 'stepper', min: 0, max: 10, def: 2, unit: 's', zero: 'Aucun',
              hint: "Après une erreur, les buzzers restent fermés ce temps-là : seules les équipes qui ont un joker vol peuvent prendre la main. Seulement si une équipe en a un." },
            { key: 'jokerShield', label: 'Joker bouclier', type: 'stepper', min: 0, max: 3, def: 0, unit: '/ équipe', zero: 'Aucun',
              hint: "Juste après une erreur qui coûte des points : l'équipe les récupère." }
        ]
    },
    {
        id: 'specials', title: 'Spéciaux', short: 'Spéciaux',
        note: "Déclenchés par l'animateur (touches, télécommande › ✦ Spéciaux) ou prévus dans le quiz. Désactivé ici : ignoré.",
        items: [
            { key: 'specialBonus', label: 'Question bonus ×2', type: 'toggle', def: 1,
              hint: "L'animateur double les points d'une question (touche B, télécommande › Spéciaux)." },
            { key: 'specialBets', label: 'Paris', type: 'toggle', def: 1,
              hint: "Les équipes misent une partie de leurs points sur une question (touche J, télécommande › Spéciaux)." },
            { key: 'specialDuel', label: 'Duel', type: 'toggle', def: 1,
              hint: "Seules deux équipes jouent, les autres regardent (touche D, télécommande › Spéciaux)." },
            { key: 'specialAllin', label: 'Tout ou rien ×3', type: 'toggle', def: 1,
              hint: "Points triplés, mais une erreur coûte autant (touche X, télécommande › Spéciaux, ou prévu dans le quiz)." },
            { key: 'specialSudden', label: 'Mort subite', type: 'toggle', def: 1,
              hint: "Manche prévue dans le quiz : une erreur et l'équipe ne joue plus jusqu'à la fin de la manche." },
            { key: 'specialCatchup', label: 'Rattrapage', type: 'toggle', def: 1,
              hint: "Manche prévue dans le quiz : seule la moitié la moins bien classée joue." },
            { key: 'finalBet', label: 'Grand pari final', type: 'toggle', def: 0,
              hint: "Les paris s'ouvrent tout seuls sur la dernière question de la partie." },
            { key: 'streak', label: 'Série en feu', type: 'toggle', def: 1,
              hint: "3 bonnes réponses d'affilée : l'équipe est « en feu » 🔥 (flamme sur le tableau des scores et le téléphone). Une erreur éteint la série." },
            { key: 'streakBonus', label: 'Bonus de série', type: 'choice', def: 5, dependsOn: 'streak',
              options: [[0, 'Aucun'], [5, '+5'], [10, '+10']],
              hint: "Points en plus à chaque bonne réponse tant que l'équipe est en feu (à l'échelle de la manche)." },
            { key: 'survival', label: 'Mode survie', type: 'toggle', def: 0,
              hint: "Chaque équipe a des vies ❤ pour toute la partie : une erreur (ou pas de réponse sur le téléphone) coûte une vie. À 0, l'équipe ne joue plus. La dernière équipe en lice gagne." },
            { key: 'survivalLives', label: 'Vies par équipe', type: 'choice', def: 3, dependsOn: 'survival',
              options: [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']],
              hint: "La télécommande peut rendre ou retirer une vie en cours de partie." },
            { key: 'wheel', label: 'Roue des événements', type: 'toggle', def: 1,
              hint: "Entre deux manches : une roue tirée au sort (points doublés, pluie de points, impôt sur le leader…). Lancée par la télécommande, ou prévue dans le quiz." }
        ]
    },
    {
        id: 'ambiance', title: 'Ambiance',
        items: [
            { key: 'sound', label: 'Effets sonores', type: 'toggle', def: 1, hint: "Sur l'écran de jeu. Touche M : couper / remettre le son." },
            { key: 'volume', label: 'Volume', type: 'stepper', min: 10, max: 100, def: 70, step: 10, unit: '%', dependsOn: 'sound' },
            { key: 'reactions', label: 'Réactions des joueurs', type: 'toggle', def: 1,
              hint: "Les téléphones peuvent envoyer des emojis qui s'affichent un instant sur l'écran. Grande animation quand un emoji arrive en rafale : Paramètres › Animations." },
            { key: 'reactionDelay', label: 'Délai entre deux réactions', type: 'choice', def: 0, dependsOn: 'reactions',
              options: [[0, 'Aucun'], [500, '0,5 s'], [1000, '1 s'], [2000, '2 s'], [5000, '5 s']],
              hint: "Par équipe. Aucun : rafales permises. Plus court = plus d'ambiance, plus long = écran plus calme." },
            { key: 'music', label: "Musique d'ambiance", type: 'stepper', min: 0, max: 100, def: 0, step: 10, unit: '%', zero: 'Coupée',
              hint: "Pendant l'inscription, les règles, la pause et entre les manches (générée par l'ordinateur, aucun fichier)." }
        ]
    },
    {
        id: 'public', title: 'Public', short: 'Public',
        note: "Les spectateurs sans équipe ouvrent la page des téléphones et choisissent « Je suis dans le public ».",
        items: [
            { key: 'publicVote', label: 'Vote du public', type: 'toggle', def: 1,
              hint: "Le public répond à chaque question sur son téléphone (QCM, vrai/faux ; au buzzer, 4 propositions dont la bonne réponse). À la révélation, l'écran montre le sondage du public. Chaque spectateur suit ses bonnes réponses et sa place dans le public." },
            { key: 'publicBuzzMode', label: 'Questions au buzzer : le public vote', type: 'choice', def: 1, dependsOn: 'publicVote',
              options: [[1, 'Pour la réponse'], [0, "Pour l'équipe qui trouvera"]],
              hint: "« Pour la réponse » : 4 propositions (la bonne et 3 réponses d'autres questions du quiz), votes clos au premier buzz. Si un joueur pouvait regarder le téléphone d'un spectateur, préférez « Pour l'équipe »." },
            { key: 'publicQuestions', label: 'Questions du public', type: 'toggle', def: 1,
              hint: "Le public propose des questions (avec la réponse). Rien ne s'affiche sans l'animateur : la télécommande les montre, à afficher à l'écran (pendant la pause, par exemple) ou à rejeter." }
        ]
    },
    {
        id: 'anim', title: 'Animations', short: 'Animations', foldLabel: 'Choisir une par une',
        note: "Gardé sur cet ordinateur d'une partie à l'autre. Un ordinateur lent ou un vidéoprojecteur qui saccade : tout couper.",
        items: [
            { key: 'animAll', label: 'Animations', type: 'toggle', def: 1,
              hint: "Tout couper d'un coup (ordinateur lent, personnes sensibles aux mouvements). Les réglages un par un sont gardés." },
            { key: 'animScreens', label: 'Apparition des écrans', type: 'toggle', def: 1, inFold: true, dependsOn: 'animAll',
              hint: "Chaque écran arrive en douceur, élément par élément." },
            { key: 'animReveal', label: 'Révélation de la réponse', type: 'toggle', def: 1, inFold: true, dependsOn: 'animAll',
              hint: "La bonne réponse sort du flou, avec un reflet de lumière." },
            { key: 'animBuzz', label: 'Buzz et bonne réponse', type: 'toggle', def: 1, inFold: true, dependsOn: 'animAll',
              hint: "Onde de choc quand une équipe buzze, éclat sur une bonne réponse, annonce de l'équipe qui choisit." },
            { key: 'animVerdict', label: 'Bonne ou mauvaise réponse', type: 'toggle', def: 1, inFold: true, dependsOn: 'animAll',
              hint: "La fenêtre du buzz s'illumine en vert (bonne réponse) ou en rouge (mauvaise réponse) avant de disparaître." },
            { key: 'animScores', label: 'Scores', type: 'toggle', def: 1, inFold: true, dependsOn: 'animAll',
              hint: "Points qui montent ou descendent, équipes qui changent de place dans le classement." },
            { key: 'animTimer', label: 'Fin du minuteur', type: 'toggle', def: 1, inFold: true, dependsOn: 'animAll',
              hint: "Les 5 dernières secondes battent comme un cœur." },
            { key: 'animStreak', label: 'Série en feu', type: 'toggle', def: 1, inFold: true, dependsOn: 'animAll',
              hint: "La flamme s'allume sur le badge de l'équipe quand elle enchaîne les bonnes réponses, fumée quand la série s'éteint." },
            { key: 'animDuel', label: 'Vainqueur du duel', type: 'toggle', def: 1, inFold: true, dependsOn: 'animAll',
              hint: "À la fin d'un duel : les deux équipes face à face, puis le vainqueur et ses points." },
            { key: 'animBursts', label: 'Rafales de réactions', type: 'toggle', def: 1, inFold: true, dependsOn: 'animAll',
              hint: "Quand les téléphones envoient le même emoji en rafale : grande animation propre à l'emoji (🔥 flammes, 🚀 fusée, ❤️ cœurs, 👏 ovation…)." },
            { key: 'animPodium', label: 'Podium et confettis', type: 'toggle', def: 1, inFold: true, dependsOn: 'animAll',
              hint: "Marches du podium qui montent, confettis pour les gagnants." },
            { key: 'animDecor', label: 'Décor animé', type: 'toggle', def: 1, inFold: true, dependsOn: 'animAll',
              hint: "Étoiles qui scintillent, logo qui flotte, étoile filante de temps en temps entre les questions." }
        ]
    },
    {
        id: 'stand', title: 'Mode stand', short: 'Stand',
        items: [
            { key: 'stand', label: 'Partie automatique', type: 'toggle', def: 0, confirm: true,
              hint: "Sans animateur (stand, exposition) : tout s'enchaîne seul et la partie recommence à la fin. Seules les questions auxquelles on répond sur le téléphone donnent des points." },
            { key: 'screensaver', label: 'Écran de veille', type: 'toggle', def: 0,
              hint: "Après 3 minutes sans activité à l'accueil ou à l'inscription : images du ciel et « Scannez pour jouer »." }
        ]
    }
];

const SETTINGS_ITEMS = SETTINGS_SCHEMA.flatMap(s => s.items.map(it => Object.assign({ section: s }, it)));
const SETTING_KEYS = SETTINGS_ITEMS.map(it => it.key);

function settingDefaults() {
    const out = {};
    SETTINGS_ITEMS.forEach(it => { out[it.key] = it.def; });
    return out;
}

// Valeur ramenée dans ses limites (undefined si illisible)
function cleanSetting(key, value) {
    const it = SETTINGS_ITEMS.find(i => i.key === key);
    if (!it) return undefined;
    const n = typeof value === 'boolean' ? (value ? 1 : 0) : parseInt(value, 10);
    if (!Number.isFinite(n)) return undefined;
    if (it.type === 'toggle') return n ? 1 : 0;
    if (it.type === 'choice') return it.options.some(o => o[0] === n) ? n : undefined;
    return Math.min(it.max, Math.max(it.min, n));
}

function settingValueText(it, v) {
    if (it.type === 'stepper') return v === 0 && it.zero ? it.zero : v + (it.unit ? ' ' + it.unit : '');
    if (it.type === 'choice') { const o = it.options.find(x => x[0] === v); return o ? o[1] : ''; }
    return v ? 'Activé' : 'Désactivé';
}

// ---------------------------------------------------------------------------
// Panneau
// opts : { values, onChange(key, value), isLocked(section) → bool, isHidden(section) → bool, footer: Node,
//          nav: élément qui reçoit la barre des sections (sinon en haut du panneau) }
// Chaque ligne : nom et commande côte à côte, l'explication dessous sur toute la largeur. Sur un panneau étroit
// (téléphone), les choix passent sur leur propre ligne et les explications se replient derrière « i ».
// ---------------------------------------------------------------------------
function renderSettingsPanel(container, opts) {
    const values = Object.assign(settingDefaults(), opts.values || {});
    const openHints = new Set([...container.querySelectorAll('.set-row.show-hint')].map(r => r.dataset.key));
    const openFolds = new Set([...container.querySelectorAll('details.set-fold[open]')].map(d => d.dataset.section));
    container.innerHTML = '';
    container.classList.add('settings-panel');

    const el = (tag, cls, text) => {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text != null) e.textContent = text;
        return e;
    };

    // Barre des sections : un appui fait défiler jusqu'à la section
    const nav = el('nav', 'set-nav');
    nav.setAttribute('aria-label', 'Sections des paramètres');
    const sections = SETTINGS_SCHEMA.filter(s => !(opts.isHidden && opts.isHidden(s)));
    sections.forEach(section => {
        const b = el('button', 'set-nav-btn', section.short || section.title);
        b.type = 'button';
        b.dataset.target = section.id;
        b.addEventListener('click', () => {
            const box = container.querySelector(`.set-section[data-section="${section.id}"]`);
            if (box) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
            nav.querySelectorAll('.set-nav-btn').forEach(x => x.classList.toggle('active', x === b));
        });
        nav.append(b);
    });
    if (opts.nav) { opts.nav.innerHTML = ''; opts.nav.append(nav); }
    else container.append(nav);

    sections.forEach(section => {
        const locked = !!(opts.isLocked && opts.isLocked(section));
        const box = el('section', 'set-section' + (locked ? ' locked' : ''));
        box.dataset.section = section.id;
        const head = el('div', 'set-head');
        head.append(el('h3', null, section.title));
        if (locked) head.append(el('span', 'set-lock', '🔒 Partie lancée'));
        box.append(head);

        // Réglages repliés (« Choisir une par une ») : un bloc dépliable sous les réglages principaux
        let fold = null;
        const foldBox = () => {
            if (fold) return fold;
            fold = el('details', 'set-fold');
            fold.dataset.section = section.id;
            if (openFolds.has(section.id)) fold.open = true;
            const sum = el('summary', 'set-fold-sum');
            sum.append(el('span', null, section.foldLabel || 'Plus de réglages'), el('span', 'set-fold-count', String(section.items.filter(i => i.inFold).length)));
            fold.append(sum);
            box.append(fold);
            return fold;
        };

        section.items.forEach(it => {
            const v = values[it.key];
            const off = it.dependsOn && !values[it.dependsOn];
            const row = el('div', 'set-row type-' + it.type + (off ? ' dim' : '') + (openHints.has(it.key) ? ' show-hint' : ''));
            row.dataset.key = it.key;
            const label = el('div', 'set-label');
            label.append(el('span', 'set-name', it.label));
            let hint = null;
            if (it.hint) {
                // « i » : montre ou cache l'explication (visible seulement quand le panneau est étroit)
                const info = el('button', 'set-info', 'i');
                info.type = 'button';
                info.setAttribute('aria-label', 'Explication : ' + it.label);
                info.setAttribute('aria-expanded', openHints.has(it.key) ? 'true' : 'false');
                info.addEventListener('click', () => {
                    const on = row.classList.toggle('show-hint');
                    info.setAttribute('aria-expanded', on ? 'true' : 'false');
                });
                label.append(info);
                hint = el('p', 'set-hint', it.hint);
            }
            row.append(label);

            const disabled = locked || off;
            const change = (nv) => {
                const c = cleanSetting(it.key, nv);
                if (c === undefined || c === values[it.key]) return;
                values[it.key] = c;
                opts.onChange(it.key, c);
            };

            if (it.type === 'stepper') {
                const ctl = el('div', 'stepper');
                const minus = el('button', 'step-btn', '−');
                const plus = el('button', 'step-btn', '+');
                const val = el('output', 'step-val', settingValueText(it, v));
                [minus, plus].forEach(b => { b.type = 'button'; b.disabled = disabled; });
                minus.setAttribute('aria-label', it.label + ' : moins');
                plus.setAttribute('aria-label', it.label + ' : plus');
                minus.disabled = disabled || v <= it.min;
                plus.disabled = disabled || v >= it.max;
                const step = it.step || 1;
                const bump = dir => {
                    const cur = values[it.key];
                    // Avec un pas de 5 : 1 → 5 → 10 (on retombe sur les multiples)
                    let next = dir > 0 ? Math.floor(cur / step) * step + step : Math.ceil(cur / step) * step - step;
                    next = Math.min(it.max, Math.max(it.min, next));
                    if (next === cur) return false;
                    values[it.key] = next;
                    val.textContent = settingValueText(it, next);
                    minus.disabled = next <= it.min;
                    plus.disabled = next >= it.max;
                    return true;
                };
                // Appui maintenu : répétition, puis une seule mise à jour au relâchement
                [[minus, -1], [plus, 1]].forEach(([b, dir]) => {
                    let timer = null, delay = 0, moved = false;
                    const stop = () => {
                        if (timer === null && !moved) return;
                        clearTimeout(timer); timer = null;
                        if (moved) { moved = false; opts.onChange(it.key, values[it.key]); }
                    };
                    const tick = () => { if (bump(dir)) moved = true; else { stop(); return; } delay = Math.max(60, delay * 0.8); timer = setTimeout(tick, delay); };
                    b.addEventListener('pointerdown', e => {
                        if (b.disabled) return;
                        e.preventDefault();
                        if (b.setPointerCapture) try { b.setPointerCapture(e.pointerId); } catch (x) { }
                        delay = 450;
                        if (bump(dir)) moved = true;
                        timer = setTimeout(tick, delay);
                    });
                    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => b.addEventListener(t, stop));
                    // Clavier (Entrée / Espace)
                    b.addEventListener('click', e => { if (e.detail === 0 && bump(dir)) opts.onChange(it.key, values[it.key]); });
                });
                ctl.append(minus, val, plus);
                row.append(ctl);
            } else if (it.type === 'choice') {
                const seg = el('div', 'segmented');
                seg.setAttribute('role', 'radiogroup');
                seg.setAttribute('aria-label', it.label);
                it.options.forEach(([ov, ol]) => {
                    const b = el('button', 'seg-btn' + (ov === v ? ' active' : ''), ol);
                    b.type = 'button';
                    b.disabled = disabled;
                    b.setAttribute('role', 'radio');
                    b.setAttribute('aria-checked', ov === v ? 'true' : 'false');
                    b.addEventListener('click', () => {
                        change(ov);
                        seg.querySelectorAll('.seg-btn').forEach(x => {
                            const on = x === b;
                            x.classList.toggle('active', on);
                            x.setAttribute('aria-checked', on ? 'true' : 'false');
                        });
                    });
                    seg.append(b);
                });
                row.append(seg);
            } else if (it.type === 'toggle') {
                const sw = el('button', 'switch' + (v ? ' on' : ''));
                sw.type = 'button';
                sw.disabled = disabled;
                sw.setAttribute('role', 'switch');
                sw.setAttribute('aria-checked', v ? 'true' : 'false');
                sw.setAttribute('aria-label', it.label);
                sw.append(el('span', 'switch-knob'));
                const txt = el('span', 'switch-text', v ? 'Oui' : 'Non');
                sw.append(txt);
                let armed = 0;
                sw.addEventListener('click', () => {
                    const nv = values[it.key] ? 0 : 1;
                    // Réglage important : il faut confirmer par un 2e appui dans les 4 s
                    if (it.confirm && nv && Date.now() - armed > 4000) {
                        armed = Date.now();
                        txt.textContent = 'Confirmer ?';
                        sw.classList.add('arming');
                        setTimeout(() => { if (Date.now() - armed >= 3900) { sw.classList.remove('arming'); txt.textContent = values[it.key] ? 'Oui' : 'Non'; } }, 4000);
                        return;
                    }
                    armed = 0;
                    sw.classList.remove('arming');
                    change(nv);
                    sw.classList.toggle('on', !!nv);
                    sw.setAttribute('aria-checked', nv ? 'true' : 'false');
                    txt.textContent = nv ? 'Oui' : 'Non';
                    // Les réglages qui en dépendent (ex. volume) s'activent / se grisent
                    container.querySelectorAll('.set-row').forEach(r => {
                        const dep = SETTINGS_ITEMS.find(x => x.key === r.dataset.key);
                        if (dep && dep.dependsOn === it.key) {
                            r.classList.toggle('dim', !nv);
                            r.querySelectorAll('button').forEach(btn => { btn.disabled = !nv; });
                            if (nv && dep.type === 'stepper') {
                                const [mi, , pl] = r.querySelectorAll('.step-btn, .step-val');
                                if (mi) mi.disabled = values[dep.key] <= dep.min;
                                if (pl) pl.disabled = values[dep.key] >= dep.max;
                            }
                        }
                    });
                });
                row.append(sw);
            }
            if (hint) row.append(hint);
            (it.inFold ? foldBox() : box).append(row);
        });
        if (section.note) box.append(el('p', 'set-note', section.note));
        container.append(box);
    });
    if (opts.footer) container.append(opts.footer);
}

// Zone de danger (bas des paramètres) : actions qui interrompent la partie, deux appuis chacune
// actions : [[libellé, fonction], …]
function dangerZone(actions, note) {
    const box = document.createElement('section');
    box.className = 'set-danger';
    const h = document.createElement('h3');
    h.textContent = '⚠ Zone de danger';
    box.append(h);
    if (note) { const p = document.createElement('p'); p.className = 'set-note'; p.textContent = note; box.append(p); }
    const row = document.createElement('div');
    row.className = 'set-danger-actions';
    actions.forEach(([label, fn]) => row.append(makeConfirmButton(label, 'Appuyer encore pour confirmer', fn, 'btn btn-danger btn-block')));
    box.append(row);
    return box;
}

// Bouton « Réinitialiser » : 2 appuis dans les 4 s
function makeConfirmButton(label, confirmLabel, onConfirm, cls = 'btn btn-ghost') {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = label;
    let armed = 0;
    b.addEventListener('click', () => {
        if (Date.now() - armed < 4000) {
            armed = 0;
            b.textContent = label;
            b.classList.remove('arming');
            onConfirm();
            return;
        }
        armed = Date.now();
        b.textContent = confirmLabel;
        b.classList.add('arming');
        setTimeout(() => { if (armed && Date.now() - armed >= 3900) { armed = 0; b.textContent = label; b.classList.remove('arming'); } }, 4000);
    });
    return b;
}
