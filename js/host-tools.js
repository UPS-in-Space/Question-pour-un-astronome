// js/host-tools.js : outils de l'animateur sur l'écran de jeu (minuteur ±10 s, renommer une équipe,
// équipes sans téléphone, points négatifs, aperçu de la question suivante, ordre des manches,
// télécommande en lecture seule, sauvegarde de la partie dans un fichier)
// ---------------------------------------------------------------------------
// Chargé après js/index.js. Tout fonctionne sans serveur : rien n'est envoyé ailleurs qu'aux appareils de la partie.
// ---------------------------------------------------------------------------
'use strict';

// ---------------------------------------------------------------------------
// MINUTEUR : rallonger ou raccourcir en direct (télécommande, touches + et -)
// ---------------------------------------------------------------------------
function adjustQuestionTimer(deltaSec) {
    if (!qTimer.total || qTimer.expired) return false;
    const rem = Math.max(1000, timerRemainingMs() + deltaSec * 1000);
    qTimer.remaining = rem;
    if (qTimer.running) qTimer.deadline = performance.now() + rem;
    qTimer.total = Math.max(qTimer.total, Math.ceil(rem / 1000));
    qTimer.lastTick = 0;
    timerChanged();
    showToast(deltaSec > 0 ? `Minuteur : +${deltaSec} s` : `Minuteur : ${deltaSec} s`);
    return true;
}

// ---------------------------------------------------------------------------
// POINTS NÉGATIFS : mauvaise réponse au buzzer (réglage général, ou propre à la manche d'un quiz personnalisé)
// 0 = pas de pénalité, 1 = −10 points (à l'échelle de la manche), 2 = − les points de la question
// ---------------------------------------------------------------------------
function wrongAnswerPenaltyMode() {
    const r = typeof currentRound === 'function' ? currentRound() : null;
    const own = r && r.settings ? r.settings.negative : null;
    if (own != null && own !== '' && own !== 'auto') return Number(own) || 0;
    return Number(readSettings().negative) || 0;
}

function applyWrongPenalty(teamName) {
    if (currentPhase === 'tiebreak') return 0;
    const mode = wrongAnswerPenaltyMode();
    if (!mode || !getTeam(teamName)) return 0;
    const p = mode === 2 ? getCurrentQuestionPoints() : (typeof gameFixedPoints === 'function' ? gameFixedPoints(10) : 10);
    return -addPoints(teamName, -p);   // Ce qui a vraiment été retiré (le score ne passe pas sous 0)
}

// ---------------------------------------------------------------------------
// RENOMMER UNE ÉQUIPE (nom inapproprié, doublon) : tout ce qui est rangé par nom suit
// ---------------------------------------------------------------------------
function renameKey(obj, a, b) {
    if (obj && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, a)) { obj[b] = obj[a]; delete obj[a]; }
}

function renameTeam(oldName, rawNew) {
    const team = getTeam(oldName);
    const name = String(rawNew == null ? '' : rawNew).trim().slice(0, TEAM_NAME_MAX_LENGTH);
    if (!team || !name || name === oldName) return false;
    if (teams.some(t => t !== team && t.name.toLowerCase() === name.toLowerCase())) { showToast('Ce nom est déjà pris par une autre équipe.'); return false; }
    team.name = name;
    renameKey(connections, oldName, name);
    if (connections[name]) connections[name]._teamName = name;
    renameKey(teamNet, oldName, name);
    renameKey(qOutcome, oldName, name);
    if (typeof gameStats !== 'undefined' && gameStats) ['reactions', 'jokers', 'recap'].forEach(k => renameKey(gameStats[k], oldName, name));
    if (typeof lastReaction !== 'undefined') renameKey(lastReaction, oldName, name);
    if (typeof sim !== 'undefined' && sim) ['answers', 'results', 'verdicts', 'fifty'].forEach(k => renameKey(sim[k], oldName, name));
    if (currentBuzzedTeam === oldName) currentBuzzedTeam = name;
    buzzQueue = buzzQueue.map(n => n === oldName ? name : n);
    if (aTimer.team === oldName) aTimer.team = name;
    p2Played.forEach(p => { if (p.team === oldName) p.team = name; });
    undoSnapshot = null;
    refreshUndoButton();
    const popupTitle = document.getElementById('buzz-team-name');
    if (popupTitle && popupTitle.textContent === oldName) popupTitle.textContent = name;
    // Le téléphone reçoit son nouveau nom (il le garde pour se reconnecter), puis son état
    if (connections[name]) {
        safeSend(connections[name], { type: 'joined', teamName: name, emoji: team.emoji, v: APP_VERSION });
        sendStateTo(name);
    }
    renderTeamList();
    updateScoreboard();
    notifyPhonesScores();
    saveGameState();
    syncMaster();
    showToast(`« ${oldName} » s'appelle maintenant « ${name} ».`);
    return true;
}

// Écran d'inscription : double-clic sur une équipe pour la renommer
document.addEventListener('dblclick', e => {
    const chip = e.target.closest && e.target.closest('.team-chip[data-team]');
    if (!chip) return;
    const old = chip.dataset.team;
    uiPrompt(`Nouveau nom pour « ${old} » :`, old, { ok: 'Renommer', maxLength: TEAM_NAME_MAX_LENGTH })
        .then(next => { if (next != null) renameTeam(old, next); });
});

// ---------------------------------------------------------------------------
// ÉQUIPES SANS TÉLÉPHONE : l'animateur buzze pour elles (télécommande, ou touches 1 à 9 sur l'écran)
// ---------------------------------------------------------------------------
function canBuzzFor(teamName) {
    const t = getTeam(teamName);
    return !!t && (practiceMode || !isTeamOnline(teamName));
}

function buzzForTeam(teamName) {
    if (!canBuzzFor(teamName)) return false;
    handleIncomingBuzz(teamName, null);
    return true;
}

function buzzForCandidates() {
    if (!isQuestionActive || currentBuzzedTeam || currentPhase === 'sim') return [];
    return teams.filter(t => !t.blocked && canBuzzFor(t.name) && !practiceMode).map(t => t.name);
}

// ---------------------------------------------------------------------------
// APERÇU DE LA QUESTION SUIVANTE (télécommande)
// ---------------------------------------------------------------------------
function nextQuestionPreview() {
    if (!QUESTIONS && currentPhase !== 'sim') return null;
    const i = currentQuestionIndex + 1;
    let q = null;
    if (currentPhase === 'p1') q = QUESTIONS.phase1 && QUESTIONS.phase1[i];
    else if (currentPhase === 'p2_q' && activeCategory) q = p2Questions()[i];
    else if (currentPhase === 'p3_q') q = QUESTIONS.phase3 && QUESTIONS.phase3[i];
    else if (currentPhase === 'sim' && customGame && customGame.simList) {
        const raw = customGame.simList[i];
        if (raw) return { q: QF_().formatText(raw.q), a: raw.a ? escapeHtml(raw.a) : '' };
        return null;
    }
    if (!q) return null;
    return { q: q.q, a: q.a || '' };
}

// ---------------------------------------------------------------------------
// ORDRE DES MANCHES (quiz personnalisé), modifiable jusqu'au lancement de la partie
// ---------------------------------------------------------------------------
function canReorderRounds() {
    return !!customGame && customGame.roundIndex < 0 && ['rules', 'teams'].includes(currentScreen) && customGame.quiz.rounds.length > 1;
}

function moveCustomRound(index, dir) {
    if (!canReorderRounds()) return false;
    const rounds = customGame.quiz.rounds;
    const j = index + dir;
    if (index < 0 || index >= rounds.length || j < 0 || j >= rounds.length) return false;
    // Composition de la partie : la liste complète (manches retirées comprises) suit le même échange
    const all = customGame.allRounds;
    if (all) {
        const a = all.indexOf(rounds[index]), b = all.indexOf(rounds[j]);
        if (a >= 0 && b >= 0) [all[a], all[b]] = [all[b], all[a]];
    }
    [rounds[index], rounds[j]] = [rounds[j], rounds[index]];
    if (currentScreen === 'rules') showRules();
    saveGameState();
    syncMaster();
    return true;
}

function customRoundOrder() { return customGame ? (customGame.allRounds || customGame.quiz.rounds).map(r => r.id) : null; }

// Reprise : remet les manches dans l'ordre choisi avant le lancement
function applyCustomRoundOrder(order) {
    if (!customGame || !Array.isArray(order)) return;
    const rounds = customGame.allRounds || customGame.quiz.rounds;
    const byId = new Map(rounds.map(r => [r.id, r]));
    if (order.length !== rounds.length || !order.every(id => byId.has(id))) return;
    if (customGame.allRounds) {
        // Composition de la partie : on réordonne la liste complète, sans les manches retirées
        customGame.allRounds = order.map(id => byId.get(id));
        customGame.quiz.rounds = customGame.allRounds.filter(r => !r.skipped);
    } else customGame.quiz.rounds = order.map(id => byId.get(id));
}

// ---------------------------------------------------------------------------
// TÉLÉCOMMANDE EN LECTURE SEULE (co-animateur, arbitre) : un second code, affiché avec la touche P
// ---------------------------------------------------------------------------
function viewerPinFor(pin) {
    // Dérivé du code télécommande : même code de salon, aucun réglage en plus, jamais égal au code principal
    if (!/^\d{4}$/.test(pin || '')) return '';
    const v = String((parseInt(pin, 10) * 7 + 4321) % 10000).padStart(4, '0');
    return v === pin ? String((parseInt(v, 10) + 1) % 10000).padStart(4, '0') : v;
}

// ---------------------------------------------------------------------------
// SAUVEGARDE DE LA PARTIE DANS UN FICHIER (reprendre sur un autre ordinateur)
// ---------------------------------------------------------------------------
function downloadGameSave() {
    saveGameState();
    const s = loadSavedGame();
    if (!s) { showToast('Rien à sauvegarder : la partie n\'a pas commencé.'); return; }
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    downloadText(JSON.stringify({ format: 'qpa-partie', ...s }), `partie-${stamp}.qpa.json`);
    showToast(s.custom ? 'Partie sauvegardée. Sur l\'autre ordinateur, chargez d\'abord le même quiz (.zip).' : 'Partie sauvegardée.');
}

function importGameSave(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
        let s = null;
        try { s = JSON.parse(reader.result); } catch (e) { }
        if (!s || s.format !== 'qpa-partie' || s.v !== 1 || !s.roomCode) { uiAlert("Ce fichier n'est pas une sauvegarde de partie."); return; }
        delete s.format;
        s.savedAt = Date.now();
        storageSet(SAVE_KEY, s);
        resumeSavedGame();
    };
    reader.readAsText(file);
}

// ---------------------------------------------------------------------------
// TOUCHES : + / - (minuteur), 1 à 9 (buzz pour une équipe sans téléphone)
// ---------------------------------------------------------------------------
document.addEventListener('keydown', e => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '+' || e.code === 'NumpadAdd') { adjustQuestionTimer(10); return; }
    if (e.key === '-' || e.code === 'NumpadSubtract') { adjustQuestionTimer(-10); return; }
    const digit = /^(Digit|Numpad)([1-9])$/.exec(e.code);
    if (digit && !practiceMode) {
        const team = teams[parseInt(digit[2], 10) - 1];
        if (team && !isTeamOnline(team.name)) handleIncomingBuzz(team.name, null);
    }
});

// ---------------------------------------------------------------------------
// ÉCRAN ÉPURÉ PENDANT QUE LA TÉLÉCOMMANDE PILOTE ; SANS TÉLÉCOMMANDE, BOUTONS PAUSE ET PARAMÈTRES
// Télécommande connectée (pas en lecture seule) : l'écran ne montre que le jeu, sans boutons de
// commande (tout se fait depuis la télécommande ; le clavier marche toujours). Un petit bouton
// « Télécommande connectée » réaffiche les commandes au besoin.
// ---------------------------------------------------------------------------
let remoteShowControls = false;

function remoteDriving() {
    // Une télécommande muette depuis 20 s (onglet fermé, téléphone en veille) ne compte plus
    const now = Date.now();
    return typeof masterConns !== 'undefined' && [...masterConns].some(c => c.open && !c._readOnly && (!c._seen || now - c._seen < 20000));
}

function updateHostChrome() {
    // Accueil, inscription (ajout à la main), podium et statistiques (diplômes, export) : boutons toujours là
    const remote = remoteDriving() && !['home', 'teams', 'podium', 'stats'].includes(currentScreen) && !practiceMode;
    if (!remote) remoteShowControls = false;
    document.body.classList.toggle('remote-on', remote && !remoteShowControls);

    let chip = document.getElementById('remote-chip');
    if (remote) {
        if (!chip) {
            chip = document.createElement('button');
            chip.id = 'remote-chip';
            chip.type = 'button';
            chip.className = 'remote-chip';
            chip.addEventListener('click', () => { remoteShowControls = !remoteShowControls; updateHostChrome(); });
            document.body.appendChild(chip);
        }
        chip.textContent = remoteShowControls ? '📱 Masquer les commandes' : '📱 Télécommande connectée';
        chip.title = remoteShowControls ? "Revenir à l'écran épuré" : "La télécommande pilote : cliquer pour afficher quand même les commandes sur cet écran";
    } else if (chip) chip.remove();

    // Sans télécommande, en partie : pause et paramètres à portée de souris (touches E et S)
    const showDock = !remote && !['home', 'teams'].includes(currentScreen) && !standActive();
    let dock = document.getElementById('host-dock');
    if (showDock && !dock) {
        dock = document.createElement('div');
        dock.id = 'host-dock';
        dock.className = 'host-dock';
        dock.innerHTML = `<button type="button" class="btn btn-secondary" data-k="pause" title="Touche E">⏸ Pause</button>
            <button type="button" class="btn btn-secondary" data-k="settings" title="Touche S" aria-label="Paramètres">⚙</button>`;
        dock.querySelector('[data-k="pause"]').addEventListener('click', () => { togglePause(); updateHostChrome(); });
        dock.querySelector('[data-k="settings"]').addEventListener('click', () => toggleSettings());
        document.body.appendChild(dock);
    }
    if (dock) {
        dock.hidden = !showDock || !!pauseState;
    }
}
setInterval(updateHostChrome, 800);
['renderView', 'startPause', 'resumeFromPause'].forEach(n => gameHooks.after(n, updateHostChrome));
