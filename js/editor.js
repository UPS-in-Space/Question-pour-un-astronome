// js/editor.js : éditeur de quiz personnalisés (.quiz.zip)
// Le brouillon est enregistré automatiquement dans le navigateur (IndexedDB).
// Le quiz se partage en exportant un .quiz.zip (quiz.json + images).
'use strict';

const QF = window.QuizFormat;
const TYPES = QF.TYPES;
const esc = QF.escapeHtml;

const state = {
    quiz: QF.newQuiz(),
    images: new Map(),      // chemin → { blob, url }
    view: 'quiz',           // 'quiz' ou id de manche
    open: new Set(),        // questions dépliées
    dirty: false,           // modifié depuis le dernier export / ouverture
    issues: []
};

const phoneCache = new Map();   // `${chemin}|${qualité}` → { blob, ext }
const CHOICE_LETTERS = ['A', 'B', 'C', 'D'];

// =====================================================================
// Outils
// =====================================================================
const $ = sel => document.querySelector(sel);

function words() {
    return state.quiz.meta.playMode === 'solo'
        ? { one: 'joueur', many: 'joueurs', each: 'chaque joueur', the: 'le joueur' }
        : { one: 'équipe', many: 'équipes', each: 'chaque équipe', the: "l'équipe" };
}

function plural(n, word) { return `${n} ${word}${n > 1 ? 's' : ''}`; }

function findRound(id) { return state.quiz.rounds.find(r => r.id === id); }

function findTheme(id) {
    for (const round of state.quiz.rounds) {
        const theme = (round.themes || []).find(t => t.id === id);
        if (theme) return { round, theme };
    }
    return null;
}

function findQuestion(id) {
    for (const round of state.quiz.rounds) {
        const lists = round.themes ? round.themes.map(t => [t.questions, t]) : [[round.questions, null]];
        for (const [list, theme] of lists) {
            const index = list.findIndex(q => q.id === id);
            if (index >= 0) return { q: list[index], list, index, round, theme };
        }
    }
    return null;
}

function scopeObject(scope, id) {
    switch (scope) {
        case 'quiz': return state.quiz;
        case 'round': return findRound(id);
        case 'theme': { const f = findTheme(id); return f && f.theme; }
        case 'question': { const f = findQuestion(id); return f && f.q; }
        case 'comp': return (state.quiz.compositions || []).find(c => c.id === id) || null;
        case 'wheel': return (state.quiz.wheel && state.quiz.wheel.events || []).find(e => e.id === id) || null;
    }
    return null;
}

function getPath(obj, path) {
    return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function setPath(obj, path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    const target = keys.reduce((o, k) => o[k], obj);
    target[last] = value;
}

function moveItem(list, index, delta) {
    const to = index + delta;
    if (to < 0 || to >= list.length) return false;
    const [item] = list.splice(index, 1);
    list.splice(to, 0, item);
    return true;
}

function parseNumber(v) {
    const s = String(v).trim().replace(/\s/g, '').replace(',', '.');
    if (s === '') return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
}

function hasImage(path) { return !!path && state.images.has(path); }
function imageUrl(path) { const im = state.images.get(path); return im ? im.url : ''; }

function addImage(blob, ext) {
    const path = `images/${QF.uid('i')}.${ext}`;
    state.images.set(path, { blob, url: URL.createObjectURL(blob) });
    return path;
}

function clearImages() {
    state.images.forEach(im => URL.revokeObjectURL(im.url));
    state.images.clear();
    phoneCache.clear();
}

function showToast(text, kind) {
    const el = $('#toast');
    el.textContent = text;
    el.className = 'ed-toast show' + (kind ? ' ' + kind : '');
    clearTimeout(showToast.t);
    showToast.t = setTimeout(() => { el.className = 'ed-toast'; }, kind === 'error' ? 6000 : 3200);
}

function slugify(s) {
    return (s || 'quiz').normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'quiz';
}

// =====================================================================
// Sauvegarde automatique (IndexedDB)
// =====================================================================
const DB_NAME = 'qpa-editor';
const DB_STORE = 'drafts';
let dbPromise = null;

function openDb() {
    if (!dbPromise) {
        dbPromise = new Promise((resolve, reject) => {
            if (!window.indexedDB) return reject(new Error('IndexedDB indisponible'));
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }
    return dbPromise;
}

async function dbPut(key, value) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).put(value, key);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
    });
}

async function dbGet(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
        const req = db.transaction(DB_STORE).objectStore(DB_STORE).get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

let saveTimer = null;
function scheduleSave() {
    setSaveStatus('pending');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveDraft, 600);
}

// Aperçu : le jeu s'ouvre dans un nouvel onglet en mode entraînement et lit le brouillon enregistré
// (tout le quiz, une manche, ou une seule question)
async function testQuiz(roundId, questionId, rulesScreen) {
    if (!QF.countQuestions(state.quiz)) { alert('Ajoutez au moins une question avant de tester.'); return; }
    const url = 'index.html?preview=1' + (roundId ? '&round=' + encodeURIComponent(roundId) : '')
        + (questionId ? '&question=' + encodeURIComponent(questionId) : '') + (rulesScreen ? '&rules=1' : '');
    const win = window.open('about:blank', '_blank');   // Ouvert tout de suite (sinon bloqué comme pop-up)
    await saveDraft();
    if ($('#save-status').dataset.kind === 'error') {
        if (win) win.close();
        alert("Impossible d'enregistrer le brouillon : l'aperçu ne peut pas le lire.");
        return;
    }
    if (win) win.location.href = url;
    else window.location.href = url;
}

async function saveDraft() {
    clearTimeout(saveTimer);
    // On ne garde que les images encore utilisées
    const used = QF.collectImagePaths(state.quiz);
    if (typeof keptImagePaths === 'function') keptImagePaths().forEach(p => used.add(p));
    [...state.images.keys()].forEach(path => {
        if (!used.has(path)) {
            URL.revokeObjectURL(state.images.get(path).url);
            state.images.delete(path);
        }
    });
    try {
        await dbPut('current', {
            quiz: state.quiz,
            images: [...state.images].map(([path, im]) => ({ path, blob: im.blob })),
            dirty: state.dirty,
            view: state.view,
            savedAt: Date.now()
        });
        setSaveStatus('saved');
    } catch (e) {
        console.error(e);
        setSaveStatus('error');
    }
}

function setSaveStatus(kind) {
    const el = $('#save-status');
    const time = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const exported = state.dirty ? ' · <b>non exporté</b>' : '';
    if (kind === 'pending') el.innerHTML = 'Enregistrement…';
    else if (kind === 'saved') el.innerHTML = `Brouillon enregistré dans ce navigateur à ${time}${exported}`;
    else if (kind === 'error') el.innerHTML = '<b>Sauvegarde locale impossible</b> : pensez à exporter le .zip';
    el.dataset.kind = kind;
}

async function loadDraft() {
    try {
        const draft = await dbGet('current');
        if (!draft || !draft.quiz) return false;
        clearImages();
        state.quiz = QF.normalizeQuiz(draft.quiz);
        (draft.images || []).forEach(({ path, blob }) => state.images.set(path, { blob, url: URL.createObjectURL(blob) }));
        state.dirty = !!draft.dirty;
        state.view = (draft.view === 'quiz' || findRound(draft.view)) ? draft.view : 'quiz';
        return true;
    } catch (e) {
        console.error(e);
        setSaveStatus('error');
        return false;
    }
}

// Appelé après chaque modification
function touch() {
    state.dirty = true;
    state.quiz.meta.updated = new Date().toISOString();
    scheduleSave();
    scheduleValidation();
}

let validationTimer = null;
function scheduleValidation() {
    clearTimeout(validationTimer);
    validationTimer = setTimeout(refreshValidation, 250);
}

// « À compléter » : ce qui n'est pas encore écrit (question vide, manche sans question).
// Ce sont des erreurs pour le jeu, mais pas des fautes : on les compte à part, sans rouge.
const TODO_MSGS = [/: aucune question\.$/, /: aucun thème\.$/, /: le thème « .* » est vide\.$/, /^Le quiz ne contient aucune manche\.$/];
function isBlankQuestion(q) { return !QF.plainText(q.q || '').trim(); }
function markTodo(issues) {
    issues.forEach(i => {
        // Titre pas encore écrit : à compléter aussi
        if (i.level === 'warning') { i.todo = /pas de titre\.$/.test(i.msg); return; }
        if (i.level !== 'error') return;
        if (i.questionId) { const f = findQuestion(i.questionId); i.todo = !!f && isBlankQuestion(f.q); }
        else i.todo = TODO_MSGS.some(re => re.test(i.msg));
    });
    return issues;
}
function issueCounts(list) {
    return {
        errors: list.filter(i => i.level === 'error' && !i.todo).length,
        warnings: list.filter(i => i.level === 'warning' && !i.todo).length,
        todo: list.filter(i => i.todo).length
    };
}

function refreshValidation() {
    state.issues = markTodo(QF.validateQuiz(state.quiz, hasImage));
    const { errors, warnings, todo } = issueCounts(state.issues);
    const pill = $('#check-count');
    pill.textContent = errors ? errors : warnings ? warnings : todo ? '✎ ' + todo : '✓';
    pill.className = 'count-pill ' + (errors ? 'error' : warnings ? 'warning' : todo ? 'todo' : 'ok');
    pill.title = `${plural(errors, 'erreur')}, ${plural(warnings, 'remarque')}, ${todo} à compléter`;
    renderSidebar();
    document.querySelectorAll('.q-card').forEach(card => refreshCardHead(card.dataset.qid));
}

function issuesFor(filter) {
    return issueCounts(state.issues.filter(filter));
}

// =====================================================================
// Rendu : barre latérale
// =====================================================================
function renderSidebar() {
    const quiz = state.quiz;
    const total = QF.countQuestions(quiz);
    const quizIssues = issuesFor(i => !i.roundId);
    const items = quiz.rounds.map((r, i) => {
        const n = QF.roundQuestions(r).length;
        const iss = issuesFor(x => x.roundId === r.id);
        const sub = r.themes ? `${plural(r.themes.length, 'thème')} · ${n} q.` : (r.draw.mode === 'random' ? `${QF.playedCount(r)} tirées sur ${n}` : plural(n, 'question'));
        return `
            <li class="round-item ${state.view === r.id ? 'active' : ''}" data-act="nav" data-id="${r.id}">
                <span class="round-num">${i + 1}</span>
                <span class="round-body">
                    <span class="round-title">${esc(r.title) || '<i>Sans titre</i>'}</span>
                    <span class="round-meta"><span class="type-chip type-${r.type}">${TYPES[r.type].short}</span>${sub}</span>
                </span>
                ${dotHtml(iss)}
                <span class="round-move">
                    <button class="icon-btn" data-act="round-move" data-id="${r.id}" data-delta="-1" title="Monter" ${i === 0 ? 'disabled' : ''}>${ICON.up}</button>
                    <button class="icon-btn" data-act="round-move" data-id="${r.id}" data-delta="1" title="Descendre" ${i === quiz.rounds.length - 1 ? 'disabled' : ''}>${ICON.down}</button>
                </span>
            </li>`;
    }).join('');

    setHtml($('#sidebar'), `
        <button class="quiz-item ${state.view === 'quiz' ? 'active' : ''}" data-act="nav" data-id="quiz">
            <span class="eyebrow">Le quiz</span>
            <span class="quiz-item-title">${esc(quiz.meta.title) || '<i>Quiz sans titre</i>'}</span>
            <span class="quiz-item-sub">${plural(quiz.rounds.length, 'manche')} · ${plural(total, 'question')} · ${quiz.meta.playMode === 'solo' ? 'Chacun pour soi' : 'Par équipes'}</span>
            ${dotHtml(quizIssues)}
        </button>
        <div class="side-head"><span class="eyebrow">Manches</span></div>
        <ol class="round-list">${items || '<li class="side-empty">Aucune manche pour l\'instant.</li>'}</ol>
        <button class="btn btn-secondary btn-block btn-sm" data-act="add-round">${ICON.plus} Ajouter une manche</button>
    `);
}

// Ne remplace le contenu que s'il a changé (évite de perdre un clic en cours)
function setHtml(el, html) {
    if (el._html === html) return;
    el._html = html;
    el.innerHTML = html;
}

function dotHtml(iss) {
    if (iss.errors) return `<span class="issue-dot error" title="${plural(iss.errors, 'erreur')}">${iss.errors}</span>`;
    if (iss.warnings) return `<span class="issue-dot warning" title="${plural(iss.warnings, 'remarque')}">${iss.warnings}</span>`;
    if (iss.todo) return `<span class="issue-dot todo" title="À compléter (questions pas encore écrites)">✎</span>`;
    return '';
}

// =====================================================================
// Rendu : zone principale
// =====================================================================
function renderMain() {
    const main = $('#main');
    if (state.view !== 'quiz' && !findRound(state.view)) state.view = 'quiz';
    main.innerHTML = state.view === 'quiz' ? quizViewHtml() : roundViewHtml(findRound(state.view));
    main.querySelectorAll('[data-phone-weight]').forEach(updatePhoneWeight);
}

function renderAll() {
    renderSidebar();
    renderMain();
    refreshValidation();
}

function navigate(view) {
    state.view = view;
    renderSidebar();
    renderMain();
    $('#main').scrollTop = 0;
    window.scrollTo(0, 0);
    scheduleSave();
}

// Attributs de liaison d'un champ à une donnée du quiz
function bind(scope, id, path, kind, extra) {
    return `data-scope="${scope}" data-id="${id || ''}" data-path="${path}" data-kind="${kind || 'text'}"${extra ? ' ' + extra : ''}`;
}

function valueAttr(v) { return v == null ? '' : esc(String(v)); }

// --- Vue « le quiz »
function quizViewHtml() {
    const quiz = state.quiz;
    const m = quiz.meta;
    const s = quiz.settings;
    const empty = !quiz.rounds.length;

    const welcome = empty ? `
        <section class="panel welcome">
            <span class="eyebrow">Bienvenue</span>
            <h1>Créer un quiz</h1>
            <p>Un quiz est une suite de <b>manches</b>. Chaque manche a son type de questions : buzzer, à la carte, QCM, vrai ou faux, estimation, image, carte du ciel, ligne du temps… ou un mélange de tout.</p>
            <div class="welcome-actions">
                <button class="welcome-card" data-act="add-round"><strong>${ICON.plus} Partir de zéro</strong><span>Choisir le type de la première manche.</span></button>
                <button class="welcome-card" data-act="open-zip"><strong>${ICON.open} Ouvrir un .zip</strong><span>Modifier un quiz déjà exporté.</span></button>
                <button class="welcome-card" data-act="import-base"><strong>${ICON.list} Partir du quiz de base</strong><span>Les 3 manches et toutes les questions du jeu actuel.</span></button>
            </div>
            <p class="hint">Votre travail est enregistré automatiquement dans ce navigateur. Pour le garder ou le partager, exportez le <b>.zip</b>.</p>
        </section>` : '';

    const roundsSummary = quiz.rounds.map((r, i) => {
        const n = QF.roundQuestions(r).length;
        const played = r.themes
            ? `${plural(r.themes.length, 'thème')}, ${r.settings.perTheme || 'auto'} q. par thème`
            : `${QF.playedCount(r)} jouée${QF.playedCount(r) > 1 ? 's' : ''} sur ${n}`;
        return `<li data-act="nav" data-id="${r.id}"><span class="round-num">${i + 1}</span><span class="type-chip type-${r.type}">${TYPES[r.type].short}</span><strong>${esc(r.title) || 'Sans titre'}</strong><span class="muted">${played}</span></li>`;
    }).join('');

    return `
        ${welcome}
        <section class="panel">
            <div class="panel-head"><span class="eyebrow">Informations</span><h1>Le quiz</h1></div>
            <div class="form-grid">
                <label class="f f-wide"><span class="f-label">Titre</span>
                    <input class="input input-lg" ${bind('quiz', '', 'meta.title')} value="${valueAttr(m.title)}" placeholder="ex. Spécial Système solaire" maxlength="120"></label>
                <label class="f"><span class="f-label">Auteur</span>
                    <input class="input" ${bind('quiz', '', 'meta.author')} value="${valueAttr(m.author)}" placeholder="ex. UPS in Space" maxlength="80"></label>
                <div class="f"><span class="f-label">Mode de jeu</span>
                    <div class="seg">
                        ${segBtn('quiz', '', 'meta.playMode', 'teams', 'Par équipes', m.playMode, 'str', 'all')}
                        ${segBtn('quiz', '', 'meta.playMode', 'solo', 'Chacun pour soi', m.playMode, 'str', 'all')}
                    </div>
                    <small class="hint">Ne change que les textes affichés (« équipe » ou « joueur »).</small>
                </div>
                <label class="f f-wide"><span class="f-label">Description</span>
                    <textarea class="input" rows="2" ${bind('quiz', '', 'meta.description')} placeholder="Quelques mots sur le quiz (facultatif)" maxlength="500">${esc(m.description)}</textarea></label>
                <label class="f f-wide"><span class="f-label">Règles du jeu <span class="muted">(affichées sur l'écran des règles avant la partie, facultatif)</span></span>
                    <textarea class="input" rows="3" ${bind('quiz', '', 'meta.rules')} placeholder="ex. Pas de téléphone pour chercher les réponses ! L'équipe gagnante choisit la question bonus." maxlength="1500">${esc(m.rules || '')}</textarea>
                    <small class="hint">La règle de chaque manche se change dans la manche. **gras** et *italique* possibles.</small></label>
                <div class="f f-wide"><button type="button" class="btn btn-ghost btn-xs" data-act="rules-preview" title="Ouvre l'écran des règles tel qu'il sera projeté (nouvel onglet)">${ICON.eye} Voir l'écran des règles</button></div>
                <div class="f f-wide"><span class="f-label">Image de couverture <span class="muted">(facultatif, affichée sur l'écran d'accueil)</span></span>
                    ${imageFieldHtml('quiz', '', 'meta.cover', 'Ajouter une couverture')}</div>
            </div>
        </section>

        ${empty ? '' : `
        <section class="panel">
            <div class="panel-head"><span class="eyebrow">Déroulé</span><h2>${plural(quiz.rounds.length, 'manche')}</h2></div>
            <ol class="summary-list">${roundsSummary}</ol>
            <button class="btn btn-secondary btn-sm" data-act="add-round">${ICON.plus} Ajouter une manche</button>
        </section>`}
        <!--dashboard-->
        <details class="adv-group" id="adv-settings" ${advSettingsOpen() ? 'open' : ''}>
            <summary class="adv-summary"><span class="adv-title">Réglages de la partie</span><span class="adv-sub">${esc(advSettingsSummary(quiz))}</span></summary>
        <section class="panel">
            <div class="panel-head"><span class="eyebrow">Réglages par défaut</span><h2>Manches à buzzer</h2></div>
            <p class="hint">Utilisés par les manches Buzzer classique, À la carte et Texte progressif. Le maître du jeu peut toujours les changer pendant la partie.</p>
            <div class="form-grid cols-4">
                <label class="f"><span class="f-label">Temps pour buzzer (s)</span>
                    <input class="input" type="number" min="0" max="120" ${bind('quiz', '', 'settings.timer', 'int')} value="${s.timer}"><small class="hint">0 = sans limite</small></label>
                <label class="f"><span class="f-label">Temps pour voler (s)</span>
                    <input class="input" type="number" min="0" max="120" ${bind('quiz', '', 'settings.stealTimer', 'int')} value="${s.stealTimer}"><small class="hint">0 = sans limite</small></label>
                <label class="f"><span class="f-label">Temps pour répondre (s)</span>
                    <input class="input" type="number" min="3" max="30" ${bind('quiz', '', 'settings.answerTime', 'int')} value="${s.answerTime}"><small class="hint">après un buzz</small></label>
                <label class="f"><span class="f-label">Faux départ</span>
                    <select class="input" ${bind('quiz', '', 'settings.falseStart', 'int')}>
                        ${[[0, 'Désactivé'], [1, 'Doux (2 s de pénalité)'], [2, 'Strict (bloqué)'], [3, 'Verrouillé à la lecture']].map(([v, l]) => `<option value="${v}" ${s.falseStart === v ? 'selected' : ''}>${l}</option>`).join('')}
                    </select></label>
            </div>
        </section>

        ${scoringPanelHtml(quiz)}

        <section class="panel">
            <div class="panel-head"><span class="eyebrow">Jokers et spéciaux</span><h2>Bonus de la partie</h2></div>
            <p class="hint">Jokers : chaque ${words().one} les utilise depuis son téléphone. « Réglage de l'animateur » : décidé le soir dans les Paramètres.</p>
            <div class="form-grid cols-4">
                ${[['jokerFifty', 'Joker 50/50 (QCM)'], ['jokerSecond', 'Joker deuxième chance'], ['jokerTime', 'Joker temps (+10 s)'], ['jokerHint', 'Joker indice'], ['jokerSteal', 'Joker vol'], ['jokerShield', 'Joker bouclier']].map(([k, l]) => `
                <label class="f"><span class="f-label">${l}</span>
                    <select class="input" ${bind('quiz', '', 'settings.' + k, 'intnull')}>
                        ${[['', "Réglage de l'animateur"], ['0', 'Désactivé'], ['1', '1 par ' + words().one], ['2', '2 par ' + words().one], ['3', '3 par ' + words().one]].map(([v, t]) => `<option value="${v}" ${String(s[k] == null ? '' : s[k]) === v ? 'selected' : ''}>${t}</option>`).join('')}
                    </select></label>`).join('')}
                <label class="f"><span class="f-label">Grand pari final</span>
                    <select class="input" ${bind('quiz', '', 'settings.finalBet', 'intnull')}>
                        ${[['', "Réglage de l'animateur"], ['0', 'Non'], ['1', 'Oui : paris sur la dernière question']].map(([v, t]) => `<option value="${v}" ${String(s.finalBet == null ? '' : s.finalBet) === v ? 'selected' : ''}>${t}</option>`).join('')}
                    </select></label>
            </div>
            <p class="hint">${specialsSummary(quiz)}</p>
        </section>

        ${empty ? '' : compositionsPanelHtml(quiz) + wheelPanelHtml(quiz)}
        </details>
    `;
}

// Réglages de la partie (barème, jokers, compositions, roue) : repliés par défaut, l'auteur choisit
const ADV_KEY = 'qpa_ed_adv';
function advSettingsOpen() {
    const d = document.getElementById('adv-settings');
    if (d) return d.open;          // vue redessinée : on garde l'état affiché
    try { return localStorage.getItem(ADV_KEY) === '1'; } catch (e) { return false; }
}
document.addEventListener('toggle', e => {
    if (e.target && e.target.id === 'adv-settings') { try { localStorage.setItem(ADV_KEY, e.target.open ? '1' : '0'); } catch (err) { /* stockage plein */ } }
}, true);
function advSettingsSummary(quiz) {
    const s = quiz.settings;
    const parts = [quiz.scoring && quiz.scoring.mode === 'percent' ? `barème sur ${quiz.scoring.total}` : 'points des questions'];
    const jokers = ['jokerFifty', 'jokerSecond', 'jokerTime', 'jokerHint', 'jokerSteal', 'jokerShield'].filter(k => s[k] > 0).length;
    parts.push(jokers ? `${plural(jokers, 'joker')} prévu${jokers > 1 ? 's' : ''}` : "jokers de l'animateur");
    const comps = (quiz.compositions || []).length;
    if (comps) parts.push(plural(comps, 'composition'));
    if (quiz.wheel && quiz.wheel.events && quiz.wheel.events.length) parts.push('roue personnalisée');
    return 'Temps du buzzer · ' + parts.join(' · ');
}

// --- Compositions de partie : versions toutes faites du quiz, choisies d'un clic le soir (js/game-setup.js)
function compositionSummary(quiz, comp) {
    const m = gsModel(gsEditorCtx(quiz, comp.setup, planTeams));
    if (!m) return 'Ajoutez des questions pour composer une partie.';
    const preset = m.presets.find(p => p.id === m.preset);
    const tags = m.tags.filter(t => t.on).map(t => t.tag);
    return [plural(m.total, 'question') + (m.perTheme.length ? ' + à la carte' : ''), `≈ ${m.minutes} min`, preset ? preset.label : `${m.diff.join(' / ')} %`,
        tags.length ? 'mots-clés : ' + tags.join(', ') : '', m.statsDiff ? "difficulté d'après les parties" : ''].filter(Boolean).join(' · ');
}

function compositionsPanelHtml(quiz) {
    const comps = quiz.compositions || [];
    const rows = comps.map(c => `
        <div class="comp-row">
            <input class="input comp-name" ${bind('comp', c.id, 'name', 'text')} value="${valueAttr(c.name)}" placeholder="ex. Soirée enfants (20 min)" maxlength="60" aria-label="Nom de la composition">
            <span class="comp-sum muted">${esc(compositionSummary(quiz, c))}</span>
            <span class="tools">
                <button type="button" class="btn btn-secondary btn-xs" data-act="comp-edit" data-id="${c.id}">Régler</button>
                <button type="button" class="btn btn-ghost btn-xs" data-act="comp-dup" data-id="${c.id}">Dupliquer</button>
                <button type="button" class="btn btn-ghost btn-xs danger" data-act="comp-del" data-id="${c.id}">Supprimer</button>
            </span>
        </div>`).join('');
    return `
        <section class="panel">
            <div class="panel-head"><span class="eyebrow">Avant la partie</span><h2>Compositions de partie</h2></div>
            <p class="hint">Des versions toutes faites du quiz : nombre de questions ou durée, manches gardées, mots-clés, difficulté (ex. « Enfants, 20 min », « Club, soirée complète »). Le soir, l'animateur la choisit d'un clic dans « Composer la partie » (écran des règles ou télécommande), et peut encore l'ajuster.</p>
            <div class="comp-list">${rows || '<p class="empty">Aucune composition : la partie se joue telle que le quiz est écrit.</p>'}</div>
            ${comps.length < 20 ? `<button type="button" class="btn btn-secondary btn-sm" data-act="comp-add">${ICON.plus} Ajouter une composition</button>` : ''}
        </section>`;
}

// --- Roue des événements du quiz : cases modifiables (absent = roue par défaut, la même pour tous les quiz)
function wheelOptions(map, value) {
    return Object.keys(map).map(k => `<option value="${esc(k)}" ${String(value) === String(k) ? 'selected' : ''}>${esc(map[k].label || map[k])}</option>`).join('');
}

function wheelRowHtml(e, i, n) {
    const f = QF.WHEEL_EFFECTS[e.effect].fields;
    const W = (path, kind) => bind('wheel', e.id, path, kind, 'data-refresh="wheel"');
    const params = [];
    if (f.includes('target')) params.push(`<label class="f"><span>Qui</span><select class="input" ${W('target', 'text')}>${wheelOptions(QF.WHEEL_TARGETS, e.target)}</select></label>`);
    if (f.includes('from')) params.push(`<label class="f"><span>Qui donne</span><select class="input" ${W('from', 'text')}>${wheelOptions(QF.WHEEL_ONE, e.from)}</select></label>`);
    if (f.includes('to')) params.push(`<label class="f"><span>Qui reçoit</span><select class="input" ${W('to', 'text')}>${wheelOptions(QF.WHEEL_ONE, e.to)}</select></label>`);
    if (f.includes('amount')) {
        const pct = e.unit === 'pct', tr = e.effect === 'transfer';
        params.push(`<label class="f wheel-amount"><span>${tr ? 'Combien' : 'Combien (− = perdre)'}</span><input class="input" type="number" step="${pct ? 5 : 5}" min="${tr ? 1 : (pct ? -100 : -1000)}" max="${pct ? 100 : 1000}" value="${valueAttr(e.amount)}" ${W('amount', 'int')}></label>`);
    }
    if (f.includes('unit')) params.push(`<label class="f"><span>En</span><select class="input" ${W('unit', 'text')}>${wheelOptions({ pts: 'points', pct: '% du score' }, e.unit)}</select></label>`);
    if (f.includes('who')) params.push(`<label class="f"><span>Qui</span><select class="input" ${W('who', 'text')}>${wheelOptions(QF.WHEEL_SWAP, e.who)}</select></label>`);
    if (f.includes('factor')) params.push(`<label class="f"><span>Points</span><select class="input" ${W('factor', 'int')}>${wheelOptions({ 2: '×2', 3: '×3' }, e.factor)}</select></label>`);
    const auto = QF.wheelEventDesc(Object.assign({}, e, { desc: '' }));
    return `
        <div class="wheel-row" data-wheel-row="${e.id}">
            <input class="input wheel-emoji" ${W('emoji', 'text')} value="${valueAttr(e.emoji)}" maxlength="8" aria-label="Emoji">
            <input class="input wheel-label" ${W('label', 'text')} value="${valueAttr(e.label)}" maxlength="40" placeholder="Nom de la case" aria-label="Nom de la case">
            <span class="tools">
                <button type="button" class="btn btn-ghost btn-xs" data-act="wheel-move" data-id="${e.id}" data-delta="-1" ${i === 0 ? 'disabled' : ''} aria-label="Monter">↑</button>
                <button type="button" class="btn btn-ghost btn-xs" data-act="wheel-move" data-id="${e.id}" data-delta="1" ${i === n - 1 ? 'disabled' : ''} aria-label="Descendre">↓</button>
                <button type="button" class="btn btn-ghost btn-xs danger" data-act="wheel-del" data-id="${e.id}">Supprimer</button>
            </span>
            <div class="wheel-params">
                <label class="f wheel-effect"><span>Effet</span><select class="input" ${W('effect', 'text')}>${wheelOptions(QF.WHEEL_EFFECTS, e.effect)}</select></label>
                ${params.join('')}
            </div>
            <label class="f wheel-desc"><span>Texte affiché</span><input class="input" ${W('desc', 'text')} value="${valueAttr(e.desc)}" maxlength="160" placeholder="${valueAttr(auto)}" data-wheel-auto="${e.id}"></label>
        </div>`;
}

function wheelPanelHtml(quiz) {
    const custom = !!(quiz.wheel && Array.isArray(quiz.wheel.events) && quiz.wheel.events.length);
    const events = QF.wheelEventsOf(quiz);
    const rounds = quiz.rounds.filter(r => r.wheel);
    const list = custom
        ? `<div class="wheel-list">${events.map((e, i) => wheelRowHtml(e, i, events.length)).join('')}</div>
           <div class="wheel-actions">
               ${events.length < QF.WHEEL_MAX ? `<button type="button" class="btn btn-secondary btn-sm" data-act="wheel-add">${ICON.plus} Ajouter une case</button>` : ''}
               <button type="button" class="btn btn-ghost btn-sm" data-act="wheel-reset">Revenir à la roue par défaut</button>
           </div>`
        : `<ul class="wheel-default">${events.map(e => `<li><b>${esc(e.emoji)} ${esc(e.label)}</b> <span class="muted">${esc(QF.wheelEventDesc(e))}</span></li>`).join('')}</ul>
           <button type="button" class="btn btn-secondary btn-sm" data-act="wheel-custom">✏️ Personnaliser la roue de ce quiz</button>`;
    return `
        <section class="panel" id="wheel-panel">
            <div class="panel-head"><span class="eyebrow">Entre deux manches</span><h2>🎡 Roue des événements</h2></div>
            <p class="hint">La roue tourne avant les manches cochées « Roue des événements » (${rounds.length ? rounds.map(r => '« ' + esc(r.title || TYPES[r.type].label) + ' »').join(', ') : 'aucune pour l\'instant'}) ; l'animateur peut aussi la lancer depuis la télécommande entre deux manches (si « Roue des événements » est activée dans les Paramètres). ${custom ? `Roue de ce quiz : ${plural(events.length, 'case')} (${QF.WHEEL_MAX} au plus). Les cases impossibles le soir (jokers sans jokers, rattrapage à moins de 3 équipes…) sont retirées toutes seules.` : 'Ce quiz utilise la <b>roue par défaut</b> :'}</p>
            <div class="wheel-editor">
                <div class="wheel-side">
                    <div class="wheel-preview" id="wheel-preview">${QF.wheelSvg(events)}</div>
                    <button type="button" class="btn btn-ghost btn-sm" data-act="wheel-test">🎡 Faire tourner</button>
                    <p class="hint wheel-test-out" id="wheel-test-out" aria-live="polite"></p>
                </div>
                <div class="wheel-main">${list}</div>
            </div>
        </section>`;
}

// Après une modification : cases remises en ordre (effet changé = nouveaux réglages), aperçu et textes à jour
function refreshWheelPanel(el, final) {
    const w = state.quiz.wheel;
    if (!w) return;
    const structural = el && el.tagName === 'SELECT';
    if (final || structural) {
        w.events.forEach((e, i) => {
            const n = QF.normalizeWheelEvent(e);
            Object.keys(e).forEach(k => delete e[k]);
            Object.assign(e, n);
        });
    }
    if (structural) {
        const panel = document.getElementById('wheel-panel');
        if (panel) panel.outerHTML = wheelPanelHtml(state.quiz);
        return;
    }
    const preview = document.getElementById('wheel-preview');
    if (preview) preview.innerHTML = QF.wheelSvg(w.events.map(e => QF.normalizeWheelEvent(e)));
    w.events.forEach(e => {
        const input = document.querySelector(`[data-wheel-auto="${e.id}"]`);
        if (input) input.placeholder = QF.wheelEventDesc(Object.assign(QF.normalizeWheelEvent(e), { desc: '' }));
    });
}

// Spéciaux prévus dans le quiz (questions bonus ou pariées, manches en duel)
function specialsSummary(quiz) {
    const qs = quiz.rounds.flatMap(r => QF.roundQuestions(r));
    const bonus = qs.filter(q => q.special === 'bonus').length, bet = qs.filter(q => q.special === 'bet').length;
    const allin = qs.filter(q => q.special === 'allin').length, hints = qs.filter(q => q.hint).length;
    const duels = quiz.rounds.filter(r => r.duel).length, sudden = quiz.rounds.filter(r => r.sudden).length, catchup = quiz.rounds.filter(r => r.catchup).length;
    const n = (k, one, many) => k ? `${k} ${k > 1 ? many : one}` : '';
    const parts = [n(bonus, 'question bonus ×2', 'questions bonus ×2'), n(bet, 'question pariée', 'questions pariées'), n(allin, 'question tout ou rien', 'questions tout ou rien'),
        n(hints, 'indice', 'indices'), n(duels, 'manche en duel', 'manches en duel'), n(sudden, 'manche en mort subite', 'manches en mort subite'), n(catchup, 'manche de rattrapage', 'manches de rattrapage')].filter(Boolean);
    return (parts.length ? 'Prévu : ' + parts.join(', ') + '. ' : '') + "Bonus ×2, pari, tout ou rien et indice : dans chaque question (« Plus d'options »). Duel, mort subite, rattrapage : dans chaque manche. Désactivés dans les Paramètres le soir, ils sont ignorés.";
}

// --- Barème : poids de chaque manche dans la partie
let planTeams = 6;   // Nombre d'équipes supposé (le maximum d'une manche À la carte en dépend)

function fmtPts(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }

// Valeur moyenne d'une question de la manche pendant la partie (coefficient compris)
function planQuestionValue(round, row) {
    const qs = QF.roundQuestions(round);
    if (!qs.length) return '-';
    const avg = qs.reduce((t, q) => t + QF.scaledPoints(QF.questionPoints(q), row.coef), 0) / qs.length;
    return `≈ ${fmtPts(avg)} pts`;
}

function scoringPanelHtml(quiz) {
    const sc = quiz.scoring;
    const percent = sc.mode === 'percent';
    const plan = QF.scoringPlan(quiz, planTeams);
    const real = typeof realRoundShares === 'function' ? realRoundShares(quiz, plan, planTeams) : null;
    const rows = quiz.rounds.map((r, i) => {
        const p = plan.rows[i];
        return `<tr>
            <td><span class="plan-round"><span class="round-num">${i + 1}</span><span class="plan-title">${esc(r.title) || 'Sans titre'}</span><span class="type-chip type-${r.type}">${TYPES[r.type].short}</span>${r.duel ? '<span class="plan-flag" title="Seules 2 équipes jouent cette manche">⚔ duel</span>' : r.catchup ? '<span class="plan-flag" title="Seule la moitié la moins bien classée joue">🛟 rattrapage</span>' : ''}</span></td>
            <td class="num" data-plan="max-${r.id}">${p.max ? fmtPts(p.max) : '-'}</td>
            ${percent ? `<td class="num"><input class="input plan-weight" type="number" min="0" max="100" placeholder="auto" aria-label="Poids de la manche ${i + 1} (%)" ${bind('round', r.id, 'weight', 'intnull', 'data-refresh="scoring"')} value="${valueAttr(r.weight)}"></td>` : ''}
            <td><span class="plan-share"><span class="plan-bar"><i data-plan="bar-${r.id}" style="width:${p.share.toFixed(1)}%"></i></span><b data-plan="share-${r.id}">${Math.round(p.share)} %</b></span></td>
            ${percent ? `<td class="num" data-plan="q-${r.id}">${planQuestionValue(r, p)}</td>` : ''}
            ${real ? `<td class="num" data-plan="real-${r.id}">${realCell(real, r.id, p.share)}</td>` : ''}
        </tr>`;
    }).join('');
    return `
        <section class="panel" id="scoring-panel">
            <div class="panel-head"><span class="eyebrow">Barème</span><h2>Poids des manches</h2></div>
            <div class="form-grid cols-4">
                <div class="f f-wide"><span class="f-label">Calcul du score</span>
                    <div class="seg">
                        ${Object.entries(QF.SCORING_MODES).map(([k, l]) => segBtn('quiz', '', 'scoring.mode', k, l, sc.mode, 'str', 'main')).join('')}
                    </div>
                    <small class="hint">${percent
                        ? `Chaque manche compte pour une part de la partie, notée sur le total ci-contre. Les points des questions (10, 20, 30 ou libres) sont multipliés pour que chaque manche pèse sa part. Poids vide : part égale de ce qui reste.`
                        : `Les points des questions (facile 10, moyenne 20, difficile 30, ou points libres) s'additionnent tels quels. La part de chaque manche dépend alors de son nombre de questions.`}</small></div>
                ${percent ? `<label class="f"><span class="f-label">Partie notée sur</span>
                    <input class="input" type="number" min="10" max="100000" ${bind('quiz', '', 'scoring.total', 'int', 'data-refresh="scoring"')} value="${sc.total}"><small class="hint">points au maximum</small></label>` : ''}
                <label class="f"><span class="f-label">${words().one === 'joueur' ? 'Joueurs prévus' : 'Équipes prévues'}</span>
                    <input class="input" type="number" min="1" max="60" id="plan-teams" value="${planTeams}"><small class="hint">pour le calcul (À la carte en dépend)</small></label>
            </div>
            ${quiz.rounds.length ? `
            <table class="plan-table">
                <thead><tr><th>Manche</th><th class="num" title="Ce qu'un${words().one === 'joueur' ? '' : 'e'} ${words().one} gagne en répondant juste à tout (sans bonus ni vol), en points des questions">Maximum</th>${percent ? '<th class="num">Poids (%)</th>' : ''}<th>Part de la partie</th>${percent ? '<th class="num" title="Valeur moyenne d\'une question de la manche pendant la partie">Une question</th>' : ''}${real ? '<th class="num" title="Part des points vraiment gagnés dans cette manche, d\'après les parties jouées sur cet ordinateur">Réel</th>' : ''}</tr></thead>
                <tbody>${rows}</tbody>
            </table>
            <p class="hint" data-plan="note">${planNote(plan)}</p>
            ${real ? `<p class="hint">« Réel » : part des points vraiment gagnés par un${words().one === 'joueur' ? '' : 'e'} ${words().one} dans chaque manche, d'après les parties jouées sur cet ordinateur (${planTeams} ${words().many}). Une manche qui gagne beaucoup moins que prévu peut recevoir un peu plus de poids.</p>` : ''}
            <div class="plan-actions"><button class="btn btn-ghost btn-xs" data-act="calibrate" title="Facile si 70 % de réussite et plus, difficile sous 35 %">Ajuster les difficultés d'après les parties jouées</button></div>` : ''}
        </section>`;
}

// Cellule « Réel » : part mesurée, en couleur si elle s'écarte beaucoup de la part prévue
function realCell(real, id, planned) {
    if (real[id] == null) return '<span class="muted" title="Pas encore jouée sur cet ordinateur">-</span>';
    const v = real[id], gap = v - planned;
    const cls = Math.abs(gap) >= 10 ? (gap < 0 ? ' real-low' : ' real-high') : '';
    return `<span class="real-share${cls}">${Math.round(v)} %</span>`;
}

function planNote(plan) {
    if (!plan.percent) return `Total : ${fmtPts(plan.total)} points si un${words().one === 'joueur' ? '' : 'e'} ${words().one} répondait juste à tout. Au buzzer, ${words().one === 'joueur' ? 'un seul joueur' : 'une seule équipe'} marque par question : ces manches rapportent moins en pratique que celles où tout le monde répond sur son téléphone.`;
    return (plan.normalized ? `<b>Les poids font ${plan.setSum} % : ils sont ramenés à 100 %.</b> ` : '')
        + `Partie notée sur ${fmtPts(plan.total)} points. Bonus ×2, tout ou rien, paris et vols s'ajoutent. Au buzzer, ${words().one === 'joueur' ? 'un seul joueur' : 'une seule équipe'} marque par question : donnez un peu plus de poids à ces manches si elles doivent compter autant.`;
}

// Mise à jour du tableau sans tout réafficher (on garde le champ en cours de saisie)
function refreshScoringPlan() {
    const quiz = state.quiz;
    const plan = QF.scoringPlan(quiz, planTeams);
    const real = typeof realRoundShares === 'function' ? realRoundShares(quiz, plan, planTeams) : null;
    const set = (k, v, prop) => document.querySelectorAll(`[data-plan="${k}"]`).forEach(e => { if (prop) e.style.width = v; else e.innerHTML = v; });
    quiz.rounds.forEach((r, i) => {
        const p = plan.rows[i];
        set('max-' + r.id, p.max ? fmtPts(p.max) : '-');
        set('share-' + r.id, Math.round(p.share) + ' %');
        set('bar-' + r.id, p.share.toFixed(1) + '%', true);
        set('q-' + r.id, planQuestionValue(r, p));
        if (real) set('real-' + r.id, realCell(real, r.id, p.share));
    });
    set('note', planNote(plan));
}

document.addEventListener('input', e => {
    if (e.target.id !== 'plan-teams') return;
    const n = Math.round(Number(e.target.value));
    if (n >= 1 && n <= 60) { planTeams = n; refreshScoringPlan(); }
});

// --- Vue d'une manche
function roundViewHtml(round) {
    const t = TYPES[round.type];
    const idx = state.quiz.rounds.indexOf(round);
    const st = round.settings;
    const total = QF.roundQuestions(round).length;
    const w = words();

    let settings = '';
    let opts = '';      // Options à cocher (tuiles)
    if (!round.themes) {
        settings += `
            <div class="f"><span class="f-label">Questions jouées</span>
                <div class="seg">
                    ${segBtn('round', round.id, 'draw.mode', 'all', 'Toutes', round.draw.mode, 'str', 'main')}
                    ${segBtn('round', round.id, 'draw.mode', 'random', 'Tirage au sort', round.draw.mode, 'str', 'main')}
                </div>
            </div>
            ${round.draw.mode === 'random' ? `
            <label class="f"><span class="f-label">Nombre tiré</span>
                <input class="input" type="number" min="1" max="500" ${bind('round', round.id, 'draw.count', 'int', 'data-refresh="side"')} value="${round.draw.count}">
                <small class="hint">Équilibré : 1/3 de chaque difficulté (sur ${total} question${total > 1 ? 's' : ''})</small></label>` : ''}
            ${orderSegHtml(round, 'Ordre des questions')}`;
    } else if (round.type === 'grid') {
        const rows = Math.max(0, ...round.themes.map(t => st.perTheme > 0 ? Math.min(st.perTheme, t.questions.length) : t.questions.length));
        settings += `
            <label class="f"><span class="f-label">Cases par thème</span>
                <input class="input" type="number" min="0" max="10" ${bind('round', round.id, 'settings.perTheme', 'int')} value="${st.perTheme}">
                <small class="hint">0 = toutes les questions du thème. Grille actuelle : ${plural(round.themes.length, 'colonne')} × ${plural(rows, 'ligne')}.</small></label>
            <div class="f f-wide"><span class="f-label">Qui choisit la première case</span>
                <div class="seg">
                    ${Object.entries(QF.GRID_FIRST).map(([k, l]) => segBtn('round', round.id, 'settings.first', k, l, st.first || 'lowest', 'str', 'main')).join('')}
                </div>
                <small class="hint">Ensuite, ${w.one === 'joueur' ? 'le joueur' : "l'équipe"} qui trouve la bonne réponse choisit la case suivante. Chaque case vaut les points de sa question (Facile 10, Moyenne 20, Difficile 30 ou points libres) ; les cases sont rangées de la plus petite à la plus grande.</small></div>
            ${orderSegHtml(round, 'Ordre des questions dans chaque thème')}`;
    } else {
        settings += `
            <label class="f"><span class="f-label">Questions par thème</span>
                <input class="input" type="number" min="0" max="50" ${bind('round', round.id, 'settings.perTheme', 'int')} value="${st.perTheme}">
                <small class="hint">0 = toutes les questions du thème</small></label>
            <label class="f"><span class="f-label">Maximum au total</span>
                <input class="input" type="number" min="1" max="300" ${bind('round', round.id, 'settings.maxTotal', 'int')} value="${st.maxTotal}">
                <small class="hint">Le nombre par thème baisse s'il y a beaucoup de ${w.many}</small></label>
            <div class="f f-wide"><span class="f-label">Ordre de choix des thèmes</span>
                <div class="seg">
                    ${Object.entries(QF.ORDER_MODES).map(([k, l]) => segBtn('round', round.id, 'settings.order', k, l, st.order, 'str', 'main')).join('')}
                </div>
                <small class="hint">D'après le classement à la fin de la manche précédente. En cas d'égalité, une question de départage.</small></div>
            ${orderSegHtml(round, 'Ordre des questions dans chaque thème')}`;
        opts += `
            <label class="f check opt-tile"><input type="checkbox" ${bind('round', round.id, 'settings.steal', 'bool')} ${st.steal ? 'checked' : ''}>
                <span><b>Vol autorisé</b><small class="hint">En cas d'erreur, les autres peuvent buzzer</small></span></label>`;
    }
    if (state.quiz.scoring && state.quiz.scoring.mode === 'percent') {
        const p = QF.scoringPlan(state.quiz, planTeams).rows[idx];
        settings += `
            <label class="f"><span class="f-label">Poids dans la partie (%)</span>
                <input class="input" type="number" min="0" max="100" placeholder="auto" ${bind('round', round.id, 'weight', 'intnull', 'data-refresh="scoring"')} value="${valueAttr(round.weight)}">
                <small class="hint">Part réelle : <b data-plan="share-${round.id}">${Math.round(p.share)} %</b> · une question <span data-plan="q-${round.id}">${planQuestionValue(round, p)}</span></small></label>`;
    }
    if (round.type === 'mixed') {
        settings += `
            <div class="f"><span class="f-label">Effet des images à dévoiler</span>
                <div class="seg">
                    ${Object.entries(QF.REVEAL_MODES).map(([k, l]) => segBtn('round', round.id, 'settings.revealMode', k, l, st.revealMode, 'str', 'main')).join('')}
                </div>
                <small class="hint">Temps de réponse : celui de chaque type, modifiable par question.</small></div>`;
    }
    if (t.buzzer || round.type === 'mixed') {
        const neg = st.negative == null || st.negative === '' ? 'auto' : String(st.negative);
        settings += `
            <div class="f f-wide"><span class="f-label">Mauvaise réponse au buzzer</span>
                <div class="seg">
                    ${[['auto', 'Comme le jeu'], ['0', 'Sans pénalité'], ['1', '−10 points'], ['2', '− les points']].map(([k, l]) => segBtn('round', round.id, 'settings.negative', k, l, neg, 'str', 'main')).join('')}
                </div>
                <small class="hint">« Comme le jeu » : réglage « Mauvaise réponse » des Paramètres de l'écran de jeu.</small></div>`;
    }
    if (round.type === 'reveal') {
        settings += `
            <div class="f"><span class="f-label">Effet</span>
                <div class="seg">
                    ${Object.entries(QF.REVEAL_MODES).map(([k, l]) => segBtn('round', round.id, 'settings.revealMode', k, l, st.revealMode, 'str', 'main')).join('')}
                </div>
                <small class="hint">${st.revealMode === 'zoom' ? "L'image part d'un détail très zoomé et se dézoome." : "L'image part très floue et devient nette."}</small></div>
            <label class="f"><span class="f-label">Durée du dévoilement (s)</span>
                <input class="input" type="number" min="3" max="300" ${bind('round', round.id, 'settings.duration', 'int')} value="${st.duration}">
                <small class="hint">L'image est nette à la fin ; le dévoilement s'arrête pendant qu'une ${w.one} répond.</small></label>`;
    }
    if (t.perQuestionTime) {
        settings += `
            <label class="f"><span class="f-label">Temps pour répondre (s)</span>
                <input class="input" type="number" min="3" max="300" ${bind('round', round.id, 'settings.duration', 'int')} value="${st.duration}">
                <small class="hint">Par défaut, modifiable par question</small></label>`;
    }
    if ('speedBonus' in st) {
        opts += `
            <label class="f check opt-tile"><input type="checkbox" ${bind('round', round.id, 'settings.speedBonus', 'bool', 'data-refresh="main"')} ${st.speedBonus ? 'checked' : ''}>
                <span><b>Bonus de rapidité</b><small class="hint">Plus on répond vite, plus on gagne de points</small></span></label>`;
        if (st.speedBonus) settings += `
            <label class="f"><span class="f-label">Au plus lent (%)</span>
                <input class="input" type="number" min="0" max="100" step="5" ${bind('round', round.id, 'settings.speedFloor', 'int')} value="${st.speedFloor == null ? 50 : st.speedFloor}">
                <small class="hint">Part des points à la dernière seconde (100 = la vitesse ne compte pas)</small></label>`;
    }
    if ('shuffleChoices' in st) {
        opts += `
            <label class="f check opt-tile"><input type="checkbox" ${bind('round', round.id, 'settings.shuffleChoices', 'bool')} ${st.shuffleChoices ? 'checked' : ''}>
                <span><b>Mélanger les propositions</b><small class="hint">L'ordre A, B, C, D change à chaque partie</small></span></label>`;
    }
    const specials = `
            <div class="f f-wide"><span class="f-label">⚔ Manche en duel</span>
                <div class="seg">
                    ${Object.entries(QF.DUEL_MODES).map(([k, l]) => segBtn('round', round.id, 'duel', k, l, round.duel || '', 'str', 'main')).join('')}
                </div>
                <small class="hint">${round.duel ? `Seules deux ${w.many} jouent cette manche, les autres regardent (classement au début de la manche ; il faut au moins 3 ${w.many}).` : `Toutes les ${w.many} jouent.`}</small></div>
            <label class="f check opt-tile"><input type="checkbox" ${bind('round', round.id, 'wheel', 'bool')} ${round.wheel ? 'checked' : ''}>
                <span><b>🎡 Roue des événements</b><small class="hint">La roue tourne juste avant cette manche (événements choisis dans « Le quiz »)</small></span></label>
            <label class="f check opt-tile"><input type="checkbox" ${bind('round', round.id, 'sudden', 'bool')} ${round.sudden ? 'checked' : ''}>
                <span><b>💀 Mort subite</b><small class="hint">Une erreur et l'${w.one === 'joueur' ? 'joueur' : 'équipe'} ne joue plus jusqu'à la fin de la manche</small></span></label>
            <label class="f check opt-tile"><input type="checkbox" ${bind('round', round.id, 'catchup', 'bool')} ${round.catchup ? 'checked' : ''}>
                <span><b>🛟 Rattrapage</b><small class="hint">Seule la moitié la moins bien classée joue (au moins 3 ${w.many})</small></span></label>`;

    let list;
    if (round.themes) {
        const themes = round.themes.map((theme, ti) => `
            <section class="theme-block" id="theme-${theme.id}">
                <header class="theme-head">
                    <span class="theme-num">${ti + 1}</span>
                    <input class="input theme-name" ${bind('theme', theme.id, 'name', 'text', 'data-refresh="side"')} value="${valueAttr(theme.name)}" placeholder="Nom du thème" maxlength="60">
                    <span class="muted">${plural(theme.questions.length, 'question')}</span>
                    <span class="tools">
                        <button class="icon-btn" data-act="theme-move" data-id="${theme.id}" data-delta="-1" title="Monter" ${ti === 0 ? 'disabled' : ''}>${ICON.up}</button>
                        <button class="icon-btn" data-act="theme-move" data-id="${theme.id}" data-delta="1" title="Descendre" ${ti === round.themes.length - 1 ? 'disabled' : ''}>${ICON.down}</button>
                        <button class="btn btn-ghost btn-xs danger" data-act="theme-del" data-id="${theme.id}">Supprimer</button>
                    </span>
                </header>
                <div class="q-list">${theme.questions.map((q, i) => questionCardHtml(q, i, round)).join('')}</div>
                <button class="btn btn-ghost btn-sm add-q" data-act="add-question" data-id="${round.id}" data-theme="${theme.id}">${ICON.plus} Question dans « ${esc(theme.name) || 'ce thème'} »</button>
            </section>`).join('');
        list = `${themes || '<p class="empty">Aucun thème. Ajoutez-en un pour commencer.</p>'}
            <button class="btn btn-secondary" data-act="add-theme" data-id="${round.id}">${ICON.plus} Ajouter un thème</button>`;
    } else {
        const addBtn = round.type === 'mixed'
            ? `<div class="add-q-types"><span class="f-label">${ICON.plus} Ajouter une question :</span>${QF.MIX_TYPES.map(k => `<button type="button" class="type-chip type-${k}" data-act="add-question" data-id="${round.id}" data-qtype="${k}" title="${esc(TYPES[k].desc)}">${TYPES[k].short}</button>`).join('')}</div>`
            : `<button class="btn btn-secondary" data-act="add-question" data-id="${round.id}">${ICON.plus} Ajouter une question</button>`;
        list = `<div class="q-list">${round.questions.map((q, i) => questionCardHtml(q, i, round)).join('') || '<p class="empty">Aucune question pour l\'instant.</p>'}</div>
            ${addBtn}`;
    }

    return `
        <section class="panel round-panel">
            <div class="round-top">
                <span class="eyebrow">Manche ${idx + 1}</span>
                <span class="type-chip type-${round.type}">${t.label}</span>
                <span class="tools">
                    <button class="btn btn-secondary btn-xs" data-act="round-test" data-id="${round.id}" title="Jouer cette manche en entraînement, avec des équipes fictives">Tester cette manche</button>
                    <button class="btn btn-ghost btn-xs" data-act="round-dup" data-id="${round.id}">Dupliquer</button>
                    <button class="btn btn-ghost btn-xs danger" data-act="round-del" data-id="${round.id}">Supprimer la manche</button>
                </span>
            </div>
            <input class="input title-input" ${bind('round', round.id, 'title', 'text', 'data-refresh="side"')} value="${valueAttr(round.title)}" placeholder="Titre de la manche" maxlength="80">
            <p class="type-desc">${t.desc}</p>
            <details class="round-settings" data-rs="${round.id}" ${roundSettingsOpen(round, total) ? 'open' : ''}>
            <summary class="rs-summary"><span class="rs-title">Réglages de la manche</span><span class="rs-sub">${esc(roundSettingsSummary(round, total, specials))}</span></summary>
            <details class="rs-sub-group" data-sg="${round.id}:txt" ${subGroupOpen(round.id + ':txt', !!(round.intro || round.rules)) ? 'open' : ''}>
            <summary class="sub-head">Textes de la manche <span class="sub-note">${round.intro || round.rules ? [round.intro ? 'introduction' : '', round.rules ? 'règle' : ''].filter(Boolean).join(' et ') : 'introduction et règle automatiques'}</span></summary>
            <div class="form-grid">
                <label class="f f-wide"><span class="f-label">Texte d'introduction <span class="muted">(affiché avant la manche, facultatif)</span></span>
                    <textarea class="input" rows="2" ${bind('round', round.id, 'intro')} maxlength="600" placeholder="ex. Attention, chaque bonne réponse rapporte double !">${esc(round.intro)}</textarea></label>
                <label class="f f-wide"><span class="f-label">Règle de la manche <span class="muted">(écran des règles et début de manche ; vide = explication automatique)</span></span>
                    <textarea class="input" rows="2" ${bind('round', round.id, 'rules')} maxlength="400" placeholder="ex. Chaque équipe a droit à un seul essai ; une mauvaise réponse coûte 10 points.">${esc(round.rules || '')}</textarea></label>
            </div>
            </details>
            <h3 class="sub-head">Déroulé</h3>
            <div class="form-grid cols-4 settings-row">${settings}</div>
            ${opts ? `<h3 class="sub-head">Options</h3><div class="opt-grid">${opts}</div>` : ''}
            <details class="rs-sub-group" data-sg="${round.id}:sp" ${subGroupOpen(round.id + ':sp', roundSpecialsOn(round)) ? 'open' : ''}>
            <summary class="sub-head">Spéciaux de la manche <span class="sub-note">${esc(roundSpecialsLabel(round))}</span></summary>
            <div class="opt-grid">${specials}</div>
            </details>
            </details>
        </section>

        <section class="questions-section">
            <div class="list-head">
                <h2>${round.themes ? 'Thèmes' : 'Questions'} <span class="muted">(${total} question${total > 1 ? 's' : ''})</span></h2>
                <span class="tools">
                    ${!round.themes && round.type !== 'mixed' ? `<button class="btn btn-secondary btn-xs" data-act="add-question" data-id="${round.id}" title="Ajouter une question (Ctrl + Entrée)">${ICON.plus} Question</button>` : ''}
                    <button class="btn btn-ghost btn-xs" data-act="library" data-id="${round.id}" title="Reprendre des questions d'un autre quiz (.zip)">Importer d'un autre quiz</button>
                    <button class="btn btn-ghost btn-xs" data-act="expand-all" data-id="${round.id}">Tout déplier</button>
                    <button class="btn btn-ghost btn-xs" data-act="collapse-all">Tout replier</button>
                </span>
            </div>
            ${list}
        </section>
    `;
}

// Réglages de la manche repliables : ouverts pour une manche vide, puis comme l'auteur les a laissés
const roundSettingsState = new Map();
function roundSettingsOpen(round, total) {
    return roundSettingsState.has(round.id) ? roundSettingsState.get(round.id) : total === 0;
}
document.addEventListener('toggle', e => {
    const d = e.target;
    if (d && d.classList && d.classList.contains('round-settings')) roundSettingsState.set(d.dataset.rs, d.open);
}, true);
// Blocs repliables d'une manche (textes, spéciaux) : ouverts s'ils servent, puis comme l'auteur les a laissés
const subGroupState = new Map();
function subGroupOpen(key, def) { return subGroupState.has(key) ? subGroupState.get(key) : def; }
document.addEventListener('toggle', e => {
    const d = e.target;
    if (d && d.dataset && d.dataset.sg) subGroupState.set(d.dataset.sg, d.open);
}, true);
function roundSpecialsOn(round) { return !!(round.duel || round.wheel || round.sudden || round.catchup); }
function roundSpecialsLabel(round) {
    const on = [round.duel ? '⚔ duel' : '', round.wheel ? '🎡 roue' : '', round.sudden ? '💀 mort subite' : '', round.catchup ? '🛟 rattrapage' : ''].filter(Boolean);
    return on.length ? on.join(' · ') : 'aucun : duel, roue, mort subite, rattrapage';
}
function roundSettingsSummary(round, total, specials) {
    const parts = [];
    if (round.themes) parts.push(plural(round.themes.length, 'thème'));
    const played = QF.playedCount(round);
    parts.push(played < total ? `${played} jouée${played > 1 ? 's' : ''} sur ${total}` : plural(total, 'question'));
    if (round.draw && round.draw.order === 'shuffle') parts.push('ordre aléatoire');
    const sp = (specials.match(/\bchecked\b/g) || []).length + (round.duel ? 1 : 0);
    if (sp) parts.push(sp > 1 ? `${sp} spéciaux` : '1 spécial');
    if (round.intro) parts.push('intro');
    if (round.rules) parts.push('règle perso');
    return parts.join(' · ');
}

// --- Carte d'une question
function questionCardHtml(q, i, round) {
    const open = state.open.has(q.id);
    return `
        <article class="q-card ${open ? 'open' : ''}" id="card-${q.id}" data-qid="${q.id}">
            <header class="q-head" data-act="toggle-q" data-id="${q.id}" tabindex="0" aria-expanded="${open}">${cardHeadInner(q, i, round)}</header>
            ${open ? `<div class="q-body">${questionFormHtml(q, round)}</div>` : ''}
        </article>`;
}

function questionIssues(q, round) { return QF.validateQuestion(q, QF.questionType(q, round), hasImage); }

function cardHeadInner(q, i, round) {
    const list = questionIssues(q, round);
    const mixedChip = round.type === 'mixed' ? `<span class="type-chip q-type-chip type-${q.type}">${TYPES[q.type].short}</span>` : '';
    round = QF.effectiveRound(round, q);
    const blank = isBlankQuestion(q);
    const iss = { errors: blank ? 0 : list.filter(x => x.level === 'error').length, warnings: list.filter(x => x.level === 'warning').length };
    const answer = QF.answerText(q, round.type);
    const pts = QF.questionPoints(q);
    const badges = [];
    if (q.img && round.type !== 'image') badges.push('<span class="badge">Image</span>');
    if (q.media) badges.push(`<span class="badge">${/\.(mp4|webm|m4v)$/i.test(q.media) ? 'Vidéo' : 'Son'}</span>`);
    if (q.special === 'bonus') badges.push('<span class="badge badge-special">×2</span>');
    if (q.special === 'bet') badges.push('<span class="badge badge-special">🎲 Pariée</span>');
    if (q.special === 'allin') badges.push('<span class="badge badge-special">×3 Tout ou rien</span>');
    if (q.hint) badges.push('<span class="badge badge-special">💡</span>');
    if (round.type === 'image') badges.push(`<span class="badge">${q.variant === 'pin' ? 'Épingle' : `Grille ${q.grid.rows}×${q.grid.cols}`}</span>`);
    if (round.type === 'geo' && typeof geoMapOf === 'function') badges.push(`<span class="badge">⌖ ${esc(geoMapOf(q).label)}${q.place ? ' · ' + esc(q.place) : ''}</span>`);
    const skyType = QF.questionType(q, round);
    if (skyType === 'sky' && q.view) badges.push(`<span class="badge">✦ ${q.view.mode === 'fixed' ? 'Champ fixe ' + q.view.fov + '°' : q.view.mode === 'eyepiece' ? '🔭 Oculaire ' + q.view.fov + '°' : 'Carte libre'}</span>`);
    if (q.site && q.site.on && q.site.date) badges.push(`<span class="badge">🗓 ${esc(new Date(q.site.date).toLocaleDateString('fr-FR'))}${q.site.horizon ? ' · horizon' : ''}</span>`);
    (q.tags || []).slice(0, 3).forEach(t => badges.push(`<span class="badge badge-tag">#${esc(t)}</span>`));
    if (blank) badges.push('<span class="badge badge-todo">À compléter</span>');
    else if (iss.errors) badges.push(`<span class="badge badge-error">${plural(iss.errors, 'erreur')}</span>`);
    else if (iss.warnings) badges.push(`<span class="badge badge-warning">${plural(iss.warnings, 'remarque')}</span>`);
    const thumb = q.img && hasImage(q.img) ? `<img class="q-thumb" src="${imageUrl(q.img)}" alt="">` : '';
    return `
        <span class="q-num" draggable="true" title="Glisser vers une manche de la barre latérale">${i + 1}</span>
        ${thumb}
        <span class="diff-pill d${q.difficulty}" title="${QF.DIFFICULTY_LABELS[q.difficulty]}${q.points != null ? ', points libres' : ''}">${pts} pt${pts > 1 ? 's' : ''}${q.points != null ? '*' : ''}</span>
        <span class="q-summary">
            <span class="q-text">${mixedChip}${esc(QF.plainText(q.q)) || '<i>Nouvelle question</i>'}</span>
            ${answer ? `<span class="q-answer">${esc(QF.plainText(answer))}</span>` : ''}
        </span>
        <span class="q-badges">${badges.join('')}</span>
        <span class="tools">
            <button class="icon-btn" data-act="q-test" data-id="${q.id}" title="Tester cette question dans le jeu (équipes fictives)">${ICON.play}</button>
            <button class="icon-btn" data-act="q-preview" data-id="${q.id}" title="Aperçu">${ICON.eye}</button>
            <button class="icon-btn" data-act="q-move" data-id="${q.id}" data-delta="-1" title="Monter">${ICON.up}</button>
            <button class="icon-btn" data-act="q-move" data-id="${q.id}" data-delta="1" title="Descendre">${ICON.down}</button>
            <button class="icon-btn" data-act="q-dup" data-id="${q.id}" title="Dupliquer">${ICON.copy}</button>
            <button class="icon-btn" data-act="q-moveto" data-id="${q.id}" title="Déplacer vers une autre manche">${ICON.right}</button>
            <button class="icon-btn danger" data-act="q-del" data-id="${q.id}" title="Supprimer (annulable)">${ICON.trash}</button>
        </span>`;
}

function refreshCardHead(qid) {
    const card = document.getElementById('card-' + qid);
    const found = findQuestion(qid);
    if (!card || !found) return;
    setHtml(card.querySelector('.q-head'), cardHeadInner(found.q, found.index, found.round));
    // Problèmes détaillés dans le corps de la carte
    const box = card.querySelector('.q-issues');
    if (box) setHtml(box, issuesListHtml(questionIssues(found.q, found.round)));
}

function rerenderCard(qid) {
    const card = document.getElementById('card-' + qid);
    const found = findQuestion(qid);
    if (!card || !found) return renderMain();
    card.outerHTML = questionCardHtml(found.q, found.index, found.round);
    const fresh = document.getElementById('card-' + qid);
    fresh.querySelectorAll('[data-phone-weight]').forEach(updatePhoneWeight);
}

function issuesListHtml(list) {
    if (!list.length) return '';
    return `<ul class="issues">${list.map(i => `<li class="${i.level}">${esc(i.msg.charAt(0).toUpperCase() + i.msg.slice(1))}</li>`).join('')}</ul>`;
}

function segBtn(scope, id, path, value, label, current, kind, refresh) {
    const on = String(current) === String(value);
    return `<button type="button" class="seg-btn ${on ? 'on' : ''}" aria-pressed="${on}" data-act="set" data-scope="${scope}" data-id="${id}" data-path="${path}" data-value="${esc(String(value))}" data-kind="${kind || 'str'}" data-refresh="${refresh || 'card'}">${label}</button>`;
}

function questionFormHtml(q, round) {
    round = QF.effectiveRound(round, q);
    const type = round.type;
    const t = TYPES[type];
    const B = (path, kind, extra) => bind('question', q.id, path, kind, extra);
    const w = words();
    const parts = [];

    const qLabel = type === 'truefalse' ? 'Affirmation' : 'Question';
    parts.push(`
        <label class="f f-wide"><span class="f-label">${qLabel}</span>
            <textarea class="input q-input" rows="3" spellcheck="true" lang="fr" ${B('q')} maxlength="1000" placeholder="${type === 'truefalse' ? 'ex. La Lune possède une atmosphère.' : 'ex. Quelle est la plus grande planète du Système solaire ?'}">${esc(q.q)}</textarea>
            <small class="hint">${t.plainText ? 'Texte simple (il s\'affiche lettre par lettre).' : 'Mise en forme : <code>**gras**</code>, <code>*italique*</code>, retour à la ligne.'}</small></label>`);

    if (t.hasAnswerText) {
        parts.push(`
            <label class="f f-wide"><span class="f-label">Réponse attendue</span>
                <input class="input" ${B('a')} value="${valueAttr(q.a)}" maxlength="300" placeholder="ex. Jupiter"></label>`);
    }

    if (type === 'qcm') parts.push(qcmBlockHtml(q));
    if (type === 'truefalse') {
        parts.push(`
            <div class="f"><span class="f-label">Bonne réponse</span>
                <div class="seg seg-tf">
                    ${segBtn('question', q.id, 'answer', 'true', 'Vrai', q.answer, 'bool')}
                    ${segBtn('question', q.id, 'answer', 'false', 'Faux', q.answer, 'bool')}
                </div></div>`);
    }
    if (type === 'estimate') parts.push(estimateBlockHtml(q));
    if (type === 'image') parts.push(imageBlockHtml(q));
    if (type === 'sky') parts.push(skyBlockHtml(q));
    if (type === 'order') parts.push(orderBlockHtml(q));
    if (type === 'match') parts.push(matchBlockHtml(q));
    // Types ajoutés par js/editor-tools.js (intrus, ligne du temps, vrai/faux en rafale)
    if (typeof extraTypeBlockHtml === 'function') { const extra = extraTypeBlockHtml(q, type); if (extra) parts.push(extra); }
    if (type === 'text') {
        parts.push(`
            <label class="f f-wide"><span class="f-label">Autres réponses acceptées <span class="muted">(une par ligne, facultatif)</span></span>
                <textarea class="input" rows="2" ${B('accept', 'lines')} maxlength="1500" placeholder="ex. Neil Armstrong&#10;Armstrong">${esc((q.accept || []).join('\n'))}</textarea>
                <small class="hint">Majuscules, accents, articles et petites fautes de frappe sont ignorés (pas pour les nombres). Le maître du jeu peut corriger après la révélation.</small></label>`);
    }

    // Le reste dans « Plus d'options », ouvert d'office s'il contient déjà quelque chose
    const essentials = parts.splice(0);
    const typeSwitch = typeof typeSwitchHtml === 'function' ? typeSwitchHtml(q, round) : '';

    parts.push(`
        <label class="f f-wide"><span class="f-label">Anecdote / explication <span class="muted">(affichée avec la réponse, facultatif)</span></span>
            <textarea class="input" rows="2" ${B('d')} maxlength="1500">${esc(q.d)}</textarea></label>`);

    parts.push(`
        <label class="f f-wide"><span class="f-label">Notes de l'animateur <span class="muted">(seulement sur la télécommande, facultatif)</span></span>
            <textarea class="input" rows="2" ${B('notes')} maxlength="1500" placeholder="ex. Prononciation, précision à ajouter, réponse acceptée à l'oral…">${esc(q.notes || '')}</textarea></label>`);

    parts.push(`
        <div class="f"><span class="f-label">Difficulté</span>
            <div class="seg seg-diff">
                ${[1, 2, 3].map(d => segBtn('question', q.id, 'difficulty', d, QF.DIFFICULTY_LABELS[d], q.difficulty, 'int')).join('')}
            </div>
            <small class="hint">Facile 10 points, moyenne 20, difficile 30. Sert aussi au tirage équilibré.</small></div>
        <label class="f"><span class="f-label">Points libres <span class="muted">(facultatif)</span></span>
            <input class="input" type="number" min="0" max="10000" ${B('points', 'intnull', type === 'image' || type === 'geo' ? 'data-refresh="card"' : 'data-refresh="head"')} value="${valueAttr(q.points)}" placeholder="= ${q.difficulty * QF.POINT_SCALE} (difficulté)">
            <small class="hint">Remplace la difficulté pour le score.</small></label>
        <div class="f"><span class="f-label">Spécial</span>
            <div class="seg">
                ${Object.entries(QF.QUESTION_SPECIALS).map(([k, l]) => segBtn('question', q.id, 'special', k, l, q.special || '', 'str')).join('')}
            </div>
            <small class="hint">${q.special === 'bonus' ? "Points doublés, annoncé à l'écran." : q.special === 'bet' ? 'Les équipes misent une partie de leurs points en voyant la question.' : q.special === 'allin' ? 'Points triplés, mais une erreur coûte autant.' : 'Bonus ×2, pari ou tout ou rien, déclenchés automatiquement.'}</small></div>
        <label class="f f-wide"><span class="f-label">Indice <span class="muted">(joker indice, facultatif)</span></span>
            <input class="input" ${B('hint')} value="${valueAttr(q.hint || '')}" maxlength="200" placeholder="ex. Elle a des anneaux">
            <small class="hint">Montré sur le téléphone de l'${words().one === 'joueur' ? 'joueur' : 'équipe'} qui utilise son joker indice (contre 10 points).</small></label>`);

    if (t.perQuestionTime) {
        parts.push(`
            <label class="f"><span class="f-label">Temps pour répondre (s)</span>
                <input class="input" type="number" min="3" max="300" ${B('duration', 'intnull')} value="${valueAttr(q.duration)}" placeholder="${round.settings.duration} (manche)"></label>`);
    }

    if (type !== 'image' && type !== 'geo') {
        parts.push(`
            <div class="f f-half"><span class="f-label">${type === 'reveal' ? 'Image à dévoiler' : 'Image de la question'} <span class="muted">(écran principal)</span></span>
                ${imageFieldHtml('question', q.id, 'img', type === 'reveal' ? "Ajouter l'image à deviner" : 'Ajouter une image')}</div>`);
    }
    parts.push(`
        <div class="f f-half"><span class="f-label">Image de la réponse <span class="muted">(montrée avec la réponse)</span></span>
            ${imageFieldHtml('question', q.id, 'imgAnswer', 'Ajouter une image')}</div>`);
    if (type !== 'progressive' && type !== 'geo') {
        parts.push(`
            <div class="f f-wide"><span class="f-label">Son ou vidéo <span class="muted">(joué sur l'écran principal, facultatif)</span></span>
                ${mediaFieldHtml(q)}</div>`);
    }
    parts.push(`
        <label class="f"><span class="f-label">Tags <span class="muted">(séparés par des virgules)</span></span>
            <input class="input" ${B('tags', 'tags', 'data-refresh="head"')} value="${valueAttr((q.tags || []).join(', '))}" maxlength="300" placeholder="ex. planètes, enfants, été"></label>
        <label class="f"><span class="f-label">Source / crédit des images <span class="muted">(facultatif)</span></span>
            <input class="input" ${B('credit')} value="${valueAttr(q.credit || '')}" maxlength="200" placeholder="ex. NASA/JPL-Caltech"></label>`);

    // Image à placer ou à dévoiler : elle fait partie de l'essentiel
    if (type === 'reveal') essentials.push(parts.splice(parts.findIndex(x => x.includes('Image à dévoiler')), 1)[0]);
    const filled = !!(q.d || q.notes || q.points != null || q.duration != null || (q.img && type !== 'reveal') || q.imgAnswer || q.media || (q.tags && q.tags.length) || q.credit || q.special || q.hint);
    const issues = questionIssues(q, round);
    const hiddenIssue = issues.some(i => ['img', 'imgAnswer', 'media', 'points'].includes(i.field) && !(type === 'reveal' && i.field === 'img'));

    return `
        <div class="q-issues">${issuesListHtml(issues)}</div>
        ${typeSwitch}
        <div class="form-grid">${essentials.join('')}</div>
        <details class="more-opts" ${filled || hiddenIssue ? 'open' : ''}>
            <summary>Plus d'options <span class="muted">(explication, notes, difficulté, points, bonus ×2 ou pari, images, son, tags)</span></summary>
            <div class="form-grid">${parts.join('')}</div>
        </details>
        <p class="hint who-hint">${t.buzzer ? `Le premier ${w.one === 'équipe' ? 'qui buzze' : 'joueur qui buzze'} répond à l'oral, le maître du jeu valide.` : `${w.each[0].toUpperCase() + w.each.slice(1)} répond sur son téléphone.`}</p>`;
}

function qcmBlockHtml(q) {
    const rows = q.choices.map((c, i) => `
        <div class="choice c${i} ${c.correct ? 'correct' : ''}">
            <button type="button" class="choice-check" data-act="choice-correct" data-id="${q.id}" data-i="${i}" aria-pressed="${c.correct}" title="${c.correct ? 'Bonne réponse' : 'Marquer comme bonne réponse'}">${c.correct ? ICON.check : ''}</button>
            <span class="choice-letter">${CHOICE_LETTERS[i]}</span>
            <input class="input" ${bind('question', q.id, `choices.${i}.text`)} value="${valueAttr(c.text)}" maxlength="120" placeholder="Proposition ${CHOICE_LETTERS[i]}">
            <button type="button" class="icon-btn" data-act="choice-del" data-id="${q.id}" data-i="${i}" title="Retirer" ${q.choices.length <= 2 ? 'disabled' : ''}>${ICON.x}</button>
        </div>`).join('');
    return `
        <div class="f f-wide"><span class="f-label">Propositions <span class="muted">(cliquez la case pour marquer la ou les bonnes réponses)</span></span>
            <div class="choices">${rows}</div>
            ${q.choices.length < 4 ? `<button type="button" class="btn btn-ghost btn-xs" data-act="choice-add" data-id="${q.id}">${ICON.plus} Ajouter une proposition</button>` : ''}
            ${QF.isMultiChoice(q) ? `<small class="hint multi-hint">✔✔ Plusieurs bonnes réponses : sur le téléphone, on coche toutes celles qui sont justes. Points au prorata (bonnes cochées − fausses cochées), tous les points seulement si tout est juste. Pas de joker 50/50 ni de vote du public sur cette question.</small>` : ''}
        </div>`;
}

// Remettre dans l'ordre : éléments saisis dans le BON ordre (ils sont mélangés pendant le jeu)
function orderBlockHtml(q) {
    const rows = q.items.map((it, i) => `
        <div class="seq-row">
            <span class="seq-num">${i + 1}</span>
            <input class="input" ${bind('question', q.id, `items.${i}`, 'text', 'data-refresh="head"')} value="${valueAttr(it)}" maxlength="80" placeholder="${['ex. Mercure', 'ex. Vénus', 'ex. Terre', 'ex. Mars'][i] || 'Élément ' + (i + 1)}">
            <button type="button" class="icon-btn" data-act="seq-move" data-id="${q.id}" data-list="items" data-i="${i}" data-delta="-1" title="Monter" ${i === 0 ? 'disabled' : ''}>${ICON.up}</button>
            <button type="button" class="icon-btn" data-act="seq-move" data-id="${q.id}" data-list="items" data-i="${i}" data-delta="1" title="Descendre" ${i === q.items.length - 1 ? 'disabled' : ''}>${ICON.down}</button>
            <button type="button" class="icon-btn" data-act="seq-del" data-id="${q.id}" data-list="items" data-i="${i}" title="Retirer" ${q.items.length <= 2 ? 'disabled' : ''}>${ICON.x}</button>
        </div>`).join('');
    return `
        <div class="f f-wide"><span class="f-label">Éléments, dans le bon ordre <span class="muted">(du premier au dernier ; mélangés pendant le jeu)</span></span>
            <div class="seq-list">${rows}</div>
            ${q.items.length < 8 ? `<button type="button" class="btn btn-ghost btn-xs" data-act="seq-add" data-id="${q.id}" data-list="items">${ICON.plus} Ajouter un élément</button>` : ''}
        </div>
        ${scoringSegHtml(q)}`;
}

function matchBlockHtml(q) {
    const rows = q.pairs.map((p, i) => `
        <div class="seq-row pair-row">
            <input class="input" ${bind('question', q.id, `pairs.${i}.left`, 'text', 'data-refresh="head"')} value="${valueAttr(p.left)}" maxlength="60" placeholder="${['ex. Mars', 'ex. Jupiter', 'ex. Saturne'][i] || 'Gauche'}">
            <span class="pair-link">↔</span>
            <input class="input" ${bind('question', q.id, `pairs.${i}.right`, 'text', 'data-refresh="head"')} value="${valueAttr(p.right)}" maxlength="60" placeholder="${['ex. Phobos', 'ex. Europe', 'ex. Titan'][i] || 'Droite'}">
            <button type="button" class="icon-btn" data-act="seq-del" data-id="${q.id}" data-list="pairs" data-i="${i}" title="Retirer" ${q.pairs.length <= 2 ? 'disabled' : ''}>${ICON.x}</button>
        </div>`).join('');
    return `
        <div class="f f-wide"><span class="f-label">Paires à retrouver <span class="muted">(la colonne de droite est mélangée pendant le jeu)</span></span>
            <div class="seq-list">${rows}</div>
            ${q.pairs.length < 6 ? `<button type="button" class="btn btn-ghost btn-xs" data-act="seq-add" data-id="${q.id}" data-list="pairs">${ICON.plus} Ajouter une paire</button>` : ''}
        </div>
        ${scoringSegHtml(q)}`;
}

function scoringSegHtml(q) {
    return `
        <div class="f"><span class="f-label">Points</span>
            <div class="seg">
                ${segBtn('question', q.id, 'scoring.mode', 'partial', 'Selon les bonnes places', q.scoring.mode)}
                ${segBtn('question', q.id, 'scoring.mode', 'exact', 'Tout ou rien', q.scoring.mode)}
            </div>
            <small class="hint">${q.scoring.mode === 'exact' ? 'Les points seulement si tout est juste.' : 'Une partie des points pour chaque élément bien placé.'}</small></div>`;
}

// Son ou vidéo d'une question (écran principal uniquement)
function mediaFieldHtml(q) {
    const attrs = `data-id="${q.id}"`;
    if (q.media && hasImage(q.media)) {
        const f = state.images.get(q.media);
        const video = /\.(mp4|webm|m4v)$/i.test(q.media);
        return `
            <div class="media-field">
                ${video ? `<video src="${f.url}" controls preload="metadata"></video>` : `<audio src="${f.url}" controls preload="metadata"></audio>`}
                <div class="img-field-info">
                    <span>${QF.extOf(q.media).toUpperCase()} · ${QF.formatBytes(f.blob.size)}${f.blob.size > 8 * 1024 * 1024 ? ' · lourd pour le zip' : ''}</span>
                    <span class="tools">
                        <button type="button" class="btn btn-ghost btn-xs" data-act="media-pick" ${attrs}>Remplacer</button>
                        <button type="button" class="btn btn-ghost btn-xs danger" data-act="media-remove" ${attrs}>Retirer</button>
                    </span>
                </div>
            </div>`;
    }
    return `
        <button type="button" class="img-field drop media-drop ${q.media ? 'missing' : ''}" data-act="media-pick" ${attrs}>
            <span>${q.media ? `Fichier introuvable (${esc(q.media)}) : cliquez pour le remplacer` : 'Ajouter un son ou une vidéo'}</span>
            <small>MP3, OGG, WAV, M4A, MP4, WebM · 30 Mo maximum · lancé avec la touche L ou la télécommande</small>
        </button>`;
}

function estimateBlockHtml(q) {
    const B = (path, kind, extra) => bind('question', q.id, path, kind, extra);
    const sc = q.scoring;
    return `
        <label class="f"><span class="f-label">Valeur exacte</span>
            <input class="input" inputmode="decimal" ${B('value', 'numnull', 'data-refresh="head"')} value="${q.value == null ? '' : esc(String(q.value).replace('.', ','))}" placeholder="ex. 384400"></label>
        <label class="f"><span class="f-label">Unité <span class="muted">(facultatif)</span></span>
            <input class="input" ${B('unit', 'text', 'data-refresh="head"')} value="${valueAttr(q.unit)}" maxlength="30" placeholder="ex. km"></label>
        <div class="f"><span class="f-label">Qui marque ?</span>
            <div class="seg">
                ${segBtn('question', q.id, 'scoring.mode', 'closest', 'Le plus proche', sc.mode)}
                ${segBtn('question', q.id, 'scoring.mode', 'zone', 'Tous dans la marge', sc.mode)}
                ${segBtn('question', q.id, 'scoring.mode', 'log', 'Dégradé (ordre de grandeur)', sc.mode)}
            </div>
            <small class="hint">${sc.mode === 'closest' ? 'En cas d\'égalité, tous les ex æquo marquent.' : sc.mode === 'zone' ? 'Chaque réponse dans la marge marque les points.'
                : `Pour les grands nombres : on compte combien de fois la réponse est trop grande ou trop petite. Tous les points jusqu'à ×${String(sc.full).replace('.', ',')}, plus rien à partir de ×${String(sc.zero).replace('.', ',')}, de moins en moins entre les deux.`}</small></div>
        ${sc.mode === 'log' ? `
        <label class="f"><span class="f-label">Tous les points jusqu'à ×</span>
            <input class="input" type="number" min="1" max="1000" step="0.1" ${B('scoring.full', 'num', 'data-refresh="card"')} value="${sc.full}"><small class="hint">ex. 1,5 : de 2/3 à 1,5 fois la valeur</small></label>
        <label class="f"><span class="f-label">Plus rien à partir de ×</span>
            <input class="input" type="number" min="1.1" max="1000000" step="any" ${B('scoring.zero', 'num', 'data-refresh="card"')} value="${sc.zero}"><small class="hint">ex. 10 : un ordre de grandeur</small></label>` : ''}
        ${sc.mode === 'zone' ? `
        <div class="f"><span class="f-label">Marge acceptée</span>
            <div class="inline">
                <input class="input" type="number" min="0" step="any" ${B('scoring.tolerance', 'num')} value="${sc.tolerance}">
                <select class="input" ${B('scoring.toleranceType', 'str')}>
                    <option value="pct" ${sc.toleranceType === 'pct' ? 'selected' : ''}>%</option>
                    <option value="abs" ${sc.toleranceType === 'abs' ? 'selected' : ''}>${esc(q.unit) || 'unités'}</option>
                </select>
            </div></div>` : ''}`;
}

function imageBlockHtml(q) {
    const B = (path, kind, extra) => bind('question', q.id, path, kind, extra);
    const variantSeg = `
        <div class="f"><span class="f-label">Variante</span>
            <div class="seg">
                ${segBtn('question', q.id, 'variant', 'grid', 'Grille', q.variant)}
                ${segBtn('question', q.id, 'variant', 'pin', 'Épingle', q.variant)}
            </div>
            <small class="hint">${q.variant === 'grid'
                ? 'Les téléphones affichent seulement une grille de cases (aucune image envoyée).'
                : 'Une image très allégée est envoyée aux téléphones pour placer l\'épingle.'}</small></div>`;

    if (!q.img) {
        return `${variantSeg}
            <div class="f f-wide"><span class="f-label">Image du plateau</span>
                ${imageFieldHtml('question', q.id, 'img', 'Ajouter l\'image sur laquelle placer la réponse')}</div>`;
    }

    let controls, overlay;
    if (q.variant === 'grid') {
        const g = q.grid;
        const cells = [];
        for (let i = 0; i < g.rows * g.cols; i++) {
            cells.push(`<button type="button" class="cell ${g.cells.includes(i) ? 'on' : ''}" data-act="grid-cell" data-id="${q.id}" data-i="${i}">${cellLabel(i, g.cols)}</button>`);
        }
        overlay = `<div class="grid-overlay" style="grid-template-columns: repeat(${g.cols}, 1fr); grid-template-rows: repeat(${g.rows}, 1fr);">${cells.join('')}</div>`;
        controls = `
            <label class="f"><span class="f-label">Lignes</span>
                <input class="input" type="number" min="1" max="12" ${B('grid.rows', 'int', 'data-refresh="card"')} value="${g.rows}"></label>
            <label class="f"><span class="f-label">Colonnes</span>
                <input class="input" type="number" min="1" max="12" ${B('grid.cols', 'int', 'data-refresh="card" data-hook="grid-cols"')} value="${g.cols}"></label>
            <p class="hint f-wide">Cliquez les cases correctes sur l'image (plusieurs possibles). ${words().each[0].toUpperCase() + words().each.slice(1)} choisit une case ; tous ceux sur une case correcte marquent.</p>
            <label class="f check f-wide"><input type="checkbox" ${B('grid.phone', 'bool')} ${g.phone !== false ? 'checked' : ''}>
                <span><b>Image allégée sur les téléphones</b><small class="hint">La grille s'affiche sur une petite version de l'image (envoyée une seule fois par téléphone). Décochez pour économiser le relais TURN : les cases restent lisibles A1, B2…</small></span></label>`;
    } else {
        const p = q.pin;
        const placed = p.x != null && p.y != null;
        const mode = q.scoring.mode;
        const pts = QF.questionPoints(q);
        overlay = `<div class="pin-overlay" data-act="pin-place" data-id="${q.id}">
            ${placed ? pinCirclesHtml(q) : '<span class="pin-help">Cliquez à l\'endroit de la bonne réponse</span>'}
        </div>`;
        const radiusHint = mode === 'zone' ? 'Toute épingle dans le cercle marque.'
            : mode === 'gradient' ? `${pts} pt${pts > 1 ? 's' : ''} dans ce cercle.`
            : 'Indicatif : montré au tableau avec la réponse.';
        controls = `
            <div class="f f-wide"><span class="f-label">Qui marque ?</span>
                <div class="seg">
                    ${segBtn('question', q.id, 'scoring.mode', 'closest', 'Le plus proche', mode)}
                    ${segBtn('question', q.id, 'scoring.mode', 'zone', 'Tous dans le cercle', mode)}
                    ${segBtn('question', q.id, 'scoring.mode', 'gradient', 'Dégradé de points', mode)}
                </div>
                ${mode === 'gradient' ? `<small class="hint">Plus l'épingle est proche, plus elle rapporte : tous les points (${pts}, la difficulté ou les points libres) dans le petit cercle,
                    puis de moins en moins jusqu'à 0 au bord du grand cercle.${pts < 5 ? ' <b>Avec si peu de points, le dégradé est grossier : mettez au moins 5 points (points libres).</b>' : ''}</small>` : ''}</div>
            <label class="f"><span class="f-label">${mode === 'gradient' ? 'Cercle des points max' : 'Rayon du cercle'} : <b data-radius-label="${q.id}">${pctLabel(p.radius)}</b></span>
                <input type="range" min="0.5" max="25" step="0.5" ${B('pin.radius', 'pct', 'data-live="pin"')} value="${p.radius * 100}">
                <small class="hint">${radiusHint}</small></label>
            ${mode === 'gradient' ? `
            <label class="f"><span class="f-label">Cercle du dégradé : <b data-outer-label="${q.id}">${pctLabel(p.outer)}</b></span>
                <input type="range" min="1" max="60" step="0.5" ${B('pin.outer', 'pct', 'data-live="pin"')} value="${p.outer * 100}">
                <small class="hint">Au-delà : 0 point. Doit être plus grand que le cercle des points max.</small></label>` : ''}
            <div class="f"><span class="f-label">Image envoyée aux téléphones</span>
                <div class="seg">
                    ${Object.entries(QF.PHONE_QUALITY).map(([k, v]) => segBtn('question', q.id, 'pin.quality', k, `${v.label} (${v.maxSide} px)`, p.quality)).join('')}
                </div>
                <small class="hint" data-phone-weight="${q.id}">Calcul du poids…</small></div>`;
    }

    return `${variantSeg}
        <div class="f f-wide"><span class="f-label">Image du plateau
            <span class="tools inline-tools">
                <button type="button" class="btn btn-ghost btn-xs" data-act="img-pick" data-scope="question" data-id="${q.id}" data-path="img">Remplacer</button>
                <button type="button" class="btn btn-ghost btn-xs danger" data-act="img-remove" data-scope="question" data-id="${q.id}" data-path="img">Retirer</button>
            </span></span>
            <div class="board-wrap"><div class="board" id="board-${q.id}"><img src="${imageUrl(q.img)}" alt="" draggable="false">${overlay}</div></div>
        </div>
        ${controls}`;
}

function pctLabel(v) { return `${Math.round(v * 1000) / 10} %`; }

// Cercles autour de la bonne position : cercle principal, et grand cercle du dégradé si besoin
// --- Carte du ciel : objet à placer (catalogue ou clic), vue du joueur, ce qui est dessiné, points
function skyBlockHtml(q) {
    const B = (path, kind, extra) => bind('question', q.id, path, kind, extra);
    const t = q.target, v = q.view, sh = q.show, sc = q.scoring;
    const placed = t.ra != null && t.dec != null;
    const pts = QF.questionPoints(q);
    const mode = sc.mode;
    const eye = v.mode === 'eyepiece';
    return `
        ${typeof skySiteHtml === 'function' ? skySiteHtml(q) : ''}
        <div class="f f-wide sky-pick"><span class="f-label">Objet à placer</span>
            <div class="sky-search">
                <input class="input" type="search" data-sky-search="${q.id}" autocomplete="off" spellcheck="false" placeholder="Chercher : Véga, Orion, M42, NGC 7000, Pléiades…">
                <ul class="sky-results" data-sky-results="${q.id}" hidden></ul>
            </div>
            <small class="hint" data-sky-chosen="${q.id}">${skyChosenText(q)}</small></div>
        <div class="f f-wide"><span class="f-label">Carte <span class="muted">(glisser pour se déplacer, molette pour zoomer, clic pour placer la bonne position)</span></span>
            <div class="sky-editor-map"><canvas data-sky-q="${q.id}" data-sky-mode="edit" aria-label="Carte du ciel de l'éditeur"></canvas></div>
            <div class="sky-ed-tools">
                <button type="button" class="btn btn-ghost btn-sm" data-act="sky-center" data-id="${q.id}" ${placed ? '' : 'disabled'}>Centrer sur l'objet</button>
                <button type="button" class="btn btn-secondary btn-sm" data-act="sky-use-view" data-id="${q.id}">Utiliser cette vue pour les joueurs</button>
            </div></div>
        <label class="f f-wide"><span class="f-label">Nom affiché avec la réponse</span>
            <input class="input" ${B('target.name', 'text', 'data-refresh="head"')} value="${valueAttr(t.name)}" maxlength="80" placeholder="ex. Véga"></label>
        <div class="f f-wide"><span class="f-label">Vue du joueur</span>
            <div class="seg">
                ${Object.entries(QF.SKY_VIEWS).map(([k, l]) => segBtn('question', q.id, 'view.mode', k, l, v.mode)).join('')}
            </div>
            <small class="hint">${v.mode === 'fixed'
                ? `Le téléphone montre seulement ce champ (${v.fov}°, cercle bleu sur la carte), sans se déplacer : plus facile et plus rapide.`
                : eye ? `Le téléphone montre un oculaire de ${v.fov}° qui part de cette vue (cercle bleu) : le joueur glisse pour pointer le télescope (avec un chercheur plus large), puis valide quand l'objet est au centre du réticule.`
                : `Le joueur part de cette vue (${v.fov}°) et peut se déplacer et zoomer sur tout le ciel : plus difficile.`}</small></div>
        <label class="f"><span class="f-label">${eye ? "Champ de l'oculaire" : 'Champ'} (degrés)</span>
            <input class="input" type="number" min="${eye ? 1 : 10}" max="${eye ? 30 : 180}" ${B('view.fov', 'int', 'data-refresh="card"')} value="${v.fov}">
            <small class="hint">${eye ? '1 à 2 = fort grossissement, 5 = jumelles, 15 = chercheur. Activez le catalogue Messier ou NGC pour voir les objets.' : '10 = très serré, 180 = la moitié du ciel.'}</small></label>
        <label class="f"><span class="f-label">Étoiles jusqu'à la magnitude</span>
            <select class="input" ${B('show.mag', 'num', 'data-refresh="card"')}>
                ${QF.SKY_MAGS.map(m => `<option value="${m}" ${sh.mag === m ? 'selected' : ''}>${skyMagLabel(m)}</option>`).join('')}
            </select>
            <small class="hint">Plus le nombre est grand, plus on voit d'étoiles faibles (6 = ciel noir à la campagne, 4 = ciel de ville).</small></label>
        <div class="f f-wide"><span class="f-label">Sur la carte des joueurs</span>
            <div class="sky-show">
                ${Object.entries(QF.SKY_SHOW).map(([k, l]) => `<label class="check-inline"><input type="checkbox" ${B('show.' + k, 'bool', 'data-refresh="card"')} ${sh[k] ? 'checked' : ''}> ${l}</label>`).join('')}
            </div>
            <small class="hint">Moins d'informations = plus difficile. Les noms des étoiles et les objets NGC s'affichent en zoomant.</small></div>
        <div class="f f-wide"><span class="f-label">Qui marque ?</span>
            <div class="seg">
                ${segBtn('question', q.id, 'scoring.mode', 'closest', 'Le plus proche', mode)}
                ${segBtn('question', q.id, 'scoring.mode', 'zone', 'Tous dans la zone', mode)}
                ${segBtn('question', q.id, 'scoring.mode', 'gradient', 'Dégradé de points', mode)}
            </div>
            <small class="hint">${mode === 'closest' ? 'La ou les réponses les plus proches gagnent tous les points.'
                : mode === 'zone' ? `Toute réponse à moins de ${sc.radius}° gagne ${pts} pt${pts > 1 ? 's' : ''}.`
                : `${pts} pt${pts > 1 ? 's' : ''} à moins de ${sc.radius}°, puis de moins en moins jusqu'à 0 à ${sc.outer}°.${pts < 5 ? ' <b>Avec si peu de points, le dégradé est grossier : mettez au moins 5 points (points libres).</b>' : ''}`}</small></div>
        ${mode !== 'closest' ? `
        <label class="f"><span class="f-label">${mode === 'gradient' ? 'Zone des points max' : 'Zone juste'} (degrés)</span>
            <input class="input" type="number" min="1" max="60" ${B('scoring.radius', 'int', 'data-refresh="card"')} value="${sc.radius}">
            <small class="hint">Cercle vert plein sur la carte. Pour info, la pleine Lune fait ½°, Orion environ 20°.</small></label>` : ''}
        ${mode === 'gradient' ? `
        <label class="f"><span class="f-label">Limite du dégradé (degrés)</span>
            <input class="input" type="number" min="2" max="120" ${B('scoring.outer', 'int', 'data-refresh="card"')} value="${sc.outer}">
            <small class="hint">Au-delà : 0 point (cercle en pointillés).</small></label>` : ''}`;
}

function skyChosenText(q) {
    const t = q.target;
    if (t.ra == null) return 'Pas encore choisi : cherchez dans le catalogue (étoiles, constellations, Messier, NGC) ou cliquez sur la carte.';
    return `Choisi : <b>${esc(t.name || 'position libre')}</b> (${esc(SkyMap.formatPos(t))}). Un clic sur la carte le remplace par une position libre.`;
}

// Cartes de l'éditeur (fiche de la question, aperçu) : montées dès qu'elles apparaissent dans la page
const skyEditorMaps = new Map();   // canvas → carte
const skyEditorViews = new Map();  // question → dernière vue de la carte de l'éditeur
function skyMarkersFor(q, withField) {
    const out = [];
    const t = q.target;
    if (Array.isArray(q.lines)) { if (q.lines.length) out.push({ kind: 'segs', segs: q.lines, color: '#7FD1A8', width: 2.5 }); return out; }
    if (withField && (q.view.mode === 'fixed' || q.view.mode === 'eyepiece') && q.scoring) out.push({ kind: 'field', ra: q.view.ra, dec: q.view.dec, radius: q.view.fov / 2 });
    if (!t || t.ra == null) return out;
    if (!q.scoring) {
        // Quel astre ? : l'astre entouré et le champ montré autour de lui
        out.push({ kind: 'field', ra: t.ra, dec: t.dec, radius: q.view.fov / 2 });
        out.push({ kind: 'star', ra: t.ra, dec: t.dec, r: 16 });
        out.push({ kind: 'target', ra: t.ra, dec: t.dec, label: t.name || '' });
        return out;
    }
    if (q.scoring.mode !== 'closest') out.push({ kind: 'zone', ra: t.ra, dec: t.dec, radius: q.scoring.radius, outer: q.scoring.mode === 'gradient' ? q.scoring.outer : 0 });
    out.push({ kind: 'target', ra: t.ra, dec: t.dec, label: t.name || '' });
    return out;
}
function mountSkyCanvases() {
    if (typeof SkyMap === 'undefined') return;
    skyEditorMaps.forEach((map, canvas) => { if (!canvas.isConnected) { map.destroy(); skyEditorMaps.delete(canvas); } });
    document.querySelectorAll('canvas[data-sky-q]').forEach(canvas => {
        if (skyEditorMaps.has(canvas)) return;
        const found = findQuestion(canvas.dataset.skyQ);
        if (!found) return;
        const q = found.q;
        const edit = canvas.dataset.skyMode === 'edit';
        const reveal = canvas.dataset.skyMode === 'reveal';
        const placed = !!q.target && q.target.ra != null;
        const site = q.site && q.site.on && q.site.date ? q.site : null;
        const isTrace = Array.isArray(q.lines);
        let start = Object.assign({ ra: q.view.ra, dec: q.view.dec, fov: q.view.fov }, site && site.horizon ? { az: site.az, alt: site.alt } : {});
        if (!q.scoring && placed) start = { ra: q.target.ra, dec: q.target.dec, fov: q.view.fov };
        if (edit) start = skyEditorViews.get(q.id) || (placed ? { ra: q.target.ra, dec: q.target.dec, fov: Math.max(q.view.fov, 60) } : start);
        const eyepiece = !edit && q.view.mode === 'eyepiece' && !reveal;
        const map = SkyMap.create(canvas, {
            view: start, show: edit ? Object.assign({}, q.show, { conNames: true, lines: q.show.lines && !isTrace }) : Object.assign({}, q.show, isTrace ? { lines: false } : {}),
            site, eyepiece, minFov: 1,
            interactive: edit || q.view.mode !== 'fixed', markers: edit || reveal || (!q.scoring && placed) ? skyMarkersFor(q, edit).filter(m => edit || reveal || m.kind === 'star') : [],
            onView: v => { if (edit) skyEditorViews.set(q.id, v); },
            onPick: edit && !isTrace ? pos => {
                q.target = { ra: pos.ra, dec: pos.dec, name: '', body: '' };
                touch();
                map.setMarkers(skyMarkersFor(q, true));
                const chosen = document.querySelector(`[data-sky-chosen="${q.id}"]`);
                if (chosen) chosen.innerHTML = skyChosenText(q);
                const nameInput = document.querySelector(`[data-scope="question"][data-id="${q.id}"][data-path="target.name"]`);
                if (nameInput) nameInput.value = '';
                const center = document.querySelector(`[data-act="sky-center"][data-id="${q.id}"]`);
                if (center) center.disabled = false;
                refreshCardHead(q.id);
            } : null
        });
        if (start.ra != null && start.az == null && site && site.horizon) map.setView(start);
        if (edit) skyEditorViews.set(q.id, map.getView());
        skyEditorMaps.set(canvas, map);
    });
}
new MutationObserver(() => { if (document.querySelector('canvas[data-sky-q]') || skyEditorMaps.size) mountSkyCanvases(); })
    .observe(document.documentElement, { childList: true, subtree: true });

// Recherche dans le catalogue (étoiles nommées, constellations, Messier, NGC)
document.addEventListener('input', e => {
    const input = e.target.closest && e.target.closest('[data-sky-search]');
    if (!input) return;
    const list = document.querySelector(`[data-sky-results="${input.dataset.skySearch}"]`);
    SkyMap.load().then(() => {
        const found = SkyMap.search(input.value, 10);
        // Planètes, Lune et Soleil : position calculée à la date choisie (ou maintenant)
        const fold = x => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        const words = fold(input.value).trim();
        const bodies = words && typeof SkyAstro !== 'undefined' ? Object.entries(QF.SKY_BODIES).filter(([, n]) => fold(n).startsWith(words)) : [];
        list.hidden = !found.length && !bodies.length;
        list.innerHTML = bodies.map(([id, n]) => `<li><button type="button" data-act="sky-pick" data-id="${input.dataset.skySearch}" data-body="${id}" data-name="${esc(n)}">
            <b>${esc(n)}</b><small>Système solaire · position à la date de la question</small></button></li>`).join('') + found.map(o => `<li><button type="button" data-act="sky-pick" data-id="${input.dataset.skySearch}" data-ra="${o.ra}" data-dec="${o.dec}" data-name="${esc(o.name)}">
            <b>${esc(o.name)}</b><small>${esc(o.sub)}</small></button></li>`).join('');
    }).catch(err => { list.hidden = false; list.innerHTML = `<li class="muted">${esc(err.message)}</li>`; });
});

function pinCirclesHtml(q) {
    const p = q.pin;
    const mode = q.scoring.mode;
    const pos = `left:${p.x * 100}%;top:${p.y * 100}%`;
    const outer = mode === 'gradient'
        ? `<span class="pin-outer" style="${pos};width:${p.outer * 200}%;--inner:${Math.min(100, (p.radius / p.outer) * 100)}%"></span>` : '';
    return `${outer}<span class="pin-zone ${mode !== 'closest' ? 'scoring' : ''}" style="${pos};width:${p.radius * 200}%"></span>
        <span class="pin-mark" style="${pos}"></span>`;
}

function orderSegHtml(round, label) {
    return `
            <div class="f"><span class="f-label">${label}</span>
                <div class="seg">
                    ${segBtn('round', round.id, 'draw.order', 'fixed', 'Dans l\'ordre', round.draw.order, 'str', 'main')}
                    ${segBtn('round', round.id, 'draw.order', 'shuffle', 'Aléatoire', round.draw.order, 'str', 'main')}
                </div>
                <small class="hint">${round.draw.order === 'shuffle' ? 'Mélangées à chaque partie.' : 'Dans l\'ordre de la liste ci-dessous.'}</small>
            </div>`;
}

function cellLabel(i, cols) {
    return String.fromCharCode(65 + (i % cols)) + (Math.floor(i / cols) + 1);
}

function imageFieldHtml(scope, id, path, emptyLabel) {
    const obj = scopeObject(scope, id);
    const value = obj ? getPath(obj, path) : null;
    const attrs = `data-scope="${scope}" data-id="${id}" data-path="${path}"`;
    if (value && hasImage(value)) {
        const im = state.images.get(value);
        return `
            <div class="img-field has" ${attrs}>
                <img src="${im.url}" alt="">
                <div class="img-field-info">
                    <span>${QF.extOf(value).toUpperCase()} · ${QF.formatBytes(im.blob.size)}</span>
                    <span class="tools">
                        <button type="button" class="btn btn-ghost btn-xs" data-act="img-pick" ${attrs}>Remplacer</button>
                        <button type="button" class="btn btn-ghost btn-xs danger" data-act="img-remove" ${attrs}>Retirer</button>
                    </span>
                </div>
            </div>`;
    }
    const missing = value && !hasImage(value);
    return `
        <button type="button" class="img-field drop ${missing ? 'missing' : ''}" data-act="img-pick" ${attrs}>
            ${ICON.image}
            <span>${missing ? `Image introuvable (${esc(value)}) : cliquez pour la remplacer` : emptyLabel}</span>
            <small>Cliquer ou déposer une image (PNG, JPG, WebP, SVG…)</small>
        </button>`;
}

async function updatePhoneWeight(el) {
    const found = findQuestion(el.dataset.phoneWeight);
    if (!found || !found.q.img || !hasImage(found.q.img)) return;
    const q = found.q;
    try {
        const res = await phoneImageFor(q.img, q.pin.quality);
        if (el.isConnected) el.textContent = `≈ ${QF.formatBytes(res.blob.size)} envoyés à chaque téléphone (${res.width}×${res.height} px).`;
    } catch (e) {
        if (el.isConnected) el.textContent = 'Impossible de calculer l\'image allégée.';
    }
}

async function phoneImageFor(path, quality) {
    const key = `${path}|${quality}`;
    if (!phoneCache.has(key)) {
        phoneCache.set(key, QF.makePhoneImage(state.images.get(path).blob, quality).catch(e => { phoneCache.delete(key); throw e; }));
    }
    return phoneCache.get(key);
}

// =====================================================================
// Modales
// =====================================================================
function openModal(html, opts = {}) {
    const root = $('#modal-root');
    root.innerHTML = `
        <div class="modal-backdrop" data-act="${opts.locked ? '' : 'modal-close'}"></div>
        <div class="modal ${opts.wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
    root.classList.add('open');
    const first = root.querySelector('[autofocus]') || root.querySelector('.modal button');
    if (first) first.focus();
}

// Régler une composition : le même panneau que « Composer la partie » le soir (js/game-setup.js)
function openCompositionEditor(id) {
    const comp = (state.quiz.compositions || []).find(c => c.id === id);
    if (!comp) return;
    comp.setup = gsCleanSetup(comp.setup);
    openModal(`
        <h2>Composition ${comp.name ? '« ' + esc(comp.name) + ' »' : 'sans nom'}</h2>
        <p class="hint">Durée estimée pour ${planTeams} ${words().many} (À la carte en dépend). Ce réglage est proposé le soir, d'un clic, dans « Composer la partie ».</p>
        <div class="gs-panel comp-panel" id="comp-panel"></div>
        <div class="modal-actions"><button class="btn btn-primary" data-act="modal-close">Terminé</button></div>`, { wide: true });
    const draw = () => {
        const box = $('#comp-panel');
        if (!box) return;
        const ctx = gsEditorCtx(state.quiz, comp.setup, planTeams);
        renderGameSetupPanel(box, gsModel(ctx), cmd => {
            if (!gsCommand(gsEditorCtx(state.quiz, comp.setup, planTeams), cmd)) return;
            touch();
            draw();
        });
    };
    draw();
    closeModal.onClose = () => renderMain();
}

function closeModal() {
    const root = $('#modal-root');
    root.classList.remove('open');
    root.innerHTML = '';
    if (closeModal.onClose) { const f = closeModal.onClose; closeModal.onClose = null; f(); }
}

function confirmModal({ title, text, ok = 'Confirmer', danger = false }) {
    return new Promise(resolve => {
        closeModal.onClose = () => resolve(false);
        openModal(`
            <h2>${title}</h2>
            <p>${text}</p>
            <div class="modal-actions">
                <button class="btn btn-ghost" data-act="modal-close">Annuler</button>
                <button class="btn ${danger ? 'btn-ko' : 'btn-primary'}" id="confirm-ok" autofocus>${ok}</button>
            </div>`);
        $('#confirm-ok').onclick = () => { closeModal.onClose = null; closeModal(); resolve(true); };
    });
}

function showTypePicker() {
    const cards = QF.TYPE_KEYS.map(k => `
        <button class="type-card" data-act="create-round" data-type="${k}">
            <span class="type-chip type-${k}">${TYPES[k].short}</span>
            <strong>${TYPES[k].label}</strong>
            <span>${TYPES[k].desc}</span>
        </button>`).join('');
    openModal(`
        <h2>Nouvelle manche</h2>
        <p class="muted">Choisissez le type de questions de la manche.</p>
        <div class="type-grid">${cards}</div>
        <div class="modal-actions"><button class="btn btn-ghost" data-act="modal-close">Annuler</button></div>`, { wide: true });
}

function showCheck(forExport) {
    refreshValidation();
    const todo = state.issues.filter(i => i.todo);
    const realErrors = state.issues.filter(i => i.level === 'error' && !i.todo);
    const warnings = state.issues.filter(i => i.level === 'warning' && !i.todo);
    // Pour exporter, une question vide reste un problème : elle bloque comme une erreur
    const errors = realErrors.concat(todo.filter(i => i.level === 'error'));
    const item = i => `<li class="${i.todo ? 'todo' : i.level}" data-act="goto-issue" data-round="${i.roundId || ''}" data-q="${i.questionId || ''}" data-theme="${i.themeId || ''}">${esc(i.msg)}</li>`;
    const body = !state.issues.length
        ? '<p class="all-good">Tout est en ordre : le quiz est prêt à être exporté.</p>'
        : `${todo.length ? `<h3>${todo.length} à compléter</h3><ul class="issue-list">${todo.map(item).join('')}</ul>` : ''}
           ${realErrors.length ? `<h3>${plural(realErrors.length, 'erreur')}</h3><ul class="issue-list">${realErrors.map(item).join('')}</ul>` : ''}
           ${warnings.length ? `<h3>${plural(warnings.length, 'remarque')}</h3><ul class="issue-list">${warnings.map(item).join('')}</ul>` : ''}`;
    const stats = quizStatsHtml();
    openModal(`
        <h2>${forExport ? 'Avant d\'exporter' : 'Vérification du quiz'}</h2>
        ${stats}
        ${forExport && errors.length ? (realErrors.length ? '<p>Le quiz contient des erreurs : il risque de ne pas fonctionner correctement en jeu.</p>' : '<p>Des questions ou des manches ne sont pas encore écrites : elles seront vides en jeu.</p>') : ''}
        <div class="check-body">${body}</div>
        <div class="modal-actions">
            <button class="btn btn-ghost" data-act="modal-close">Fermer</button>
            ${forExport ? `<button class="btn ${errors.length ? 'btn-secondary' : 'btn-primary'}" data-act="export-anyway">${errors.length ? 'Exporter quand même' : 'Exporter'}</button>` : (!errors.length ? '<button class="btn btn-primary" data-act="export-anyway">Exporter le .zip</button>' : '')}
        </div>`, { wide: true });
}

function quizStatsHtml() {
    const quiz = state.quiz;
    const total = QF.countQuestions(quiz);
    const used = QF.collectImagePaths(quiz);
    let bytes = 0;
    used.forEach(p => { if (state.images.has(p)) bytes += state.images.get(p).blob.size; });
    return `<div class="stats">
        <span><b>${quiz.rounds.length}</b> manche${quiz.rounds.length > 1 ? 's' : ''}</span>
        <span><b>${total}</b> question${total > 1 ? 's' : ''}</span>
        <span><b>${used.size}</b> image${used.size > 1 ? 's' : ''} · ${QF.formatBytes(bytes)}</span>
    </div>`;
}

// --- Aperçu façon écran principal
let previewState = null;

function showPreview(qid, reveal = false) {
    const found = findQuestion(qid);
    if (!found) return;
    const { q, round, theme, list, index } = found;
    previewState = { qid, reveal };
    const type = QF.questionType(q, round);
    const pts = QF.questionPoints(q);
    const w = words();

    let middle = '';
    if (type === 'qcm') {
        middle = `<div class="pv-choices">${q.choices.map((c, i) => c.text.trim() ? `
            <div class="pv-choice c${i} ${reveal ? (c.correct ? 'right' : 'wrong') : ''}"><span class="choice-letter">${CHOICE_LETTERS[i]}</span>${esc(c.text)}</div>` : '').join('')}</div>`;
    } else if (type === 'truefalse') {
        middle = `<div class="pv-choices tf">
            <div class="pv-choice c2 ${reveal ? (q.answer ? 'right' : 'wrong') : ''}">Vrai</div>
            <div class="pv-choice c3 ${reveal ? (!q.answer ? 'right' : 'wrong') : ''}">Faux</div></div>`;
    } else if (type === 'image' && q.img) {
        let overlay = '';
        if (q.variant === 'grid') {
            const g = q.grid;
            const cells = [];
            for (let i = 0; i < g.rows * g.cols; i++) cells.push(`<span class="cell ${reveal && g.cells.includes(i) ? 'on' : ''}">${cellLabel(i, g.cols)}</span>`);
            overlay = `<div class="grid-overlay static" style="grid-template-columns: repeat(${g.cols}, 1fr); grid-template-rows: repeat(${g.rows}, 1fr);">${cells.join('')}</div>`;
        } else if (reveal && q.pin.x != null) {
            overlay = `<div class="pin-overlay static">${pinCirclesHtml(q)}</div>`;
        }
        middle = `<div class="board-wrap"><div class="board"><img src="${imageUrl(q.img)}" alt="">${overlay}</div></div>`;
    } else if (type === 'order') {
        const items = q.items.filter(s => s.trim());
        middle = `<ol class="pv-seq">${items.map(s => `<li>${esc(s)}</li>`).join('')}</ol>`;
    } else if (type === 'match') {
        middle = `<ul class="pv-seq pairs">${q.pairs.filter(p => p.left.trim() && p.right.trim()).map(p => `<li>${esc(p.left)} <b>↔</b> ${reveal ? esc(p.right) : '?'}</li>`).join('')}</ul>`;
    } else if (type === 'sky' || type === 'trace') {
        middle = `<div class="sky-editor-map pv-sky"><canvas data-sky-q="${q.id}" data-sky-mode="${reveal ? 'reveal' : 'preview'}"></canvas></div>`;
    } else if (type === 'skyid') {
        middle = `<div class="sky-editor-map pv-sky"><canvas data-sky-q="${q.id}" data-sky-mode="${reveal ? 'reveal' : 'preview'}"></canvas></div>`
            + (q.answerMode === 'text' ? '' : `<div class="pv-choices">${q.choices.map((c, i) => c.text.trim() ? `<div class="pv-choice c${i} ${reveal ? (c.correct ? 'right' : 'wrong') : ''}"><span class="choice-letter">${CHOICE_LETTERS[i]}</span>${esc(c.text)}</div>` : '').join('')}</div>`);
    } else if (typeof extraPreviewMiddle === "function") {
        middle = extraPreviewMiddle(q, type, reveal);
    }
    const qImg = type !== 'image' && q.img && hasImage(q.img)
        ? `<img class="pv-img ${type === 'reveal' && !reveal ? 'pv-blur' : ''}" src="${imageUrl(q.img)}" alt="">` : '';
    const answer = QF.answerText(q, type);
    const answerBlock = reveal ? `
        <div class="pv-answer">
            ${type === 'image' && q.variant === 'grid' ? `<span class="eyebrow">Réponse</span><strong>${q.grid.cells.map(i => cellLabel(i, q.grid.cols)).join(', ') || '?'}${q.a ? ' · ' + esc(q.a) : ''}</strong>`
            : `<span class="eyebrow">Réponse</span><strong>${esc(answer) || '?'}</strong>`}
            ${type === 'estimate' && q.scoring.mode === 'zone' ? `<small>Marge : ± ${QF.formatNumber(q.scoring.tolerance)} ${q.scoring.toleranceType === 'pct' ? '%' : esc(q.unit)}</small>` : ''}
            ${q.d ? `<p>${QF.formatText(q.d)}</p>` : ''}
            ${q.imgAnswer && hasImage(q.imgAnswer) ? `<img class="pv-img" src="${imageUrl(q.imgAnswer)}" alt="">` : ''}
        </div>` : '';

    const questionHtml = TYPES[type].plainText ? esc(q.q) : QF.formatText(q.q);
    openModal(`
        <div class="preview">
            <div class="pv-screen">
                <div class="pv-meta">
                    <span class="eyebrow">${esc(round.title)}${theme ? ' · ' + esc(theme.name) : ''} · Question ${index + 1}/${list.length}</span>
                    <span class="pts-badge">${pts} pt${pts > 1 ? 's' : ''}</span>
                </div>
                <h2 class="pv-question">${questionHtml || '<i>Question vide</i>'}</h2>
                ${qImg}
                ${middle}
                ${type === 'estimate' ? `<p class="pv-hint">${w.each[0].toUpperCase() + w.each.slice(1)} donne sa valeur${q.unit ? ' en <b>' + esc(q.unit) + '</b>' : ''} sur son téléphone.</p>` : ''}
                ${answerBlock}
            </div>
            <div class="pv-phone">
                <span class="eyebrow">Sur les téléphones</span>
                <div class="phone">${phoneMockHtml(q, type)}</div>
            </div>
        </div>
        <div class="modal-actions">
            <button class="btn btn-ghost" data-act="preview-nav" data-delta="-1" ${index === 0 ? 'disabled' : ''}>${ICON.left} Précédente</button>
            <button class="btn btn-ghost" data-act="preview-nav" data-delta="1" ${index === list.length - 1 ? 'disabled' : ''}>Suivante ${ICON.right}</button>
            <span class="spacer"></span>
            <button class="btn btn-secondary" data-act="preview-reveal">${reveal ? 'Masquer la réponse' : 'Afficher la réponse'}</button>
            <button class="btn btn-primary" data-act="modal-close">Fermer</button>
        </div>`, { wide: true });
}

function phoneMockHtml(q, type) {
    if (TYPES[type].buzzer) return '<div class="ph-buzzer">BUZZ</div>';
    if (type === 'qcm') return `<div class="ph-choices">${q.choices.map((c, i) => c.text.trim() ? `<span class="pv-choice c${i}"><span class="choice-letter">${CHOICE_LETTERS[i]}</span>${esc(c.text)}</span>` : '').join('')}</div>`;
    if (type === 'truefalse') return '<div class="ph-choices"><span class="pv-choice c2">Vrai</span><span class="pv-choice c3">Faux</span></div>';
    if (type === 'estimate') return `<div class="ph-estimate"><span class="ph-input">…</span>${q.unit ? `<span>${esc(q.unit)}</span>` : ''}</div><span class="ph-btn">Valider</span>`;
    if (type === 'text') return '<div class="ph-estimate"><span class="ph-input">Votre réponse</span></div><span class="ph-btn">Valider</span>';
    if (type === 'order') return `<span class="ph-note">Toucher les éléments dans l'ordre</span><div class="ph-choices">${q.items.filter(s => s.trim()).map(s => `<span class="pv-choice c1">${esc(s)}</span>`).reverse().join('')}</div><span class="ph-btn">Valider</span>`;
    if (type === 'match') return `<div class="ph-choices">${q.pairs.filter(p => p.left.trim()).map(p => `<span class="pv-choice c0">${esc(p.left)} → …</span>`).join('')}</div><span class="ph-btn">Valider</span>`;
    if (type === 'geo' && typeof geoMapSrc === 'function') return `${geoMapSrc(q) ? `<img class="ph-img" src="${esc(geoMapSrc(q))}" alt="">` : ''}<span class="ph-note">Toucher la carte pour placer l'épingle, zoom ×2 / ×4</span><span class="ph-btn">Valider</span>`;
    if (type === 'sky') return `<div class="ph-sky ${q.view.mode === 'eyepiece' ? 'ph-eyepiece' : ''}"></div><span class="ph-note">${q.view.mode === 'fixed' ? 'Toucher la carte pour placer' : q.view.mode === 'eyepiece' ? 'Glisser pour pointer, chercheur, valider au centre' : 'Glisser, pincer, puis toucher pour placer'}</span><span class="ph-btn">Valider</span>`;
    if (type === 'trace') return '<div class="ph-sky"></div><span class="ph-note">Toucher les étoiles à relier</span><span class="ph-btn">Valider</span>';
    if (type === 'skyid') return q.answerMode === 'text' ? phoneMockHtml(q, 'text') : phoneMockHtml(q, 'qcm');
    if (type === 'image') {
        if (q.variant === 'grid') {
            const g = q.grid;
            const cells = [];
            for (let i = 0; i < g.rows * g.cols; i++) cells.push(`<span>${cellLabel(i, g.cols)}</span>`);
            return `<div class="ph-grid" style="grid-template-columns: repeat(${g.cols}, 1fr)">${cells.join('')}</div><span class="ph-btn">Valider</span>`;
        }
        return `${q.img ? `<img class="ph-img" src="${imageUrl(q.img)}" alt="">` : ''}<span class="ph-note">Toucher pour placer l'épingle, pincer pour zoomer</span><span class="ph-btn">Valider</span>`;
    }
    return '';
}

// =====================================================================
// Actions
// =====================================================================
const ACTIONS = {
    'nav': el => navigate(el.dataset.id),
    'add-round': () => showTypePicker(),
    'open-zip': () => $('#open-zip').click(),
    'import-base': () => importBaseQuiz(),
    'modal-close': () => closeModal(),

    'create-round': el => {
        const round = QF.newRound(el.dataset.type);
        if (round.themes) round.themes.push(QF.newTheme(''));
        state.quiz.rounds.push(round);
        closeModal();
        touch();
        navigate(round.id);
        const input = $('.title-input');
        if (input) { input.focus(); input.select(); }
    },

    'round-move': el => {
        const list = state.quiz.rounds;
        if (moveItem(list, list.findIndex(r => r.id === el.dataset.id), Number(el.dataset.delta))) { touch(); renderAll(); }
    },
    'round-test': el => { testQuiz(el.dataset.id); },
    'rules-preview': () => { testQuiz(null, null, true); },
    'round-dup': el => {
        const src = findRound(el.dataset.id);
        const copy = QF.clone(src);
        copy.id = QF.uid('r');
        copy.title = src.title + ' (copie)';
        (copy.themes || []).forEach(t => { t.id = QF.uid('t'); });
        QF.roundQuestions(copy).forEach(q => { q.id = QF.uid('q'); });
        state.quiz.rounds.splice(state.quiz.rounds.indexOf(src) + 1, 0, copy);
        touch();
        navigate(copy.id);
        showToast('Manche dupliquée.');
    },
    'round-del': el => {
        const list = state.quiz.rounds;
        const i = list.findIndex(r => r.id === el.dataset.id);
        list.splice(i, 1);
        touch();
        navigate(list[Math.min(i, list.length - 1)] ? list[Math.min(i, list.length - 1)].id : 'quiz');
        showToast('Manche supprimée.');
    },

    'add-theme': el => {
        const round = findRound(el.dataset.id);
        const theme = QF.newTheme('');
        round.themes.push(theme);
        touch();
        renderMain();
        const input = document.querySelector(`#theme-${theme.id} .theme-name`);
        if (input) { input.focus(); input.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    },
    'theme-move': el => {
        const { round } = findTheme(el.dataset.id);
        if (moveItem(round.themes, round.themes.findIndex(t => t.id === el.dataset.id), Number(el.dataset.delta))) { touch(); renderMain(); }
    },
    'theme-del': el => {
        const { round } = findTheme(el.dataset.id);
        round.themes.splice(round.themes.findIndex(t => t.id === el.dataset.id), 1);
        touch();
        renderMain();
    },

    'add-question': el => {
        const round = findRound(el.dataset.id);
        const q = round.type === 'mixed' ? QF.newQuestion(el.dataset.qtype, true) : QF.newQuestion(round.type);
        const list = el.dataset.theme ? findTheme(el.dataset.theme).theme.questions : round.questions;
        // On reprend la difficulté de la question précédente : pratique pour saisir à la chaîne
        if (list.length) q.difficulty = list[list.length - 1].difficulty;
        list.push(q);
        state.open.add(q.id);
        touch();
        renderMain();
        const card = document.getElementById('card-' + q.id);
        if (card) {
            card.scrollIntoView({ block: 'center', behavior: 'smooth' });
            const input = card.querySelector('.q-input');
            if (input) input.focus({ preventScroll: true });
        }
    },
    'toggle-q': el => {
        const id = el.dataset.id;
        if (state.open.has(id)) state.open.delete(id); else state.open.add(id);
        rerenderCard(id);
        if (state.open.has(id)) {
            const input = document.querySelector(`#card-${id} .q-input`);
            if (input) input.focus({ preventScroll: true });
        }
    },
    'expand-all': el => { QF.roundQuestions(findRound(el.dataset.id)).forEach(q => state.open.add(q.id)); renderMain(); },
    'collapse-all': () => { state.open.clear(); renderMain(); },
    'q-move': el => {
        const f = findQuestion(el.dataset.id);
        if (moveItem(f.list, f.index, Number(el.dataset.delta))) { touch(); renderMain(); }
    },
    'q-dup': el => {
        const f = findQuestion(el.dataset.id);
        const copy = QF.clone(f.q);
        copy.id = QF.uid('q');
        f.list.splice(f.index + 1, 0, copy);
        state.open.add(copy.id);
        touch();
        renderMain();
        const card = document.getElementById('card-' + copy.id);
        if (card) card.scrollIntoView({ block: 'center', behavior: 'smooth' });
    },
    'q-del': el => {
        const f = findQuestion(el.dataset.id);
        f.list.splice(f.index, 1);
        state.open.delete(f.q.id);
        touch();
        renderMain();
    },
    'q-preview': el => showPreview(el.dataset.id),
    'q-test': el => { const f = findQuestion(el.dataset.id); if (f) testQuiz(f.round.id, f.q.id); },

    // Listes d'une question : éléments à ordonner (« items ») ou paires (« pairs »)
    'seq-add': el => {
        const q = findQuestion(el.dataset.id).q;
        const list = q[el.dataset.list];
        if (el.dataset.list === 'items' && list.length < 8) list.push('');
        if (el.dataset.list === 'pairs' && list.length < 6) list.push({ left: '', right: '' });
        touch();
        rerenderCard(q.id);
        const inputs = document.querySelectorAll(`#card-${q.id} .seq-row input`);
        if (inputs.length) inputs[el.dataset.list === 'pairs' ? inputs.length - 2 : inputs.length - 1].focus();
    },
    'seq-del': el => {
        const q = findQuestion(el.dataset.id).q;
        const list = q[el.dataset.list];
        if (list.length > 2) list.splice(Number(el.dataset.i), 1);
        touch();
        rerenderCard(q.id);
    },
    'seq-move': el => {
        const q = findQuestion(el.dataset.id).q;
        if (moveItem(q[el.dataset.list], Number(el.dataset.i), Number(el.dataset.delta))) { touch(); rerenderCard(q.id); }
    },
    'media-pick': el => {
        pendingMediaTarget = el.dataset.id;
        const input = $('#media-input');
        input.value = '';
        input.click();
    },
    'media-remove': el => {
        const q = findQuestion(el.dataset.id).q;
        q.media = null;
        touch();
        rerenderCard(q.id);
    },
    'library': el => openLibrary(el.dataset.id),
    'library-import': () => importFromLibrary(),
    'print': el => printQuiz(el.dataset.answers === '1'),
    'preview-reveal': () => showPreview(previewState.qid, !previewState.reveal),
    'preview-nav': el => {
        const f = findQuestion(previewState.qid);
        const next = f.list[f.index + Number(el.dataset.delta)];
        if (next) showPreview(next.id, false);
    },

    // Valeur fixée par un bouton (contrôle segmenté)
    'set': el => {
        const obj = scopeObject(el.dataset.scope, el.dataset.id);
        if (!obj) return;
        let v = el.dataset.value;
        if (el.dataset.kind === 'int') v = Number(v);
        if (el.dataset.kind === 'bool') v = v === 'true';
        setPath(obj, el.dataset.path, v);
        touch();
        afterChange(el);
    },

    // Roue des événements du quiz
    'wheel-custom': () => {
        state.quiz.wheel = { events: QF.defaultWheel() };
        touch();
        renderMain();
    },
    'wheel-reset': async () => {
        if (!(await confirmModal({ title: 'Revenir à la roue par défaut ?', text: 'Les cases de ce quiz seront remplacées par la roue par défaut.', ok: 'Revenir', danger: true }))) return;
        delete state.quiz.wheel;
        touch();
        renderMain();
    },
    'wheel-add': () => {
        const w = state.quiz.wheel;
        if (!w || w.events.length >= QF.WHEEL_MAX) return;
        w.events.push(QF.normalizeWheelEvent({ id: QF.uid('w'), emoji: '🎲', label: 'Nouvelle case', effect: 'points', target: 'random', amount: 20, unit: 'pts' }));
        touch();
        renderMain();
        const rows = document.querySelectorAll('.wheel-row .wheel-label');
        if (rows.length) { rows[rows.length - 1].focus(); rows[rows.length - 1].select(); }
    },
    'wheel-del': el => {
        const w = state.quiz.wheel;
        if (!w) return;
        if (w.events.length <= 1) { showToast('Gardez au moins une case sur la roue.'); return; }
        w.events = w.events.filter(e => e.id !== el.dataset.id);
        touch();
        renderMain();
    },
    'wheel-move': el => {
        const w = state.quiz.wheel;
        if (!w) return;
        const i = w.events.findIndex(e => e.id === el.dataset.id);
        if (i < 0 || !moveItem(w.events, i, Number(el.dataset.delta))) return;
        touch();
        renderMain();
    },
    // Aperçu : la roue tourne et s'arrête sur une case (rien n'est appliqué)
    'wheel-test': () => {
        const events = QF.wheelEventsOf(state.quiz);
        const svg = document.querySelector('#wheel-preview .wheel-svg');
        const out = document.getElementById('wheel-test-out');
        if (!svg) return;
        const k = Math.floor(Math.random() * events.length), step = 360 / events.length;
        const turn = (Number(svg.dataset.turn) || 0) + 1;
        svg.dataset.turn = turn;
        svg.style.transition = 'transform 2.6s cubic-bezier(0.12, 0.6, 0.12, 1)';
        svg.style.transform = `rotate(${turn * 360 * 4 - (k * step + step / 2)}deg)`;
        if (out) out.textContent = '';
        setTimeout(() => { if (out) out.textContent = `${events[k].emoji} ${events[k].label} : ${QF.wheelEventDesc(events[k])}`; }, 2650);
    },

    // Compositions de partie
    'comp-add': () => {
        const list = state.quiz.compositions = state.quiz.compositions || [];
        const c = { id: QF.uid('c'), name: '', setup: newGameSetup() };
        list.push(c);
        touch();
        renderMain();
        openCompositionEditor(c.id);
    },
    'comp-edit': el => openCompositionEditor(el.dataset.id),
    'comp-dup': el => {
        const list = state.quiz.compositions || [];
        const i = list.findIndex(c => c.id === el.dataset.id);
        if (i < 0 || list.length >= 20) return;
        list.splice(i + 1, 0, { id: QF.uid('c'), name: (list[i].name || 'Composition') + ' (copie)', setup: QF.clone(list[i].setup) });
        touch();
        renderMain();
    },
    'comp-del': async el => {
        const list = state.quiz.compositions || [];
        const c = list.find(x => x.id === el.dataset.id);
        if (!c || !(await confirmModal({ title: 'Supprimer la composition ?', text: `« ${esc(c.name || 'Sans nom')} » ne sera plus proposée le soir.`, ok: 'Supprimer', danger: true }))) return;
        state.quiz.compositions = list.filter(x => x !== c);
        touch();
        renderMain();
    },

    'choice-correct': el => {
        const q = findQuestion(el.dataset.id).q;
        const c = q.choices[Number(el.dataset.i)];
        c.correct = !c.correct;
        touch();
        rerenderCard(q.id);
    },
    'choice-add': el => {
        const q = findQuestion(el.dataset.id).q;
        if (q.choices.length < 4) q.choices.push({ text: '', correct: false });
        touch();
        rerenderCard(q.id);
        const inputs = document.querySelectorAll(`#card-${q.id} .choice input`);
        if (inputs.length) inputs[inputs.length - 1].focus();
    },
    'choice-del': el => {
        const q = findQuestion(el.dataset.id).q;
        if (q.choices.length > 2) q.choices.splice(Number(el.dataset.i), 1);
        touch();
        rerenderCard(q.id);
    },

    'grid-cell': el => {
        const q = findQuestion(el.dataset.id).q;
        const i = Number(el.dataset.i);
        const k = q.grid.cells.indexOf(i);
        if (k >= 0) q.grid.cells.splice(k, 1); else q.grid.cells.push(i);
        q.grid.cells.sort((a, b) => a - b);
        el.classList.toggle('on', k < 0);
        touch();
    },
    'sky-pick': el => {
        const q = findQuestion(el.dataset.id).q;
        // « M31 · Galaxie d'Andromède » → « Galaxie d'Andromède (M31) »
        const name = el.dataset.name.replace(/^((?:M|NGC |IC )\d+) · (.+)$/, '$2 ($1)');
        if (el.dataset.body) {
            // Astre du Système solaire : il faut une date (maintenant, à défaut)
            if (!q.site.date) q.site.date = new Date().toISOString().slice(0, 16) + 'Z';
            q.site.on = true;
            const b = SkyAstro.body(el.dataset.body, q.site.date);
            q.target = { ra: Math.round(b.ra * 100) / 100, dec: Math.round(b.dec * 100) / 100, name, body: el.dataset.body };
        } else q.target = { ra: Number(el.dataset.ra), dec: Number(el.dataset.dec), name, body: '' };
        if (!q.q.trim()) q.q = q.scoring ? `Placez ${name} sur la carte du ciel.` : 'Quel est cet astre ?';
        if (!q.scoring) { q.view.ra = q.target.ra; q.view.dec = q.target.dec; }
        // Champ fixe : centré près de l'objet (pas pile dessus, sinon la réponse serait au milieu)
        if (q.scoring && q.view.mode === 'fixed' && QF.skyDistance(q.view, q.target) > q.view.fov * 0.4) {
            const off = q.view.fov * 0.22;
            q.view.ra = Math.round((((q.target.ra + (Math.random() - 0.5) * 2 * off / Math.max(0.2, Math.cos(q.target.dec * Math.PI / 180))) % 360) + 360) % 360 * 100) / 100;
            q.view.dec = Math.round(Math.max(-85, Math.min(85, q.target.dec + (Math.random() - 0.5) * 2 * off)) * 100) / 100;
        }
        skyEditorViews.set(q.id, { ra: q.target.ra, dec: q.target.dec, fov: Math.max(40, q.view.fov) });
        touch();
        rerenderCard(q.id);
    },
    'sky-center': el => {
        const q = findQuestion(el.dataset.id).q;
        if (q.target.ra == null) return;
        skyEditorMaps.forEach((map, canvas) => { if (canvas.dataset.skyQ === q.id && canvas.dataset.skyMode === 'edit') map.setView({ ra: q.target.ra, dec: q.target.dec }); });
        skyEditorViews.set(q.id, { ra: q.target.ra, dec: q.target.dec, fov: (skyEditorViews.get(q.id) || q.view).fov });
    },
    'sky-use-view': el => {
        const q = findQuestion(el.dataset.id).q;
        const v = skyEditorViews.get(q.id);
        if (!v) return;
        q.view.ra = v.ra; q.view.dec = v.dec;
        q.view.fov = q.view.mode === 'eyepiece' ? Math.max(1, Math.min(30, Math.round(v.fov))) : Math.max(10, Math.min(180, Math.round(v.fov)));
        // Vue horizon : on garde aussi la direction du regard
        if (v.az != null && q.site) { q.site.az = v.az; q.site.alt = Math.max(-20, Math.min(90, v.alt)); }
        touch();
        rerenderCard(q.id);
        showToast(q.view.mode === 'fixed' ? `Champ des joueurs : ${q.view.fov}° autour de cette vue` : `Vue de départ des joueurs : ${q.view.fov}°`);
    },
    'pin-place': (el, e) => {
        const q = findQuestion(el.dataset.id).q;
        const rect = el.getBoundingClientRect();
        q.pin.x = Math.round(Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)) * 10000) / 10000;
        q.pin.y = Math.round(Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)) * 10000) / 10000;
        // Rapport hauteur / largeur : les distances se mesurent sans déformation, même sans charger l'image
        q.pin.aspect = Math.round((rect.height / rect.width) * 10000) / 10000;
        touch();
        rerenderCard(q.id);
    },

    'img-pick': el => {
        pendingImageTarget = { scope: el.dataset.scope, id: el.dataset.id, path: el.dataset.path };
        const input = $('#image-input');
        input.value = '';
        input.click();
    },
    'img-remove': el => {
        const obj = scopeObject(el.dataset.scope, el.dataset.id);
        setPath(obj, el.dataset.path, null);
        touch();
        refreshAfterImage(el.dataset.scope, el.dataset.id);
    },

    'goto-issue': el => {
        closeModal();
        const roundId = el.dataset.round;
        if (!roundId) return navigate('quiz');
        if (el.dataset.q) state.open.add(el.dataset.q);
        navigate(roundId);
        const target = el.dataset.q ? document.getElementById('card-' + el.dataset.q)
            : el.dataset.theme ? document.getElementById('theme-' + el.dataset.theme) : null;
        if (target) {
            target.scrollIntoView({ block: 'center' });
            target.classList.add('flash');
            setTimeout(() => target.classList.remove('flash'), 1600);
        }
    },
    'export-anyway': () => { closeModal(); doExport(); }
};

// Boutons « Supprimer » : premier clic = demande de confirmation, second clic = action
function armConfirm(el) {
    if (el.classList.contains('armed')) return true;
    el.classList.add('armed');
    el.dataset.label = el.innerHTML;
    el.innerHTML = esc(el.dataset.confirm);
    clearTimeout(el._armTimer);
    el._armTimer = setTimeout(() => {
        el.classList.remove('armed');
        el.innerHTML = el.dataset.label;
    }, 4000);
    return false;
}

document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || !el.dataset.act || el.disabled) return;
    const fn = ACTIONS[el.dataset.act];
    if (!fn) return;
    if (el.dataset.confirm && !armConfirm(el)) { e.preventDefault(); return; }
    e.preventDefault();
    fn(el, e);
});

document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('#modal-root').classList.contains('open')) closeModal();
    // Entrée sur un en-tête de carte = déplier
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('q-head')) {
        e.preventDefault();
        ACTIONS['toggle-q'](e.target);
    }
});

// --- Champs liés aux données
function readInput(el) {
    const kind = el.dataset.kind;
    if (kind === 'bool') return el.checked;
    const v = el.value;
    switch (kind) {
        case 'int': {
            const n = parseNumber(v);
            return n == null || Number.isNaN(n) ? undefined : Math.round(n);
        }
        case 'intnull': {
            const n = parseNumber(v);
            return n == null ? null : (Number.isNaN(n) ? undefined : Math.max(0, Math.round(n)));
        }
        case 'num': {
            const n = parseNumber(v);
            return n == null || Number.isNaN(n) ? undefined : n;
        }
        case 'numnull': {
            const n = parseNumber(v);
            return n == null ? null : (Number.isNaN(n) ? undefined : n);
        }
        case 'pct': return Number(v) / 100;
        case 'boolstr': return v === 'true';
        case 'lines': return v.split('\n').map(s => s.trim()).filter(Boolean);
        case 'tags': return v.split(',').map(s => s.trim().slice(0, 30)).filter(Boolean).slice(0, 12);
        default: return v;
    }
}

function clampToInput(el, v) {
    if (typeof v !== 'number') return v;
    // Bornes min / max des champs numériques seulement (un <select> n'en a pas : el.min y vaut undefined)
    const lo = el.getAttribute('min'), hi = el.getAttribute('max');
    const min = lo != null && lo !== '' && Number.isFinite(Number(lo)) ? Number(lo) : -Infinity;
    const max = hi != null && hi !== '' && Number.isFinite(Number(hi)) ? Number(hi) : Infinity;
    return Math.min(max, Math.max(min, v));
}

const HOOKS = {
    // Changement du nombre de colonnes : on garde les cases cochées à la même place
    'grid-cols': (obj, oldCols) => {
        const g = obj.grid;
        g.cells = g.cells.map(i => ({ r: Math.floor(i / oldCols), c: i % oldCols }))
            .filter(p => p.c < g.cols && p.r < g.rows)
            .map(p => p.r * g.cols + p.c);
    }
};

function applyInput(el, final) {
    const obj = scopeObject(el.dataset.scope, el.dataset.id);
    if (!obj) return;
    let v = readInput(el);
    if (v === undefined) return;                       // saisie incomplète : on attend
    if (el.dataset.kind !== 'pct') {
        if (final) v = clampToInput(el, v);
        else if (typeof v === 'number' && clampToInput(el, v) !== v) return;   // hors bornes pendant la frappe
    }
    const old = getPath(obj, el.dataset.path);
    if (old === v) { if (final) afterChange(el, true); return; }
    setPath(obj, el.dataset.path, v);
    if (el.dataset.hook && HOOKS[el.dataset.hook]) HOOKS[el.dataset.hook](obj, old);
    // Lignes : on retire les cases hors grille
    if (el.dataset.path === 'grid.rows') obj.grid.cells = obj.grid.cells.filter(i => i < obj.grid.rows * obj.grid.cols);
    touch();
    afterChange(el, final);
}

function afterChange(el, final) {
    const scope = el.dataset.scope;
    const id = el.dataset.id;
    const refresh = el.dataset.refresh;
    if (el.dataset.live === 'pin') return updatePinLive(id);
    if (refresh === 'all') return renderAll();
    if (refresh === 'main') { renderSidebar(); return renderMain(); }
    if (refresh === 'scoring') return refreshScoringPlan();
    if (refresh === 'wheel') return refreshWheelPanel(el, final);
    if (refresh === 'side') renderSidebar();
    if (scope === 'question') {
        if (refresh === 'card' && (final || el.tagName === 'BUTTON' || el.tagName === 'SELECT')) rerenderCard(id);
        else refreshCardHead(id);
    }
    if (scope === 'quiz') renderSidebar();
    if (el.tagName === 'SELECT' && scope === 'question') rerenderCard(id);
}

function updatePinLive(qid) {
    const q = findQuestion(qid).q;
    const zone = document.querySelector(`#board-${qid} .pin-zone`);
    if (zone) zone.style.width = (q.pin.radius * 200) + '%';
    const label = document.querySelector(`[data-radius-label="${qid}"]`);
    if (label) label.textContent = pctLabel(q.pin.radius);
    const outer = document.querySelector(`#board-${qid} .pin-outer`);
    if (outer) {
        outer.style.width = (q.pin.outer * 200) + '%';
        outer.style.setProperty('--inner', Math.min(100, (q.pin.radius / q.pin.outer) * 100) + '%');
    }
    const outerLabel = document.querySelector(`[data-outer-label="${qid}"]`);
    if (outerLabel) outerLabel.textContent = pctLabel(q.pin.outer);
    // Les remarques (ex. grand cercle trop petit) suivent le curseur
    refreshCardHead(qid);
}

document.addEventListener('input', e => {
    const el = e.target;
    if (!el.dataset || !el.dataset.path || !el.dataset.scope || el.dataset.act) return;
    if (el.type === 'checkbox' || el.tagName === 'SELECT') return;
    if (el.dataset.refresh === 'card') return;   // grille : appliqué à la validation du champ
    applyInput(el, false);
});

document.addEventListener('change', e => {
    const el = e.target;
    if (!el.dataset || !el.dataset.path || !el.dataset.scope || el.dataset.act) return;
    applyInput(el, true);
    // On réaffiche la valeur bornée / normalisée
    const obj = scopeObject(el.dataset.scope, el.dataset.id);
    if (obj && el.type === 'number') {
        const v = getPath(obj, el.dataset.path);
        el.value = v == null ? '' : v;
    }
});

// =====================================================================
// Images
// =====================================================================
let pendingImageTarget = null;

$('#image-input').addEventListener('change', e => {
    const file = e.target.files[0];
    if (file && pendingImageTarget) setImageFromFile(pendingImageTarget, file);
});

// Son / vidéo
let pendingMediaTarget = null;
$('#media-input').addEventListener('change', e => {
    const file = e.target.files[0];
    if (file && pendingMediaTarget) setMediaFromFile(pendingMediaTarget, file);
});

async function setMediaFromFile(qid, file) {
    const found = findQuestion(qid);
    if (!found) return;
    const ext = QF.extOf(file.name || '');
    if (!QF.MEDIA_TYPES[ext]) { showToast('Format non pris en charge (MP3, OGG, WAV, M4A, MP4, WebM).', 'error'); return; }
    if (file.size > 30 * 1024 * 1024) { showToast('Fichier trop lourd (30 Mo maximum) : raccourcissez-le ou compressez-le.', 'error'); return; }
    const path = `media/${QF.uid('m')}.${ext}`;
    const blob = new Blob([file], { type: QF.MEDIA_TYPES[ext] });
    state.images.set(path, { blob, url: URL.createObjectURL(blob) });
    found.q.media = path;
    touch();
    rerenderCard(qid);
    showToast(`Fichier ajouté (${QF.formatBytes(blob.size)}).`, 'ok');
}

async function setImageFromFile(target, file) {
    const obj = scopeObject(target.scope, target.id);
    if (!obj) return;
    showToast('Préparation de l\'image…');
    try {
        const res = await QF.prepareImage(file);
        const path = addImage(res.blob, res.ext);
        setPath(obj, target.path, path);
        touch();
        refreshAfterImage(target.scope, target.id);
        showToast(`Image ajoutée (${res.width}×${res.height} px, ${QF.formatBytes(res.blob.size)}).`, 'ok');
    } catch (err) {
        showToast(err.message || 'Image illisible.', 'error');
    }
}

function refreshAfterImage(scope, id) {
    if (scope === 'question') rerenderCard(id);
    else renderMain();
}

// =====================================================================
// Glisser-déposer : image sur une zone d'image, .zip n'importe où
// =====================================================================
let dragDepth = 0;
window.addEventListener('dragenter', e => {
    if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    dragDepth++;
    document.body.classList.add('dragging');
});
window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) document.body.classList.remove('dragging');
});
window.addEventListener('dragover', e => {
    if (!e.dataTransfer) return;
    e.preventDefault();
    if (!document.body.classList.contains('dragging')) return;
    document.querySelectorAll('.drag-over').forEach(x => x.classList.remove('drag-over'));
    const field = e.target.closest && e.target.closest('.img-field, .board, .q-card');
    if (field) field.classList.add('drag-over');
    $('#drop-hint').hidden = !!field;
});
window.addEventListener('drop', e => {
    e.preventDefault();
    dragDepth = 0;
    document.body.classList.remove('dragging');
    $('#drop-hint').hidden = true;
    document.querySelectorAll('.drag-over').forEach(x => x.classList.remove('drag-over'));
    const file = e.dataTransfer && e.dataTransfer.files[0];
    if (!file) return;
    if (/\.zip$/i.test(file.name) || file.type === 'application/zip' || file.type === 'application/x-zip-compressed') {
        openZipFile(file);
        return;
    }
    let field = e.target.closest && e.target.closest('.img-field');
    if (!field && e.target.closest && e.target.closest('.board')) {
        const card = e.target.closest('.q-card');
        if (card) field = { dataset: { scope: 'question', id: card.dataset.qid, path: 'img' } };
    }
    // Ailleurs sur une question : image de la question si elle n'en a pas, sinon image de la réponse
    if (!field && e.target.closest && e.target.closest('.q-card')) {
        const card = e.target.closest('.q-card');
        const found = findQuestion(card.dataset.qid);
        if (found) field = { dataset: { scope: 'question', id: card.dataset.qid, path: !found.q.img || found.q.imgAnswer ? 'img' : 'imgAnswer' } };
    }
    if (field && /^image\//.test(file.type || 'image/')) {
        setImageFromFile({ scope: field.dataset.scope, id: field.dataset.id, path: field.dataset.path }, file);
    } else {
        showToast('Déposez une image sur une zone « image », ou un .quiz.zip pour l\'ouvrir.');
    }
});

// =====================================================================
// Nouveau / ouvrir / importer / exporter
// =====================================================================
function isEmptyQuiz() {
    return !state.quiz.rounds.length && !state.quiz.meta.title.trim();
}

async function confirmReplace(what) {
    if (isEmptyQuiz()) return true;
    return confirmModal({
        title: 'Remplacer le quiz en cours ?',
        text: `${what} remplacera le brouillon actuel « ${esc(state.quiz.meta.title) || 'sans titre'} ».${state.dirty ? ' <b>Il a été modifié depuis le dernier export</b> : exportez-le d\'abord si vous voulez le garder.' : ''}`,
        ok: 'Remplacer',
        danger: state.dirty
    });
}

function loadQuiz(quiz, images) {
    clearImages();
    state.quiz = quiz;
    images.forEach((blob, path) => state.images.set(path, { blob, url: URL.createObjectURL(blob) }));
    state.open.clear();
    state.view = 'quiz';
    renderAll();
    saveDraft();
}

async function newQuizAction() {
    if (!(await confirmReplace('Un nouveau quiz'))) return;
    state.dirty = false;
    loadQuiz(QF.newQuiz(), new Map());
    showToast('Nouveau quiz.');
}

function openZipFromInput(input) {
    const file = input.files[0];
    input.value = '';
    if (file) openZipFile(file);
}

async function openZipFile(file) {
    if (!(await confirmReplace(`L'ouverture de « ${esc(file.name)} »`))) return;
    try {
        const { quiz, images, warnings } = await QF.readQuizZip(file);
        // Les images allégées pour téléphones sont recalculées à l'export
        QF.forEachQuestion(quiz, q => { if ('phoneImg' in q) q.phoneImg = null; });
        state.dirty = false;
        loadQuiz(quiz, images);
        if (warnings.length) {
            openModal(`<h2>Quiz ouvert, avec des remarques</h2><ul class="issue-list">${warnings.map(w => `<li class="warning">${esc(w)}</li>`).join('')}</ul>
                <div class="modal-actions"><button class="btn btn-primary" data-act="modal-close">OK</button></div>`);
        } else {
            showToast(`« ${state.quiz.meta.title || file.name} » ouvert : ${plural(QF.countQuestions(quiz), 'question')}.`, 'ok');
        }
    } catch (err) {
        showToast('Impossible d\'ouvrir ce fichier : ' + (err.message || err), 'error');
    }
}

function loadScript(src) {
    return new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = resolve;
        s.onerror = () => reject(new Error('Fichier introuvable : ' + src));
        document.head.appendChild(s);
    });
}

async function importBaseQuiz() {
    if (!(await confirmReplace('Le quiz de base'))) return;
    try {
        if (!window.QUESTION_BANK) await loadScript('js/questions.js');
        state.dirty = true;
        loadQuiz(QF.fromQuestionBank(window.QUESTION_BANK), new Map());
        showToast(`Quiz de base importé : ${plural(QF.countQuestions(state.quiz), 'question')}.`, 'ok');
    } catch (err) {
        showToast(err.message, 'error');
    }
}

function exportZip() {
    refreshValidation();
    if (state.issues.length) showCheck(true);
    else doExport();
}

// Fabrique le .zip du quiz (export, envoi dans la banque)
async function buildExportZip() {
    const quiz = QF.clone(state.quiz);
    const images = new Map([...state.images].map(([p, im]) => [p, im.blob]));
    // Images allégées pour l'épingle, générées à partir de l'image du plateau
    const tasks = [];
    QF.forEachQuestion(quiz, (q, round) => {
        const qt = QF.questionType(q, round);
        if (qt === 'geo') {
            // Carte importée : version allégée pour les téléphones (les cartes intégrées sont sur le site)
            q.phoneImg = null;
            if (q.map === 'custom' && q.mapImg && images.has(q.mapImg)) {
                tasks.push(phoneImageFor(q.mapImg, q.pin.quality).then(res => {
                    q.phoneImg = `phone/${q.id}.${res.ext}`;
                    images.set(q.phoneImg, res.blob);
                }));
            }
            return;
        }
        if (qt !== 'image') return;
        q.phoneImg = null;
        if (q.variant === 'pin' && q.img && images.has(q.img)) {
            tasks.push(phoneImageFor(q.img, q.pin.quality).then(res => {
                q.phoneImg = `phone/${q.id}.${res.ext}`;
                images.set(q.phoneImg, res.blob);
            }));
        }
    });
    await Promise.all(tasks);
    const data = await QF.writeQuizZip(quiz, images);
    return { bytes: data, fileName: slugify(quiz.meta.title) + '.quiz.zip', title: quiz.meta.title };
}

async function doExport() {
    showToast('Création du .zip…');
    try {
        const { bytes: data, fileName: name } = await buildExportZip();
        const url = URL.createObjectURL(new Blob([data], { type: 'application/zip' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        state.dirty = false;
        saveDraft();
        showToast(`Exporté : ${name} (${QF.formatBytes(data.length)}).`, 'ok');
    } catch (err) {
        console.error(err);
        showToast('Échec de l\'export : ' + (err.message || err), 'error');
    }
}

// =====================================================================
// Icônes (SVG en ligne, couleur = currentColor)
// =====================================================================
const svg = d => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
    up: svg('<path d="M6 15l6-6 6 6"/>'),
    down: svg('<path d="M6 9l6 6 6-6"/>'),
    left: svg('<path d="M15 6l-6 6 6 6"/>'),
    right: svg('<path d="M9 6l6 6-6 6"/>'),
    plus: svg('<path d="M12 5v14M5 12h14"/>'),
    x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
    check: svg('<path d="M5 12.5l4.5 4.5L19 7"/>'),
    copy: svg('<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
    trash: svg('<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>'),
    eye: svg('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    image: svg('<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 9"/>'),
    open: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
    layout: svg('<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 9v12"/>'),
    list: svg('<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>'),
    play: svg('<path d="M8 5.5v13l11-6.5z"/>')
};

// =====================================================================
// Démarrage
// =====================================================================
(async function init() {
    const restored = await loadDraft();
    renderAll();
    if (typeof editorToolsReady === 'function') editorToolsReady();
    if (restored) setSaveStatus('saved');
    else $('#save-status').textContent = '';
})();

// =====================================================================
// Bibliothèque : reprendre des questions d'anciens quiz (.zip)
// =====================================================================
let library = null;   // { roundId, quiz, images, rows: [{ q, label, theme }] }

function openLibrary(roundId) {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.zip,application/zip';
    input.multiple = true;
    input.addEventListener('change', () => loadLibrary(roundId, [...input.files]));
    input.click();
}

async function loadLibrary(roundId, files) {
    const round = findRound(roundId);
    if (!round || !files.length) return;
    const rows = [];
    const images = new Map();
    for (const file of files) {
        try {
            const { quiz, images: imgs } = await QF.readQuizZip(file);
            imgs.forEach((blob, path) => images.set(file.name + '|' + path, blob));
            // Questions compatibles : même type que la manche (manche mixte : tous les types qu'elle accepte)
            const fits = type => round.type === 'mixed' ? QF.MIX_TYPES.includes(type) : type === round.type;
            quiz.rounds.forEach(r => {
                if (r.themes) { if (fits(r.type)) r.themes.forEach(t => t.questions.forEach(q => rows.push({ q, type: r.type, src: file.name, theme: t.name, from: r.title }))); }
                else r.questions.forEach(q => { const type = QF.questionType(q, r); if (fits(type)) rows.push({ q, type, src: file.name, theme: null, from: r.title }); });
            });
        } catch (e) {
            showToast(`${file.name} : ${e.message}`, 'error');
        }
    }
    if (!rows.length) {
        showToast(round.type === 'mixed' ? 'Aucune question compatible dans ce(s) fichier(s).' : `Aucune question de type « ${TYPES[round.type].label} » dans ce(s) fichier(s).`, 'error');
        return;
    }
    // Questions déjà présentes (même texte) : décochées par défaut
    const existing = new Set(QF.roundQuestions(round).map(q => QF.plainText(q.q).trim().toLowerCase()));
    library = { roundId, rows, images };
    const list = rows.map((r, i) => {
        const dup = existing.has(QF.plainText(r.q.q).trim().toLowerCase());
        return `
        <label class="lib-row ${dup ? 'dup' : ''}">
            <input type="checkbox" data-lib="${i}" ${dup ? '' : 'checked'}>
            <span class="lib-text">${esc(QF.plainText(r.q.q)) || '<i>(vide)</i>'}
                <small>${round.type === 'mixed' ? TYPES[r.type].short + ' · ' : ''}${esc(QF.plainText(QF.answerText(r.q, r.type)))}${r.theme ? ' · thème ' + esc(r.theme) : ''} · ${esc(r.from || r.src)}${dup ? ' · déjà dans la manche' : ''}</small></span>
        </label>`;
    }).join('');
    openModal(`
        <h2>Importer des questions</h2>
        <p class="muted">${plural(rows.length, 'question')} ${round.type === 'mixed' ? 'compatible' + (rows.length > 1 ? 's' : '') : `de type « ${TYPES[round.type].label} »`} trouvée${rows.length > 1 ? 's' : ''}. Cochez celles à ajouter à « ${esc(round.title)} ».</p>
        <div class="lib-tools"><button class="btn btn-ghost btn-xs" onclick="document.querySelectorAll('[data-lib]').forEach(c => c.checked = true)">Tout cocher</button>
            <button class="btn btn-ghost btn-xs" onclick="document.querySelectorAll('[data-lib]').forEach(c => c.checked = false)">Tout décocher</button></div>
        <div class="lib-list">${list}</div>
        <div class="modal-actions">
            <button class="btn btn-ghost" data-act="modal-close">Annuler</button>
            <button class="btn btn-primary" data-act="library-import">Ajouter la sélection</button>
        </div>`, { wide: true });
}

function importFromLibrary() {
    if (!library) return;
    const round = findRound(library.roundId);
    if (!round) { closeModal(); return; }
    const picked = [...document.querySelectorAll('[data-lib]:checked')].map(c => library.rows[Number(c.dataset.lib)]);
    let n = 0;
    picked.forEach(r => {
        const raw = QF.clone(r.q);
        if (round.type === 'mixed') raw.type = r.type;
        const q = QF.normalizeQuestion(raw, round.type);
        q.id = QF.uid('q');
        // Images et sons : copiés sous un nouveau nom (pas de collision avec ceux du quiz)
        ['img', 'imgAnswer', 'phoneImg', 'media'].forEach(field => {
            if (!q[field]) return;
            const blob = library.images.get(r.src + '|' + q[field]);
            if (!blob) { q[field] = null; return; }
            const ext = QF.extOf(q[field]);
            const path = `${QF.isMediaPath(q[field]) ? 'media' : 'images'}/${QF.uid(QF.isMediaPath(q[field]) ? 'm' : 'i')}.${ext}`;
            state.images.set(path, { blob, url: URL.createObjectURL(blob) });
            q[field] = path;
        });
        if (round.themes) {
            const name = r.theme || 'Importé';
            let theme = round.themes.find(t => t.name.trim().toLowerCase() === name.trim().toLowerCase());
            if (!theme) { theme = QF.newTheme(name); round.themes.push(theme); }
            theme.questions.push(q);
        } else {
            round.questions.push(q);
        }
        n++;
    });
    library = null;
    closeModal();
    if (!n) return;
    touch();
    renderAll();
    showToast(`${plural(n, 'question')} ajoutée${n > 1 ? 's' : ''}.`, 'ok');
}

// =====================================================================
// Fiche à imprimer (questions, avec ou sans les réponses)
// =====================================================================
function printQuiz(withAnswers) {
    closeModal();
    const quiz = state.quiz;
    const blocks = quiz.rounds.map((round, ri) => {
        const t = TYPES[round.type];
        const qHtml = (q, i) => {
            const qt = QF.questionType(q, round);
            let extra = '';
            if (qt === 'qcm' || qt === 'intrus') extra = `<ol class="pr-choices" type="A">${q.choices.filter(c => c.text.trim()).map(c => `<li class="${withAnswers && c.correct ? 'ok' : ''}">${esc(c.text)}</li>`).join('')}</ol>`;
            if (qt === 'order') extra = `<p class="pr-items">${esc(q.items.filter(s => s.trim()).slice().sort().join(' · '))}</p>`;
            if (qt === 'sort') extra = `<p class="pr-items">${esc(q.cats.join(' / '))} : ${esc(q.items.map(x => x.text.trim()).filter(Boolean).slice().sort().join(' · '))}</p>`;
            if (qt === 'match') extra = `<p class="pr-items">${esc(q.pairs.map(p => p.left).filter(Boolean).join(' · '))} ⟷ ${esc(q.pairs.map(p => p.right).filter(Boolean).slice().sort().join(' · '))}</p>`;
            const pts = QF.questionPoints(q);
            const ans = qt === 'image' && q.variant === 'grid'
                ? 'Case(s) ' + q.grid.cells.map(i => cellLabel(i, q.grid.cols)).join(', ') + (q.a ? ' · ' + q.a : '')
                : QF.answerText(q, qt);
            return `
                <li class="pr-q">
                    <div class="pr-head"><span>${TYPES[qt].plainText ? esc(q.q) : QF.formatText(q.q)}</span><small>${round.type === 'mixed' ? TYPES[qt].short + ' · ' : ''}${pts} pt${pts > 1 ? 's' : ''}</small></div>
                    ${extra}
                    ${withAnswers ? `<p class="pr-a"><b>Réponse :</b> ${esc(ans) || '—'}${q.d ? `<br><span class="pr-d">${QF.formatText(q.d)}</span>` : ''}</p>` : '<div class="pr-blank"></div>'}
                </li>`;
        };
        const body = round.themes
            ? round.themes.map(th => `<h3>${esc(th.name)}</h3><ol>${th.questions.map(qHtml).join('')}</ol>`).join('')
            : `<ol>${round.questions.map(qHtml).join('')}</ol>`;
        return `<section><h2>Manche ${ri + 1} · ${esc(round.title || t.label)} <small>${t.label}</small></h2>${body}</section>`;
    }).join('');
    const html = `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>${esc(quiz.meta.title || 'Quiz')}${withAnswers ? ' · réponses' : ''}</title>
<style>
body { font: 11pt/1.4 Georgia, serif; color: #111; margin: 1.5cm; }
h1 { font-size: 20pt; margin: 0 0 0.2em; } .meta { color: #555; margin: 0 0 1.5em; }
h2 { font-size: 14pt; border-bottom: 2px solid #191631; padding-bottom: 0.2em; margin-top: 1.6em; } h2 small { font-weight: normal; color: #666; font-size: 10pt; }
h3 { font-size: 12pt; margin: 1em 0 0.3em; }
ol { padding-left: 1.6em; } .pr-q { margin: 0 0 0.9em; break-inside: avoid; }
.pr-head { display: flex; justify-content: space-between; gap: 1em; } .pr-head small { color: #666; white-space: nowrap; }
.pr-choices { margin: 0.3em 0; } .pr-choices li.ok { font-weight: bold; text-decoration: underline; }
.pr-items { margin: 0.3em 0; color: #333; } .pr-a { margin: 0.3em 0 0; } .pr-d { color: #555; font-size: 10pt; }
.pr-blank { border-bottom: 1px dotted #999; height: 1.6em; }
@media print { body { margin: 0; } }
</style></head><body>
<h1>${esc(quiz.meta.title || 'Quiz')}</h1>
<p class="meta">${quiz.meta.author ? esc(quiz.meta.author) + ' · ' : ''}${plural(QF.countQuestions(quiz), 'question')}${withAnswers ? ' · avec les réponses' : ''}</p>
${blocks}
<script>window.onload = () => setTimeout(() => window.print(), 300);<\/script>
</body></html>`;
    const win = window.open('', '_blank');
    if (!win) { alert('Autorisez les fenêtres pop-up pour imprimer.'); return; }
    win.document.open();
    win.document.write(html);
    win.document.close();
}

function showPrintChoice() {
    openModal(`
        <h2>Imprimer le quiz</h2>
        <p class="muted">Une fiche pour l'animateur (avec les réponses), ou une feuille de questions à distribuer.</p>
        <div class="modal-actions">
            <button class="btn btn-ghost" data-act="modal-close">Annuler</button>
            <button class="btn btn-secondary" data-act="print" data-answers="0">Sans les réponses</button>
            <button class="btn btn-primary" data-act="print" data-answers="1">Avec les réponses</button>
        </div>`);
}
