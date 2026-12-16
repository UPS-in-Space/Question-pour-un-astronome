// js/game-extras.js : fonctions de jeu en plus sur l'écran principal
// Paris, duel, version enfants, musique d'ambiance, remontée du classement entre deux manches, écran d'attente,
// diplômes et carte souvenir, historique des parties et tournoi, questions déjà jouées, écran de veille,
// journal d'erreurs, données consommées (télécommande), aide des raccourcis.
// ---------------------------------------------------------------------------
// Chargé après js/host-tools.js. Tout reste sur cet ordinateur (localStorage) : aucun serveur n'est nécessaire.
// ---------------------------------------------------------------------------
'use strict';

// =====================================================================
// JOURNAL D'ERREURS (téléchargeable après la soirée)
// =====================================================================
const errorLog = [];
function logError(kind, msg) {
    errorLog.push({ t: new Date().toISOString(), kind, msg: String(msg).slice(0, 800), screen: typeof currentScreen !== 'undefined' ? currentScreen : '' });
    if (errorLog.length > 300) errorLog.shift();
}
window.addEventListener('error', e => logError('erreur', `${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})`));
window.addEventListener('unhandledrejection', e => logError('promesse', e.reason && (e.reason.stack || e.reason.message) || e.reason));
(function () {
    const base = console.error.bind(console);
    console.error = (...a) => { logError('console', a.map(x => x && x.stack ? x.stack : (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ')); base(...a); };
    const warn = console.warn.bind(console);
    console.warn = (...a) => { logError('avertissement', a.map(String).join(' ')); warn(...a); };
})();

function downloadErrorLog() {
    const lines = [
        `Journal - Questions pour un Astronome ${typeof APP_VERSION !== 'undefined' ? APP_VERSION : ''}`,
        `Date : ${new Date().toLocaleString('fr-FR')}`,
        `Navigateur : ${navigator.userAgent}`,
        `Équipes : ${teams.map(t => `${t.name} (${t.score} pts${isTeamOnline(t.name) ? '' : ', hors ligne'})`).join(', ') || 'aucune'}`,
        `Écran : ${currentScreen}`,
        typeof netStatsSummary === 'function' ? `Réseau : ${JSON.stringify(netStatsSummary())}` : '',
        '',
        errorLog.length ? errorLog.map(e => `[${e.t}] ${e.kind} (${e.screen}) : ${e.msg}`).join('\n') : 'Aucune erreur enregistrée.'
    ];
    downloadText(lines.join('\n'), `journal-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`);
}

// =====================================================================
// VERSION ENFANTS : minuteurs plus longs, pas de points négatifs, gros caractères sur les téléphones
// =====================================================================
function kidsMode() { return !!readSettings().kids; }

const startQuestionTimerBase = startQuestionTimer;
window.startQuestionTimer = function (seconds) {
    if (seconds === undefined) seconds = questionTimerSeconds();
    if (kidsMode() && seconds) seconds = Math.round(seconds * 1.5);
    startQuestionTimerBase(seconds);
};
gameHooks.after('startAnswerTimer', function () {
    if (kidsMode()) {
        aTimer.total = Math.round(aTimer.total * 1.5);
        aTimer.deadline = performance.now() + aTimer.total * 1000;
        answerTimerChanged();
    }
});
const wrongPenaltyBase = wrongAnswerPenaltyMode;
window.wrongAnswerPenaltyMode = function () { return kidsMode() ? 0 : wrongPenaltyBase(); };

const featuresMessageBase = featuresMessage;
window.featuresMessage = function () { return Object.assign(featuresMessageBase(), { kids: kidsMode() }); };

// =====================================================================
// PARIS : avant une question, chaque équipe mise une partie de ses points
// Bonne réponse : + la mise ; mauvaise réponse : − la mise ; pas de réponse : rien
// =====================================================================
let bets = null;   // { open, key, stakes: { équipe: mise }, settled: Set }

function betsAvailable() { return !!teams.length && specialOn('bets'); }

// planned : ouverts par le quiz (question pariée prévue dans l'éditeur)
function openBets(planned) {
    if (bets) return false;
    if (!betsAvailable()) { showToast('Paris désactivés (Paramètres › Spéciaux).'); return false; }
    bets = { open: true, key: null, stakes: {}, settled: new Set(), planned: !!planned };
    teams.forEach(t => sendToTeam(t.name, betMessageFor(t.name)));
    renderBetBanner();
    showToast('Paris ouverts : les équipes misent sur leur téléphone.');
    syncMaster();
    return true;
}

function closeBets(cancel) {
    if (!bets) return;
    if (cancel) { bets = null; showToast('Paris annulés.'); }
    else {
        bets.open = false;
        // La mise porte sur la question affichée, sinon sur la suivante (clé fixée au premier résultat)
        bets.key = questionKey() && !isAnswerRevealed ? outcomeKey() : null;
    }
    teams.forEach(t => sendToTeam(t.name, betMessageFor(t.name)));
    renderBetBanner();
    syncMaster();
}

function betMax(teamName) { const t = getTeam(teamName); return t ? Math.max(0, t.score) : 0; }

function betMessageFor(teamName) {
    if (!bets || !bets.open) return { type: 'bet', open: false, stake: bets ? bets.stakes[teamName] || 0 : 0 };
    return { type: 'bet', open: true, max: betMax(teamName), stake: bets.stakes[teamName] || 0 };
}

function onTeamBet(teamName, amount) {
    if (!bets || !bets.open || !getTeam(teamName)) return;
    const n = Math.max(0, Math.min(betMax(teamName), Math.round(Number(amount) || 0)));
    bets.stakes[teamName] = n;
    sendToTeam(teamName, betMessageFor(teamName));
    renderBetBanner();
    syncMaster();
    if (teams.every(t => bets.stakes[t.name] != null || !isTeamOnline(t.name))) closeBets();
}

function renderBetBanner() {
    let el = document.getElementById('bet-banner');
    if (!bets) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'bet-banner'; el.className = 'bet-banner'; document.body.appendChild(el); }
    const n = Object.keys(bets.stakes).length;
    el.innerHTML = bets.open
        ? `🎲 <b>Paris ouverts</b> · ${n} / ${teams.length} ${words().many} ${n > 1 ? 'ont' : 'a'} misé <button class="btn btn-ghost btn-sm" onclick="closeBets()">Clore les paris</button>`
        : `🎲 <b>Question pariée</b> · ${teams.filter(t => bets.stakes[t.name]).map(t => `${t.emoji} ${escapeHtml(t.name)} ${bets.stakes[t.name]}`).join(' · ') || 'aucune mise'}`;
}

// Le résultat d'une équipe sur la question pariée règle sa mise
gameHooks.after('recordOutcome', function (teamName, ok) {
    if (!bets || bets.open) return;
    const k = outcomeKey();
    if (!k) return;
    if (!bets.key) bets.key = k;
    if (bets.key !== k || bets.settled.has(teamName)) return;
    const stake = bets.stakes[teamName] || 0;
    if (!stake) return;
    bets.settled.add(teamName);
    const got = addPoints(teamName, ok ? stake : -stake);
    showToast(`🎲 ${teamName} : ${got >= 0 ? '+' : '−'}${Math.abs(got)} (pari)`);
    updateScoreboard();
    notifyPhonesScores();
});
// Question suivante : la mise est réglée (ou perdue de vue), le pari s'arrête
gameHooks.before('goToNextQuestion', function () {
    if (bets && bets.open && bets.planned) { closeBets(true); return; }
    if (bets && !bets.open && bets.key) { bets = null; renderBetBanner(); teams.forEach(t => sendToTeam(t.name, { type: 'bet', open: false, stake: 0 })); syncMaster(); }
});
// Premier buzz accepté, ou fin des réponses sur téléphone : les mises sont closes
gameHooks.before('handleIncomingBuzz', function () {
    if (bets && bets.open && isQuestionActive && !readingPhase && !pauseState) closeBets();
});
gameHooks.before('closeSimAnswers', function () { if (bets && bets.open) closeBets(); });

// =====================================================================
// DUEL : deux équipes s'affrontent, les autres regardent
// =====================================================================
let duel = null;   // [équipeA, équipeB]
let duelFromRound = false;   // Duel lancé par une manche du quiz (s'arrête avec elle)
let duelPick = false;        // Manche en duel « au choix de l'animateur » : choix attendu

function startDuel(a, b) {
    if (!getTeam(a) || !getTeam(b) || a === b) return false;
    if (!specialOn('duel')) { showToast('Duel désactivé (Paramètres › Spéciaux).'); return false; }
    duel = [a, b];
    duelPick = false;
    renderDuelBanner();
    showToast(`Duel : ${a} contre ${b}`);
    syncMaster();
    return true;
}
function stopDuel() { duel = null; duelFromRound = false; duelPick = false; renderDuelBanner(); syncMaster(); }
function inDuel(name) { return !duel || duel.includes(name); }
function renderDuelBanner() {
    let el = document.getElementById('duel-banner');
    if (!duel) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'duel-banner'; el.className = 'duel-banner'; document.body.appendChild(el); }
    const t = duel.map(getTeam);
    el.innerHTML = `⚔ <b>Duel</b> ${t[0] ? t[0].emoji : ''} ${escapeHtml(duel[0])} <span>contre</span> ${t[1] ? t[1].emoji : ''} ${escapeHtml(duel[1])}`;
}
// Hors duel : buzz et réponses refusés (le téléphone reçoit l'état réel)
gameHooks.before('handleIncomingBuzz', function (teamName, conn) {
    if (!inDuel(teamName)) { if (conn) sendStateTo(teamName); return false; }
});
gameHooks.before('onSimAnswer', function (teamName) {
    if (!inDuel(teamName)) { sendStateTo(teamName); return false; }
});
gameHooks.after('onSimAnswer', () => syncMaster());   // La télécommande coche l'équipe qui a répondu
// Pendant un duel, la question se clôt quand les deux duellistes ont répondu
const closeCheckTeams = () => duel ? teams.filter(t => duel.includes(t.name)) : null;

// =====================================================================
// MUSIQUE D'AMBIANCE (générée : aucun fichier, aucun droit d'auteur)
// =====================================================================
const music = { ctx: null, gain: null, voices: [], chord: 0, timer: null, level: 0 };
const MUSIC_CHORDS = [[220, 261.6, 329.6], [174.6, 220, 261.6], [196, 246.9, 293.7], [164.8, 207.7, 246.9]];
const MUSIC_SCREENS = ['teams', 'rules', 'c_end', 'c_intro', 'stats'];

function musicWanted() {
    const v = Number(readSettings().music) || 0;
    if (!v) return 0;
    const paused = typeof pauseState !== 'undefined' && !!pauseState;
    return paused || MUSIC_SCREENS.includes(currentScreen) ? v / 100 : 0;
}

function musicEnsure() {
    if (music.ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
        music.ctx = new AC();
        music.gain = music.ctx.createGain();
        music.gain.gain.value = 0;
        const filter = music.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 900;
        music.gain.connect(filter).connect(music.ctx.destination);
        for (let i = 0; i < 3; i++) {
            const o = music.ctx.createOscillator();
            o.type = i === 0 ? 'sine' : 'triangle';
            const g = music.ctx.createGain();
            g.gain.value = i === 0 ? 0.5 : 0.25;
            o.connect(g).connect(music.gain);
            o.start();
            music.voices.push(o);
        }
        // Léger vibrato : un son « spatial »
        const lfo = music.ctx.createOscillator(), lg = music.ctx.createGain();
        lfo.frequency.value = 0.15; lg.gain.value = 3;
        lfo.connect(lg); music.voices.forEach(v => lg.connect(v.detune));
        lfo.start();
        musicChord();
        return true;
    } catch (e) { music.ctx = null; return false; }
}

function musicChord() {
    if (!music.ctx) return;
    const chord = MUSIC_CHORDS[music.chord++ % MUSIC_CHORDS.length];
    const t = music.ctx.currentTime;
    music.voices.forEach((v, i) => v.frequency.setTargetAtTime(chord[i] / 2, t, 1.5));
}

function musicUpdate() {
    const want = musicWanted();
    if (!want && !music.ctx) return;
    if (!musicEnsure()) return;
    if (music.ctx.state === 'suspended' && want) music.ctx.resume().catch(() => { });
    const level = want * 0.12;
    if (Math.abs(level - music.level) > 0.001) {
        music.gain.gain.setTargetAtTime(level, music.ctx.currentTime, 0.8);
        music.level = level;
    }
}
setInterval(() => { musicUpdate(); if (music.level) musicChord(); }, 8000);
setInterval(musicUpdate, 1000);
['pointerdown', 'keydown'].forEach(t => window.addEventListener(t, () => { if (music.ctx && music.ctx.state === 'suspended' && musicWanted()) music.ctx.resume().catch(() => { }); }, { capture: true }));

// =====================================================================
// ÉCRAN D'ATTENTE : titre de la soirée et nombre d'équipes
// =====================================================================
gameHooks.after('showTeamSetup', function () {
    const head = document.querySelector('.screen-head');
    if (head && !head.querySelector('.lobby-title')) {
        const title = customGame ? customGame.quiz.meta.title : (window.QPA && QPA.config.association.name ? 'Soirée ' + QPA.config.association.name : '');
        if (title) head.insertAdjacentHTML('afterbegin', `<span class="lobby-title">${escapeHtml(title)}</span>`);
        head.insertAdjacentHTML('beforeend', `<span class="lobby-count" id="lobby-count"></span>`);
    }
    renderLobbyCount();
});
gameHooks.after('renderTeamList', () => { renderLobbyCount(); screensaverWake(); });
function renderLobbyCount() {
    const el = document.getElementById('lobby-count');
    if (!el) return;
    const on = teams.filter(t => isTeamOnline(t.name)).length;
    el.textContent = teams.length ? `${teams.length} ${teams.length > 1 ? words().many : words().one} · ${on} en ligne` : '';
}

// =====================================================================
// REMONTÉE DU CLASSEMENT ENTRE DEUX MANCHES (quiz personnalisé)
// =====================================================================
let climbBefore = null;
gameHooks.before('startCustomRound', () => { climbBefore = computeRanks().map(r => r.name); });
gameHooks.after('roundEndScreen', function () {
    if (currentScreen !== 'c_end' || !teams.length) return;
    const box = document.querySelector('.transition-screen');
    if (!box || box.querySelector('.climb')) return;
    const now = computeRanks();
    const before = climbBefore || now.map(r => r.name);
    const rows = now.map((r, i) => {
        const t = getTeam(r.name);
        const was = before.indexOf(r.name);
        const delta = was < 0 ? 0 : was - i;
        return `<li style="--from:${(was < 0 ? i : was) - i}"><span class="climb-rank">${r.rank}</span><span class="climb-name">${t ? t.emoji : ''} ${escapeHtml(r.name)}</span>
            ${delta > 0 ? `<em class="up">▲ ${delta}</em>` : delta < 0 ? `<em class="down">▼ ${-delta}</em>` : '<em></em>'}<b>${ptsLabel(r.score)}</b></li>`;
    }).join('');
    const btn = box.querySelector('.btn');
    const ol = document.createElement('ol');
    ol.className = 'climb';
    ol.innerHTML = rows;
    box.insertBefore(ol, btn);
    requestAnimationFrame(() => requestAnimationFrame(() => ol.classList.add('go')));
    if (typeof scheduleFit === 'function') scheduleFit();
});

// =====================================================================
// HISTORIQUE DES PARTIES, TOURNOI, QUESTIONS DÉJÀ JOUÉES
// =====================================================================
const HISTORY_KEY = 'qpa_history';
const TOURNAMENT_KEY = 'qpa_tournament';
const PLAYED_KEY = 'qpa_played';

// Parties jouées avant le passage aux points ×10 (questions à 10, 20, 30 au lieu de 1, 2, 3) : leurs scores sont
// multipliés par 10 à la lecture, pour que l'historique et les tournois restent comparables.
const SCALE10_SINCE = Date.UTC(2026, 11, 7, 20, 0);   // 7 décembre 2026, 21 h (heure de Paris)
function historyScale(g) { return g.scale || (g.at && g.at < SCALE10_SINCE ? 1 : 10); }
function gameHistory() {
    const h = storageGet(HISTORY_KEY);
    if (!Array.isArray(h)) return [];
    return h.map(g => {
        if (historyScale(g) !== 1 || !Array.isArray(g.teams)) return g;
        return Object.assign({}, g, { scale: 10, teams: g.teams.map(t => Object.assign({}, t, { score: (Number(t.score) || 0) * 10 })) });
    });
}
function currentTournament() { return String(storageGet(TOURNAMENT_KEY) || ''); }

let historySavedFor = null;
gameHooks.after('showPodium', function () {
    addSouvenirButtons();
    // Une seule entrée par partie (le podium peut être réaffiché depuis les statistiques)
    const sig = roomCode + '|' + teams.map(t => t.name + t.score).join(',');
    if (historySavedFor === sig || practiceMode || !teams.length) return;
    historySavedFor = sig;
    const list = gameHistory();
    list.push({
        at: Date.now(),
        scale: 10,                    // Points ×10 (questions à 10, 20, 30)
        total: typeof scoreTotal === 'function' ? scoreTotal() : 0,   // Partie notée sur un total (barème en pourcentage), 0 sinon
        quiz: customGame ? customGame.quiz.meta.title : 'Quiz de base',
        tournament: currentTournament(),
        teams: computeRanks().map(r => ({ name: r.name, score: r.score, rank: r.rank }))
    });
    storageSet(HISTORY_KEY, list.slice(-200));
});

function tournamentTotals(name) {
    const tot = {};
    gameHistory().filter(g => g.tournament === name).forEach(g => g.teams.forEach(t => {
        const k = t.name.trim().toLowerCase();
        tot[k] = tot[k] || { name: t.name, score: 0, games: 0, wins: 0 };
        tot[k].score += t.score; tot[k].games++; if (t.rank === 1) tot[k].wins++;
    }));
    return Object.values(tot).sort((a, b) => b.score - a.score);
}

function showHistory() {
    const list = gameHistory().slice().reverse();
    const tour = currentTournament();
    const tours = [...new Set(gameHistory().map(g => g.tournament).filter(Boolean))];
    const totals = tour ? tournamentTotals(tour) : [];
    const box = document.createElement('div');
    box.className = 'gx-overlay';
    box.id = 'history-overlay';
    box.innerHTML = `
        <div class="gx-sheet">
            <div class="gx-head"><h2>Historique des parties</h2><button class="btn btn-ghost" onclick="document.getElementById('history-overlay').remove()">Fermer</button></div>
            <section class="gx-section">
                <h3>Tournoi</h3>
                <p class="muted">Les parties terminées s'ajoutent au tournoi en cours ; le classement cumule les points de chaque ${words().one} (même nom).</p>
                <form class="gx-row" onsubmit="setTournament(this.elements.t.value); return false;">
                    <input name="t" class="field" maxlength="60" placeholder="Nom du tournoi (vide = aucun)" value="${escapeHtml(tour)}" list="tour-list">
                    <datalist id="tour-list">${tours.map(t => `<option value="${escapeHtml(t)}">`).join('')}</datalist>
                    <button class="btn btn-secondary" type="submit">Choisir</button>
                </form>
                ${tour ? (totals.length ? `<ol class="gx-rank">${totals.map((t, i) => `<li><span>${i + 1}. ${escapeHtml(t.name)}</span><small>${t.games} partie${t.games > 1 ? 's' : ''}${t.wins ? ` · ${t.wins} victoire${t.wins > 1 ? 's' : ''}` : ''}</small><b>${ptsLabel(t.score)}</b></li>`).join('')}</ol>` : '<p class="muted">Aucune partie terminée dans ce tournoi pour le moment.</p>') : ''}
            </section>
            <section class="gx-section">
                <h3>Parties jouées sur cet ordinateur</h3>
                ${list.length ? `<ol class="gx-games">${list.slice(0, 60).map(g => `<li><b>${new Date(g.at).toLocaleDateString('fr-FR')}</b> · ${escapeHtml(g.quiz)}${g.tournament ? ` · <i>${escapeHtml(g.tournament)}</i>` : ''}<br><small>${g.teams.slice(0, 5).map(t => `${t.rank}. ${escapeHtml(t.name)} (${t.score}${g.total ? ' / ' + g.total : ''})`).join(' · ')}</small></li>`).join('')}</ol>` : '<p class="muted">Aucune partie terminée pour le moment.</p>'}
            </section>
            <section class="gx-section">
                <h3>Questions déjà jouées</h3>
                <p class="muted">${playedSet().size} question${playedSet().size > 1 ? 's' : ''} retenue${playedSet().size > 1 ? 's' : ''} (réglage « Éviter les questions déjà jouées »).</p>
                <div class="gx-row">
                    <button class="btn btn-ghost" onclick="resetPlayed(); this.closest('.gx-section').querySelector('p').textContent = 'Liste vidée : nouveau public.'">Nouveau public</button>
                    <button class="btn btn-ghost" onclick="uiConfirm('Effacer tout l\\'historique des parties ?', { ok: 'Effacer', danger: true }).then(ok => { if (ok) { storageRemove('${HISTORY_KEY}'); document.getElementById('history-overlay').remove(); showHistory(); } })">Effacer l'historique</button>
                </div>
            </section>
            <section class="gx-section">
                <h3>Un souci à signaler ?</h3>
                <p class="muted">Le journal technique (erreurs, navigateur, réseau) aide à comprendre un problème : joignez-le à votre message. ${errorLog.length} entrée${errorLog.length > 1 ? 's' : ''} depuis l'ouverture de la page.</p>
                <button class="btn btn-ghost" onclick="downloadErrorLog()">Télécharger le journal technique</button>
            </section>
        </div>`;
    box.addEventListener('click', e => { if (e.target === box) box.remove(); });
    document.body.appendChild(box);
}
function setTournament(name) {
    storageSet(TOURNAMENT_KEY, String(name || '').trim().slice(0, 60));
    const o = document.getElementById('history-overlay');
    if (o) o.remove();
    showHistory();
}

// Questions déjà jouées : un « résumé » du texte suffit (même question = même texte)
function questionPrint(text) {
    return String(text || '').replace(/<[^>]*>/g, '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 160);
}
let playedCache = null;
function playedSet() {
    if (!playedCache) { const a = storageGet(PLAYED_KEY); playedCache = new Set(Array.isArray(a) ? a : []); }
    return playedCache;
}
function markPlayed(text) {
    const k = questionPrint(text);
    if (!k || playedSet().has(k)) return;
    playedSet().add(k);
    storageSet(PLAYED_KEY, [...playedSet()].slice(-4000));
}
function resetPlayed() { playedCache = new Set(); storageRemove(PLAYED_KEY); }
function noRepeatOn() { return !!readSettings().noRepeat; }

// Tirage : d'abord les questions jamais jouées (s'il y en a assez)
function preferFresh(list, needed, textOf) {
    if (!noRepeatOn() || !Array.isArray(list)) return list;
    const fresh = list.filter(q => !playedSet().has(questionPrint(textOf(q))));
    return fresh.length >= needed ? fresh : list;
}
const selectQuestionsBase = selectQuestions;
window.selectQuestions = function (bank, n) { return selectQuestionsBase(preferFresh(bank, Math.min(n, (bank || []).length), q => q.q), n); };
if (window.QuizFormat) {
    const orderBase = QuizFormat.orderQuestions;
    QuizFormat.orderQuestions = function (list, round) {
        const random = round && !round.themes && round.draw && round.draw.mode === 'random';
        return orderBase(random ? preferFresh(list, Math.min(round.draw.count, list.length), q => q.q) : list, round);
    };
}
// Une question est « jouée » dès que sa réponse est révélée
gameHooks.after('revealAnswer', function () {
    if (currentPhase === 'sim' && sim) markPlayed(sim.q.q);
    else { const q = currentQuestionObject(); if (q && q.q) markPlayed(q.q); }
});

// =====================================================================
// DIPLÔMES ET CARTE SOUVENIR
// =====================================================================
function addSouvenirButtons() {
    const actions = document.querySelector('.export-container, .podium-actions, .screen-actions');
    const host = actions || document.querySelector('#main-content .animate-enter');
    if (!host || document.getElementById('btn-souvenir')) return;
    const wrap = document.createElement('div');
    wrap.className = 'souvenir-actions';
    wrap.innerHTML = `<button id="btn-souvenir" class="btn btn-secondary" onclick="downloadSouvenir()">Carte souvenir (image)</button>
        <button class="btn btn-ghost" onclick="printDiplomas()">Imprimer les diplômes</button>`;
    host.appendChild(wrap);
}

function souvenirTitle() { return customGame ? customGame.quiz.meta.title || 'Questions pour un Astronome' : 'Questions pour un Astronome'; }

async function loadImg(src) {
    return new Promise(res => { if (!src) return res(null); const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
}

async function downloadSouvenir() {
    const ranks = computeRanks();
    const W = 1600, H = 900 + Math.max(0, ranks.length - 6) * 60;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const css = getComputedStyle(document.documentElement);
    const col = (v, d) => (css.getPropertyValue(v) || d).trim() || d;
    g.fillStyle = col('--navy', '#191631'); g.fillRect(0, 0, W, H);
    // Étoiles
    for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(250,240,201,${Math.random() * 0.7 + 0.1})`; g.beginPath(); g.arc(Math.random() * W, Math.random() * H, Math.random() * 2.2, 0, 7); g.fill(); }
    const [logo, asso] = await Promise.all([loadImg('assets/logo.png'), loadImg(window.QPA && QPA.config.association.logo)]);
    if (logo) g.drawImage(logo, 60, 50, 260, 260 * logo.height / logo.width);
    if (asso) g.drawImage(asso, W - 60 - 160 * asso.width / asso.height, 60, 160 * asso.width / asso.height, 160);
    const font = (size, w = '700') => `${w} ${size}px ${col('--font-title', 'sans-serif').includes('Chau') ? '"Chau Philomene One", sans-serif' : col('--font-title', 'sans-serif')}`;
    g.textAlign = 'center';
    g.fillStyle = col('--cream', '#FAF0C9'); g.font = font(72, '400');
    g.fillText(souvenirTitle(), W / 2, 230);
    g.fillStyle = col('--muted', '#A3A2C4'); g.font = '600 30px "Josefin Sans", sans-serif';
    g.fillText(new Date().toLocaleDateString('fr-FR', { dateStyle: 'long' }) + (window.QPA ? ' · ' + QPA.config.association.name : ''), W / 2, 285);
    ranks.forEach((r, i) => {
        const y = 380 + i * 62;
        const t = getTeam(r.name);
        g.fillStyle = i < 3 ? col('--sun', '#FFDE3B') : col('--white', '#FFFFFF');
        g.font = `${i === 0 ? 700 : 600} ${i === 0 ? 46 : 38}px "Josefin Sans", sans-serif`;
        g.textAlign = 'left'; g.fillText(`${r.rank}.  ${t ? t.emoji + ' ' : ''}${r.name}`, 340, y);
        g.textAlign = 'right'; g.fillText(`${r.score} pt${r.score > 1 ? 's' : ''}`, W - 340, y);
    });
    const url = c.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url; a.download = `souvenir-${new Date().toISOString().slice(0, 10)}.png`;
    document.body.appendChild(a); a.click(); a.remove();
    showToast('Carte souvenir téléchargée.');
}

function printDiplomas() {
    const ranks = computeRanks();
    const asso = window.QPA ? QPA.config.association : { name: '' };
    const date = new Date().toLocaleDateString('fr-FR', { dateStyle: 'long' });
    const pages = ranks.map(r => {
        const t = getTeam(r.name);
        return `<section class="dip">
            <img class="logo" src="assets/logo.png" alt="">${asso.logo ? `<img class="asso" src="${escapeHtml(asso.logo)}" alt="" onerror="this.remove()">` : ''}
            <p class="kicker">Diplôme</p>
            <h1>${t ? t.emoji + ' ' : ''}${escapeHtml(r.name)}</h1>
            <p class="rank">${r.rank === 1 ? '1<sup>er</sup>' : r.rank + '<sup>e</sup>'} sur ${ranks.length} · ${ptsLabel(r.score)}</p>
            <p class="quiz">${escapeHtml(souvenirTitle())}</p>
            <p class="date">${escapeHtml(date)}${asso.name ? ' · ' + escapeHtml(asso.name) : ''}</p>
        </section>`;
    }).join('');
    const base = location.href.replace(/[^/]*([?#].*)?$/, '');
    const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><base href="${base}"><title>Diplômes</title>
<style>@page { size: A4 landscape; margin: 0; } body { margin: 0; font-family: Georgia, serif; color: #191631; }
.dip { width: 297mm; height: 210mm; box-sizing: border-box; padding: 22mm; page-break-after: always; position: relative; text-align: center; border: 6mm solid #191631; outline: 1.5mm solid #FFDE3B; outline-offset: -10mm; }
.logo { height: 34mm; } .asso { position: absolute; right: 24mm; top: 24mm; height: 24mm; }
.kicker { letter-spacing: 0.4em; text-transform: uppercase; color: #585C89; margin: 8mm 0 2mm; } h1 { font-size: 30pt; margin: 4mm 0; }
.rank { font-size: 20pt; font-weight: bold; } .quiz { font-size: 16pt; font-style: italic; margin-top: 10mm; } .date { color: #585C89; }</style></head>
<body>${pages}<script>window.onload = () => setTimeout(() => window.print(), 400);<\/script></body></html>`;
    const w = window.open('', '_blank');
    if (!w) { showToast('Autorisez les fenêtres pop-up pour imprimer.'); return; }
    w.document.open(); w.document.write(html); w.document.close();
}

// =====================================================================
// ÉCRAN DE VEILLE (mode stand) : images du ciel et « Scannez pour jouer »
// =====================================================================
let saverTimer = null;
const SAVER_MS = 3 * 60000;
function screensaverWake() {
    const el = document.getElementById('screensaver');
    if (el) el.remove();
    clearTimeout(saverTimer);
    if (!readSettings().screensaver) return;
    saverTimer = setTimeout(showScreensaver, SAVER_MS);
}
function showScreensaver() {
    if (!readSettings().screensaver || !['home', 'teams'].includes(currentScreen) || document.getElementById('screensaver')) return;
    const el = document.createElement('div');
    el.id = 'screensaver';
    el.className = 'screensaver';
    const stars = Array.from({ length: 90 }, () => `<i style="left:${Math.random() * 100}%;top:${Math.random() * 100}%;--d:${(Math.random() * 4 + 2).toFixed(1)}s;--s:${(Math.random() * 3 + 1).toFixed(1)}px"></i>`).join('');
    el.innerHTML = `<div class="ss-stars">${stars}</div><div class="ss-box"><img src="assets/logo.png" alt=""><h1>${escapeHtml(customGame ? customGame.quiz.meta.title : 'Questions pour un Astronome')}</h1>
        <div id="ss-qr" class="ss-qr"></div><p>${roomCode ? 'Scannez pour jouer' : 'Touchez pour commencer'}</p></div>`;
    document.body.appendChild(el);
    if (roomCode && typeof QRCode !== 'undefined') new QRCode(document.getElementById('ss-qr'), { text: joinUrl(), width: 260, height: 260, colorDark: '#191631', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
}
['pointerdown', 'pointermove', 'keydown', 'touchstart'].forEach(t => window.addEventListener(t, screensaverWake, { passive: true, capture: true }));
setTimeout(screensaverWake, 1000);

// =====================================================================
// AIDE DES RACCOURCIS CLAVIER (touche « ? ») ET BOUTON « AIDE »
// =====================================================================
const HOST_KEYS = [
    ['P', 'Code de la télécommande'],
    ['T', 'Pause / reprise du minuteur'],
    ['+ / -', 'Minuteur : 10 secondes de plus / de moins'],
    ['O', 'Ouvrir les buzzers sans attendre la fin de la lecture'],
    ['1 à 9', 'Buzzer pour une équipe sans téléphone'],
    ['B', 'Bonus ×2 sur la question'],
    ['L', 'Lancer / arrêter le son ou la vidéo'],
    ['E', 'Pause / entracte'],
    ['A', "Écran d'attente (inscription des équipes)"],
    ['M', 'Couper / remettre le son'],
    ['S', 'Paramètres'],
    ['Espace (maintenir)', 'Dévoiler le texte (jeu décisif)'],
    ['J', 'Paris : ouvrir, clore, puis annuler'],
    ['D', 'Duel : choisir deux équipes / fin du duel'],
    ['R', 'Roue des événements (entre deux manches)'],
    ['Ctrl + Z', 'Annuler la dernière décision'],
    ['?', 'Cette aide']
];
function showHostShortcuts() {
    if (document.getElementById('keys-overlay')) { document.getElementById('keys-overlay').remove(); return; }
    const box = document.createElement('div');
    box.className = 'gx-overlay';
    box.id = 'keys-overlay';
    box.innerHTML = `<div class="gx-sheet gx-small"><div class="gx-head"><h2>Raccourcis clavier</h2><button class="btn btn-ghost" onclick="this.closest('.gx-overlay').remove()">Fermer</button></div>
        <table class="gx-keys">${HOST_KEYS.map(([k, d]) => `<tr><td><kbd>${escapeHtml(k)}</kbd></td><td>${escapeHtml(d)}</td></tr>`).join('')}</table>
        <p class="muted">Mode d'emploi complet : <a href="aide.html" target="_blank" rel="noopener">Aide</a>.</p></div>`;
    box.addEventListener('click', e => { if (e.target === box) box.remove(); });
    document.body.appendChild(box);
}
document.addEventListener('keydown', e => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '?') { e.preventDefault(); showHostShortcuts(); }
    if (e.key === 'Escape') document.querySelectorAll('.gx-overlay').forEach(x => x.remove());
    if (e.code === 'KeyJ' && !e.repeat) { e.preventDefault(); toggleBetsHost(); }
    if (e.code === 'KeyD' && !e.repeat) { e.preventDefault(); toggleDuelHost(); }
});

// Paris et duel depuis l'écran de jeu (mêmes étapes que les boutons de la télécommande)
function extrasPlaying() {
    return !['home', 'teams', 'rules', ''].includes(typeof currentScreen !== 'undefined' ? currentScreen || '' : '') && teams.length > 1 && !standActive();
}
function toggleBetsHost() {
    if (!bets && !specialOn('bets')) { showToast('Paris désactivés (Paramètres › Spéciaux).'); return; }
    if (!bets) {
        if (!extrasPlaying()) { showToast('Paris : pendant une partie, avec au moins deux équipes.'); return; }
        openBets();
    } else if (bets.open) closeBets();
    else closeBets(true);
}
function toggleDuelHost() {
    if (duel) { stopDuel(); return; }   // Le vainqueur s'affiche (js/fx.js)
    if (!specialOn('duel')) { showToast('Duel désactivé (Paramètres › Spéciaux).'); return; }
    if (!extrasPlaying()) { showToast('Duel : pendant une partie, avec au moins deux équipes.'); return; }
    if (document.getElementById('duel-overlay')) { document.getElementById('duel-overlay').remove(); return; }
    const box = document.createElement('div');
    box.id = 'duel-overlay';
    box.className = 'gx-overlay';
    box.innerHTML = `<div class="gx-sheet gx-small"><div class="gx-head"><h2>Duel : choisissez deux équipes</h2><button class="btn btn-ghost" data-close>Annuler</button></div>
        <div class="duel-pick-host">${teams.map((t, i) => `<button class="btn btn-ghost" data-i="${i}">${escapeHtml(t.emoji + ' ' + t.name)}</button>`).join('')}</div>
        <p class="muted">Seules ces deux équipes pourront buzzer ou répondre. Touche D pour finir le duel.</p></div>`;
    const picked = [];
    box.addEventListener('click', e => {
        if (e.target === box || e.target.closest('[data-close]')) { box.remove(); return; }
        const b = e.target.closest('[data-i]');
        if (!b) return;
        const name = teams[Number(b.dataset.i)] && teams[Number(b.dataset.i)].name;
        if (!name) return;
        const at = picked.indexOf(name);
        if (at >= 0) { picked.splice(at, 1); b.classList.remove('active'); } else { picked.push(name); b.classList.add('active'); }
        if (picked.length === 2) { box.remove(); startDuel(picked[0], picked[1]); }
    });
    document.body.appendChild(box);
}

// =====================================================================
// TÉLÉCOMMANDE : commandes en plus (paris, duel) et données consommées
// =====================================================================
const handleMasterCommandBase = handleMasterCommand;
window.handleMasterCommand = function (data) {
    switch (data && data.action) {
        case 'betOpen': openBets(); return;
        case 'betClose': if (bets && bets.open) closeBets(); return;
        case 'betCancel': if (bets) closeBets(true); return;
        case 'duel': if (data.teams && data.teams.length === 2) startDuel(data.teams[0], data.teams[1]); return;
        case 'duelStop': stopDuel(); return;
    }
    return handleMasterCommandBase(data);
};
function extrasMasterInfo() {
    const n = typeof netStatsSummary === 'function' ? netStatsSummary() : null;
    return {
        net: n ? { total: n.totalBytes || 0, relay: n.relayBytes || 0, relayed: n.relayed || 0, connections: n.connections || 0 } : null,
        bets: bets ? { open: bets.open, count: Object.keys(bets.stakes).length, stakes: bets.stakes, planned: !!bets.planned } : null,
        // Spéciaux permis, spécial prévu par le quiz sur la question affichée, jokers restants par équipe
        specials: { bonus: specialOn('bonus'), bets: specialOn('bets'), duel: specialOn('duel') },
        planned: plannedSpecial() || null,
        jokerKinds: Object.keys(JOKERS).filter(jokerAllowed).map(k => ({ kind: k, label: JOKERS[k].label, icon: JOKERS[k].icon })),
        jokers: Object.fromEntries(teams.map(t => [t.name, Object.fromEntries(Object.keys(JOKERS).filter(jokerAllowed).map(k => [k, jokerLeft(t, k)]))])),
        duelPick, duelFromRound,
        answered: currentPhase === 'sim' && typeof sim !== 'undefined' && sim && !sim.closed ? teams.map(t => t.name).filter(n => simAnswerDone(n)) : [],
        simClosed: currentPhase === 'sim' && typeof sim !== 'undefined' && !!sim && !!sim.closed && !sim.results,
        // Sélection faite sur le téléphone mais pas validée (elle comptera à la fin du temps)
        drafting: currentPhase === 'sim' && typeof sim !== 'undefined' && sim && !sim.closed && sim.drafts ? Object.keys(sim.drafts).filter(n => !sim.answers[n]) : [],
        duel
    };
}

// Message aux téléphones à la reconnexion : pari en cours
const extraStateMessagesForBase = extraStateMessagesFor;
window.extraStateMessagesFor = function (teamName) {
    const out = extraStateMessagesForBase(teamName);
    if (bets) out.push(betMessageFor(teamName));
    return out;
};

// Un téléphone se connecte ou se déconnecte : le compteur de l'écran d'attente suit
gameHooks.after('refreshPresenceIndicators', () => renderLobbyCount());

// Données consommées : la télécommande est tenue à jour même quand rien d'autre ne bouge (un message identique n'est pas renvoyé)
setInterval(() => { if (typeof masterConns !== 'undefined' && masterConns.size) syncMaster(); }, 5000);

// =====================================================================
// ÉCRAN PRINCIPAL : intro de manche plus complète, commandes qui se font discrètes pendant la question
// =====================================================================
// Intro de manche : nombre de questions et durée approximative, sous la règle
function roundQuestionCount(r) {
    if (r.themes) return null;   // À la carte : dépend des choix des équipes
    const total = (r.questions || []).length;
    return r.draw && r.draw.mode === 'random' && r.draw.count ? Math.min(r.draw.count, total) : total;
}
gameHooks.after('startCustomRound', function (index) {
    if (currentScreen !== 'c_intro' || !customGame) return;
    const r = customGame.quiz.rounds[index];
    const n = r && roundQuestionCount(r);
    const box = document.querySelector('.transition-screen');
    if (n && box && !box.querySelector('.round-count')) {
        const p = document.createElement('p');
        p.className = 'round-count';
        p.textContent = `${n} question${n > 1 ? 's' : ''}`;
        box.insertBefore(p, box.querySelector('.btn'));
        if (typeof scheduleFit === 'function') scheduleFit();
    }
});

// Pendant une question, les commandes secondaires (paramètres, annuler, passer) s'effacent après 4 s sans
// mouvement de la souris ; elles reviennent au moindre mouvement, appui ou touche.
const QUESTION_SCREENS = ['p1', 'p2_q', 'p3_q', 'tiebreak_q', 'sim', 'c_q'];
let idleTimer = null;
function controlsWake() {
    document.body.classList.remove('ui-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
        if (QUESTION_SCREENS.includes(currentScreen) || currentPhase === 'sim') document.body.classList.add('ui-idle');
    }, 4000);
}
['pointermove', 'pointerdown', 'keydown'].forEach(t => window.addEventListener(t, controlsWake, { passive: true, capture: true }));
controlsWake();

// =====================================================================
// SPÉCIAUX PRÉVUS DANS LE QUIZ (éditeur) : question bonus ×2, question pariée, manche en duel.
// Les réglages de l'animateur (Paramètres › Spéciaux) l'emportent : désactivé = ignoré.
// =====================================================================
let plannedAppliedKey = null;
function applyPlannedSpecials() {
    const k = questionKey();
    if (!k || k === plannedAppliedKey) return;
    plannedAppliedKey = k;
    if (isRestoring || isAnswerRevealed) return;   // Partie reprise : déjà appliqué avant le rechargement
    const special = plannedSpecial();
    if (special === 'bonus' && specialOn('bonus') && !isBonusQuestion()) {
        bonusKey = k;
        Sfx.play('bonus');
        showToast('Question bonus : points doublés !');
        saveGameState();
        syncMaster();
    } else if (special === 'bet' && specialOn('bets') && !bets && teams.length > 1) {
        if (openBets(true)) showToast('Question pariée : misez sur votre téléphone avant de répondre !');
    }
}

// Manche en duel : les deux premiers, les deux derniers, ou au choix de l'animateur
gameHooks.after('startCustomRound', function (index) {
    if (!customGame || currentScreen !== 'c_intro') return;
    const r = customGame.quiz.rounds[index];
    if (duelFromRound) stopDuel();
    duelPick = false;
    if (!r || !r.duel || !specialOn('duel')) return;
    if (teams.length < 3) { showToast('Manche en duel : il faut au moins 3 équipes, elle se joue avec tout le monde.'); return; }
    const ranks = computeRanks().map(x => x.name);
    if (r.duel === 'pick') {
        duelPick = true;
        syncMaster();
        toggleDuelHost();
        duelFromRound = true;
    } else {
        const pair = r.duel === 'bottom2' ? ranks.slice(-2) : ranks.slice(0, 2);
        if (startDuel(pair[0], pair[1])) duelFromRound = true;
    }
    const box = document.querySelector('.transition-screen');
    if (box && !box.querySelector('.round-duel')) {
        const p = document.createElement('p');
        p.className = 'round-duel';
        p.textContent = duel ? `⚔ Manche en duel : ${duel[0]} contre ${duel[1]}` : "⚔ Manche en duel : l'animateur choisit les deux équipes";
        box.insertBefore(p, box.querySelector('.btn'));
        if (typeof scheduleFit === 'function') scheduleFit();
    }
});
// Partie abandonnée en cours (Paramètres › Zone de danger) : paris, duel, texte qui défile, son, fenêtres
gameHooks.before('replayGame', function () {
    if (practiceMode) return;
    if (typeof stopP3Reveal === 'function') stopP3Reveal();
    if (buzzWindow) { clearTimeout(buzzWindow.timer); buzzWindow = null; }
    document.querySelectorAll('#main-content video, #main-content audio').forEach(m => { try { m.pause(); } catch (e) { } });
    if (bets) { bets = null; renderBetBanner(); teams.forEach(t => sendToTeam(t.name, { type: 'bet', open: false, stake: 0 })); }
    if (duel || duelPick) stopDuel(true);
    document.querySelectorAll('.gx-overlay').forEach(x => x.remove());
    plannedAppliedKey = null;
});
// Téléphones remis dans l'état de l'écran (fin d'une question en cours, etc.)
gameHooks.after('replayGame', function () { if (!practiceMode) Object.keys(connections).forEach(sendStateTo); });

// Le duel d'une manche s'arrête à la fin de celle-ci
gameHooks.after('roundEndScreen', function () { if (duelFromRound) stopDuel(); });
