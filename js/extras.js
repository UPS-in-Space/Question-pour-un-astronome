// js/extras.js : fonctions « bonus » de l'écran de jeu
// ---------------------------------------------------------------------------
// Question bonus (points doublés), jokers, pause / entracte, statistiques de fin de partie,
// récapitulatif personnel sur les téléphones, réactions des joueurs, mode stand (automatique),
// vignettes pour la télécommande, image qui se dévoile, son / vidéo dans les questions.
// Chargé après js/custom-game.js et avant js/index.js (les fonctions sont appelées plus tard).
// ---------------------------------------------------------------------------
'use strict';

// Mots « équipe » ou « joueur » (quiz personnalisé en mode « Chacun pour soi »)
function words() {
    return typeof customWords === 'function' ? customWords()
        : { one: 'équipe', many: 'équipes', each: 'chaque équipe', Each: 'Chaque équipe' };
}

function plainOf(html, max = 0) {
    const d = document.createElement('div');
    d.innerHTML = html == null ? '' : String(html);
    const t = (d.textContent || '').replace(/\s+/g, ' ').trim();
    return max && t.length > max ? t.slice(0, max - 1) + '…' : t;
}

// Appelé par js/index.js quand les réglages changent
function onExtrasSettingsChanged() {
    Object.keys(connections).forEach(name => sendToTeam(name, featuresMessage()));
    renderStandBadge();
}

// Fonctions que les téléphones doivent afficher (réactions, jokers, mots)
function featuresMessage() {
    const s = readSettings();
    return { type: 'features', reactions: !!s.reactions && !standActive(), reactionDelay: s.reactionDelay, jokers: Object.keys(JOKERS).some(k => jokerAllowed(k)), solo: words().one === 'joueur' };
}

// Appelé à la fin de chaque renderView
function afterRenderView() {
    // Écran de transition (nouvelle manche, fin de manche…) : petit « whoosh »
    if (!isRestoring && mainContent.querySelector('.transition-screen')) Sfx.play('whoosh');
    if (typeof applyPlannedSpecials === 'function') applyPlannedSpecials();
    updateBonusBadge();
    startRevealImages();
    renderStandBadge();
}

// ---------------------------------------------------------------------------
// QUESTION BONUS (points doublés) : touche B, ou télécommande
// ---------------------------------------------------------------------------
let bonusKey = null;

function questionKey() {
    if (!['p1', 'p2_q', 'p3_q', 'sim_q'].includes(currentScreen)) return null;
    return [currentScreen, customGame ? customGame.roundIndex + '.' + (customGame.segIndex || 0) : '', activeCategory, currentQuestionIndex].join('|');
}

function isBonusQuestion() { const k = questionKey(); return !!k && bonusKey === k; }

// Spéciaux activés dans les paramètres (bonus, paris, duel) ; jamais en mode stand
function specialOn(kind) {
    const key = { bonus: 'specialBonus', bets: 'specialBets', duel: 'specialDuel' }[kind];
    return !!key && !!readSettings()[key] && !standActive();
}
// Spécial prévu par le quiz pour la question affichée ('bonus', 'bet' ou '')
function plannedSpecial() {
    if (typeof customGame === 'undefined' || !customGame) return '';
    const q = currentPhase === 'sim' ? (typeof sim !== 'undefined' && sim ? sim.q : null) : currentQuestionObject();
    return (q && q.special) || '';
}
function bonusFactor() { return isBonusQuestion() ? 2 : 1; }

function toggleBonus() { setBonus(!isBonusQuestion()); }

// on : true / false (la télécommande envoie l'état voulu, un double appui ne l'inverse pas)
function setBonus(on) {
    const k = questionKey();
    if (!k || isAnswerRevealed || on === isBonusQuestion()) return;
    if (on && !specialOn('bonus')) { showToast('Question bonus désactivée (Paramètres › Spéciaux).'); return; }
    bonusKey = on ? k : null;
    updateBonusBadge();
    if (bonusKey) { Sfx.play('bonus'); showToast('Question bonus : points doublés !'); }
    else showToast('Question bonus annulée');
    saveGameState();
    syncMaster();
}

function updateBonusBadge() {
    const badge = document.querySelector('.q-meta .pts-badge[data-pts]');
    if (!badge) return;
    const pts = Number(badge.dataset.pts) || 0;
    const on = isBonusQuestion();
    badge.textContent = on ? `Bonus ×2 · ${ptsLabel(pts * 2)}` : ptsLabel(pts);
    badge.classList.toggle('bonus', on);
}

// ---------------------------------------------------------------------------
// JOKERS (réglables un à un) : 50/50 sur un QCM, deuxième chance après une erreur au buzzer
// Pour en ajouter un : une ligne ici, un réglage dans js/settings-ui.js, son effet ci-dessous.
// ---------------------------------------------------------------------------
const JOKERS = {
    fifty: { setting: 'jokerFifty', label: '50/50', icon: '½' },
    second: { setting: 'jokerSecond', label: 'Deuxième chance', icon: '↺' }
};
function jokerAllowed(kind) { return !!JOKERS[kind] && readSettings()[JOKERS[kind].setting] > 0 && !standActive(); }

function teamJokers(team) {
    if (!team.jokersUsed) team.jokersUsed = freshJokers();
    return team.jokersUsed;
}
// Jokers qui restent à une équipe (nombre permis - déjà utilisés)
function jokerLeft(team, kind) {
    if (!team || !jokerAllowed(kind)) return 0;
    return Math.max(0, readSettings()[JOKERS[kind].setting] - (teamJokers(team)[kind] || 0));
}
function useTeamJoker(team, kind) { const u = teamJokers(team); u[kind] = (u[kind] || 0) + 1; }

function secondChanceAvailable(team) {
    return jokerLeft(team, 'second') > 0 && team.blocked && team.blockedLabel !== 'Faux départ'
        && team.blockedLabel !== 'Départage en cours' && isQuestionActive && !isAnswerRevealed
        && ['p1', 'p3_q'].includes(currentPhase) && !pauseState;
}

function fiftyAvailable(team) {
    // Pas de 50/50 sur un QCM à plusieurs bonnes réponses
    return jokerLeft(team, 'fifty') > 0 && !!sim && sim.type === 'qcm' && !sim.multi && !sim.closed
        && !sim.answers[team.name] && !(sim.fifty && sim.fifty[team.name]) && sim.choiceOrder.length >= 3;
}

function onJokerRequest(teamName, data) {
    const team = getTeam(teamName);
    if (!team || !data) return;
    if (data.kind === 'second' && secondChanceAvailable(team)) {
        useTeamJoker(team, 'second');
        team.blocked = false;
        team.blockedLabel = '';
        team.falseStart = false;
        team.penaltyUntil = 0;
        recordJoker(teamName);
        Sfx.play('joker');
        showToast(`🃏 Deuxième chance pour ${team.emoji} ${team.name}`);
    } else if (data.kind === 'fifty' && data.qid === (sim && sim.qid) && fiftyAvailable(team)) {
        const q = sim.q;
        const right = sim.choiceOrder.filter(i => q.choices[i].correct);
        const wrong = shuffle(sim.choiceOrder.filter(i => !q.choices[i].correct));
        const keep = right.concat(wrong).slice(0, Math.max(2, right.length));
        if (!sim.fifty) sim.fifty = {};
        sim.fifty[teamName] = sim.choiceOrder.filter(i => keep.includes(i));
        useTeamJoker(team, 'fifty');
        recordJoker(teamName);
        Sfx.play('joker');
        showToast(`🃏 50/50 pour ${team.emoji} ${team.name}`);
        if (typeof updateSimStatus === 'function') updateSimStatus();
    }
    sendStateTo(teamName);
    saveGameState();
    syncMaster();
}

// ---------------------------------------------------------------------------
// PAUSE / ENTRACTE : touche E, ou télécommande
// ---------------------------------------------------------------------------
let pauseState = null;

function togglePause() {
    if (pauseState) resumeFromPause();
    else startPause();
}

function startPause() {
    if (pauseState || currentScreen === 'home') return;
    pauseState = { timerWasRunning: qTimer.running, at: Date.now() };
    if (qTimer.running) pauseQuestionTimer();
    stopP3Reveal();
    const overlay = document.getElementById('pause-overlay');
    const ranks = computeRanks();
    const rows = ranks.map(r => {
        const t = getTeam(r.name);
        return `<li><span class="pz-rank">${r.rank}</span><span class="pz-name">${t ? t.emoji : ''} ${escapeHtml(r.name)}</span><b>${ptsLabel(r.score)}</b></li>`;
    }).join('');
    overlay.innerHTML = `
        <div class="pz-box">
            <div class="pz-main">
                <span class="eyebrow">Entracte</span>
                <h1 class="big-title">Pause</h1>
                ${rows ? `<ol class="pz-ranking">${rows}</ol>` : ''}
                <button class="btn btn-primary btn-lg" onclick="togglePause()">Reprendre la partie</button>
            </div>
            <div class="pz-join">
                <div id="pz-qr" class="qr-card"></div>
                <span class="eyebrow">Rejoindre la partie · code</span>
                <div class="room-code">${escapeHtml(roomCode || '')}</div>
            </div>
        </div>`;
    overlay.style.display = 'flex';
    const qr = document.getElementById('pz-qr');
    if (qr && typeof QRCode !== 'undefined' && roomCode) {
        new QRCode(qr, { text: joinUrl(), width: 220, height: 220, colorDark: '#191631', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
    }
    Sfx.play('pause');
    Object.keys(connections).forEach(sendStateTo);
    syncMaster();
}

function resumeFromPause() {
    if (!pauseState) return;
    const st = pauseState;
    pauseState = null;
    document.getElementById('pause-overlay').style.display = 'none';
    if (st.timerWasRunning) resumeQuestionTimer();
    Object.keys(connections).forEach(sendStateTo);
    syncMaster();
}

// Adresse des buzzers (QR code), avec le mode « Chacun pour soi » si besoin
function joinUrl() {
    let base = window.location.href.split(/[?#]/)[0];
    if (base.endsWith('index.html')) base = base.replace('index.html', '');
    if (!base.endsWith('/')) base += '/';
    return base + 'buzzer.html?code=' + roomCode + (words().one === 'joueur' ? '&mode=solo' : '');
}

// ---------------------------------------------------------------------------
// STATISTIQUES DE FIN DE PARTIE ET RÉCAPITULATIF PERSONNEL
// ---------------------------------------------------------------------------
// gameStats : { questions: [{ key, label, ok, ko }], recap: { équipe: [{ key, q, a, d, r, p }] },
//               reactions: { équipe: [ms] }, jokers: { équipe: n } }
let gameStats = newGameStats();
let qOutcome = {};       // Question en cours : { équipe: { r: 'ok' | 'ko', p: points } }
let qOutcomeKey = null;

function newGameStats() { return { questions: [], recap: {}, reactions: {}, jokers: {} }; }
function resetGameStats() { gameStats = newGameStats(); qOutcome = {}; qOutcomeKey = null; }

function outcomeKey() { return questionKey() || (currentScreen === 'tiebreak_q' ? 'tb|' + (tiebreak && tiebreak.q ? tiebreak.q.q : '') : null); }

// Bonne / mauvaise réponse d'une équipe à la question en cours
function recordOutcome(teamName, ok, points = 0) {
    const k = outcomeKey();
    if (!k) return;
    if (qOutcomeKey !== k) { qOutcome = {}; qOutcomeKey = k; }
    const prev = qOutcome[teamName];
    // Une erreur puis une bonne réponse (deuxième chance) : c'est la bonne qui compte
    qOutcome[teamName] = { r: ok ? 'ok' : (prev && prev.r === 'ok' ? 'ok' : 'ko'), p: (prev ? prev.p : 0) + (points || 0) };
}

function recordBuzzReaction(teamName, t) {
    if (!buzzOpenedAt) return;
    const ms = Math.round(t - buzzOpenedAt);
    if (ms <= 0 || ms > 120000) return;
    (gameStats.reactions[teamName] = gameStats.reactions[teamName] || []).push(ms);
}

function recordJoker(teamName) { gameStats.jokers[teamName] = (gameStats.jokers[teamName] || 0) + 1; }

// Réponse révélée : la question entre dans les statistiques et le récapitulatif (une seule fois)
function commitQuestionStats() {
    const k = outcomeKey();
    if (!k || currentPhase === 'tiebreak') return;
    const q = currentQuestionObject();
    if (!q) return;
    const outcomes = qOutcomeKey === k ? qOutcome : {};
    let text, answer, desc;
    if (currentPhase === 'sim' && sim) {
        text = QuizFormat.plainText(sim.q.q); answer = sim.type === 'match' ? QuizFormat.answerText(sim.q, 'match') : simAnswerText(); desc = QuizFormat.plainText(sim.q.d);
    } else {
        text = plainOf(q.q); answer = plainOf(q.a); desc = plainOf(q.d);
    }
    const entry = { key: k, label: plainOf(text, 140), ok: 0, ko: 0 };
    Object.values(outcomes).forEach(o => { if (o.r === 'ok') entry.ok++; else entry.ko++; });
    const i = gameStats.questions.findIndex(e => e.key === k);
    if (i >= 0) gameStats.questions[i] = entry; else gameStats.questions.push(entry);
    teams.forEach(t => {
        const list = gameStats.recap[t.name] = gameStats.recap[t.name] || [];
        const o = outcomes[t.name];
        const item = { key: k, q: plainOf(text, 240), a: plainOf(answer, 140), d: plainOf(desc, 420), r: o ? o.r : '-', p: o ? o.p : 0 };
        const j = list.findIndex(e => e.key === k);
        if (j >= 0) list[j] = item; else list.push(item);
    });
}

// Récapitulatif envoyé à un téléphone à la fin de la partie
function recapMessageFor(teamName) {
    const items = (gameStats.recap[teamName] || []).map(({ q, a, d, r, p }) => ({ q, a, d, r, p }));
    return { type: 'recap', items };
}

function longestStreak(list) {
    let best = 0, cur = 0;
    list.forEach(e => {
        if (e.r === 'ok') { cur++; best = Math.max(best, cur); }
        else if (e.r === 'ko') cur = 0;
    });
    return best;
}

function statsHtml() {
    const name = n => { const t = getTeam(n); return (t ? t.emoji + ' ' : '') + escapeHtml(n); };
    const cards = [];

    // Question la plus ratée (le plus d'erreurs, puis le moins de bonnes réponses)
    const missed = gameStats.questions.filter(q => q.ko > 0).sort((a, b) => b.ko - a.ko || a.ok - b.ok)[0];
    cards.push(['Question la plus ratée', missed
        ? `<p class="st-q">${escapeHtml(missed.label)}</p><p class="st-sub">${missed.ko} erreur${missed.ko > 1 ? 's' : ''}, ${missed.ok} bonne${missed.ok > 1 ? 's' : ''} réponse${missed.ok > 1 ? 's' : ''}</p>`
        : '<p class="st-sub">Aucune erreur : bravo à tous !</p>']);

    // Réflexes : buzz le plus rapide de chaque équipe
    const fast = Object.entries(gameStats.reactions).filter(([n]) => getTeam(n))
        .map(([n, list]) => [n, Math.min(...list)]).sort((a, b) => a[1] - b[1]).slice(0, 3);
    cards.push(['Réflexes les plus rapides', fast.length
        ? `<ol class="st-list">${fast.map(([n, ms]) => `<li><span>${name(n)}</span><b>${(ms / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} s</b></li>`).join('')}</ol>`
        : '<p class="st-sub">Pas de buzz pendant cette partie.</p>']);

    // Plus longue série de bonnes réponses
    const streaks = teams.map(t => [t.name, longestStreak(gameStats.recap[t.name] || [])]).filter(e => e[1] > 0).sort((a, b) => b[1] - a[1]);
    cards.push(['Plus longue série', streaks.length
        ? `<p class="st-big">${name(streaks[0][0])}</p><p class="st-sub">${streaks[0][1]} bonne${streaks[0][1] > 1 ? 's' : ''} réponse${streaks[0][1] > 1 ? 's' : ''} d'affilée</p>`
        : '<p class="st-sub">—</p>']);

    // Bonnes réponses par équipe
    const good = teams.map(t => [t.name, (gameStats.recap[t.name] || []).filter(e => e.r === 'ok').length]).sort((a, b) => b[1] - a[1]).slice(0, 5);
    cards.push(['Bonnes réponses', `<ol class="st-list">${good.map(([n, c]) => `<li><span>${name(n)}</span><b>${c}</b></li>`).join('')}</ol>`]);

    const jokers = Object.values(gameStats.jokers).reduce((a, b) => a + b, 0);
    const total = gameStats.questions.length;
    const okAll = gameStats.questions.reduce((a, q) => a + q.ok, 0);
    cards.push(['En chiffres', `<ul class="st-list plain">
        <li><span>Questions jouées</span><b>${total}</b></li>
        <li><span>Bonnes réponses</span><b>${okAll}</b></li>
        ${jokers ? `<li><span>Jokers utilisés</span><b>${jokers}</b></li>` : ''}
    </ul>`]);

    return `
        <div class="screen-head">
            <span class="eyebrow">Fin de partie</span>
            <h1>Statistiques</h1>
        </div>
        <div class="stats-grid">${cards.map(([t, body]) => `<article class="stat-card"><h3>${t}</h3>${body}</article>`).join('')}</div>
        <div class="screen-actions">
            <button class="btn btn-primary btn-lg" onclick="showPodium()">Retour au podium</button>
            <button class="btn btn-secondary btn-lg" onclick="exportResults()">Exporter les résultats</button>
        </div>`;
}

function showStats() {
    if (!['podium', 'stats'].includes(currentScreen)) return;
    currentScreen = 'stats';
    pendingTransition = { action: 'showPodium', title: 'Statistiques', label: 'Retour au podium' };
    renderView(statsHtml());
}

// ---------------------------------------------------------------------------
// RÉACTIONS DES JOUEURS (emojis qui montent sur l'écran)
// ---------------------------------------------------------------------------
const lastReaction = {};
let lastReactionSound = 0;      // Son « pop » : pas plus d'un toutes les 120 ms, même en rafale

function onReaction(teamName, index) {
    const s = readSettings();
    const team = getTeam(teamName);
    const emoji = REACTION_EMOJIS[Number(index)];
    if (!s.reactions || standActive() || !team || !emoji || pauseState) return;
    const now = Date.now();
    // Délai réglable (Paramètres › Ambiance), un peu de marge pour le réseau
    const wait = s.reactionDelay ? s.reactionDelay - 150 : 0;
    if (wait > 0 && lastReaction[teamName] && now - lastReaction[teamName] < wait) return;
    lastReaction[teamName] = now;
    const layer = document.getElementById('reactions-layer');
    if (!layer || layer.childElementCount > 30) return;
    const el = document.createElement('span');
    el.className = 'reaction';
    el.style.left = (6 + Math.random() * 88) + '%';
    el.style.setProperty('--drift', ((Math.random() - 0.5) * 80).toFixed(0) + 'px');
    el.innerHTML = `${emoji}<small>${team.emoji} ${escapeHtml(team.name)}</small>`;
    layer.appendChild(el);
    setTimeout(() => el.remove(), 3200);
    if (now - lastReactionSound >= 120) { lastReactionSound = now; Sfx.play('pop'); }
}

// ---------------------------------------------------------------------------
// MODE STAND (partie automatique, sans animateur)
// ---------------------------------------------------------------------------
function standActive() { return !!readSettings().stand && !practiceMode; }

let standSig = null, standSince = 0, standTimer = null;

function renderStandBadge() {
    let b = document.getElementById('stand-badge');
    const on = standActive() && currentScreen !== 'home';
    if (!on) { if (b) b.remove(); return; }
    if (!b) {
        b = document.createElement('div');
        b.id = 'stand-badge';
        b.className = 'stand-badge';
        b.textContent = 'Partie automatique';
        document.body.appendChild(b);
    }
}

function standTick() {
    if (!standActive() || pauseState || ['home', 'teams'].includes(currentScreen)) { standSig = null; return; }
    const sig = [currentScreen, currentQuestionIndex, activeCategory, pendingTransition && pendingTransition.action,
        isAnswerRevealed, sim && sim.closed, sim && !!sim.results, currentThemeChoice && currentThemeChoice(), p3CurrentIndex >= p3FullText.length].join('|');
    if (sig !== standSig) { standSig = sig; standSince = Date.now(); }
    const waited = (Date.now() - standSince) / 1000;
    const s = readSettings();
    const questionTime = s.timer || 20;

    // Fin de partie : on recommence après un moment
    if (currentScreen === 'podium' || currentScreen === 'stats') {
        if (waited >= 45) standRestart();
        return;
    }
    // Choix du thème : l'équipe choisit sur son téléphone, sinon au hasard
    if (currentScreen === 'p2_cat' && choosingTeam() && !currentThemeChoice()) {
        if (waited >= 15) {
            const free = Object.keys(QUESTIONS.phase2).filter(c => !categoriesDone.includes(c));
            if (free.length) setThemeChoice(free[Math.floor(Math.random() * free.length)], 'host');
        }
        return;
    }
    if (pendingTransition) {
        if (pendingTransition.action === 'exportResults') return;
        if (waited >= (pendingTransition.action === 'launchTheme' ? 3 : 8)) {
            // Départage : personne pour juger un buzz → ordre au hasard
            const action = pendingTransition.action === 'tiebreakQuestion' ? 'tiebreakRandom' : pendingTransition.action;
            handleMasterCommand({ action });
        }
        return;
    }
    if (isAnswerRevealed) {
        if (waited >= 10) skipQuestion();
        return;
    }
    if (currentPhase === 'sim' && sim) {
        if (sim.closed && !sim.results && waited >= 2) revealSim();
        return;
    }
    if (currentPhase === 'p3_q') {
        if (p3CurrentIndex < p3FullText.length) startP3Reveal();
        else if (waited >= 8) revealAnswerPhase3();
        return;
    }
    // Questions à buzzer : affichées, puis la réponse est donnée (sans points)
    if (['p1', 'p2_q'].includes(currentPhase) && waited >= questionTime + 1) revealAnswer();
}

// Nouvelle partie avec les mêmes équipes
function standRestart() {
    teams.forEach(t => { t.score = 0; t.jokersUsed = freshJokers(); t.blocked = false; });
    resetGameStats();
    updateScoreboard();
    currentQuestionIndex = 0;
    currentScreen = 'teams';
    goToRules();
}

setInterval(standTick, 1000);

// ---------------------------------------------------------------------------
// VIGNETTES POUR LA TÉLÉCOMMANDE (images d'un quiz personnalisé)
// ---------------------------------------------------------------------------
const masterThumbs = new Map();   // chemin → data URL (ou null pendant la préparation)

async function ensureMasterThumb(path) {
    if (!customGame || !path || masterThumbs.has(path)) return;
    masterThumbs.set(path, null);
    try {
        const blob = customGame.blobs.get(path);
        if (!blob) return;
        const small = (await QuizFormat.makePhoneImage(blob, 'tiny')).blob;
        masterThumbs.set(path, await blobToDataUrl(small));
        syncMaster();
    } catch (e) {
        masterThumbs.delete(path);
    }
}

// Envoie la vignette aux télécommandes qui ne l'ont pas encore (une fois par image)
function sendMasterThumb(path) {
    const data = masterThumbs.get(path);
    if (!data) { ensureMasterThumb(path); return; }
    masterConns.forEach(c => {
        if (!c._thumbs) c._thumbs = new Set();
        if (c._thumbs.has(path)) return;
        c._thumbs.add(path);
        safeSend(c, { type: 'master_img', key: path, data });
    });
}

// ---------------------------------------------------------------------------
// IMAGE QUI SE DÉVOILE (manche « Image qui se dévoile ») : de plus en plus nette avec le temps
// ---------------------------------------------------------------------------
let revealImgHandle = null;

function revealImageHtml(q) {
    if (!q.img) return '';
    return `<div class="reveal-wrap"><img class="q-img reveal-img mode-${q.reveal === 'zoom' ? 'zoom' : 'blur'}" src="${escapeHtml(resolveImg(q.img))}" alt="" style="--p:0"></div>`;
}

function revealProgress() {
    if (isAnswerRevealed) return 1;
    if (!qTimer.total) return 0;
    return Math.min(1, Math.max(0, 1 - timerRemainingMs() / (qTimer.total * 1000)));
}

function startRevealImages() {
    clearInterval(revealImgHandle);
    revealImgHandle = null;
    if (!document.querySelector('.reveal-img')) return;
    const tick = () => {
        const imgs = document.querySelectorAll('.reveal-img');
        if (!imgs.length) { clearInterval(revealImgHandle); revealImgHandle = null; return; }
        const p = revealProgress().toFixed(3);
        imgs.forEach(img => img.style.setProperty('--p', p));
    };
    tick();
    revealImgHandle = setInterval(tick, 100);
}

// ---------------------------------------------------------------------------
// SON / VIDÉO DANS UNE QUESTION (quiz personnalisé) : touche L ou télécommande
// ---------------------------------------------------------------------------
function mediaHtml(src) {
    if (typeof src !== 'string' || !src) return '';
    const url = escapeHtml(resolveImg(src));
    const isVideo = /\.(mp4|webm|mov|m4v)$/i.test(src);
    return isVideo
        ? `<video class="q-media q-video" src="${url}" controls playsinline preload="auto"></video>`
        : `<div class="q-media q-audio"><span class="q-audio-icon" aria-hidden="true">🔊</span><audio src="${url}" controls preload="auto"></audio></div>`;
}

function toggleQuestionMedia() {
    const m = document.querySelector('#main-content video, #main-content audio');
    if (!m) return;
    if (m.paused) playMediaOrAsk(m);
    else m.pause();
}

// Lecture refusée par le navigateur (lancée depuis la télécommande, sans clic sur l'écran) :
// un grand bouton « ▶ Lire » s'affiche sur l'écran de jeu, un clic suffit.
function playMediaOrAsk(m) {
    const p = m.play();
    if (!p || !p.catch) return;
    p.then(() => removeMediaPlayButton()).catch(err => {
        if (!err || err.name !== 'NotAllowedError') return;
        removeMediaPlayButton();
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'media-play-btn';
        btn.className = 'btn btn-primary media-play-btn';
        btn.innerText = '▶ Lire';
        btn.onclick = () => { removeMediaPlayButton(); m.play().catch(() => { }); };
        const host = m.closest('.q-media') || m;
        host.insertAdjacentElement('afterend', btn);
        showToast("Le navigateur bloque la lecture : cliquez sur « ▶ Lire » sur l'écran.");
    });
}
function removeMediaPlayButton() { const b = document.getElementById('media-play-btn'); if (b) b.remove(); }

// ---------------------------------------------------------------------------
// ENTRAÎNEMENT : les équipes fictives choisissent leur thème toutes seules
// ---------------------------------------------------------------------------
function onCategoryGridShown(team, chosen) {
    if (!practiceMode || chosen || !team || isTeamOnline(team.name)) return;
    const turn = phase2Turn;
    setTimeout(() => {
        if (currentScreen !== 'p2_cat' || phase2Turn !== turn || currentThemeChoice()) return;
        const free = Object.keys(QUESTIONS.phase2).filter(c => !categoriesDone.includes(c));
        if (free.length) setThemeChoice(free[Math.floor(Math.random() * free.length)], 'team');
    }, 1600);
}

// ---------------------------------------------------------------------------
// EXPORT : réponses de chaque équipe
// ---------------------------------------------------------------------------
function teamRecapExportText() {
    const names = teams.map(t => t.name).filter(n => (gameStats.recap[n] || []).length);
    if (!names.length) return '';
    let out = "\n=========================================\n";
    out += `  RÉSULTATS PAR ${words().one === 'joueur' ? 'JOUEUR' : 'ÉQUIPE'}\n`;
    out += "=========================================\n";
    names.forEach(n => {
        const t = getTeam(n);
        const list = gameStats.recap[n];
        const ok = list.filter(e => e.r === 'ok').length;
        out += `\n[ ${t ? t.emoji + ' ' : ''}${n} · ${t ? t.score : 0} pts · ${ok} bonne(s) réponse(s) sur ${list.length} ]\n`;
        list.forEach((e, i) => {
            const mark = e.r === 'ok' ? '✓' : e.r === 'ko' ? '✗' : '·';
            out += `${mark} Q${i + 1}${e.p ? ` (+${e.p})` : ''} : ${e.q}\n`;
        });
    });
    const reacts = Object.entries(gameStats.reactions).filter(([n]) => getTeam(n));
    if (reacts.length) {
        out += "\nBuzz le plus rapide : " + reacts.map(([n, l]) => `${n} ${(Math.min(...l) / 1000).toFixed(2)} s`).join(' · ') + "\n";
    }
    return out;
}
