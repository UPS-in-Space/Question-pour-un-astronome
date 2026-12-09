// js/wheel.js : « Roue des événements » entre deux manches (Paramètres › Spéciaux)
// ---------------------------------------------------------------------------
// - Lancée par la télécommande (carte « Roue des événements ») ou la touche R, sur un écran entre deux manches :
//   règles, présentation d'une manche, fin d'une manche (pas la dernière). Quiz de base : règles, fin des
//   qualifications, fin d'« À la carte », présentation du jeu décisif.
// - Prévue dans le quiz (éditeur › manche › « Roue des événements ») : la présentation de la manche propose
//   « Lancer la roue » avant « Commencer la manche ».
// - Événements : QuizFormat.WHEEL_EVENTS, limités par quiz.wheel.events (éditeur › Roue des événements).
// - État (gardé avec la partie) : gameStats.wheel = { gold: manche aux points doublés, done: { manche: 1 }, last }.
// ---------------------------------------------------------------------------
'use strict';

let wheelSpinning = false;

function wheelState() {
    if (!gameStats.wheel) gameStats.wheel = { gold: null, done: {}, last: null };
    return gameStats.wheel;
}
function wheelOn() { return !!readSettings().wheel && !practiceMode; }
function wheelJokersOn() { return typeof JOKERS === 'object' && Object.values(JOKERS).some(j => Number(readSettings()[j.setting]) > 0); }

// Événements possibles (réglage du quiz, jokers seulement s'ils sont en jeu)
function wheelEvents() {
    const all = QuizFormat.WHEEL_EVENTS;
    const pick = customGame && customGame.quiz.wheel && Array.isArray(customGame.quiz.wheel.events) ? customGame.quiz.wheel.events : null;
    const list = all.filter(e => (!pick || pick.includes(e.id)) && (e.id !== 'jokers' || wheelJokersOn()));
    return list.length ? list : all.filter(e => e.id === 'calm');
}

// Manche qui suit l'écran actuel (celle que « Manche en or » doublera), ou null si on n'est pas entre deux manches
function upcomingRoundTag() {
    const act = pendingTransition && pendingTransition.action;
    if (customGame) {
        const n = customGame.quiz.rounds.length;
        if (currentScreen === 'rules') return n ? 'c0' : null;
        if (currentScreen === 'c_intro') return 'c' + customGame.roundIndex;
        if (currentScreen === 'c_end') return customGame.roundIndex < n - 1 ? 'c' + (customGame.roundIndex + 1) : null;
        return null;
    }
    if (currentScreen === 'rules') return 'p1';
    if (currentScreen === 'p1' && act && act !== 'startPhase1' && pendingTransition.title === 'Manche terminée') return 'p2';
    if (currentScreen === 'p2_cat' && act === 'startPhase3') return 'p3';
    if (currentScreen === 'p3_intro') return 'p3';
    return null;
}
function canSpinWheel() { return wheelOn() && !wheelSpinning && !!upcomingRoundTag() && teams.length > 0; }

// Télécommande : { can, spinning, gold }
function wheelModel() {
    if (!readSettings().wheel) return null;
    const st = wheelState();
    return { can: canSpinWheel(), spinning: wheelSpinning, gold: st.gold, goldLive: !!st.gold && liveRoundId() === st.gold, last: st.last };
}

// « Manche en or » : points doublés pendant la manche tirée
(function () {
    const base = window.bonusFactor;
    window.bonusFactor = function () {
        const f = base.apply(this, arguments);
        const g = gameStats.wheel && gameStats.wheel.gold;
        return g && typeof liveRoundId === 'function' && liveRoundId() === g && currentPhase !== 'tiebreak' ? f * 2 : f;
    };
})();

// ---------------------------------------------------------------------------
// TIRAGE
// ---------------------------------------------------------------------------
function rankedTeams() { return [...teams].sort((a, b) => b.score - a.score); }

// Applique l'événement : renvoie les lignes à afficher sous le résultat
function applyWheelEvent(ev, tag) {
    const st = wheelState();
    const pts = n => typeof gameFixedPoints === 'function' ? gameFixedPoints(n) : n;
    const name = t => `${t.emoji} ${escapeHtml(t.name)}`;
    const sorted = rankedTeams();
    const first = sorted[0], last = sorted[sorted.length - 1];
    const lines = [];
    const give = (t, n) => {
        const got = addPoints(t.name, n);
        if (got) lines.push(`${name(t)} <strong>${got > 0 ? '+' : '−'}${Math.abs(got)}</strong>`);
        return got;
    };
    switch (ev.id) {
        case 'gold':
            st.gold = tag;
            lines.push('Points doublés pendant ' + escapeHtml(wheelRoundLabel(tag)));
            break;
        case 'rain': teams.forEach(t => give(t, pts(10))); break;
        case 'boost':
            if (teams.length > 1 && first.score !== last.score) sorted.filter(t => t.score === last.score).forEach(t => give(t, pts(20)));
            else lines.push('Toutes les équipes sont à égalité : personne n\'en profite.');
            break;
        case 'tax': {
            const lead = sorted.filter(t => t.score === first.score);
            if (teams.length < 2 || first.score === last.score || lead.length > 1) { lines.push('Pas de leader unique : la taxe est annulée.'); break; }
            const n = Math.round(first.score * 0.1);
            if (!n) { lines.push('Rien à taxer pour l\'instant.'); break; }
            const taken = -give(first, -n);
            const tails = sorted.filter(t => t.score === last.score && t !== first);
            const share = Math.floor(taken / tails.length);
            tails.forEach((t, i) => give(t, share + (i === 0 ? taken - share * tails.length : 0)));
            break;
        }
        case 'lucky': {
            const t = teams[Math.floor(Math.random() * teams.length)];
            give(t, pts(30));
            break;
        }
        case 'hole': {
            const lead = sorted.filter(t => t.score === first.score && t.score > 0);
            if (!lead.length || (teams.length > 1 && first.score === last.score)) { lines.push('Personne en tête : le trou noir passe son chemin.'); break; }
            lead.forEach(t => give(t, -pts(20)));
            break;
        }
        case 'jokers':
            teams.forEach(t => { t.jokersUsed = freshJokers(); });
            if (typeof broadcastJokers === 'function') { try { broadcastJokers(); } catch (e) { } }
            if (typeof connections === 'object') Object.keys(connections).forEach(n => { try { sendStateTo(n); } catch (e) { } });
            lines.push('Tous les jokers sont à nouveau disponibles.');
            break;
        default: lines.push('La partie continue…');
    }
    return lines;
}

function wheelRoundLabel(tag) {
    if (!tag) return '';
    if (tag[0] === 'c' && customGame) {
        const r = customGame.quiz.rounds[Number(tag.slice(1))];
        return r ? (r.title ? '« ' + r.title + ' »' : 'la manche ' + (Number(tag.slice(1)) + 1)) : 'la prochaine manche';
    }
    return { p1: 'les qualifications', p2: '« À la carte »', p3: 'le jeu décisif' }[tag] || 'la prochaine manche';
}

// Lance la roue (télécommande, touche R, ou roue prévue dans le quiz)
function spinWheel() {
    if (!canSpinWheel()) {
        if (!wheelSpinning) showToast(wheelOn() ? 'La roue se lance entre deux manches.' : 'Roue des événements désactivée (Paramètres › Spéciaux).');
        return false;
    }
    const tag = upcomingRoundTag();
    const events = wheelEvents();
    const pickIndex = Math.floor(Math.random() * events.length);
    const ev = events[pickIndex];
    const planned = !!(pendingTransition && pendingTransition.action === 'spinWheel');
    wheelSpinning = true;
    syncMaster();
    broadcastToTeams({ type: 'note', text: '🎡 La roue des événements tourne…' });
    renderWheelOverlay(events, pickIndex, () => {
        const st = wheelState();
        const lines = applyWheelEvent(ev, tag);
        st.last = ev.id;
        if (planned) st.done[tag] = 1;
        showWheelResult(ev, lines);
        broadcastToTeams({ type: 'note', text: `${ev.emoji} ${ev.label} : ${ev.desc}` });
        if (typeof notifyPhonesScores === 'function') notifyPhonesScores();
        saveGameState();
    }, () => {
        wheelSpinning = false;
        // Roue prévue : la présentation de la manche revient, avec « Commencer la manche »
        if (planned && customGame && currentScreen === 'c_intro') startCustomRound(customGame.roundIndex);
        renderWheelChip();
        saveGameState();
        syncMaster();
    });
    return true;
}

// ---------------------------------------------------------------------------
// AFFICHAGE
// ---------------------------------------------------------------------------
const WHEEL_COLORS = ['#3b2a7a', '#1f4e8c', '#1b6b6b', '#7a2a5c', '#5a3a8c', '#22507a', '#6b4a1b', '#2d6b3b'];

function wheelSvg(events) {
    const n = events.length, R = 100, step = 360 / n;
    const pt = a => { const r = (a - 90) * Math.PI / 180; return [(R * Math.cos(r)).toFixed(2), (R * Math.sin(r)).toFixed(2)]; };
    const parts = events.map((e, i) => {
        const a0 = i * step, a1 = (i + 1) * step, [x0, y0] = pt(a0), [x1, y1] = pt(a1);
        const mid = a0 + step / 2;
        const d = n === 1 ? `M0,-${R} A${R},${R} 0 1 1 -0.01,-${R} Z` : `M0,0 L${x0},${y0} A${R},${R} 0 ${step > 180 ? 1 : 0} 1 ${x1},${y1} Z`;
        return `<path d="${d}" fill="${WHEEL_COLORS[i % WHEEL_COLORS.length]}" stroke="rgba(255,255,255,0.25)" stroke-width="0.8"/>
            <g transform="rotate(${mid})"><text x="0" y="-82" text-anchor="middle" dominant-baseline="middle" font-size="${n > 6 ? 14 : 18}">${e.emoji}</text>
            <text transform="translate(0,-44) rotate(-90)" text-anchor="middle" dominant-baseline="middle" font-size="${Math.min(7.5, 100 / Math.max(1, e.label.length)).toFixed(2)}" fill="#fff" font-weight="700">${escapeHtml(e.label)}</text></g>`;
    }).join('');
    return `<svg viewBox="-104 -104 208 208" class="wheel-svg" aria-hidden="true">
        <circle r="103" fill="none" stroke="rgba(255,222,140,0.6)" stroke-width="3"/>${parts}
        <circle r="14" fill="#fff3c4" stroke="#c9a24a" stroke-width="2"/></svg>`;
}

function renderWheelOverlay(events, pickIndex, onResult, onClose) {
    document.getElementById('wheel-overlay')?.remove();
    const box = document.createElement('div');
    box.id = 'wheel-overlay';
    box.className = 'wheel-overlay';
    box.innerHTML = `<div class="wheel-stage">
            <div class="wheel-title">🎡 Roue des événements</div>
            <div class="wheel-holder"><div class="wheel-pointer"></div><div class="wheel-rot">${wheelSvg(events)}</div></div>
            <div class="wheel-result" hidden></div>
        </div>`;
    document.body.appendChild(box);
    const rot = box.querySelector('.wheel-rot');
    const step = 360 / events.length;
    // Le secteur tiré finit sous le pointeur (en haut), un peu décalé pour ne pas tomber pile sur un bord
    const jitter = (Math.random() - 0.5) * step * 0.6;
    const target = 360 * 6 - (pickIndex * step + step / 2) + jitter;
    const anim = typeof animOn === 'function' ? animOn('animAll') : true;
    const spinMs = anim ? 4800 : 0;
    if (typeof Sfx !== 'undefined') { try { Sfx.play('whoosh'); } catch (e) { } }
    requestAnimationFrame(() => requestAnimationFrame(() => {
        rot.style.transition = anim ? `transform ${spinMs}ms cubic-bezier(0.12, 0.6, 0.12, 1)` : 'none';
        rot.style.transform = `rotate(${target}deg)`;
    }));
    // Petits « tic » pendant que la roue ralentit
    if (anim && typeof Sfx !== 'undefined') {
        [200, 420, 680, 980, 1350, 1800, 2350, 3000, 3700].forEach(t => setTimeout(() => { if (box.isConnected) { try { Sfx.play('tick'); } catch (e) { } } }, t));
    }
    let closed = false;
    const close = () => {
        if (closed) return;
        closed = true;
        box.classList.add('out');
        setTimeout(() => box.remove(), 400);
        onClose();
    };
    setTimeout(() => {
        onResult();
        box.addEventListener('click', close);
        setTimeout(close, 6500);
    }, spinMs + 250);
    box._close = close;
}

function showWheelResult(ev, lines) {
    const box = document.getElementById('wheel-overlay');
    if (!box) return;
    box.classList.add('done');
    const res = box.querySelector('.wheel-result');
    res.innerHTML = `<div class="wheel-res-emoji">${ev.emoji}</div>
        <div class="wheel-res-label">${escapeHtml(ev.label)}</div>
        <div class="wheel-res-desc">${escapeHtml(ev.desc)}</div>
        ${lines.length ? `<div class="wheel-res-lines">${lines.map(l => `<span>${l}</span>`).join('')}</div>` : ''}`;
    res.hidden = false;
    if (typeof Sfx !== 'undefined') { try { Sfx.play(ev.id === 'hole' || ev.id === 'tax' ? 'wrong' : ev.id === 'calm' ? 'pop' : 'fanfare'); } catch (e) { } }
    if (ev.id !== 'calm' && ev.id !== 'hole' && typeof confetti === 'function' && (typeof animOn !== 'function' || animOn('animAll'))) {
        try { confetti({ particleCount: 90, spread: 80, origin: { y: 0.55 }, zIndex: 400 }); } catch (e) { }
    }
}

// Pastille « ✨ Manche en or » pendant la manche doublée
function renderWheelChip() {
    const st = gameStats.wheel;
    const on = !!(st && st.gold && liveRoundId() === st.gold && readSettings().wheel);
    let chip = document.getElementById('wheel-gold-chip');
    if (!on) { if (chip) chip.remove(); return; }
    if (!chip) {
        chip = document.createElement('div');
        chip.id = 'wheel-gold-chip';
        chip.className = 'wheel-gold-chip';
        chip.textContent = '✨ Manche en or · points ×2';
        document.body.appendChild(chip);
    }
}
gameHooks.after('renderView', renderWheelChip);

// ---------------------------------------------------------------------------
// ROUE PRÉVUE DANS LE QUIZ : « Lancer la roue » avant « Commencer la manche »
// ---------------------------------------------------------------------------
gameHooks.after('startCustomRound', function (index) {
    if (!customGame || currentScreen !== 'c_intro' || !wheelOn()) return;
    const r = customGame.quiz.rounds[customGame.roundIndex];
    const tag = 'c' + customGame.roundIndex;
    if (!r || !r.wheel || wheelState().done[tag]) return;
    pendingTransition = { action: 'spinWheel', title: pendingTransition ? pendingTransition.title : (r.title || ''), label: 'Lancer la roue' };
    const btn = mainContent.querySelector('.transition-screen .btn-primary');
    if (btn) {
        btn.textContent = '🎡 Lancer la roue';
        btn.setAttribute('onclick', 'spinWheel()');
    }
    syncMaster();
});

// Télécommande : « spinWheel » (carte Roue, ou transition prévue)
gameHooks.before('handleMasterCommand', function (data) {
    if (data && data.action === 'spinWheel') { spinWheel(); return false; }
});

// Touche R : lancer la roue (entre deux manches)
document.addEventListener('keydown', e => {
    if (e.code !== 'KeyR') return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (!upcomingRoundTag()) return;
    e.preventDefault();
    spinWheel();
});
