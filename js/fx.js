// js/fx.js : animations de l'écran de jeu (Paramètres › Animations : tout couper, ou une par une)
// ---------------------------------------------------------------------------
// - Classes sur <body> : « no-anim » (tout coupé) et « no-animXxx » (une animation coupée), lues par le CSS ;
// - apparition des écrans élément par élément ;
// - vainqueur du duel (les deux équipes face à face, puis le gagnant) ;
// - rafales de réactions : quand le même emoji arrive en rafale, une grande animation propre à l'emoji ;
// - étoile filante de temps en temps entre les questions.
// Tout est décoratif : rien ici ne change le déroulement de la partie.
// ---------------------------------------------------------------------------
'use strict';

const ANIM_KEYS = SETTING_KEYS.filter(k => /^anim[A-Z]/.test(k) && k !== 'animAll');

// Une animation est-elle active ? (« animAll » coupe tout)
function animOn(key) {
    const s = readSettings();
    if (!s.animAll) return false;
    return key === 'animAll' || !!s[key];
}

function applyAnimClasses() {
    const s = readSettings();
    const b = document.body;
    b.classList.toggle('no-anim', !s.animAll);
    ANIM_KEYS.forEach(k => b.classList.toggle('no-' + k, !s.animAll || !s[k]));
}
gameHooks.after('onExtrasSettingsChanged', applyAnimClasses);
applyAnimClasses();

// Calque des effets (au-dessus du jeu, ne capte aucun clic)
function fxLayer() {
    let l = document.getElementById('fx-layer');
    if (!l) {
        l = document.createElement('div');
        l.id = 'fx-layer';
        l.className = 'fx-layer';
        l.setAttribute('aria-hidden', 'true');
        document.body.appendChild(l);
    }
    return l;
}
function fxSpan(cls, text, vars, life) {
    const e = document.createElement('span');
    e.className = cls;
    if (text) e.textContent = text;
    Object.entries(vars || {}).forEach(([k, v]) => e.style.setProperty('--' + k, v));
    fxLayer().appendChild(e);
    setTimeout(() => e.remove(), life);
    return e;
}
const rand = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------------------
// APPARITION DES ÉCRANS : les blocs de l'écran arrivent l'un après l'autre
// ---------------------------------------------------------------------------
const FX_LISTS = '.category-grid, .leaderboard-list, .rules-grid, .rule-list, .team-list, .sim-choices, .pv-choices, .stats-grid, .climb';
gameHooks.after('afterRenderView', function () {
    const root = mainContent.querySelector('.animate-enter');
    if (!root) return;
    [...root.children].slice(0, 10).forEach((c, i) => c.style.setProperty('--fx-i', i));
    root.querySelectorAll(FX_LISTS).forEach(list => {
        list.classList.add('fx-list');
        [...list.children].slice(0, 16).forEach((c, i) => c.style.setProperty('--fx-j', i));
    });
});

// ---------------------------------------------------------------------------
// VAINQUEUR DU DUEL
// ---------------------------------------------------------------------------
let duelStart = null;   // { teams: [a, b], scores: [sa, sb] } au début du duel
gameHooks.after('startDuel', function (a, b) {
    if (duel && duel[0] === a && duel[1] === b) duelStart = { teams: [a, b], scores: [getTeam(a).score, getTeam(b).score] };
});
// stopDuel(true) : fin silencieuse (partie abandonnée, reprise)
gameHooks.before('stopDuel', function (silent) {
    const st = duelStart;
    duelStart = null;
    if (silent === true || !duel || !st) return;
    const t = st.teams.map(getTeam);
    if (!t[0] || !t[1]) return;
    const gains = [t[0].score - st.scores[0], t[1].score - st.scores[1]];
    setTimeout(() => showDuelResult(t, gains), 0);
});

function duelResultText(t, gains) {
    const sign = n => (n >= 0 ? '+' : '−') + Math.abs(n);
    if (gains[0] === gains[1]) return `⚔ Duel à égalité : ${t[0].name} et ${t[1].name} (${sign(gains[0])} chacun)`;
    const w = gains[0] > gains[1] ? 0 : 1;
    return `⚔ ${t[w].name} remporte le duel (${sign(gains[w])} contre ${sign(gains[1 - w])})`;
}

function showDuelResult(t, gains) {
    const text = duelResultText(t, gains);
    // Les téléphones l'apprennent aussi
    teams.forEach(team => sendToTeam(team.name, { type: 'note', text }));
    if (!animOn('animDuel')) { showToast(text); return; }
    document.querySelectorAll('.fx-duel').forEach(x => x.remove());
    const tie = gains[0] === gains[1];
    const w = tie ? -1 : gains[0] > gains[1] ? 0 : 1;
    const sign = n => (n >= 0 ? '+' : '−') + Math.abs(n) + ' pt' + (Math.abs(n) > 1 ? 's' : '');
    const card = i => `
        <div class="fx-duel-card ${i ? 'right' : 'left'} ${tie ? 'tie' : i === w ? 'win' : 'lose'}">
            ${i === w ? '<span class="fx-duel-crown">👑</span>' : ''}
            <span class="fx-duel-emoji">${t[i].emoji}</span>
            <b class="fx-duel-name">${escapeHtml(t[i].name)}</b>
            <span class="fx-duel-pts">${sign(gains[i])}</span>
        </div>`;
    const box = document.createElement('div');
    box.className = 'fx-duel';
    box.setAttribute('role', 'status');
    box.innerHTML = `
        <div class="fx-duel-stage">
            ${card(0)}
            <div class="fx-duel-vs"><span>⚔</span></div>
            ${card(1)}
        </div>
        <div class="fx-duel-title">
            <span class="eyebrow">Fin du duel</span>
            <h2>${tie ? 'Égalité parfaite !' : `${escapeHtml(t[w].name)} l'emporte !`}</h2>
        </div>`;
    box.addEventListener('click', () => box.remove());
    document.body.appendChild(box);
    Sfx.play('whoosh');
    setTimeout(() => {
        if (!box.isConnected) return;
        Sfx.play(tie ? 'reveal' : 'fanfare');
        if (!tie && typeof confetti === 'function' && animOn('animPodium')) {
            const r = box.querySelector('.fx-duel-card.win').getBoundingClientRect();
            confetti({ zIndex: 230, particleCount: 90, spread: 80, startVelocity: 38, origin: { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 3) / innerHeight }, colors: ['#FFDE3B', '#FAF0C9', '#FFFFFF'] });
        }
    }, 1500);
    setTimeout(() => { box.classList.add('out'); setTimeout(() => box.remove(), 500); }, 5600);
}

// ---------------------------------------------------------------------------
// RAFALES DE RÉACTIONS : le même emoji reçu en rafale déclenche une grande animation
// ---------------------------------------------------------------------------
const BURST_N = 7;              // Réactions identiques…
const BURST_WINDOW_MS = 3000;   // … en si peu de temps
const BURST_SAME_MS = 9000;     // Pas deux fois la même animation de suite
const BURST_ANY_MS = 2500;      // Ni deux animations collées
const burst = { log: {}, last: {}, lastAny: 0 };

gameHooks.after('onReaction', function (teamName, index) {
    const s = readSettings();
    const emoji = REACTION_EMOJIS[Number(index)];
    if (!emoji || !getTeam(teamName) || !s.reactions || standActive() || pauseState || !animOn('animBursts')) return;
    const now = Date.now();
    const log = (burst.log[emoji] = (burst.log[emoji] || []).filter(t => now - t < BURST_WINDOW_MS));
    log.push(now);
    if (log.length < BURST_N || now - (burst.last[emoji] || 0) < BURST_SAME_MS || now - burst.lastAny < BURST_ANY_MS) return;
    burst.last[emoji] = now;
    burst.lastAny = now;
    burst.log[emoji] = [];
    playBurst(emoji, log.length);
});

const BURST_KIND = {
    '🔥': 'flames', '💥': 'boom', '🤯': 'boom', '😱': 'boom', '😮': 'boom', '👀': 'boom', '🧠': 'boom',
    '👏': 'wave', '🙌': 'wave', '👍': 'wave', '💪': 'wave', '🙏': 'wave', '💯': 'wave',
    '❤️': 'hearts', '😍': 'hearts',
    '😂': 'laugh', '🤣': 'laugh', '😅': 'laugh',
    '🎉': 'party', '🥳': 'party', '🏆': 'party', '🤩': 'party',
    '⭐': 'stars', '🌟': 'stars', '🌙': 'stars', '🔭': 'stars', '🪐': 'stars',
    '🚀': 'rocket', '🛸': 'ufo', '👽': 'ufo', '☄️': 'meteors',
    '😴': 'sleep', '😭': 'rain', '👎': 'rain', '😡': 'rain'
};

function playBurst(emoji, count) {
    const kind = BURST_KIND[emoji] || 'boom';
    (BURST_FX[kind] || BURST_FX.boom)(emoji);
    fxSpan('fx-burst-count', `${emoji} ×${count}`, {}, 2600);
    Sfx.play(kind === 'party' ? 'fanfare' : 'whoosh');
}

// Éclat de particules depuis un point (en % de l'écran)
function fxRadial(emoji, n, x, y, spread) {
    for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rand(-0.2, 0.2), d = rand(0.5, 1) * spread;
        fxSpan('fx-p fx-radial', emoji, { x: x + '%', y: y + '%', dx: Math.cos(a) * d + 'vmin', dy: Math.sin(a) * d + 'vmin', r: rand(-200, 200) + 'deg', s: rand(0.6, 1.4).toFixed(2), d: rand(0, 120) + 'ms' }, 1800);
    }
}
function fxGiant(emoji, cls = '') {
    fxSpan('fx-giant ' + cls, emoji, {}, 2200);
}
function fxGlow(color) {
    fxSpan('fx-glow', '', { c: color }, 2600);
}
function fxRise(emoji, n, opts = {}) {
    for (let i = 0; i < n; i++) {
        fxSpan('fx-p fx-rise', emoji, { x: rand(2, 98) + '%', sway: rand(-8, 8) + 'vw', s: rand(0.7, opts.big || 1.6).toFixed(2), d: rand(0, opts.spread || 900) + 'ms', t: rand(2.2, 3.4).toFixed(2) + 's' }, 4600);
    }
}
function fxFall(emoji, n) {
    for (let i = 0; i < n; i++) {
        fxSpan('fx-p fx-fall', emoji, { x: rand(2, 98) + '%', s: rand(0.6, 1.2).toFixed(2), d: rand(0, 1200) + 'ms', t: rand(1.6, 2.6).toFixed(2) + 's' }, 4200);
    }
}

const BURST_FX = {
    // Explosion : l'emoji géant et une onde de particules
    boom(e) { fxGiant(e); fxSpan('fx-ring', '', {}, 1400); fxRadial(e, 18, 50, 50, 45); },
    // Flammes qui montent du bas de l'écran
    flames(e) {
        fxGlow('rgba(255, 110, 20, 0.45)');
        for (let i = 0; i < 26; i++) fxSpan('fx-p fx-flame', e, { x: (i / 25) * 100 + '%', s: rand(1.2, 2.6).toFixed(2), d: rand(0, 500) + 'ms' }, 3200);
    },
    // Ovation : une vague d'applaudissements traverse le bas de l'écran
    wave(e) {
        for (let i = 0; i < 16; i++) fxSpan('fx-p fx-wave', e, { x: (i / 15) * 94 + 3 + '%', d: i * 70 + 'ms' }, 3000);
        fxGiant(e, 'small');
    },
    hearts(e) { fxGlow('rgba(255, 80, 140, 0.35)'); fxRise(e, 34); fxGiant(e, 'beat'); },
    // Fou rire : l'écran tremble, l'emoji rebondit
    laugh(e) {
        fxGiant(e, 'bounce');
        mainContent.classList.remove('fx-shake'); void mainContent.offsetWidth; mainContent.classList.add('fx-shake');
        setTimeout(() => mainContent.classList.remove('fx-shake'), 900);
        fxRise(e, 12, { big: 1.2 });
    },
    party(e) {
        fxGiant(e);
        if (typeof confetti === 'function') {
            let shapes;
            try { shapes = confetti.shapeFromText ? [confetti.shapeFromText({ text: e, scalar: 2.4 })] : undefined; } catch (x) { shapes = undefined; }
            const base = { particleCount: 60, spread: 70, startVelocity: 55, colors: ['#FAF0C9', '#FFDE3B', '#A6A9D1', '#FFFFFF'] };
            confetti(Object.assign({}, base, { angle: 60, origin: { x: 0, y: 0.8 } }));
            confetti(Object.assign({}, base, { angle: 120, origin: { x: 1, y: 0.8 } }));
            if (shapes) confetti({ particleCount: 24, spread: 120, startVelocity: 40, scalar: 2.4, shapes, origin: { x: 0.5, y: 0.55 } });
        } else fxRadial(e, 20, 50, 55, 50);
    },
    stars(e) {
        for (let i = 0; i < 30; i++) fxSpan('fx-p fx-twinkle', e, { x: rand(3, 97) + '%', y: rand(5, 90) + '%', s: rand(0.5, 1.4).toFixed(2), d: rand(0, 1400) + 'ms' }, 3200);
    },
    // Fusée qui traverse l'écran en laissant une traînée
    rocket(e) {
        fxSpan('fx-rocket', e, {}, 2600);
        for (let i = 0; i < 14; i++) fxSpan('fx-p fx-trail', '✨', { k: i / 13, d: i * 110 + 'ms' }, 2800);
    },
    ufo(e) {
        fxSpan('fx-ufo', e, {}, 4200);
        fxSpan('fx-beam', '', {}, 4200);
    },
    meteors(e) {
        for (let i = 0; i < 8; i++) fxSpan('fx-meteor', e, { x: rand(10, 110) + '%', d: i * 160 + rand(0, 100) + 'ms' }, 3000);
    },
    sleep(e) {
        fxSpan('fx-dim', '', {}, 3200);
        fxGiant(e, 'sleepy');
        for (let i = 0; i < 6; i++) fxSpan('fx-p fx-zzz', 'Z', { x: 52 + i * 2 + '%', d: i * 260 + 'ms', s: (0.8 + i * 0.2).toFixed(2) }, 3200);
    },
    rain(e) { fxSpan('fx-dim', '', {}, 2800); fxFall(e, 30); }
};

// ---------------------------------------------------------------------------
// ÉTOILE FILANTE de temps en temps (accueil, inscription, entre les manches, podium)
// ---------------------------------------------------------------------------
let nextShootingStar = Date.now() + rand(8000, 16000);
setInterval(() => {
    if (Date.now() < nextShootingStar) return;
    nextShootingStar = Date.now() + rand(14000, 30000);
    const busy = (typeof QUESTION_SCREENS !== 'undefined' && QUESTION_SCREENS.includes(currentScreen)) || currentPhase === 'sim';
    if (busy || document.hidden || !animOn('animDecor') || (typeof pauseState !== 'undefined' && pauseState)) return;
    fxSpan('fx-shoot', '', { x: rand(20, 90) + '%', y: rand(4, 40) + '%' }, 1800);
}, 1000);

// ---------------------------------------------------------------------------
// BONNE OU MAUVAISE RÉPONSE : la fenêtre du buzz s'illumine en vert ou en rouge, puis s'efface
// (une copie de la fenêtre : la vraie se ferme tout de suite, le jeu continue sans attendre)
// ---------------------------------------------------------------------------
function showBuzzVerdict(ok) {
    const pop = document.getElementById('buzz-popup');
    if (!pop || pop.style.display === 'none' || !animOn('animVerdict')) return;
    document.querySelectorAll('.fx-verdict').forEach(e => e.remove());
    const r = pop.getBoundingClientRect();
    if (!r.width) return;
    const ghost = pop.cloneNode(true);
    ghost.removeAttribute('id');
    ghost.removeAttribute('role');
    ghost.removeAttribute('aria-live');
    ghost.querySelectorAll('[id]').forEach(e => e.removeAttribute('id'));
    ghost.querySelectorAll('.buzz-actions, .buzz-timer, button').forEach(e => e.remove());
    const eyebrow = ghost.querySelector('.eyebrow');
    if (eyebrow) eyebrow.textContent = ok ? 'Bonne réponse !' : 'Mauvaise réponse';
    const mark = document.createElement('span');
    mark.className = 'fx-verdict-mark';
    mark.textContent = ok ? '✓' : '✗';
    ghost.insertBefore(mark, ghost.firstChild);
    ghost.className = 'buzz-popup fx-verdict ' + (ok ? 'ok' : 'ko');
    ghost.setAttribute('aria-hidden', 'true');
    Object.assign(ghost.style, { display: 'flex', left: r.left + r.width / 2 + 'px', top: r.top + 'px', bottom: 'auto', minWidth: r.width + 'px' });
    document.body.appendChild(ghost);
    // Lueur de la couleur sur le bord de l'écran
    fxSpan('fx-verdict-glow ' + (ok ? 'ok' : 'ko'), '', null, 1300);
    setTimeout(() => ghost.remove(), 1300);
}
gameHooks.before('resolveBuzz', function (isCorrect) {
    if (currentBuzzedTeam && getTeam(currentBuzzedTeam)) showBuzzVerdict(!!isCorrect);
});
