let QUESTIONS;

window.onload = function() {
    if (!window.QUESTION_BANK) {
        document.getElementById('main-content').innerHTML = `
            <div class="error-box">
                <h1>Erreur de chargement</h1>
                <p>Impossible de lire le fichier <strong>js/questions.js</strong>. Vérifie que :</p>
                <ol>
                    <li>le fichier <strong>js/questions.js</strong> est bien dans le même dossier que ce fichier HTML ;</li>
                    <li>tu as bien <strong>sauvegardé</strong> les deux fichiers dans ton éditeur de code ;</li>
                    <li>il n'y a pas d'erreur de ponctuation (virgule manquante, guillemet oublié) dans le fichier de questions.</li>
                </ol>
            </div>
        `;
        return;
    }

    // Aperçu ouvert depuis l'éditeur de quiz (index.html?preview=1[&round=…])
    const params = new URLSearchParams(window.location.search);
    if (params.has('preview')) { startPreviewFromEditor(params.get('round'), params.get('question'), params.has('rules')); return; }

    // On affiche l'accueil directement (QUESTIONS sera généré au clic sur "Lancer")
    showHome();
    // Quiz personnalisé chargé lors d'une visite précédente
    restoreCustomQuizFromDb().then(ok => { if (ok && currentScreen === 'home') showHome(); });
};

let currentPhase = '';
let isAnswerRevealed = false;
let pendingTransition = null;
let currentQuestionIndex = 0;
let activeCategory = '';
let activeTeamIndex = -1;
let categoriesDone = [];

let phase2Order = [];
let phase2Turn = 0;
let p2PerTheme = 0;        // Questions par thème, fixé au début de la manche 2 selon le nombre d'équipes
let p2Played = [];         // Thèmes joués : [{ cat, team, questions }] (pour l'export)
let themesReopened = false;
let reopenedTurn = -1;     // Tour où les thèmes ont été rouverts (pour l'afficher)
// Thème choisi pour le tour en cours, en attente du lancement par l'animateur : { turn, cat, by }
let themeChoice = null;

// Départage des égalités avant la manche 2 (ordre de choix des thèmes)
// { groups: [[index]], resolved: [[index] | null], gi, pending: [index], decided: [index], q, used: [texte] }
let tiebreak = null;

// Ordre de choix des thèmes en manche 2 :
// 'lowestFirst' (moins de points d'abord, par défaut), 'highestFirst' (meilleur score d'abord) ou 'random'
let phase2OrderMode = 'lowestFirst';

// Ordre de passage à partir des groupes de scores (du meilleur au moins bon). Dans un groupe à égalité,
// le gagnant du départage reste devant : il choisit avant les autres équipes à égalité.
function orderFromGroups(groups) {
    return phase2OrderMode === 'highestFirst' ? groups.flat() : [...groups].reverse().flat();
}

let p3RevealInterval = null;
let p3FullText = "";
let p3CurrentIndex = 0;

let practiceMode = false;  // Mode entraînement : équipes fictives, rien n'est sauvegardé
let undoSnapshot = null;   // Dernière décision Vrai / Faux, pour le bouton « Annuler »
let isRestoring = false;
let readingPhase = null;   // Lecture de la question (buzzers fermés, faux départ possible)
let removedPlayerIds = []; // Téléphones des équipes retirées : pas de retour automatique

// Écran affiché (sert à reprendre la partie au bon endroit après un rechargement)
// 'home' | 'teams' | 'rules' | 'p1' | 'tiebreak_intro' | 'tiebreak_q' | 'p2_cat' | 'p2_q' | 'p2_theme_done'
// | 'p3_intro' | 'p3_q' | 'pre_podium' | 'podium'
let currentScreen = 'home';

// ---------------------------------------------------------------------------
// RÉGLAGES (liste et limites : js/settings-ui.js, commun avec la télécommande)
// ---------------------------------------------------------------------------
let settingsValues = settingDefaults();
// Son et volume : gardés d'une partie à l'autre sur cet ordinateur
// Son, volume et animations : gardés d'une partie à l'autre sur cet ordinateur
const PREFS_KEY = 'qpa_prefs';
const PREF_KEYS = ['sound', 'volume', ...SETTING_KEYS.filter(k => /^anim[A-Z]/.test(k))];
function savePrefs() {
    const out = {};
    PREF_KEYS.forEach(k => { out[k] = settingsValues[k]; });
    storageSet(PREFS_KEY, out);
}
(function loadPrefs() {
    const p = storageGet(PREFS_KEY);
    if (p) PREF_KEYS.forEach(k => { const c = cleanSetting(k, p[k]); if (c !== undefined) settingsValues[k] = c; });
})();

Sfx.configure(settingsValues.sound, settingsValues.volume);

const FALSE_START_PENALTY_MS = 2000;

function readSettings() {
    return Object.assign({}, settingsValues);
}

// Applique les réglages connus et valides de « values » (les autres clés sont ignorées)
function applySettings(values) {
    if (!values) return;
    // Ancienne option « Jokers » (tout ou rien) : sauvegardes et quiz d'avant le réglage un à un
    if (values.jokers !== undefined && values.jokerFifty === undefined && values.jokerSecond === undefined) {
        const n = values.jokers ? 1 : 0;
        values = Object.assign({}, values, { jokerFifty: n, jokerSecond: n });
    }
    let changed = false;
    SETTING_KEYS.forEach(k => {
        if (values[k] === undefined) return;
        const c = cleanSetting(k, values[k]);
        if (c !== undefined && c !== settingsValues[k]) { settingsValues[k] = c; changed = true; }
    });
    if (changed) onSettingsChanged();
}

function onSettingsChanged() {
    savePrefs();
    if (typeof Sfx !== 'undefined') Sfx.configure(settingsValues.sound, settingsValues.volume);
    if (typeof onExtrasSettingsChanged === 'function') onExtrasSettingsChanged();
    if (isSettingsOpen()) renderSettingsPopup();
}

// Les réglages qui fixent la partie ne bougent plus une fois les règles affichées
function settingsLockedForGame() { return !['home', 'teams'].includes(currentScreen); }

// ---------------------------------------------------------------------------
// SAUVEGARDE AUTOMATIQUE DE LA PARTIE (survit à un rechargement de la page)
// ---------------------------------------------------------------------------
const SAVE_KEY = 'qpa_saved_game';
const SAVE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function saveGameState() {
    // L'entraînement n'écrase jamais une vraie partie sauvegardée
    if (practiceMode || currentScreen === 'home' || !roomCode) return;
    storageSet(SAVE_KEY, {
        v: 1, savedAt: Date.now(), screen: currentScreen,
        roomCode, masterPin,
        teams: teams.map(t => ({ name: t.name, playerId: t.playerId || null, score: t.score, emoji: t.emoji, falseStartMode: t.falseStartMode == null ? null : t.falseStartMode, jokersUsed: t.jokersUsed || null })),
        QUESTIONS: QUESTIONS || null,
        currentPhase, currentQuestionIndex, activeCategory, activeTeamIndex,
        categoriesDone, phase2Order, phase2Turn, p2PerTheme, p2Played, tiebreak, removedPlayerIds, themeChoice,
        phase2OrderMode,
        custom: customGame ? { key: customQuizKey(customGame.quiz), order: customRoundOrder(), setup: customGame.setup || null, preview: customGame.preview || null, roundIndex: customGame.roundIndex, simList: customGame.simList, log: customGame.log, segments: customGame.segments || null, segIndex: customGame.segIndex || 0 } : null,
        settings: readSettings(),
        extras: { stats: gameStats, bonusKey, outcome: qOutcome, outcomeKey: qOutcomeKey, plus: typeof specialsPlusState === 'function' ? specialsPlusState() : null },
        sim: typeof simSaveState === 'function' ? simSaveState() : null
    });
}

function loadSavedGame() {
    const s = storageGet(SAVE_KEY);
    if (!s || s.v !== 1 || !s.roomCode || Date.now() - s.savedAt > SAVE_MAX_AGE_MS) return null;
    return s;
}

function clearSavedGame() { storageRemove(SAVE_KEY); }

function resumeSavedGame() {
    const s = loadSavedGame();
    if (!s) { showHome(); return; }
    // Partie d'un quiz personnalisé : il faut que ce même quiz soit chargé
    if (s.custom) {
        if (!customGame || customQuizKey(customGame.quiz) !== s.custom.key) {
            uiAlert("Cette partie utilisait un autre quiz personnalisé. Rechargez le même fichier .zip (« Ouvrir un quiz (.zip) »), puis reprenez la partie.");
            return;
        }
        if (typeof restoreGameSetup === 'function') restoreGameSetup(s.custom.setup, s.custom.preview);
        if (typeof applyCustomRoundOrder === 'function') applyCustomRoundOrder(s.custom.order);
        customGame.roundIndex = s.custom.roundIndex;
        customGame.simList = s.custom.simList || [];
        customGame.log = s.custom.log || [];
        customGame.segments = s.custom.segments || null;
        customGame.segIndex = s.custom.segIndex || 0;
    } else if (customGame) {
        clearCustomQuiz(); // Partie du quiz de base
    }
    phase2OrderMode = s.phase2OrderMode || 'lowestFirst';

    roomCode = s.roomCode;
    masterPin = s.masterPin || '';
    teams = s.teams.map(t => ({ ...t, blocked: false, jokersUsed: t.jokersUsed || freshJokers() }));
    resetGameStats();
    if (s.extras) {
        if (s.extras.stats) gameStats = Object.assign(newGameStats(), s.extras.stats);
        bonusKey = s.extras.bonusKey || null;
        qOutcome = s.extras.outcome || {};
        qOutcomeKey = s.extras.outcomeKey || null;
        if (typeof restoreSpecialsPlus === 'function') restoreSpecialsPlus(s.extras.plus);
    }
    availableEmojis = SPACE_EMOJIS.filter(e => !teams.some(t => t.emoji === e));
    QUESTIONS = s.QUESTIONS;
    currentPhase = s.currentPhase || '';
    currentQuestionIndex = s.currentQuestionIndex || 0;
    activeCategory = s.activeCategory || '';
    activeTeamIndex = typeof s.activeTeamIndex === 'number' ? s.activeTeamIndex : -1;
    categoriesDone = s.categoriesDone || [];
    phase2Order = s.phase2Order || [];
    phase2Turn = s.phase2Turn || 0;
    p2PerTheme = s.p2PerTheme || 0;
    p2Played = s.p2Played || [];
    tiebreak = s.tiebreak || null;
    removedPlayerIds = s.removedPlayerIds || [];
    themeChoice = s.themeChoice || null;
    applySettings(s.settings);

    keepScreenAwake();
    header.classList.remove('header-hidden');
    updateScoreboard();
    initNetwork();

    // Sans questions générées, on ne peut reprendre qu'à l'inscription des équipes
    const screen = QUESTIONS ? s.screen : 'teams';
    switch (screen) {
        case 'rules': showRules(); break;
        case 'p1': renderGeneralPhase(customRoundTitle('Qualifications'), QUESTIONS.phase1, 'startPhase2Categories'); break;
        case 'c_intro': currentScreen = 'resume'; startCustomRound(customGame.roundIndex); break;
        case 'c_end': roundEndScreen(); break;
        case 'c_grid': if (typeof renderGrid === 'function' && typeof gridActive === 'function' && gridActive()) renderGrid(); else roundEndScreen(); break;
        case 'sim_q': renderSimQuestion(s.sim); break;
        case 'tiebreak_intro':
        case 'tiebreak_q':
        case 'p2_cat':
        case 'p2_theme_done': startPhase2Categories(); break;
        case 'p2_q': renderPhase2Question(); break;
        case 'p3_intro': startPhase3(); break;
        case 'p3_q': renderPhase3Question(); break;
        case 'pre_podium': preparePodiumTransition(); break;
        case 'podium':
        case 'stats': showPodium(); break;
        default: showTeamSetup();
    }
}

// ---------------------------------------------------------------------------
// CLAVIER
// ---------------------------------------------------------------------------
let pinOverlayTimer = null;
document.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    // Ctrl + Z : annuler la dernière décision Vrai / Faux
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); undoLast(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    // P : affiche quelques secondes le code de la télécommande (discret)
    if (e.code === 'KeyP' && masterPin) {
        const overlay = document.getElementById('pin-overlay');
        if (!overlay) return;
        overlay.innerText = 'Code télécommande : ' + masterPin + '  ·  lecture seule : ' + viewerPinFor(masterPin);
        overlay.style.display = 'block';
        clearTimeout(pinOverlayTimer);
        pinOverlayTimer = setTimeout(() => { overlay.style.display = 'none'; }, 6000);
        return;
    }

    // T : mettre en pause / relancer le minuteur
    if (e.code === 'KeyT') { toggleTimer(); return; }

    // M : couper / remettre le son
    if (e.code === 'KeyM') { toggleSound(); return; }

    // S : paramètres (aussi pendant la partie : son, minuteurs…)
    if (e.code === 'KeyS' && currentScreen !== 'home') { toggleSettings(); return; }

    // E : pause / entracte
    if (e.code === 'KeyE' && currentScreen !== 'home') { togglePause(); return; }

    // B : question bonus (points doublés)
    if (e.code === 'KeyB') { toggleBonus(); return; }

    // L : lire / mettre en pause le son ou la vidéo de la question
    if (e.code === 'KeyL') { toggleQuestionMedia(); return; }

    // O : ouvrir les buzzers sans attendre la fin de la lecture
    if (e.code === 'KeyO') { endReadingPhase(); return; }

    // Entraînement : touches 1 à 9 = buzz de l'équipe n°1 à 9 (hors entraînement : équipes sans téléphone, voir js/host-tools.js)
    const digit = /^(Digit|Numpad)([1-9])$/.exec(e.code);
    if (practiceMode && digit) {
        const team = teams[parseInt(digit[2], 10) - 1];
        if (team) handleIncomingBuzz(team.name, null);
        return;
    }

    // Espace (manche 3) : dévoile le texte tant que la touche est enfoncée
    if (currentPhase === 'p3_q' && e.code === 'Space' && !currentBuzzedTeam) {
        e.preventDefault();
        startP3Reveal();
    }
});

document.addEventListener('keyup', (e) => {
    if (currentPhase === 'p3_q' && e.code === 'Space') {
        e.preventDefault();
        stopP3Reveal();
    }
});

const mainContent = document.getElementById('main-content');
const scoreboard = document.getElementById('scoreboard');
const header = document.getElementById('main-header');

// ---------------------------------------------------------------------------
// CLASSEMENT (bandeau du haut + téléphones)
// ---------------------------------------------------------------------------
// Animation des scores : vert qui monte quand une équipe gagne des points, rouge qui descend quand elle en perd.
// Gardée d'un rafraîchissement à l'autre (le bandeau est redessiné souvent) jusqu'à la fin de l'animation.
const SCORE_FX_MS = 1400;
const shownScores = {};   // Dernier score affiché de chaque équipe
const scoreFx = {};       // { équipe: { delta, at } }
function scoreFxFor(team) {
    const before = shownScores[team.name];
    shownScores[team.name] = team.score;
    const quiet = isRestoring || ['home', 'teams'].includes(currentScreen);
    if (before !== undefined && before !== team.score && !quiet) {
        const prev = scoreFx[team.name];
        // Plusieurs changements rapprochés (points + pari…) : un seul badge avec le total
        const delta = (prev && Date.now() - prev.at < SCORE_FX_MS && Math.sign(prev.delta) === Math.sign(team.score - before) ? prev.delta : 0) + team.score - before;
        scoreFx[team.name] = { delta, at: Date.now() };
    }
    const fx = scoreFx[team.name];
    if (!fx) return null;
    const elapsed = Date.now() - fx.at;
    if (elapsed >= SCORE_FX_MS) { delete scoreFx[team.name]; return null; }
    return { delta: fx.delta, elapsed };
}

function updateScoreboard() {
    const oldPositions = {};
    Array.from(scoreboard.children).forEach(el => {
        const name = el.getAttribute('data-team');
        oldPositions[name] = el.getBoundingClientRect();
    });

    const sortedTeams = [...teams].sort((a, b) => b.score - a.score);

    // Calculer les vrais rangs pour le Top 3
    let tempRank = 1;
    for (let i = 0; i < sortedTeams.length; i++) {
        if (i > 0 && sortedTeams[i].score < sortedTeams[i - 1].score) tempRank++;
        sortedTeams[i].tempRank = tempRank;
    }

    scoreboard.innerHTML = '';
    sortedTeams.forEach(team => {
        const teamDiv = document.createElement('div');
        teamDiv.className = 'team-score';
        teamDiv.setAttribute('data-team', team.name);

        // Coloration dynamique sur toute la durée du jeu (dès qu'une équipe marque au moins 1 point)
        if (team.score > 0 && team.tempRank <= 3) teamDiv.classList.add('rank-' + team.tempRank);

        if (isTeamOffline(team.name)) teamDiv.classList.add('offline');
        teamDiv.innerHTML = `<span class="team-header-name" title="${escapeHtml(team.name)}">${team.emoji} ${escapeHtml(team.name)}</span> <span class="team-header-pts">${ptsLabel(team.score)}</span>`;
        const fx = scoreFxFor(team);
        if (fx) {
            teamDiv.classList.add(fx.delta > 0 ? 'score-up' : 'score-down');
            teamDiv.style.setProperty('--fx-delay', -fx.elapsed + 'ms');
            const badge = document.createElement('span');
            badge.className = 'score-delta';
            badge.textContent = (fx.delta > 0 ? '+' : '−') + Math.abs(fx.delta);
            badge.setAttribute('aria-hidden', 'true');
            teamDiv.appendChild(badge);
            // Fin de l'animation : l'équipe retrouve son allure normale (anneau du podium…)
            setTimeout(() => { teamDiv.classList.remove('score-up', 'score-down'); badge.remove(); }, SCORE_FX_MS - fx.elapsed);
        }
        scoreboard.appendChild(teamDiv);
    });

    Array.from(scoreboard.children).forEach(el => {
        const name = el.getAttribute('data-team');
        const oldRect = oldPositions[name];
        if (oldRect) {
            const newRect = el.getBoundingClientRect();
            const deltaX = oldRect.left - newRect.left;
            const deltaY = oldRect.top - newRect.top;

            if ((deltaX !== 0 || deltaY !== 0) && (typeof animOn !== 'function' || animOn('animScores'))) {
                el.style.transform = `translate(${deltaX}px, ${deltaY}px)`;
                el.style.transition = 'none';

                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        el.style.transform = '';
                        el.style.transition = 'transform 0.8s cubic-bezier(0.34, 1.56, 0.64, 1)';
                        setTimeout(() => { el.style.transition = ''; }, 800);
                    });
                });
            }
        }
    });

    notifyPhonesScores();
}

// Score et rang affichés sur les téléphones (une fois la partie lancée)
function scoresVisibleOnPhones() { return !['home', 'teams', 'rules'].includes(currentScreen); }

function scoreMessageFor(teamName) {
    const ranks = computeRanks();
    const r = ranks.find(t => t.name === teamName);
    if (!r) return null;
    const tied = ranks.filter(t => t.rank === r.rank).length > 1;
    return { type: 'score', score: r.score, rank: r.rank, total: teams.length, tied };
}

function notifyPhonesScores() {
    if (!scoresVisibleOnPhones()) return;
    Object.keys(connections).forEach(name => {
        const msg = scoreMessageFor(name);
        if (msg) sendToTeam(name, msg);
    });
}

// Appelé par js/network.js après l'état du buzzer (reconnexion d'un téléphone, etc.)
function extraStateMessagesFor(teamName) {
    const out = [timerMessage(), answerTimerMessage()];
    if (scoresVisibleOnPhones()) {
        const s = scoreMessageFor(teamName);
        if (s) out.push(s);
    }
    out.push(featuresMessage());
    // Fin de partie : récapitulatif personnel des questions
    if (['podium', 'stats'].includes(currentScreen)) out.push(recapMessageFor(teamName));
    return out;
}

// ---------------------------------------------------------------------------
// AFFICHAGE
// ---------------------------------------------------------------------------
function renderView(html) {
    // Le bouton « Question suivante » ne concerne que la question affichée
    const skipBtn = document.getElementById('btn-skip-question');
    if (skipBtn) skipBtn.style.display = 'none';
    // Changer d'écran ferme la question : plus de minuteur ni d'annulation possible
    stopQuestionTimer();
    cancelReadingPhase();
    stopAnswerTimer();
    if (!isRestoring) undoSnapshot = null;

    mainContent.innerHTML = `<div class="fit-outer"><div class="fit-inner"><div class="animate-enter">${html}</div></div></div>`;
    watchViewFit();
    afterRenderView();
    saveGameState();
    setTimeout(syncMaster, 150); // Léger délai pour s'assurer que les variables sont à jour
}

// ---------------------------------------------------------------------------
// L'écran doit toujours tenir dans l'affichage (vidéoprojecteur, TV) : si le contenu est trop haut,
// on le réduit juste assez au lieu de le faire défiler. Recalculé à chaque changement de taille
// (fenêtre, réponse révélée, image chargée…).
// ---------------------------------------------------------------------------
const FIT_MIN_SCALE = 0.45;   // En dessous, on préfère laisser défiler
let fitObserver = null;
let fitFrame = 0;

function fitView() {
    fitFrame = 0;
    const outer = mainContent.querySelector('.fit-outer');
    const inner = outer && outer.firstElementChild;
    if (!inner) return;
    const cs = getComputedStyle(mainContent);
    const avail = mainContent.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    // Hauteur sans réduction pour une largeur donnée (transform n'agit pas sur la mise en page).
    // Réduit d'un facteur s, le contenu peut être mis en page plus large (100 % / s) : il occupe alors
    // toute la largeur de l'écran et devient moins haut.
    const heightAt = s => { inner.style.width = s < 1 ? (100 / s) + '%' : ''; return inner.offsetHeight; };
    inner.style.transform = '';
    let scale = 1;
    let natural = heightAt(1);
    if (avail > 0 && natural > avail + 1) {
        // Plus grand facteur qui fait tenir le contenu (recherche par dichotomie)
        let lo = FIT_MIN_SCALE, hi = Math.min(1, avail / natural * 1.6);
        if (heightAt(lo) * lo > avail) hi = lo;
        for (let i = 0; i < 7 && hi - lo > 0.005; i++) {
            const mid = (lo + hi) / 2;
            if (heightAt(mid) * mid <= avail) lo = mid; else hi = mid;
        }
        scale = Math.floor(lo * 1000) / 1000;
        natural = heightAt(scale);
    } else {
        inner.style.width = '';
    }
    inner.style.transform = scale < 1 ? `scale(${scale})` : '';
    outer.style.height = scale < 1 ? Math.ceil(natural * scale) + 'px' : '';
    document.body.classList.toggle('view-scaled', scale < 1);
}

function scheduleFit() {
    if (!fitFrame) fitFrame = requestAnimationFrame(fitView);
}

function watchViewFit() {
    if (!window.ResizeObserver) return;
    if (!fitObserver) fitObserver = new ResizeObserver(scheduleFit);
    fitObserver.disconnect();
    fitObserver.observe(mainContent);
    const inner = mainContent.querySelector('.fit-inner');
    if (inner) fitObserver.observe(inner);
    fitView();
}

function showHome() {
    currentScreen = 'home';
    header.classList.add('header-hidden');
    pendingTransition = { action: 'startGame', title: 'Accueil', label: 'Démarrer le jeu' }; // Signal télécommande

    const saved = loadSavedGame();
    let resumeHtml = '';
    if (saved && saved.screen !== 'home') {
        const time = new Date(saved.savedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
        resumeHtml = `
                <div class="resume-box">
                    <span class="home-ico" aria-hidden="true">${HOME_ICONS.history}</span>
                    <span class="resume-text"><strong>Une partie en cours a été trouvée</strong>
                        <span>Salon ${escapeHtml(saved.roomCode)} · ${saved.teams.length} équipe(s) · sauvegardée à ${time}</span></span>
                    <button class="btn btn-primary" onclick="resumeSavedGame()">Reprendre la partie</button>
                </div>`;
    }

    // Accueil : le logo, puis un seul panneau (partie en cours, quiz joué, bouton principal) ;
    // les outils de l'animateur en bas, sur une ligne discrète
    const tool = (icon, label, attrs, title) => {
        const tag = attrs.startsWith('href') ? 'a' : 'button';
        return `<${tag} ${tag === 'button' ? 'type="button" ' : ''}class="home-tool" ${attrs}${title ? ` title="${title}"` : ''}><span class="home-tool-icon" aria-hidden="true">${HOME_ICONS[icon]}</span><span>${label}</span></${tag}>`;
    };
    renderView(`
        ${QPA.assoLogoHtml('assoc-logo')}
        <div class="home-container">
            <img src="assets/logo.png" alt="Questions pour un Astronome" class="home-logo">
            <section class="home-panel">
                ${resumeHtml}
                ${customHomeHtml()}
                <button class="btn ${resumeHtml ? 'btn-secondary' : 'btn-primary'} btn-lg home-start" onclick="startGame()">${resumeHtml ? 'Nouvelle partie' : 'Démarrer'}</button>
            </section>
            ${customGame && customGame.source === 'file' ? '' : sharedQuizzesHtml()}
            ${typeof quizLibraryHtml === 'function' ? quizLibraryHtml() : ''}
            <nav class="home-links" aria-label="Outils de l'animateur">
                <span class="home-tool-group">
                    ${tool('edit', 'Éditeur de quiz', 'href="editor.html" target="_blank" rel="noopener"')}
                    ${tool('target', 'Mode entraînement', 'onclick="startPractice()"', "Équipes fictives : pour découvrir les commandes, rien n'est gardé")}
                    ${tool('replay', 'Répétition automatique', 'onclick="startRehearsal()"', 'Le quiz chargé est joué tout seul par des équipes fictives, avec un rapport à la fin')}
                </span>
                <span class="home-tool-group">
                    ${tool('folder', 'Reprendre depuis un fichier', `onclick="document.getElementById('save-file-input').click()"`, 'Fichier .qpa.json créé avec « Sauvegarder la partie » (Paramètres)')}
                    ${tool('history', 'Historique', 'onclick="showHistory()"', 'Parties terminées sur cet ordinateur, tournoi, questions déjà jouées')}
                </span>
                <span class="home-tool-group">
                    ${tool('settings', 'Paramètres', 'onclick="toggleSettings(true)"', 'Touche S')}
                    ${tool('help', 'Aide', 'href="aide.html" target="_blank" rel="noopener"')}
                    ${tool('info', 'À propos', 'onclick="QPA.openAbout()"')}
                </span>
            </nav>
        </div>
    `);
}

async function startGame() {
    if (practiceMode) return;
    if (loadSavedGame() && !(await uiConfirm('Commencer une nouvelle partie ? La partie sauvegardée sera effacée.', { ok: 'Nouvelle partie', danger: true }))) return;
    clearSavedGame();
    resetGameStats();
    bonusKey = null;
    if (typeof resetSpecialsPlus === 'function') resetSpecialsPlus();
    if (customGame) applySettings(customGame.quiz.settings);
    keepScreenAwake();
    header.classList.remove('header-hidden');
    showTeamSetup();
}

// ---------------------------------------------------------------------------
// REJOUER : nouvelle partie sans recharger la page (mêmes équipes, nouvelles équipes, ou accueil)
// ---------------------------------------------------------------------------
let replayArmed = { mode: null, at: 0 };
function requestReplay(btn, mode) {
    // Deux appuis (le second dans les 4 secondes) : les scores de la partie sont effacés
    if (replayArmed.mode === mode && Date.now() - replayArmed.at < 4000) { replayArmed = { mode: null, at: 0 }; replayGame(mode); return; }
    replayArmed = { mode, at: Date.now() };
    if (btn) {
        const label = btn.textContent;
        btn.textContent = 'Confirmer ?';
        btn.classList.add('arming');
        setTimeout(() => { if (btn.isConnected) { btn.textContent = label; btn.classList.remove('arming'); } }, 4000);
    }
}

// mode : 'same' (mêmes équipes, inscription), 'new' (téléphones renvoyés à la connexion), 'home' (accueil, équipes gardées)
function replayGame(mode) {
    if (practiceMode) return;
    if (typeof pauseState !== 'undefined' && pauseState) resumeFromPause();
    clearSavedGame();
    resetGameStats();
    bonusKey = null;
    if (typeof resetSpecialsPlus === 'function') resetSpecialsPlus();
    undoSnapshot = null;
    stopQuestionTimer();
    cancelReadingPhase();
    stopAnswerTimer();
    document.getElementById('buzz-popup').style.display = 'none';
    QUESTIONS = null;
    currentPhase = ''; currentQuestionIndex = 0; activeCategory = ''; activeTeamIndex = -1;
    categoriesDone = []; phase2Order = []; phase2Turn = 0; p2PerTheme = 0; p2Played = [];
    themesReopened = false; reopenedTurn = -1; themeChoice = null; tiebreak = null;
    isAnswerRevealed = false; isQuestionActive = false; currentBuzzedTeam = null; buzzQueue = [];
    pendingTransition = null;
    if (typeof sim !== 'undefined') sim = null;
    if (customGame) { customGame.roundIndex = -1; customGame.log = []; customGame.segments = null; customGame.segIndex = 0; applySettings(customGame.quiz.settings); }

    if (mode === 'new') {
        // Chaque téléphone revient à l'écran de connexion (même code de salon)
        Object.keys(connections).forEach(name => {
            const conn = connections[name];
            safeSend(conn, { type: 'removed', reason: 'newGame' });
            conn._teamName = null;
            setTimeout(() => { try { conn.close(); } catch (e) { } }, 500);
        });
        connections = {};
        Object.keys(teamNet).forEach(k => delete teamNet[k]);
        teams = [];
        removedPlayerIds = [];
        availableEmojis = SPACE_EMOJIS.slice();
    } else {
        teams.forEach(t => { t.score = 0; t.blocked = false; t.jokersUsed = freshJokers(); });
    }
    // Téléphones restés connectés : ils quittent leur écran de podium
    if (mode !== 'new') broadcastToTeams({ type: 'replay' });
    updateScoreboard();
    notifyPhonesScores();
    if (mode === 'home') { showHome(); syncMaster(); return; }
    header.classList.remove('header-hidden');
    showTeamSetup();
    broadcastToTeams({ type: 'lock', winner: 'Nouvelle partie !' });
    syncMaster();
}

// Test de connexion (bouton à l'inscription des équipes) : résultat dans une fenêtre
async function showConnectionTest() {
    const old = document.getElementById('conn-test');
    if (old) old.remove();
    const box = document.createElement('div');
    box.className = 'about-overlay';
    box.id = 'conn-test';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.innerHTML = `<div class="about-sheet conn-test"><span class="eyebrow">Avant la soirée</span><h2>Test de la connexion</h2>
        <p class="about-small">Test en cours (quelques secondes)…</p><ul class="conn-test-list"></ul>
        <div class="about-actions"><button type="button" class="btn btn-primary" data-close>Fermer</button></div></div>`;
    box.addEventListener('click', e => { if (e.target === box || e.target.closest('[data-close]')) box.remove(); });
    document.body.appendChild(box);
    const results = await runConnectionTest(!!(peer && peer.open));
    if (!box.isConnected) return;
    const allOk = results.every(r => r.ok !== false);
    box.querySelector('.about-small').textContent = allOk
        ? "Tout est prêt. Pour être sûr, faites rejoindre un téléphone en 4G (Wi-Fi coupé)."
        : 'Des points sont à vérifier :';
    box.querySelector('.conn-test-list').innerHTML = results.map(r => `
        <li class="${r.ok === true ? 'ok' : r.ok === false ? 'ko' : 'na'}"><strong>${r.ok === true ? '✓' : r.ok === false ? '✗' : '–'} ${escapeHtml(r.label)}</strong>
            ${r.detail ? `<span>${escapeHtml(r.detail)}</span>` : ''}</li>`).join('');
}

function toggleSound() {
    applySettings({ sound: settingsValues.sound ? 0 : 1 });
    showToast(settingsValues.sound ? 'Son activé' : 'Son coupé');
    if (settingsValues.sound) Sfx.play('reveal');
    saveGameState();
    syncMaster();
}

// ---------------------------------------------------------------------------
// MODE ENTRAÎNEMENT
// ---------------------------------------------------------------------------
const PRACTICE_TEAMS = ['Pulsars', 'Quasars', 'Nébuleuses', 'Comètes'];

function startPractice() {
    if (currentScreen !== 'home') return;
    practiceMode = true;
    document.body.classList.add('practice');
    keepScreenAwake();
    header.classList.remove('header-hidden');
    if (customGame) applySettings(customGame.quiz.settings);
    else applySettings({ p1: 5, p2: 2, p3: 2 }); // Partie courte
    showTeamSetup();
    PRACTICE_TEAMS.forEach(name => addTeam(name));
    renderPracticeBanner();
}

function renderPracticeBanner() {
    const el = document.getElementById('practice-banner');
    if (!el) return;
    el.style.display = practiceMode ? 'flex' : 'none';
    if (!practiceMode) return;
    const keys = teams.slice(0, 9).map((t, i) => `<span><kbd>${i + 1}</kbd> ${escapeHtml(t.name)}</span>`).join('');
    el.innerHTML = `
        <strong>${typeof rehearsal !== 'undefined' && rehearsal ? 'Répétition automatique' : customGame && customGame.source === 'preview' ? 'Aperçu' : 'Entraînement'}</strong>
        <span class="pb-keys">${typeof rehearsal !== 'undefined' && rehearsal ? 'Le jeu avance tout seul, rapport à la fin' : keys ? 'Simuler un buzz : ' + keys : ''}</span>
        <button class="btn btn-ghost" onclick="quitPractice()">Quitter</button>`;
}

async function quitPractice() {
    // Aperçu ouvert depuis l'éditeur : on ferme l'onglet (recharger relancerait l'aperçu)
    if (customGame && customGame.source === 'preview') {
        if (!(await uiConfirm("Quitter l'aperçu ? Rien n'est conservé.", { ok: 'Quitter' }))) return;
        window.close();
        // Onglet qui ne peut pas se fermer seul (ouvert à la main) : retour à l'éditeur
        setTimeout(() => { window.location.href = 'editor.html'; }, 200);
        return;
    }
    if (!(await uiConfirm("Quitter l'entraînement ? Rien n'est conservé.", { ok: 'Quitter' }))) return;
    window.location.reload(); // La vraie partie sauvegardée, s'il y en a une, est intacte
}

function exportResults() {
    let content = "=========================================\n";
    content += "  RÉSULTATS : QUESTIONS POUR UN ASTRONOME\n";
    content += "=========================================\n\n";

    content += "--- CLASSEMENT FINAL ---\n";

    let allRankedTeams = [...teams].sort((a, b) => b.score - a.score);
    let currentRank = 1;
    for (let i = 0; i < allRankedTeams.length; i++) {
        if (i > 0 && allRankedTeams[i].score < allRankedTeams[i - 1].score) {
            currentRank++;
        }
        content += `${currentRank}. ${allRankedTeams[i].emoji} ${allRankedTeams[i].name} - ${allRankedTeams[i].score} pts\n`;
    }

    content += teamRecapExportText();

    content += "\n=========================================\n";
    content += "  QUESTIONS & RÉPONSES DU JEU\n";
    content += "=========================================\n\n";
    if (customGame) {
        content += customExportText();
        downloadText(content, 'Resultats_' + (customGame.quiz.meta.title || 'Quiz').replace(/[^\w-]+/g, '_') + '.txt');
        return;
    }

    const writeQuestion = (q, i) => {
        content += `Q${i + 1} (${q.pts} pts): ${q.q}\nR: ${q.a}\n`;
        if (q.d) content += `> ${q.d}\n`;
        content += `\n`;
    };

    content += "--- QUALIFICATIONS (Phase 1) ---\n";
    QUESTIONS.phase1.forEach(writeQuestion);

    content += "--- A LA CARTE (Phase 2) ---\n";
    if (p2Played.length > 0) {
        // Thèmes réellement joués, dans l'ordre, avec l'équipe qui les a choisis
        p2Played.forEach(p => {
            content += `\n[ Thème : ${p.cat} · équipe ${p.team} ]\n`;
            p.questions.forEach(writeQuestion);
        });
    } else {
        Object.keys(QUESTIONS.phase2).forEach(cat => {
            content += `\n[ Thème : ${cat} ]\n`;
            p2Questions(cat).forEach(writeQuestion);
        });
    }

    content += "--- LE JEU DECISIF (Phase 3) ---\n";
    QUESTIONS.phase3.forEach(writeQuestion);
    downloadText(content, "Resultats_Astronomie.txt");
}

function downloadText(content, fileName) {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function showRules() {
    currentScreen = 'rules';
    pendingTransition = { action: 'startPhase1', title: 'Règles du jeu', label: 'Lancer la partie' };
    if (customGame) { renderView(customRulesHtml()); return; }

    const settings = readSettings();
    const p1Count = QUESTIONS.phase1 ? QUESTIONS.phase1.length : 0;
    const p2Keys = QUESTIONS.phase2 ? Object.keys(QUESTIONS.phase2) : [];
    const p2Count = computeP2PerTheme(teams.length);
    const p3Count = QUESTIONS.phase3 ? QUESTIONS.phase3.length : 0;
    const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

    renderView(`
        <div class="screen-head">
            <span class="eyebrow">Avant de commencer</span>
            <h1>Règles du jeu</h1>
        </div>

        <p class="rules-intro">
            ${basePercentOn() ? `Partie notée sur <b>${QuizFormat.SCORING_TOTAL} points</b> : qualifications ${BASE_WEIGHTS.p1} %, à la carte ${BASE_WEIGHTS.p2} %, jeu décisif ${BASE_WEIGHTS.p3} %. Plus une question est difficile, plus elle rapporte.<br>`
                : 'Chaque manche mélange des questions <b>faciles (10 pts)</b>, <b>moyennes (20 pts)</b> et <b>difficiles (30 pts)</b>.<br>'}
            <span>Une seule tentative par équipe et par question${settings.timer ? `, ${settings.timer} secondes pour buzzer` : ''}.</span><br>
            <span>Après un buzz, <b>${settings.answerTime} secondes</b> pour répondre.</span>
            ${settings.falseStart === 3 ? "<br><span><b>Lecture de la question :</b> les buzzers restent verrouillés jusqu'à la fin de la lecture.</span>" : settings.falseStart ? `<br><span><b>Faux départ :</b> attendez la fin de la lecture pour buzzer, sinon ${settings.falseStart === 2 ? "l'équipe est bloquée pour la question" : 'buzzer impossible pendant 2 secondes'}.</span>` : ''}
        </p>

        <div class="rules-grid">
            <article class="rule-card">
                <span class="rule-num">1</span>
                <h3>Qualifications</h3>
                <ul>
                    <li><strong>${plural(p1Count, 'question')}</strong> pour tout le monde.</li>
                    <li>La première équipe qui buzze répond.</li>
                    <li>Le classement donne l'ordre de passage de la manche suivante : ${phase2OrderMode === 'highestFirst' ? "l'équipe en tête choisit son thème en premier" : phase2OrderMode === 'random' ? "(tiré au hasard)" : "l'équipe qui a le moins de points choisit son thème en premier"}. En cas d'égalité, une question de départage (sans points).</li>
                </ul>
            </article>

            <article class="rule-card">
                <span class="rule-num">2</span>
                <h3>À la carte</h3>
                <ul>
                    <li><strong>${plural(p2Keys.length, 'thème')}</strong>, choisis à tour de rôle${phase2OrderMode === 'highestFirst' ? ", du meilleur score au moins bon" : phase2OrderMode === 'random' ? ', dans un ordre tiré au hasard' : ', en commençant par le moins de points'}.</li>
                    <li><strong>${plural(p2Count, 'question')}</strong> par thème, pour l'équipe qui l'a choisi.</li>
                    <li><strong>Le vol :</strong> si l'équipe se trompe, les autres peuvent buzzer pour voler les points${settings.stealTimer ? ` (${settings.stealTimer} secondes)` : ''}. Une seule chance !</li>
                    ${teams.length > p2Keys.length ? `<li>Plus d'équipes que de thèmes : les thèmes reviennent avec de nouvelles questions.</li>` : ''}
                </ul>
            </article>

            <article class="rule-card">
                <span class="rule-num">3</span>
                <h3>Le jeu décisif</h3>
                <ul>
                    <li><strong>${plural(p3Count, 'question')} longue${p3Count > 1 ? 's' : ''}</strong> du type « Qui / que suis-je ? ».</li>
                    <li>Le texte apparaît petit à petit : buzzez dès que vous avez trouvé.</li>
                </ul>
            </article>
        </div>

        <div class="screen-actions">
            ${typeof gameSetupSummaryHtml === 'function' ? gameSetupSummaryHtml() : ''}
            <button class="btn btn-primary btn-lg" onclick="startPhase1()">Lancer la partie</button>
        </div>
    `);
}

function showTeamSetup() {
    currentScreen = 'teams';
    initNetwork();
    // The pending transition is now to go to the rules
    pendingTransition = { action: 'goToRules', title: 'Équipes', label: 'Voir les règles' };

    const btnSettings = document.getElementById('btn-settings-toggle');
    if (btnSettings) btnSettings.style.display = 'block';

    renderView(`
        <div class="screen-head">
            <span class="eyebrow">Inscription des ${words().many}</span>
            <h1>Rejoignez la partie</h1>
        </div>

        <div class="join-panel">
            <div id="qrcode-container" class="qr-card"></div>
            <div class="join-info">
                <span class="eyebrow">Scannez le QR code ou allez sur</span>
                <span class="join-url" id="join-url"></span>
                <span class="eyebrow join-step">puis entrez le code</span>
                <div class="room-code" id="room-code-display">${escapeHtml(roomCode || '…')}</div>
            </div>
        </div>
        ${isTurnConfigured() ? '' : `<p class="turn-warning">Relais TURN non configuré (config/turn-config.js) : la connexion peut échouer sur un Wi-Fi public ou en 4G.</p>`}

        <p class="wifi-tip">Conseil : invitez les joueurs à se connecter au même Wi-Fi que cet écran. Les téléphones passent alors en direct, sans relais (et sans consommer le quota du relais TURN).
            <button type="button" class="link-inline" onclick="showConnectionTest()">Tester la connexion</button></p>

        <div id="team-list" class="team-list"></div>

        <div class="screen-actions">
            <form class="manual-add" onsubmit="addTeam(this.elements.name.value); this.reset(); return false;">
                <input type="text" id="teamName-input" name="name" class="field" maxlength="15" placeholder="Ajouter ${words().one === 'joueur' ? 'un joueur' : 'une équipe'} à la main" autocomplete="off">
                <button type="submit" class="btn btn-secondary">Ajouter</button>
            </form>
            <button class="btn btn-primary" onclick="goToRules()">Voir les règles</button>
        </div>
    `);
    renderTeamList();
    renderRoomQr();
}

// GÉNÉRATION DYNAMIQUE DU QR CODE (refait si le code du salon change)
function renderRoomQr() {
    const qrContainer = document.getElementById("qrcode-container");
    if (!qrContainer || !roomCode || typeof QRCode === 'undefined') return;
    qrContainer.innerHTML = "";

    let currentUrl = window.location.href.split(/[?#]/)[0];
    if (currentUrl.endsWith('index.html')) currentUrl = currentUrl.replace('index.html', '');
    if (!currentUrl.endsWith('/')) currentUrl += '/';

    const buzzerUrl = joinUrl();

    // Adresse lisible pour ceux qui ne peuvent pas scanner
    const urlEl = document.getElementById('join-url');
    if (urlEl) {
        const shortUrl = (currentUrl + 'buzzer.html').replace(/^https?:\/\//, '');
        urlEl.innerHTML = '<strong>' + escapeHtml(shortUrl) + '</strong>';
    }

    new QRCode(qrContainer, {
        text: buzzerUrl,
        width: 280,
        height: 280,
        colorDark : "#191631",
        colorLight : "#ffffff",
        correctLevel : QRCode.CorrectLevel.M
    });
}

function renderTeamList() {
    renderPracticeBanner();
    const list = document.getElementById('team-list');
    if (!list) return;
    if (teams.length === 0) {
        list.innerHTML = '<span class="team-list-empty">Les équipes apparaîtront ici…</span>';
        return;
    }
    list.innerHTML = teams.map(t => `<div class="team-chip${isTeamOffline(t.name) ? ' offline' : ''}" data-team="${escapeHtml(t.name)}">${t.emoji} ${escapeHtml(t.name)}</div>`).join('');
}

function revealAnswer() {
    if (!document.getElementById('answer')) return; // Pas de question à l'écran
    isAnswerRevealed = true;
    isQuestionActive = false;
    stopQuestionTimer();
    cancelReadingPhase();
    stopAnswerTimer();

    document.getElementById('answer').classList.add('visible');
    if (currentPhase !== 'tiebreak') Sfx.play('reveal');
    commitQuestionStats();
    startRevealImages();
    const btnReveal = document.getElementById('btn-reveal');
    if (btnReveal) btnReveal.style.display = 'none';
    const controls = document.getElementById('active-team-controls');
    if (controls) controls.style.display = 'none';
    const btnSkip = document.getElementById('btn-skip-question');
    if (btnSkip) btnSkip.style.display = 'block';

    lockAllBuzzers(); // On verrouille immédiatement tous les téléphones
    syncMaster();
}

// Fonction qui sélectionne n questions intelligemment (1/3 de chaque difficulté)
function selectQuestions(bankArray, totalNeeded) {
    if (!bankArray || bankArray.length === 0) return [];

    // Sécurité : on ne peut pas demander plus de questions qu'il n'y en a dans la banque
    totalNeeded = Math.min(totalNeeded, bankArray.length);

    // Composition de la partie : répartition des difficultés choisie par l'animateur (js/game-setup.js)
    // et difficulté d'après les parties jouées (diffOf : texte de la question → 1..3)
    const weights = typeof gameSetupDiff === 'function' ? gameSetupDiff() : null;
    const diffOf = typeof gameSetupBaseDiffOf === 'function' ? gameSetupBaseDiffOf() : null;
    const dOf = q => (diffOf && diffOf(q)) || q.pts;
    if (weights || diffOf) {
        const pools = [1, 2, 3].map(d => shuffle(bankArray.filter(q => dOf(q) === d)));
        if (!weights) {
            // Tirage habituel (un tiers de chaque), avec la difficulté d'après les parties jouées
            const third = Math.floor(totalNeeded / 3);
            const picked = pools.flatMap(p => p.splice(0, Math.min(third, p.length)));
            return shuffle(picked.concat(shuffle(pools.flat()).slice(0, totalNeeded - picked.length)));
        }
        const quotas = QuizFormat.diffQuotas(pools.map(p => p.length), totalNeeded, weights);
        return shuffle(pools.flatMap((p, i) => p.slice(0, quotas[i])));
    }

    // On trie la banque par difficulté
    let diff1 = bankArray.filter(q => q.pts === 1);
    let diff2 = bankArray.filter(q => q.pts === 2);
    let diff3 = bankArray.filter(q => q.pts === 3);

    shuffle(diff1); shuffle(diff2); shuffle(diff3);

    // On calcule le minimum syndical par difficulté (ex: si on veut 5 questions, on veut min 1 de chaque)
    const minPerDiff = Math.floor(totalNeeded / 3);
    let selected = [];

    // On prend 1/3 de Faciles, 1/3 de Moyennes, 1/3 de Difficiles (dans la limite des stocks disponibles)
    selected.push(...diff1.splice(0, Math.min(minPerDiff, diff1.length)));
    selected.push(...diff2.splice(0, Math.min(minPerDiff, diff2.length)));
    selected.push(...diff3.splice(0, Math.min(minPerDiff, diff3.length)));

    // S'il manque des questions pour atteindre le total, on complète au hasard avec ce qui reste
    const remainingPool = shuffle([...diff1, ...diff2, ...diff3]);
    const needed = totalNeeded - selected.length;
    if (needed > 0) {
        selected.push(...remainingPool.splice(0, needed));
    }

    // On mélange la sélection finale pour ne pas que les difficultés soient toujours dans le même ordre !
    return shuffle(selected);
}

// Mélange de Fisher-Yates (modifie et renvoie le tableau)
function shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

function buildGameQuestions() {
    const s = readSettings();
    // La banque note la difficulté de 1 à 3 ; une question vaut 10, 20 ou 30 points
    const scale = list => list.map(q => Object.assign({}, q, { pts: q.pts * QuizFormat.POINT_SCALE }));
    baseCoefs = null;   // Barème sur 1000 : recalculé avec les nouvelles questions
    QUESTIONS = {
        phase1: scale(selectQuestions(window.QUESTION_BANK.phase1, s.p1)),
        phase2: {},
        phase3: scale(selectQuestions(window.QUESTION_BANK.phase3, s.p3))
    };

    // Boucle sur les catégories de la Phase 2
    Object.keys(window.QUESTION_BANK.phase2).forEach(cat => {
        QUESTIONS.phase2[cat] = scale(selectQuestions(window.QUESTION_BANK.phase2[cat], s.p2));
    });

    // Remise à zéro de la manche 2 (nouvelle partie)
    phase2Order = []; phase2Turn = 0; categoriesDone = []; p2PerTheme = 0; p2Played = []; tiebreak = null; themesReopened = false;
}

function startPhase1() {
    if (currentScreen !== 'rules') return;
    if (customGame) { startCustomRound(0); return; }
    currentPhase = 'p1';
    currentQuestionIndex = 0;
    isAnswerRevealed = false;
    pendingTransition = null;

    // Lancement effectif de la phase
    renderGeneralPhase("Qualifications", QUESTIONS.phase1, 'startPhase2Categories');
    notifyPhonesScores();
}

// --- Gabarits communs aux manches ---
function ptsLabel(pts) { return pts + ' pt' + (pts > 1 ? 's' : ''); }

function questionMetaHtml(phaseTitle, index, total, pts, extraHtml = '') {
    return `
        <div class="q-meta">
            <span class="q-phase">${phaseTitle}</span>
            ${extraHtml ? `<span class="q-sep"></span>${extraHtml}` : ''}
            <span class="q-sep"></span>
            <span>Question ${index + 1} / ${total}</span>
            <span class="pts-badge" data-pts="${pts}">${ptsLabel(pts)}</span>
        </div>`;
}

// Image facultative d'une question (champ « img ») ou de sa réponse (champ « imgAnswer »)
function imageHtml(src, cls = 'q-img') {
    if (typeof src !== 'string' || !src.trim()) return '';
    return `<img class="${cls}" src="${escapeHtml(resolveImg(src.trim()))}" alt="" onerror="this.remove()">`;
}

function answerHtml(q) {
    return `
        <div class="answer-box" id="answer">
            <div class="answer-main">${q.a}</div>
            ${imageHtml(q.imgAnswer, 'a-img')}
            ${q.d ? `<div class="answer-desc">${q.d}</div>` : ''}
            ${q.credit ? `<div class="img-credit">Image : ${q.credit}</div>` : ''}
        </div>`;
}

function revealButtonHtml(onclick = 'revealAnswer()', canDiscard = true) {
    return `
        <div id="btn-reveal" class="btn-reveal-container">
            <button class="btn btn-primary btn-lg" onclick="${onclick}">Révéler la réponse</button>
            ${canDiscard ? '<button class="btn btn-ghost btn-discard" onclick="requestDiscard(this)" title="Question ratée ou mal formulée : passer sans donner de points">Passer la question</button>' : ''}
        </div>`;
}

// ---------------------------------------------------------------------------
// PASSER UNE QUESTION (ratée, mal formulée) : aucun point, rien dans les statistiques
// ---------------------------------------------------------------------------
let discardArmedAt = 0;
function requestDiscard(btn) {
    // Deux appuis (le second dans les 4 secondes) : évite de passer une question par erreur
    if (Date.now() - discardArmedAt < 4000) { discardArmedAt = 0; discardQuestion(); return; }
    discardArmedAt = Date.now();
    if (btn) {
        btn.textContent = 'Confirmer : passer ?';
        btn.classList.add('arming');
        setTimeout(() => { if (btn.isConnected && Date.now() - discardArmedAt >= 3900) { btn.textContent = 'Passer la question'; btn.classList.remove('arming'); } }, 4000);
    }
}

function canDiscardQuestion() {
    return ['p1', 'p2_q', 'p3_q', 'sim'].includes(currentPhase) && ['p1', 'p2_q', 'p3_q', 'sim_q'].includes(currentScreen) && !isAnswerRevealed;
}

function discardQuestion() {
    if (!canDiscardQuestion()) return;
    stopQuestionTimer();
    cancelReadingPhase();
    stopAnswerTimer();
    if (currentPhase === 'p3_q' && typeof stopP3Reveal === 'function') stopP3Reveal();
    document.getElementById('buzz-popup').style.display = 'none';
    currentBuzzedTeam = null;
    buzzQueue = [];
    isQuestionActive = false;
    teams.forEach(t => { t.blocked = false; });
    if (currentPhase === 'sim' && sim) sim.closed = true;
    // Rien n'est compté : ni points, ni statistiques de cette question
    qOutcome = {};
    qOutcomeKey = null;
    undoSnapshot = null;
    showToast('Question passée : aucun point.');
    isAnswerRevealed = true;
    goToNextQuestion();
    saveGameState();
    syncMaster();
}

function timerHtml() {
    return `
        <div class="q-timer" id="q-timer" hidden>
            <div class="q-timer-track"><span class="q-timer-fill"></span></div>
            <span class="q-timer-num"></span>
        </div>`;
}

function transitionHtml(eyebrow, title, buttonLabel, onclick, lead = '') {
    return `
        <div class="transition-screen">
            <span class="eyebrow">${eyebrow}</span>
            <h1 class="big-title">${title}</h1>
            ${lead ? `<p class="lead">${lead}</p>` : ''}
            ${buttonLabel ? `<button class="btn btn-primary btn-lg" onclick="${onclick}">${buttonLabel}</button>` : ''}
        </div>`;
}

// ---------------------------------------------------------------------------
// MANCHE 1 : QUALIFICATIONS
// ---------------------------------------------------------------------------
function renderGeneralPhase(phaseTitle, questionArray, nextPhaseName) {
    currentScreen = 'p1';
    currentPhase = 'p1';
    isAnswerRevealed = false;
    pendingTransition = null;
    if (currentQuestionIndex >= questionArray.length && customGame) { roundEndScreen(); return; }
    if (currentQuestionIndex >= questionArray.length) {
        pendingTransition = { action: nextPhaseName, title: 'Manche terminée', label: 'Passer à la suite' };
        renderView(transitionHtml('Manche terminée', phaseTitle, 'Passer à la suite', nextPhaseName + '()', 'Place à la manche suivante : À la carte.'));

        // Verrouiller les buzzers pendant la transition
        isQuestionActive = false;
        lockAllBuzzers();
        return;
    }

    const q = questionArray[currentQuestionIndex];

    renderView(`
        ${questionMetaHtml(phaseTitle, currentQuestionIndex, questionArray.length, shownPoints(q, 'p1'))}
        ${timerHtml()}
        <div class="question-box">
            ${q.reveal ? revealImageHtml(q) : imageHtml(q.img)}
            ${mediaHtml(q.media)}
            <div>${q.q}</div>
            ${answerHtml(q)}
        </div>
        ${revealButtonHtml()}`);
    resetBuzzerBlocks();
    openQuestion(q);
}

// ---------------------------------------------------------------------------
// DÉPARTAGE DES ÉGALITÉS (ordre de choix des thèmes)
// ---------------------------------------------------------------------------
// Équipes regroupées par score, du meilleur au moins bon : [[0, 3], [1], [2]]
function scoreGroups() {
    const sorted = teams.map((t, i) => ({ score: t.score, index: i })).sort((a, b) => b.score - a.score);
    const groups = [];
    sorted.forEach(e => {
        const last = groups[groups.length - 1];
        if (last && teams[last[0]].score === e.score) last.push(e.index);
        else groups.push([e.index]);
    });
    return groups;
}

// Prépare l'ordre de passage de la manche 2. Renvoie false tant qu'une égalité reste à départager.
function ensurePhase2Order() {
    if (phase2Order.length > 0 || teams.length === 0) return true;
    if (!p2PerTheme) p2PerTheme = computeP2PerTheme(teams.length);
    if (phase2OrderMode === 'random') { phase2Order = shuffle(teams.map((t, i) => i)); return true; }

    if (!tiebreak) {
        const groups = scoreGroups();
        if (!groups.some(g => g.length > 1)) { phase2Order = orderFromGroups(groups); return true; }
        tiebreak = { groups, resolved: groups.map(g => g.length > 1 ? null : g), gi: -1, pending: [], decided: [], q: null, used: [] };
    }

    const gi = tiebreak.resolved.findIndex(r => r === null);
    if (gi === -1) { phase2Order = orderFromGroups(tiebreak.resolved); return true; }
    if (tiebreak.gi !== gi) {
        tiebreak.gi = gi;
        tiebreak.pending = [...tiebreak.groups[gi]];
        tiebreak.decided = [];
        tiebreak.q = null;
    }
    return false;
}

// Questions de départage : celles de la banque qui ne sont pas utilisées dans la partie
function tiebreakPool() {
    const used = new Set(tiebreak ? tiebreak.used : []);
    QUESTIONS.phase1.forEach(q => used.add(q.q));
    QUESTIONS.phase3.forEach(q => used.add(q.q));
    Object.keys(QUESTIONS.phase2).forEach(cat => p2Questions(cat).forEach(q => used.add(q.q)));
    // Quiz personnalisé : ses questions à buzzer, sinon (aucune) celles du quiz de base
    if (customGame) { const own = customTiebreakPool(used); if (own.length) return own; }
    const bank = window.QUESTION_BANK;
    const pools = [bank.phase1, bank.phase3, Object.values(bank.phase2).flat()];
    for (const pool of pools) {
        const free = (pool || []).filter(q => !used.has(q.q));
        if (free.length > 0) return free;
    }
    return [];
}

function showTiebreakIntro() {
    currentScreen = 'tiebreak_intro';
    currentPhase = 'tiebreak';
    isAnswerRevealed = false;
    isQuestionActive = false;
    currentBuzzedTeam = null;

    const tb = tiebreak;
    const place = tb.groups.slice(0, tb.gi).flat().length + tb.decided.length + 1;
    const hasQuestion = tiebreakPool().length > 0;
    pendingTransition = hasQuestion
        ? { action: 'tiebreakQuestion', title: 'Égalité', label: 'Question de départage', alt: { action: 'tiebreakRandom', label: 'Ordre au hasard' } }
        : { action: 'tiebreakRandom', title: 'Égalité', label: 'Ordre au hasard' };

    const chips = tb.pending.map(i => `<div class="team-chip">${teams[i].emoji} ${escapeHtml(teams[i].name)}</div>`).join('');
    renderView(`
        <div class="transition-screen">
            <span class="eyebrow">Égalité pour la ${place === 1 ? '1re' : place + 'e'} place</span>
            <h1 class="big-title">Départage</h1>
            <div class="team-list tie-teams">${chips}</div>
            <p class="lead">${hasQuestion
                ? 'Une question sans points : la première équipe qui répond juste choisira son thème avant les autres.'
                : "Plus de question disponible pour départager : l'ordre sera tiré au hasard."}</p>
            <div class="screen-actions">
                ${hasQuestion ? `<button class="btn btn-primary btn-lg" onclick="tiebreakQuestion()">Question de départage</button>` : ''}
                <button class="btn btn-secondary btn-lg" onclick="tiebreakRandom()">Ordre au hasard</button>
            </div>
        </div>
    `);
    Object.keys(connections).forEach(sendStateTo);
}

function tiebreakQuestion() {
    if (!tiebreak || !['tiebreak_intro', 'tiebreak_q'].includes(currentScreen) || currentBuzzedTeam) return;
    if (tiebreak.resolved[tiebreak.gi]) { startPhase2Categories(); return; }
    const pool = tiebreakPool();
    if (pool.length === 0) { tiebreakRandom(); return; }
    tiebreak.q = pool[Math.floor(Math.random() * pool.length)];
    tiebreak.used.push(tiebreak.q.q);
    renderTiebreakQuestion();
}

function renderTiebreakQuestion() {
    currentScreen = 'tiebreak_q';
    currentPhase = 'tiebreak';
    isAnswerRevealed = false;
    pendingTransition = null;
    const q = tiebreak.q;
    const names = tiebreak.pending.map(i => escapeHtml(teams[i].name)).join(' · ');

    renderView(`
        <div class="q-meta">
            <span class="q-phase">Départage</span>
            <span class="q-sep"></span>
            <span class="q-team"><strong>${names}</strong></span>
            <span class="pts-badge">Sans points</span>
        </div>
        ${timerHtml()}
        <div class="question-box">
            ${imageHtml(q.img)}
            <div>${q.q}</div>
            ${answerHtml(q)}
        </div>
        ${revealButtonHtml('revealAnswer()', false)}`);

    // Seules les équipes à égalité peuvent buzzer
    teams.forEach((t, i) => {
        const inTie = tiebreak.pending.includes(i);
        t.blocked = !inTie;
        t.blockedLabel = inTie ? '' : 'Départage en cours';
        t.falseStart = false;
        t.penaltyUntil = 0;
    });
    openQuestion(q);
}

function tiebreakRandom() {
    if (!tiebreak || !['tiebreak_intro', 'tiebreak_q'].includes(currentScreen) || currentBuzzedTeam) return;
    if (!tiebreak.resolved[tiebreak.gi]) {
        tiebreak.resolved[tiebreak.gi] = [...tiebreak.decided, ...shuffle([...tiebreak.pending])];
        tiebreak.pending = [];
    }
    startPhase2Categories();
}

// Bonne réponse au départage : l'équipe passe devant les autres équipes à égalité
function tiebreakWinner(teamName) {
    const idx = teams.findIndex(t => t.name === teamName);
    if (idx === -1 || !tiebreak) return;
    tiebreak.decided.push(idx);
    tiebreak.pending = tiebreak.pending.filter(i => i !== idx);
    if (tiebreak.pending.length <= 1) {
        tiebreak.resolved[tiebreak.gi] = [...tiebreak.decided, ...tiebreak.pending];
        tiebreak.pending = [];
    }
}

// ---------------------------------------------------------------------------
// MANCHE 2 : À LA CARTE
// ---------------------------------------------------------------------------
// Questions par thème : on en pose moins quand il y a beaucoup d'équipes
function computeP2PerTheme(nbTeams, round = currentRound()) {
    // Quiz personnalisé : réglages de la manche (0 = toutes les questions du thème)
    if (customGame && round && round.type === 'carte') {
        const per = round.settings.perTheme > 0 ? round.settings.perTheme : Infinity;
        return Math.max(1, Math.min(per, Math.floor(round.settings.maxTotal / Math.max(1, nbTeams))));
    }
    const s = readSettings();
    return Math.max(1, Math.min(s.p2, Math.floor(s.p2max / Math.max(1, nbTeams))));
}

function p2Questions(cat = activeCategory) {
    const all = (QUESTIONS && QUESTIONS.phase2[cat]) || [];
    return p2PerTheme > 0 ? all.slice(0, p2PerTheme) : all;
}

// Plus d'équipes que de thèmes : on rouvre tous les thèmes avec des questions pas encore posées
function reopenThemes() {
    const asked = new Set(p2Played.flatMap(p => p.questions.map(q => q.q)));
    if (tiebreak) tiebreak.used.forEach(t => asked.add(t));
    const count = Math.max(1, p2PerTheme || readSettings().p2);

    Object.keys(QUESTIONS.phase2).forEach(cat => {
        const bank = customGame ? customThemeBank(cat) : (window.QUESTION_BANK.phase2[cat] || []);
        const fresh = bank.filter(q => !asked.has(q.q));
        let picked = selectQuestions(fresh, count);
        if (picked.length < count) {
            picked = picked.concat(selectQuestions(bank.filter(q => asked.has(q.q)), count - picked.length));
        }
        QUESTIONS.phase2[cat] = picked;
    });
    categoriesDone = [];
    themesReopened = true;
}

function startPhase2Categories() {
    if (!ensurePhase2Order()) { showTiebreakIntro(); return; }

    currentScreen = 'p2_cat';
    currentPhase = 'p2_cat';
    isAnswerRevealed = false;
    pendingTransition = null;

    if (phase2Turn >= phase2Order.length && customGame) { roundEndScreen('Chaque ' + customWords().one + ' a joué son thème.'); return; }
    if (phase2Turn >= phase2Order.length) {
        pendingTransition = { action: 'startPhase3', title: 'À la carte terminé', label: 'Passer au jeu décisif' };
        renderView(transitionHtml('Manche terminée', 'À la carte', 'Passer au jeu décisif', 'startPhase3()', 'Chaque équipe a joué son thème.'));

        // Verrouiller à la fin de la phase 2
        isQuestionActive = false;
        lockAllBuzzers();
        return;
    }

    const currentTeamIndex = phase2Order[phase2Turn];
    const currentTeam = teams[currentTeamIndex];

    if (Object.keys(QUESTIONS.phase2).every(c => categoriesDone.includes(c))) {
        reopenThemes();
        reopenedTurn = phase2Turn;
    }
    if (themeChoice && (themeChoice.turn !== phase2Turn || categoriesDone.includes(themeChoice.cat))) themeChoice = null;

    // Verrouiller pendant l'annonce de l'équipe
    isQuestionActive = false;
    broadcastToTeams({ type: 'lock', winner: 'Choix du thème...' });

    renderView(`
        <div class="announce">
            <span class="eyebrow">C'est au tour de</span>
            <div class="team-announcement">${escapeHtml(currentTeam.name)}</div>
        </div>
    `);

    const turnAtStart = phase2Turn;
    setTimeout(() => {
        // L'écran a changé entre-temps (reprise, télécommande…)
        if (currentScreen !== 'p2_cat' || phase2Turn !== turnAtStart) return;
        renderCategoryGrid();
        Object.keys(connections).forEach(sendStateTo); // L'équipe reçoit la liste des thèmes sur son téléphone
    }, 1200);
}

// ---------------------------------------------------------------------------
// CHOIX DU THÈME (par l'équipe sur son téléphone, ou par l'animateur)
// ---------------------------------------------------------------------------
function choosingTeam() {
    if (currentScreen !== 'p2_cat') return null;
    const idx = phase2Order[phase2Turn];
    return idx !== undefined && teams[idx] ? teams[idx] : null;
}

function currentThemeChoice() {
    return themeChoice && themeChoice.turn === phase2Turn && !categoriesDone.includes(themeChoice.cat) ? themeChoice.cat : null;
}

function renderCategoryGrid() {
    const team = choosingTeam();
    if (!team) return;
    const chosen = currentThemeChoice();
    const hasPhone = isTeamOnline(team.name);

    pendingTransition = chosen
        ? { action: 'launchTheme', title: team.name + ' : ' + chosen, label: 'Lancer le thème', alt: { action: 'cancelThemeChoice', label: 'Changer de thème' } }
        : null;

    let html = `
        <span class="eyebrow">${reopenedTurn === phase2Turn ? 'Tous les thèmes ont été joués : ils reviennent avec de nouvelles questions' : 'À la carte'}</span>
        ${chosen
            ? `<p class="choose-title"><strong>${escapeHtml(team.name)}</strong> a choisi : <span class="accent">${escapeHtml(chosen)}</span></p>`
            : `<p class="choose-title">À <strong>${escapeHtml(team.name)}</strong> de choisir un thème</p>`}
        <div class="category-grid${chosen ? ' has-choice' : ''}">`;

    Object.keys(QUESTIONS.phase2).forEach(cat => {
        const isDisabled = categoriesDone.includes(cat);
        const isChosen = cat === chosen;
        html += `<button class="category-btn${isDisabled ? ' disabled' : ''}${isChosen ? ' selected' : ''}" data-cat="${escapeHtml(cat)}" ${isDisabled ? 'disabled' : 'onclick="chooseThemeAsHost(this.dataset.cat)"'}>${escapeHtml(cat)}</button>`;
    });
    html += `</div>`;

    if (chosen) {
        html += `
        <div class="screen-actions">
            <button class="btn btn-primary btn-lg" onclick="launchTheme()">Lancer le thème</button>
            <button class="btn btn-secondary btn-lg" onclick="cancelThemeChoice()">Changer de thème</button>
        </div>`;
    } else {
        html += `<p class="lead choose-hint">${hasPhone ? "L'équipe choisit sur son téléphone (ou cliquez sur un thème à sa place)." : 'Cliquez sur le thème choisi par l\'équipe.'}</p>`;
    }
    renderView(html);
    onCategoryGridShown(team, chosen);
}

function setThemeChoice(cat, by) {
    if (!choosingTeam() || typeof cat !== 'string' || !QUESTIONS.phase2[cat] || categoriesDone.includes(cat)) return false;
    themeChoice = { turn: phase2Turn, cat, by };
    renderCategoryGrid();
    Object.keys(connections).forEach(sendStateTo);
    syncMaster();
    return true;
}

// Message du téléphone de l'équipe qui choisit (après son bouton « Valider »)
function onTeamChoosesTheme(teamName, cat) {
    const team = choosingTeam();
    // Pas son tour, ou thème déjà choisi : on renvoie simplement l'état réel au téléphone
    if (!team || team.name !== teamName || currentThemeChoice() || !setThemeChoice(cat, 'team')) sendStateTo(teamName);
}

function chooseThemeAsHost(cat) { setThemeChoice(cat, 'host'); }

function cancelThemeChoice() {
    if (!choosingTeam() || !currentThemeChoice()) return;
    themeChoice = null;
    renderCategoryGrid();
    Object.keys(connections).forEach(sendStateTo);
    syncMaster();
}

function launchTheme() {
    const team = choosingTeam();
    const cat = currentThemeChoice();
    if (!team || !cat) return;
    selectCategory(cat, phase2Order[phase2Turn]);
}

// État du téléphone pendant le choix du thème (appelé par js/network.js)
function themeMessageFor(teamName) {
    const team = choosingTeam();
    if (!team) return null;
    const chosen = currentThemeChoice();
    if (team.name === teamName) {
        return {
            type: 'choose_theme',
            themes: Object.keys(QUESTIONS.phase2).map(c => ({ name: c, disabled: categoriesDone.includes(c) })),
            chosen
        };
    }
    return { type: 'lock', label: 'À la carte', winner: chosen ? `${team.name} a choisi : ${chosen}` : `${team.name} choisit son thème…` };
}

function selectCategory(cat, teamIndex) {
    // Ignore un double clic ou un ordre arrivé trop tard (ex. télécommande)
    if (currentScreen !== 'p2_cat' || !QUESTIONS.phase2[cat] || categoriesDone.includes(cat)) return;
    if (!teams[teamIndex]) return;
    activeCategory = cat;
    activeTeamIndex = teamIndex;
    currentQuestionIndex = 0;
    themeChoice = null;
    renderPhase2Question();
}

function renderPhase2Question() {
    isAnswerRevealed = false;
    pendingTransition = null;
    currentPhase = 'p2_q';
    currentScreen = 'p2_q';
    const questionArray = p2Questions();

    if (currentQuestionIndex >= questionArray.length) {
        currentScreen = 'p2_theme_done';
        categoriesDone.push(activeCategory);
        p2Played.push({ cat: activeCategory, team: teams[activeTeamIndex] ? teams[activeTeamIndex].name : '', questions: questionArray });
        phase2Turn++;
        pendingTransition = { action: 'startPhase2Categories', title: 'Thème terminé', label: 'Thème suivant' };
        renderView(transitionHtml('Thème terminé', escapeHtml(activeCategory), 'Thème suivant', 'startPhase2Categories()'));

        // Verrouiller entre deux thèmes
        isQuestionActive = false;
        lockAllBuzzers();
        return;
    }

    const q = questionArray[currentQuestionIndex];
    const activeTeamName = teams[activeTeamIndex].name;

    renderView(`
        ${questionMetaHtml(escapeHtml(activeCategory), currentQuestionIndex, questionArray.length, shownPoints(q, 'p2'), `<span class="q-team">Équipe <strong>${escapeHtml(activeTeamName)}</strong></span>`)}
        ${timerHtml()}
        <div class="question-box">
            ${imageHtml(q.img)}
            ${mediaHtml(q.media)}
            <div>${q.q}</div>
            ${answerHtml(q)}
        </div>
        ${revealButtonHtml()}
        <div id="active-team-controls" class="team-controls" style="display: flex;">
            <button class="btn btn-ok btn-lg" onclick="handleActiveTeamAnswer(true)">Bonne réponse</button>
            <button class="btn btn-ko btn-lg" onclick="handleActiveTeamAnswer(false)">Mauvaise réponse · ouvrir le vol</button>
        </div>
    `);

    isQuestionActive = false;
    resetBuzzerBlocks();

    currentBuzzedTeam = null;
    buzzQueue = [];
    Object.keys(connections).forEach(teamName => {
        sendToTeam(teamName, { type: 'lock', winner: activeTeamName, hand: true });
    });
    // Temps de réflexion de l'équipe qui a choisi le thème (sans action automatique à la fin)
    startQuestionTimer();
}

function handleActiveTeamAnswer(isCorrect) {
    // Ordre en double ou arrivé trop tard : l'équipe active a déjà été jugée
    const controls = document.getElementById('active-team-controls');
    if (currentScreen !== 'p2_q' || !controls || controls.style.display === 'none' || isAnswerRevealed || isQuestionActive || currentBuzzedTeam) return;
    takeUndoSnapshot();
    // On cache les boutons de contrôle direct
    controls.style.display = 'none';

    // On récupère le vrai NOM de l'équipe active
    let activeTeamName = teams[activeTeamIndex].name;

    recordOutcome(activeTeamName, isCorrect, isCorrect ? getCurrentQuestionPoints() : -applyWrongPenalty(activeTeamName));
    Sfx.play(isCorrect ? 'correct' : 'wrong');
    if (isCorrect) {
        // 1. Ils ont bon : on donne les points (avec le NOM) et on passe à la suite
        addPoints(activeTeamName, getCurrentQuestionPoints());
        revealAnswer();
        lockAllBuzzers();
    } else if (customGame && !customStealAllowed()) {
        // Quiz personnalisé sans vol : la réponse est donnée directement
        getTeam(activeTeamName).blocked = true;
        revealAnswer();
        lockAllBuzzers();
    } else {
        // 2. Ils ont faux : ON OUVRE LE VOL AUX AUTRES !
        getTeam(activeTeamName).blocked = true; // Bloque l'équipe active
        sendLockToPhone(activeTeamName);

        isQuestionActive = true;
        currentBuzzedTeam = null;
        buzzQueue = [];
        openBuzzers(); // Débloque le bouton de toutes les autres équipes
        startQuestionTimer(readSettings().stealTimer); // Minuteur du vol, plus court
    }
    syncMaster();
}

// ---------------------------------------------------------------------------
// MANCHE 3 : LE JEU DÉCISIF
// ---------------------------------------------------------------------------
function startPhase3() {
    currentScreen = 'p3_intro';
    currentPhase = 'p3_q';
    currentQuestionIndex = 0;
    isAnswerRevealed = false;
    pendingTransition = { action: 'renderPhase3Question', title: 'Le jeu décisif', label: 'Commencer l\'épreuve' };

    renderView(transitionHtml('Manche 3', 'Le jeu décisif', 'Commencer', 'renderPhase3Question()', "C'est l'heure de l'ultime épreuve…"));

    // Verrouiller avant le lancement de la 1ère question
    isQuestionActive = false;
    lockAllBuzzers();
}

function renderPhase3Question() {
    isAnswerRevealed = false;
    pendingTransition = null;
    currentPhase = 'p3_q';
    currentScreen = 'p3_q';
    if (currentQuestionIndex >= QUESTIONS.phase3.length) {
        if (customGame) roundEndScreen();
        else preparePodiumTransition(); // On lance le suspense
        return;
    }

    const q = QUESTIONS.phase3[currentQuestionIndex];

    p3FullText = q.q;
    p3CurrentIndex = 0;
    stopP3Reveal();

    let charSpans = '';
    let words = p3FullText.split(' ');
    let cIndex = 0;

    words.forEach((word, wIndex) => {
        charSpans += `<span class="p3-word">`;
        for (let i = 0; i < word.length; i++) {
            charSpans += `<span class="p3-letter" id="p3-l-${cIndex}">${escapeHtml(word[i])}</span>`;
            cIndex++;
        }
        charSpans += `</span>`;

        if (wIndex < words.length - 1) {
            charSpans += `<span class="p3-letter" id="p3-l-${cIndex}"> </span>`;
            cIndex++;
        }
    });

    renderView(`
        ${questionMetaHtml(customRoundTitle('Le jeu décisif'), currentQuestionIndex, QUESTIONS.phase3.length, shownPoints(q, 'p3'))}
        <div class="question-box">
            ${imageHtml(q.img)}
            <div id="p3-question-text">${charSpans}</div>
            ${answerHtml(q)}
        </div>
        ${revealButtonHtml('revealAnswerPhase3()')}`);
    // On débloque les buzzers pour la Phase 3
    isQuestionActive = true;
    resetBuzzerBlocks();
    openBuzzers();
}

// Dévoile les lettres jusqu'à la position « upTo » (exclue)
function revealP3Letters(upTo) {
    for (let i = 0; i < upTo; i++) {
        const span = document.getElementById(`p3-l-${i}`);
        if (span) span.classList.add('revealed');
    }
    p3CurrentIndex = Math.max(p3CurrentIndex, upTo);
}

function startP3Reveal() {
    if (currentPhase !== 'p3_q' || currentBuzzedTeam || p3RevealInterval || p3CurrentIndex >= p3FullText.length) return;
    p3RevealInterval = setInterval(() => {
        if (p3CurrentIndex < p3FullText.length) {
            const spanLetter = document.getElementById(`p3-l-${p3CurrentIndex}`);
            if (spanLetter) spanLetter.classList.add('revealed');
            p3CurrentIndex++;
        } else {
            stopP3Reveal();
        }
    }, 60); // Vitesse apparition - Phase 3
}

function stopP3Reveal() {
    if (p3RevealInterval) {
        clearInterval(p3RevealInterval);
        p3RevealInterval = null;
    }
}

// Écran de suspense avant le podium
function preparePodiumTransition() {
    currentScreen = 'pre_podium';
    currentPhase = 'pre_podium';
    isAnswerRevealed = false;
    pendingTransition = { action: 'showPodium', title: 'Fin de partie', label: 'Révéler le podium' };

    renderView(transitionHtml('Fin de partie', 'Jeu terminé !', 'Révéler le podium', 'showPodium()', 'Les résultats arrivent…'));

    // On verrouille tous les buzzers avec un petit message
    isQuestionActive = false;
    broadcastToTeams({ type: 'lock', winner: 'Fin du jeu !' });
}

function revealAnswerPhase3() {
    revealP3Letters(p3FullText.length);
    revealAnswer();
}

function showPodium() {
    isAnswerRevealed = false;
    pendingTransition = { action: 'exportResults', title: 'Fin de la partie', label: 'Exporter les résultats', alt: { action: 'showStats', label: 'Statistiques' } };
    const fromStats = currentScreen === 'stats';
    currentPhase = 'podium';
    currentScreen = 'podium';
    if (!fromStats) Sfx.play('fanfare');

    let allRankedTeams = [...teams].sort((a, b) => b.score - a.score);
    let rank = 1;
    for (let i = 0; i < allRankedTeams.length; i++) {
        if (i > 0 && allRankedTeams[i].score < allRankedTeams[i - 1].score) {
            rank++;
        }
        allRankedTeams[i].rank = rank;
    }

    let uniqueScores = [...new Set(teams.map(t => t.score))].sort((a, b) => b - a);
    Object.keys(connections).forEach(sendStateTo);

    let podium1 = allRankedTeams.filter(t => t.score === uniqueScores[0]);
    let podium2 = uniqueScores.length > 1 ? allRankedTeams.filter(t => t.score === uniqueScores[1]) : [];
    let podium3 = uniqueScores.length > 2 ? allRankedTeams.filter(t => t.score === uniqueScores[2]) : [];

    const formatNames = (tms) => tms.map(t => `${t.emoji} ${escapeHtml(t.name)}`).join('<br>');

    let html = `<span class="eyebrow">Fin de partie</span><h1>Classement final</h1>
                <div class="podium-container">`;

    if (podium2.length > 0) {
        let rank2 = podium2[0].rank;
        html += `
            <div class="podium-step p-2" id="pod-2">
                <span class="podium-rank">${rank2 === 1 ? '1er' : rank2 + 'e'}</span>
                <div class="podium-names">${formatNames(podium2)}</div>
                <span class="podium-points">${finalScoreLabel(podium2[0].score)}</span>
            </div>`;
    }

    if (podium1.length > 0) {
        html += `
            <div class="podium-step p-1" id="pod-1">
                <span class="podium-rank">1er</span>
                <div class="podium-names">${formatNames(podium1)}</div>
                <span class="podium-points">${finalScoreLabel(podium1[0].score)}</span>
            </div>`;
    }

    if (podium3.length > 0) {
        let rank3 = podium3[0].rank;
        html += `
            <div class="podium-step p-3" id="pod-3">
                <span class="podium-rank">${rank3 === 1 ? '1er' : rank3 + 'e'}</span>
                <div class="podium-names">${formatNames(podium3)}</div>
                <span class="podium-points">${finalScoreLabel(podium3[0].score)}</span>
            </div>`;
    }

    html += `</div>`;

    let podiumTeamsNames = [...podium1, ...podium2, ...podium3].map(t => t.name);
    let listTeams = allRankedTeams.filter(t => !podiumTeamsNames.includes(t.name));

    if (listTeams.length > 0) {
        html += `<div class="leaderboard-list">`;
        listTeams.forEach(t => {
            html += `
                <div class="leaderboard-row">
                    <div class="rank-badge">${t.rank}e</div>
                    <div class="team-name-lb">${t.emoji} ${escapeHtml(t.name)}</div>
                    <div class="team-score-lb">${finalScoreLabel(t.score)}</div>
                </div>`;
        });
        html += `</div>`;
    }

    html += `
        <div class="export-container">
            <button class="btn btn-secondary" onclick="showStats()">Statistiques</button>
            <button class="btn btn-secondary" onclick="exportResults()">Exporter les résultats</button>
        </div>
        ${practiceMode ? '' : `<div class="export-container replay-container">
            <button class="btn btn-ghost" onclick="requestReplay(this, 'same')" title="Scores remis à zéro, les téléphones restent connectés">Rejouer (mêmes ${words().many})</button>
            <button class="btn btn-ghost" onclick="requestReplay(this, 'new')" title="Les téléphones sont déconnectés et doivent rejoindre à nouveau">Nouvelle partie (nouvelles ${words().many})</button>
            <button class="btn btn-ghost" onclick="requestReplay(this, 'home')" title="Retour à l'accueil pour changer de quiz ; les ${words().many} restent connectées">Accueil (changer de quiz)</button>
        </div>`}
    `;

    renderView(html);
    if (fromStats) return; // Retour depuis les statistiques : pas de nouvelle animation

    setTimeout(() => {
        const p1 = document.getElementById('pod-1');
        const p2 = document.getElementById('pod-2');
        const p3 = document.getElementById('pod-3');
        if (p1) p1.style.height = '100%';
        if (p2) p2.style.height = '75%';
        if (p3) p3.style.height = '50%';
    }, 100);

    setTimeout(() => {
        if (typeof animOn === 'function' && !animOn('animPodium')) return;
        confetti({
            particleCount: 250,
            spread: 140,
            origin: { y: 0.6 },
            colors: ['#FAF0C9', '#FFDE3B', '#A6A9D1', '#585C89', '#FFFFFF']
        });
    }, 500);
}

// ---------------------------------------------------------------------------
// DÉROULEMENT D'UNE QUESTION
// ---------------------------------------------------------------------------
function getCurrentQuestionPoints() {
    let pts = 0; // Départage : sans points
    if (currentPhase === 'p1') pts = QUESTIONS.phase1[currentQuestionIndex].pts;
    else if (currentPhase === 'p2_q') pts = p2Questions()[currentQuestionIndex].pts;
    else if (currentPhase === 'p3_q') pts = QUESTIONS.phase3[currentQuestionIndex].pts;
    return QuizFormat.scaledPoints(pts, baseCoef()) * bonusFactor();
}

// Quiz de base noté sur 1000 (réglage « Barème ») : qualifications 30 %, à la carte 40 %, jeu décisif 30 %.
// Coefficients calculés une fois par partie, avec les questions tirées et le nombre d'équipes.
const BASE_WEIGHTS = { p1: 30, p2: 40, p3: 30 };
let baseCoefs = null;
function basePercentOn() { return !customGame && Number(readSettings().baseScoring) === 1; }
function basePhaseKey() { return currentPhase === 'p2_q' ? 'p2' : currentPhase === 'p3_q' ? 'p3' : currentPhase === 'p1' ? 'p1' : null; }
function baseCoef(key = basePhaseKey()) {
    if (!key || !basePercentOn() || !QUESTIONS) return 1;
    if (!baseCoefs) {
        const sum = l => (l || []).reduce((t, q) => t + (q.pts || 0), 0);
        const cats = Object.values(QUESTIONS.phase2 || {}).flat();
        const per = computeP2PerTheme(Math.max(1, teams.length));
        const max = { p1: sum(QUESTIONS.phase1), p2: cats.length ? sum(cats) / cats.length * per : 0, p3: sum(QUESTIONS.phase3) };
        baseCoefs = {};
        Object.keys(BASE_WEIGHTS).forEach(k => { baseCoefs[k] = max[k] ? BASE_WEIGHTS[k] / 100 * QuizFormat.SCORING_TOTAL / max[k] : 1; });
    }
    return baseCoefs[key] == null ? 1 : baseCoefs[key];
}
// Points affichés d'une question du quiz de base (coefficient de la manche compris)
function shownPoints(q, key) { return QuizFormat.scaledPoints(q.pts, baseCoef(key)); }

// Total sur lequel la partie est notée (barème en pourcentage), 0 sinon
function scoreTotal() {
    if (customGame) { const sc = customGame.quiz.scoring; return sc && sc.mode === 'percent' ? sc.total : 0; }
    return basePercentOn() ? QuizFormat.SCORING_TOTAL : 0;
}
// Score final : « 612 / 1000 » quand la partie est notée sur un total
function finalScoreLabel(score) { const t = scoreTotal(); return t ? `${score} / ${t}` : ptsLabel(score); }

// Valeur de la question en cours (bonus et coefficient de la manche compris), pour les boutons « ± la question »
// de la télécommande ; 0 hors question
function currentQuestionValue() {
    try {
        if (currentPhase === 'sim' && sim && typeof gamePoints === 'function') return gamePoints(sim.q) * bonusFactor();
        if (['p1', 'p2_q', 'p3_q'].includes(currentPhase)) return getCurrentQuestionPoints() || 0;
    } catch (e) { /* question introuvable : pas de bouton */ }
    return 0;
}

function goToNextQuestion() {
    if (currentPhase === 'tiebreak') {
        // Égalité réglée : on passe au choix des thèmes, sinon nouvelle question pour les équipes restantes
        if (tiebreak && !tiebreak.resolved[tiebreak.gi]) tiebreakQuestion();
        else startPhase2Categories();
        return;
    }
    currentQuestionIndex++;
    if (currentPhase === 'sim') {
        renderSimQuestion();
    } else if (currentPhase === 'p1') {
        renderGeneralPhase(customRoundTitle('Qualifications'), QUESTIONS.phase1, 'startPhase2Categories');
    } else if (currentPhase === 'p2_q') {
        renderPhase2Question();
    } else if (currentPhase === 'p3_q') {
        renderPhase3Question();
    }
}

function sendLockToPhone(teamName) {
    // Utilisé pour bloquer uniquement l'équipe qui s'est trompée
    sendToTeam(teamName, { type: 'lock', winner: 'Faux (Bloqué)' });
}

function lockAllBuzzers() {
    // Question simultanée : chaque téléphone garde son écran de réponse (ou son résultat)
    if (currentPhase === 'sim') { Object.keys(connections).forEach(sendStateTo); return; }
    broadcastToTeams({ type: 'lock', winner: 'Regardez l\'écran' });
}

// Après une erreur sans file d'attente : le jeu reprend, buzzers ouverts (specials.js peut d'abord réserver quelques secondes au joker vol)
function reopenAfterMiss() {
    openBuzzers();
    // On réaffiche le bouton "Révéler" car le jeu reprend !
    const btnReveal = document.getElementById('btn-reveal');
    if (btnReveal) btnReveal.style.display = 'flex';
    resumeQuestionTimer();
}

function resolveBuzz(isCorrect) {
    document.getElementById('buzz-popup').style.display = 'none';
    // Double clic, ou ordre de la télécommande arrivé après coup : rien à valider
    if (!currentBuzzedTeam || !getTeam(currentBuzzedTeam)) { currentBuzzedTeam = null; stopAnswerTimer(); return; }
    takeUndoSnapshot();
    stopAnswerTimer(); // Même si le temps est écoulé, l'animateur peut valider la réponse

    recordOutcome(currentBuzzedTeam, isCorrect, isCorrect ? getCurrentQuestionPoints() : -applyWrongPenalty(currentBuzzedTeam));
    Sfx.play(isCorrect ? 'correct' : 'wrong');
    if (isCorrect) {
        // BONNE RÉPONSE
        if (currentPhase === 'tiebreak') tiebreakWinner(currentBuzzedTeam);
        else addPoints(currentBuzzedTeam, getCurrentQuestionPoints());
        isQuestionActive = false;
        buzzQueue = [];
        currentBuzzedTeam = null;
        if (currentPhase === 'p3_q') {
            revealAnswerPhase3();
        } else {
            revealAnswer();
        }
        lockAllBuzzers();
    } else {
        // MAUVAISE RÉPONSE
        let failedTeam = currentBuzzedTeam;
        getTeam(failedTeam).blocked = true;
        sendLockToPhone(failedTeam);

        currentBuzzedTeam = null;

        if (currentPhase === 'p2_q') {
            // LOGIQUE PHASE 2 : VOL ÉCHOUÉ
            isQuestionActive = false;
            revealAnswer();
            lockAllBuzzers();
        } else if (buzzQueue.length > 0 && buzzQueue.some(n => getTeam(n) && !getTeam(n).blocked)) {
            // LOGIQUE PHASES 1, 3 ET DÉPARTAGE : FILE D'ATTENTE
            processNextInQueue();
        } else if (currentPhase === 'tiebreak' && teams.every(t => t.blocked)) {
            // Toutes les équipes à égalité se sont trompées
            revealAnswer();
        } else {
            reopenAfterMiss();
        }
    }
    syncMaster();
}

// ---------------------------------------------------------------------------
// ANNULER LA DERNIÈRE DÉCISION (Vrai / Faux)
// ---------------------------------------------------------------------------
function takeUndoSnapshot() {
    const controls = document.getElementById('active-team-controls');
    undoSnapshot = {
        screen: currentScreen, phase: currentPhase, qIndex: currentQuestionIndex,
        scores: teams.map(t => [t.name, t.score]),
        blocked: teams.filter(t => t.blocked).map(t => t.name),
        buzzed: currentBuzzedTeam, queue: [...buzzQueue], active: isQuestionActive,
        p3Index: p3CurrentIndex,
        p2ControlsVisible: !!(controls && controls.style.display !== 'none'),
        tiebreak: tiebreak ? JSON.parse(JSON.stringify(tiebreak)) : null,
        timer: { total: qTimer.total, remaining: timerRemainingMs(), expired: qTimer.expired, manual: qTimer.manualPause },
        outcome: JSON.parse(JSON.stringify(qOutcome)), outcomeKey: qOutcomeKey,
        jokers: teams.map(t => [t.name, Object.assign({}, t.jokersUsed)]),
        sim: currentPhase === 'sim' && typeof simSaveState === 'function' ? simSaveState() : null
    };
    refreshUndoButton();
}

function undoLast() {
    const s = undoSnapshot;
    undoSnapshot = null;
    if (!s || s.screen !== currentScreen || s.qIndex !== currentQuestionIndex) { refreshUndoButton(); return; }

    document.getElementById('buzz-popup').style.display = 'none';
    stopAnswerTimer();
    s.scores.forEach(([name, score]) => { const t = getTeam(name); if (t) t.score = score; });
    updateScoreboard();
    if (s.tiebreak) tiebreak = s.tiebreak;
    qOutcome = s.outcome || {};
    qOutcomeKey = s.outcomeKey || null;
    (s.jokers || []).forEach(([name, j]) => { const t = getTeam(name); if (t) t.jokersUsed = j; });

    // Question simultanée : on revient avant la révélation (réponses gardées)
    if (s.phase === 'sim') {
        isRestoring = true;
        try { renderSimQuestion(s.sim); } finally { isRestoring = false; }
        // La question n'est plus dans les statistiques tant qu'elle n'est pas de nouveau révélée
        gameStats.questions = gameStats.questions.filter(e => e.key !== s.outcomeKey);
        Object.keys(connections).forEach(sendStateTo);
        saveGameState();
        syncMaster();
        return;
    }

    // On réaffiche la même question, sans prévenir les téléphones (leur état est renvoyé à la fin)
    isRestoring = true;
    try {
        if (s.phase === 'p1') renderGeneralPhase(customRoundTitle('Qualifications'), QUESTIONS.phase1, 'startPhase2Categories');
        else if (s.phase === 'p2_q') renderPhase2Question();
        else if (s.phase === 'p3_q') { renderPhase3Question(); revealP3Letters(s.p3Index); }
        else if (s.phase === 'tiebreak') renderTiebreakQuestion();
    } finally {
        isRestoring = false;
    }

    if (buzzWindow) { clearTimeout(buzzWindow.timer); buzzWindow = null; }
    teams.forEach(t => { t.blocked = s.blocked.includes(t.name); });
    if (s.phase === 'p2_q' && !s.p2ControlsVisible) {
        const controls = document.getElementById('active-team-controls');
        if (controls) controls.style.display = 'none';
    }
    isQuestionActive = s.active;
    buzzQueue = s.queue.filter(n => getTeam(n));
    currentBuzzedTeam = null;

    // Minuteur remis où il en était
    clearInterval(qTimer.handle);
    Object.assign(qTimer, { total: s.timer.total, remaining: s.timer.remaining, running: false, handle: null, expired: s.timer.expired, manualPause: s.timer.manual });
    timerChanged();

    if (s.buzzed && getTeam(s.buzzed)) triggerBuzzPopup(s.buzzed);
    else resumeQuestionTimer();

    Object.keys(connections).forEach(sendStateTo);
    saveGameState();
    syncMaster();
}

function refreshUndoButton() {
    const btn = document.getElementById('btn-undo');
    if (btn) btn.style.display = undoSnapshot ? 'inline-flex' : 'none';
}

// ---------------------------------------------------------------------------
// MINUTEUR (affiché sur l'écran, les téléphones et la télécommande)
// ---------------------------------------------------------------------------
const qTimer = { total: 0, remaining: 0, running: false, deadline: 0, handle: null, expired: false, manualPause: false };

function timerRemainingMs() {
    return qTimer.running ? Math.max(0, qTimer.deadline - performance.now()) : qTimer.remaining;
}

// « seconds » : durée particulière (ex. vol de la manche 2), sinon le réglage de base
// Durée d'une question : la sienne (image qui se dévoile), sinon le réglage général
function questionTimerSeconds() {
    const q = currentPhase === 'p1' && QUESTIONS && QUESTIONS.phase1 ? QUESTIONS.phase1[currentQuestionIndex] : null;
    return q && q.timer ? q.timer : readSettings().timer;
}

function startQuestionTimer(seconds = questionTimerSeconds()) {
    clearInterval(qTimer.handle);
    Object.assign(qTimer, { total: seconds, remaining: 0, running: false, handle: null, expired: false, manualPause: false });
    if (!qTimer.total) { timerChanged(); return; }
    qTimer.remaining = qTimer.total * 1000;
    resumeQuestionTimer();
}

function resumeQuestionTimer(manual = false) {
    if (manual) qTimer.manualPause = false;
    if (!qTimer.total || qTimer.running || qTimer.expired || qTimer.remaining <= 0 || qTimer.manualPause || currentBuzzedTeam) {
        if (manual) timerChanged();
        return;
    }
    qTimer.running = true;
    qTimer.deadline = performance.now() + qTimer.remaining;
    qTimer.handle = setInterval(tickTimer, 200);
    timerChanged();
}

function pauseQuestionTimer(manual = false) {
    if (manual) qTimer.manualPause = true;
    if (!qTimer.running) { if (manual) timerChanged(); return; }
    qTimer.remaining = timerRemainingMs();
    qTimer.running = false;
    clearInterval(qTimer.handle);
    qTimer.handle = null;
    timerChanged();
}

function stopQuestionTimer() {
    clearInterval(qTimer.handle);
    const wasShown = qTimer.total > 0;
    Object.assign(qTimer, { total: 0, remaining: 0, running: false, handle: null, expired: false, manualPause: false });
    if (wasShown) timerChanged();
}

function toggleTimer() {
    if (!qTimer.total || qTimer.expired) return;
    if (qTimer.running || !qTimer.manualPause) pauseQuestionTimer(true);
    else resumeQuestionTimer(true);
}

function tickTimer() {
    const rem = timerRemainingMs();
    // Petit « tic » à chaque seconde des 5 dernières
    const sec = Math.ceil(rem / 1000);
    if (rem > 0 && sec <= 5 && sec !== qTimer.lastTick) { qTimer.lastTick = sec; Sfx.play('tick'); }
    if (rem > 0) { renderTimer(); return; }
    clearInterval(qTimer.handle);
    Object.assign(qTimer, { handle: null, running: false, remaining: 0, expired: true });
    timerChanged();
    onTimerExpired();
}

function onTimerExpired() {
    qTimer.lastTick = 0;
    Sfx.play('timeup');
    if (currentPhase === 'sim') { closeSimAnswers(); return; }
    // Une équipe a buzzé juste avant la fin : l'animateur garde la main
    if (currentBuzzedTeam || buzzWindow || isAnswerRevealed) return;
    // Manche 2 : la fin du temps de l'équipe qui a choisi le thème est seulement signalée
    if (currentPhase === 'p1' || currentPhase === 'tiebreak' || (currentPhase === 'p2_q' && isQuestionActive)) revealAnswer();
}

function timerMessage() {
    return { type: 'timer', total: qTimer.total, remaining: Math.round(timerRemainingMs()), running: qTimer.running, expired: qTimer.expired };
}

function timerChanged() {
    renderTimer();
    broadcastToTeams(timerMessage());
    syncMaster();
}

// Barre de temps : elle descend en douceur, mais une barre neuve (écran redessiné) ou qui remonte
// (nouveau minuteur, fin du temps de lecture) se place sans animation, sinon elle fait un aller-retour.
function setTimerBar(fill, ratio) {
    if (!fill) return;
    const v = Math.max(0, Math.min(1, ratio)).toFixed(4);
    if (fill.dataset.ratio === v) return;
    fill.style.transform = `scaleX(${v})`;
    fill.dataset.ratio = v;
    if (!timerBarsLoop) timerBarsLoop = requestAnimationFrame(timerBarsFrame);
}

// Barres de temps fluides : recalculées à chaque image de l'écran (le texte « 35 s » reste mis à jour par les minuteurs).
// Une transition CSS entre deux mises à jour de 200 ms donnait des à-coups dès que la page avait du travail.
// La boucle ne tourne que pendant qu'un minuteur avance (relancée par setTimerBar).
let timerBarsLoop = 0;
function timerBarsFrame() {
    timerBarsLoop = 0;
    let moving = false;
    const q = document.getElementById('q-timer');
    if (q && !q.hidden) {
        const fill = q.querySelector('.q-timer-fill');
        if (readingPhase) { setTimerBar(fill, readingRemainingMs() / readingPhase.duration); moving = true; }
        else if (qTimer.total) { setTimerBar(fill, timerRemainingMs() / (qTimer.total * 1000)); moving = moving || qTimer.running; }
    }
    const b = document.getElementById('buzz-timer');
    if (b && !b.hidden && aTimer.total) { setTimerBar(b.querySelector('.buzz-timer-fill'), answerRemainingMs() / (aTimer.total * 1000)); moving = moving || !aTimer.expired; }
    if (moving && !timerBarsLoop) timerBarsLoop = requestAnimationFrame(timerBarsFrame);
    else if (!moving && timerBarsLoop) { cancelAnimationFrame(timerBarsLoop); timerBarsLoop = 0; }
}

function renderTimer() {
    const el = document.getElementById('q-timer');
    if (!el) return;
    if (readingPhase) { renderReading(); return; }
    el.classList.remove('reading');
    if (!qTimer.total) { el.hidden = true; return; }
    const rem = timerRemainingMs();
    el.hidden = false;
    setTimerBar(el.querySelector('.q-timer-fill'), rem / (qTimer.total * 1000));
    el.querySelector('.q-timer-num').textContent = qTimer.expired ? 'Temps écoulé' : Math.ceil(rem / 1000) + ' s';
    el.classList.toggle('low', !qTimer.expired && rem <= 5000);
    el.classList.toggle('paused', !qTimer.running && !qTimer.expired);
    el.classList.toggle('expired', qTimer.expired);
}

// ---------------------------------------------------------------------------
// LECTURE DE LA QUESTION ET FAUX DÉPART (option, qualifications et départage)
// ---------------------------------------------------------------------------
// Temps de lecture estimé d'après la longueur du texte (environ 15 caractères par seconde)
function readingDurationMs(q) {
    const div = document.createElement('div');
    div.innerHTML = q && q.q ? q.q : '';
    const length = (div.textContent || '').trim().length;
    return Math.round(Math.min(15000, Math.max(3000, 1500 + length * 55)));
}

// Ouvre une question aux buzzers : directement, ou après le temps de lecture si le faux départ est activé
function openQuestion(q) {
    cancelReadingPhase();
    if (!teams.some(t => teamFalseStartMode(t) > 0) || isRestoring) {
        openBuzzers();
        startQuestionTimer();
        return;
    }
    isQuestionActive = false;
    currentBuzzedTeam = null;
    buzzQueue = [];
    const duration = readingDurationMs(q);
    readingPhase = {
        start: performance.now(), duration,
        timeout: setTimeout(endReadingPhase, duration),
        tick: setInterval(renderReading, 200)
    };
    renderReading();
    Object.keys(connections).forEach(sendStateTo); // « Écoutez la question… »
    syncMaster();
}

function readingRemainingMs() {
    return readingPhase ? Math.max(0, readingPhase.duration - (performance.now() - readingPhase.start)) : 0;
}

function cancelReadingPhase() {
    if (!readingPhase) return;
    clearTimeout(readingPhase.timeout);
    clearInterval(readingPhase.tick);
    readingPhase = null;
}

// Fin de la lecture (ou touche O / bouton de la télécommande) : on ouvre les buzzers
function endReadingPhase() {
    if (!readingPhase) return;
    cancelReadingPhase();
    // Faux départ en mode doux : ces équipes attendent encore un peu avant de pouvoir buzzer
    const until = Date.now() + FALSE_START_PENALTY_MS;
    teams.forEach(t => { if (t.falseStart && !t.blocked) t.penaltyUntil = until; });
    openBuzzers();
    startQuestionTimer();
    syncMaster();
}

function renderReading() {
    const el = document.getElementById('q-timer');
    if (!el || !readingPhase) return;
    el.hidden = false;
    el.classList.remove('low', 'paused', 'expired');
    el.classList.add('reading');
    setTimerBar(el.querySelector('.q-timer-fill'), readingRemainingMs() / readingPhase.duration);
    el.querySelector('.q-timer-num').textContent = 'Lecture';
}

// Appelé par js/network.js quand une équipe buzze pendant la lecture
// Mode de faux départ d'une équipe : réglage propre à l'équipe (télécommande), sinon le réglage général
function teamFalseStartMode(team) {
    return team && team.falseStartMode != null ? team.falseStartMode : readSettings().falseStart;
}

const FALSE_START_LABELS = ['désactivé', 'doux', 'strict', 'verrouillé'];

// Télécommande : change le mode de faux départ d'une seule équipe (null = revenir au réglage général)
function setTeamFalseStart(teamName, mode) {
    const team = getTeam(teamName);
    if (!team || !(mode === null || [0, 1, 2, 3].includes(mode))) return;
    team.falseStartMode = mode;
    // Plus en mode strict : l'équipe bloquée par un faux départ peut rebuzzer
    if (teamFalseStartMode(team) !== 2 && team.blocked && team.blockedLabel === 'Faux départ') {
        team.blocked = false;
        team.blockedLabel = '';
        if (!readingPhase) sendStateTo(team.name);
    }
    if (teamFalseStartMode(team) === 0) team.penaltyUntil = 0;
    showToast(`Faux départ ${team.emoji} ${team.name} : ${mode === null ? 'réglage général (' + FALSE_START_LABELS[readSettings().falseStart] + ')' : FALSE_START_LABELS[mode]}`);
    saveGameState();
    syncMaster();
}

function onFalseStart(teamName) {
    const team = getTeam(teamName);
    if (!team) return;
    const mode = teamFalseStartMode(team);
    if (mode === 0 || mode === 3) return; // Désactivé, ou verrouillé pendant la lecture : le buzz est simplement ignoré
    team.falseStart = true;
    if (mode === 2) {
        team.blocked = true;
        team.blockedLabel = 'Faux départ';
    }
    showToast(`Faux départ : ${team.emoji} ${team.name}`);
    syncMaster();
}

let toastTimer = null;
function showToast(text) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = text;
    el.classList.remove('show');
    void el.offsetWidth; // relance l'animation
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2500);
}

// ---------------------------------------------------------------------------
// TEMPS POUR RÉPONDRE APRÈS UN BUZZ (toujours actif)
// À la fin du temps rien n'est automatique : l'animateur peut encore valider ou refuser.
// ---------------------------------------------------------------------------
const aTimer = { total: 0, deadline: 0, handle: null, expired: false, team: null };

function answerRemainingMs() {
    if (!aTimer.total || aTimer.expired) return 0;
    return Math.max(0, aTimer.deadline - performance.now());
}

// Appelé par js/network.js quand une équipe prend la main
function startAnswerTimer(teamName) {
    clearInterval(aTimer.handle);
    aTimer.total = readSettings().answerTime;
    aTimer.deadline = performance.now() + aTimer.total * 1000;
    aTimer.expired = false;
    aTimer.team = teamName;
    aTimer.handle = setInterval(tickAnswerTimer, 200);
    answerTimerChanged();
}

function stopAnswerTimer() {
    clearInterval(aTimer.handle);
    const wasShown = aTimer.total > 0;
    Object.assign(aTimer, { total: 0, deadline: 0, handle: null, expired: false, team: null });
    if (wasShown) answerTimerChanged();
}

function tickAnswerTimer() {
    if (answerRemainingMs() > 0) { renderAnswerTimer(); return; }
    clearInterval(aTimer.handle);
    aTimer.handle = null;
    aTimer.expired = true;
    answerTimerChanged();
}

function answerTimerMessage() {
    return { type: 'answer_timer', team: aTimer.team, total: aTimer.total, remaining: Math.round(answerRemainingMs()), expired: aTimer.expired };
}

function answerTimerChanged() {
    renderAnswerTimer();
    broadcastToTeams(answerTimerMessage());
    syncMaster();
}

function renderAnswerTimer() {
    const el = document.getElementById('buzz-timer');
    if (!el) return;
    const popup = document.getElementById('buzz-popup');
    if (!aTimer.total) { el.hidden = true; if (popup) popup.classList.remove('time-up'); return; }
    const rem = answerRemainingMs();
    el.hidden = false;
    setTimerBar(el.querySelector('.buzz-timer-fill'), rem / (aTimer.total * 1000));
    el.querySelector('.buzz-timer-num').textContent = aTimer.expired ? 'Temps écoulé' : Math.ceil(rem / 1000) + ' s';
    el.classList.toggle('expired', aTimer.expired);
    if (popup) popup.classList.toggle('time-up', aTimer.expired);
}

// ---------------------------------------------------------------------------
// RETIRER UNE ÉQUIPE (depuis la télécommande, en cas de souci)
// ---------------------------------------------------------------------------
function removeTeam(teamName) {
    const idx = teams.findIndex(t => t.name === teamName);
    if (idx === -1) return;
    const team = teams[idx];

    // 1. Le téléphone est prévenu et ne pourra pas revenir tout seul dans l'équipe
    if (team.playerId && !removedPlayerIds.includes(team.playerId)) removedPlayerIds.push(team.playerId);
    const conn = connections[teamName];
    if (conn) {
        safeSend(conn, { type: 'removed' });
        conn._teamName = null;
        setTimeout(() => { try { conn.close(); } catch (e) { } }, 500);
    }
    delete connections[teamName];
    delete teamNet[teamName];

    // 2. Retrait de la liste (les autres équipes gardent leur ordre de passage)
    teams.splice(idx, 1);
    if (!availableEmojis.includes(team.emoji) && SPACE_EMOJIS.includes(team.emoji)) availableEmojis.push(team.emoji);
    const shift = i => (i > idx ? i - 1 : i);
    undoSnapshot = null;

    const turnEntry = phase2Order.indexOf(idx);
    if (turnEntry !== -1 && turnEntry < phase2Turn) phase2Turn--;
    phase2Order = phase2Order.filter(i => i !== idx).map(shift);
    const wasActiveP2 = activeTeamIndex === idx;
    if (activeTeamIndex !== -1) activeTeamIndex = wasActiveP2 ? -1 : shift(activeTeamIndex);
    // Départage en cours : on le recalcule simplement avec les équipes restantes
    if (tiebreak && phase2Order.length === 0) tiebreak = null;

    // 3. Si l'équipe avait la main ou attendait, la question continue sans elle
    buzzQueue = buzzQueue.filter(n => n !== teamName);
    if (buzzWindow) buzzWindow.entries = buzzWindow.entries.filter(e => e.team !== teamName);
    if (currentBuzzedTeam === teamName) {
        currentBuzzedTeam = null;
        document.getElementById('buzz-popup').style.display = 'none';
        stopAnswerTimer();
        if (buzzQueue.length > 0) processNextInQueue();
        else if (isQuestionActive) {
            openBuzzers();
            const btnReveal = document.getElementById('btn-reveal');
            if (btnReveal) btnReveal.style.display = 'flex';
            resumeQuestionTimer();
        }
    }

    updateScoreboard();
    renderTeamList();

    // 4. Écrans qui dépendaient de cette équipe
    if (['tiebreak_intro', 'tiebreak_q'].includes(currentScreen) && !tiebreak) startPhase2Categories();
    else if (currentScreen === 'p2_cat') { themeChoice = null; startPhase2Categories(); }
    else if (currentScreen === 'p2_q' && wasActiveP2) startPhase2Categories(); // Le thème reste disponible
    else saveGameState();

    showToast(`Équipe retirée : ${team.name}`);
    syncMaster();
}

// ---------------------------------------------------------------------------
// TÉLÉCOMMANDE
// ---------------------------------------------------------------------------
function handleMasterCommand(data) {
    const transitions = {
        startGame, showTeamSetup, goToRules, startPhase1, startPhase2Categories, startPhase3,
        renderPhase3Question, showPodium, exportResults, tiebreakQuestion, tiebreakRandom,
        beginCustomRound, nextCustomRound, showStats
    };
    // Zone de danger (télécommande) : recommencer la partie ou revenir à l'accueil
    if (data.action === 'replay') {
        if (['same', 'home'].includes(data.mode) && currentScreen !== 'home') { toggleSettings(false); replayGame(data.mode); }
        return;
    }
    if (data.action === 'resolve') resolveBuzz(data.isCorrect);
    else if (data.action === 'p2_resolve') handleActiveTeamAnswer(data.isCorrect);
    else if (data.action === 'skip') skipQuestion();
    else if (data.action === 'discard') discardQuestion();
    else if (data.action === 'reveal') {
        if (currentPhase === 'sim') revealSim();
        else if (currentPhase === 'p3_q') revealAnswerPhase3();
        else revealAnswer();
    }
    else if (data.action === 'undo') undoLast();
    else if (data.action === 'pause') togglePause();
    else if (data.action === 'bonus') { if (typeof data.on === 'boolean') setBonus(data.on); else toggleBonus(); }
    else if (data.action === 'media') toggleQuestionMedia();
    else if (data.action === 'sound') toggleSound();
    else if (data.action === 'textVerdict' && typeof data.teamName === 'string') toggleTextVerdict(data.teamName);
    else if (data.action === 'toggleTimer') toggleTimer();
    else if (data.action === 'openNow') endReadingPhase();
    else if (data.action === 'removeTeam' && typeof data.teamName === 'string') removeTeam(data.teamName);
    else if (data.action === 'setTeamFalseStart' && typeof data.teamName === 'string') setTeamFalseStart(data.teamName, data.mode === null ? null : Number(data.mode));
    else if (data.action === 'p3_down') simulateSpace(true);
    else if (data.action === 'p3_up') simulateSpace(false);
    else if (data.action === 'chooseTheme' || data.action === 'selectCategory') setThemeChoice(data.category, 'master');
    else if (data.action === 'launchTheme') launchTheme();
    else if (data.action === 'cancelThemeChoice') cancelThemeChoice();
    else if (Object.prototype.hasOwnProperty.call(transitions, data.action)) transitions[data.action]();
    else if (data.action === 'timerAdjust') adjustQuestionTimer(Number(data.delta) > 0 ? 10 : -10);
    else if (data.action === 'renameTeam' && typeof data.teamName === 'string' && typeof data.newName === 'string') renameTeam(data.teamName, data.newName);
    else if (data.action === 'buzzFor' && typeof data.teamName === 'string') buzzForTeam(data.teamName);
    else if (data.action === 'moveRound') moveCustomRound(Number(data.index), Number(data.dir) > 0 ? 1 : -1);
    else if (data.action === 'gameSetup' && typeof onGameSetupCommand === 'function') { onGameSetupCommand({ op: String(data.op || ''), id: typeof data.id === 'string' ? data.id : '', delta: data.delta, index: data.index,
        round: typeof data.round === 'string' ? data.round : '', qid: typeof data.qid === 'string' ? data.qid : '' }); return; }
    else if (data.action === 'updateScore') {
        const delta = Number(data.delta);
        if ([1, -1, 5, -5, 10, -10].includes(delta)) addPoints(data.teamName, delta);
    }
    // « ± la question » : la valeur de la question en cours, calculée ici (la télécommande n'envoie que le sens)
    else if (data.action === 'scoreQuestion' && typeof data.teamName === 'string') {
        const v = currentQuestionValue();
        if (v > 0) addPoints(data.teamName, Number(data.sign) < 0 ? -v : v);
    }
    // Équipe sans téléphone ajoutée depuis la télécommande (nom saisi par l'animateur)
    else if (data.action === 'addTeam' && typeof data.name === 'string') {
        const t = addTeam(data.name);
        if (t && typeof showToast === 'function') showToast(`${t.emoji} ${t.name} ajoutée`);
        Object.keys(connections).forEach(sendStateTo);
    }
    else if (data.action === 'endRound') endRoundNow();
    else if (data.action === 'updateSettings') {
        // Les réglages qui fixent la partie ne changent plus une fois la partie lancée
        const values = Object.assign({}, data);
        if (settingsLockedForGame()) SETTINGS_SCHEMA.filter(sc => sc.lockedInGame).forEach(sc => sc.items.forEach(i => { delete values[i.key]; }));
        applySettings(values);
        saveGameState();
    }
    syncMaster();
}

// Terminer la manche en cours (télécommande) : les questions restantes ne sont pas jouées
function canEndRound() {
    return !!customGame && ['p1', 'sim', 'p3_q', 'c_grid'].includes(currentPhase) && !currentBuzzedTeam && !pendingTransition;
}
function endRoundNow() {
    if (!canEndRound()) return;
    if (qTimer.running) stopQuestionTimer();
    if (typeof stopAnswerTimer === 'function') stopAnswerTimer();
    if (typeof stopP3Reveal === 'function') stopP3Reveal();
    isQuestionActive = false;
    if (typeof gameStats === 'object' && gameStats.grid) gameStats.grid = null;
    if (customGame.segments) customGame.segIndex = customGame.segments.length - 1;
    roundEndScreen();
    saveGameState();
}

// Où en est la partie : manche k / n et question k / n (télécommande)
function masterProgress() {
    const out = {};
    if (customGame && customGame.roundIndex >= 0) out.round = { i: customGame.roundIndex + 1, n: customGame.quiz.rounds.length };
    let list = null;
    if (currentPhase === 'sim' && customGame) list = customGame.simList;
    else if (currentPhase === 'p1' && QUESTIONS && !(typeof gridActive === 'function' && gridActive())) list = QUESTIONS.phase1;
    else if (currentPhase === 'p3_q' && QUESTIONS) list = QUESTIONS.phase3;
    else if (currentPhase === 'p2_q' && QUESTIONS && activeCategory && typeof p2Questions === 'function') list = p2Questions();
    if (list && list.length && currentQuestionIndex < list.length) out.q = { i: currentQuestionIndex + 1, n: list.length };
    return out;
}

// Simulation de la barre Espace (Phase 3) depuis la télécommande
function simulateSpace(isDown) {
    if (isDown) startP3Reveal();
    else stopP3Reveal();
}

function currentQuestionObject() {
    if (currentPhase === 'p1') return QUESTIONS.phase1[currentQuestionIndex];
    if (currentPhase === 'p2_q' && activeCategory) return p2Questions()[currentQuestionIndex];
    if (currentPhase === 'p3_q') return QUESTIONS.phase3[currentQuestionIndex];
    if (currentPhase === 'tiebreak' && currentScreen === 'tiebreak_q' && tiebreak) return tiebreak.q;
    if (currentPhase === 'sim') return simMasterInfo();
    return null;
}

// Plusieurs appels rapprochés (une décision touche souvent plusieurs choses) : un seul envoi
let syncMasterQueued = false;
function syncMaster() {
    refreshUndoButton();
    if (masterConns.size === 0 || syncMasterQueued) return;
    syncMasterQueued = true;
    setTimeout(() => { syncMasterQueued = false; syncMasterNow(); }, 30);
}

function syncMasterNow() {
    if (masterConns.size === 0) return;

    let qText = "En attente..."; let aText = "..."; let descText = ""; let notesText = ""; let qImg = null; let questionThumb = null;
    let p2Awaiting = false; let p2Cats = null; let currentChoosingTeam = null; let choosingTeamName = null;
    const q = currentQuestionObject();

    if (pendingTransition) {
        qText = "Prêt pour la suite ?"; aText = "Action requise";
        if (currentScreen === 'p2_cat' && currentThemeChoice() && choosingTeam()) {
            qText = 'Thème choisi par ' + escapeHtml(choosingTeam().name);
            aText = escapeHtml(currentThemeChoice());
        }
        if (currentScreen === 'tiebreak_intro' && tiebreak) {
            qText = "Égalité : " + tiebreak.pending.map(i => escapeHtml(teams[i].name)).join(', ');
            aText = "Départage";
        }
    } else if (currentPhase === 'pre_podium') {
        qText = "Le jeu est terminé !";
        aText = "Prêts à annoncer les vainqueurs ?";
    } else if (currentPhase === 'p2_cat') {
        const tIndex = phase2Order[phase2Turn];
        if (tIndex !== undefined && teams[tIndex]) {
            choosingTeamName = teams[tIndex].name;
            qText = "Phase 2 : À la carte";
            aText = "Choix du thème...";
            currentChoosingTeam = tIndex;
        }
        p2Cats = Object.keys(QUESTIONS.phase2).map(c => ({ name: c, disabled: categoriesDone.includes(c) }));
    } else if (q) {
        // Les images d'un quiz personnalisé ne sont que sur cet écran : pas de vignette sur la télécommande
        qText = q.q; aText = q.a; descText = q.d || ""; notesText = q.notes || ""; qImg = typeof q.img === 'string' && !customGame ? q.img : null;
        // Quiz personnalisé : petite vignette envoyée une seule fois à la télécommande
        if (customGame && typeof q.img === 'string' && q.img) { sendMasterThumb(q.img); if (masterThumbs.get(q.img)) questionThumb = q.img; }
        if (currentPhase === 'p2_q' && !isQuestionActive && !currentBuzzedTeam && !isAnswerRevealed) p2Awaiting = true;
    }

    const msg = {
        type: 'sync', phase: currentPhase, question: qText, answer: aText, answerDescription: descText, hostNotes: notesText, questionImg: qImg, questionThumb,
        answerRevealed: isAnswerRevealed,
        questionValue: currentQuestionValue(),
        // C'est l'écran qui décide si « Question suivante » est possible (la télécommande n'a pas à connaître les phases)
        canSkip: isAnswerRevealed && !pendingTransition && ['p1', 'p2_q', 'p3_q', 'tiebreak', 'sim'].includes(currentPhase), buzzedTeam: currentBuzzedTeam,
        activeTeamName: (currentPhase === 'p2_q' && activeTeamIndex !== -1 && teams[activeTeamIndex]) ? teams[activeTeamIndex].name : null,
        isQuestionActive: isQuestionActive, p2AwaitingAnswer: p2Awaiting,
        transitionAction: pendingTransition ? pendingTransition.action : null, transitionTitle: pendingTransition ? pendingTransition.title : null, transitionLabel: pendingTransition ? pendingTransition.label : null,
        transitionAlt: pendingTransition && pendingTransition.alt ? pendingTransition.alt : null,
        p2Cats: p2Cats, currentChoosingTeam: currentChoosingTeam, choosingTeamName: choosingTeamName,
        canUndo: !!undoSnapshot,
        canDiscard: canDiscardQuestion(),
        timer: timerMessage(),
        answerTimer: answerTimerMessage(),
        reading: readingPhase ? { remaining: Math.round(readingRemainingMs()), duration: readingPhase.duration } : null,
        falseStarts: teams.filter(t => t.falseStart).map(t => t.name),
        practice: practiceMode,
        phaseLabel: customGame && currentRound() ? (currentRound().title || null) : null,

        teamsList: teams.map(t => ({ name: t.name, score: t.score, emoji: t.emoji, online: !isTeamOffline(t.name), falseStartMode: t.falseStartMode == null ? null : t.falseStartMode })),
        settings: readSettings(),
        settingsLocked: settingsLockedForGame(), custom: !!customGame,
        textReview: q && q.textReview ? q.textReview : null,
        paused: !!pauseState,
        bonus: isBonusQuestion(), canBonus: !!questionKey() && !isAnswerRevealed,
        hasMedia: !!mainContent.querySelector('video, audio'),
        sound: !!settingsValues.sound,
        stand: standActive(),
        nextPreview: !isAnswerRevealed || pendingTransition ? null : nextQuestionPreview(),
        buzzFor: buzzForCandidates(),
        rounds: canReorderRounds() ? customGame.quiz.rounds.map(r => r.title || QF_().TYPES[r.type].label) : null,
        gameSetup: typeof gameSetupModel === 'function' ? gameSetupModel() : null,
        wheel: typeof wheelModel === 'function' ? wheelModel() : null,
        survival: typeof survivalModel === 'function' ? survivalModel() : null,
        grid: typeof gridModel === 'function' ? gridModel() : null,
        progress: masterProgress(),
        canEndRound: canEndRound(),
        screen: currentScreen,
        extras: typeof extrasMasterInfo === 'function' ? extrasMasterInfo() : null
    };
    // Message identique au précédent : inutile de le renvoyer
    const json = JSON.stringify(msg);
    masterConns.forEach(c => { if (c._lastSync !== json) { c._lastSync = json; safeSend(c, msg); } });
}

// ---------------------------------------------------------------------------
// FENÊTRE DES PARAMÈTRES
// ---------------------------------------------------------------------------
function isSettingsOpen() {
    const popup = document.getElementById('settings-popup');
    return !!popup && popup.style.display !== 'none' && popup.style.display !== '';
}

function toggleSettings(open = !isSettingsOpen()) {
    const popup = document.getElementById('settings-popup');
    if (!popup) return;
    popup.style.display = open ? 'flex' : 'none';
    if (open) { renderSettingsPopup(); updateNetStats(); }
}

function renderSettingsPopup() {
    const body = document.getElementById('settings-body');
    if (!body) return;
    const footer = document.createElement('div');
    footer.className = 'set-footer';

    // Code de la télécommande (masqué : cliquer pour l'afficher)
    const pin = document.createElement('div');
    pin.className = 'set-info';
    pin.innerHTML = `<span>Code télécommande</span><span id="master-pin-value" class="pin-hidden" title="Cliquer pour afficher / masquer">${escapeHtml(masterPin || '—')}</span>`;
    pin.querySelector('#master-pin-value').addEventListener('click', e => e.currentTarget.classList.toggle('pin-hidden'));

    // Données échangées et relais TURN (quota du fournisseur)
    const net = document.createElement('div');
    net.className = 'set-info';
    net.id = 'set-net';
    net.innerHTML = netStatsHtml();

    const reset = makeConfirmButton('Réinitialiser les réglages', 'Appuyer encore pour confirmer', () => {
        const defs = settingDefaults();
        const keep = settingsLockedForGame() ? SETTINGS_SCHEMA.filter(sc => sc.lockedInGame).flatMap(sc => sc.items.map(i => i.key)) : [];
        keep.forEach(k => { defs[k] = settingsValues[k]; });
        applySettings(defs);
        saveGameState();
        syncMaster();
        showToast('Réglages par défaut');
    });
    // Sauvegarde de la partie dans un fichier (reprendre sur un autre ordinateur)
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'btn btn-secondary btn-block';
    saveBtn.textContent = 'Sauvegarder la partie (fichier)';
    saveBtn.title = "Pour reprendre la partie sur un autre ordinateur si celui-ci tombe en panne";
    saveBtn.addEventListener('click', downloadGameSave);
    saveBtn.hidden = !settingsLockedForGame() || practiceMode;
    footer.append(pin, net, saveBtn, reset);
    // Zone de danger : quitter une partie en cours (deux appuis chacun)
    if (currentScreen !== 'home') footer.append(dangerZone(practiceMode
        ? [["Quitter l'entraînement", () => { toggleSettings(false); quitPractice(); }]]
        : [['Recommencer la partie', () => { toggleSettings(false); replayGame('same'); }],
           ["Revenir à l'accueil", () => { toggleSettings(false); replayGame('home'); }]],
        practiceMode ? "Rien n'est conservé de l'entraînement." : `Scores remis à zéro. « Recommencer » : retour à l'inscription, mêmes ${words().many}. « Accueil » : pour changer de quiz ; les téléphones restent connectés.`));

    renderSettingsPanel(body, {
        values: settingsValues,
        isLocked: section => section.lockedInGame && settingsLockedForGame(),
        isHidden: section => section.baseOnly && !!customGame,
        nav: document.getElementById('settings-nav'),
        onChange: (key, value) => {
            settingsValues[key] = value;
            savePrefs();
            Sfx.configure(settingsValues.sound, settingsValues.volume);
            if (key === 'volume' || key === 'sound') Sfx.play('reveal');
            // Réglage dont dépend un autre (le volume dépend du son) : on redessine
            if (SETTINGS_ITEMS.some(i => i.dependsOn === key)) setTimeout(renderSettingsPopup, 0);
            if (typeof onExtrasSettingsChanged === 'function') onExtrasSettingsChanged();
            saveGameState();
            syncMaster();
        },
        footer
    });
}

function formatMo(bytes) {
    return (bytes / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: bytes < 10 * 1048576 ? 1 : 0 }) + ' Mo';
}

function netStatsHtml() {
    const n = netStatsSummary();
    if (!n.connections && !n.totalBytes) return '<span>Relais TURN</span><span class="muted">Aucun appareil connecté</span>';
    return `<span>Relais TURN</span><span><b>${n.relayed}</b> / ${n.connections} appareil${n.connections > 1 ? 's' : ''} par le relais · <b>${formatMo(n.relayBytes)}</b> relayés sur ${formatMo(n.totalBytes)}</span>`;
}

function onNetStatsUpdated() {
    const el = document.getElementById('set-net');
    if (el) el.innerHTML = netStatsHtml();
}

document.addEventListener('keydown', e => { if (e.key === 'Escape' && isSettingsOpen()) toggleSettings(false); });

function skipQuestion() {
    if (!isAnswerRevealed) return; // On ne passe qu'une fois la réponse révélée
    document.getElementById('btn-skip-question').style.display = 'none'; // Cache le bouton
    goToNextQuestion(); // Passe à la question suivante
}

function goToRules() {
    if (currentScreen !== 'teams') return;
    if (customGame) { QUESTIONS = { phase1: [], phase2: {}, phase3: [] }; customGame.roundIndex = -1; customGame.log = []; }
    else buildGameQuestions();
    // Les paramètres restent accessibles (touche S) ; le bouton disparaît pour ne pas gêner
    const btnSettings = document.getElementById('btn-settings-toggle');
    if (btnSettings) btnSettings.style.display = 'none';
    toggleSettings(false);

    showRules();
}
