// js/wheel.js : « Roue des événements » entre deux manches (Paramètres › Spéciaux)
// ---------------------------------------------------------------------------
// - Lancée par la télécommande (carte « Roue des événements ») ou la touche R, sur un écran entre deux manches :
//   règles, présentation d'une manche, fin d'une manche (pas la dernière). Quiz de base : règles, fin des
//   qualifications, fin d'« À la carte », présentation du jeu décisif.
// - Prévue dans le quiz (éditeur › manche › « Roue des événements ») : la présentation de la manche propose
//   « Lancer la roue » avant « Commencer la manche ».
// - Cases : la roue du quiz (éditeur › Roue des événements), sinon la roue par défaut (QuizFormat.defaultWheel).
//   Effets : points, transfert, échange de scores, points multipliés, mort subite, rattrapage, jokers, rien.
// - État (gardé avec la partie) : gameStats.wheel = { mult: { tag, factor, emoji, label }, pending: [{ tag, effect, applied }],
//   done: { manche: 1 }, last }.
// ---------------------------------------------------------------------------
'use strict';

let wheelSpinning = false;

function wheelState() {
    if (!gameStats.wheel) gameStats.wheel = { mult: null, pending: [], done: {}, last: null };
    const st = gameStats.wheel;
    if (!st.done) st.done = {};
    if (!Array.isArray(st.pending)) st.pending = [];
    if (st.gold && !st.mult) { st.mult = { tag: st.gold, factor: 2, emoji: '✨', label: 'Manche en or' }; }
    delete st.gold;
    return st;
}
function wheelOn() { return !!readSettings().wheel && !practiceMode; }
function wheelJokersOn() { return typeof JOKERS === 'object' && Object.values(JOKERS).some(j => Number(readSettings()[j.setting]) > 0); }
function wheelSpecialOn(kind) { return typeof specialOn !== 'function' || specialOn(kind); }

// Cases de la roue pour cette partie : celles qui ne peuvent rien faire ici sont retirées
function wheelEvents() {
    const QF = QuizFormat;
    const all = QF.wheelEventsOf(customGame ? customGame.quiz : null);
    const n = teams.length;
    const list = all.filter(e => {
        if (e.effect === 'jokers') return wheelJokersOn();
        if (e.effect === 'sudden') return n >= 2 && wheelSpecialOn('sudden');
        if (e.effect === 'catchup') return n >= 3 && wheelSpecialOn('catchup');
        if (e.effect === 'swap' || e.effect === 'transfer') return n >= 2;
        return true;
    });
    return list.length ? list : [QF.normalizeWheelEvent({ id: 'calm', emoji: '🌙', label: 'Nuit calme', effect: 'none' })];
}

// Manche qui suit l'écran actuel (celle que les effets « à la manche suivante » visent), ou null hors des intermèdes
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

// Multiplicateur en cours (manche tirée par la roue)
function wheelLiveMult() {
    const st = gameStats.wheel;
    const m = st && (st.mult || (st.gold ? { tag: st.gold, factor: 2, emoji: '✨', label: 'Manche en or' } : null));
    return m && typeof liveRoundId === 'function' && liveRoundId() === m.tag && currentPhase !== 'tiebreak' ? m : null;
}

// Télécommande : { can, spinning, multLive }
function wheelModel() {
    if (!readSettings().wheel) return null;
    const st = wheelState();
    const m = wheelLiveMult();
    return { can: canSpinWheel(), spinning: wheelSpinning, goldLive: !!m, multLive: m ? `${m.emoji} ${m.label} : points ×${m.factor}` : '', last: st.last };
}

// Points multipliés pendant la manche tirée
(function () {
    const base = window.bonusFactor;
    window.bonusFactor = function () {
        const f = base.apply(this, arguments);
        const m = wheelLiveMult();
        return m ? f * m.factor : f;
    };
})();

// Mort subite / rattrapage tirés pour la manche suivante : lancés au début de cette manche
function applyPendingWheel() {
    const st = gameStats.wheel;
    if (!st || !Array.isArray(st.pending) || !st.pending.length) return;
    const live = typeof liveRoundId === 'function' ? liveRoundId() : null;
    if (!live) return;
    st.pending.forEach(p => {
        if (p.applied || p.tag !== live) return;
        p.applied = true;
        if (p.effect === 'sudden' && typeof setLiveSudden === 'function') setLiveSudden(true, 'round');
        if (p.effect === 'catchup' && typeof setLiveCatchup === 'function') setLiveCatchup(true, 'round');
    });
}

// ---------------------------------------------------------------------------
// TIRAGE
// ---------------------------------------------------------------------------
function rankedTeams() { return [...teams].sort((a, b) => b.score - a.score); }
const pickOne = list => list[Math.floor(Math.random() * list.length)];

// Équipes visées par une case « points »
function wheelTargets(target) {
    const sorted = rankedTeams(), n = sorted.length;
    if (!n) return [];
    const top = sorted[0].score, bottom = sorted[n - 1].score;
    const flat = top === bottom;
    switch (target) {
        case 'all': return sorted;
        case 'random': return [pickOne(sorted)];
        case 'leader': return flat && n > 1 ? [] : sorted.filter(t => t.score === top);
        case 'last': return flat && n > 1 ? [] : sorted.filter(t => t.score === bottom);
        case 'notLeader': return flat ? [] : sorted.filter(t => t.score !== top);
        case 'topHalf': return flat || n < 2 ? [] : sorted.slice(0, Math.ceil(n / 2));
        case 'bottomHalf': return flat || n < 2 ? [] : sorted.slice(Math.floor(n / 2));
    }
    return [];
}
// Une seule équipe (transfert) : en cas d'égalité, tirée au sort parmi les ex æquo
function wheelOne(who, except) {
    const sorted = rankedTeams().filter(t => t !== except);
    if (!sorted.length) return null;
    if (who === 'random') return pickOne(sorted);
    const s = who === 'leader' ? sorted[0].score : sorted[sorted.length - 1].score;
    return pickOne(sorted.filter(t => t.score === s));
}

// Applique la case tirée : renvoie les lignes à afficher sous le résultat
function applyWheelEvent(ev, tag, planned) {
    const st = wheelState();
    const fixed = n => Math.sign(n) * (typeof gameFixedPoints === 'function' ? gameFixedPoints(Math.abs(n)) : Math.abs(n));
    const name = t => `${t.emoji} ${escapeHtml(t.name)}`;
    const lines = [];
    const give = (t, n) => {
        const got = addPoints(t.name, n);
        if (got) lines.push(`${name(t)} <strong>${got > 0 ? '+' : '−'}${Math.abs(got)}</strong>`);
        return got;
    };
    const amountFor = (t, e) => e.unit === 'pct' ? Math.sign(e.amount) * Math.round(t.score * Math.abs(e.amount) / 100) : fixed(e.amount);
    switch (ev.effect) {
        case 'points': {
            const list = wheelTargets(ev.target);
            if (!list.length) { lines.push('Toutes les équipes sont à égalité : personne n\'est visé.'); break; }
            list.forEach(t => give(t, amountFor(t, ev)));
            if (!lines.length) lines.push('Rien à prendre pour l\'instant.');
            break;
        }
        case 'transfer': {
            const sorted = rankedTeams();
            if (sorted.length > 1 && sorted[0].score === sorted[sorted.length - 1].score && ev.from !== 'random' && ev.to !== 'random') { lines.push('Toutes les équipes sont à égalité : le transfert est annulé.'); break; }
            const from = wheelOne(ev.from);
            const to = from && wheelOne(ev.to, from);
            if (!from || !to) { lines.push('Pas assez d\'équipes.'); break; }
            const n = Math.abs(amountFor(from, ev));
            const taken = n ? -give(from, -n) : 0;
            if (!taken) { lines.push(`${name(from)} n'a rien à donner.`); break; }
            give(to, taken);
            break;
        }
        case 'swap': {
            const sorted = rankedTeams();
            let a, b;
            if (ev.who === 'random') { a = pickOne(sorted); b = pickOne(sorted.filter(t => t !== a)); }
            else if (ev.who === 'firstSecond') { a = sorted[0]; b = sorted[1]; }
            else { a = sorted[0]; b = sorted[sorted.length - 1]; }
            if (!a || !b || a === b) { lines.push('Pas assez d\'équipes.'); break; }
            if (a.score === b.score) { lines.push(`${name(a)} et ${name(b)} sont à égalité : rien ne change.`); break; }
            const sa = a.score, sb = b.score;
            addPoints(a.name, sb - sa);
            addPoints(b.name, sa - sb);
            lines.push(`${name(a)} <strong>${sb}</strong> ⇄ ${name(b)} <strong>${sa}</strong>`);
            break;
        }
        case 'multiplier':
            st.mult = { tag, factor: ev.factor || 2, emoji: ev.emoji, label: ev.label };
            lines.push(`Points ×${ev.factor || 2} pendant ` + escapeHtml(wheelRoundLabel(tag)));
            break;
        case 'sudden':
        case 'catchup':
            st.pending = st.pending.filter(p => !(p.tag === tag && p.effect === ev.effect));
            st.pending.push({ tag, effect: ev.effect, applied: false });
            lines.push((ev.effect === 'sudden' ? '💀 Mort subite' : '🛟 Rattrapage') + ' pendant ' + escapeHtml(wheelRoundLabel(tag)));
            // Roue lancée sur la présentation de la manche : elle s'applique tout de suite
            // (roue prévue : la présentation est réaffichée juste après, elle s'appliquera là)
            if (!planned && liveRoundId() === tag && currentScreen !== 'rules') applyPendingWheel();
            break;
        case 'jokers':
            teams.forEach(t => { t.jokersUsed = freshJokers(); });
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

// Ton du résultat : bonne nouvelle pour tout le monde, coup dur, ou rien
function wheelMood(ev) {
    if (ev.effect === 'none') return 'calm';
    if (ev.effect === 'multiplier' || ev.effect === 'jokers' || (ev.effect === 'points' && ev.amount > 0 && ev.target === 'all')) return 'good';
    return 'hard';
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
        const lines = applyWheelEvent(ev, tag, planned);
        st.last = ev.id;
        if (planned) st.done[tag] = 1;
        showWheelResult(ev, lines);
        broadcastToTeams({ type: 'note', text: `${ev.emoji} ${ev.label} : ${QuizFormat.wheelEventDesc(ev)}` });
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
// Dessin de la roue : QuizFormat.wheelSvg (le même dans l'éditeur)
function wheelSvg(events) { return QuizFormat.wheelSvg(events); }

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
    res.innerHTML = `<div class="wheel-res-emoji">${escapeHtml(ev.emoji)}</div>
        <div class="wheel-res-label">${escapeHtml(ev.label)}</div>
        <div class="wheel-res-desc">${escapeHtml(QuizFormat.wheelEventDesc(ev))}</div>
        ${lines.length ? `<div class="wheel-res-lines">${lines.map(l => `<span>${l}</span>`).join('')}</div>` : ''}`;
    res.hidden = false;
    const mood = wheelMood(ev);
    box.dataset.mood = mood;
    if (typeof Sfx !== 'undefined') { try { Sfx.play(mood === 'hard' ? 'bonus' : mood === 'calm' ? 'pop' : 'fanfare'); } catch (e) { } }
    if (mood === 'good' && typeof confetti === 'function' && (typeof animOn !== 'function' || animOn('animAll'))) {
        try { confetti({ particleCount: 90, spread: 80, origin: { y: 0.55 }, zIndex: 400 }); } catch (e) { }
    }
}

// Pastille « ✨ Manche en or » pendant la manche doublée
function renderWheelChip() {
    const m = readSettings().wheel ? wheelLiveMult() : null;
    let chip = document.getElementById('wheel-gold-chip');
    if (!m) { if (chip) chip.remove(); return; }
    if (!chip) {
        chip = document.createElement('div');
        chip.id = 'wheel-gold-chip';
        chip.className = 'wheel-gold-chip';
        document.body.appendChild(chip);
    }
    chip.textContent = `${m.emoji} ${m.label} · points ×${m.factor}`;
}
gameHooks.after('renderView', function () {
    renderWheelChip();
    if (currentScreen !== 'c_intro') applyPendingWheel();
});

// ---------------------------------------------------------------------------
// ROUE PRÉVUE DANS LE QUIZ : « Lancer la roue » avant « Commencer la manche »
// ---------------------------------------------------------------------------
gameHooks.after('startCustomRound', function (index) {
    if (!customGame || currentScreen !== 'c_intro') return;
    // Mort subite / rattrapage tirés pour cette manche (les spéciaux viennent d'être remis à zéro)
    const st = gameStats.wheel;
    if (st && Array.isArray(st.pending)) st.pending.forEach(p => { if (p.tag === 'c' + customGame.roundIndex) p.applied = false; });
    applyPendingWheel();
    if (!wheelOn()) return;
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
