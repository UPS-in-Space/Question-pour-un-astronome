// js/custom-game.js
// ---------------------------------------------------------------------------
// Jouer un quiz personnalisé (.quiz.zip créé avec l'éditeur) sur l'écran de jeu,
// et « aperçu » d'un quiz en cours d'écriture (ouvert depuis l'éditeur).
//
// Les manches Buzzer classique, À la carte et Texte progressif réutilisent la mécanique
// du quiz de base (js/index.js). Les manches QCM, Vrai / faux, Estimation et Placer sur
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
const SIM_TYPES = ['qcm', 'truefalse', 'estimate', 'image', 'sky', 'skyid', 'trace', 'geo', 'order', 'match', 'sort', 'text', 'intrus', 'timeline', 'rafale'];
// Types joués avec le moteur d'un autre : l'intrus est un QCM, la ligne du temps une estimation (sim.kind garde le vrai type)
// « Quelle est cette étoile ? » : QCM ou réponse libre selon la question (simEngineOf)
const SIM_ENGINE = { intrus: 'qcm', timeline: 'estimate', geo: 'image' };
function simEngineOf(type, q) {
    if (type === 'skyid') return q && q.answerMode === 'text' ? 'text' : 'qcm';
    return SIM_ENGINE[type] || type;
}

// Géolocalisation : jouée comme « placer une épingle » sur la carte ; la photo ou la vidéo à situer
// reste affichée sur l'écran (clueImg, media)
function geoSimQuestion(q) {
    const map = typeof geoMapOf === 'function' ? geoMapOf(q) : { src: null, places: [] };
    return Object.assign({}, q, {
        variant: 'pin', img: map.src, clueImg: q.img || null, mapBuiltin: !map.custom,
        mapPlaces: map.places || [], grid: { rows: 1, cols: 1, cells: [], phone: false }
    });
}
const CHOICE_LETTERS_ = ['A', 'B', 'C', 'D'];

// Manche en cours. Dans une manche mixte, c'est le « segment » en cours : une suite de questions
// consécutives du même type, jouée comme une manche de ce type (voir beginCustomRound).
function currentRound() {
    if (!customGame || customGame.roundIndex < 0) return null;
    const seg = customGame.segments && customGame.segments[customGame.segIndex];
    return seg || customGame.quiz.rounds[customGame.roundIndex] || null;
}

// Barème en pourcentage : coefficient des points de la manche (1 sinon). Calculé une fois par partie, avec le
// nombre d'équipes au premier besoin (À la carte en dépend) ; une manche mixte garde celui de la manche entière.
function roundCoef(r = currentRound()) {
    if (!customGame || !r) return 1;
    const quiz = customGame.quiz;
    if (!quiz.scoring || quiz.scoring.mode !== 'percent') return 1;
    if (!customGame.coefs) {
        customGame.coefs = {};
        QF_().scoringPlan(quiz, Math.max(1, teams.length)).rows.forEach(x => { customGame.coefs[x.id] = x.coef; });
    }
    const c = customGame.coefs[r.mixedFrom || r.id];
    return c == null ? 1 : c;
}

// Valeur d'une question pendant la partie : ses points (10, 20, 30 ou libres) × coefficient de la manche
function gamePoints(q, r) {
    return QF_().scaledPoints(QF_().questionPoints(q), roundCoef(r));
}

// Valeur fixe (pénalité « −10 points ») à l'échelle de la manche en cours
function gameFixedPoints(n) {
    if (customGame) return QF_().scaledPoints(n, roundCoef());
    return typeof baseCoef === 'function' ? QF_().scaledPoints(n, baseCoef()) : n;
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
    await loadCustomQuizBytes(new Uint8Array(await file.arrayBuffer()), file.name);
}

// Charge un quiz (.zip) : fichier choisi, ou quiz partagé sur le serveur
async function loadCustomQuizBytes(bytes, name) {
    const file = { name };
    try {
        const { quiz, images } = await QF_().readQuizZip(bytes);
        const errors = QF_().validateQuiz(quiz, p => images.has(p)).filter(i => i.level === 'error');
        if (!quiz.rounds.length) throw new Error('Ce quiz ne contient aucune manche.');
        setCustomQuiz(quiz, images, 'file');
        try { await gameDbOp('readwrite', s => s.put({ bytes, name: file.name }, 'quiz')); } catch (e) { /* pas de reprise possible, tant pis */ }
        showHome();
        if (errors.length) showToast(`Quiz chargé, mais ${errors.length} erreur(s) : vérifiez-le dans l'éditeur.`);
        else showToast(`Quiz chargé : ${quiz.meta.title || file.name}`);
    } catch (err) {
        uiAlert("Impossible de charger ce quiz : " + (err.message || err));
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

async function startPreviewFromEditor(roundId, questionId, rulesScreen) {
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
    // « Tester cette question » : une manche réduite à cette seule question
    if (questionId) {
        const round = quiz.rounds.find(r => QF_().roundQuestions(r).some(q => q.id === questionId));
        if (round) {
            const one = QF_().clone(round);
            one.draw = Object.assign({}, one.draw, { mode: 'all' });
            if (one.themes) one.themes = one.themes.filter(t => t.questions.some(q => q.id === questionId)).map(t => Object.assign(t, { questions: t.questions.filter(q => q.id === questionId) }));
            else one.questions = one.questions.filter(q => q.id === questionId);
            quiz.rounds = [one];
            roundId = one.id;
        }
    }
    setCustomQuiz(quiz, images, 'preview');
    document.title = 'Aperçu · ' + (quiz.meta.title || 'Quiz');
    startPractice();
    // « Voir l'écran des règles » : on y va directement
    if (rulesScreen) { goToRules(); return; }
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
// Icônes de l'accueil (traits, couleur du texte)
const HOME_ICONS = (() => {
    const svg = d => `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
    return {
        edit: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
        target: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>'),
        replay: svg('<path d="M17 2l4 4-4 4"/><path d="M3 11V10a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>'),
        folder: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
        history: svg('<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v4h4"/><path d="M12 8v4l3 2"/>'),
        settings: svg('<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>'),
        help: svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 0 1 5 .8c0 1.7-2.5 2.2-2.5 4"/><path d="M12 17.2h.01"/>'),
        info: svg('<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5h.01"/>'),
        star: svg('<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6-4.5-4.2 6.1-.7z"/>'),
        sparkle: svg('<path d="M12 3c.5 4.5 2.5 6.5 7 7-4.5.5-6.5 2.5-7 7-.5-4.5-2.5-6.5-7-7 4.5-.5 6.5-2.5 7-7z"/><path d="M19 15c.2 1.5.8 2.1 2.3 2.3-1.5.2-2.1.8-2.3 2.3-.2-1.5-.8-2.1-2.3-2.3 1.5-.2 2.1-.8 2.3-2.3z"/>')
    };
})();

// Accueil : le quiz qui sera joué (quiz de base ou quiz personnalisé), avec de quoi en changer
function customHomeHtml() {
    if (!customGame || customGame.source !== 'file') {
        return `
        <div class="home-quiz">
            <span class="home-ico" aria-hidden="true">${HOME_ICONS.star}</span>
            <span class="home-quiz-text"><span class="eyebrow">Quiz joué</span><strong>Quiz de base</strong>
                <span>Qualifications, à la carte et jeu décisif</span></span>
            <span class="home-quiz-actions"><button class="btn btn-ghost" onclick="pickCustomQuizFile()" title="Un ou plusieurs .quiz.zip créés avec l'éditeur, ou un pack de quiz ; on peut aussi les glisser sur cette page">Ouvrir des quiz (.zip)</button></span>
        </div>`;
    }
    const quiz = customGame.quiz;
    const n = QF_().countQuestions(quiz);
    return `
        <div class="home-quiz custom-quiz-box">
            <span class="home-ico" aria-hidden="true">${HOME_ICONS.sparkle}</span>
            <span class="home-quiz-text"><span class="eyebrow">Quiz joué</span><strong>${escapeHtml(quiz.meta.title || 'Sans titre')}</strong>
                <span>${quiz.rounds.length} manche${quiz.rounds.length > 1 ? 's' : ''} · ${n} question${n > 1 ? 's' : ''}${quiz.meta.author ? ' · ' + escapeHtml(quiz.meta.author) : ''}</span></span>
            <span class="home-quiz-actions custom-quiz-actions">
                <button class="btn btn-ghost" onclick="pickCustomQuizFile()">Changer</button>
                <button class="btn btn-ghost" onclick="unloadCustomQuiz()">Quiz de base</button>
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
        case 'grid': return `L${w.one === 'joueur' ? 'e joueur' : "'équipe"} qui a la main choisit une case (thème et valeur), tout le monde buzze, et celle qui trouve choisit la case suivante.`;
        case 'progressive': return 'Le texte apparaît petit à petit : buzzez dès que vous avez trouvé.';
        case 'qcm': return `${w.Each} choisit une proposition sur son téléphone (ou les coche toutes quand il y a plusieurs bonnes réponses)${r.settings.speedBonus ? ', et plus on répond vite, plus on gagne' : ''}.`;
        case 'truefalse': return `${w.Each} répond vrai ou faux sur son téléphone${r.settings.speedBonus ? ', et plus on répond vite, plus on gagne' : ''}.`;
        case 'estimate': return `${w.Each} donne une valeur sur son téléphone : le plus proche gagne.`;
        case 'image': return `${w.Each} place sa réponse sur l'image depuis son téléphone : le plus proche gagne.`;
        case 'sky': return `${w.Each} place l'objet demandé sur la carte du ciel de son téléphone : plus on est près, plus on gagne.`;
        case 'skyid': return `Un astre est entouré sur la carte du ciel : ${w.each} le reconnaît sur son téléphone${r.settings.speedBonus ? ', et plus on répond vite, plus on gagne' : ''}.`;
        case 'trace': return `${w.Each} relie les étoiles de la constellation demandée sur son téléphone : des points pour chaque bon trait.`;
        case 'geo': return `Une photo ou une vidéo s'affiche : ${w.each} place sur la carte de son téléphone l'endroit où elle a été faite. Plus on est près, plus on gagne.`;
        case 'order': return `${w.Each} remet les éléments dans l'ordre sur son téléphone.`;
        case 'match': return `${w.Each} associe les éléments deux à deux sur son téléphone.`;
        case 'sort': return `${w.Each} range chaque élément dans la bonne catégorie, sur son téléphone : des points pour chaque élément bien classé.`;
        case 'text': return `${w.Each} tape sa réponse sur son téléphone. Les petites fautes sont pardonnées.`;
        case 'intrus': return `${w.Each} trouve l'intrus parmi les propositions, sur son téléphone${r.settings.speedBonus ? ', et plus on répond vite, plus on gagne' : ''}.`;
        case 'timeline': return `${w.Each} place l'événement sur la frise : plus on est près de la bonne date, plus on gagne.`;
        case 'rafale': return `${w.Each} enchaîne les affirmations (vrai ou faux) avant la fin du temps : plus on a de bonnes réponses, plus on gagne.`;
        case 'reveal': return `L'image devient nette petit à petit : le premier qui buzze répond.`;
        case 'mixed': {
            const QF = QF_();
            const types = [...new Set(r.questions.map(q => QF.questionType(q, r)))];
            const phone = types.some(t => !QF.TYPES[t].buzzer), buzz = types.some(t => QF.TYPES[t].buzzer);
            return `Un peu de tout (${types.map(t => QF.TYPES[t].short).join(', ')}) : ${buzz && phone ? `selon la question, on buzze ou ${w.each} répond sur son téléphone` : buzz ? 'le premier qui buzze répond' : `${w.each} répond sur son téléphone`}.`;
        }
    }
    return '';
}

// Règle d'une manche : celle écrite dans l'éditeur, sinon l'explication automatique selon le type
function roundRuleHtml(r) {
    return r.rules && r.rules.trim() ? QF_().formatText(r.rules) : roundHowTo(r);
}

function customRulesHtml() {
    const quiz = customGame.quiz;
    const settings = readSettings();
    const hasBuzzer = quiz.rounds.some(r => r.type === 'mixed' ? r.questions.some(q => QF_().TYPES[QF_().questionType(q, r)].buzzer) : QF_().TYPES[r.type].buzzer);
    const reorder = typeof canReorderRounds === 'function' && canReorderRounds();
    // Barème en pourcentage : part de chaque manche, partie notée sur le total
    const plan = quiz.scoring && quiz.scoring.mode === 'percent' ? QF_().scoringPlan(quiz, Math.max(1, teams.length)) : null;
    const shareOf = id => { const row = plan && plan.rows.find(x => x.id === id); return row && row.max > 0 ? ` · <b>${Math.round(row.share)} %</b> des points` : ''; };
    const cards = quiz.rounds.map((r, i) => `
        <article class="rule-card">
            <span class="rule-num">${i + 1}</span>
            ${reorder ? `<span class="rule-move"><button class="btn-move" onclick="moveCustomRound(${i}, -1)" ${i === 0 ? 'disabled' : ''} aria-label="Monter la manche">↑</button><button class="btn-move" onclick="moveCustomRound(${i}, 1)" ${i === quiz.rounds.length - 1 ? 'disabled' : ''} aria-label="Descendre la manche">↓</button></span>` : ''}
            <h3>${escapeHtml(r.title || QF_().TYPES[r.type].label)}</h3>
            <ul>
                <li><strong>${roundPlayedLabel(r)}</strong> · ${QF_().TYPES[r.type].label}${shareOf(r.id)}</li>
                <li>${roundRuleHtml(r)}</li>
            </ul>
        </article>`).join('');
    return `
        <div class="screen-head">
            <span class="eyebrow">${escapeHtml(quiz.meta.author ? 'Un quiz de ' + quiz.meta.author : 'Avant de commencer')}</span>
            <h1>${escapeHtml(quiz.meta.title || 'Règles du jeu')}</h1>
        </div>
        ${quiz.meta.cover && customGame.urls.has(quiz.meta.cover) ? `<img class="custom-cover" src="${customGame.urls.get(quiz.meta.cover)}" alt="">` : ''}
        ${quiz.meta.description ? `<p class="rules-intro">${QF_().formatText(quiz.meta.description)}</p>` : ''}
        ${quiz.meta.rules && quiz.meta.rules.trim() ? `<div class="rules-own">${QF_().formatText(quiz.meta.rules)}</div>` : ''}
        ${hasBuzzer ? `<p class="rules-intro"><span>Manches à buzzer : une seule tentative par ${customWords().one} et par question${settings.timer ? `, ${settings.timer} secondes pour buzzer` : ''}, puis <b>${settings.answerTime} secondes</b> pour répondre.</span></p>` : ''}
        ${plan ? `<p class="rules-intro"><span>Partie notée sur <b>${plan.total} points</b>, répartis entre les manches.</span></p>` : ''}
        <div class="rules-grid rules-custom ${quiz.rounds.length > 6 ? 'rules-many' : ''}">${cards}</div>
        <div class="screen-actions">
            ${typeof gameSetupSummaryHtml === 'function' ? gameSetupSummaryHtml() : ''}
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
        notes: q.notes ? QF.formatText(q.notes) : '',
        pts: gamePoints(q, round),
        img: q.img || null,
        imgAnswer: q.imgAnswer || null,
        media: q.media || null,
        credit: q.credit ? escapeHtml(q.credit) : '',
        // Image qui se dévoile : mode et durée propres à la manche
        reveal: round.type === 'reveal' ? (round.settings.revealMode || 'blur') : null,
        timer: round.type === 'reveal' ? (round.settings.duration || 30) : null,
        special: q.special || '',  // Bonus ×2, question pariée ou tout ou rien, prévus dans l'éditeur
        hint: q.hint || ''         // Indice (joker indice)
    };
}

function startCustomRound(index) {
    if (!customGame) return;
    const rounds = customGame.quiz.rounds;
    if (index >= rounds.length) { preparePodiumTransition(); return; }
    customGame.roundIndex = index;
    if (index === 0) customGame.coefs = null;   // Nouvelle partie : coefficients recalculés avec les équipes inscrites
    customGame.segments = null;
    customGame.segIndex = 0;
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
        (r.intro ? QF_().formatText(r.intro) + '<br>' : '') + `<span class="round-howto">${roundRuleHtml(r)}</span>`));
    broadcastToTeams({ type: 'lock', winner: 'Nouvelle manche !' });
    notifyPhonesScores();
}

function beginCustomRound() {
    if (!customGame || currentScreen !== 'c_intro') return;
    const QF = QF_();
    const base = customGame.quiz.rounds[customGame.roundIndex];
    if (base && base.type === 'mixed') {
        // Manche mixte : questions regroupées en segments consécutifs du même type, enchaînés sans transition
        const segments = [];
        QF.orderQuestions(base.questions, base).forEach(q => {
            const type = QF.questionType(q, base);
            const last = segments[segments.length - 1];
            if (last && last.type === type) last.questions.push(q);
            else segments.push(Object.assign(QF.subRound(base, type), { questions: [q], draw: { mode: 'all', count: 1, order: 'fixed' } }));
        });
        customGame.segments = segments;
        customGame.segIndex = 0;
        if (!segments.length) { customGame.segments = null; roundEndScreen(); return; }
    }
    playCurrentRound();
}

function playCurrentRound() {
    const r = currentRound();
    const QF = QF_();
    if (!QUESTIONS) QUESTIONS = { phase1: [], phase2: {}, phase3: [] };
    currentQuestionIndex = 0;
    isAnswerRevealed = false;
    pendingTransition = null;

    if (r.type === 'buzzer' || r.type === 'reveal') {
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
    // Manche mixte : on passe au segment suivant sans écran de transition
    if (customGame.segments && customGame.segIndex < customGame.segments.length - 1) {
        customGame.segIndex++;
        playCurrentRound();
        return;
    }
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
    QF_().forEachQuestion(customGame.quiz, (q, r) => { if (QF_().TYPES[QF_().questionType(q, r)].buzzer) pool.push(toLegacy(q, QF_().effectiveRound(r, q))); });
    return pool.filter(q => !used.has(q.q));
}

function customStealAllowed() {
    const r = currentRound();
    return !r || r.type !== 'carte' || r.settings.steal !== false;
}

// ---------------------------------------------------------------------------
// Questions simultanées : QCM, vrai / faux, estimation, placer sur l'image
// ---------------------------------------------------------------------------
// « saved » : état sauvegardé (reprise après rechargement de l'écran, ou annulation de la révélation)
function renderSimQuestion(saved) {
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
    const restore = saved && saved.qid === q.id ? saved : null;
    const etype = simEngineOf(r.type, q);
    sim = {
        qid: q.id, q, round: r, type: etype, kind: r.type,
        startedAt: performance.now(), durationMs: duration * 1000,
        answers: restore ? restore.answers || {} : {}, closed: false, results: null,
        choiceOrder: etype === 'qcm' ? (restore && Array.isArray(restore.choiceOrder) ? restore.choiceOrder : QF_().choiceOrder(q, r)) : null,
        fifty: restore ? restore.fifty || null : null,
        phoneImg: null
    };
    // QCM à plusieurs bonnes réponses : on coche toutes les bonnes, points au prorata
    sim.multi = etype === 'qcm' && QF_().isMultiChoice(q);
    if (r.type === 'geo') sim.q = geoSimQuestion(q);
    // Quel astre ? en réponse libre : la réponse attendue est, à défaut, le nom de l'objet choisi
    if (r.type === 'skyid' && etype === 'text') sim.q = Object.assign({}, q, { a: q.a || (q.target && q.target.name) || '' });
    // Ordre / association : éléments remplis, et ordre (mélangé) dans lequel ils sont proposés
    if (r.type === 'order') sim.items = q.items.map(s => s.trim()).filter(Boolean);
    if (r.type === 'match') sim.pairs = q.pairs.filter(p => p.left.trim() && p.right.trim());
    // Classer : éléments remplis (texte + catégorie) et noms des catégories
    if (r.type === 'sort') {
        sim.cats = q.cats.map((c, k) => c.trim() || 'Catégorie ' + (k + 1));
        sim.items = q.items.filter(x => x.text.trim()).map(x => x.text.trim());
        sim.sortCats = q.items.filter(x => x.text.trim()).map(x => x.cat);
    }
    if (r.type === 'order' || r.type === 'match' || r.type === 'sort') {
        const n = (sim.items || sim.pairs).length;
        sim.itemOrder = restore && Array.isArray(restore.itemOrder) && restore.itemOrder.length === n ? restore.itemOrder : shuffledIndexes(n);
    }
    // Réponse libre : verdicts corrigés à la main par le maître du jeu
    if (r.type === 'text') sim.verdicts = restore && restore.verdicts ? restore.verdicts : {};
    // Vrai/faux en rafale : affirmations remplies, dans l'ordre
    if (r.type === 'rafale') sim.statements = q.statements.filter(x => x.text.trim());
    renderView(simScreenHtml());
    const current = sim;
    if (restore && restore.results) {
        // Réponse déjà révélée (reprise après rechargement) : les points sont déjà comptés
        sim.closed = true;
        sim.results = restore.results;
        isQuestionActive = false;
        showSimReveal();
        revealAnswer();
    } else if (restore && (restore.closed || !(restore.remainingMs > 0))) {
        sim.closed = true;
        isQuestionActive = false;
        updateSimStatus();
    } else {
        isQuestionActive = true;
        startQuestionTimer(duration);
        if (restore) {
            // Le minuteur reprend où il en était
            pauseQuestionTimer();
            qTimer.remaining = Math.min(duration * 1000, restore.remainingMs);
            sim.startedAt = performance.now() - (duration * 1000 - qTimer.remaining);
            resumeQuestionTimer();
        }
    }
    prepareSimPhoneImage(current).then(() => {
        if (sim !== current) return;
        Object.keys(connections).forEach(sendStateTo);
    });
    if (practiceMode && !sim.closed) schedulePracticeAnswers(current);
    syncMaster();
}

// État de la question simultanée à sauvegarder (reprise, annulation)
function simSaveState() {
    if (!sim || currentPhase !== 'sim') return null;
    return {
        qid: sim.qid, answers: sim.answers, closed: sim.closed, results: sim.results,
        remainingMs: sim.closed ? 0 : Math.round(timerRemainingMs()),
        choiceOrder: sim.choiceOrder, fifty: sim.fifty || null,
        itemOrder: sim.itemOrder || null, verdicts: sim.verdicts || null
    };
}

// Indices 0..n-1 mélangés, jamais dans l'ordre exact (sinon la question serait déjà résolue)
function shuffledIndexes(n) {
    const idx = Array.from({ length: n }, (_, i) => i);
    if (n < 2) return idx;
    do { for (let i = n - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; } }
    while (idx.every((v, i) => v === i));
    return idx;
}

// Réponse libre : juste d'après le texte, sauf correction du maître du jeu
function textVerdict(teamName) {
    if (sim.verdicts && typeof sim.verdicts[teamName] === 'boolean') return sim.verdicts[teamName];
    const a = sim.answers[teamName];
    return !!a && QF_().textAnswerMatches(sim.q, a.value);
}

// Le maître du jeu corrige une réponse libre (après la révélation) : les points suivent
function toggleTextVerdict(teamName) {
    if (!sim || sim.type !== 'text' || !sim.results || !sim.answers[teamName]) return;
    const now = !textVerdict(teamName);
    sim.verdicts[teamName] = now;
    const before = sim.results[teamName] ? sim.results[teamName].points : 0;
    const P = gamePoints(sim.q) * bonusFactor();
    const after = now ? P : 0;
    sim.results[teamName] = { correct: now, points: after };
    if (after !== before) addPoints(teamName, after - before);
    if (qOutcomeKey !== outcomeKey()) { qOutcome = {}; qOutcomeKey = outcomeKey(); }
    qOutcome[teamName] = { r: now ? 'ok' : 'ko', p: after };
    commitQuestionStats();
    showSimReveal();
    sendStateTo(teamName);
    notifyPhonesScores();
    saveGameState();
    syncMaster();
}

const SIM_LABELS = { qcm: 'QCM', truefalse: 'Vrai ou faux', estimate: 'Estimation', image: "Placer sur l'image", sky: 'Carte du ciel', skyid: 'Quel astre ?', trace: 'Tracer la constellation', geo: 'Géolocalisation', order: "Remettre dans l'ordre", match: 'Associer', sort: 'Classer', text: 'Réponse libre', intrus: 'Intrus', timeline: 'Ligne du temps', rafale: 'Vrai/faux en rafale' };

function simScreenHtml() {
    const { q, round, type } = sim;
    const QF = QF_();
    return `
        ${questionMetaHtml(customRoundTitle(''), currentQuestionIndex, customGame.simList.length, gamePoints(q), `<span class="q-team">${SIM_LABELS[sim.kind] || SIM_LABELS[type]}</span>`)}
        ${timerHtml()}
        <div class="question-box sim-box ${sim.kind === 'geo' ? 'geo-box' : ''}">
            ${type !== 'image' ? imageHtml(q.img) : imageHtml(q.clueImg, 'q-img geo-clue')}
            ${mediaHtml(q.media)}
            <div>${QF.formatText(q.q)}</div>
            ${sim.kind === 'skyid' ? '<div class="sky-board skyid-board"><canvas id="sim-skyid" aria-label="Carte du ciel : l\'astre à reconnaître est entouré"></canvas></div>' : ''}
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
            if (Array.isArray(value)) return value.slice().sort((a, b) => sim.choiceOrder.indexOf(a) - sim.choiceOrder.indexOf(b))
                .map(v => { const pos = sim.choiceOrder.indexOf(v); return pos >= 0 ? CHOICE_LETTERS_[pos] + ' · ' + q.choices[v].text : '?'; }).join(' + ') || 'Aucune case cochée';
            const pos = sim.choiceOrder.indexOf(value);
            return pos >= 0 ? CHOICE_LETTERS_[pos] + ' · ' + q.choices[value].text : '?';
        }
        case 'truefalse': return value ? 'Vrai' : 'Faux';
        case 'estimate': return (sim.kind === 'timeline' ? String(Math.round(value)) : QF_().formatNumber(value)) + (q.unit ? ' ' + q.unit : '');
        case 'rafale': return `${rafaleGood(value)} / ${sim.statements.length} bonnes réponses`;
        case 'image': return q.variant === 'grid' ? 'Case ' + cellName(value, q.grid.cols) : 'Épingle placée';
        case 'sky': return sim.results ? 'à ' + skyDegrees(QF_().skyDistance(q.target, value)) : 'Position placée';
        case 'trace': {
            if (!sim.results) return `${value.length} trait${value.length > 1 ? 's' : ''} tracé${value.length > 1 ? 's' : ''}`;
            const t = QF_().traceScore(q, value);
            return `${t.matched} / ${t.total} bons traits${t.drawn > t.matched ? ` (${t.drawn - t.matched} en trop)` : ''}`;
        }
        case 'order': return value.map(i => sim.items[i]).join(' → ');
        case 'sort': {
            const good = sortGood(value);
            return `${good} / ${sim.items.length} bien classé${good > 1 ? 's' : ''}`;
        }
        case 'match': {
            const good = value.filter((v, i) => v === i).length;
            return `${good} / ${sim.pairs.length} bonne${good > 1 ? 's' : ''} association${good > 1 ? 's' : ''}`;
        }
        case 'text': return String(value);
    }
    return '';
}

function simAnswerText() {
    const q = sim.q;
    if (sim.kind === 'geo') return [q.place, q.a].filter(Boolean).join(' · ');
    if (sim.type === 'image') {
        if (q.variant === 'grid') return (q.grid.cells.length > 1 ? 'Cases ' : 'Case ') + q.grid.cells.map(i => cellName(i, q.grid.cols)).join(', ') + (q.a ? ' · ' + q.a : '');
        return q.a || '';   // L'épingle sur l'image suffit
    }
    if (sim.type === 'order') return sim.items.join(' → ');
    if (sim.type === 'match') return '';   // Les traits tracés suffisent
    if (sim.type === 'sort') return '';    // Les colonnes corrigées sont affichées au-dessus
    if (sim.type === 'rafale') return '';   // La liste des affirmations est affichée au-dessus
    return QF_().answerText(q, sim.kind || sim.type);
}

// Associer : colonnes et traits pour MatchBoard (js/match-board.js). `value` : réponse d'une équipe (ou null) ;
// `correction` : ses traits justes / faux et les bons traits manqués, sinon ses seuls traits.
function matchBoardData(value, correction) {
    const data = { left: sim.pairs.map(p => p.left), right: sim.itemOrder.map(i => ({ i, text: sim.pairs[i].right })) };
    const v = Array.isArray(value) ? value : [];
    if (!correction) { data.value = sim.pairs.map((_, l) => v[l] != null ? v[l] : null); return data; }
    data.links = [];
    sim.pairs.forEach((_, l) => {
        if (v[l] === l) data.links.push({ l, r: l, state: 'ok' });
        else {
            if (v[l] != null) data.links.push({ l, r: v[l], state: 'bad' });
            data.links.push({ l, r: l, state: 'missing' });
        }
    });
    return data;
}

// Écran de jeu : les deux colonnes ; à la révélation, les bonnes associations se tracent une à une
let simMatch = null;
function mountSimMatch(reveal) {
    const holder = document.getElementById('sim-match');
    if (simMatch) { simMatch.destroy(); simMatch = null; }
    if (!holder || !sim || sim.type !== 'match' || !window.MatchBoard) return;
    const data = matchBoardData(null, false);
    simMatch = MatchBoard.create(holder, {
        left: data.left, right: data.right,
        links: reveal ? sim.pairs.map((_, l) => ({ l, r: l, state: 'ok' })) : [],
        animate: reveal
    });
}

// Écart affiché en degrés (« 3,2° »)
function skyDegrees(d) { return (d < 10 ? d.toFixed(1) : String(Math.round(d))).replace('.', ',') + '°'; }

// Carte du ciel sur l'écran de jeu : la vue de la question, puis à la révélation la bonne position,
// la zone qui rapporte des points et l'épingle de chaque équipe
let simSky = null;
function mountSimSky(reveal) {
    const canvas = document.getElementById('sim-sky');
    if (!canvas || !sim || sim.type !== 'sky') return;
    if (simSky) simSky.destroy();
    const q = sim.q;
    let view = { ra: q.view.ra, dec: q.view.dec, fov: q.view.fov };
    const markers = [];
    if (reveal && q.target.ra != null) {
        const pins = Object.keys(sim.answers).map(t => ({ t, v: sim.answers[t].value }));
        const far = Math.max(0, ...pins.map(p => QF_().skyDistance(q.target, p.v)));
        const zone = q.scoring.mode === 'closest' ? 0 : (q.scoring.mode === 'gradient' ? q.scoring.outer : q.scoring.radius);
        view = { ra: q.target.ra, dec: q.target.dec, fov: Math.max(20, Math.min(180, Math.max(far * 2.4, zone * 2.6, q.view.mode === 'fixed' ? q.view.fov : 30))) };
        if (q.scoring.mode !== 'closest') markers.push({ kind: 'zone', ra: q.target.ra, dec: q.target.dec, radius: q.scoring.radius, outer: q.scoring.mode === 'gradient' ? q.scoring.outer : 0 });
        markers.push({ kind: 'target', ra: q.target.ra, dec: q.target.dec, label: q.target.name || '' });
        const results = sim.results || {};
        pins.forEach(p => markers.push({ kind: 'pin', ra: p.v.ra, dec: p.v.dec, label: getTeam(p.t) ? getTeam(p.t).emoji : '•', win: !!(results[p.t] && results[p.t].points > 0) }));
    }
    const eyepiece = !reveal && q.view.mode === 'eyepiece';
    const site = skySiteOf(q);
    if (site && site.horizon && !reveal) view = Object.assign({}, view, { az: site.az, alt: site.alt });
    simSky = SkyMap.create(canvas, { view, show: q.show, site, interactive: true, markers, eyepiece, minFov: eyepiece ? 1 : 8 });
    // Vue horizon : à la révélation, on regarde dans la direction de l'objet
    if (reveal && site && site.horizon) simSky.setView({ ra: view.ra, dec: view.dec, fov: view.fov });
}

// Date et lieu d'une question sur carte du ciel (null si désactivés)
function skySiteOf(q) { return q.site && q.site.on && q.site.date ? q.site : null; }

// Quel astre ? : la carte centrée sur l'astre, entouré ; nommé à la révélation
function mountSimSkyId(reveal) {
    const canvas = document.getElementById('sim-skyid');
    if (!canvas || !sim || sim.kind !== 'skyid') return;
    if (simSky) simSky.destroy();
    const q = sim.q, t = q.target;
    if (t.ra == null) return;
    const eyepiece = q.view.mode === 'eyepiece';
    const markers = [{ kind: 'star', ra: t.ra, dec: t.dec, r: eyepiece ? 26 : 18 }];
    if (reveal) markers.push({ kind: 'target', ra: t.ra, dec: t.dec, label: t.name || simAnswerText() });
    simSky = SkyMap.create(canvas, { view: { ra: t.ra, dec: t.dec, fov: q.view.fov }, show: q.show, site: skySiteOf(q), interactive: true, markers, eyepiece, minFov: 1 });
    if (simSky.isHorizon()) simSky.setView({ ra: t.ra, dec: t.dec, fov: q.view.fov });
}

// Tracer la constellation : les étoiles seules, puis les bons traits à la révélation
function mountSimTrace(reveal) {
    const canvas = document.getElementById('sim-trace');
    if (!canvas || !sim || sim.type !== 'trace') return;
    if (simSky) simSky.destroy();
    const q = sim.q;
    const markers = reveal ? [{ kind: 'segs', segs: q.lines, color: '#7FD1A8', width: 3 }] : [];
    simSky = SkyMap.create(canvas, { view: { ra: q.view.ra, dec: q.view.dec, fov: q.view.fov }, show: Object.assign({}, q.show, { lines: false }), site: skySiteOf(q), interactive: true, markers });
}

function simStageHtml(reveal) {
    const q = sim.q;
    if (sim.kind === 'skyid') setTimeout(() => mountSimSkyId(reveal), 0);
    if (sim.type === 'trace') {
        setTimeout(() => mountSimTrace(reveal), 0);
        const results = sim.results || {};
        const rows = reveal ? Object.keys(sim.answers)
            .map(t => ({ t, s: QF_().traceScore(q, sim.answers[t].value) }))
            .sort((a, b) => b.s.ratio - a.s.ratio)
            .map(e => `<li class="${results[e.t] && results[e.t].points > 0 ? 'win' : ''}"><span>${teamLabel(e.t)}</span><b>${e.s.matched} / ${e.s.total}${e.s.drawn > e.s.matched ? ` <small>(+${e.s.drawn - e.s.matched} faux)</small>` : ''}</b>${results[e.t] && results[e.t].points > 0 ? `<em>+${results[e.t].points}</em>` : ''}</li>`) : [];
        return `<div class="sky-board"><canvas id="sim-trace" aria-label="Carte du ciel"></canvas></div>
            ${reveal ? (rows.length ? `<ol class="sim-ranking sky-ranking">${rows.join('')}</ol>` : '<p class="sim-hint">Aucune réponse.</p>')
                : `<p class="sim-hint">${customWords().Each} relie les étoiles sur son téléphone (toucher une étoile, puis la suivante).</p>`}`;
    }
    if (sim.type === 'sky') {
        setTimeout(() => mountSimSky(reveal), 0);
        const results = sim.results || {};
        const rows = reveal ? Object.keys(sim.answers)
            .map(t => ({ t, d: QF_().skyDistance(q.target, sim.answers[t].value) }))
            .sort((a, b) => a.d - b.d)
            .map(e => `<li class="${results[e.t] && results[e.t].points > 0 ? 'win' : ''}"><span>${teamLabel(e.t)}</span><b>${skyDegrees(e.d)}</b>${results[e.t] && results[e.t].points > 0 ? `<em>+${results[e.t].points}</em>` : ''}</li>`) : [];
        return `<div class="sky-board"><canvas id="sim-sky" aria-label="Carte du ciel"></canvas></div>
            ${reveal ? (rows.length ? `<ol class="sim-ranking sky-ranking">${rows.join('')}</ol>` : '<p class="sim-hint">Aucune réponse.</p>')
                : `<p class="sim-hint">${customWords().Each} place l'objet sur la carte du ciel de son téléphone${q.view.mode === 'free' ? ' (glisser pour se déplacer, pincer pour zoomer)' : ''}.</p>`}`;
    }
    const results = sim.results || {};
    const answersFor = pred => Object.keys(sim.answers).filter(t => pred(sim.answers[t].value));

    if (sim.type === 'qcm' || sim.type === 'truefalse') {
        const options = sim.type === 'qcm'
            ? sim.choiceOrder.map((ci, pos) => ({ key: ci, letter: CHOICE_LETTERS_[pos], text: q.choices[ci].text, correct: q.choices[ci].correct, color: pos }))
            : [{ key: true, letter: '', text: 'Vrai', correct: q.answer === true, color: 2 }, { key: false, letter: '', text: 'Faux', correct: q.answer === false, color: 3 }];
        const multiNote = sim.multi ? `<p class="sim-hint sim-multi">✔✔ ${q.choices.filter(c => c.correct && c.text.trim()).length} bonnes réponses : il faut toutes les trouver</p>` : '';
        return `${multiNote}<div class="sim-choices ${sim.type}">${options.map(o => {
            const who = reveal ? answersFor(v => Array.isArray(v) ? v.includes(o.key) : v === o.key) : [];
            return `
                <div class="sim-choice c${o.color} ${reveal ? (o.correct ? 'right' : 'wrong') : ''}">
                    ${o.letter ? `<span class="sim-letter">${o.letter}</span>` : ''}
                    <span class="sim-choice-text">${escapeHtml(o.text)}</span>
                    ${reveal ? `<span class="sim-count">${who.length}</span>` : ''}
                </div>`;
        }).join('')}</div>`;
    }

    if (sim.kind === 'timeline') return timelineStageHtml(reveal);
    if (sim.type === 'rafale') return rafaleStageHtml(reveal);

    if (sim.type === 'estimate') {
        if (!reveal) return `<p class="sim-hint">${customWords().Each} donne sa réponse${q.unit ? ' en <b>' + escapeHtml(q.unit) + '</b>' : ''} sur son téléphone.</p>`;
        const rows = Object.keys(sim.answers)
            .map(t => ({ t, v: sim.answers[t].value, d: Math.abs(sim.answers[t].value - q.value) }))
            .sort((a, b) => a.d - b.d)
            .map(e => `<li class="${results[e.t] && results[e.t].points > 0 ? 'win' : ''}"><span>${teamLabel(e.t)}</span><b>${escapeHtml(simValueLabel(e.v))}</b>${results[e.t] && results[e.t].points > 0 ? `<em>+${results[e.t].points}</em>` : ''}</li>`);
        return rows.length ? `<ol class="sim-ranking">${rows.join('')}</ol>` : '<p class="sim-hint">Aucune réponse.</p>';
    }

    if (sim.type === 'order') {
        const okCount = Object.keys(sim.answers).filter(t => results[t] && results[t].correct).length;
        if (!reveal) return `<ol class="sim-items shuffled">${sim.itemOrder.map(i => `<li>${escapeHtml(sim.items[i])}</li>`).join('')}</ol>`;
        return `<ol class="sim-items solved">${sim.items.map(s => `<li>${escapeHtml(s)}</li>`).join('')}</ol>
            <p class="sim-hint">${okCount} ordre${okCount > 1 ? 's' : ''} parfait${okCount > 1 ? 's' : ''}</p>`;
    }

    if (sim.type === 'sort') return sortStageHtml(reveal, results);

    if (sim.type === 'match') {
        // Les deux colonnes, dans l'ordre des téléphones ; à la révélation, les bons traits se dessinent (mountSimMatch)
        setTimeout(() => mountSimMatch(reveal), 0);
        if (!reveal) return '<div class="sim-match" id="sim-match"></div>';
        const okCount = Object.keys(sim.answers).filter(t => results[t] && results[t].correct).length;
        return `<div class="sim-match" id="sim-match"></div>
            <p class="sim-hint">${okCount} association${okCount > 1 ? 's' : ''} parfaite${okCount > 1 ? 's' : ''}</p>`;
    }

    if (sim.type === 'text') {
        if (!reveal) return `<p class="sim-hint">${customWords().Each} tape sa réponse sur son téléphone.</p>`;
        const rows = Object.keys(sim.answers).map(t => {
            const ok = results[t] && results[t].correct;
            return `<li class="${ok ? 'win' : 'lose'}"><span>${teamLabel(t)}</span><b>${escapeHtml(sim.answers[t].value)}</b>
                <button class="verdict-btn ${ok ? 'ok' : 'ko'}" data-team="${escapeHtml(t)}" onclick="toggleTextVerdict(this.dataset.team)" title="Corriger">${ok ? '✓' : '✗'}</button></li>`;
        });
        return rows.length ? `<ol class="sim-ranking sim-text">${rows.join('')}</ol><p class="sim-hint">Cliquez ✓ / ✗ pour corriger une réponse.</p>` : '<p class="sim-hint">Aucune réponse.</p>';
    }

    if (sim.kind === 'geo' && !reveal) return `<p class="sim-hint">${customWords().Each} place sur la carte (${escapeHtml(geoMapOf(q).label)}) de son téléphone l'endroit où ${q.media && !q.clueImg ? 'la vidéo a été tournée' : 'la photo a été prise'}.</p>`;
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
            const label = sim.kind === 'geo' && q.place ? `<span class="geo-label" style="${pos}">${escapeHtml(q.place)}</span>` : '';
            overlay = `<div class="pin-overlay">${outer}<span class="pin-zone" style="${pos};width:${p.radius * 200}%"></span><span class="pin-mark" style="${pos}"></span>${label}${marks}</div>`;
        }
        if (sim.kind === 'geo') return `<div class="board geo-board"><img src="${resolveImg(q.img)}" alt="">${q.showNames ? geoNamesHtml(q.mapPlaces) : ''}${overlay}</div>`;
        return `<div class="board"><img src="${resolveImg(q.img)}" alt="">${overlay}</div>`;
    }
    return '';
}

function simStatusHtml() {
    if (!sim) return '';
    const answered = Object.keys(sim.answers).filter(simAnswerDone).length;
    const chips = teams.map(t => {
        const res = sim.results ? sim.results[t.name] : null;
        const has = simAnswerDone(t.name);
        const pts = res && res.points > 0 ? `<b>+${res.points}</b>` : res && res.points < 0 ? `<b class="ko">${res.points}</b>` : (sim.results ? (has ? '<b class="ko">0</b>' : '<b class="ko">—</b>') : '');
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
    const again = sim && sim.type === 'rafale' && sim.answers[teamName] && !simAnswerDone(teamName);
    if (!sim || sim.closed || sim.results || !team || !data || data.qid !== sim.qid || (sim.answers[teamName] && !again)) {
        if (team) sendStateTo(teamName);
        return;
    }
    const value = checkSimValue(data.value);
    if (value === undefined) { sendStateTo(teamName); return; }
    // Le délai réseau n'est pas compté dans le temps de réponse
    const lag = typeof oneWayMs === 'function' && teamNet[teamName] ? oneWayMs(teamName) : 0;
    sim.answers[teamName] = { value, elapsed: Math.max(0, performance.now() - lag - sim.startedAt) };
    if (sim.type !== 'rafale' || simAnswerDone(teamName)) Sfx.play('answer');
    sendStateTo(teamName);
    saveGameState();
    updateSimStatus();
    syncMaster();
    // Tout le monde a répondu (équipes avec un téléphone, ou équipes fictives) : on clôt
    const players = practiceMode ? teams : teams.filter(t => isTeamOnline(t.name));
    if (players.length && players.every(t => simAnswerDone(t.name))) closeSimAnswers();
}

// Sélection en cours sur un téléphone (pas encore validée). À la fin du temps, elle compte comme réponse.
function onSimDraft(teamName, data) {
    if (!sim || sim.closed || sim.results || sim.type === 'rafale' || !getTeam(teamName) || !data || data.qid !== sim.qid || sim.answers[teamName]) return;
    if (!sim.drafts) sim.drafts = {};
    const had = teamName in sim.drafts;
    const value = data.value == null ? undefined : checkSimValue(data.value);
    if (value === undefined) delete sim.drafts[teamName];
    else sim.drafts[teamName] = value;
    // La télécommande montre qui a choisi sans valider (seulement quand ça change, pas à chaque retouche)
    if (had !== (teamName in sim.drafts)) syncMaster();
}

// Fin de la question : les sélections non validées deviennent des réponses (temps compté en entier, sans bonus de rapidité)
function applySimDrafts() {
    if (!sim || !sim.drafts) return;
    Object.entries(sim.drafts).forEach(([t, value]) => {
        if (!sim.answers[t] && getTeam(t)) sim.answers[t] = { value, elapsed: sim.durationMs, auto: true };
    });
    sim.drafts = null;
}

function checkSimValue(v) {
    const q = sim.q;
    switch (sim.type) {
        case 'qcm': {
            if (sim.multi) {
                // Plusieurs bonnes réponses : liste de propositions cochées (sans doublon)
                const list = Array.isArray(v) ? [...new Set(v)] : [v];
                return list.every(x => Number.isInteger(x) && sim.choiceOrder.includes(x)) ? list : undefined;
            }
            return Number.isInteger(v) && sim.choiceOrder.includes(v) ? v : undefined;
        }
        case 'truefalse': return typeof v === 'boolean' ? v : undefined;
        case 'estimate': {
            const n = typeof v === 'number' ? v : Number(String(v).replace(/\s/g, '').replace(',', '.'));
            return Number.isFinite(n) && Math.abs(n) < 1e15 ? n : undefined;
        }
        case 'trace': {
            // Traits [ra1, dec1, ra2, dec2] en degrés
            if (!Array.isArray(v) || v.length > 80) return undefined;
            const ok = v.every(sg => Array.isArray(sg) && sg.length === 4 && sg.every(Number.isFinite) && Math.abs(sg[1]) <= 90 && Math.abs(sg[3]) <= 90);
            return ok ? v.map(sg => sg.slice()) : undefined;
        }
        case 'sky':
            // Position sur la carte du ciel, en degrés
            if (v && Number.isFinite(v.ra) && Number.isFinite(v.dec) && v.dec >= -90 && v.dec <= 90) return { ra: ((v.ra % 360) + 360) % 360, dec: v.dec };
            return undefined;
        case 'image':
            if (q.variant === 'grid') return Number.isInteger(v) && v >= 0 && v < q.grid.rows * q.grid.cols ? v : undefined;
            if (v && Number.isFinite(v.x) && Number.isFinite(v.y) && v.x >= 0 && v.x <= 1 && v.y >= 0 && v.y <= 1) return { x: v.x, y: v.y };
            return undefined;
        case 'order': {
            // Permutation complète des éléments
            const n = sim.items.length;
            if (!Array.isArray(v) || v.length !== n || !v.every(i => Number.isInteger(i) && i >= 0 && i < n) || new Set(v).size !== n) return undefined;
            return v.slice();
        }
        case 'match': {
            const n = sim.pairs.length;
            if (!Array.isArray(v) || v.length !== n || !v.every(i => Number.isInteger(i) && i >= 0 && i < n)) return undefined;
            return v.slice();
        }
        case 'sort': {
            // Une catégorie (indice) par élément, dans l'ordre des éléments de la question
            const n = sim.items.length, nc = sim.cats.length;
            if (!Array.isArray(v) || v.length !== n || !v.every(k => Number.isInteger(k) && k >= 0 && k < nc)) return undefined;
            return v.slice();
        }
        case 'text': {
            const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 100) : '';
            return s ? s : undefined;
        }
        case 'rafale': {
            const n = sim.statements.length;
            if (!Array.isArray(v) || v.length !== n || !v.every(x => x === true || x === false || x === null)) return undefined;
            return v.slice();
        }
    }
    return undefined;
}

// Fin du temps, ou tout le monde a répondu
function closeSimAnswers() {
    if (!sim || sim.closed) return;
    applySimDrafts();
    sim.closed = true;
    isQuestionActive = false;
    if (qTimer.running) stopQuestionTimer();
    saveGameState();
    updateSimStatus();
    Object.keys(connections).forEach(sendStateTo);
    syncMaster();
}

function computeSimResults() {
    const QF = QF_();
    const q = sim.q;
    const base = gamePoints(q);
    const P = base * bonusFactor();
    const res = {};
    const entries = Object.entries(sim.answers);
    // Bonus de rapidité : de 100 % (réponse immédiate) au plancher de la manche (50 % par défaut) à la dernière seconde
    const floor = Math.max(0, Math.min(100, sim.round.settings.speedFloor == null ? 50 : sim.round.settings.speedFloor)) / 100;
    const timed = elapsed => sim.round.settings.speedBonus
        ? Math.max(1, Math.round(P * (1 - Math.min(1, elapsed / sim.durationMs) * (1 - floor))))
        : P;
    const closestWins = dists => {
        const min = Math.min(...dists.map(d => d[1]));
        dists.forEach(([t, d]) => { const ok = d <= min + 1e-9; res[t] = { correct: ok, points: ok ? P : 0 }; });
    };

    if (sim.type === 'qcm') {
        entries.forEach(([t, a]) => {
            if (sim.multi) {
                // Points au prorata : (bonnes cochées − fausses cochées) / nombre de bonnes
                const sc = QF.multiChoiceScore(q, a.value);
                res[t] = { correct: sc.exact, points: sc.ratio > 0 ? Math.max(1, Math.round(timed(a.elapsed) * sc.ratio)) : 0, ratio: sc.ratio };
                return;
            }
            const ok = !!(q.choices[a.value] && q.choices[a.value].correct); res[t] = { correct: ok, points: ok ? timed(a.elapsed) : 0 };
        });
    } else if (sim.type === 'truefalse') {
        entries.forEach(([t, a]) => { const ok = a.value === q.answer; res[t] = { correct: ok, points: ok ? timed(a.elapsed) : 0 }; });
    } else if (sim.type === 'estimate') {
        const dists = entries.map(([t, a]) => [t, Math.abs(a.value - q.value)]);
        if (sim.kind === 'timeline' && q.scoring.mode === 'gradient') {
            // Ligne du temps : tous les points pour la bonne année, puis de moins en moins jusqu'à l'écart maximal
            const tol = Math.max(1, q.scoring.tolerance);
            dists.forEach(([t, d]) => { const pts = Math.round(P * Math.max(0, 1 - d / tol)); res[t] = { correct: d < 0.5, points: pts }; });
        } else if (sim.kind !== 'timeline' && q.scoring.mode === 'log') {
            // Estimation : dégradé selon l'ordre de grandeur (×1,5 : tous les points ; ×10 : plus rien)
            entries.forEach(([t, a]) => { const s = QF.estimateLogScore(q, a.value, P); res[t] = { correct: s.ratio <= q.scoring.full + 1e-9, points: s.points }; });
        } else if (q.scoring.mode === 'zone') {
            const tol = q.scoring.toleranceType === 'pct' ? Math.abs(q.value) * q.scoring.tolerance / 100 : q.scoring.tolerance;
            dists.forEach(([t, d]) => { const ok = d <= tol + 1e-9; res[t] = { correct: ok, points: ok ? P : 0 }; });
        } else if (dists.length) closestWins(dists);
    } else if (sim.type === 'sky') {
        if (q.scoring.mode === 'closest') {
            const dists = entries.map(([t, a]) => [t, QF.skyDistance(q.target, a.value)]);
            if (dists.length) closestWins(dists);
        } else {
            entries.forEach(([t, a]) => { const s = QF.skyScore(q, a.value, base); const pts = s.points * bonusFactor(); res[t] = { correct: pts > 0, points: pts }; });
        }
    } else if (sim.type === 'trace') {
        entries.forEach(([t, a]) => {
            const sc = QF.traceScore(q, a.value);
            const perfect = sc.matched === sc.total && sc.drawn === sc.total && sc.total > 0;
            const pts = q.scoring.mode === 'exact' ? (perfect ? P : 0) : Math.round(P * sc.ratio);
            res[t] = { correct: perfect, points: pts, ratio: sc.ratio };
        });
    } else if (sim.type === 'image') {
        if (q.variant === 'grid') {
            entries.forEach(([t, a]) => { const ok = q.grid.cells.includes(a.value); res[t] = { correct: ok, points: ok ? P : 0 }; });
        } else if (q.scoring.mode === 'closest') {
            const dists = entries.map(([t, a]) => [t, QF.pinScore(q, a.value).distance]);
            if (dists.length) closestWins(dists);
        } else {
            entries.forEach(([t, a]) => { const s = QF.pinScore(q, a.value, base); const pts = s.points * bonusFactor(); res[t] = { correct: pts > 0, points: pts }; });
        }
    } else if (sim.type === 'order' || sim.type === 'match') {
        const n = (sim.items || sim.pairs).length;
        entries.forEach(([t, a]) => {
            const ratio = QF.sequenceScore(a.value, n);
            const perfect = ratio === 1;
            const pts = q.scoring.mode === 'exact' ? (perfect ? timed(a.elapsed) : 0) : (perfect ? timed(a.elapsed) : Math.round(P * ratio));
            res[t] = { correct: perfect, points: pts, ratio };
        });
    } else if (sim.type === 'sort') {
        const n = sim.items.length;
        entries.forEach(([t, a]) => {
            const good = sortGood(a.value);
            const perfect = good === n;
            const pts = perfect ? timed(a.elapsed) : (q.scoring.mode === 'exact' ? 0 : Math.round(P * good / n));
            res[t] = { correct: perfect, points: pts, ratio: n ? good / n : 0, good };
        });
    } else if (sim.type === 'text') {
        entries.forEach(([t, a]) => { const ok = textVerdict(t); res[t] = { correct: ok, points: ok ? timed(a.elapsed) : 0 }; });
    } else if (sim.type === 'rafale') {
        const n = sim.statements.length;
        // Les points de la question, au prorata des bonnes réponses : une rafale vaut une question
        entries.forEach(([t, a]) => { const good = rafaleGood(a.value); res[t] = { correct: good === n, points: n ? Math.round(P * good / n) : 0, good }; });
    }
    return res;
}

// Révéler : clôt les réponses, calcule et donne les points, montre la bonne réponse
function revealSim() {
    if (!sim || sim.results || currentScreen !== 'sim_q') return;
    takeUndoSnapshot();
    if (!sim.closed) closeSimAnswers();
    sim.results = computeSimResults();
    Object.entries(sim.results).forEach(([t, r]) => {
        if (r.points) addPoints(t, r.points);
        recordOutcome(t, r.correct, r.points);
    });
    if (Object.values(sim.results).some(r => r.correct)) Sfx.play('correct');
    showSimReveal();
    revealAnswer();
    Object.keys(connections).forEach(sendStateTo);
    notifyPhonesScores();
}

// Affiche la bonne réponse et les réponses des équipes
function showSimReveal() {
    const stage = document.getElementById('sim-stage');
    if (stage) stage.innerHTML = simStageHtml(true);
    const box = document.getElementById('answer');
    if (box) {
        const q = sim.q;
        box.innerHTML = `
            ${simAnswerText() ? `<div class="answer-main">${escapeHtml(simAnswerText())}</div>` : ''}
            ${imageHtml(q.imgAnswer, 'a-img')}
            ${q.d ? `<div class="answer-desc">${QF_().formatText(q.d)}</div>` : ''}
            ${q.credit ? `<div class="img-credit">Image : ${escapeHtml(q.credit)}</div>` : ''}`;
    }
    updateSimStatus();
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
            answer: sim.type === 'match' || sim.type === 'sort' ? QF_().answerText(q, sim.type) : simAnswerText(),   // Associer : pour l'historique du téléphone
            // Associer : le téléphone redessine ses traits, justes ou faux, et les bons traits manqués
            board: sim.type === 'match' ? matchBoardData(mine ? mine.value : null, true) : undefined
        };
    }
    const msg = {
        type: 'ask', qid: sim.qid, kind: sim.type,
        question: QF_().plainText(q.q).slice(0, 280),
        closed: sim.closed,
        answered: mine && simAnswerDone(teamName) ? simValueLabel(mine.value) : null,
        auto: !!(mine && mine.auto)
    };
    if (sim.kind !== sim.type) msg.label = SIM_LABELS[sim.kind];
    if (sim.kind === 'timeline') {
        msg.year = true;
        const lo = q.min != null ? q.min : null, hi = q.max != null ? q.max : null;
        if (lo != null && hi != null) msg.range = { min: lo, max: hi };
    }
    if (sim.type === 'rafale') {
        msg.statements = sim.statements.map(x => x.text);
        if (mine) msg.progress = mine.value;
    }
    if (sim.type === 'qcm') {
        // Joker 50/50 : il ne reste que deux réponses (dont la bonne) pour cette équipe
        const kept = sim.fifty && sim.fifty[teamName];
        msg.choices = sim.choiceOrder
            .map((ci, pos) => ({ i: ci, letter: CHOICE_LETTERS_[pos], text: q.choices[ci].text }))
            .filter(c => !kept || kept.includes(c.i));
        if (!mine && !sim.closed && fiftyAvailable(getTeam(teamName))) { msg.joker = 'fifty'; msg.jokerLeft = jokerLeft(getTeam(teamName), 'fifty'); }
        if (sim.multi) msg.multi = q.choices.filter(c => c.correct && c.text.trim()).length;
    }
    if (sim.type === 'estimate') msg.unit = q.unit;
    if (sim.type === 'order') msg.items = sim.itemOrder.map(i => ({ i, text: sim.items[i] }));
    if (sim.type === 'sort') {
        msg.cats = sim.cats;
        msg.items = sim.itemOrder.map(i => ({ i, text: sim.items[i] }));
    }
    if (sim.type === 'match') {
        msg.left = sim.pairs.map(p => p.left);
        msg.right = sim.itemOrder.map(i => ({ i, text: sim.pairs[i].right }));
        if (msg.answered) msg.board = matchBoardData(mine.value, false);
    }
    if (sim.type === 'sky') msg.sky = { view: q.view, show: q.show, site: skySiteOf(q) };
    if (sim.type === 'trace') msg.sky = { view: q.view, show: Object.assign({}, q.show, { lines: false }), site: skySiteOf(q) };
    if (sim.kind === 'geo' && q.showNames) msg.places = q.mapPlaces;
    if (sim.type === 'image') {
        msg.variant = q.variant;
        if (q.variant === 'grid') msg.grid = { rows: q.grid.rows, cols: q.grid.cols };
        // Image allégée (null tant qu'elle n'est pas prête) : envoyée une seule fois par téléphone,
        // ensuite le téléphone la retrouve grâce à sa référence (quota du relais TURN)
        if (sim.phoneImg) {
            msg.imgRef = sim.qid + '|' + sim.phoneImgKey;
            const conn = connections[teamName];
            if (conn) {
                if (!conn._imgs) conn._imgs = new Set();
                if (!conn._imgs.has(msg.imgRef)) { conn._imgs.add(msg.imgRef); msg.img = sim.phoneImg; }
            } else msg.img = sim.phoneImg;
        }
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
    if (s.type !== 'image' || !q.img) return;
    // Carte intégrée : chaque téléphone la charge lui-même depuis le site (rien ne passe par le relais)
    if (s.kind === 'geo' && q.mapBuiltin) { s.phoneImg = q.img; s.phoneImgKey = 'map'; return; }
    // Grille : image allégée seulement si l'auteur ne l'a pas désactivée (les cases restent lisibles sans)
    if (q.variant === 'grid' && q.grid.phone === false) return;
    const quality = q.variant === 'pin' ? q.pin.quality : (q.grid.phoneQuality || 'tiny');
    const key = q.id + '|' + quality;
    try {
        if (!customGame.phoneCache.has(key)) {
            let blob = q.phoneImg && q.variant === 'pin' ? customGame.blobs.get(q.phoneImg) : null;
            if (!blob) {
                const src = customGame.blobs.get(q.img);
                if (!src) return;
                blob = (await QF_().makePhoneImage(src, quality)).blob;
            }
            customGame.phoneCache.set(key, await blobToDataUrl(blob));
        }
        s.phoneImg = customGame.phoneCache.get(key);
        s.phoneImgKey = quality;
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
        case 'qcm': return s.multi ? s.choiceOrder.filter(() => Math.random() < 0.5).concat(s.choiceOrder[0]).filter((v, i, a) => a.indexOf(v) === i)
            : s.choiceOrder[Math.floor(Math.random() * s.choiceOrder.length)];
        case 'truefalse': return Math.random() < 0.5;
        case 'estimate': {
            const v = Number.isFinite(q.value) ? q.value : 100;
            if (s.kind === 'timeline') return Math.round(v + (Math.random() - 0.5) * 2 * Math.max(10, q.scoring.tolerance || 50));
            return Math.round(v * (0.5 + Math.random()) * 100) / 100;
        }
        case 'image':
            if (q.variant === 'grid') return Math.floor(Math.random() * q.grid.rows * q.grid.cols);
            return { x: near(q.pin.x != null ? q.pin.x : 0.5, 0.5), y: near(q.pin.y != null ? q.pin.y : 0.5, 0.5) };
        case 'sky': {
            const t = q.target.ra != null ? q.target : q.view;
            return { ra: (t.ra + (Math.random() - 0.5) * 30 + 360) % 360, dec: Math.max(-89, Math.min(89, t.dec + (Math.random() - 0.5) * 20)) };
        }
        case 'trace': return (q.lines || []).filter(() => Math.random() < 0.7);
        case 'order': return Math.random() < 0.4 ? s.items.map((_, i) => i) : shuffledIndexes(s.items.length);
        case 'match': return Math.random() < 0.4 ? s.pairs.map((_, i) => i) : shuffledIndexes(s.pairs.length);
        case 'sort': return s.sortCats.map(k => Math.random() < 0.75 ? k : Math.floor(Math.random() * s.cats.length));
        case 'text': return Math.random() < 0.5 ? q.a : 'Je ne sais pas';
        case 'rafale': return s.statements.map(x => Math.random() < 0.7 ? x.answer : !x.answer);
    }
    return null;
}

// Question en cours pour la télécommande
function simMasterInfo() {
    if (!sim) return null;
    const answered = Object.keys(sim.answers).length;
    const thumb = sim.kind === 'geo' ? sim.q.clueImg : sim.q.img;
    if (thumb) sendMasterThumb(thumb);
    return {
        img: thumb && masterThumbs.get(thumb) ? thumb : null,
        // Réponse libre révélée : la télécommande peut corriger chaque réponse
        textReview: sim.type === 'text' && sim.results
            ? Object.keys(sim.answers).map(t => ({ team: t, answer: String(sim.answers[t].value), ok: !!(sim.results[t] && sim.results[t].correct) }))
            : null,
        q: QF_().formatText(sim.q.q),
        // Associer : l'écran trace les liens, la télécommande garde les paires en clair pour l'animateur
        a: escapeHtml(sim.type === 'match' ? sim.pairs.map(p => p.left + ' → ' + p.right).join(' · ') : simAnswerText()) + (sim.results ? '' : ` <small>(${answered} / ${teams.length} réponse${answered > 1 ? 's' : ''}${sim.closed ? ', closes' : ''})</small>`),
        d: QF_().formatText(sim.q.d),
        notes: sim.q.notes ? QF_().formatText(sim.q.notes) : ''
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

// ---------------------------------------------------------------------------
// Quiz partagés sur le serveur : dossier quizzes/ avec un index.json
// (généré par « node outils/liste-quiz.js », voir quizzes/LISEZMOI.md)
// ---------------------------------------------------------------------------
let sharedQuizzes = [];

async function loadSharedQuizList() {
    try {
        const res = await fetch('quizzes/index.json', { cache: 'no-cache' });
        if (!res.ok) return;
        const list = await res.json();
        sharedQuizzes = (Array.isArray(list) ? list : []).filter(q => q && typeof q.file === 'string' && /^[\w][\w .-]*\.zip$/i.test(q.file)).slice(0, 50);
        if (sharedQuizzes.length && currentScreen === 'home' && !practiceMode) showHome();
    } catch (e) { /* pas de dossier quizzes/ : rien à proposer */ }
}

function sharedQuizzesHtml() {
    if (!sharedQuizzes.length) return '';
    return `
        <div class="shared-quizzes">
            <span class="eyebrow">Ou choisir un quiz de l'association</span>
            <div class="shared-list">${sharedQuizzes.map((q, i) => `
                <button class="shared-quiz" onclick="openSharedQuiz(${i})">
                    <strong>${escapeHtml(q.title || q.file)}</strong>
                    <span>${[q.author, q.questions ? q.questions + (q.questions > 1 ? ' questions' : ' question') : '', q.playMode === 'solo' ? 'Chacun pour soi' : ''].filter(Boolean).map(escapeHtml).join(' · ')}</span>
                </button>`).join('')}
            </div>
        </div>`;
}

async function openSharedQuiz(i) {
    const q = sharedQuizzes[i];
    if (!q) return;
    showToast('Chargement du quiz…');
    try {
        const res = await fetch('quizzes/' + encodeURIComponent(q.file), { cache: 'no-cache' });
        if (!res.ok) throw new Error('fichier introuvable sur le serveur');
        await loadCustomQuizBytes(new Uint8Array(await res.arrayBuffer()), q.file);
    } catch (e) {
        uiAlert('Impossible de charger ce quiz : ' + (e.message || e));
    }
}

loadSharedQuizList();

// ---------------------------------------------------------------------------
// Ligne du temps et vrai/faux en rafale
// ---------------------------------------------------------------------------
// Réponse complète ? (la rafale arrive au fil des affirmations)
function simAnswerDone(teamName) {
    const a = sim && sim.answers[teamName];
    if (!a) return false;
    if (sim.type === 'rafale') return Array.isArray(a.value) && a.value.every(x => x !== null);
    return true;
}

function rafaleGood(value) {
    if (!Array.isArray(value) || !sim || !sim.statements) return 0;
    return sim.statements.reduce((n, st, i) => n + (value[i] === st.answer ? 1 : 0), 0);
}

function timelineStageHtml(reveal) {
    const q = sim.q;
    const vals = Object.values(sim.answers).map(a => a.value);
    const known = [q.value, ...(reveal ? vals : [])].filter(Number.isFinite);
    let lo = q.min != null ? q.min : Math.min(...known) - Math.max(10, q.scoring.tolerance || 50);
    let hi = q.max != null ? q.max : Math.max(...known) + Math.max(10, q.scoring.tolerance || 50);
    if (!(hi > lo)) { lo -= 50; hi += 50; }
    const pos = v => Math.min(100, Math.max(0, (v - lo) / (hi - lo) * 100));
    const results = sim.results || {};
    const marks = reveal ? Object.keys(sim.answers).map(t => {
        const v = sim.answers[t].value;
        const r = results[t];
        return `<span class="tl-team ${r && r.points > 0 ? 'win' : ''}" style="left:${pos(v)}%" title="${escapeHtml(t)} : ${Math.round(v)}">${getTeam(t) ? getTeam(t).emoji : '•'}<small>${Math.round(v)}${r && r.points > 0 ? ' · +' + r.points : ''}</small></span>`;
    }).join('') : '';
    const right = reveal && Number.isFinite(q.value) ? `<span class="tl-right" style="left:${pos(q.value)}%"><b>${Math.round(q.value)}</b></span>` : '';
    const hint = reveal ? '' : `<p class="sim-hint">${customWords().Each} place l'événement sur la frise depuis son téléphone.</p>`;
    return `${hint}<div class="timeline"><span class="tl-end">${Math.round(lo)}</span><div class="tl-axis">${right}${marks}</div><span class="tl-end">${Math.round(hi)}</span></div>`;
}

function rafaleStageHtml(reveal) {
    const n = sim.statements.length;
    if (!reveal) return `<p class="sim-hint">${n} affirmation${n > 1 ? 's' : ''} à enchaîner : ${customWords().each || 'chacun'} répond vrai ou faux sur son téléphone, le plus vite possible.</p>`;
    const teamsWith = Object.keys(sim.answers);
    const rows = sim.statements.map((st, i) => {
        const ok = teamsWith.filter(t => sim.answers[t].value[i] === st.answer).length;
        return `<li><span>${escapeHtml(st.text)}</span><b class="${st.answer ? 'tf-true' : 'tf-false'}">${st.answer ? 'Vrai' : 'Faux'}</b>${teamsWith.length ? `<em>${ok}/${teamsWith.length}</em>` : ''}</li>`;
    }).join('');
    return `<ol class="rafale-list">${rows}</ol>`;
}

// Noms des lieux connus, posés sur la carte (option « afficher les noms »)
function geoNamesHtml(places) {
    return `<div class="geo-names">${(places || []).map(p => `<span style="left:${p.x * 100}%;top:${p.y * 100}%">${escapeHtml(p.n)}</span>`).join('')}</div>`;
}

// ---------------------------------------------------------------------------
// Classer : chaque élément dans sa catégorie (2 ou 3 colonnes)
// ---------------------------------------------------------------------------
function sortGood(value) {
    if (!sim || !Array.isArray(value)) return 0;
    return sim.sortCats.filter((k, i) => value[i] === k).length;
}

// Écran : les éléments mélangés sous les titres des catégories ; à la révélation, chaque élément dans sa colonne
// avec les équipes qui l'ont bien classé
function sortStageHtml(reveal, results) {
    const nc = sim.cats.length;
    if (!reveal) {
        return `<div class="sort-heads c${nc}">${sim.cats.map((c, k) => `<span class="sort-head k${k}">${escapeHtml(c)}</span>`).join('')}</div>
            <div class="sort-pool">${sim.itemOrder.map(i => `<span class="sort-chip">${escapeHtml(sim.items[i])}</span>`).join('')}</div>`;
    }
    const teamsIn = Object.keys(sim.answers);
    const cols = sim.cats.map((c, k) => {
        const rows = sim.itemOrder.filter(i => sim.sortCats[i] === k).map((i, n) => {
            const who = teamsIn.filter(t => sim.answers[t].value[i] === k);
            return `<li style="--d:${n * 90}ms"><span>${escapeHtml(sim.items[i])}</span>${who.length ? `<em>${who.map(t => getTeam(t) ? getTeam(t).emoji : '•').join('')}</em>` : ''}</li>`;
        }).join('');
        return `<div class="sort-col k${k}"><h4>${escapeHtml(c)}</h4><ul>${rows}</ul></div>`;
    }).join('');
    const okCount = teamsIn.filter(t => results[t] && results[t].correct).length;
    return `<div class="sort-cols c${nc}">${cols}</div>
        <p class="sim-hint">${okCount} classement${okCount > 1 ? 's' : ''} parfait${okCount > 1 ? 's' : ''} · à côté de chaque élément, les équipes qui l'ont bien rangé</p>`;
}
