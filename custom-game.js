// custom-game.js
// ---------------------------------------------------------------------------
// Jouer un quiz personnalisé (.quiz.zip créé avec l'éditeur) sur l'écran de jeu,
// et « aperçu » d'un quiz en cours d'écriture (ouvert depuis l'éditeur).
//
// Les manches Buzzer classique, À la carte et Texte progressif réutilisent la mécanique
// du quiz de base (index.js). Les manches QCM, Vrai / faux, Estimation et Placer sur
// l'image sont des questions « simultanées » : tout le monde répond sur son téléphone.
//
// Les images ne s'affichent que sur cet écran (adresses locales). Seule l'image allégée
// des questions « épingle » est envoyée aux téléphones.
// ---------------------------------------------------------------------------
'use strict';

// { quiz, blobs: Map(chemin → Blob), urls: Map(chemin → adresse locale), source: 'file'|'preview',
//   roundIndex, simList: [questions de la manche simultanée], log: [{ title, questions }], phoneCache }
let customGame = null;

// Question simultanée en cours :
// { qid, q, round, type, startedAt, durationMs, answers: { équipe: { value, elapsed } }, closed, results, choiceOrder, phoneImg }
let sim = null;

const QF_ = () => window.QuizFormat;
const SIM_TYPES = ['qcm', 'truefalse', 'estimate', 'image'];
const CHOICE_LETTERS_ = ['A', 'B', 'C', 'D'];

function currentRound() {
    return customGame && customGame.roundIndex >= 0 ? customGame.quiz.rounds[customGame.roundIndex] || null : null;
}

function customWords() {
    return customGame && customGame.quiz.meta.playMode === 'solo'
        ? { one: 'joueur', many: 'joueurs', each: 'chaque joueur', Each: 'Chaque joueur' }
        : { one: 'équipe', many: 'équipes', each: 'chaque équipe', Each: 'Chaque équipe' };
}

// Chemin d'image du zip → adresse locale (les questions du quiz de base gardent leur adresse)
function resolveImg(src) {
    if (customGame && customGame.urls.has(src)) return customGame.urls.get(src);
    return src;
}

// ---------------------------------------------------------------------------
// Chargement
// ---------------------------------------------------------------------------
function setCustomQuiz(quiz, images, source) {
    clearCustomQuiz();
    const urls = new Map();
    images.forEach((blob, path) => urls.set(path, URL.createObjectURL(blob)));
    customGame = { quiz, blobs: images, urls, source, roundIndex: -1, simList: [], log: [], phoneCache: new Map() };
}

function clearCustomQuiz() {
    if (customGame) customGame.urls.forEach(u => URL.revokeObjectURL(u));
    customGame = null;
}

function customQuizKey(quiz) {
    return (quiz.meta.title || '') + '|' + (quiz.meta.created || '');
}

// Petite base locale pour retrouver le quiz chargé après un rechargement de la page
const GAME_DB = 'qpa-game';
function gameDb() {
    return new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error('IndexedDB indisponible'));
        const req = indexedDB.open(GAME_DB, 1);
        req.onupgradeneeded = () => req.result.createObjectStore('files');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}
async function gameDbOp(mode, fn) {
    const db = await gameDb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction('files', mode);
        const req = fn(tx.objectStore('files'));
        tx.oncomplete = () => resolve(req && req.result);
        tx.onerror = () => reject(tx.error);
    });
}

// Bouton « Charger un quiz » de l'accueil
function pickCustomQuizFile() {
    const input = document.getElementById('quiz-file-input');
    if (!input) return;
    input.value = '';
    input.click();
}

async function onCustomQuizFile(input) {
    const file = input.files && input.files[0];
    if (!file) return;
    try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const { quiz, images } = await QF_().readQuizZip(bytes);
        const errors = QF_().validateQuiz(quiz, p => images.has(p)).filter(i => i.level === 'error');
        if (!quiz.rounds.length) throw new Error('Ce quiz ne contient aucune manche.');
        setCustomQuiz(quiz, images, 'file');
        try { await gameDbOp('readwrite', s => s.put({ bytes, name: file.name }, 'quiz')); } catch (e) { /* pas de reprise possible, tant pis */ }
        showHome();
        if (errors.length) showToast(`Quiz chargé, mais ${errors.length} erreur(s) : vérifiez-le dans l'éditeur.`);
        else showToast(`Quiz chargé : ${quiz.meta.title || file.name}`);
    } catch (err) {
        alert("Impossible de charger ce quiz : " + (err.message || err));
    }
}

async function unloadCustomQuiz() {
    clearCustomQuiz();
    try { await gameDbOp('readwrite', s => s.delete('quiz')); } catch (e) { }
    showHome();
}

// Au démarrage : quiz chargé lors d'une visite précédente
async function restoreCustomQuizFromDb() {
    try {
        const saved = await gameDbOp('readonly', s => s.get('quiz'));
        if (!saved || !saved.bytes) return false;
        const { quiz, images } = await QF_().readQuizZip(saved.bytes);
        setCustomQuiz(quiz, images, 'file');
        return true;
    } catch (e) {
        return false;
    }
}

// Aperçu depuis l'éditeur : on lit directement le brouillon de l'éditeur (même navigateur)
function readEditorDraft() {
    return new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error('IndexedDB indisponible'));
        const req = indexedDB.open('qpa-editor', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('drafts');
        req.onsuccess = () => {
            const db = req.result;
            const get = db.transaction('drafts').objectStore('drafts').get('current');
            get.onsuccess = () => resolve(get.result || null);
            get.onerror = () => reject(get.error);
        };
        req.onerror = () => reject(req.error);
    });
}

async function startPreviewFromEditor(roundId) {
    let draft = null;
    try { draft = await readEditorDraft(); } catch (e) { }
    if (!draft || !draft.quiz) {
        renderView(transitionHtml('Aperçu', 'Aucun quiz à prévisualiser', '', '', "Ouvrez l'aperçu depuis l'éditeur de quiz (bouton « Tester »)."));
        return;
    }
    const quiz = QF_().normalizeQuiz(draft.quiz);
    if (!quiz.rounds.length) {
        renderView(transitionHtml('Aperçu', 'Le quiz est vide', '', '', "Ajoutez au moins une manche dans l'éditeur."));
        return;
    }
    const images = new Map((draft.images || []).map(i => [i.path, i.blob]));
    setCustomQuiz(quiz, images, 'preview');
    document.title = 'Aperçu · ' + (quiz.meta.title || 'Quiz');
    startPractice();
    const errors = QF_().validateQuiz(quiz, p => images.has(p)).filter(i => i.level === 'error');
    if (errors.length) showToast(`Attention : ${errors.length} erreur(s) dans le quiz, certaines questions peuvent mal s'afficher.`);
    const index = roundId ? quiz.rounds.findIndex(r => r.id === roundId) : -1;
    if (index >= 0) {
        // Aperçu d'une seule manche : on saute les règles
        QUESTIONS = { phase1: [], phase2: {}, phase3: [] };
        ['btn-settings-toggle', 'settings-popup'].forEach(id => { const el = document.getElementById(id); if (el) el.style.display = 'none'; });
        startCustomRound(index);
    }
}

// ---------------------------------------------------------------------------
// Accueil, règles
// ---------------------------------------------------------------------------
function customHomeHtml() {
    if (!customGame || customGame.source !== 'file') {
        return `<button class="btn btn-ghost" onclick="pickCustomQuizFile()">Jouer un quiz personnalisé (.zip)</button>`;
    }
    const quiz = customGame.quiz;
    const n = QF_().countQuestions(quiz);
    return `
        <div class="custom-quiz-box">
            <span class="eyebrow">Quiz personnalisé</span>
            <strong>${escapeHtml(quiz.meta.title || 'Sans titre')}</strong>
            <span>${quiz.rounds.length} manche${quiz.rounds.length > 1 ? 's' : ''} · ${n} question${n > 1 ? 's' : ''}${quiz.meta.author ? ' · ' + escapeHtml(quiz.meta.author) : ''}</span>
            <span class="custom-quiz-actions">
                <button class="btn btn-ghost" onclick="pickCustomQuizFile()">Changer</button>
                <button class="btn btn-ghost" onclick="unloadCustomQuiz()">Revenir au quiz de base</button>
            </span>
        </div>`;
}

// Nombre de questions jouées dans une manche (estimation pour les règles)
function roundPlayedLabel(r) {
    if (r.themes) {
        const per = computeP2PerTheme(teams.length, r);
        return `${r.themes.length} thème${r.themes.length > 1 ? 's' : ''}, ${per} question${per > 1 ? 's' : ''} par thème`;
    }
    const n = QF_().playedCount(r);
    return `${n} question${n > 1 ? 's' : ''}`;
}

function roundHowTo(r) {
    const w = customWords();
    switch (r.type) {
        case 'buzzer': return `Le premier qui buzze répond.`;
        case 'carte': return `Chaque ${w.one} choisit un thème à son tour${r.settings.steal ? ' ; en cas d\'erreur, les autres peuvent voler les points' : ''}.`;
        case 'progressive': return 'Le texte apparaît petit à petit : buzzez dès que vous avez trouvé.';
        case 'qcm': return `${w.Each} choisit une proposition sur son téléphone${r.settings.speedBonus ? ', et plus on répond vite, plus on gagne' : ''}.`;
        case 'truefalse': return `${w.Each} répond vrai ou faux sur son téléphone${r.settings.speedBonus ? ', et plus on répond vite, plus on gagne' : ''}.`;
        case 'estimate': return `${w.Each} donne une valeur sur son téléphone : le plus proche gagne.`;
        case 'image': return `${w.Each} place sa réponse sur l'image depuis son téléphone : le plus proche gagne.`;
    }
    return '';
}

function customRulesHtml() {
    const quiz = customGame.quiz;
    const settings = readSettings();
    const hasBuzzer = quiz.rounds.some(r => QF_().TYPES[r.type].buzzer);
    const cards = quiz.rounds.map((r, i) => `
        <article class="rule-card">
            <span class="rule-num">${i + 1}</span>
            <h3>${escapeHtml(r.title || QF_().TYPES[r.type].label)}</h3>
            <ul>
                <li><strong>${roundPlayedLabel(r)}</strong> · ${QF_().TYPES[r.type].label}</li>
                <li>${roundHowTo(r)}</li>
            </ul>
        </article>`).join('');
    return `
        <div class="screen-head">
            <span class="eyebrow">${escapeHtml(quiz.meta.author ? 'Un quiz de ' + quiz.meta.author : 'Avant de commencer')}</span>
            <h1>${escapeHtml(quiz.meta.title || 'Règles du jeu')}</h1>
        </div>
        ${quiz.meta.cover && customGame.urls.has(quiz.meta.cover) ? `<img class="custom-cover" src="${customGame.urls.get(quiz.meta.cover)}" alt="">` : ''}
        ${quiz.meta.description ? `<p class="rules-intro">${QF_().formatText(quiz.meta.description)}</p>` : ''}
        ${hasBuzzer ? `<p class="rules-intro"><span>Manches à buzzer : une seule tentative par ${customWords().one} et par question${settings.timer ? `, ${settings.timer} secondes pour buzzer` : ''}, puis <b>${settings.answerTime} secondes</b> pour répondre.</span></p>` : ''}
        <div class="rules-grid rules-custom ${quiz.rounds.length > 6 ? 'rules-many' : ''}">${cards}</div>
        <div class="screen-actions">
            <button class="btn btn-primary btn-lg" onclick="startPhase1()">Lancer la partie</button>
        </div>`;
}

// ---------------------------------------------------------------------------
// Déroulé des manches
// ---------------------------------------------------------------------------
// Question au format du quiz de base (texte déjà mis en forme, points)
function toLegacy(q, round) {
    const QF = QF_();
    const plain = QF.TYPES[round.type].plainText;
    return {
        id: q.id,
        q: plain ? QF.plainText(q.q) : QF.formatText(q.q),   // Texte progressif : texte brut, échappé lettre par lettre
        a: escapeHtml(q.a),
        d: QF.formatText(q.d),
        pts: QF.questionPoints(q),
        img: q.img || null,
        imgAnswer: q.imgAnswer || null
    };
}

function startCustomRound(index) {
    if (!customGame) return;
    const rounds = customGame.quiz.rounds;
    if (index >= rounds.length) { preparePodiumTransition(); return; }
    customGame.roundIndex = index;
    const r = rounds[index];
    currentScreen = 'c_intro';
    currentPhase = 'c_intro';
    isAnswerRevealed = false;
    isQuestionActive = false;
    currentBuzzedTeam = null;
    sim = null;
    pendingTransition = { action: 'beginCustomRound', title: r.title || 'Manche ' + (index + 1), label: 'Commencer la manche' };
    renderView(transitionHtml(
        `Manche ${index + 1} / ${rounds.length} · ${QF_().TYPES[r.type].label}`,
        escapeHtml(r.title || QF_().TYPES[r.type].label),
        'Commencer', 'beginCustomRound()',
        (r.intro ? QF_().formatText(r.intro) + '<br>' : '') + `<span class="round-howto">${roundHowTo(r)}</span>`));
    broadcastToTeams({ type: 'lock', winner: 'Nouvelle manche !' });
    notifyPhonesScores();
}

function beginCustomRound() {
    if (!customGame || currentScreen !== 'c_intro') return;
    const r = currentRound();
    const QF = QF_();
    if (!QUESTIONS) QUESTIONS = { phase1: [], phase2: {}, phase3: [] };
    currentQuestionIndex = 0;
    isAnswerRevealed = false;
    pendingTransition = null;

    if (r.type === 'buzzer') {
        QUESTIONS.phase1 = QF.orderQuestions(r.questions, r).map(q => toLegacy(q, r));
        customGame.log.push({ title: r.title, questions: QUESTIONS.phase1 });
        renderGeneralPhase(customRoundTitle(''), QUESTIONS.phase1, 'nextCustomRound');
    } else if (r.type === 'carte') {
        QUESTIONS.phase2 = {};
        r.themes.forEach(t => { if (t.questions.length) QUESTIONS.phase2[t.name] = QF.orderQuestions(t.questions, r).map(q => toLegacy(q, r)); });
        phase2Order = []; phase2Turn = 0; categoriesDone = []; p2PerTheme = 0; p2Played = []; tiebreak = null;
        themesReopened = false; reopenedTurn = -1; themeChoice = null;
        phase2OrderMode = r.settings.order || 'lowestFirst';
        startPhase2Categories();
    } else if (r.type === 'progressive') {
        QUESTIONS.phase3 = QF.orderQuestions(r.questions, r).map(q => toLegacy(q, r));
        customGame.log.push({ title: r.title, questions: QUESTIONS.phase3 });
        renderPhase3Question();
    } else {
        customGame.simList = QF.orderQuestions(r.questions, r);
        customGame.log.push({ title: r.title, sim: true, type: r.type, questions: customGame.simList });
        renderSimQuestion();
    }
    notifyPhonesScores();
}

// Fin d'une manche : écran de transition vers la suivante (ou la fin du jeu)
function roundEndScreen(lead) {
    const rounds = customGame.quiz.rounds;
    const r = currentRound();
    const last = customGame.roundIndex >= rounds.length - 1;
    if (r && r.type === 'carte') customGame.log.push({ title: r.title, themes: p2Played.slice() });
    currentScreen = 'c_end';
    currentPhase = 'c_end';
    isAnswerRevealed = false;
    isQuestionActive = false;
    sim = null;
    const label = last ? 'Fin du jeu' : 'Manche suivante';
    pendingTransition = { action: 'nextCustomRound', title: 'Manche terminée', label };
    const next = rounds[customGame.roundIndex + 1];
    renderView(transitionHtml('Manche terminée', escapeHtml(r ? r.title : ''), label, 'nextCustomRound()',
        lead || (last ? "C'était la dernière manche !" : `Prochaine manche : <strong>${escapeHtml(next.title || QF_().TYPES[next.type].label)}</strong>`)));
    lockAllBuzzers();
}

function nextCustomRound() {
    if (!customGame || currentScreen !== 'c_end') return;
    startCustomRound(customGame.roundIndex + 1);
}

// Titre affiché pendant une manche de type buzzer / progressif
function customRoundTitle(fallback) {
    const r = currentRound();
    return r ? escapeHtml(r.title || QF_().TYPES[r.type].label) : fallback;
}

// À la carte : thèmes complets de la manche (pour rouvrir les thèmes)
function customThemeBank(cat) {
    const r = currentRound();
    const theme = r && r.themes ? r.themes.find(t => t.name === cat) : null;
    return theme ? theme.questions.map(q => toLegacy(q, r)) : [];
}

// Départage : questions des manches à buzzer pas encore posées
function customTiebreakPool(used) {
    const pool = [];
    QF_().forEachQuestion(customGame.quiz, (q, r) => { if (QF_().TYPES[r.type].buzzer) pool.push(toLegacy(q, r)); });
    return pool.filter(q => !used.has(q.q));
}

function customStealAllowed() {
    const r = currentRound();
    return !r || r.type !== 'carte' || r.settings.steal !== false;
}

// ---------------------------------------------------------------------------
// Questions simultanées : QCM, vrai / faux, estimation, placer sur l'image
// ---------------------------------------------------------------------------
function renderSimQuestion() {
    const r = currentRound();
    if (!r) return;
    currentPhase = 'sim';
    currentScreen = 'sim_q';
    isAnswerRevealed = false;
    pendingTransition = null;
    currentBuzzedTeam = null;
    const list = customGame.simList;
    if (currentQuestionIndex >= list.length) { roundEndScreen(); return; }

    const q = list[currentQuestionIndex];
    const duration = q.duration || r.settings.duration || 20;
    sim = {
        qid: q.id, q, round: r, type: r.type,
        startedAt: performance.now(), durationMs: duration * 1000,
        answers: {}, closed: false, results: null,
        choiceOrder: r.type === 'qcm' ? QF_().choiceOrder(q, r) : null,
        phoneImg: null
    };
    renderView(simScreenHtml());
    isQuestionActive = true;
    startQuestionTimer(duration);
    const current = sim;
    prepareSimPhoneImage(current).then(() => {
        if (sim !== current) return;
        Object.keys(connections).forEach(sendStateTo);
    });
    if (practiceMode) schedulePracticeAnswers(current);
    syncMaster();
}

const SIM_LABELS = { qcm: 'QCM', truefalse: 'Vrai ou faux', estimate: 'Estimation', image: "Placer sur l'image" };

function simScreenHtml() {
    const { q, round, type } = sim;
    const QF = QF_();
    return `
        ${questionMetaHtml(customRoundTitle(''), currentQuestionIndex, customGame.simList.length, QF.questionPoints(q), `<span class="q-team">${SIM_LABELS[type]}</span>`)}
        ${timerHtml()}
        <div class="question-box sim-box">
            ${type !== 'image' ? imageHtml(q.img) : ''}
            <div>${QF.formatText(q.q)}</div>
            <div id="sim-stage" class="sim-stage">${simStageHtml(false)}</div>
            <div class="answer-box" id="answer"></div>
        </div>
        <div id="sim-status" class="sim-status">${simStatusHtml()}</div>
        ${revealButtonHtml('revealSim()')}`;
}

function teamLabel(name) {
    const t = getTeam(name);
    return (t ? t.emoji + ' ' : '') + escapeHtml(name);
}

function cellName(i, cols) { return String.fromCharCode(65 + (i % cols)) + (Math.floor(i / cols) + 1); }

// Libellé lisible de la réponse d'une équipe
function simValueLabel(value) {
    const q = sim.q;
    switch (sim.type) {
        case 'qcm': {
            const pos = sim.choiceOrder.indexOf(value);
            return pos >= 0 ? CHOICE_LETTERS_[pos] + ' · ' + q.choices[value].text : '?';
        }
        case 'truefalse': return value ? 'Vrai' : 'Faux';
        case 'estimate': return QF_().formatNumber(value) + (q.unit ? ' ' + q.unit : '');
        case 'image': return q.variant === 'grid' ? 'Case ' + cellName(value, q.grid.cols) : 'Épingle placée';
    }
    return '';
}

function simAnswerText() {
    const q = sim.q;
    if (sim.type === 'image') {
        if (q.variant === 'grid') return (q.grid.cells.length > 1 ? 'Cases ' : 'Case ') + q.grid.cells.map(i => cellName(i, q.grid.cols)).join(', ') + (q.a ? ' · ' + q.a : '');
        return q.a || '';   // L'épingle sur l'image suffit
    }
    return QF_().answerText(q, sim.type);
}

function simStageHtml(reveal) {
    const q = sim.q;
    const results = sim.results || {};
    const answersFor = pred => Object.keys(sim.answers).filter(t => pred(sim.answers[t].value));

    if (sim.type === 'qcm' || sim.type === 'truefalse') {
        const options = sim.type === 'qcm'
            ? sim.choiceOrder.map((ci, pos) => ({ key: ci, letter: CHOICE_LETTERS_[pos], text: q.choices[ci].text, correct: q.choices[ci].correct, color: pos }))
            : [{ key: true, letter: '', text: 'Vrai', correct: q.answer === true, color: 2 }, { key: false, letter: '', text: 'Faux', correct: q.answer === false, color: 3 }];
        return `<div class="sim-choices ${sim.type}">${options.map(o => {
            const who = reveal ? answersFor(v => v === o.key) : [];
            return `
                <div class="sim-choice c${o.color} ${reveal ? (o.correct ? 'right' : 'wrong') : ''}">
                    ${o.letter ? `<span class="sim-letter">${o.letter}</span>` : ''}
                    <span class="sim-choice-text">${escapeHtml(o.text)}</span>
                    ${reveal ? `<span class="sim-count">${who.length}</span>` : ''}
                </div>`;
        }).join('')}</div>`;
    }

    if (sim.type === 'estimate') {
        if (!reveal) return `<p class="sim-hint">${customWords().Each} donne sa réponse${q.unit ? ' en <b>' + escapeHtml(q.unit) + '</b>' : ''} sur son téléphone.</p>`;
        const rows = Object.keys(sim.answers)
            .map(t => ({ t, v: sim.answers[t].value, d: Math.abs(sim.answers[t].value - q.value) }))
            .sort((a, b) => a.d - b.d)
            .map(e => `<li class="${results[e.t] && results[e.t].points > 0 ? 'win' : ''}"><span>${teamLabel(e.t)}</span><b>${escapeHtml(simValueLabel(e.v))}</b>${results[e.t] && results[e.t].points > 0 ? `<em>+${results[e.t].points}</em>` : ''}</li>`);
        return rows.length ? `<ol class="sim-ranking">${rows.join('')}</ol>` : '<p class="sim-hint">Aucune réponse.</p>';
    }

    if (sim.type === 'image') {
        if (!q.img) return '';
        let overlay = '';
        if (q.variant === 'grid') {
            const g = q.grid;
            const cells = [];
            for (let i = 0; i < g.rows * g.cols; i++) {
                const who = reveal ? answersFor(v => v === i) : [];
                const on = reveal && g.cells.includes(i);
                cells.push(`<span class="cell ${on ? 'on' : ''}"><i>${cellName(i, g.cols)}</i>${who.map(t => `<b title="${escapeHtml(t)}">${getTeam(t) ? getTeam(t).emoji : '•'}</b>`).join('')}</span>`);
            }
            overlay = `<div class="grid-overlay" style="grid-template-columns: repeat(${g.cols}, 1fr); grid-template-rows: repeat(${g.rows}, 1fr);">${cells.join('')}</div>`;
        } else if (reveal && q.pin.x != null) {
            const p = q.pin;
            const pos = `left:${p.x * 100}%;top:${p.y * 100}%`;
            const outer = q.scoring.mode === 'gradient'
                ? `<span class="pin-outer" style="${pos};width:${p.outer * 200}%;--inner:${Math.min(100, (p.radius / p.outer) * 100)}%"></span>` : '';
            const marks = Object.keys(sim.answers).map(t => {
                const v = sim.answers[t].value;
                const r = results[t];
                return `<span class="team-pin ${r && r.points > 0 ? 'win' : ''}" style="left:${v.x * 100}%;top:${v.y * 100}%" title="${escapeHtml(t)}">${getTeam(t) ? getTeam(t).emoji : '•'}</span>`;
            }).join('');
            overlay = `<div class="pin-overlay">${outer}<span class="pin-zone" style="${pos};width:${p.radius * 200}%"></span><span class="pin-mark" style="${pos}"></span>${marks}</div>`;
        }
        return `<div class="board"><img src="${resolveImg(q.img)}" alt="">${overlay}</div>`;
    }
    return '';
}

function simStatusHtml() {
    if (!sim) return '';
    const answered = Object.keys(sim.answers).length;
    const chips = teams.map(t => {
        const res = sim.results ? sim.results[t.name] : null;
        const has = !!sim.answers[t.name];
        const pts = res && res.points > 0 ? `<b>+${res.points}</b>` : (sim.results ? (has ? '<b class="ko">0</b>' : '<b class="ko">—</b>') : '');
        return `<span class="sim-chip ${has ? 'answered' : ''} ${res && res.points > 0 ? 'win' : ''}">${t.emoji} ${escapeHtml(t.name)}${pts}</span>`;
    }).join('');
    const head = sim.results ? 'Résultats' : (sim.closed ? 'Réponses closes' : `${answered} / ${teams.length} ${answered > 1 ? 'ont' : 'a'} répondu`);
    return `<span class="eyebrow">${head}</span><div class="sim-chips">${chips}</div>`;
}

function updateSimStatus() {
    const el = document.getElementById('sim-status');
    if (el) el.innerHTML = simStatusHtml();
}

// Réponse reçue d'un téléphone (ou d'une équipe fictive en entraînement)
function onSimAnswer(teamName, data) {
    const team = getTeam(teamName);
    if (!sim || sim.closed || sim.results || !team || !data || data.qid !== sim.qid || sim.answers[teamName]) {
        if (team) sendStateTo(teamName);
        return;
    }
    const value = checkSimValue(data.value);
    if (value === undefined) { sendStateTo(teamName); return; }
    // Le délai réseau n'est pas compté dans le temps de réponse
    const lag = typeof oneWayMs === 'function' && teamNet[teamName] ? oneWayMs(teamName) : 0;
    sim.answers[teamName] = { value, elapsed: Math.max(0, performance.now() - lag - sim.startedAt) };
    sendStateTo(teamName);
    updateSimStatus();
    syncMaster();
    // Tout le monde a répondu (équipes avec un téléphone, ou équipes fictives) : on clôt
    const players = practiceMode ? teams : teams.filter(t => isTeamOnline(t.name));
    if (players.length && players.every(t => sim.answers[t.name])) closeSimAnswers();
}

function checkSimValue(v) {
    const q = sim.q;
    switch (sim.type) {
        case 'qcm': return Number.isInteger(v) && sim.choiceOrder.includes(v) ? v : undefined;
        case 'truefalse': return typeof v === 'boolean' ? v : undefined;
        case 'estimate': {
            const n = typeof v === 'number' ? v : Number(String(v).replace(/\s/g, '').replace(',', '.'));
            return Number.isFinite(n) && Math.abs(n) < 1e15 ? n : undefined;
        }
        case 'image':
            if (q.variant === 'grid') return Number.isInteger(v) && v >= 0 && v < q.grid.rows * q.grid.cols ? v : undefined;
            if (v && Number.isFinite(v.x) && Number.isFinite(v.y) && v.x >= 0 && v.x <= 1 && v.y >= 0 && v.y <= 1) return { x: v.x, y: v.y };
            return undefined;
    }
    return undefined;
}

// Fin du temps, ou tout le monde a répondu
function closeSimAnswers() {
    if (!sim || sim.closed) return;
    sim.closed = true;
    isQuestionActive = false;
    if (qTimer.running) stopQuestionTimer();
    updateSimStatus();
    Object.keys(connections).forEach(sendStateTo);
    syncMaster();
}

function computeSimResults() {
    const QF = QF_();
    const q = sim.q;
    const P = QF.questionPoints(q);
    const res = {};
    const entries = Object.entries(sim.answers);
    // Bonus de rapidité : de 100 % (réponse immédiate) à 50 % (dernière seconde) des points
    const timed = elapsed => sim.round.settings.speedBonus
        ? Math.max(1, Math.round(P * (1 - Math.min(1, elapsed / sim.durationMs) / 2)))
        : P;
    const closestWins = dists => {
        const min = Math.min(...dists.map(d => d[1]));
        dists.forEach(([t, d]) => { const ok = d <= min + 1e-9; res[t] = { correct: ok, points: ok ? P : 0 }; });
    };

    if (sim.type === 'qcm') {
        entries.forEach(([t, a]) => { const ok = !!(q.choices[a.value] && q.choices[a.value].correct); res[t] = { correct: ok, points: ok ? timed(a.elapsed) : 0 }; });
    } else if (sim.type === 'truefalse') {
        entries.forEach(([t, a]) => { const ok = a.value === q.answer; res[t] = { correct: ok, points: ok ? timed(a.elapsed) : 0 }; });
    } else if (sim.type === 'estimate') {
        const dists = entries.map(([t, a]) => [t, Math.abs(a.value - q.value)]);
        if (q.scoring.mode === 'zone') {
            const tol = q.scoring.toleranceType === 'pct' ? Math.abs(q.value) * q.scoring.tolerance / 100 : q.scoring.tolerance;
            dists.forEach(([t, d]) => { const ok = d <= tol + 1e-9; res[t] = { correct: ok, points: ok ? P : 0 }; });
        } else if (dists.length) closestWins(dists);
    } else if (sim.type === 'image') {
        if (q.variant === 'grid') {
            entries.forEach(([t, a]) => { const ok = q.grid.cells.includes(a.value); res[t] = { correct: ok, points: ok ? P : 0 }; });
        } else if (q.scoring.mode === 'closest') {
            const dists = entries.map(([t, a]) => [t, QF.pinScore(q, a.value).distance]);
            if (dists.length) closestWins(dists);
        } else {
            entries.forEach(([t, a]) => { const s = QF.pinScore(q, a.value); res[t] = { correct: s.points > 0, points: s.points }; });
        }
    }
    return res;
}

// Révéler : clôt les réponses, calcule et donne les points, montre la bonne réponse
function revealSim() {
    if (!sim || sim.results || currentScreen !== 'sim_q') return;
    if (!sim.closed) closeSimAnswers();
    sim.results = computeSimResults();
    Object.entries(sim.results).forEach(([t, r]) => { if (r.points) addPoints(t, r.points); });

    const stage = document.getElementById('sim-stage');
    if (stage) stage.innerHTML = simStageHtml(true);
    const box = document.getElementById('answer');
    if (box) {
        const q = sim.q;
        box.innerHTML = `
            ${simAnswerText() ? `<div class="answer-main">${escapeHtml(simAnswerText())}</div>` : ''}
            ${imageHtml(q.imgAnswer, 'a-img')}
            ${q.d ? `<div class="answer-desc">${QF_().formatText(q.d)}</div>` : ''}`;
    }
    updateSimStatus();
    revealAnswer();
    Object.keys(connections).forEach(sendStateTo);
    notifyPhonesScores();
}

// État du téléphone pendant une question simultanée (appelé par stateMessageFor)
function simMessageFor(teamName) {
    if (currentPhase !== 'sim' || !sim) return null;
    const q = sim.q;
    const mine = sim.answers[teamName];
    if (sim.results) {
        const r = sim.results[teamName];
        return {
            type: 'ask_result', qid: sim.qid,
            answered: !!mine, mine: mine ? simValueLabel(mine.value) : null,
            correct: !!(r && r.correct), points: r ? r.points : 0,
            answer: simAnswerText()
        };
    }
    const msg = {
        type: 'ask', qid: sim.qid, kind: sim.type,
        question: QF_().plainText(q.q).slice(0, 280),
        closed: sim.closed,
        answered: mine ? simValueLabel(mine.value) : null
    };
    if (sim.type === 'qcm') msg.choices = sim.choiceOrder.map((ci, pos) => ({ i: ci, letter: CHOICE_LETTERS_[pos], text: q.choices[ci].text }));
    if (sim.type === 'estimate') msg.unit = q.unit;
    if (sim.type === 'image') {
        msg.variant = q.variant;
        if (q.variant === 'grid') msg.grid = { rows: q.grid.rows, cols: q.grid.cols };
        else msg.img = sim.phoneImg;   // null tant que l'image allégée n'est pas prête
    }
    return msg;
}

function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

// Image allégée envoyée aux téléphones (variante épingle) : celle du zip, sinon calculée ici
async function prepareSimPhoneImage(s) {
    const q = s.q;
    if (s.type !== 'image' || q.variant !== 'pin' || !q.img) return;
    const key = q.id + '|' + q.pin.quality;
    try {
        if (!customGame.phoneCache.has(key)) {
            let blob = q.phoneImg ? customGame.blobs.get(q.phoneImg) : null;
            if (!blob) {
                const src = customGame.blobs.get(q.img);
                if (!src) return;
                blob = (await QF_().makePhoneImage(src, q.pin.quality)).blob;
            }
            customGame.phoneCache.set(key, await blobToDataUrl(blob));
        }
        s.phoneImg = customGame.phoneCache.get(key);
    } catch (e) {
        console.warn('Image téléphone impossible', e);
    }
}

// Entraînement / aperçu : les équipes fictives répondent au hasard
function schedulePracticeAnswers(s) {
    teams.forEach(t => {
        const delay = 700 + Math.random() * Math.min(s.durationMs * 0.6, 7000);
        setTimeout(() => {
            if (sim !== s || s.closed) return;
            onSimAnswer(t.name, { qid: s.qid, value: randomSimAnswer(s) });
        }, delay);
    });
}

function randomSimAnswer(s) {
    const q = s.q;
    const near = (c, spread) => Math.min(1, Math.max(0, c + (Math.random() - 0.5) * spread));
    switch (s.type) {
        case 'qcm': return s.choiceOrder[Math.floor(Math.random() * s.choiceOrder.length)];
        case 'truefalse': return Math.random() < 0.5;
        case 'estimate': {
            const v = Number.isFinite(q.value) ? q.value : 100;
            return Math.round(v * (0.5 + Math.random()) * 100) / 100;
        }
        case 'image':
            if (q.variant === 'grid') return Math.floor(Math.random() * q.grid.rows * q.grid.cols);
            return { x: near(q.pin.x != null ? q.pin.x : 0.5, 0.5), y: near(q.pin.y != null ? q.pin.y : 0.5, 0.5) };
    }
    return null;
}

// Question en cours pour la télécommande
function simMasterInfo() {
    if (!sim) return null;
    const answered = Object.keys(sim.answers).length;
    return {
        q: QF_().formatText(sim.q.q),
        a: escapeHtml(simAnswerText()) + (sim.results ? '' : ` <small>(${answered} / ${teams.length} réponse${answered > 1 ? 's' : ''}${sim.closed ? ', closes' : ''})</small>`),
        d: QF_().formatText(sim.q.d)
    };
}

// ---------------------------------------------------------------------------
// Export des résultats d'un quiz personnalisé
// ---------------------------------------------------------------------------
function customExportText() {
    const QF = QF_();
    const strip = html => { const d = document.createElement('div'); d.innerHTML = html || ''; return d.textContent; };
    let out = `Quiz : ${customGame.quiz.meta.title || 'sans titre'}\n\n`;
    customGame.log.forEach(entry => {
        out += `--- ${entry.title || 'Manche'} ---\n`;
        if (entry.themes) {
            entry.themes.forEach(p => {
                out += `\n[ Thème : ${p.cat} · ${p.team} ]\n`;
                p.questions.forEach((q, i) => { out += `Q${i + 1} (${q.pts} pts): ${strip(q.q)}\nR: ${strip(q.a)}\n\n`; });
            });
        } else {
            entry.questions.forEach((q, i) => {
                if (entry.sim) {
                    out += `Q${i + 1} (${QF.questionPoints(q)} pts): ${QF.plainText(q.q)}\nR: ${QF.answerText(q, entry.type) || q.a || ''}\n\n`;
                } else {
                    out += `Q${i + 1} (${q.pts} pts): ${strip(q.q)}\nR: ${strip(q.a)}\n\n`;
                }
            });
        }
        out += '\n';
    });
    return out;
}
