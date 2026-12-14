// js/survival.js : mode « Survie » (Paramètres › Spéciaux)
// ---------------------------------------------------------------------------
// - Chaque équipe a N vies (3 par défaut) pour toute la partie. Une mauvaise réponse coûte une vie ;
//   sur une question où tout le monde répond au téléphone, ne pas répondre aussi (téléphone connecté).
// - Les vies se calculent à partir du récapitulatif (gameStats.recap) : une correction de l'animateur ou
//   une reprise de partie les remet d'aplomb. gameStats.survival garde le reste :
//   { start: { équipe: n } } (erreurs d'avant l'activation, ignorées), miss: { équipe: [clés] } (pas de réponse),
//   adjust: { équipe: n } (vies rendues / retirées par la télécommande), seen: { équipe: vies montrées }, last: équipe annoncée
// - À 0 vie : l'équipe ne joue plus (buzz et réponses refusés, téléphone verrouillé), comme pour un duel.
// - Toutes les équipes encore en lice perdent leur dernière vie sur la même question : personne n'est éliminé.
// - Une seule équipe en lice : grande annonce, l'animateur termine la partie (podium) ou continue.
// ---------------------------------------------------------------------------
'use strict';

function survivalOn() { return !!readSettings().survival && teams.length > 1; }
function survivalMax() { return Math.max(1, Math.min(5, Number(readSettings().survivalLives) || 3)); }
function survivalState() {
    if (!gameStats.survival) gameStats.survival = { start: {}, miss: {}, adjust: {}, seen: {}, last: null };
    const st = gameStats.survival;
    ['start', 'miss', 'adjust', 'seen'].forEach(k => { if (!st[k] || typeof st[k] !== 'object') st[k] = {}; });
    return st;
}

// Vies restantes d'une équipe (null : mode désactivé)
function survivalLives(name) {
    if (!survivalOn()) return null;
    const st = survivalState();
    const list = gameStats.recap[name] || [];
    const from = st.start[name] || 0;
    // La question affichée ne compte qu'une fois révélée (révélation annulée : la vie revient)
    const live = typeof isAnswerRevealed !== 'undefined' && !isAnswerRevealed ? outcomeKey() : null;
    const ko = list.slice(from).filter(e => e.r === 'ko' && e.key !== live).length;
    const miss = (st.miss[name] || []).filter(k => k !== live).length;
    return Math.max(0, Math.min(9, survivalMax() + (st.adjust[name] || 0) - ko - miss));
}
function survivalOut(name) { const n = survivalLives(name); return n !== null && n <= 0; }
function survivalAlive() { return teams.filter(t => !survivalOut(t.name)); }

// Activation en cours de partie : les erreurs passées ne comptent pas
(function () {
    const base = window.applySettings;
    window.applySettings = function (values) {
        const was = !!readSettings().survival;
        const out = base.apply(this, arguments);
        if (!was && readSettings().survival && typeof gameStats === 'object') {
            const st = survivalState();
            teams.forEach(t => { st.start[t.name] = (gameStats.recap[t.name] || []).length; st.seen[t.name] = survivalMax(); });
            st.miss = {}; st.adjust = {}; st.last = null;
            survivalRefresh();
        }
        return out;
    };
})();

// ---------------------------------------------------------------------------
// QUI JOUE ? Une équipe sans vie est écartée comme hors duel
// ---------------------------------------------------------------------------
const inDuelSurvivalBase = inDuel;
window.inDuel = function (name) { return inDuelSurvivalBase(name) && !survivalOut(name); };
const SURVIVAL_OUT_LABEL = '💔 Plus de vies : regardez l\'écran';
const stateMessageForSurvivalBase = stateMessageFor;
window.stateMessageFor = function (teamName) {
    const m = stateMessageForSurvivalBase(teamName);
    if (!survivalOut(teamName) || !m) return m;
    if (['podium_result'].includes(m.type)) return m;
    if (m.type === 'lock' && m.hand) return m;
    return ['unlock', 'listen', 'ask', 'lock'].includes(m.type) ? { type: 'lock', winner: SURVIVAL_OUT_LABEL } : m;
};
// Au buzzer : l'équipe éliminée est bloquée à chaque question (la question se clôt quand les autres ont échoué)
function survivalBlock() {
    teams.forEach(t => {
        if (survivalOut(t.name)) { t.blocked = true; t.blockedLabel = SURVIVAL_OUT_LABEL; }
        else if (t.blockedLabel === SURVIVAL_OUT_LABEL) { t.blocked = false; t.blockedLabel = ''; }
    });
}
gameHooks.after('resetBuzzerBlocks', survivalBlock);

// Téléphone : les vies partent avec le score
(function () {
    const original = window.scoreMessageFor;
    window.scoreMessageFor = function (teamName) {
        const msg = original.apply(this, arguments);
        const n = survivalLives(teamName);
        if (msg && n !== null) { msg.lives = n; msg.livesMax = Math.max(survivalMax(), n); }
        return msg;
    };
})();

// ---------------------------------------------------------------------------
// APRÈS CHAQUE RÉVÉLATION : pas de réponse, éliminations, dernière équipe en lice
// ---------------------------------------------------------------------------
gameHooks.after('commitQuestionStats', function () {
    if (!survivalOn() || currentPhase === 'tiebreak') return;
    const k = outcomeKey();
    if (!k) return;
    const st = survivalState();
    // Question au téléphone : une équipe en lice, connectée, qui n'a pas répondu perd une vie
    if (currentPhase === 'sim' && sim && sim.results) {
        teams.forEach(t => {
            const list = st.miss[t.name] = (st.miss[t.name] || []).filter(x => x !== k);
            const answered = !!sim.answers[t.name];
            const playing = (practiceMode || isTeamOnline(t.name)) && inDuelSurvivalBase(t.name) && (typeof catchupTeams === 'undefined' || !catchupTeams || catchupTeams.includes(t.name));
            const before = survivalLives(t.name) + 0;
            if (!answered && playing && before > 0) list.push(k);
            if (!list.length) delete st.miss[t.name];
        });
    }
    survivalCheck();
});

function survivalCheck() {
    if (!survivalOn()) return;
    const st = survivalState();
    const max = survivalMax();
    const lost = [], back = [];
    let changed = false;
    teams.forEach(t => {
        const now = survivalLives(t.name);
        const prev = st.seen[t.name] == null ? max : st.seen[t.name];
        if (now !== prev) changed = true;
        if (now <= 0 && prev > 0) lost.push(t);
        else if (now > 0 && prev <= 0) back.push(t);
        else if (now < prev) survivalHeartFx(t.name);
        st.seen[t.name] = now;
    });
    // Tout le monde est tombé sur la même question : personne n'est éliminé (une vie rendue)
    if (lost.length && !survivalAlive().length) {
        lost.forEach(t => { st.adjust[t.name] = (st.adjust[t.name] || 0) + 1; st.seen[t.name] = 1; });
        showToast(lost.length > 1 ? '💫 Tout le monde a perdu sa dernière vie : personne n\'est éliminé, une vie chacun !'
            : `💫 ${lost[0].name} perdrait sa dernière vie, mais personne d'autre n'est en lice : une vie rendue !`);
        survivalRefresh();
        return;
    }
    lost.forEach(t => {
        showToast(`💔 ${t.emoji} ${t.name} n'a plus de vies : ${words().one === 'joueur' ? 'éliminé' : 'éliminée'} !`);
        survivalHeartFx(t.name, true);
        if (typeof Sfx !== 'undefined') { try { Sfx.play('wrong'); } catch (e) { } }
    });
    const alive = survivalAlive();
    if (alive.length === 1 && st.last !== alive[0].name && (lost.length || back.length || !st.last)) {
        st.last = alive[0].name;
        survivalAnnounce(alive[0]);
    } else if (alive.length > 1) st.last = null;
    if (changed) survivalRefresh();
}
gameHooks.after('undoLast', survivalCheck);

function survivalRefresh() {
    survivalBlock();
    updateScoreboard();
    if (typeof connections === 'object') Object.keys(connections).forEach(n => { try { sendStateTo(n); } catch (e) { } });
    if (typeof saveGameState === 'function') saveGameState();
    syncMaster();
}

// Grande annonce : la dernière équipe en lice
function survivalAnnounce(team) {
    document.querySelectorAll('.survival-win').forEach(el => el.remove());
    const box = document.createElement('div');
    box.className = 'survival-win';
    box.setAttribute('role', 'dialog');
    box.innerHTML = `<div class="survival-card">
        <span class="eyebrow">Mode survie</span>
        <div class="survival-emoji">${team.emoji}</div>
        <h2>${escapeHtml(team.name)}</h2>
        <p>${words().one === 'joueur' ? 'Dernier joueur' : 'Dernière équipe'} en lice !</p>
        <div class="survival-actions">
            <button class="btn btn-primary" data-sv="end">Terminer : podium</button>
            <button class="btn btn-ghost" data-sv="close">Continuer la partie</button>
        </div></div>`;
    box.addEventListener('click', e => {
        const b = e.target.closest('[data-sv]');
        if (!b) return;
        box.remove();
        if (b.dataset.sv === 'end') survivalFinish();
    });
    document.body.appendChild(box);
    if (typeof Sfx !== 'undefined') { try { Sfx.play('fanfare'); } catch (e) { } }
    if (typeof confetti === 'function' && (typeof animOn !== 'function' || animOn('animPodium'))) {
        try { confetti({ particleCount: 120, spread: 100, origin: { y: 0.55 } }); } catch (e) { }
    }
    syncMaster();
}
function survivalFinish() {
    document.querySelectorAll('.survival-win').forEach(el => el.remove());
    if (['podium', 'stats', 'pre_podium'].includes(currentScreen)) return;
    if (typeof stopQuestionTimer === 'function') { try { stopQuestionTimer(); } catch (e) { } }
    preparePodiumTransition();
    syncMaster();
}

// Vies rendues ou retirées (télécommande)
function survivalAdjust(name, delta) {
    if (!survivalOn() || !getTeam(name)) return;
    const st = survivalState();
    const now = survivalLives(name);
    const want = Math.max(0, Math.min(9, now + (delta > 0 ? 1 : -1)));
    if (want === now) return;
    st.adjust[name] = (st.adjust[name] || 0) + (want - now);
    if (!st.adjust[name]) delete st.adjust[name];
    showToast(want > now ? `❤ Une vie rendue à ${name}` : `💔 Une vie retirée à ${name}`);
    survivalCheck();
    survivalRefresh();
}

gameHooks.before('handleMasterCommand', function (data) {
    if (!data) return;
    if (data.action === 'survivalLife' && typeof data.teamName === 'string') { survivalAdjust(data.teamName, Number(data.delta)); return false; }
    if (data.action === 'survivalEnd') { survivalFinish(); return false; }
});

function survivalModel() {
    if (!survivalOn()) return null;
    const st = survivalState();
    return {
        max: survivalMax(),
        lives: teams.map(t => ({ name: t.name, emoji: t.emoji, lives: survivalLives(t.name) })),
        last: survivalAlive().length === 1 ? survivalAlive()[0].name : null,
        announced: !!st.last
    };
}

// ---------------------------------------------------------------------------
// ÉCRAN : cœurs sur le tableau des scores, équipe éliminée grisée
// ---------------------------------------------------------------------------
gameHooks.after('updateScoreboard', function () {
    if (!survivalOn()) return;
    const max = survivalMax();
    teams.forEach(t => {
        const el = [...scoreboard.children].find(c => c.getAttribute('data-team') === t.name);
        if (!el) return;
        const n = survivalLives(t.name);
        el.classList.toggle('survival-out', n <= 0);
        const box = document.createElement('span');
        box.className = 'lives';
        box.title = n > 0 ? `${n} vie${n > 1 ? 's' : ''}` : 'Plus de vies';
        box.setAttribute('aria-label', box.title);
        const shown = Math.max(max, n);
        for (let i = 0; i < shown; i++) {
            const h = document.createElement('i');
            h.className = i < n ? 'heart' : 'heart lost';
            box.appendChild(h);
        }
        el.appendChild(box);
    });
});
// Une vie perdue : le dernier cœur se brise
function survivalHeartFx(name, out) {
    if (typeof animOn === 'function' && !animOn('animScores')) return;
    setTimeout(() => {
        const el = [...scoreboard.children].find(c => c.getAttribute('data-team') === name);
        if (!el) return;
        const lost = el.querySelectorAll('.lives .heart.lost');
        const h = lost[0];
        if (h) { h.classList.add('breaking'); setTimeout(() => h.classList.remove('breaking'), 900); }
        if (out) { el.classList.add('survival-ko'); setTimeout(() => el.classList.remove('survival-ko'), 1200); }
    }, 60);
}

// Podium : les survivants mis en avant
gameHooks.after('showPodium', function () {
    if (!survivalOn() || currentScreen !== 'podium') return;
    const alive = survivalAlive();
    if (!alive.length || alive.length === teams.length) return;
    const h = document.querySelector('#main-content h1, .podium-container');
    if (!h) return;
    const p = document.createElement('p');
    p.className = 'survival-podium';
    p.innerHTML = `❤ ${alive.length === 1 ? (words().one === 'joueur' ? 'Dernier en lice' : 'Dernière équipe en lice') : 'Encore en lice'} : ${alive.map(t => `<b>${t.emoji} ${escapeHtml(t.name)}</b>`).join(', ')}`;
    h.parentNode.insertBefore(p, h.nextSibling);
});
