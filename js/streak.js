// js/streak.js : « Série en feu » (Paramètres › Spéciaux)
// ---------------------------------------------------------------------------
// - Série = bonnes réponses d'affilée d'une équipe (les questions où elle n'a pas joué ne comptent pas,
//   une erreur remet à zéro). Calculée à partir du récapitulatif (gameStats.recap), donc toujours juste,
//   même après une correction de l'animateur ou une reprise de partie.
// - À partir de 3 : l'équipe est « en feu ». Chaque bonne réponse en feu rapporte un bonus (+5 ou +10,
//   à l'échelle de la manche), enregistré par question dans gameStats.streak.bonus pour pouvoir le reprendre
//   si la réponse est corrigée.
// - Écran : la flamme s'allume sur le badge 🔥 n de l'équipe au passage en feu, flamme plus vive quand la série
//   grandit, fumée quand elle s'éteint. Téléphone : 🔥 n à côté du score.
// ---------------------------------------------------------------------------
'use strict';

const STREAK_FIRE = 3;

function streakState() {
    if (!gameStats.streak) gameStats.streak = { bonus: {}, seen: {} };
    return gameStats.streak;
}
function streakOn() { return !!readSettings().streak; }

// Série en cours après l'élément d'indice « upto » (inclus) de la liste ; toute la liste par défaut
function streakAt(list, upto) {
    let n = 0;
    const end = upto == null ? list.length - 1 : upto;
    for (let i = 0; i <= end && i < list.length; i++) {
        if (list[i].r === 'ok') n++;
        else if (list[i].r === 'ko') n = 0;
    }
    return n;
}
function teamStreak(name) {
    if (!streakOn()) return 0;
    return streakAt(gameStats.recap[name] || []);
}

// Après chaque révélation (et chaque correction) : bonus et animations
gameHooks.after('commitQuestionStats', function () {
    if (!streakOn() || currentPhase === 'tiebreak') return;
    const k = outcomeKey();
    if (!k) return;
    const st = streakState();
    const base = Number(readSettings().streakBonus) || 0;
    const events = [];
    teams.forEach(t => {
        const list = gameStats.recap[t.name] || [];
        const i = list.findIndex(e => e.key === k);
        if (i < 0) return;
        // Bonus de cette question : bonne réponse alors que la série atteint 3 ou plus
        const n = streakAt(list, i);
        const want = base && list[i].r === 'ok' && n >= STREAK_FIRE
            ? (typeof gameFixedPoints === 'function' ? gameFixedPoints(base) : base) : 0;
        const per = st.bonus[t.name] = st.bonus[t.name] || {};
        const had = per[k] || 0;
        if (want !== had) {
            const added = addPoints(t.name, want - had);
            per[k] = had + added;
            if (!per[k]) delete per[k];
        }
        // Animations : on compare à la dernière série montrée pour cette équipe
        const now = streakAt(list);
        const prev = st.seen[t.name] || 0;
        if (now >= STREAK_FIRE && now > prev) events.push({ team: t, kind: prev < STREAK_FIRE ? 'fire' : 'grow', n: now, bonus: want });
        else if (now < STREAK_FIRE && prev >= STREAK_FIRE) events.push({ team: t, kind: 'out', n: prev });
        st.seen[t.name] = now;
    });
    if (events.length) {
        updateScoreboard();
        streakAnimate(events);
    }
});

// Allumage de la flamme : gardé quelques instants pour survivre à un nouveau dessin du tableau des scores
const IGNITE_MS = 1400;
const streakIgnited = {};   // équipe → instant de l'allumage
function streakIgnite(name) {
    streakIgnited[name] = Date.now();
    updateScoreboard();
}

// Badge 🔥 sur le tableau des scores
gameHooks.after('updateScoreboard', function () {
    if (!streakOn()) return;
    teams.forEach(t => {
        const n = streakAt(gameStats.recap[t.name] || []);
        if (n < STREAK_FIRE) return;
        const el = [...scoreboard.children].find(c => c.getAttribute('data-team') === t.name);
        if (!el) return;
        el.classList.add('on-fire');
        el.style.setProperty('--heat', Math.min(1, (n - STREAK_FIRE) / 4).toFixed(2));
        const b = document.createElement('span');
        b.className = 'streak-badge';
        b.title = n + ' bonnes réponses d\'affilée';
        b.innerHTML = '<span class="streak-flame" aria-hidden="true"></span><span class="streak-n">' + n + '</span>';
        const since = Date.now() - (streakIgnited[t.name] || 0);
        if (since < IGNITE_MS && (typeof animOn !== 'function' || animOn('animStreak'))) {
            b.classList.add('ignite');
            b.style.setProperty('--ign-delay', -since + 'ms');
            for (let i = 0; i < 5; i++) {
                const sp = document.createElement('i');
                sp.className = 'ignite-spark';
                sp.style.setProperty('--sx', (i - 2) * 6 + 'px');
                sp.style.setProperty('--sd', (i * 70 - since) + 'ms');
                b.appendChild(sp);
            }
        }
        el.appendChild(b);
    });
});

// Téléphone : la série part avec le score
(function () {
    const original = window.scoreMessageFor;
    window.scoreMessageFor = function (teamName) {
        const msg = original.apply(this, arguments);
        if (msg) msg.streak = teamStreak(teamName);
        return msg;
    };
})();

// ---------------------------------------------------------------------------
// ANIMATIONS
// ---------------------------------------------------------------------------
function streakAnimate(events) {
    const fire = events.filter(e => e.kind === 'fire');
    const grow = events.filter(e => e.kind === 'grow');
    const out = events.filter(e => e.kind === 'out');
    if (typeof Sfx !== 'undefined' && fire.length) { try { Sfx.play('pop'); } catch (e) { } }
    if (!(typeof animOn === 'function' ? animOn('animStreak') : true)) return;
    // Passage en feu : la flamme s'allume sur le badge de l'équipe (pas d'animation plein écran)
    fire.forEach(e => streakIgnite(e.team.name));
    grow.forEach(e => streakChipFx(e.team.name, 'flare'));
    out.forEach(e => streakChipFx(e.team.name, 'smoke'));
}

// Petite flamme qui jaillit de l'équipe (série qui grandit) ou fumée (série éteinte)
function streakChipFx(name, kind) {
    const el = [...scoreboard.children].find(c => c.getAttribute('data-team') === name);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (kind === 'flare') {
        el.classList.remove('streak-flare');
        void el.offsetWidth;
        el.classList.add('streak-flare');
        setTimeout(() => el.classList.remove('streak-flare'), 1300);
        for (let i = 0; i < 12; i++) {
            fxSpan('fx-spark', '', { x: x + 'px', y: y + 'px', dx: Math.round(Math.random() * 140 - 70) + 'px', dy: -Math.round(40 + Math.random() * 90) + 'px', d: Math.round(Math.random() * 300) + 'ms' }, 1500);
        }
    } else {
        for (let i = 0; i < 7; i++) {
            fxSpan('fx-smoke', '', { x: (x + Math.random() * 40 - 20) + 'px', y: y + 'px', dx: Math.round(Math.random() * 60 - 30) + 'px', d: Math.round(i * 90) + 'ms' }, 2200);
        }
        fxSpan('fx-streak-out', 'Série éteinte', { x: x + 'px', y: (r.bottom + 8) + 'px' }, 2200);
    }
}
