// =====================================================================
// SPÉCIAUX EN PLUS (chargé après js/game-extras.js)
//   Jokers depuis le téléphone : temps (+10 s), indice, vol, bouclier
//   Question « tout ou rien » ×3, manches en mort subite et de rattrapage, grand pari final
// Chaque spécial se règle un à un (Paramètres › Spéciaux) ; un quiz peut les prévoir (éditeur).
// Rien ici n'a besoin d'un serveur : tout passe par les connexions de la partie.
// =====================================================================
'use strict';

Object.assign(JOKERS, {
    time: { setting: 'jokerTime', label: 'Temps +10 s', icon: '⏱' },
    hint: { setting: 'jokerHint', label: 'Indice', icon: '💡' },
    steal: { setting: 'jokerSteal', label: 'Vol', icon: '🦊' },
    shield: { setting: 'jokerShield', label: 'Bouclier', icon: '🛡' }
});
const PHONE_JOKERS = ['time', 'hint', 'steal', 'shield'];   // Proposés dans la barre de jokers du téléphone
const JOKER_TIME_MS = 10000;
const HINT_COST = 10;
// Coût de l'indice dans la manche en cours : 10 points, multipliés par le coefficient de la manche (barème en pourcentage)
function hintCost() { return typeof gameFixedPoints === 'function' ? gameFixedPoints(HINT_COST) : HINT_COST; }

let allinKey = null;                               // Question en « tout ou rien » (clé de questionKey)
let hintUsed = { key: null, teams: [] };           // Équipes qui ont vu l'indice de la question
let failedOn = { key: null, teams: [] };           // Équipes qui se sont trompées sur la question (joker vol)
let shieldOffer = {};                              // { équipe: { key, pts } } : points perdus récupérables
let eliminated = new Set();                        // Mort subite : équipes qui ne jouent plus de la manche
let suddenRound = false;
let catchupTeams = null;                           // Rattrapage : seules ces équipes jouent la manche
// Lancés en direct (télécommande) : sur la question affichée ou sur toute la manche ; 'plan' : prévu par le quiz
let suddenScope = null, suddenKey = null;
let catchupScope = null, catchupKey = null;

function resetSpecialsPlus() {
    allinKey = null;
    hintUsed = { key: null, teams: [] };
    failedOn = { key: null, teams: [] };
    shieldOffer = {};
    eliminated = new Set();
    suddenRound = false;
    catchupTeams = null;
    suddenScope = suddenKey = catchupScope = catchupKey = null;
    renderPlusBanner();
}
function specialsPlusState() {
    return { allinKey, hintUsed, failedOn, shieldOffer, eliminated: [...eliminated], suddenRound, catchupTeams, suddenScope, suddenKey, catchupScope, catchupKey };
}
function restoreSpecialsPlus(s) {
    resetSpecialsPlus();
    if (!s || typeof s !== 'object') return;
    allinKey = s.allinKey || null;
    if (s.hintUsed && Array.isArray(s.hintUsed.teams)) hintUsed = s.hintUsed;
    if (s.failedOn && Array.isArray(s.failedOn.teams)) failedOn = s.failedOn;
    if (s.shieldOffer && typeof s.shieldOffer === 'object') shieldOffer = s.shieldOffer;
    eliminated = new Set(Array.isArray(s.eliminated) ? s.eliminated : []);
    suddenRound = !!s.suddenRound;
    catchupTeams = Array.isArray(s.catchupTeams) ? s.catchupTeams : null;
    suddenScope = suddenRound ? s.suddenScope || 'plan' : null;
    suddenKey = suddenRound ? s.suddenKey || null : null;
    catchupScope = catchupTeams ? s.catchupScope || 'plan' : null;
    catchupKey = catchupTeams ? s.catchupKey || null : null;
    renderPlusBanner();
}

// Nouveaux réglages : tout ou rien, mort subite, rattrapage, grand pari final
const specialOnPlusBase = specialOn;
window.specialOn = function (kind) {
    const key = { allin: 'specialAllin', sudden: 'specialSudden', catchup: 'specialCatchup', finalBet: 'finalBet' }[kind];
    if (key) return !!readSettings()[key] && !standActive();
    return specialOnPlusBase(kind);
};

// ---------------------------------------------------------------------------
// TOUT OU RIEN ×3 : points triplés, une erreur coûte autant (sauf mode enfants)
// ---------------------------------------------------------------------------
function isAllinQuestion() { const k = questionKey(); return !!k && allinKey === k; }

function setAllin(on) {
    const k = questionKey();
    if (!k || isAnswerRevealed || on === isAllinQuestion()) return false;
    if (on && !specialOn('allin')) { showToast('Tout ou rien désactivé (Paramètres › Spéciaux).'); return false; }
    if (on && isBonusQuestion()) bonusKey = null;   // Pas de cumul avec le bonus ×2
    allinKey = on ? k : null;
    updateBonusBadge();
    if (on) { Sfx.play('bonus'); showToast('Tout ou rien : points triplés, mais une erreur coûte autant !'); }
    else showToast('Tout ou rien annulé');
    saveGameState();
    syncMaster();
    return true;
}
gameHooks.before('setBonus', function (on) { if (on && isAllinQuestion() && specialOn('bonus')) allinKey = null; });

const bonusFactorPlusBase = bonusFactor;
window.bonusFactor = function () { return isAllinQuestion() ? 3 : bonusFactorPlusBase(); };

const updateBonusBadgePlusBase = updateBonusBadge;
window.updateBonusBadge = function () {
    updateBonusBadgePlusBase();
    const badge = document.querySelector('.q-meta .pts-badge[data-pts]');
    if (!badge) return;
    const on = isAllinQuestion();
    badge.classList.toggle('allin', on);
    if (on) {
        badge.classList.add('bonus');
        badge.textContent = `Tout ou rien ×3 · ${ptsLabel((Number(badge.dataset.pts) || 0) * 3)}`;
    }
};

// Erreur au buzzer : − les points (triplés) de la question
const applyWrongPenaltyPlusBase = applyWrongPenalty;
window.applyWrongPenalty = function (teamName) {
    if (isAllinQuestion() && currentPhase !== 'tiebreak' && !kidsMode() && getTeam(teamName)) {
        return -addPoints(teamName, -getCurrentQuestionPoints());
    }
    return applyWrongPenaltyPlusBase(teamName);
};

// Question sur téléphone : une réponse fausse (sans points) coûte les points triplés
const computeSimResultsPlusBase = computeSimResults;
window.computeSimResults = function () {
    const res = computeSimResultsPlusBase();
    if (isAllinQuestion() && !kidsMode() && sim) {
        const P = gamePoints(sim.q) * 3;
        Object.keys(sim.answers).forEach(t => {
            const r = res[t];
            // Pas sous 0 : on ne retire que ce que l'équipe a
            const lose = -Math.min(P, getTeam(t) ? getTeam(t).score : 0) || 0;
            if (!r) res[t] = { correct: false, points: lose };
            else if (!r.correct && !(r.points > 0)) r.points = lose;
        });
    }
    return res;
};

// ---------------------------------------------------------------------------
// QUI JOUE ? Duel, mort subite et rattrapage écartent des équipes (buzz et réponses refusés)
// ---------------------------------------------------------------------------
const inDuelPlusBase = inDuel;
window.inDuel = function (name) {
    return inDuelPlusBase(name) && !eliminated.has(name) && (!catchupTeams || catchupTeams.includes(name));
};
function outOfPlayLabel(name) {
    if (duel && !duel.includes(name)) return '⚔ Duel en cours : regardez';
    if (eliminated.has(name)) return '💀 Éliminé de la manche';
    if (catchupTeams && !catchupTeams.includes(name)) return '🛟 Rattrapage : regardez';
    return '';
}
// Le téléphone d'une équipe qui ne joue pas reste verrouillé, avec la raison
const stateMessageForPlusBase = stateMessageFor;
window.stateMessageFor = function (teamName) {
    const m = stateMessageForPlusBase(teamName);
    const label = m && ['unlock', 'listen', 'ask'].includes(m.type) ? outOfPlayLabel(teamName) : '';
    if (label) return { type: 'lock', winner: label };
    // Équipe éliminée, bloquée par son erreur : la raison plutôt que « Bloqué »
    if (m && m.type === 'lock' && !m.hand && eliminated.has(teamName)) return { type: 'lock', winner: '💀 Éliminé de la manche' };
    return m;
};
// Équipe éliminée : bloquée à chaque nouvelle question (la question se clôt quand les autres ont échoué)
gameHooks.after('resetBuzzerBlocks', function () {
    eliminated.forEach(name => { const t = getTeam(name); if (t) { t.blocked = true; t.blockedLabel = '💀 Éliminé de la manche'; } });
});
const secondChancePlusBase = secondChanceAvailable;
window.secondChanceAvailable = function (team) { return !!team && !eliminated.has(team.name) && secondChancePlusBase(team); };

// Question sur téléphone : close dès que les équipes qui jouent ont répondu
gameHooks.after('onSimAnswer', function () {
    if (!sim || sim.closed || sim.results) return;
    if (sim.mainClosed) {
        if (Object.keys(sim.extend || {}).every(t => simAnswerDone(t) || !inDuel(t))) closeSimAnswers();
        return;
    }
    // Équipes présentes : téléphone connecté, ou réponse déjà reçue
    const players = (practiceMode ? teams : teams.filter(t => isTeamOnline(t.name) || sim.answers[t.name])).filter(t => inDuel(t.name));
    if (players.length && players.length < teams.length && players.every(t => simAnswerDone(t.name))) closeSimAnswers();
});

// Résultats : vol (une autre équipe s'est trompée), bouclier (points perdus), mort subite
gameHooks.after('recordOutcome', function (teamName, ok, points) {
    const k = outcomeKey();
    if (!k || ok) return;
    if (failedOn.key !== k) failedOn = { key: k, teams: [] };
    if (!failedOn.teams.includes(teamName)) failedOn.teams.push(teamName);
    const team = getTeam(teamName);
    if (points < 0 && team && jokerLeft(team, 'shield') > 0) shieldOffer[teamName] = { key: k, pts: -points };
    if (suddenRound && currentPhase !== 'tiebreak' && !eliminated.has(teamName) && team) {
        eliminated.add(teamName);
        const left = teams.filter(t => !eliminated.has(t.name) && inDuel(t.name));
        showToast(left.length === 1 ? `💀 ${teamName} est éliminé : ${left[0].name} reste seul en lice !` : `💀 Mort subite : ${teamName} ne joue plus de la manche`);
        renderPlusBanner();
        syncMaster();
    }
    refreshJokerOffers();
});

// Début de manche : mort subite et rattrapage prévus dans le quiz
gameHooks.after('startCustomRound', function (index) {
    if (!customGame || currentScreen !== 'c_intro') return;
    const r = customGame.quiz.rounds[index];
    eliminated = new Set();
    suddenRound = false;
    catchupTeams = null;
    if (r) {
        const lines = [];
        suddenScope = suddenKey = catchupScope = catchupKey = null;
        if (r.sudden && specialOn('sudden') && teams.length > 1) {
            suddenRound = true;
            suddenScope = 'plan';
            lines.push(`💀 Mort subite : une erreur et l${words().one === 'joueur' ? 'e joueur' : "'équipe"} ne joue plus de la manche`);
        }
        if (r.catchup && specialOn('catchup') && !duel && !duelPick) {
            if (teams.length < 3) showToast('Rattrapage : il faut au moins 3 équipes, la manche se joue avec tout le monde.');
            else {
                const ranks = computeRanks().map(x => x.name);
                catchupTeams = ranks.slice(-Math.max(1, Math.floor(teams.length / 2)));
                catchupScope = 'plan';
                lines.push(`🛟 Manche de rattrapage : seules ${catchupTeams.join(', ')} jouent`);
            }
        }
        const box = document.querySelector('.transition-screen');
        lines.forEach(text => {
            if (!box) return;
            const p = document.createElement('p');
            p.className = 'round-duel round-plus';
            p.textContent = text;
            box.insertBefore(p, box.querySelector('.btn'));
        });
        if (lines.length && typeof scheduleFit === 'function') scheduleFit();
    }
    renderPlusBanner();
    syncMaster();
});
// Fin de la manche (pas le simple passage d'une partie à l'autre d'une manche mixte)
gameHooks.after('roundEndScreen', function () {
    if (currentScreen !== 'c_end') return;
    releaseEliminated();
    eliminated = new Set();
    suddenRound = false;
    catchupTeams = null;
    suddenScope = suddenKey = catchupScope = catchupKey = null;
    renderPlusBanner();
    syncMaster();
});

function renderPlusBanner() {
    let el = document.getElementById('plus-banner');
    const parts = [];
    if (suddenRound) parts.push(`💀 <b>Mort subite${suddenScope === 'question' ? ' (cette question)' : ''}</b> · ${eliminated.size ? 'éliminés : ' + [...eliminated].map(escapeHtml).join(', ') : 'personne n’est éliminé'}`);
    if (catchupTeams) parts.push(`🛟 <b>Rattrapage${catchupScope === 'question' ? ' (cette question)' : ''}</b> · ${catchupTeams.map(escapeHtml).join(', ')}`);
    if (!parts.length) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'plus-banner'; el.className = 'duel-banner plus-banner'; document.body.appendChild(el); }
    el.innerHTML = parts.join(' <span>·</span> ');
}

// ---------------------------------------------------------------------------
// JOKERS DU TÉLÉPHONE
// ---------------------------------------------------------------------------
function currentHint() {
    const q = currentPhase === 'sim' ? (sim && sim.q) : (typeof currentQuestionObject === 'function' ? currentQuestionObject() : null);
    return q && typeof q.hint === 'string' ? q.hint.trim() : '';
}
function hintUsedFor(name) { const k = questionKey(); return !!k && hintUsed.key === k && hintUsed.teams.includes(name); }

const JOKER_READY = {
    // Temps : question sur téléphone pas encore finie, minuteur en marche
    time: team => currentPhase === 'sim' && !!sim && !sim.closed && !sim.results && !sim.mainClosed && qTimer.total > 0 && !qTimer.expired
        && !simAnswerDone(team.name) && !(sim.extend && sim.extend[team.name]) && !pauseState,
    // Indice : prévu dans le quiz, question en cours
    hint: team => !!questionKey() && !isAnswerRevealed && !!currentHint() && !hintUsedFor(team.name) && !team.blocked && !pauseState
        && (currentPhase === 'sim' ? !!sim && !sim.closed && !simAnswerDone(team.name) : currentBuzzedTeam !== team.name),
    // Vol : une autre équipe s'est trompée, personne n'a la main
    steal: team => ['p1', 'p2_q', 'p3_q'].includes(currentPhase) && isQuestionActive && !isAnswerRevealed && !currentBuzzedTeam && !buzzWindow
        && !readingPhase && !pauseState && !team.blocked && !(team.penaltyUntil > Date.now()) && !standActive()
        && failedOn.key === outcomeKey() && failedOn.teams.some(n => n !== team.name) && !failedOn.teams.includes(team.name),
    // Bouclier : juste après une erreur qui a coûté des points, sur la même question
    shield: team => !!shieldOffer[team.name] && shieldOffer[team.name].key === outcomeKey()
};
function plusJokerReady(team, kind) {
    return !!team && jokerLeft(team, kind) > 0 && inDuel(team.name) && JOKER_READY[kind](team);
}

function jokerOffersFor(teamName) {
    const team = getTeam(teamName);
    const msg = {
        type: 'jokers',
        offers: PHONE_JOKERS.filter(jokerAllowed).map(k => ({ kind: k, icon: JOKERS[k].icon, label: JOKERS[k].label, left: team ? jokerLeft(team, k) : 0, ready: plusJokerReady(team, k), cost: k === 'hint' ? hintCost() : undefined }))
    };
    const so = shieldOffer[teamName];
    if (so && so.key === outcomeKey()) msg.shieldPts = so.pts;
    if (hintUsedFor(teamName)) msg.hint = currentHint();
    return msg;
}

// ---------------------------------------------------------------------------
// TEMPS RÉSERVÉ AU VOL : après une erreur au buzzer, les buzzers restent fermés quelques secondes
// (réglage « stealWait ») ; seules les équipes qui ont un joker vol peuvent prendre la main.
// ---------------------------------------------------------------------------
let stealWait = null;   // { key, until, timer }
function stealWaitActive() { return !!stealWait; }
function clearStealWait() { if (stealWait) { clearTimeout(stealWait.timer); stealWait = null; } }
function stealWaitLeft() { return stealWait ? Math.max(0, Math.ceil((stealWait.until - Date.now()) / 1000)) : 0; }

const reopenAfterMissStealBase = reopenAfterMiss;
window.reopenAfterMiss = function () {
    clearStealWait();
    const secs = Number(readSettings().stealWait) || 0;
    const thief = teams.some(t => plusJokerReady(t, 'steal') && (practiceMode || isTeamOnline(t.name)));
    if (!secs || !thief || !['p1', 'p3_q'].includes(currentPhase)) return reopenAfterMissStealBase();
    stealWait = { key: outcomeKey(), until: Date.now() + secs * 1000, timer: setTimeout(endStealWait, secs * 1000) };
    showToast(`🦊 Vol possible : ${secs} s pour les équipes qui ont un joker vol`);
    Object.keys(connections).forEach(n => sendStateTo(n));
    refreshJokerOffers();
};
function endStealWait() {
    if (!stealWait) return;
    if (pauseState) { stealWait.timer = setTimeout(endStealWait, 500); return; }
    const k = stealWait.key;
    stealWait = null;
    if (k !== outcomeKey() || !isQuestionActive || currentBuzzedTeam || isAnswerRevealed) return;
    reopenAfterMissStealBase();
    syncMaster();
}
gameHooks.before('revealAnswer', clearStealWait);
gameHooks.before('goToNextQuestion', clearStealWait);

const lastOffers = {};
function refreshJokerOffers() {
    if (typeof connections === 'undefined') return;
    Object.keys(connections).forEach(name => {
        const msg = jokerOffersFor(name);
        const json = JSON.stringify(msg);
        if (lastOffers[name] === json) return;
        lastOffers[name] = json;
        sendToTeam(name, msg);
    });
}
setInterval(refreshJokerOffers, 1000);
gameHooks.after('triggerBuzzPopup', refreshJokerOffers);
gameHooks.after('afterRenderView', refreshJokerOffers);
gameHooks.after('closeSimAnswers', refreshJokerOffers);

// Reconnexion d'un téléphone : ses jokers avec le reste de l'état
const extraStateMessagesForPlusBase = extraStateMessagesFor;
window.extraStateMessagesFor = function (teamName) {
    const out = extraStateMessagesForPlusBase(teamName);
    const msg = jokerOffersFor(teamName);
    lastOffers[teamName] = JSON.stringify(msg);
    out.push(msg);
    return out;
};

function useJokerOnce(team, kind, toast) {
    useTeamJoker(team, kind);
    recordJoker(team.name);
    Sfx.play('joker');
    showToast(toast);
}

const onJokerRequestPlusBase = onJokerRequest;
window.onJokerRequest = function (teamName, data) {
    if (!data || !PHONE_JOKERS.includes(data.kind)) return onJokerRequestPlusBase(teamName, data);
    const team = getTeam(teamName);
    if (!team || !plusJokerReady(team, data.kind)) { if (team) { sendStateTo(teamName); } return; }
    const who = `${team.emoji} ${team.name}`;
    switch (data.kind) {
        case 'time':
            if (!sim.extend) sim.extend = {};
            sim.extend[teamName] = true;
            useJokerOnce(team, 'time', `⏱ +10 s pour ${who}`);
            sendToTeam(teamName, personalTimer());
            break;
        case 'hint':
            if (hintUsed.key !== questionKey()) hintUsed = { key: questionKey(), teams: [] };
            hintUsed.teams.push(teamName);
            const cost = hintCost();
            addPoints(teamName, -cost);
            useJokerOnce(team, 'hint', `💡 Indice pour ${who} (−${cost} pt${cost > 1 ? 's' : ''})`);
            updateScoreboard();
            notifyPhonesScores();
            break;
        case 'steal':
            clearStealWait();
            useJokerOnce(team, 'steal', `🦊 ${who} vole la main !`);
            buzzQueue = buzzQueue.filter(n => n !== teamName);
            triggerBuzzPopup(teamName);
            break;
        case 'shield': {
            const pts = shieldOffer[teamName].pts;
            delete shieldOffer[teamName];
            addPoints(teamName, pts);
            useJokerOnce(team, 'shield', `🛡 Bouclier : ${who} récupère ${ptsLabel(pts)}`);
            updateScoreboard();
            notifyPhonesScores();
            break;
        }
    }
    sendStateTo(teamName);
    refreshJokerOffers();
    saveGameState();
    syncMaster();
};

// --- Joker temps : la question reste ouverte 10 s de plus pour les équipes qui l'ont pris
function personalTimer() {
    if (sim && sim.mainClosed) {
        return { type: 'timer', total: JOKER_TIME_MS / 1000, remaining: Math.max(0, Math.round(sim.extendUntil - performance.now())), running: true, expired: false };
    }
    const base = timerMessage();
    return Object.assign({}, base, { total: base.total + JOKER_TIME_MS / 1000, remaining: base.remaining + JOKER_TIME_MS, expired: false });
}
function extendedTeams() { return sim && sim.extend ? Object.keys(sim.extend) : []; }
gameHooks.after('timerChanged', function () {
    if (currentPhase !== 'sim' || !sim || sim.closed) return;
    extendedTeams().forEach(t => sendToTeam(t, personalTimer()));
});
gameHooks.before('onTimerExpired', function () {
    if (currentPhase !== 'sim' || !sim || sim.closed || sim.results || sim.mainClosed) return;
    const ext = extendedTeams().filter(t => !simAnswerDone(t) && getTeam(t));
    if (!ext.length) return;
    qTimer.lastTick = 0;
    Sfx.play('timeup');
    sim.mainClosed = true;
    sim.extendUntil = performance.now() + JOKER_TIME_MS;
    // Les autres équipes ont fini : leur sélection non validée devient leur réponse
    if (sim.drafts) Object.keys(sim.drafts).forEach(t => {
        if (sim.extend[t] || sim.answers[t] || !getTeam(t)) return;
        sim.answers[t] = { value: sim.drafts[t], elapsed: sim.durationMs, auto: true };
        delete sim.drafts[t];
    });
    const qid = sim.qid;
    sim.extendTimer = setTimeout(() => { if (sim && sim.qid === qid && !sim.closed) closeSimAnswers(); }, JOKER_TIME_MS);
    showToast(`⏱ Temps de rab : ${ext.join(', ')}`);
    Object.keys(connections).forEach(sendStateTo);
    ext.forEach(t => sendToTeam(t, personalTimer()));
    updateSimStatus();
    syncMaster();
    return false;
});
gameHooks.before('closeSimAnswers', function () { if (sim && sim.extendTimer) { clearTimeout(sim.extendTimer); sim.extendTimer = null; } });
gameHooks.before('onSimAnswer', function (teamName) {
    if (sim && sim.mainClosed && !(sim.extend && sim.extend[teamName])) { sendStateTo(teamName); return false; }
});
gameHooks.before('onSimDraft', function (teamName) {
    if (sim && sim.mainClosed && !(sim.extend && sim.extend[teamName])) return false;
});
const simMessageForPlusBase = simMessageFor;
window.simMessageFor = function (teamName) {
    const m = simMessageForPlusBase(teamName);
    if (m && m.type === 'ask' && sim && sim.mainClosed && !(sim.extend && sim.extend[teamName])) m.closed = true;
    if (m && m.type === 'ask' && isAllinQuestion()) m.allin = true;   // Annoncé sur le téléphone
    return m;
};

// ---------------------------------------------------------------------------
// SPÉCIAUX PRÉVUS : tout ou rien (question), grand pari final (dernière question de la partie)
// ---------------------------------------------------------------------------
function isLastQuestion() {
    if (customGame) {
        if (customGame.roundIndex !== customGame.quiz.rounds.length - 1) return false;
        if (customGame.segments && customGame.segIndex < customGame.segments.length - 1) return false;
        return typeof nextQuestionPreview === 'function' && !nextQuestionPreview();
    }
    return currentPhase === 'p3_q' && !!QUESTIONS && !!QUESTIONS.phase3 && currentQuestionIndex === QUESTIONS.phase3.length - 1;
}
const applyPlannedSpecialsPlusBase = applyPlannedSpecials;
window.applyPlannedSpecials = function () {
    const k = questionKey();
    const fresh = !!k && k !== plannedAppliedKey && !isRestoring && !isAnswerRevealed;
    applyPlannedSpecialsPlusBase();
    if (!fresh) return;
    if (plannedSpecial() === 'allin' && specialOn('allin') && !isAllinQuestion()) setAllin(true);
    if (specialOn('finalBet') && specialOn('bets') && !bets && teams.length > 1 && isLastQuestion() && openBets(true)) {
        bets.final = true;
        renderBetBanner();
        showToast('🎲 Grand pari final : misez sur votre téléphone avant la dernière question !');
    }
};
gameHooks.after('renderBetBanner', function () {
    const el = document.getElementById('bet-banner');
    if (el && bets && bets.final && !el.querySelector('.final-tag')) el.insertAdjacentHTML('afterbegin', '<b class="final-tag">Grand pari final</b>');
});

// ---------------------------------------------------------------------------
// TÉLÉCOMMANDE ET CLAVIER
// ---------------------------------------------------------------------------
const handleMasterCommandPlusBase = handleMasterCommand;
window.handleMasterCommand = function (data) {
    if (data && data.action === 'allin') { setAllin(typeof data.on === 'boolean' ? data.on : !isAllinQuestion()); return; }
    if (data && data.action === 'sudden') { setLiveSudden(!!data.on, data.scope === 'question' ? 'question' : 'round'); return; }
    if (data && data.action === 'catchup') { setLiveCatchup(!!data.on, data.scope === 'question' ? 'question' : 'round'); return; }
    return handleMasterCommandPlusBase(data);
};
const extrasMasterInfoPlusBase = extrasMasterInfo;
window.extrasMasterInfo = function () {
    const info = extrasMasterInfoPlusBase();
    info.specials.allin = specialOn('allin');
    info.allin = isAllinQuestion();
    info.eliminated = [...eliminated];
    info.sudden = suddenRound;
    info.catchup = catchupTeams;
    info.specials.sudden = specialOn('sudden');
    info.specials.catchup = specialOn('catchup');
    info.suddenScope = suddenRound ? suddenScope : null;
    info.catchupScope = catchupTeams ? catchupScope : null;
    info.liveRound = !!liveRoundId();
    info.liveQuestion = !!questionKey() && !isAnswerRevealed;
    info.finalBet = !!(bets && bets.final);
    return info;
};

HOST_KEYS.splice(HOST_KEYS.findIndex(k => k[0] === 'J'), 0, ['X', 'Tout ou rien ×3 sur la question']);
document.addEventListener('keydown', e => {
    if (e.code !== 'KeyX' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    e.preventDefault();
    setAllin(!isAllinQuestion());
});

// ---------------------------------------------------------------------------
// MORT SUBITE ET RATTRAPAGE EN DIRECT (télécommande › Spéciaux) : sur la question affichée ou toute la manche
// ---------------------------------------------------------------------------
// Manche en cours : la manche du quiz, ou la phase du quiz de base (1, 2, 3, départage)
function liveRoundId() {
    if (customGame && customGame.roundIndex != null && currentPhase && currentPhase !== 'podium') return 'c' + customGame.roundIndex;
    const ph = String(currentPhase || '').split('_')[0];
    return ['p1', 'p2', 'p3', 'tiebreak', 'sim'].includes(ph) ? ph : null;
}
// Clé de portée : la question (si elle n'est pas encore affichée, ce sera la prochaine) ou la manche
function liveScopeKey(scope) { return scope === 'question' ? (isAnswerRevealed ? null : questionKey()) : liveRoundId(); }

// Les équipes éliminées ne restent pas bloquées quand la mort subite s'arrête
function releaseEliminated() {
    eliminated.forEach(name => {
        const t = getTeam(name);
        if (t && t.blockedLabel === '💀 Éliminé de la manche') { t.blocked = false; t.blockedLabel = ''; }
    });
}
function refreshAfterLive() {
    renderPlusBanner();
    if (typeof connections === 'object') Object.keys(connections).forEach(n => { try { sendStateTo(n); } catch (e) { } });
    saveGameState();
    syncMaster();
}

function setLiveSudden(on, scope) {
    if (!on) {
        if (!suddenRound) return false;
        releaseEliminated();
        eliminated = new Set();
        suddenRound = false;
        suddenScope = suddenKey = null;
        showToast('💀 Mort subite arrêtée');
        refreshAfterLive();
        return true;
    }
    if (!specialOn('sudden')) { showToast('Mort subite désactivée (Paramètres › Spéciaux).'); return false; }
    if (teams.length < 2) { showToast('Mort subite : il faut au moins 2 équipes.'); return false; }
    if (scope === 'round' && !liveRoundId()) { showToast('Mort subite : lancez-la pendant une manche.'); return false; }
    releaseEliminated();
    eliminated = new Set();
    suddenRound = true;
    suddenScope = scope;
    suddenKey = liveScopeKey(scope);
    Sfx.play('bonus');
    showToast(`💀 Mort subite ${scope === 'question' ? (suddenKey ? 'sur cette question' : 'sur la prochaine question') : 'pour toute la manche'} : une erreur et l${words().one === 'joueur' ? 'e joueur' : "'équipe"} ne joue plus !`);
    refreshAfterLive();
    return true;
}

function setLiveCatchup(on, scope) {
    if (!on) {
        if (!catchupTeams) return false;
        catchupTeams = null;
        catchupScope = catchupKey = null;
        showToast('🛟 Rattrapage arrêté : tout le monde rejoue');
        refreshAfterLive();
        return true;
    }
    if (!specialOn('catchup')) { showToast('Rattrapage désactivé (Paramètres › Spéciaux).'); return false; }
    if (teams.length < 3) { showToast('Rattrapage : il faut au moins 3 équipes.'); return false; }
    if (duel || duelPick) { showToast('Rattrapage impossible pendant un duel.'); return false; }
    if (scope === 'round' && !liveRoundId()) { showToast('Rattrapage : lancez-le pendant une manche.'); return false; }
    const ranks = computeRanks().map(x => x.name);
    catchupTeams = ranks.slice(-Math.max(1, Math.floor(teams.length / 2)));
    catchupScope = scope;
    catchupKey = liveScopeKey(scope);
    // Une équipe qui a la main sans être du rattrapage la garde : la décision en cours n'est pas annulée
    Sfx.play('bonus');
    showToast(`🛟 Rattrapage ${scope === 'question' ? (catchupKey ? 'sur cette question' : 'sur la prochaine question') : 'pour toute la manche'} : seules ${catchupTeams.join(', ')} jouent`);
    refreshAfterLive();
    return true;
}

// Fin automatique : question suivante, ou autre manche
function expireLiveSpecials() {
    let changed = false;
    const check = (scope, key) => {
        if (scope === 'question') {
            const k = questionKey();
            if (!key) return k && !isAnswerRevealed ? { bind: k } : null;
            return k === key ? null : { end: true };
        }
        if (scope === 'round') return liveRoundId() === key ? null : { end: true };
        return null;
    };
    if (suddenRound) {
        const r = check(suddenScope, suddenKey);
        if (r && r.bind) suddenKey = r.bind;
        else if (r && r.end) { releaseEliminated(); eliminated = new Set(); suddenRound = false; suddenScope = suddenKey = null; changed = true; }
    }
    if (catchupTeams) {
        const r = check(catchupScope, catchupKey);
        if (r && r.bind) catchupKey = r.bind;
        else if (r && r.end) { catchupTeams = null; catchupScope = catchupKey = null; changed = true; }
    }
    if (changed) refreshAfterLive();
}
gameHooks.after('afterRenderView', expireLiveSpecials);
