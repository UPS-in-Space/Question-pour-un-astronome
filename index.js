let QUESTIONS;

window.onload = function() {
    if (!window.QUESTION_BANK) {
        document.getElementById('main-content').innerHTML = `
            <div class="error-box">
                <h1>Erreur de chargement</h1>
                <p>Impossible de lire le fichier <strong>questions.js</strong>. Vérifie que :</p>
                <ol>
                    <li>le fichier <strong>questions.js</strong> est bien dans le même dossier que ce fichier HTML ;</li>
                    <li>tu as bien <strong>sauvegardé</strong> les deux fichiers dans ton éditeur de code ;</li>
                    <li>il n'y a pas d'erreur de ponctuation (virgule manquante, guillemet oublié) dans le fichier de questions.</li>
                </ol>
            </div>
        `;
        return;
    }
    
    // On affiche l'accueil directement (QUESTIONS sera généré au clic sur "Lancer")
    showHome();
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

let p3RevealInterval = null;
let p3FullText = "";
let p3CurrentIndex = 0;

// Écran affiché (sert à reprendre la partie au bon endroit après un rechargement)
// 'home' | 'teams' | 'rules' | 'p1' | 'p2_cat' | 'p2_q' | 'p2_theme_done' | 'p3_intro' | 'p3_q' | 'pre_podium' | 'podium'
let currentScreen = 'home';

// ---------------------------------------------------------------------------
// SAUVEGARDE AUTOMATIQUE DE LA PARTIE (survit à un rechargement de la page)
// ---------------------------------------------------------------------------
const SAVE_KEY = 'qpa_saved_game';
const SAVE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function readSettings() {
    const val = (id, def) => document.getElementById(id) ? document.getElementById(id).value : def;
    return { p1: val('cfg-p1', 15), p2: val('cfg-p2', 5), p3: val('cfg-p3', 5) };
}

function saveGameState() {
    if (currentScreen === 'home' || !roomCode) return;
    storageSet(SAVE_KEY, {
        v: 1, savedAt: Date.now(), screen: currentScreen,
        roomCode, masterPin,
        teams: teams.map(t => ({ name: t.name, playerId: t.playerId || null, score: t.score, emoji: t.emoji })),
        QUESTIONS: QUESTIONS || null,
        currentPhase, currentQuestionIndex, activeCategory, activeTeamIndex,
        categoriesDone, phase2Order, phase2Turn,
        settings: readSettings()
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

    roomCode = s.roomCode;
    masterPin = s.masterPin || '';
    teams = s.teams.map(t => ({ ...t, blocked: false }));
    availableEmojis = SPACE_EMOJIS.filter(e => !teams.some(t => t.emoji === e));
    QUESTIONS = s.QUESTIONS;
    currentPhase = s.currentPhase || '';
    currentQuestionIndex = s.currentQuestionIndex || 0;
    activeCategory = s.activeCategory || '';
    activeTeamIndex = typeof s.activeTeamIndex === 'number' ? s.activeTeamIndex : -1;
    categoriesDone = s.categoriesDone || [];
    phase2Order = s.phase2Order || [];
    phase2Turn = s.phase2Turn || 0;
    if (s.settings) {
        ['p1', 'p2', 'p3'].forEach(k => { const el = document.getElementById('cfg-' + k); if (el) el.value = s.settings[k]; });
    }

    keepScreenAwake();
    header.classList.remove('header-hidden');
    updateScoreboard();
    initNetwork();

    // Sans questions générées, on ne peut reprendre qu'à l'inscription des équipes
    const screen = QUESTIONS ? s.screen : 'teams';
    switch (screen) {
        case 'rules': showRules(); break;
        case 'p1': renderGeneralPhase("Qualifications", QUESTIONS.phase1, 'startPhase2Categories'); break;
        case 'p2_cat':
        case 'p2_theme_done': startPhase2Categories(); break;
        case 'p2_q': renderPhase2Question(); break;
        case 'p3_intro': startPhase3(); break;
        case 'p3_q': renderPhase3Question(); break;
        case 'pre_podium': preparePodiumTransition(); break;
        case 'podium': showPodium(); break;
        default: showTeamSetup();
    }
}

// Touche « P » : affiche quelques secondes le code de la télécommande (discret)
let pinOverlayTimer = null;
document.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyP' || !masterPin) return;
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    const overlay = document.getElementById('pin-overlay');
    if (!overlay) return;
    overlay.innerText = '🎮 Code télécommande : ' + masterPin;
    overlay.style.display = 'block';
    clearTimeout(pinOverlayTimer);
    pinOverlayTimer = setTimeout(() => { overlay.style.display = 'none'; }, 6000);
});

const mainContent = document.getElementById('main-content');
const scoreboard = document.getElementById('scoreboard');
const header = document.getElementById('main-header');

document.addEventListener('keydown', (e) => {
    // AJOUT : on vérifie que personne n'a la main (!currentBuzzedTeam)
    if (currentPhase === 'p3_q' && e.code === 'Space' && !currentBuzzedTeam) {
        e.preventDefault(); 
        if (!p3RevealInterval && p3CurrentIndex < p3FullText.length) {
            p3RevealInterval = setInterval(() => {
                if (p3CurrentIndex < p3FullText.length) {
                    const spanLetter = document.getElementById(`p3-l-${p3CurrentIndex}`);
                    if(spanLetter) spanLetter.classList.add('revealed');
                    p3CurrentIndex++;
                } else {
                    clearInterval(p3RevealInterval);
                    p3RevealInterval = null;
                }
            }, 60); // Vitesse apparition - Phase 3
        }
    }
});

document.addEventListener('keyup', (e) => {
    if (currentPhase === 'p3_q' && e.code === 'Space') {
        e.preventDefault();
        if (p3RevealInterval) {
            clearInterval(p3RevealInterval);
            p3RevealInterval = null;
        }
    }
});

function updateScoreboard() {
    const oldPositions = {};
    Array.from(scoreboard.children).forEach(el => {
        const name = el.getAttribute('data-team');
        oldPositions[name] = el.getBoundingClientRect();
    });

    const sortedTeams = [...teams].sort((a, b) => b.score - a.score);
    
    // Calculer les vrais rangs pour le Top 3
    let tempRank = 1;
    for(let i=0; i<sortedTeams.length; i++) {
        if(i > 0 && sortedTeams[i].score < sortedTeams[i-1].score) tempRank++;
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
        scoreboard.appendChild(teamDiv);
    });

    Array.from(scoreboard.children).forEach(el => {
        const name = el.getAttribute('data-team');
        const oldRect = oldPositions[name];
        if (oldRect) {
            const newRect = el.getBoundingClientRect();
            const deltaX = oldRect.left - newRect.left;
            const deltaY = oldRect.top - newRect.top;

            if (deltaX !== 0 || deltaY !== 0) {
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
}

function renderView(html) {
    mainContent.innerHTML = `<div class="animate-enter">${html}</div>`;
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
                <p>Une partie en cours a été trouvée<span>Salon ${escapeHtml(saved.roomCode)} · ${saved.teams.length} équipe(s) · sauvegardée à ${time}</span></p>
                <button class="btn btn-primary" onclick="resumeSavedGame()">Reprendre la partie</button>
            </div>`;
    }

    renderView(`
        <img src="assets/ups-in-space.png" alt="UPS in Space" class="assoc-logo" onerror="this.remove()">
        <div class="home-container">
            <img src="logo.png" alt="Questions pour un Astronome" class="home-logo">
            ${resumeHtml}
            <button class="btn ${resumeHtml ? 'btn-secondary' : 'btn-primary'} btn-lg" onclick="startGame()">${resumeHtml ? 'Nouvelle partie' : 'Démarrer'}</button>
        </div>
    `);
}

function startGame() {
    if (loadSavedGame() && !confirm("Commencer une nouvelle partie ? La partie sauvegardée sera effacée.")) return;
    clearSavedGame();
    keepScreenAwake();
    header.classList.remove('header-hidden');
    showTeamSetup();
}

function exportResults() {
    let content = "=========================================\n";
    content += "  RÉSULTATS : QUESTIONS POUR UN ASTRONOME\n";
    content += "=========================================\n\n";

    content += "--- CLASSEMENT FINAL ---\n";
    
    let allRankedTeams = [...teams].sort((a, b) => b.score - a.score);
    let currentRank = 1;
    for(let i=0; i<allRankedTeams.length; i++) {
        if(i > 0 && allRankedTeams[i].score < allRankedTeams[i-1].score) {
            currentRank++; 
        }
        content += `${currentRank}. ${allRankedTeams[i].emoji} ${allRankedTeams[i].name} - ${allRankedTeams[i].score} pts\n`;
    }

    content += "\n=========================================\n";
    content += "  QUESTIONS & RÉPONSES DU JEU\n";
    content += "=========================================\n\n";

    content += "--- QUALIFICATIONS (Phase 1) ---\n";
    QUESTIONS.phase1.forEach((q, i) => {
        content += `Q${i+1} (${q.pts} pts): ${q.q}\nR: ${q.a}\n`;
        if(q.d) content += `> ${q.d}\n`;
        content += `\n`;
    });

    content += "--- A LA CARTE (Phase 2) ---\n";
    Object.keys(QUESTIONS.phase2).forEach(cat => {
        content += `\n[ Thème : ${cat} ]\n`;
        QUESTIONS.phase2[cat].forEach((q, i) => {
            content += `Q${i+1} (${q.pts} pts): ${q.q}\nR: ${q.a}\n`;
            if(q.d) content += `> ${q.d}\n`;
            content += `\n`;
        });
    });

    content += "--- LE JEU DECISIF (Phase 3) ---\n";
    QUESTIONS.phase3.forEach((q, i) => {
        content += `Q${i+1} (${q.pts} pts): ${q.q}\nR: ${q.a}\n`;
        if(q.d) content += `> ${q.d}\n`;
        content += `\n`;
    });

    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "Resultats_Astronomie.txt";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function showRules() {
    currentScreen = 'rules';
    pendingTransition = { action: 'startPhase1', title: 'Règles du jeu', label: 'Lancer la partie' };
    
    // Récupération du nombre de questions
    const p1Count = QUESTIONS.phase1 ? QUESTIONS.phase1.length : 0;
    const p2Keys = QUESTIONS.phase2 ? Object.keys(QUESTIONS.phase2) : [];
    const p2Count = p2Keys.length > 0 ? QUESTIONS.phase2[p2Keys[0]].length : 0;
    const p3Count = QUESTIONS.phase3 ? QUESTIONS.phase3.length : 0;

    renderView(`
        <div class="screen-head">
            <span class="eyebrow">Avant de commencer</span>
            <h1>Règles du jeu</h1>
        </div>

        <p class="rules-intro">
            Chaque manche mélange des questions <b>faciles (1 pt)</b>, <b>moyennes (2 pts)</b> et <b>difficiles (3 pts)</b>.<br>
            <span>Une seule tentative par équipe et par question.</span>
        </p>

        <div class="rules-grid">
            <article class="rule-card">
                <span class="rule-num">1</span>
                <h3>Qualifications</h3>
                <ul>
                    <li><strong>${p1Count} questions</strong> pour tout le monde.</li>
                    <li>La première équipe qui buzze répond.</li>
                    <li>Le classement donne l'ordre de passage de la manche suivante.</li>
                </ul>
            </article>

            <article class="rule-card">
                <span class="rule-num">2</span>
                <h3>À la carte</h3>
                <ul>
                    <li><strong>${p2Keys.length} thèmes</strong>, choisis dans l'ordre du classement.</li>
                    <li><strong>${p2Count} questions</strong> par thème, pour l'équipe qui l'a choisi.</li>
                    <li><strong>Le vol :</strong> si l'équipe se trompe, les autres peuvent buzzer pour voler les points. Une seule chance !</li>
                </ul>
            </article>

            <article class="rule-card">
                <span class="rule-num">3</span>
                <h3>Le jeu décisif</h3>
                <ul>
                    <li><strong>${p3Count} questions longues</strong> du type « Qui / que suis-je ? ».</li>
                    <li>Le texte apparaît petit à petit : buzzez dès que vous avez trouvé.</li>
                </ul>
            </article>
        </div>

        <div class="screen-actions">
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
            <span class="eyebrow">Inscription des équipes</span>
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
        ${isTurnConfigured() ? '' : `<p class="turn-warning">Relais TURN non configuré (turn-config.js) : la connexion peut échouer sur un Wi-Fi public ou en 4G.</p>`}

        <div id="team-list" class="team-list"></div>

        <div class="screen-actions">
            <form class="manual-add" onsubmit="addTeam(this.elements.name.value); this.reset(); return false;">
                <input type="text" id="teamName-input" name="name" class="field" maxlength="15" placeholder="Ajouter une équipe à la main" autocomplete="off">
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

    const buzzerUrl = currentUrl + "buzzer.html?code=" + roomCode;

    // Adresse lisible pour ceux qui ne peuvent pas scanner
    const joinUrl = document.getElementById('join-url');
    if (joinUrl) {
        const shortUrl = (currentUrl + 'buzzer.html').replace(/^https?:\/\//, '');
        joinUrl.innerHTML = '<strong>' + escapeHtml(shortUrl) + '</strong>';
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
    
    document.getElementById('answer').classList.add('visible');
    const btnReveal = document.getElementById('btn-reveal');
    if (btnReveal) btnReveal.style.display = 'none';
    const btnSkip = document.getElementById('btn-skip-question');
    if (btnSkip) btnSkip.style.display = 'block';
    
    lockAllBuzzers(); // ➔ NOUVEAU : On verrouille immédiatement tous les téléphones
    syncMaster(); 
}

// Fonction qui sélectionne n questions intelligemment (1/3 de chaque difficulté)
function selectQuestions(bankArray, totalNeeded) {
    if (!bankArray || bankArray.length === 0) return [];
    
    // Sécurité : on ne peut pas demander plus de questions qu'il n'y en a dans la banque
    totalNeeded = Math.min(totalNeeded, bankArray.length);

    // On trie la banque par difficulté
    let diff1 = bankArray.filter(q => q.pts === 1);
    let diff2 = bankArray.filter(q => q.pts === 2);
    let diff3 = bankArray.filter(q => q.pts === 3);

    // Fonction pour mélanger un tableau
    const shuffle = (array) => array.sort(() => Math.random() - 0.5);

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

function buildGameQuestions() {
    // Récupération des paramètres (ou valeurs par défaut si bug)
    const p1Count = document.getElementById('cfg-p1') ? parseInt(document.getElementById('cfg-p1').value) : 15;
    const p2Count = document.getElementById('cfg-p2') ? parseInt(document.getElementById('cfg-p2').value) : 5;
    const p3Count = document.getElementById('cfg-p3') ? parseInt(document.getElementById('cfg-p3').value) : 5;

    // ➔ CORRECTION ICI : On utilise bien QUESTIONS (sans window.)
    QUESTIONS = {
        phase1: selectQuestions(window.QUESTION_BANK.phase1, p1Count),
        phase2: {},
        phase3: selectQuestions(window.QUESTION_BANK.phase3, p3Count)
    };

    // Boucle sur les catégories de la Phase 2
    Object.keys(window.QUESTION_BANK.phase2).forEach(cat => {
        QUESTIONS.phase2[cat] = selectQuestions(window.QUESTION_BANK.phase2[cat], p2Count);
    });
    
    console.log("Questions générées pour la partie :", QUESTIONS);
}

function startPhase1() {
    // buildGameQuestions() and hiding settings are now handled in goToRules()
    
    currentPhase = 'p1';
    currentQuestionIndex = 0;
    isAnswerRevealed = false;
    pendingTransition = null; 
    
    // Lancement effectif de la phase
    renderGeneralPhase("Qualifications", QUESTIONS.phase1, 'startPhase2Categories');
}

// --- Gabarits communs aux trois manches ---
function ptsLabel(pts) { return pts + ' pt' + (pts > 1 ? 's' : ''); }

function questionMetaHtml(phaseTitle, index, total, pts, extraHtml = '') {
    return `
        <div class="q-meta">
            <span class="q-phase">${phaseTitle}</span>
            ${extraHtml ? `<span class="q-sep"></span>${extraHtml}` : ''}
            <span class="q-sep"></span>
            <span>Question ${index + 1} / ${total}</span>
            <span class="pts-badge">${ptsLabel(pts)}</span>
        </div>`;
}

function answerHtml(q) {
    return `
        <div class="answer-box" id="answer">
            <div class="answer-main">${q.a}</div>
            ${q.d ? `<div class="answer-desc">${q.d}</div>` : ''}
        </div>`;
}

function revealButtonHtml(onclick = 'revealAnswer()') {
    return `
        <div id="btn-reveal" class="btn-reveal-container">
            <button class="btn btn-primary btn-lg" onclick="${onclick}">Révéler la réponse</button>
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

function renderGeneralPhase(phaseTitle, questionArray, nextPhaseName) {
    currentScreen = 'p1';
    isAnswerRevealed = false;
    pendingTransition = null;
    if (currentQuestionIndex >= questionArray.length) {
        pendingTransition = { action: nextPhaseName, title: 'Manche terminée', label: 'Passer à la suite' };
        renderView(transitionHtml('Manche terminée', phaseTitle, 'Passer à la suite', nextPhaseName + '()', 'Place à la manche suivante : À la carte.'));
        
        // Verrouiller les buzzers pendant la transition
        isQuestionActive = false;
        lockAllBuzzers();
        return;
    }

    const q = questionArray[currentQuestionIndex];
    
    let html = `
        ${questionMetaHtml(phaseTitle, currentQuestionIndex, questionArray.length, q.pts)}
        <div class="question-box">
            <div>${q.q}</div>
            ${answerHtml(q)}
        </div>
        ${revealButtonHtml()}`;
        
    renderView(html);
    isQuestionActive = true;
    resetBuzzerBlocks();
    openBuzzers();
}

function handleGeneralAnswer(teamIndex, isCorrect, phaseTitle, event, points = 1) {
    if (isCorrect && event && teamIndex !== -1) {
        const btn = event.currentTarget;
        btn.classList.add('correct-flash');
        setTimeout(() => {
            addPoints(teamIndex, points);
            currentQuestionIndex++;
            renderGeneralPhase("Qualifications", QUESTIONS.phase1, 'startPhase2Categories');
        }, 400);
    } else {
        currentQuestionIndex++;
        renderGeneralPhase("Qualifications", QUESTIONS.phase1, 'startPhase2Categories');
    }
}

function startPhase2Categories() {
    currentScreen = 'p2_cat';
    currentPhase = 'p2_cat';
    isAnswerRevealed = false;
    pendingTransition = null; 
    
    if (phase2Order.length === 0 && teams.length > 0) {
        phase2Order = teams.map((t, i) => ({score: t.score, index: i}))
                            .sort((a, b) => b.score - a.score)
                            .map(t => t.index);
    }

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

    // Verrouiller pendant que l'équipe réfléchit à son thème
    isQuestionActive = false;
    broadcastToTeams({ type: 'lock', winner: 'Choix du thème...' });

    renderView(`
        <div class="announce">
            <span class="eyebrow">C'est au tour de</span>
            <div class="team-announcement">${escapeHtml(currentTeam.name)}</div>
        </div>
    `);

    setTimeout(() => {
        let html = `
            <span class="eyebrow">À la carte</span>
            <p class="choose-title">À <strong>${escapeHtml(currentTeam.name)}</strong> de choisir un thème</p>
            <div class="category-grid">
        `;

        Object.keys(QUESTIONS.phase2).forEach(cat => {
            const isDisabled = categoriesDone.includes(cat);
            html += `<button class="category-btn${isDisabled ? ' disabled' : ''}" data-cat="${escapeHtml(cat)}" ${isDisabled ? 'disabled' : `onclick="selectCategory(this.dataset.cat, ${currentTeamIndex})"`}>${escapeHtml(cat)}</button>`;
        });

        html += `</div>`;
        renderView(html);
        syncMaster(); 
    }, 1200); 
}

function selectCategory(cat, teamIndex) {
    // Ignore un double clic ou un ordre arrivé trop tard (ex. télécommande)
    if (currentScreen !== 'p2_cat' || !QUESTIONS.phase2[cat] || categoriesDone.includes(cat)) return;
    if (!teams[teamIndex]) return;
    activeCategory = cat;
    activeTeamIndex = teamIndex;
    currentQuestionIndex = 0;
    renderPhase2Question(); 
}

function renderPhase2Question() {
    isAnswerRevealed = false;
    pendingTransition = null;
    currentPhase = 'p2_q';
    currentScreen = 'p2_q';
    const questionArray = QUESTIONS.phase2[activeCategory];

    if (currentQuestionIndex >= questionArray.length) {
        currentScreen = 'p2_theme_done';
        categoriesDone.push(activeCategory);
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
    
    let html = `
        ${questionMetaHtml(escapeHtml(activeCategory), currentQuestionIndex, questionArray.length, q.pts, `<span class="q-team">Équipe <strong>${escapeHtml(activeTeamName)}</strong></span>`)}
        <div class="question-box">
            <div>${q.q}</div>
            ${answerHtml(q)}
        </div>
        ${revealButtonHtml()}
        <div id="active-team-controls" class="team-controls" style="display: flex;">
            <button class="btn btn-ok btn-lg" onclick="handleActiveTeamAnswer(true)">Bonne réponse</button>
            <button class="btn btn-ko btn-lg" onclick="handleActiveTeamAnswer(false)">Mauvaise réponse · ouvrir le vol</button>
        </div>
    `;
    renderView(html);

    isQuestionActive = false; 
    resetBuzzerBlocks();
    
    currentBuzzedTeam = null;
    buzzQueue = [];
    Object.keys(connections).forEach(teamName => {
        sendToTeam(teamName, { type: 'lock', winner: activeTeamName, hand: true });
    });
}

function handleActiveTeamAnswer(isCorrect) {
    // Ordre en double ou arrivé trop tard : l'équipe active a déjà été jugée
    const controls = document.getElementById('active-team-controls');
    if (currentScreen !== 'p2_q' || !controls || controls.style.display === 'none' || isAnswerRevealed || isQuestionActive || currentBuzzedTeam) return;
    // On cache les boutons de contrôle direct
    controls.style.display = 'none';
    
    // On récupère le vrai NOM de l'équipe active
    let activeTeamName = teams[activeTeamIndex].name;
    
    if (isCorrect) {
        // 1. Ils ont bon : on donne les points (avec le NOM) et on passe à la suite
        addPoints(activeTeamName, getCurrentQuestionPoints());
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
    }
}

function handlePhase2Answer(isCorrect, event, points = 1) {
    if (isCorrect && event) {
        const btn = event.currentTarget;
        btn.classList.add('correct-flash');
        setTimeout(() => {
            addPoints(activeTeamIndex, points);
            currentQuestionIndex++;
            renderPhase2Question();
        }, 400);
    } else {
        currentQuestionIndex++;
        renderPhase2Question();
    }
}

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
        preparePodiumTransition(); // ➔ CORRECTION ICI : On lance le suspense
        return;
    }

    const q = QUESTIONS.phase3[currentQuestionIndex];

    p3FullText = q.q;
    p3CurrentIndex = 0;
    if(p3RevealInterval) {
        clearInterval(p3RevealInterval);
        p3RevealInterval = null;
    }
    
    let charSpans = '';
    let words = p3FullText.split(' ');
    let cIndex = 0;
    
    words.forEach((word, wIndex) => {
        charSpans += `<span class="p3-word">`;
        for (let i = 0; i < word.length; i++) {
            charSpans += `<span class="p3-letter" id="p3-l-${cIndex}">${word[i]}</span>`;
            cIndex++;
        }
        charSpans += `</span>`;
        
        if (wIndex < words.length - 1) {
            charSpans += `<span class="p3-letter" id="p3-l-${cIndex}"> </span>`;
            cIndex++;
        }
    });

    let html = `
        ${questionMetaHtml('Le jeu décisif', currentQuestionIndex, QUESTIONS.phase3.length, q.pts)}
        <div class="question-box">
            <div id="p3-question-text">${charSpans}</div>
            ${answerHtml(q)}
        </div>
        ${revealButtonHtml('revealAnswerPhase3()')}`;
        
    renderView(html);
    // On débloque les buzzers pour la Phase 3
    isQuestionActive = true;
    resetBuzzerBlocks();
    openBuzzers();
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
    for(let i = p3CurrentIndex; i < p3FullText.length; i++) {
        const span = document.getElementById(`p3-l-${i}`);
        if(span) span.classList.add('revealed');
    }
    p3CurrentIndex = p3FullText.length;
    revealAnswer();
}

function handlePhase3Answer(teamIndex, isCorrect, event, points = 1) {
    if (isCorrect && event && teamIndex !== -1) {
        const btn = event.currentTarget;
        btn.classList.add('correct-flash');
        setTimeout(() => {
            addPoints(teamIndex, points);
            currentQuestionIndex++;
            renderPhase3Question();
        }, 400);
    } else {
        currentQuestionIndex++;
        renderPhase3Question();
    }
}

function showPodium() {
    isAnswerRevealed = false;
    pendingTransition = { action: 'exportResults', title: 'Fin de la partie', label: 'Exporter les résultats' };
    currentPhase = 'podium';
    currentScreen = 'podium';

    let allRankedTeams = [...teams].sort((a, b) => b.score - a.score);
    let rank = 1;
    for(let i=0; i<allRankedTeams.length; i++) {
        if(i > 0 && allRankedTeams[i].score < allRankedTeams[i-1].score) {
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

    if(podium2.length > 0) {
        let rank2 = podium2[0].rank;
        html += `
            <div class="podium-step p-2" id="pod-2">
                <span class="podium-rank">${rank2 === 1 ? '1er' : rank2 + 'e'}</span>
                <div class="podium-names">${formatNames(podium2)}</div>
                <span class="podium-points">${ptsLabel(podium2[0].score)}</span>
            </div>`;
    }
    
    if(podium1.length > 0) {
        html += `
            <div class="podium-step p-1" id="pod-1">
                <span class="podium-rank">1er</span>
                <div class="podium-names">${formatNames(podium1)}</div>
                <span class="podium-points">${ptsLabel(podium1[0].score)}</span>
            </div>`;
    }
    
    if(podium3.length > 0) {
        let rank3 = podium3[0].rank;
        html += `
            <div class="podium-step p-3" id="pod-3">
                <span class="podium-rank">${rank3 === 1 ? '1er' : rank3 + 'e'}</span>
                <div class="podium-names">${formatNames(podium3)}</div>
                <span class="podium-points">${ptsLabel(podium3[0].score)}</span>
            </div>`;
    }

    html += `</div>`;

    let podiumTeamsNames = [...podium1, ...podium2, ...podium3].map(t => t.name);
    let listTeams = allRankedTeams.filter(t => !podiumTeamsNames.includes(t.name));

    if(listTeams.length > 0) {
        html += `<div class="leaderboard-list">`;
        listTeams.forEach(t => {
            html += `
                <div class="leaderboard-row">
                    <div class="rank-badge">${t.rank}e</div>
                    <div class="team-name-lb">${t.emoji} ${escapeHtml(t.name)}</div>
                    <div class="team-score-lb">${ptsLabel(t.score)}</div>
                </div>`;
        });
        html += `</div>`;
    }

    html += `
        <div class="export-container">
            <button class="btn btn-secondary" onclick="exportResults()">Exporter les résultats</button>
        </div>
    `;

    renderView(html);

    setTimeout(() => {
        const p1 = document.getElementById('pod-1');
        const p2 = document.getElementById('pod-2');
        const p3 = document.getElementById('pod-3');
        if(p1) p1.style.height = '100%';
        if(p2) p2.style.height = '75%';
        if(p3) p3.style.height = '50%';
    }, 100); 

    setTimeout(() => {
        confetti({
            particleCount: 250,
            spread: 140,
            origin: { y: 0.6 },
            colors: ['#FAF0C9', '#FFDE3B', '#A6A9D1', '#585C89', '#FFFFFF']
        });
    }, 500);
}

function getCurrentQuestionPoints() {
    if (currentPhase === 'p1') return QUESTIONS.phase1[currentQuestionIndex].pts;
    if (currentPhase === 'p2_q') return QUESTIONS.phase2[activeCategory][currentQuestionIndex].pts;
    if (currentPhase === 'p3_q') return QUESTIONS.phase3[currentQuestionIndex].pts;
    return 1;
}

function goToNextQuestion() {
    currentQuestionIndex++;
    if (currentPhase === 'p1') {
        renderGeneralPhase("Qualifications", QUESTIONS.phase1, 'startPhase2Categories');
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
    broadcastToTeams({ type: 'lock', winner: 'Regardez l\'écran' });
}

function resolveBuzz(isCorrect) {
    document.getElementById('buzz-popup').style.display = 'none';
    // Double clic, ou ordre de la télécommande arrivé après coup : rien à valider
    if (!currentBuzzedTeam || !getTeam(currentBuzzedTeam)) { currentBuzzedTeam = null; return; }

    if (isCorrect) {
        // BONNE RÉPONSE 
        addPoints(currentBuzzedTeam, getCurrentQuestionPoints()); 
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
        } else {
            // LOGIQUE PHASES 1 & 3 : FILE D'ATTENTE
            if (buzzQueue.length > 0) {
                processNextInQueue(); 
            } else {
                openBuzzers(); 
                
                // NOUVEAU : On réaffiche le bouton "Révéler" car le jeu reprend !
                const btnReveal = document.getElementById('btn-reveal');
                if (btnReveal) btnReveal.style.display = 'flex';

                if (currentPhase === 'p3_q') {
                    pausePhase3Animation = false; 
                }
            }
        }
    }
}

function handleMasterCommand(data) {
    if (data.action === 'resolve') resolveBuzz(data.isCorrect);
    else if (data.action === 'p2_resolve') handleActiveTeamAnswer(data.isCorrect);
    else if (data.action === 'skip') skipQuestion();
    else if (data.action === 'reveal') {
        if (currentPhase === 'p3_q') revealAnswerPhase3();
        else revealAnswer();
    }
    else if (data.action === 'renderPhase3Question') renderPhase3Question();
    else if (data.action === 'p3_down') simulateSpace(true);
    else if (data.action === 'p3_up') simulateSpace(false);
    else if (data.action === 'selectCategory') selectCategory(data.category, data.teamIndex);
    else if (data.action === 'startGame') startGame();
    else if (data.action === 'showTeamSetup') showTeamSetup();
    else if (data.action === 'goToRules') goToRules();
    else if (data.action === 'startPhase1') startPhase1();
    else if (data.action === 'startPhase2Categories') startPhase2Categories();
    else if (data.action === 'startPhase3') startPhase3();
    else if (data.action === 'showPodium') showPodium(); 
    else if (data.action === 'exportResults') exportResults();
    else if (data.action === 'updateScore') {
        const delta = Number(data.delta);
        if (delta === 1 || delta === -1) addPoints(data.teamName, delta);
    }
    else if (data.action === 'updateSettings') {
        ['p1', 'p2', 'p3'].forEach(k => {
            const n = parseInt(data[k], 10);
            const el = document.getElementById('cfg-' + k);
            if (el && Number.isFinite(n) && n >= 1 && n <= 100) el.value = n;
        });
        saveGameState();
    }
    syncMaster();
}

// Simulation de la barre Espace (Phase 3) depuis la télécommande
function simulateSpace(isDown) {
    if (isDown) {
        if (currentPhase === 'p3_q' && !currentBuzzedTeam) {
            if (!p3RevealInterval && p3CurrentIndex < p3FullText.length) {
                p3RevealInterval = setInterval(() => {
                    if (p3CurrentIndex < p3FullText.length) {
                        const spanLetter = document.getElementById(`p3-l-${p3CurrentIndex}`);
                        if(spanLetter) spanLetter.classList.add('revealed');
                        p3CurrentIndex++;
                    } else {
                        clearInterval(p3RevealInterval);
                        p3RevealInterval = null;
                    }
                }, 60);
            }
        }
    } else {
        if (p3RevealInterval) {
            clearInterval(p3RevealInterval);
            p3RevealInterval = null;
        }
    }
}

function syncMaster() {
    if (masterConns.size > 0) {
        let qText = "En attente..."; let aText = "..."; let descText = "";
        let p2Awaiting = false; let p2Cats = null; let currentChoosingTeam = null; let choosingTeamName = null;

        if (pendingTransition) {
            qText = "Prêt pour la suite ?"; aText = "Action requise";
        } else if (currentPhase === 'p1' && QUESTIONS.phase1[currentQuestionIndex]) {
            qText = QUESTIONS.phase1[currentQuestionIndex].q; aText = QUESTIONS.phase1[currentQuestionIndex].a; descText = QUESTIONS.phase1[currentQuestionIndex].d || "";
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
        } else if (currentPhase === 'p2_q' && activeCategory && QUESTIONS.phase2[activeCategory][currentQuestionIndex]) {
            qText = QUESTIONS.phase2[activeCategory][currentQuestionIndex].q; aText = QUESTIONS.phase2[activeCategory][currentQuestionIndex].a; descText = QUESTIONS.phase2[activeCategory][currentQuestionIndex].d || "";
            if (!isQuestionActive && !currentBuzzedTeam && !isAnswerRevealed) p2Awaiting = true;
        } else if (currentPhase === 'p3_q' && QUESTIONS.phase3[currentQuestionIndex]) {
            qText = QUESTIONS.phase3[currentQuestionIndex].q; aText = QUESTIONS.phase3[currentQuestionIndex].a; descText = QUESTIONS.phase3[currentQuestionIndex].d || "";
        } 

        const msg = {
            type: 'sync', phase: currentPhase, question: qText, answer: aText, answerDescription: descText,
            answerRevealed: isAnswerRevealed, canSkip: isAnswerRevealed, buzzedTeam: currentBuzzedTeam,
            activeTeamName: (currentPhase === 'p2_q' && activeTeamIndex !== -1) ? teams[activeTeamIndex].name : null,
            isQuestionActive: isQuestionActive, p2AwaitingAnswer: p2Awaiting,
            transitionAction: pendingTransition ? pendingTransition.action : null, transitionTitle: pendingTransition ? pendingTransition.title : null, transitionLabel: pendingTransition ? pendingTransition.label : null,
            p2Cats: p2Cats, currentChoosingTeam: currentChoosingTeam, choosingTeamName: choosingTeamName,
            
            teamsList: teams.map(t => ({ name: t.name, score: t.score, emoji: t.emoji, online: !isTeamOffline(t.name) })),
            settings: readSettings()
        };
        masterConns.forEach(c => safeSend(c, msg));
    }
}

function toggleSettings() {
    const popup = document.getElementById('settings-popup');
    popup.style.display = (popup.style.display === 'none' || popup.style.display === '') ? 'flex' : 'none';
}

// 4. On force la synchronisation à chaque changement d'écran
const originalRenderView = renderView;
renderView = function(html) {
    // Le bouton « Question suivante » ne concerne que la question affichée
    const skipBtn = document.getElementById('btn-skip-question');
    if (skipBtn) skipBtn.style.display = 'none';
    originalRenderView(html);
    saveGameState();
    setTimeout(syncMaster, 150); // Léger délai pour s'assurer que les variables sont à jour
};

function skipQuestion() {
    if (!isAnswerRevealed) return; // On ne passe qu'une fois la réponse révélée
    document.getElementById('btn-skip-question').style.display = 'none'; // Cache le bouton
    goToNextQuestion(); // Passe à la question suivante
}

function goToRules() {
    buildGameQuestions(); 
    const btnSettings = document.getElementById('btn-settings-toggle');
    if (btnSettings) btnSettings.style.display = 'none';
    const popupSettings = document.getElementById('settings-popup');
    if (popupSettings) popupSettings.style.display = 'none';

    showRules();
}