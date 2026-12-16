// js/editor-tools.js : outils de l'éditeur de quiz
// Annuler / refaire, suppression annulable, historique des versions du brouillon, recherche et filtres,
// import CSV et saisie rapide, modèles et quiz prêts à l'emploi, changer le type d'une question,
// déplacer une question vers une autre manche, recadrage des images, raccourcis clavier, palette (Ctrl+K),
// fil d'Ariane, tableau de bord, durée estimée, thème clair, aperçu toujours affiché sur grand écran.
// ---------------------------------------------------------------------------
// Chargé après js/editor.js. Tout reste dans le navigateur : aucun serveur n'est nécessaire
// (les quiz prêts à l'emploi sont lus dans le dossier quizzes/ du site, s'il est là).
// ---------------------------------------------------------------------------
'use strict';

// =====================================================================
// ANNULER / REFAIRE (Ctrl+Z, Ctrl+Y)
// =====================================================================
const UNDO_MAX = 80;
const undoStack = [];
const redoStack = [];
let undoCurrent = null;     // { json, paths } : état actuel du quiz
let undoBurstAt = 0;        // Saisie continue dans un champ = une seule étape
let undoNewStep = true;
let undoRestoring = false;

function quizSnapshot() {
    const m = state.quiz.meta;
    const updated = m.updated;
    m.updated = '';
    const json = JSON.stringify(state.quiz);
    m.updated = updated;
    return { json, paths: [...QF.collectImagePaths(state.quiz)] };
}

function resetUndo() {
    undoStack.length = 0;
    redoStack.length = 0;
    undoCurrent = quizSnapshot();
    refreshUndoButtons();
}

// Images encore utiles à une étape annulable (js/editor.js ne les efface pas)
function keptImagePaths() {
    const out = new Set();
    [...undoStack, ...redoStack].forEach(s => s.paths.forEach(p => out.add(p)));
    return out;
}

const touchBase = touch;
window.touch = function () {
    touchBase();
    if (undoRestoring || !undoCurrent) return;
    const now = quizSnapshot();
    if (now.json === undoCurrent.json) return;
    if (undoNewStep || Date.now() - undoBurstAt > 1500) {
        undoStack.push(undoCurrent);
        if (undoStack.length > UNDO_MAX) undoStack.shift();
    }
    redoStack.length = 0;
    undoCurrent = now;
    undoBurstAt = Date.now();
    undoNewStep = false;
    refreshUndoButtons();
    scheduleLivePreview();
};
// Un clic ou un nouveau champ = une nouvelle étape
document.addEventListener('pointerdown', () => { undoNewStep = true; }, true);
document.addEventListener('focusin', () => { undoNewStep = true; }, true);

function restoreSnapshot(snap) {
    const y = window.scrollY;
    undoRestoring = true;
    try {
        state.quiz = QF.normalizeQuiz(JSON.parse(snap.json));
        undoCurrent = snap;
        if (state.view !== 'quiz' && !findRound(state.view)) state.view = 'quiz';
        touch();
        renderAll();
    } finally {
        undoRestoring = false;
    }
    window.scrollTo(0, y);
    refreshUndoButtons();
}

function undo() {
    if (!undoStack.length) { showToast('Rien à annuler.'); return false; }
    redoStack.push(undoCurrent);
    restoreSnapshot(undoStack.pop());
    showToast('Modification annulée.');
    return true;
}

function redo() {
    if (!redoStack.length) { showToast('Rien à refaire.'); return false; }
    undoStack.push(undoCurrent);
    restoreSnapshot(redoStack.pop());
    showToast('Modification refaite.');
    return true;
}

function refreshUndoButtons() {
    const u = document.getElementById('btn-undo'), r = document.getElementById('btn-redo');
    if (u) u.disabled = !undoStack.length;
    if (r) r.disabled = !redoStack.length;
}

// Un nouveau quiz (ouvert, importé, modèle) repart d'un historique vide ; l'ancien va dans les versions
const loadQuizBase = loadQuiz;
window.loadQuiz = function (quiz, images) {
    saveVersion('Avant remplacement');
    loadQuizBase(quiz, images);
    resetUndo();
    setTimeout(() => saveVersion('Ouverture'), 800);
};

// =====================================================================
// TOAST AVEC ACTION (« Question supprimée - Annuler »)
// =====================================================================
function toastAction(text, label, fn) {
    const el = $('#toast');
    el.innerHTML = '';
    el.append(document.createTextNode(text + ' '));
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'toast-btn';
    b.textContent = label;
    b.onclick = () => { el.className = 'ed-toast'; fn(); };
    el.append(b);
    el.className = 'ed-toast show has-action';
    clearTimeout(showToast.t);
    showToast.t = setTimeout(() => { el.className = 'ed-toast'; }, 7000);
}

[['q-del', 'Question supprimée.'], ['theme-del', 'Thème supprimé.'], ['round-del', 'Manche supprimée.']].forEach(([act, msg]) => {
    const base = ACTIONS[act];
    ACTIONS[act] = (el, e) => { undoNewStep = true; base(el, e); toastAction(msg, 'Annuler', undo); };
});

// =====================================================================
// ÉTAT DE SAUVEGARDE : « Enregistré il y a 10 s »
// =====================================================================
let savedAtMs = 0;
const setSaveStatusBase = setSaveStatus;
window.setSaveStatus = function (kind) {
    setSaveStatusBase(kind);
    if (kind === 'saved') { savedAtMs = Date.now(); renderSavedAgo(); }
};
function agoLabel(ms) {
    const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (s < 5) return "à l'instant";
    if (s < 60) return `il y a ${s} s`;
    const m = Math.round(s / 60);
    if (m < 60) return `il y a ${m} min`;
    return 'à ' + new Date(ms).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}
function renderSavedAgo() {
    const el = $('#save-status');
    if (!el || el.dataset.kind !== 'saved' || !savedAtMs) return;
    el.innerHTML = `Enregistré dans ce navigateur ${agoLabel(savedAtMs)}${state.dirty ? ' · <b>non exporté</b>' : ''}`;
}
setInterval(renderSavedAgo, 5000);

// =====================================================================
// HISTORIQUE DES VERSIONS DU BROUILLON (IndexedDB, dans ce navigateur)
// Les images sont rangées une seule fois (clé « img: » + chemin : un chemin ne change jamais de contenu)
// =====================================================================
const VERSIONS_KEY = 'versions';
const VERSIONS_MAX = 15;
let lastVersionJson = '';

async function dbDel(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(DB_STORE, 'readwrite');
        tx.objectStore(DB_STORE).delete(key);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
    });
}
async function dbKeys() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
        const req = db.transaction(DB_STORE).objectStore(DB_STORE).getAllKeys();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
    });
}

let versionChain = Promise.resolve();
function saveVersion(reason) {
    if (!state.quiz.rounds.length && !state.quiz.meta.title.trim()) return Promise.resolve();
    const snap = quizSnapshot();
    if (snap.json === lastVersionJson) return Promise.resolve();
    lastVersionJson = snap.json;
    const images = snap.paths.filter(p => state.images.has(p)).map(p => [p, state.images.get(p).blob]);
    const entry = { at: Date.now(), reason, title: state.quiz.meta.title, count: QF.countQuestions(state.quiz), json: snap.json, paths: snap.paths };
    versionChain = versionChain.then(async () => {
        try {
            const list = (await dbGet(VERSIONS_KEY)) || [];
            for (const [p, blob] of images) {
                if (!(await dbGet('img:' + p))) await dbPut('img:' + p, blob);
            }
            list.push(entry);
            while (list.length > VERSIONS_MAX) list.shift();
            await dbPut(VERSIONS_KEY, list);
            // Images plus utilisées par aucune version : supprimées
            const keep = new Set(list.flatMap(v => v.paths));
            for (const k of await dbKeys()) if (typeof k === 'string' && k.startsWith('img:') && !keep.has(k.slice(4))) await dbDel(k);
        } catch (e) { console.warn('Version non enregistrée', e); }
    });
    return versionChain;
}
// Une version automatique toutes les 5 minutes de travail
setInterval(() => { if (state.dirty) saveVersion('Automatique'); }, 5 * 60000);
window.addEventListener('pagehide', () => saveVersion('Fermeture'));

async function showVersions() {
    let list = [];
    try { list = ((await dbGet(VERSIONS_KEY)) || []).slice().reverse(); } catch (e) { }
    const rows = list.map((v, i) => `
        <li class="version-row">
            <span><b>${new Date(v.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</b> · ${esc(v.reason)}
                <small>${esc(v.title) || 'Sans titre'} · ${plural(v.count, 'question')}</small></span>
            <button class="btn btn-secondary btn-xs" data-act="version-restore" data-at="${v.at}">Revenir à cette version</button>
        </li>`).join('');
    openModal(`
        <h2>Versions précédentes</h2>
        <p class="muted">Enregistrées dans ce navigateur : à l'ouverture d'un quiz, avant de le remplacer, et toutes les 5 minutes de travail (${VERSIONS_MAX} au plus). Revenir à une version garde d'abord la version actuelle.</p>
        ${rows ? `<ol class="version-list">${rows}</ol>` : '<p>Aucune version pour le moment.</p>'}
        <div class="modal-actions">
            <button class="btn btn-ghost" data-act="modal-close">Fermer</button>
            <button class="btn btn-secondary" data-act="version-now">Enregistrer une version maintenant</button>
        </div>`, { wide: true });
}

ACTIONS['version-now'] = async () => { lastVersionJson = ''; await saveVersion('Manuelle'); showToast('Version enregistrée.', 'ok'); showVersions(); };
ACTIONS['version-restore'] = async el => {
    const at = Number(el.dataset.at);
    const list = (await dbGet(VERSIONS_KEY)) || [];
    const v = list.find(x => x.at === at);
    if (!v) return;
    await saveVersion('Avant retour en arrière');
    const images = new Map();
    for (const p of v.paths) { const blob = state.images.has(p) ? state.images.get(p).blob : await dbGet('img:' + p); if (blob) images.set(p, blob); }
    closeModal();
    state.dirty = true;
    loadQuizBase(QF.normalizeQuiz(JSON.parse(v.json)), images);
    resetUndo();
    showToast(`Version du ${new Date(at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} rétablie.`, 'ok');
};

// =====================================================================
// RECHERCHE ET FILTRES
// =====================================================================
const searchState = { text: '', type: '', diff: '', tag: '', noImg: false, issues: false };

function allQuestionsInfo() {
    const out = [];
    state.quiz.rounds.forEach((round, ri) => {
        const push = (q, i, theme) => out.push({ q, i, round, ri, theme, type: QF.questionType(q, round) });
        if (round.themes) round.themes.forEach(t => t.questions.forEach((q, i) => push(q, i, t)));
        else round.questions.forEach((q, i) => push(q, i, null));
    });
    return out;
}

function allTags() {
    const s = new Set();
    allQuestionsInfo().forEach(x => (x.q.tags || []).forEach(t => s.add(t)));
    return [...s].sort((a, b) => a.localeCompare(b, 'fr'));
}

const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function searchResults() {
    const f = searchState;
    const needle = fold(f.text.trim());
    const withIssues = new Set(state.issues.filter(i => i.questionId).map(i => i.questionId));
    return allQuestionsInfo().filter(x => {
        const q = x.q;
        if (f.type && x.type !== f.type) return false;
        if (f.diff && String(q.difficulty) !== f.diff) return false;
        if (f.tag && !(q.tags || []).includes(f.tag)) return false;
        if (f.noImg && (q.img || q.imgAnswer)) return false;
        if (f.issues && !withIssues.has(q.id)) return false;
        if (needle) {
            const hay = fold([q.q, QF.answerText(q, x.type), q.d, q.notes, (q.tags || []).join(' '), x.theme ? x.theme.name : ''].join(' '));
            if (!hay.includes(needle)) return false;
        }
        return true;
    });
}

function renderSearchResults() {
    const box = document.getElementById('search-results');
    if (!box) return;
    const list = searchResults();
    box.innerHTML = `<p class="muted">${plural(list.length, 'question')}</p>` + list.slice(0, 200).map(x => `
        <button type="button" class="search-row" data-act="goto-q" data-id="${x.q.id}">
            <span class="type-chip type-${x.type}">${TYPES[x.type].short}</span>
            <span class="search-text">${esc(QF.plainText(x.q.q)) || '<i>Question vide</i>'}
                <small>Manche ${x.ri + 1} · ${esc(x.round.title) || 'Sans titre'}${x.theme ? ' · ' + esc(x.theme.name) : ''} · ${esc(QF.plainText(QF.answerText(x.q, x.type)))}</small></span>
        </button>`).join('');
}

function showSearch() {
    refreshValidation();
    const types = [...new Set(allQuestionsInfo().map(x => x.type))];
    const tags = allTags();
    openModal(`
        <h2>Rechercher</h2>
        <div class="search-bar">
            <input id="search-text" class="input" type="search" placeholder="Texte de la question, réponse, anecdote, tag…" value="${valueAttr(searchState.text)}" autofocus>
            <select id="search-type" class="input"><option value="">Tous les types</option>${types.map(t => `<option value="${t}" ${searchState.type === t ? 'selected' : ''}>${TYPES[t].label}</option>`).join('')}</select>
            <select id="search-diff" class="input"><option value="">Toutes difficultés</option>${[1, 2, 3].map(d => `<option value="${d}" ${searchState.diff === String(d) ? 'selected' : ''}>${QF.DIFFICULTY_LABELS[d]}</option>`).join('')}</select>
            ${tags.length ? `<select id="search-tag" class="input"><option value="">Tous les tags</option>${tags.map(t => `<option ${searchState.tag === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>` : ''}
            <label class="check-inline"><input type="checkbox" id="search-noimg" ${searchState.noImg ? 'checked' : ''}> Sans image</label>
            <label class="check-inline"><input type="checkbox" id="search-issues" ${searchState.issues ? 'checked' : ''}> Avec problème</label>
        </div>
        <div id="search-results" class="search-results"></div>
        <div class="modal-actions"><button class="btn btn-ghost" data-act="modal-close">Fermer</button></div>`, { wide: true });
    const bindF = (id, key, prop) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener(prop === 'checked' ? 'change' : 'input', () => { searchState[key] = el[prop]; renderSearchResults(); });
        if (el.tagName === 'SELECT') el.addEventListener('change', () => { searchState[key] = el.value; renderSearchResults(); });
    };
    bindF('search-text', 'text', 'value');
    bindF('search-type', 'type', 'value');
    bindF('search-diff', 'diff', 'value');
    bindF('search-tag', 'tag', 'value');
    bindF('search-noimg', 'noImg', 'checked');
    bindF('search-issues', 'issues', 'checked');
    renderSearchResults();
    const input = document.getElementById('search-text');
    if (input) { input.focus(); input.select(); }
}

function gotoQuestion(qid, open = true) {
    const f = findQuestion(qid);
    if (!f) return;
    closeModal();
    if (open) state.open.add(qid);
    navigate(f.round.id);
    const card = document.getElementById('card-' + qid);
    if (card) {
        card.scrollIntoView({ block: 'center' });
        card.classList.add('flash');
        setTimeout(() => card.classList.remove('flash'), 1600);
        const input = card.querySelector('.q-input');
        if (input) input.focus({ preventScroll: true });
    }
}
ACTIONS['goto-q'] = el => gotoQuestion(el.dataset.id);

// =====================================================================
// IMPORT CSV (TABLEUR) ET SAISIE RAPIDE « question ; réponse »
// =====================================================================
function parseDelimited(text) {
    text = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    const first = text.split('\n').find(l => l.trim()) || '';
    const count = ch => first.split(ch).length - 1;
    const sep = count('\t') ? '\t' : count(';') ? ';' : count('|') ? '|' : ',';
    const rows = [];
    let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
            else if (c === '"') quoted = false;
            else cell += c;
        } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
        else if (c === sep) { row.push(cell.trim()); cell = ''; }
        else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
        else cell += c;
    }
    row.push(cell.trim());
    rows.push(row);
    return { sep, rows: rows.filter(r => r.some(c => c)) };
}

const CSV_COLUMNS = {
    question: ['question', 'questions', 'enonce', 'affirmation', 'q'],
    answer: ['reponse', 'reponses', 'answer', 'bonne reponse', 'solution', 'a'],
    choices: ['choix', 'proposition', 'propositions', 'mauvaise reponse', 'mauvaises reponses', 'leurre', 'choix 1', 'choix 2', 'choix 3', 'choix 4', 'choix a', 'choix b', 'choix c', 'choix d'],
    difficulty: ['difficulte', 'niveau', 'difficulty'],
    points: ['points', 'pts'],
    d: ['anecdote', 'explication', 'description', 'info', 'infos'],
    notes: ['notes', 'note', 'animateur'],
    tags: ['tags', 'tag', 'mots-cles', 'mots cles'],
    theme: ['theme', 'categorie'],
    type: ['type'],
    unit: ['unite', 'unit'],
    credit: ['credit', 'source']
};

function csvHeaderMap(row) {
    const map = {};
    let hits = 0;
    row.forEach((h, i) => {
        const k = fold(h).replace(/[_]/g, ' ').trim();
        for (const [field, names] of Object.entries(CSV_COLUMNS)) {
            if (names.includes(k) || (field === 'choices' && /^(choix|proposition|leurre|mauvaise)/.test(k))) {
                if (field === 'choices') (map.choices = map.choices || []).push(i);
                else if (!(field in map)) map[field] = i;
                hits++;
                break;
            }
        }
    });
    return hits >= 1 && 'question' in map ? map : null;
}

const TYPE_ALIASES = { buzzer: 'buzzer', qcm: 'qcm', 'vrai/faux': 'truefalse', 'vrai faux': 'truefalse', vraifaux: 'truefalse', truefalse: 'truefalse', estimation: 'estimate', estimate: 'estimate', ordre: 'order', order: 'order', associer: 'match', association: 'match', match: 'match', classer: 'sort', classement: 'sort', trier: 'sort', sort: 'sort', libre: 'text', 'reponse libre': 'text', text: 'text', devoilement: 'reveal', reveal: 'reveal', image: 'image', intrus: 'intrus', frise: 'timeline', 'ligne du temps': 'timeline', timeline: 'timeline', date: 'timeline', ciel: 'sky', 'carte du ciel': 'sky', sky: 'sky', 'quel astre': 'skyid', skyid: 'skyid', tracer: 'trace', trace: 'trace', geo: 'geo', geolocalisation: 'geo', 'ou est-ce': 'geo' };

function parseBool(v) {
    const s = fold(v).trim();
    if (['vrai', 'v', 'true', 'oui', 'o', '1', 'yes', 'y', 'x'].includes(s)) return true;
    if (['faux', 'f', 'false', 'non', 'n', '0', 'no'].includes(s)) return false;
    return null;
}

// Une ligne du tableur → une question du type voulu
function rowToQuestion(cells, map, roundType) {
    const get = k => (map && map[k] != null ? (cells[map[k]] || '') : '');
    let qText, answer, others, extra = {};
    if (map) {
        qText = get('question');
        answer = get('answer');
        others = (map.choices || []).map(i => cells[i] || '').filter(Boolean);
        extra = { difficulty: get('difficulty'), points: get('points'), d: get('d'), notes: get('notes'), tags: get('tags'), theme: get('theme'), type: get('type'), unit: get('unit'), credit: get('credit') };
    } else {
        [qText, answer = '', ...others] = cells;
        others = others.filter(Boolean);
    }
    if (!qText) return null;
    let type = roundType;
    if (roundType === 'mixed') {
        type = TYPE_ALIASES[fold(extra.type).trim()] || (parseBool(answer) != null && !others.length ? 'truefalse' : others.length ? 'qcm' : 'buzzer');
        if (!QF.MIX_TYPES.includes(type)) type = 'buzzer';
    }
    const raw = { q: qText, d: extra.d || '', notes: extra.notes || '', credit: extra.credit || '' };
    if (roundType === 'mixed') raw.type = type;
    const diff = parseInt(extra.difficulty, 10);
    if (diff >= 1 && diff <= 3) raw.difficulty = diff;
    const pts = parseInt(extra.points, 10);
    if (Number.isFinite(pts) && pts >= 0) raw.points = pts;
    if (extra.tags) raw.tags = extra.tags.split(/[,#]/).map(s => s.trim()).filter(Boolean);
    switch (type) {
        case 'qcm': {
            // Bonne réponse = colonne « réponse » ; ou une lettre (A-D) qui désigne un des choix
            const letter = /^[A-Da-d]$/.test(answer.trim()) && others.length >= 2 ? 'ABCD'.indexOf(answer.trim().toUpperCase()) : -1;
            const texts = letter >= 0 ? others.slice(0, 4) : [answer, ...others].filter(Boolean).slice(0, 4);
            raw.choices = texts.map((t, i) => ({ text: t, correct: letter >= 0 ? i === letter : i === 0 }));
            break;
        }
        case 'truefalse': raw.answer = parseBool(answer) !== false; break;
        case 'estimate': {
            const m = /^\s*(-?[\d\s .,]+)\s*(.*)$/.exec(answer);
            const n = m ? parseNumber(m[1]) : null;
            raw.value = n != null && !Number.isNaN(n) ? n : null;
            raw.unit = extra.unit || (m ? m[2].trim() : '');
            break;
        }
        case 'order': raw.items = [answer, ...others].filter(Boolean).slice(0, 8); break;
        case 'sort': {
            // « Planète : Mars, Vénus » / « Étoile : Sirius, Véga » (une catégorie par ligne)
            const cats = [], items = [];
            [answer, ...others].filter(Boolean).forEach(line => {
                const m = /^\s*([^:=]+?)\s*[:=]\s*(.+)$/.exec(line);
                if (!m || cats.length >= 3) return;
                cats.push(m[1]);
                m[2].split(/\s*[,;·]\s*/).filter(Boolean).forEach(t => items.push({ text: t, cat: cats.length - 1 }));
            });
            if (cats.length >= 2) { raw.cats = cats; raw.items = items.slice(0, 12); }
            break;
        }
        case 'match': raw.pairs = [answer, ...others].filter(Boolean).map(s => { const [l, r = ''] = s.split(/\s*(?:=|->|→|:)\s*/); return { left: l || '', right: r }; }).slice(0, 6); break;
        case 'text': raw.a = answer; raw.accept = others.slice(0, 30); break;
        case 'intrus': raw.choices = [answer, ...others].filter(Boolean).slice(0, 4).map((t, i) => ({ text: t, correct: i === 0 })); break;
        case 'timeline': { const y = parseNumber(answer); raw.value = y != null && !Number.isNaN(y) ? Math.round(y) : null; break; }
        case 'rafale': raw.statements = [answer, ...others].filter(Boolean).map(x => { const m = /^(.*?)\s*[=:]\s*(vrai|faux|v|f|true|false|oui|non)\s*$/i.exec(x); return m ? { text: m[1], answer: parseBool(m[2]) !== false } : { text: x, answer: true }; }); break;
        default: raw.a = answer;
    }
    const q = QF.normalizeQuestion(raw, roundType);
    q.id = QF.uid('q');
    return { q, theme: extra.theme || '' };
}

function importRows(text, roundId) {
    const round = findRound(roundId);
    if (!round) return 0;
    const { rows } = parseDelimited(text);
    if (!rows.length) return 0;
    const map = csvHeaderMap(rows[0]);
    const body = map ? rows.slice(1) : rows;
    let n = 0;
    body.forEach(cells => {
        const res = rowToQuestion(cells, map, round.type);
        if (!res) return;
        if (round.themes) {
            const name = res.theme || 'Importé';
            let theme = round.themes.find(t => t.name.trim().toLowerCase() === name.trim().toLowerCase());
            if (!theme) {
                // Premier thème vide d'une nouvelle manche : on le réutilise
                theme = round.themes.find(t => !t.name.trim() && !t.questions.length);
                if (theme) theme.name = name; else { theme = QF.newTheme(name); round.themes.push(theme); }
            }
            theme.questions.push(res.q);
        } else round.questions.push(res.q);
        n++;
    });
    return n;
}

function showCsvImport() {
    const current = findRound(state.view);
    const roundOpts = state.quiz.rounds.map((r, i) => `<option value="${r.id}" ${current && current.id === r.id ? 'selected' : ''}>Manche ${i + 1} · ${esc(r.title) || TYPES[r.type].label}</option>`).join('');
    openModal(`
        <h2>Saisie rapide et import d'un tableur</h2>
        <p class="muted">Une question par ligne : <code>question ; réponse</code>. Pour un QCM : <code>question ; bonne réponse ; mauvaise 1 ; mauvaise 2 ; mauvaise 3</code>.
            Vrai ou faux : <code>affirmation ; vrai</code>. Estimation : <code>question ; 384400 km</code>. Ordre : les éléments dans le bon ordre. Association : <code>gauche = droite</code>.</p>
        <p class="hint">Un fichier CSV (Excel, LibreOffice, Google Sheets) peut avoir une ligne de titres : question, réponse, choix, difficulté, points, anecdote, notes, tags, thème, type, unité, crédit. Séparateur « ; », « , » ou tabulation (copier-coller depuis un tableur).</p>
        <textarea id="csv-text" class="input csv-text" rows="9" placeholder="Quelle est la plus grande planète ? ; Jupiter&#10;Combien de lunes a Mars ? ; 2" autofocus></textarea>
        <div class="csv-tools">
            <button type="button" class="btn btn-ghost btn-xs" id="csv-file-btn">Choisir un fichier .csv</button>
            <label class="f-inline">Ajouter à
                <select id="csv-round" class="input">${roundOpts}<optgroup label="Nouvelle manche">${QF.TYPE_KEYS.map(k => `<option value="new:${k}">Nouvelle manche · ${TYPES[k].label}</option>`).join('')}</optgroup></select></label>
            <span id="csv-count" class="muted"></span>
        </div>
        <div class="modal-actions">
            <button class="btn btn-ghost" data-act="modal-close">Annuler</button>
            <button class="btn btn-primary" data-act="csv-import">Ajouter les questions</button>
        </div>`, { wide: true });
    const ta = document.getElementById('csv-text');
    const sel = document.getElementById('csv-round');
    if (!current) sel.value = 'new:buzzer';
    const recount = () => {
        const { rows } = parseDelimited(ta.value);
        const map = rows.length ? csvHeaderMap(rows[0]) : null;
        const n = rows.length - (map ? 1 : 0);
        document.getElementById('csv-count').textContent = n > 0 ? `${plural(n, 'ligne')}${map ? ' (avec titres de colonnes)' : ''}` : '';
    };
    ta.addEventListener('input', recount);
    document.getElementById('csv-file-btn').onclick = () => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.csv,.tsv,.txt,text/csv,text/plain';
        input.onchange = () => {
            const file = input.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
                let t = reader.result;
                // Fichier Excel enregistré en Windows-1252 : accents illisibles, on relit
                if (/�/.test(t)) { const r2 = new FileReader(); r2.onload = () => { ta.value = r2.result; recount(); }; r2.readAsText(file, 'windows-1252'); return; }
                ta.value = t; recount();
            };
            reader.readAsText(file, 'utf-8');
        };
        input.click();
    };
    ta.focus();
}

ACTIONS['csv-import'] = () => {
    const text = document.getElementById('csv-text').value;
    let target = document.getElementById('csv-round').value;
    if (!text.trim()) { showToast('Collez des lignes ou choisissez un fichier.'); return; }
    undoNewStep = true;
    let created = null;
    if (target.startsWith('new:')) {
        created = QF.newRound(target.slice(4));
        if (created.themes) created.themes.push(QF.newTheme(''));
        created.title = 'Questions importées';
        state.quiz.rounds.push(created);
        target = created.id;
    }
    const n = importRows(text, target);
    if (!n) {
        if (created) state.quiz.rounds.pop();
        showToast('Aucune question reconnue.', 'error');
        return;
    }
    closeModal();
    touch();
    navigate(target);
    renderAll();
    toastAction(`${plural(n, 'question')} ajoutée${n > 1 ? 's' : ''}.`, 'Annuler', undo);
};

// =====================================================================
// MODÈLES DE SOIRÉE ET QUIZ PRÊTS À L'EMPLOI
// =====================================================================
const QUIZ_TEMPLATES = [
    {
        id: 'soiree', title: 'Soirée classique', desc: '4 manches : échauffement au buzzer, QCM rapide, à la carte, estimation pour finir.',
        rounds: [
            ['buzzer', 'Échauffement', 'La première équipe qui buzze répond.'],
            ['qcm', 'QCM rapide', 'Tout le monde répond sur son téléphone : la rapidité rapporte un bonus.'],
            ['carte', 'À la carte', 'Chaque équipe choisit un thème à son tour.'],
            ['estimate', 'Estimation', 'Le plus proche de la bonne valeur gagne.']
        ]
    },
    {
        id: 'famille', title: 'Soirée familiale', desc: 'Pour tous les âges : vrai ou faux, images, QCM et un buzzer final.',
        rounds: [
            ['truefalse', 'Vrai ou faux ?', 'Une affirmation : vrai ou faux ?'],
            ['image', 'Où est-ce ?', "Trouvez la bonne case sur l'image."],
            ['qcm', 'QCM', 'Quatre propositions, une seule bonne réponse.'],
            ['buzzer', 'Finale au buzzer', 'Le premier qui buzze répond.']
        ]
    },
    {
        id: 'stand', title: 'Stand / animation courte', desc: 'Une manche mixte de 10 questions, pour un stand ou une fête de la science.',
        rounds: [['mixed', 'Le quiz express', 'Des questions de tous les types, à enchaîner.']]
    },
    {
        id: 'son', title: 'Son mystère et frise', desc: "Des sons à reconnaître au buzzer (ajoutez un son à chaque question), une frise et une rafale de vrai/faux.",
        rounds: [
            ['buzzer', 'Son mystère', "Écoutez bien : la première équipe qui reconnaît le son buzze. (Pulsar, décollage, Spoutnik…)"],
            ['timeline', 'La frise', "Placez l'événement sur la frise : plus vous êtes près, plus vous gagnez."],
            ['rafale', 'Vrai/faux en rafale', 'Enchaînez les affirmations avant la fin du temps.'],
            ['intrus', "Trouvez l'intrus", "Un seul élément n'a rien à faire là."]
        ]
    },
    {
        id: 'decouverte', title: 'Grand quiz', desc: '5 manches : qualifications, image qui se dévoile, remettre dans l\'ordre, à la carte et texte progressif.',
        rounds: [
            ['buzzer', 'Qualifications', 'La première équipe qui buzze répond.'],
            ['reveal', 'Image mystère', "L'image devient nette petit à petit : buzzez dès que vous l'avez reconnue."],
            ['order', "Dans l'ordre", 'Remettez les éléments dans le bon ordre.'],
            ['carte', 'À la carte', 'Chaque équipe choisit un thème à son tour.'],
            ['progressive', 'Le jeu décisif', "La question s'écrit lettre par lettre."]
        ]
    }
];

function templateQuiz(tpl) {
    const quiz = QF.newQuiz();
    quiz.meta.title = tpl.title;
    tpl.rounds.forEach(([type, title, intro]) => {
        const r = QF.newRound(type);
        r.title = title;
        r.intro = intro;
        if (r.themes) ['Thème 1', 'Thème 2', 'Thème 3'].forEach(n => r.themes.push(QF.newTheme(n)));
        quiz.rounds.push(r);
    });
    return quiz;
}

let readyQuizzes = null;
async function loadReadyList() {
    if (readyQuizzes) return readyQuizzes;
    try {
        const res = await fetch('quizzes/index.json', { cache: 'no-cache' });
        readyQuizzes = res.ok ? await res.json() : [];
    } catch (e) { readyQuizzes = []; }
    if (!Array.isArray(readyQuizzes)) readyQuizzes = [];
    return readyQuizzes;
}

async function showTemplates() {
    const ready = await loadReadyList();
    const tplCards = QUIZ_TEMPLATES.map(t => `
        <button class="welcome-card" data-act="use-template" data-id="${t.id}"><strong>${esc(t.title)}</strong><span>${esc(t.desc)}</span>
            <span class="tpl-types">${t.rounds.map(r => `<span class="type-chip type-${r[0]}">${TYPES[r[0]].short}</span>`).join('')}</span></button>`).join('');
    const readyCards = ready.map((q, i) => `
        <button class="welcome-card" data-act="use-ready" data-i="${i}"><strong>${esc(q.title)}</strong><span>${esc(q.description || '')}</span>
            <span class="muted">${plural(q.rounds || 0, 'manche')} · ${plural(q.questions || 0, 'question')}</span></button>`).join('');
    openModal(`
        <h2>Partir d'un modèle</h2>
        <h3 class="modal-sub">Quiz prêts à jouer</h3>
        ${readyCards ? `<div class="welcome-actions">${readyCards}</div>` : `<p class="muted">${location.protocol === 'file:' ? 'Les quiz prêts à jouer (dossier quizzes/) ne sont lisibles que si le site est servi par un serveur web. Ouvrez-les avec « Ouvrir un .zip ».' : 'Aucun quiz dans le dossier quizzes/ du site.'}</p>`}
        <h3 class="modal-sub">Structures de soirée à remplir</h3>
        <div class="welcome-actions">${tplCards}</div>
        <div class="modal-actions"><button class="btn btn-ghost" data-act="modal-close">Annuler</button></div>`, { wide: true });
}

ACTIONS['templates'] = () => showTemplates();
ACTIONS['use-template'] = async el => {
    const tpl = QUIZ_TEMPLATES.find(t => t.id === el.dataset.id);
    closeModal();
    if (!tpl || !(await confirmReplace(`Le modèle « ${esc(tpl.title)} »`))) return;
    state.dirty = true;
    loadQuiz(templateQuiz(tpl), new Map());
    showToast(`Modèle « ${tpl.title} » : ajoutez vos questions dans chaque manche.`, 'ok');
};
ACTIONS['use-ready'] = async el => {
    const item = (readyQuizzes || [])[Number(el.dataset.i)];
    closeModal();
    if (!item) return;
    try {
        const res = await fetch('quizzes/' + encodeURIComponent(item.file));
        if (!res.ok) throw new Error('fichier introuvable');
        const blob = await res.blob();
        await openZipFile(new File([blob], item.file, { type: 'application/zip' }));
    } catch (e) {
        showToast('Impossible de charger ce quiz : ' + e.message, 'error');
    }
};

// =====================================================================
// CHANGER LE TYPE D'UNE QUESTION (manche mixte) / DÉPLACER VERS UNE AUTRE MANCHE
// =====================================================================
function convertQuestion(q, fromType, toType, inMixed) {
    const n = QF.newQuestion(toType, inMixed);
    ['id', 'q', 'd', 'notes', 'difficulty', 'points', 'img', 'imgAnswer', 'media', 'tags', 'credit'].forEach(k => { if (k in q) n[k] = QF.clone(q[k]); });
    if ('duration' in n && 'duration' in q) n.duration = q.duration;
    // Réponse : texte, choix, valeur… on garde ce qui a un sens
    let answer = QF.TYPES[fromType] && QF.TYPES[fromType].hasAnswerText ? q.a : '';
    if (fromType === 'qcm' || fromType === 'intrus') { const c = (q.choices || []).find(x => x.correct); answer = c ? c.text : ''; }
    if (fromType === 'timeline' && q.value != null) answer = String(q.value);
    if (fromType === 'estimate' && q.value != null) answer = QF.formatNumber(q.value) + (q.unit ? ' ' + q.unit : '');
    if (fromType === 'truefalse') answer = q.answer ? 'Vrai' : 'Faux';
    if (TYPES[toType].hasAnswerText) n.a = answer || '';
    if (toType === 'text' && fromType === 'text') n.accept = (q.accept || []).slice();
    if (toType === 'qcm' || toType === 'intrus') {
        if (fromType === 'qcm' || fromType === 'intrus') { n.choices = QF.clone(q.choices); if (toType === 'intrus' && n.choices.filter(c => c.correct).length > 1) n.choices.forEach((c, i) => { c.correct = i === n.choices.findIndex(x => x.correct); }); }
        else if (answer) n.choices[0].text = answer;
    }
    if (toType === 'truefalse' && fromType === 'truefalse') n.answer = q.answer;
    if (toType === 'timeline') { const v = fromType === 'timeline' || fromType === 'estimate' ? q.value : parseNumber(answer || ''); if (v != null && !Number.isNaN(v)) n.value = Math.round(v); }
    if (toType === 'rafale' && fromType === 'rafale') n.statements = QF.clone(q.statements);
    if (toType === 'estimate') {
        if (fromType === 'estimate') { n.value = q.value; n.unit = q.unit; n.scoring = QF.clone(q.scoring); }
        else { const m = /(-?[\d\s .,]+)\s*(.*)$/.exec(answer || ''); const v = m ? parseNumber(m[1]) : null; if (v != null && !Number.isNaN(v)) { n.value = v; n.unit = m[2].trim(); } }
    }
    if (toType === 'order' && fromType === 'order') { n.items = q.items.slice(); n.scoring = QF.clone(q.scoring); }
    if (toType === 'sort' && fromType === 'sort') { n.cats = q.cats.slice(); n.items = QF.clone(q.items); n.scoring = QF.clone(q.scoring); }
    if (toType === 'match' && fromType === 'match') { n.pairs = QF.clone(q.pairs); n.scoring = QF.clone(q.scoring); }
    if (toType === 'image' && fromType === 'image') ['variant', 'grid', 'pin', 'phoneImg', 'scoring'].forEach(k => { n[k] = QF.clone(q[k]); });
    if (toType === 'geo' && fromType === 'geo') ['map', 'mapImg', 'place', 'showNames', 'pin', 'scoring'].forEach(k => { n[k] = QF.clone(q[k]); });
    return n;
}

function typeSwitchHtml(q) {
    const f = findQuestion(q.id);
    if (!f || f.round.type !== 'mixed') return '';
    return `<div class="type-switch"><span class="f-label">Type de la question</span>
        ${QF.MIX_TYPES.map(k => `<button type="button" class="type-chip type-${k} ${q.type === k ? 'on' : ''}" data-act="q-retype" data-id="${q.id}" data-qtype="${k}" ${q.type === k ? 'aria-pressed="true"' : ''}>${TYPES[k].short}</button>`).join('')}
        <small class="hint">La question, la réponse, l'image et l'anecdote sont gardées.</small></div>`;
}

ACTIONS['q-retype'] = el => {
    const f = findQuestion(el.dataset.id);
    const to = el.dataset.qtype;
    if (!f || f.q.type === to) return;
    undoNewStep = true;
    f.list[f.index] = convertQuestion(f.q, f.q.type, to, true);
    touch();
    rerenderCard(f.q.id);
    toastAction(`Question changée en « ${TYPES[to].label} ».`, 'Annuler', undo);
};

function moveQuestionTo(qid, roundId) {
    const f = findQuestion(qid);
    const dest = findRound(roundId);
    if (!f || !dest || f.round === dest) return false;
    const from = QF.questionType(f.q, f.round);
    let q;
    if (dest.type === 'mixed') q = convertQuestion(f.q, from, QF.MIX_TYPES.includes(from) ? from : 'buzzer', true);
    else q = convertQuestion(f.q, from, dest.type, false);
    undoNewStep = true;
    f.list.splice(f.index, 1);
    if (dest.themes) {
        let theme = dest.themes.find(t => f.theme && t.name.trim().toLowerCase() === f.theme.name.trim().toLowerCase()) || dest.themes[0];
        if (!theme) { theme = QF.newTheme(f.theme ? f.theme.name : 'Déplacées'); dest.themes.push(theme); }
        theme.questions.push(q);
    } else dest.questions.push(q);
    touch();
    renderAll();
    toastAction(`Question déplacée vers « ${dest.title || TYPES[dest.type].label} »${from !== (dest.type === 'mixed' ? from : dest.type) ? ' (type adapté)' : ''}.`, 'Annuler', undo);
    return true;
}

ACTIONS['q-moveto'] = el => {
    const f = findQuestion(el.dataset.id);
    if (!f) return;
    const others = state.quiz.rounds.map((r, i) => ({ r, i })).filter(x => x.r !== f.round);
    if (!others.length) { showToast('Il n\'y a pas d\'autre manche.'); return; }
    openModal(`
        <h2>Déplacer la question</h2>
        <p class="muted">${esc(QF.plainText(f.q.q)) || 'Question vide'}</p>
        <div class="move-list">${others.map(x => `<button class="search-row" data-act="q-moveto-do" data-id="${f.q.id}" data-round="${x.r.id}">
            <span class="type-chip type-${x.r.type}">${TYPES[x.r.type].short}</span><span class="search-text">Manche ${x.i + 1} · ${esc(x.r.title) || 'Sans titre'}</span></button>`).join('')}</div>
        <p class="hint">Si le type de la manche est différent, la question est adaptée (texte, réponse, image et anecdote gardés).</p>
        <div class="modal-actions"><button class="btn btn-ghost" data-act="modal-close">Annuler</button></div>`);
};
ACTIONS['q-moveto-do'] = el => { closeModal(); moveQuestionTo(el.dataset.id, el.dataset.round); };

// Glisser le numéro d'une question sur une manche de la barre latérale
document.addEventListener('dragstart', e => {
    const num = e.target.closest && e.target.closest('.q-num[draggable]');
    if (!num) return;
    const card = num.closest('.q-card');
    e.dataTransfer.setData('text/x-qpa-question', card.dataset.qid);
    e.dataTransfer.effectAllowed = 'move';
    document.body.classList.add('dragging-q');
});
document.addEventListener('dragend', () => { document.body.classList.remove('dragging-q'); document.querySelectorAll('.drop-target').forEach(x => x.classList.remove('drop-target')); });
document.addEventListener('dragover', e => {
    if (!document.body.classList.contains('dragging-q')) return;
    const item = e.target.closest && e.target.closest('.round-item');
    document.querySelectorAll('.drop-target').forEach(x => { if (x !== item) x.classList.remove('drop-target'); });
    if (item) { e.preventDefault(); item.classList.add('drop-target'); }
});
document.addEventListener('drop', e => {
    const qid = e.dataTransfer && e.dataTransfer.getData('text/x-qpa-question');
    if (!qid) return;
    const item = e.target.closest && e.target.closest('.round-item');
    document.body.classList.remove('dragging-q');
    if (item) { e.preventDefault(); e.stopPropagation(); moveQuestionTo(qid, item.dataset.id); }
}, true);

// =====================================================================
// RECADRER UNE IMAGE
// =====================================================================
let cropState = null;

ACTIONS['img-crop'] = el => {
    const obj = scopeObject(el.dataset.scope, el.dataset.id);
    const path = obj && getPath(obj, el.dataset.path);
    if (!path || !hasImage(path)) return;
    cropState = { scope: el.dataset.scope, id: el.dataset.id, field: el.dataset.path, path, rect: null };
    openModal(`
        <h2>Recadrer l'image</h2>
        <p class="muted">Tracez le cadre à garder sur l'image (cliquer-glisser, ou au doigt).</p>
        <div class="crop-wrap"><div class="crop-stage" id="crop-stage"><img id="crop-img" src="${imageUrl(path)}" alt="" draggable="false"><div class="crop-rect" id="crop-rect" hidden></div></div></div>
        ${/\.gif$/i.test(path) ? '<p class="hint">Une image animée (GIF) devient fixe une fois recadrée.</p>' : ''}
        <div class="modal-actions">
            <button class="btn btn-ghost" data-act="modal-close">Annuler</button>
            <button class="btn btn-primary" data-act="img-crop-apply">Recadrer</button>
        </div>`, { wide: true });
    const stage = document.getElementById('crop-stage');
    const rectEl = document.getElementById('crop-rect');
    let start = null;
    const pos = e => {
        const b = stage.getBoundingClientRect();
        return { x: Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), y: Math.min(1, Math.max(0, (e.clientY - b.top) / b.height)) };
    };
    const draw = r => {
        rectEl.hidden = false;
        Object.assign(rectEl.style, { left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%' });
    };
    stage.addEventListener('pointerdown', e => { e.preventDefault(); start = pos(e); stage.setPointerCapture(e.pointerId); });
    stage.addEventListener('pointermove', e => {
        if (!start) return;
        const p = pos(e);
        cropState.rect = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) };
        draw(cropState.rect);
    });
    stage.addEventListener('pointerup', () => { start = null; });
};

ACTIONS['img-crop-apply'] = async () => {
    const c = cropState;
    if (!c || !c.rect || c.rect.w < 0.02 || c.rect.h < 0.02) { showToast("Tracez d'abord le cadre à garder."); return; }
    const img = document.getElementById('crop-img');
    const W = img.naturalWidth, H = img.naturalHeight;
    const sx = Math.round(c.rect.x * W), sy = Math.round(c.rect.y * H);
    const sw = Math.max(1, Math.round(c.rect.w * W)), sh = Math.max(1, Math.round(c.rect.h * H));
    const canvas = document.createElement('canvas');
    canvas.width = sw; canvas.height = sh;
    canvas.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
    const ext0 = QF.extOf(c.path);
    const ext = ext0 === 'jpg' || ext0 === 'jpeg' ? 'jpg' : ext0 === 'webp' ? 'webp' : 'png';
    const mime = ext === 'jpg' ? 'image/jpeg' : 'image/' + ext;
    const blob = await new Promise(r => canvas.toBlob(r, mime, 0.9));
    if (!blob) { showToast("Impossible de recadrer cette image.", 'error'); return; }
    const obj = scopeObject(c.scope, c.id);
    if (!obj) return;
    undoNewStep = true;
    const newPath = addImage(blob, ext);
    setPath(obj, c.field, newPath);
    // Épingle : la bonne position suit le recadrage
    if (c.field === 'img' && obj.pin && obj.pin.x != null) {
        const x = (obj.pin.x - c.rect.x) / c.rect.w, y = (obj.pin.y - c.rect.y) / c.rect.h;
        if (x >= 0 && x <= 1 && y >= 0 && y <= 1) { obj.pin.x = x; obj.pin.y = y; } else { obj.pin.x = null; obj.pin.y = null; }
        obj.pin.aspect = sw / sh;
    }
    cropState = null;
    closeModal();
    touch();
    refreshAfterImage(c.scope, c.id);
    toastAction(`Image recadrée (${sw}×${sh} px)${obj.grid && obj.variant === 'grid' && c.field === 'img' ? ' : vérifiez les cases de la grille' : ''}.`, 'Annuler', undo);
};

// =====================================================================
// PROBLÈMES SIGNALÉS SUR LE CHAMP EN CAUSE
// =====================================================================
const FIELD_SELECTORS = {
    q: '[data-path="q"]', a: '[data-path="a"]', value: '[data-path="value"]', points: '[data-path="points"]',
    choices: '.choices', items: '.seq-list', pairs: '.seq-list', img: '[data-path="img"]', imgAnswer: '[data-path="imgAnswer"]', media: '.media-field'
};

// Un champ quitté au moment d'un appui (clic sur l'image, un bouton…) : la mise en page ne doit pas bouger
// sous le doigt, sinon le clic est perdu. Les messages sont mis à jour une fois l'appui terminé.
let pointerIsDown = false;
const issuesPending = new Set();
document.addEventListener('pointerdown', () => { pointerIsDown = true; }, true);
const pointerReleased = () => {
    if (!pointerIsDown) return;
    // Après le « click » qui suit le relâchement
    setTimeout(() => { pointerIsDown = false; const ids = [...issuesPending]; issuesPending.clear(); ids.forEach(markFieldIssues); }, 0);
};
document.addEventListener('pointerup', pointerReleased, true);
document.addEventListener('pointercancel', pointerReleased, true);

function markFieldIssues(qid) {
    if (pointerIsDown) { issuesPending.add(qid); return; }
    const card = document.getElementById('card-' + qid);
    const f = findQuestion(qid);
    if (!card || !f || !card.querySelector('.q-body')) return;
    card.querySelectorAll('.field-issue').forEach(x => x.remove());
    card.querySelectorAll('.f.has-issue').forEach(x => x.classList.remove('has-issue', 'error', 'warning'));
    // Question pas encore écrite : pas de rouge sous chaque champ pendant la saisie
    if (isBlankQuestion(f.q)) return;
    questionIssues(f.q, f.round).forEach(i => {
        const sel = FIELD_SELECTORS[i.field];
        const target = sel && card.querySelector('.q-body ' + sel);
        const box = target && target.closest('.f');
        if (!box || box.querySelector('.field-issue')) return;
        box.classList.add('has-issue', i.level);
        const small = document.createElement('small');
        small.className = 'field-issue ' + i.level;
        small.textContent = i.msg.charAt(0).toUpperCase() + i.msg.slice(1);
        box.appendChild(small);
    });
}

const refreshCardHeadBase = refreshCardHead;
window.refreshCardHead = function (qid) { refreshCardHeadBase(qid); markFieldIssues(qid); };
const rerenderCardBase = rerenderCard;
window.rerenderCard = function (qid) { rerenderCardBase(qid); markFieldIssues(qid); };

// =====================================================================
// DURÉE ESTIMÉE (barre latérale, tableau de bord)
// =====================================================================
function questionSeconds(q, type, round) {
    const t = TYPES[type];
    if (t.buzzer) return type === 'carte' ? 50 : 40;
    const d = q.duration || (round.settings && round.settings.duration) || 20;
    return d + 20;   // Réponse + révélation et commentaire
}

function roundSeconds(round) {
    let qs = QF.roundQuestions(round);
    if (round.themes) {
        const per = round.settings.perTheme || 0;
        const n = round.themes.reduce((s, t) => s + (per ? Math.min(per, t.questions.length) : t.questions.length), 0);
        qs = qs.slice(0, Math.min(n, round.settings.maxTotal || n));
    } else if (round.draw.mode === 'random') qs = qs.slice(0, Math.min(qs.length, round.draw.count));
    return 45 + qs.reduce((s, q) => s + questionSeconds(q, QF.questionType(q, round), round), 0);
}

function durationLabel(sec) {
    const m = Math.max(1, Math.round(sec / 60));
    return m < 60 ? `≈ ${m} min` : `≈ ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}
function roundDurationLabel(round) { return QF.roundQuestions(round).length ? durationLabel(roundSeconds(round)) : ''; }

const renderSidebarBase = renderSidebar;
window.renderSidebar = function () {
    renderSidebarBase();
    // Mis à jour sur place (setHtml ne réécrit la barre que si elle a changé : un clic en cours n'est pas perdu)
    const put = (box, lab) => {
        if (!box) return;
        let span = box.querySelector('.round-dur');
        if (!lab) { if (span) span.remove(); return; }
        if (!span) { span = document.createElement('span'); span.className = 'round-dur'; box.appendChild(span); }
        if (span.textContent !== ' · ' + lab) span.textContent = ' · ' + lab;
    };
    document.querySelectorAll('#sidebar .round-item').forEach(li => {
        const r = findRound(li.dataset.id);
        if (r) put(li.querySelector('.round-meta'), roundDurationLabel(r));
    });
    const total = state.quiz.rounds.reduce((s, r) => s + (QF.roundQuestions(r).length ? roundSeconds(r) : 0), 0);
    put(document.querySelector('#sidebar .quiz-item-sub'), total > 60 ? durationLabel(total) : '');
};

// =====================================================================
// VUE DU QUIZ : couverture, accueil enrichi, tableau de bord
// =====================================================================
function dashboardHtml() {
    const info = allQuestionsInfo();
    if (!info.length) return '';
    const byType = {};
    const byDiff = { 1: 0, 2: 0, 3: 0 };
    info.forEach(x => { byType[x.type] = (byType[x.type] || 0) + 1; byDiff[x.q.difficulty] = (byDiff[x.q.difficulty] || 0) + 1; });
    const used = QF.collectImagePaths(state.quiz);
    let bytes = 0;
    used.forEach(p => { if (state.images.has(p)) bytes += state.images.get(p).blob.size; });
    const { errors, warnings, todo } = issueCounts(state.issues);
    const total = state.quiz.rounds.reduce((s, r) => s + (QF.roundQuestions(r).length ? roundSeconds(r) : 0), 0);
    const max = Math.max(...Object.values(byDiff), 1);
    return `
        <section class="panel dashboard">
            <div class="panel-head"><span class="eyebrow">Tableau de bord</span><h2>En un coup d'œil</h2></div>
            <div class="dash-grid">
                <div class="dash-tile"><b>${info.length}</b><span>questions</span></div>
                <div class="dash-tile"><b>${durationLabel(total).replace('≈ ', '')}</b><span>durée estimée</span></div>
                <div class="dash-tile"><b>${used.size}</b><span>image${used.size > 1 ? 's' : ''} · ${QF.formatBytes(bytes)}</span></div>
                <button class="dash-tile ${errors ? 'bad' : warnings ? 'warn' : todo ? 'todo' : 'good'}" onclick="showCheck()"><b>${errors || warnings || todo || '✓'}</b><span>${errors ? plural(errors, 'erreur') : warnings ? plural(warnings, 'remarque') : todo ? 'à compléter' : 'aucun problème'}</span></button>
            </div>
            <div class="dash-cols">
                <div><span class="f-label">Par type</span><div class="dash-types">${Object.entries(byType).map(([k, n]) => `<span class="type-chip type-${k}">${TYPES[k].short} · ${n}</span>`).join('')}</div></div>
                <div><span class="f-label">Par difficulté</span>${[1, 2, 3].map(d => `<div class="dash-bar"><span>${QF.DIFFICULTY_LABELS[d]}</span><i style="width:${Math.round(byDiff[d] / max * 100)}%" class="d${d}"></i><b>${byDiff[d]}</b></div>`).join('')}</div>
            </div>
        </section>`;
}

const quizViewHtmlBase = quizViewHtml;
window.quizViewHtml = function () {
    let html = quizViewHtmlBase();
    const m = state.quiz.meta;
    // Couverture du quiz en tête
    if (m.cover && hasImage(m.cover)) {
        html = `<section class="cover-banner" style="background-image:url('${imageUrl(m.cover)}')"><div><span class="eyebrow">${esc(m.author || 'Quiz')}</span><h1>${esc(m.title) || 'Quiz sans titre'}</h1></div></section>` + html;
    }
    // Accueil : partir d'un modèle, importer un tableur, petite visite guidée
    html = html.replace('<div class="welcome-actions">', `<div class="welcome-actions">
                <button class="welcome-card" data-act="templates"><strong>${ICON.layout} Partir d'un modèle</strong><span>Une structure de soirée à remplir, ou un quiz prêt à jouer.</span></button>
                <button class="welcome-card" data-act="csv"><strong>${ICON.plus} Coller des questions</strong><span>Depuis un tableur (CSV) ou en « question ; réponse ».</span></button>`)
        .replace('<p class="hint">Votre travail est enregistré', `<ol class="tour">
                <li><b>Ajoutez une manche</b> et choisissez son type (buzzer, QCM, estimation…).</li>
                <li><b>Ajoutez des questions</b> : <kbd>Ctrl</kbd>+<kbd>Entrée</kbd> en crée une nouvelle, <kbd>Ctrl</kbd>+<kbd>K</kbd> ouvre toutes les commandes.</li>
                <li><b>Testez</b> le quiz avec des équipes fictives, puis <b>exportez le .zip</b> à ouvrir sur l'écran de jeu.</li>
            </ol>
            <p class="hint">Votre travail est enregistré`);
    // Tableau de bord sous la liste des manches, avant les réglages de la partie (repliés)
    return html.replace('<!--dashboard-->', () => dashboardHtml());
};

// =====================================================================
// FIL D'ARIANE ET MANCHE PRÉCÉDENTE / SUIVANTE
// =====================================================================
const roundViewHtmlBase = roundViewHtml;
window.roundViewHtml = function (round) {
    const list = state.quiz.rounds;
    const i = list.indexOf(round);
    const prev = list[i - 1], next = list[i + 1];
    const crumbs = `
        <nav class="crumbs" aria-label="Fil d'Ariane">
            <button class="crumb" data-act="nav" data-id="quiz">${esc(state.quiz.meta.title) || 'Le quiz'}</button>
            <span aria-hidden="true">›</span>
            <span class="crumb-here">Manche ${i + 1}${round.title ? ' · ' + esc(round.title) : ''}</span>
            <span class="spacer"></span>
            <button class="icon-btn" data-act="nav" data-id="${prev ? prev.id : ''}" ${prev ? '' : 'disabled'} title="Manche précédente (Alt+Page préc.)">${ICON.left}</button>
            <button class="icon-btn" data-act="nav" data-id="${next ? next.id : ''}" ${next ? '' : 'disabled'} title="Manche suivante (Alt+Page suiv.)">${ICON.right}</button>
        </nav>`;
    return crumbs + roundViewHtmlBase(round);
};

const renderMainBase = renderMain;
window.renderMain = function () {
    renderMainBase();
    document.querySelectorAll('.q-card.open').forEach(c => markFieldIssues(c.dataset.qid));
    scheduleLivePreview();
};

// Bouton « Recadrer » sur chaque image déjà posée
const imageFieldHtmlBase = imageFieldHtml;
window.imageFieldHtml = function (scope, id, path, emptyLabel) {
    const html = imageFieldHtmlBase(scope, id, path, emptyLabel);
    if (!html.includes('data-act="img-remove"')) return html;
    return html.replace('<button type="button" class="btn btn-ghost btn-xs" data-act="img-pick"',
        `<button type="button" class="btn btn-ghost btn-xs" data-act="img-crop" data-scope="${scope}" data-id="${id}" data-path="${path}">Recadrer</button>
                        <button type="button" class="btn btn-ghost btn-xs" data-act="img-pick"`);
};

// Choix du type d'une manche : mini-schéma de l'écran et du téléphone
const TYPE_SKETCH = {
    buzzer: ['Question lue', 'BUZZ'], carte: ['Thèmes au choix', 'Choisir · BUZZ'], grid: ['Grille thèmes × valeurs', 'Choisir une case · BUZZ'], progressive: ['Texte lettre à lettre', 'BUZZ'],
    qcm: ['Question + A B C D', 'A B / C D'], truefalse: ['Affirmation', 'Vrai / Faux'], estimate: ['Question + unité', '123 ▸ Valider'],
    image: ['Image + grille', 'Case / épingle'], sky: ['Carte du ciel', 'Épingle sur le ciel'], skyid: ['Astre entouré sur le ciel', 'A B / C D'], trace: ['Étoiles sans les traits', 'Relier les étoiles'], geo: ['Photo ou vidéo à situer', 'Carte · épingle'], order: ['Éléments mélangés', '1 · 2 · 3'], match: ['Deux colonnes', 'A ↔ 1'], sort: ['Éléments + catégories', 'Ranger dans 2-3 colonnes'],
    text: ['Question', 'Taper la réponse'], reveal: ['Image floue → nette', 'BUZZ'], mixed: ['Tous les types', 'Selon la question'],
    intrus: ['4 éléments, 1 intrus', 'A B / C D'], timeline: ['Frise + dates', '◀ année ▶'], rafale: ['Affirmations en série', 'Vrai / Faux ×10']
};
// Types rangés par famille ; la carte survolée s'affiche en grand à droite (écran + téléphone)
const TYPE_GROUPS = [
    { title: 'Au buzzer', sub: "La première équipe qui buzze répond à l'oral", types: ['buzzer', 'progressive', 'reveal', 'carte', 'grid'] },
    { title: 'Tout le monde répond', sub: 'Chacun répond sur son téléphone', types: ['qcm', 'truefalse', 'text', 'estimate', 'intrus', 'rafale'] },
    { title: 'Placer, classer, relier', sub: 'Sur une image, une carte ou une frise', types: ['image', 'geo', 'order', 'sort', 'match', 'timeline'] },
    { title: 'Le ciel', sub: "Carte du ciel, oculaire de télescope, ciel d'une date", types: ['sky', 'skyid', 'trace'] },
    { title: 'Mélange', sub: 'Un type différent à chaque question', types: ['mixed'] }
];
window.showTypePicker = function () {
    const seen = new Set();
    const groups = TYPE_GROUPS.map(g => ({ ...g, types: g.types.filter(k => TYPES[k] && !seen.has(k) && seen.add(k)) }));
    const rest = QF.TYPE_KEYS.filter(k => !seen.has(k));
    if (rest.length) groups.push({ title: 'Autres', sub: '', types: rest });
    const card = k => {
        const s = TYPE_SKETCH[k];
        return `<button type="button" class="type-card${k === 'mixed' ? ' tc-wide' : ''}" data-act="create-round" data-type="${k}">
            <span class="tc-bar type-${k}" aria-hidden="true"></span>
            <strong>${esc(TYPES[k].label)}</strong>
            ${s ? `<span class="type-sketch">${esc(s[0])}<i aria-hidden="true">→</i>${esc(s[1])}</span>` : ''}
        </button>`;
    };
    openModal(`
        <div class="tp-head"><h2>Nouvelle manche</h2><p class="muted">Survolez un type pour le voir en jeu, cliquez pour créer la manche.</p></div>
        <div class="tp-layout">
            <div class="tp-list">${groups.filter(g => g.types.length).map(g => `
                <section class="tp-group">
                    <h3>${esc(g.title)}${g.sub ? ` <small>${esc(g.sub)}</small>` : ''}</h3>
                    <div class="type-grid">${g.types.map(card).join('')}</div>
                </section>`).join('')}
            </div>
            <aside class="tp-preview" aria-live="polite"></aside>
        </div>
        <div class="modal-actions"><button class="btn btn-ghost" data-act="modal-close">Annuler</button></div>`, { wide: true });
    const modal = document.querySelector('#modal-root .modal');
    modal.classList.add('type-picker');
    const pane = modal.querySelector('.tp-preview');
    let shown = null;
    const show = k => {
        if (!k || k === shown || !TYPES[k]) return;
        shown = k;
        modal.querySelectorAll('.type-card').forEach(c => c.classList.toggle('is-shown', c.dataset.type === k));
        pane.innerHTML = `<div class="tp-peek">${typePeekHtml(k)}</div>
            <button type="button" class="btn btn-primary tp-create" data-act="create-round" data-type="${k}">Créer cette manche</button>
            <button type="button" class="btn btn-ghost tp-cancel" data-act="modal-close">Annuler</button>`;
    };
    const pick = e => { const c = e.target.closest && e.target.closest('.tp-list .type-card'); if (c) show(c.dataset.type); };
    modal.addEventListener('mouseover', pick);
    modal.addEventListener('focusin', pick);
    show(groups[0].types[0]);
};

// =====================================================================
// APERÇU TOUJOURS AFFICHÉ (grand écran) : la question en cours de saisie
// =====================================================================
let liveQid = null;
let liveReveal = false;
let liveTimer = null;

document.addEventListener('focusin', e => {
    const card = e.target.closest && e.target.closest('.q-card');
    if (card && card.dataset.qid !== liveQid) { liveQid = card.dataset.qid; scheduleLivePreview(); }
});

function scheduleLivePreview() {
    clearTimeout(liveTimer);
    liveTimer = setTimeout(renderLivePreview, 250);
}

function previewHtmlFor(qid, reveal) {
    const openBase = window.openModal;
    const prevState = previewState;
    let html = '';
    window.openModal = h => { html = h; };
    try { showPreview(qid, reveal); } finally { window.openModal = openBase; previewState = prevState; }
    return html.replace(/<div class="modal-actions">[\s\S]*$/, '');
}

function renderLivePreview() {
    const box = document.getElementById('live-preview');
    if (!box || getComputedStyle(box).display === 'none') return;
    const round = findRound(state.view);
    if (!liveQid || !findQuestion(liveQid) || !round || findQuestion(liveQid).round !== round) {
        const first = round && QF.roundQuestions(round)[0];
        liveQid = first ? first.id : null;
    }
    if (!liveQid) { box.innerHTML = '<p class="muted live-empty">L\'aperçu de la question en cours de saisie s\'affiche ici.</p>'; return; }
    box.innerHTML = `<div class="live-head"><span class="eyebrow">Aperçu</span>
        <button class="btn btn-ghost btn-xs" data-act="live-reveal">${liveReveal ? 'Masquer la réponse' : 'Afficher la réponse'}</button></div>` + previewHtmlFor(liveQid, liveReveal);
}
ACTIONS['live-reveal'] = () => { liveReveal = !liveReveal; renderLivePreview(); };
window.addEventListener('resize', scheduleLivePreview);

// =====================================================================
// THÈME CLAIR (préparer un quiz en journée)
// =====================================================================
const THEME_KEY = 'qpa_editor_theme';
function applyEditorTheme() {
    let light = false;
    try { light = localStorage.getItem(THEME_KEY) === 'light'; } catch (e) { }
    document.documentElement.classList.toggle('ed-light', light);
    const b = document.getElementById('btn-theme');
    if (b) b.textContent = light ? '☾ Thème sombre' : '☀ Thème clair';
}
function toggleEditorTheme() {
    const light = !document.documentElement.classList.contains('ed-light');
    try { localStorage.setItem(THEME_KEY, light ? 'light' : 'dark'); } catch (e) { }
    applyEditorTheme();
}
applyEditorTheme();

// =====================================================================
// AIDE, RACCOURCIS CLAVIER ET PALETTE DE COMMANDES (Ctrl+K)
// =====================================================================
const SHORTCUTS = [
    ['Ctrl + K', 'Palette de commandes (tout faire au clavier)'],
    ['Ctrl + Z / Ctrl + Y', 'Annuler / refaire (hors d\'un champ de texte)'],
    ['Ctrl + Entrée', 'Nouvelle question dans la manche affichée'],
    ['Ctrl + D', 'Dupliquer la question en cours'],
    ['Alt + ↑ / Alt + ↓', 'Monter / descendre la question en cours'],
    ['Alt + Page préc. / suiv.', 'Manche précédente / suivante'],
    ['Entrée', 'Champ suivant (dans une question)'],
    ['/ ou Ctrl + Maj + F', 'Rechercher une question'],
    ['Ctrl + S', 'Enregistrer le brouillon tout de suite'],
    ['?', 'Cette aide']
];

function showShortcuts() {
    openModal(`
        <h2>Raccourcis clavier</h2>
        <table class="kbd-table">${SHORTCUTS.map(([k, d]) => `<tr><td>${k.split(' ').map(x => /^[+/]$|^ou$/.test(x) ? x : `<kbd>${esc(x)}</kbd>`).join(' ')}</td><td>${esc(d)}</td></tr>`).join('')}</table>
        <p class="hint">Mode d'emploi complet : bouton « Aide » de l'écran de jeu, ou le fichier docs/Utilisation.txt.</p>
        <div class="modal-actions"><button class="btn btn-primary" data-act="modal-close">OK</button></div>`);
}

function currentCardQid() {
    const card = document.activeElement && document.activeElement.closest && document.activeElement.closest('.q-card');
    return card ? card.dataset.qid : (liveQid && document.getElementById('card-' + liveQid) ? liveQid : null);
}

function addQuestionHere() {
    const round = findRound(state.view);
    if (!round) { showToast('Ouvrez d\'abord une manche.'); return; }
    const btn = round.type === 'mixed'
        ? (() => { const last = round.questions[round.questions.length - 1]; return document.querySelector(`[data-act="add-question"][data-qtype="${last ? last.type : 'buzzer'}"]`); })()
        : (() => {
            const qid = currentCardQid();
            const f = qid && findQuestion(qid);
            if (round.themes && f && f.theme) return document.querySelector(`[data-act="add-question"][data-theme="${f.theme.id}"]`);
            const all = document.querySelectorAll('[data-act="add-question"]');
            return all[all.length - 1];
        })();
    if (btn) btn.click();
}

// ---------------------------------------------------------------------------
// QUESTION GÉNÉRÉE : PHASE DE LA LUNE À UNE DATE (anniversaire, date historique, date de la soirée…)
// ---------------------------------------------------------------------------
const MOON_PHASES = ['Nouvelle lune', 'Premier croissant', 'Premier quartier', 'Gibbeuse croissante', 'Pleine lune', 'Gibbeuse décroissante', 'Dernier quartier', 'Dernier croissant'];
const SYNODIC = 29.530588853;
// Âge de la Lune (jours depuis la dernière nouvelle lune), d'après la nouvelle lune du 6 janvier 2000 à 18 h 14 UTC.
// Précision d'environ un demi-jour : largement suffisant pour nommer la phase.
function moonAge(date) {
    const days = (date.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000;
    return ((days % SYNODIC) + SYNODIC) % SYNODIC;
}
function moonPhaseIndex(date) { return Math.floor((moonAge(date) / SYNODIC) * 8 + 0.5) % 8; }
function moonIllumination(date) { return Math.round((1 - Math.cos(2 * Math.PI * moonAge(date) / SYNODIC)) / 2 * 100); }

function showMoonQuestion() {
    const round = findRound(state.view);
    if (!round || !['qcm', 'mixed', 'buzzer', 'text'].includes(round.type)) { showToast('Ouvrez d\'abord une manche QCM, buzzer, réponse libre ou mixte.'); return; }
    openModal(`
        <h2>Question : phase de la Lune</h2>
        <p class="muted">« Quelle était la phase de la Lune le … ? » : choisissez une date (premier pas sur la Lune, date de création du club, aujourd'hui…). La réponse est calculée.</p>
        <label class="f"><span class="f-label">Date</span>
        <input id="moon-date" class="input" type="date" value="${new Date().toISOString().slice(0, 10)}" min="1800-01-01" max="2200-12-31"></label>
        <label class="f"><span class="f-label">Événement <span class="muted">(facultatif)</span></span>
        <input id="moon-event" class="input" type="text" maxlength="120" placeholder="ex. les premiers pas sur la Lune"></label>
        <p id="moon-result" class="moon-result"></p>
        <div class="modal-actions"><button class="btn btn-primary" data-act="moon-make">Ajouter la question</button></div>`);
    const upd = () => {
        const v = document.getElementById('moon-date').value;
        const d = v ? new Date(v + 'T21:00:00') : null;
        document.getElementById('moon-result').textContent = d && !isNaN(d) ? `${MOON_PHASES[moonPhaseIndex(d)]} (éclairée à ${moonIllumination(d)} %)` : '';
    };
    document.getElementById('moon-date').addEventListener('input', upd);
    upd();
}

ACTIONS['moon-make'] = () => {
    const v = document.getElementById('moon-date').value;
    const event = document.getElementById('moon-event').value.trim();
    const round = findRound(state.view);
    if (!v || !round) return;
    const d = new Date(v + 'T21:00:00');
    const idx = moonPhaseIndex(d);
    const right = MOON_PHASES[idx];
    const when = d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
    const qtype = round.type === 'mixed' ? 'qcm' : round.type;
    const q = QF.newQuestion(qtype, round.type === 'mixed');
    q.q = `Quelle était la phase de la Lune le soir du ${when}${event ? ` (${event})` : ''} ?`;
    q.anecdote = `La Lune avait environ ${Math.round(moonAge(d))} jours et était éclairée à ${moonIllumination(d)} %.`;
    if (qtype === 'qcm') {
        // Trois autres phases bien distinctes (pas les voisines, trop proches pour un QCM)
        const others = [2, 4, 6].map(k => MOON_PHASES[(idx + k) % 8]);
        const choices = [right, ...others].map((t, i) => ({ text: t, correct: i === 0 }));
        for (let i = choices.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [choices[i], choices[j]] = [choices[j], choices[i]]; }
        q.choices = choices;
    } else {
        q.a = right;
        if (qtype === 'text') q.accept = [right.replace(/^(Premier|Dernier) /, '')];
    }
    const list = round.themes ? (round.themes[round.themes.length - 1] || {}).questions : round.questions;
    if (!list) return;
    list.push(q);
    state.open.add(q.id);
    closeModal();
    touch();
    renderMain();
    showToast('Question ajoutée : ' + right);
};

function paletteCommands() {
    const cmds = [
        ['Générer une question : phase de la Lune à une date', 'lune date phase generer anniversaire', showMoonQuestion],
        ['Rechercher une question', 'chercher filtrer trouver', showSearch],
        ['Ajouter une question ici', 'nouvelle question', addQuestionHere],
        ['Coller des questions / importer un tableur (CSV)', 'csv excel saisie rapide importer', showCsvImport],
        ['Partir d\'un modèle ou d\'un quiz prêt', 'modele template pret', showTemplates],
        ['Versions précédentes du brouillon', 'historique version restaurer', showVersions],
        ['Annuler', 'undo', undo],
        ['Refaire', 'redo', redo],
        ['Vérifier le quiz', 'verifier erreurs problemes', () => showCheck()],
        ['Tester le quiz', 'jouer apercu essayer', () => testQuiz()],
        ['Exporter le .zip', 'exporter enregistrer telecharger', exportZip],
        ['Imprimer', 'imprimer fiche papier', showPrintChoice],
        ['Ouvrir un .zip', 'ouvrir charger', () => $('#open-zip').click()],
        ['Nouveau quiz', 'nouveau vide', newQuizAction],
        ['Thème clair / sombre', 'theme clair sombre couleurs', toggleEditorTheme],
        ['Raccourcis clavier', 'aide clavier', showShortcuts],
        ['Aller à : le quiz', 'aller informations reglages', () => navigate('quiz')]
    ];
    state.quiz.rounds.forEach((r, i) => cmds.push([`Aller à la manche ${i + 1} · ${r.title || TYPES[r.type].label}`, 'aller manche ' + (i + 1), () => navigate(r.id)]));
    QF.TYPE_KEYS.forEach(k => cmds.push([`Ajouter une manche ${TYPES[k].label}`, 'ajouter nouvelle manche ' + TYPES[k].short, () => { closeModal(); ACTIONS['create-round']({ dataset: { type: k } }); }]));
    return cmds;
}

let paletteList = [];
let paletteSel = 0;
function showPalette() {
    openModal(`
        <input id="palette-input" class="input input-lg" type="search" placeholder="Que voulez-vous faire ? (ex. « ajouter qcm », « manche 3 », « exporter »)" autofocus>
        <div id="palette-list" class="palette-list" role="listbox"></div>`, { wide: true });
    const input = document.getElementById('palette-input');
    const render = () => {
        const words = fold(input.value).split(/\s+/).filter(Boolean);
        paletteList = paletteCommands().filter(([label, kw]) => { const hay = fold(label + ' ' + kw); return words.every(w => hay.includes(w)); }).slice(0, 12);
        paletteSel = Math.min(paletteSel, Math.max(0, paletteList.length - 1));
        document.getElementById('palette-list').innerHTML = paletteList.map(([label], i) => `<button type="button" class="palette-row ${i === paletteSel ? 'sel' : ''}" data-act="palette-run" data-i="${i}" role="option">${esc(label)}</button>`).join('') || '<p class="muted">Aucune commande.</p>';
    };
    input.addEventListener('input', () => { paletteSel = 0; render(); });
    input.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown') { e.preventDefault(); paletteSel = Math.min(paletteList.length - 1, paletteSel + 1); render(); }
        if (e.key === 'ArrowUp') { e.preventDefault(); paletteSel = Math.max(0, paletteSel - 1); render(); }
        if (e.key === 'Enter') { e.preventDefault(); runPalette(paletteSel); }
    });
    paletteSel = 0;
    render();
    input.focus();
}
function runPalette(i) {
    const c = paletteList[i];
    if (!c) return;
    closeModal();
    c[2]();
}
ACTIONS['palette-run'] = el => runPalette(Number(el.dataset.i));
ACTIONS['csv'] = () => showCsvImport();
ACTIONS['search'] = () => showSearch();

document.addEventListener('keydown', e => {
    const t = e.target;
    const inField = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    const ctrl = e.ctrlKey || e.metaKey;
    const modalOpen = $('#modal-root').classList.contains('open');
    const k = e.key.toLowerCase();

    if (ctrl && k === 'k') { e.preventDefault(); showPalette(); return; }
    if (ctrl && k === 's') { e.preventDefault(); saveDraft().then(() => showToast('Brouillon enregistré.', 'ok')); saveVersion('Manuelle'); return; }
    if (modalOpen) return;
    if (ctrl && e.shiftKey && k === 'f') { e.preventDefault(); showSearch(); return; }
    if (ctrl && !inField && (k === 'z' || k === 'y')) {
        e.preventDefault();
        if (k === 'y' || e.shiftKey) redo(); else undo();
        return;
    }
    if (ctrl && e.key === 'Enter') { e.preventDefault(); addQuestionHere(); return; }
    if (ctrl && k === 'd') {
        const qid = currentCardQid();
        if (qid) { e.preventDefault(); ACTIONS['q-dup']({ dataset: { id: qid } }); }
        return;
    }
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const qid = currentCardQid();
        if (!qid) return;
        e.preventDefault();
        ACTIONS['q-move']({ dataset: { id: qid, delta: e.key === 'ArrowUp' ? '-1' : '1' } });
        const card = document.getElementById('card-' + qid);
        if (card) { (card.querySelector('.q-input') || card.querySelector('.q-head')).focus(); card.scrollIntoView({ block: 'nearest' }); }
        return;
    }
    if (e.altKey && (e.key === 'PageUp' || e.key === 'PageDown')) {
        const list = state.quiz.rounds;
        const i = list.findIndex(r => r.id === state.view);
        const next = e.key === 'PageUp' ? (i <= 0 ? null : list[i - 1]) : list[i + 1];
        e.preventDefault();
        if (next) navigate(next.id); else if (e.key === 'PageUp') navigate('quiz');
        return;
    }
    // Entrée dans un champ d'une ligne d'une question : champ suivant
    if (e.key === 'Enter' && !ctrl && !e.shiftKey && t && t.tagName === 'INPUT' && t.closest('.q-body') && !['checkbox', 'radio', 'file', 'range'].includes(t.type)) {
        const fields = [...t.closest('.q-body').querySelectorAll('input.input, textarea.input, select.input')].filter(x => x.offsetParent);
        const next = fields[fields.indexOf(t) + 1];
        if (next) { e.preventDefault(); next.focus(); if (next.select) next.select(); }
        return;
    }
    if (inField) return;
    if (e.key === '?') { e.preventDefault(); showShortcuts(); return; }
    if (e.key === '/') { e.preventDefault(); showSearch(); }
});

// =====================================================================
// EN-TÊTE : nouveaux boutons ; barre latérale repliable (tablette, téléphone)
// =====================================================================
(function setupHeader() {
    const nav = document.querySelector('.ed-actions');
    if (!nav) return;
    const mk = (id, label, title, fn, cls = 'btn btn-ghost btn-sm') => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = cls; b.textContent = label; b.title = title;
        if (id) b.id = id;
        b.addEventListener('click', fn);
        return b;
    };
    const first = nav.firstElementChild;
    nav.insertBefore(mk('btn-undo', '↶', 'Annuler (Ctrl+Z)', () => undo(), 'btn btn-ghost btn-sm btn-icon'), first);
    nav.insertBefore(mk('btn-redo', '↷', 'Refaire (Ctrl+Y)', () => redo(), 'btn btn-ghost btn-sm btn-icon'), first);
    nav.insertBefore(mk('btn-search', 'Rechercher', 'Rechercher et filtrer les questions (/)', () => showSearch()), first);
    // Menu « Plus » : actions moins fréquentes (l'en-tête tient sur une ligne)
    const menu = document.createElement('div');
    menu.id = 'ed-more';
    menu.className = 'ed-more';
    menu.hidden = true;
    menu.append(
        mk('btn-csv', 'Coller des questions / CSV', 'Saisie rapide ou import d\'un tableur', () => showCsvImport()),
        mk('btn-templates', 'Partir d\'un modèle', 'Structure de soirée ou quiz prêt à jouer', () => showTemplates()),
        mk('btn-versions', 'Versions précédentes', 'Revenir à une version précédente du brouillon', () => showVersions())
    );
    [...nav.querySelectorAll('button')].filter(b => /Importer le quiz de base|Imprimer|À propos/.test(b.textContent)).forEach(b => menu.append(b));
    menu.append(
        mk('btn-palette', 'Toutes les commandes (Ctrl+K)', '', () => showPalette()),
        mk('btn-theme', '☀ Thème clair', '', toggleEditorTheme),
        mk('btn-help', 'Raccourcis clavier (?)', '', showShortcuts)
    );
    // Écrans étroits : « Nouveau » et « Ouvrir un .zip » passent dans ce menu
    const narrow = [['Nouveau', () => newQuizAction()], ['Ouvrir un .zip', () => document.getElementById('open-zip').click()]]
        .map(([label, fn]) => { const b = mk(null, label, '', fn); b.dataset.narrow = '1'; return b; });
    menu.prepend(...narrow);
    menu.querySelectorAll('button').forEach(b => { b.className = 'ed-more-item' + (b.dataset.narrow ? ' narrow-only' : ''); b.addEventListener('click', () => { menu.hidden = true; }); });
    [...nav.querySelectorAll(':scope > button')].filter(b => /^(Nouveau|Ouvrir un \.zip)$/.test(b.textContent.trim())).forEach(b => b.classList.add('wide-only'));
    const more = mk('btn-more', 'Plus ▾', 'Autres actions', e => { e.stopPropagation(); menu.hidden = !menu.hidden; });
    more.setAttribute('aria-haspopup', 'true');
    nav.append(more, menu);
    // Icône + libellé (libellé court sur téléphone, où ces boutons forment la barre du bas)
    const IC = {
        undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
        redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
        search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
        play: '<path d="M8 5.5v13l11-6.5z"/>',
        check: '<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/><path d="M8.8 12.2l2.2 2.2 4.4-4.6"/>',
        export: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19h14"/>',
        more: '<circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/>'
    };
    const deco = (b, icon, short) => {
        if (!b) return;
        const pill = b.querySelector('.count-pill');
        const label = b.textContent.replace(pill ? pill.textContent : '', '').trim();
        b.innerHTML = `<svg class="ba-ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[icon]}</svg><span class="lbl">${label}</span>`;
        b.dataset.short = short;
        if (pill) b.appendChild(pill);
    };
    const byText = re => [...nav.querySelectorAll(':scope > button')].find(b => re.test(b.textContent));
    deco(document.getElementById('btn-undo'), 'undo', 'Annuler');
    deco(document.getElementById('btn-redo'), 'redo', 'Refaire');
    deco(document.getElementById('btn-search'), 'search', 'Chercher');
    deco(byText(/^Tester le quiz/), 'play', 'Tester');
    deco(byText(/^Vérifier/), 'check', 'Vérifier');
    deco(byText(/^Exporter le \.zip/), 'export', 'Exporter');
    deco(more, 'more', 'Plus');
    more.querySelector('.lbl').textContent = 'Plus';
    document.body.classList.add('has-actionbar');
    document.addEventListener('click', e => { if (!menu.hidden && !menu.contains(e.target) && e.target !== more) menu.hidden = true; });
    const header = document.querySelector('.ed-header');
    header.insertBefore(mk('btn-side', '☰ Manches', 'Afficher / masquer les manches', () => document.body.classList.toggle('side-open'), 'btn btn-secondary btn-sm side-toggle'), header.firstChild);
    // Troisième colonne : aperçu permanent
    const layout = document.querySelector('.ed-layout');
    if (layout && !document.getElementById('live-preview')) {
        const aside = document.createElement('aside');
        aside.id = 'live-preview';
        aside.className = 'ed-live';
        aside.setAttribute('aria-label', 'Aperçu');
        layout.appendChild(aside);
    }
    applyEditorTheme();
    refreshUndoButtons();
})();
// Navigation (tablette) : la liste des manches se replie une fois la manche choisie
const navigateBase = navigate;
window.navigate = function (view) { document.body.classList.remove('side-open'); navigateBase(view); scheduleLivePreview(); };

// =====================================================================
// DÉMARRAGE (appelé par js/editor.js une fois le brouillon chargé)
// =====================================================================
function editorToolsReady() {
    resetUndo();
    if (state.quiz.rounds.length) saveVersion('Ouverture');
    scheduleLivePreview();
}
resetUndo();

// =====================================================================
// NOUVEAUX TYPES : intrus, ligne du temps, vrai/faux en rafale (formulaires de l'éditeur)
// =====================================================================
function extraTypeBlockHtml(q, type) {
    const B = (path, kind, extra) => bind('question', q.id, path, kind, extra);
    if (type === 'geo') return geoBlockHtml(q);
    if (type === 'intrus') {
        const rows = q.choices.map((c, i) => `
            <div class="choice c${i} ${c.correct ? 'correct' : ''}">
                <button type="button" class="choice-check" data-act="choice-correct" data-id="${q.id}" data-i="${i}" aria-pressed="${c.correct}" title="${c.correct ? "C'est l'intrus" : "Marquer comme l'intrus"}">${c.correct ? ICON.check : ''}</button>
                <span class="choice-letter">${CHOICE_LETTERS[i]}</span>
                <input class="input" ${B(`choices.${i}.text`)} value="${valueAttr(c.text)}" maxlength="120" placeholder="Élément ${CHOICE_LETTERS[i]}">
                <button type="button" class="icon-btn" data-act="choice-del" data-id="${q.id}" data-i="${i}" title="Retirer" ${q.choices.length <= 3 ? 'disabled' : ''}>${ICON.x}</button>
            </div>`).join('');
        return `
            <div class="f f-wide"><span class="f-label">Éléments <span class="muted">(cochez l'intrus ; l'ordre est mélangé pendant le jeu)</span></span>
                <div class="choices">${rows}</div>
                ${q.choices.length < 4 ? `<button type="button" class="btn btn-ghost btn-xs" data-act="choice-add" data-id="${q.id}">${ICON.plus} Ajouter un élément</button>` : ''}
            </div>`;
    }
    if (type === 'timeline') {
        const sc = q.scoring;
        const yr = v => v == null ? '' : esc(String(v));
        return `
            <label class="f"><span class="f-label">Bonne date (année)</span>
                <input class="input" inputmode="numeric" ${B('value', 'numnull', 'data-refresh="head"')} value="${yr(q.value)}" placeholder="ex. 1969"></label>
            <label class="f"><span class="f-label">Début de la frise <span class="muted">(facultatif)</span></span>
                <input class="input" inputmode="numeric" ${B('min', 'numnull')} value="${yr(q.min)}" placeholder="ex. 1900"></label>
            <label class="f"><span class="f-label">Fin de la frise <span class="muted">(facultatif)</span></span>
                <input class="input" inputmode="numeric" ${B('max', 'numnull')} value="${yr(q.max)}" placeholder="ex. 2030"></label>
            <div class="f f-wide"><span class="f-label">Points</span>
                <div class="seg">
                    ${segBtn('question', q.id, 'scoring.mode', 'gradient', "Selon l'écart", sc.mode, 'str', 'card')}
                    ${segBtn('question', q.id, 'scoring.mode', 'closest', 'Le plus proche', sc.mode, 'str', 'card')}
                    ${segBtn('question', q.id, 'scoring.mode', 'zone', 'Tous dans la marge', sc.mode, 'str', 'card')}
                </div>
                <small class="hint">${sc.mode === 'gradient' ? "Tous les points pour la bonne année, puis de moins en moins jusqu'à 0 à l'écart maximal." : sc.mode === 'zone' ? 'Chaque réponse dans la marge marque tous les points.' : 'La ou les réponses les plus proches marquent.'}</small></div>
            ${sc.mode !== 'closest' ? `
            <label class="f"><span class="f-label">${sc.mode === 'gradient' ? 'Écart maximal (années)' : 'Marge (années)'}</span>
                <input class="input" type="number" min="1" max="100000" step="1" ${B('scoring.tolerance', 'num')} value="${sc.tolerance}"></label>` : ''}`;
    }
    if (type === 'sort') return sortBlockHtml(q);
    if (type === 'rafale') {
        const rows = q.statements.map((st, i) => `
            <div class="seq-row rafale-row">
                <span class="seq-num">${i + 1}</span>
                <input class="input" ${B(`statements.${i}.text`)} value="${valueAttr(st.text)}" maxlength="200" placeholder="Affirmation ${i + 1}">
                <button type="button" class="btn btn-xs ${st.answer ? 'btn-ok' : 'btn-ko'}" data-act="rafale-toggle" data-id="${q.id}" data-i="${i}" title="Changer la bonne réponse">${st.answer ? 'Vrai' : 'Faux'}</button>
                <button type="button" class="icon-btn" data-act="rafale-del" data-id="${q.id}" data-i="${i}" title="Retirer" ${q.statements.length <= 2 ? 'disabled' : ''}>${ICON.x}</button>
            </div>`).join('');
        return `
            <div class="f f-wide"><span class="f-label">Affirmations <span class="muted">(dans l'ordre où elles défilent ; touchez Vrai / Faux pour la bonne réponse)</span></span>
                <div class="seq-list">${rows}</div>
                ${q.statements.length < 20 ? `<button type="button" class="btn btn-ghost btn-xs" data-act="rafale-add" data-id="${q.id}">${ICON.plus} Ajouter une affirmation</button>` : ''}
                <small class="hint">Les points de la question sont gagnés pour <b>chaque</b> bonne réponse. Prévoyez environ 3 secondes par affirmation.</small>
            </div>`;
    }
    return '';
}

// Classer : 2 ou 3 catégories, chaque élément rangé dans l'une d'elles
function sortBlockHtml(q) {
    const nc = q.cats.length;
    const cats = q.cats.map((c, k) => `
        <span class="sort-cat-dot k${k}">${k + 1}</span>
        <input class="input" ${bind('question', q.id, `cats.${k}`, 'text', 'data-refresh="head"')} value="${valueAttr(c)}" maxlength="40" placeholder="${['ex. Planète', 'ex. Étoile', 'ex. Galaxie'][k]}">`).join('');
    const rows = q.items.map((it, i) => `
        <div class="seq-row sort-row">
            <input class="input" ${bind('question', q.id, `items.${i}.text`, 'text', 'data-refresh="head"')} value="${valueAttr(it.text)}" maxlength="80" placeholder="Élément ${i + 1}">
            <div class="seg" role="group" aria-label="Catégorie">
                ${q.cats.map((c, k) => `<button type="button" class="seg-btn ${it.cat === k ? 'on' : ''}" aria-pressed="${it.cat === k}" data-act="sort-cat" data-id="${q.id}" data-i="${i}" data-k="${k}" title="${esc(c.trim() || 'Catégorie ' + (k + 1))}"><span class="sort-cat-dot k${k}">${k + 1}</span></button>`).join('')}
            </div>
            <button type="button" class="icon-btn" data-act="sort-del" data-id="${q.id}" data-i="${i}" title="Retirer" ${q.items.length <= 2 ? 'disabled' : ''}>${ICON.x}</button>
        </div>`).join('');
    return `
        <div class="f f-wide"><span class="f-label">Catégories <span class="muted">(2 ou 3 colonnes sur le téléphone)</span></span>
            <div class="sort-cats">${cats}
                ${nc < 3 ? `<button type="button" class="btn btn-ghost btn-xs" data-act="sort-cat-add" data-id="${q.id}">${ICON.plus} 3ᵉ catégorie</button>`
                    : `<button type="button" class="btn btn-ghost btn-xs" data-act="sort-cat-del" data-id="${q.id}">${ICON.x} Retirer la 3ᵉ</button>`}
            </div></div>
        <div class="f f-wide"><span class="f-label">Éléments à classer <span class="muted">(touchez 1, 2 ou 3 pour la bonne catégorie ; mélangés pendant le jeu)</span></span>
            <div class="seq-list">${rows}</div>
            ${q.items.length < 12 ? `<button type="button" class="btn btn-ghost btn-xs" data-act="sort-add" data-id="${q.id}">${ICON.plus} Ajouter un élément</button>` : ''}
        </div>
        ${scoringSegHtml(q)}`;
}
ACTIONS['sort-cat'] = el => { const q = findQuestion(el.dataset.id).q; q.items[Number(el.dataset.i)].cat = Number(el.dataset.k); touch(); rerenderCard(q.id); };
ACTIONS['sort-add'] = el => {
    const q = findQuestion(el.dataset.id).q;
    if (q.items.length < 12) q.items.push({ text: '', cat: q.items.length % q.cats.length });
    touch(); rerenderCard(q.id);
    const inputs = document.querySelectorAll(`#card-${q.id} .sort-row input`);
    if (inputs.length) inputs[inputs.length - 1].focus();
};
ACTIONS['sort-del'] = el => { const q = findQuestion(el.dataset.id).q; if (q.items.length > 2) q.items.splice(Number(el.dataset.i), 1); touch(); rerenderCard(q.id); };
ACTIONS['sort-cat-add'] = el => { const q = findQuestion(el.dataset.id).q; if (q.cats.length < 3) q.cats.push(''); touch(); rerenderCard(q.id); };
ACTIONS['sort-cat-del'] = el => {
    const q = findQuestion(el.dataset.id).q;
    if (q.cats.length > 2) { q.cats.pop(); q.items.forEach(x => { if (x.cat >= q.cats.length) x.cat = q.cats.length - 1; }); }
    touch(); rerenderCard(q.id);
};

ACTIONS['rafale-toggle'] = el => { const q = findQuestion(el.dataset.id).q; const st = q.statements[Number(el.dataset.i)]; st.answer = !st.answer; touch(); rerenderCard(q.id); };
ACTIONS['rafale-add'] = el => {
    const q = findQuestion(el.dataset.id).q;
    if (q.statements.length < 20) q.statements.push({ text: '', answer: true });
    touch(); rerenderCard(q.id);
    const inputs = document.querySelectorAll(`#card-${q.id} .rafale-row input`);
    if (inputs.length) inputs[inputs.length - 1].focus();
};
ACTIONS['rafale-del'] = el => { const q = findQuestion(el.dataset.id).q; if (q.statements.length > 2) q.statements.splice(Number(el.dataset.i), 1); touch(); rerenderCard(q.id); };

// Intrus : un seul élément coché à la fois
const choiceCorrectBase = ACTIONS['choice-correct'];
ACTIONS['choice-correct'] = el => {
    const f = findQuestion(el.dataset.id);
    if (f && QF.questionType(f.q, f.round) === 'intrus') {
        f.q.choices.forEach((c, i) => { c.correct = i === Number(el.dataset.i); });
        touch(); rerenderCard(f.q.id);
        return;
    }
    choiceCorrectBase(el);
};
const choiceAddBase = ACTIONS['choice-add'];
ACTIONS['choice-add'] = el => choiceAddBase(el);

// Aperçu (écran + téléphone) des nouveaux types
const phoneMockHtmlBase = phoneMockHtml;
window.phoneMockHtml = function (q, type) {
    if (type === 'intrus') return `<div class="ph-choices">${q.choices.map((c, i) => c.text.trim() ? `<span class="pv-choice c${i}"><span class="choice-letter">${CHOICE_LETTERS[i]}</span>${esc(c.text)}</span>` : '').join('')}</div>`;
    if (type === 'timeline') return `<div class="ph-estimate"><span class="ph-input">Année</span></div><span class="ph-note">◀ frise ▶</span><span class="ph-btn">Valider</span>`;
    if (type === 'sort') { const first = q.items.find(x => x.text.trim()); return `<div class="ph-choices"><span class="pv-choice c1">${esc(first ? first.text : '…')}</span>${q.cats.map((c, k) => `<span class="pv-choice c${k === 2 ? 2 : k}">${esc(c || '…')}</span>`).join('')}</div><span class="ph-btn">Valider</span>`; }
    if (type === 'rafale') { const first = q.statements.find(x => x.text.trim()); return `<span class="ph-note">1 / ${q.statements.length}</span><div class="ph-choices"><span class="pv-choice c1">${esc(first ? first.text : '…')}</span><span class="pv-choice c2">Vrai</span><span class="pv-choice c3">Faux</span></div>`; }
    return phoneMockHtmlBase(q, type);
};

function extraPreviewMiddle(q, type, reveal) {
    if (type === 'geo') return geoPreviewMiddle(q, reveal);
    if (type === 'intrus') return `<div class="pv-choices">${q.choices.map((c, i) => c.text.trim() ? `<div class="pv-choice c${i} ${reveal ? (c.correct ? 'right' : 'wrong') : ''}"><span class="choice-letter">${CHOICE_LETTERS[i]}</span>${esc(c.text)}</div>` : '').join('')}</div>`;
    if (type === 'timeline') {
        const lo = q.min != null ? q.min : (q.value != null ? q.value - 100 : 1900), hi = q.max != null ? q.max : (q.value != null ? q.value + 100 : 2030);
        const pos = q.value != null && hi > lo ? Math.min(100, Math.max(0, (q.value - lo) / (hi - lo) * 100)) : 50;
        return `<div class="pv-timeline"><span>${esc(String(lo))}</span><div class="pv-axis">${reveal && q.value != null ? `<b style="left:${pos}%">${esc(String(q.value))}</b>` : ''}</div><span>${esc(String(hi))}</span></div>`;
    }
    if (type === 'sort') {
        if (!reveal) return `<div class="pv-sort"><p>${q.cats.map(c => `<b>${esc(c || '…')}</b>`).join(' · ')}</p><ul class="pv-seq">${q.items.filter(x => x.text.trim()).map(x => `<li>${esc(x.text)}</li>`).join('')}</ul></div>`;
        return `<div class="pv-sort">${q.cats.map((c, k) => `<p><b>${esc(c || '…')}</b> : ${esc(q.items.filter(x => x.text.trim() && x.cat === k).map(x => x.text).join(', ') || '—')}</p>`).join('')}</div>`;
    }
    if (type === 'rafale') return `<ol class="pv-seq">${q.statements.filter(x => x.text.trim()).map(x => `<li>${esc(x.text)}${reveal ? ` <b>${x.answer ? 'Vrai' : 'Faux'}</b>` : ''}</li>`).join('')}</ol>`;
    return '';
}

// =====================================================================
// GÉOLOCALISATION : la photo ou la vidéo à situer, la carte (intégrée ou importée), le bon endroit
// =====================================================================
function geoMapSrc(q) {
    const map = geoMapOf(q);
    return map.custom ? (q.mapImg ? imageUrl(q.mapImg) : '') : map.src;
}

function geoBlockHtml(q) {
    const B = (path, kind, extra) => bind('question', q.id, path, kind, extra);
    const map = geoMapOf(q);
    const p = q.pin;
    const mode = q.scoring.mode;
    const pts = QF.questionPoints(q);
    const placed = p.x != null && p.y != null;
    const clue = `
        <div class="f f-half"><span class="f-label">Photo à situer <span class="muted">(écran principal)</span></span>
            ${imageFieldHtml('question', q.id, 'img', 'Ajouter la photo')}</div>
        <div class="f f-half"><span class="f-label">… ou vidéo <span class="muted">(facultatif)</span></span>
            ${mediaFieldHtml(q)}</div>`;
    const mapSeg = `
        <div class="f f-wide"><span class="f-label">Carte des joueurs</span>
            <div class="seg">
                ${Object.entries(GEO_MAPS).map(([k, m]) => segBtn('question', q.id, 'map', k, m.label, q.map)).join('')}
                ${segBtn('question', q.id, 'map', 'custom', 'Ma carte', q.map)}
            </div>
            <small class="hint">${map.custom ? "Votre propre carte (image) : une version allégée est envoyée une fois à chaque téléphone."
                : 'Carte intégrée au site (NASA / USGS) : chaque téléphone la charge lui-même, rien ne passe par le relais.'}</small></div>`;
    if (map.custom && !q.mapImg) {
        return `${clue}${mapSeg}
            <div class="f f-wide"><span class="f-label">Votre carte</span>
                ${imageFieldHtml('question', q.id, 'mapImg', 'Importer la carte (image)')}</div>`;
    }
    const places = map.places || [];
    const picker = places.length ? `
        <label class="f"><span class="f-label">Lieu connu <span class="muted">(place l'épingle)</span></span>
            <select class="input" data-geo-place="${q.id}">
                <option value="">Choisir un lieu…</option>
                ${places.map((pl, i) => `<option value="${i}" ${pl.n === q.place && placed && Math.abs(pl.x - p.x) < 1e-3 ? 'selected' : ''}>${esc(pl.n)}</option>`).join('')}
            </select></label>` : '';
    const radiusHint = mode === 'zone' ? 'Toute épingle dans le cercle marque.'
        : mode === 'gradient' ? `${pts} pt${pts > 1 ? 's' : ''} dans ce cercle.` : 'Indicatif : montré au tableau avec la réponse.';
    return `${clue}${mapSeg}
        <div class="f f-wide"><span class="f-label">Le bon endroit <span class="muted">(cliquez sur la carte)</span>
            ${map.custom ? `<span class="tools inline-tools">
                <button type="button" class="btn btn-ghost btn-xs" data-act="img-pick" data-scope="question" data-id="${q.id}" data-path="mapImg">Changer de carte</button></span>` : ''}</span>
            <div class="board-wrap"><div class="board geo-edit-board" id="board-${q.id}">
                <img src="${esc(geoMapSrc(q))}" alt="" draggable="false">
                ${q.showNames ? `<div class="geo-names">${places.map(pl => `<span style="left:${pl.x * 100}%;top:${pl.y * 100}%">${esc(pl.n)}</span>`).join('')}</div>` : ''}
                <div class="pin-overlay" data-act="pin-place" data-id="${q.id}">
                    ${placed ? pinCirclesHtml(q) : '<span class="pin-help">Cliquez à l\'endroit où la photo a été prise</span>'}
                </div></div></div></div>
        ${picker}
        <label class="f"><span class="f-label">Nom du lieu <span class="muted">(montré avec la réponse)</span></span>
            <input class="input" ${B('place', 'str', 'data-refresh="head"')} value="${valueAttr(q.place)}" maxlength="80" placeholder="ex. Cratère Gale"></label>
        ${places.length ? `<label class="f check f-wide"><input type="checkbox" ${B('showNames', 'bool', 'data-refresh="card"')} ${q.showNames ? 'checked' : ''}>
            <span><b>Afficher les noms des lieux sur la carte</b><small class="hint">Plus facile : les joueurs voient les cratères, volcans, sites d'atterrissage… mais pas lequel est le bon.</small></span></label>` : ''}
        <div class="f f-wide"><span class="f-label">Qui marque ?</span>
            <div class="seg">
                ${segBtn('question', q.id, 'scoring.mode', 'gradient', 'Dégradé de points', mode)}
                ${segBtn('question', q.id, 'scoring.mode', 'zone', 'Tous dans le cercle', mode)}
                ${segBtn('question', q.id, 'scoring.mode', 'closest', 'Le plus proche', mode)}
            </div>
            ${mode === 'gradient' ? `<small class="hint">Tous les points (${pts}) dans le petit cercle, puis de moins en moins jusqu'à 0 au bord du grand.${pts < 5 ? ' <b>Mettez au moins 5 points (points libres) pour un dégradé fin.</b>' : ''}</small>` : ''}</div>
        <label class="f"><span class="f-label">${mode === 'gradient' ? 'Cercle des points max' : 'Rayon du cercle'} : <b data-radius-label="${q.id}">${pctLabel(p.radius)}</b></span>
            <input type="range" min="0.2" max="15" step="0.1" ${B('pin.radius', 'pct', 'data-live="pin"')} value="${p.radius * 100}">
            <small class="hint">${radiusHint} En % de la largeur de la carte.</small></label>
        ${mode === 'gradient' ? `
        <label class="f"><span class="f-label">Cercle du dégradé : <b data-outer-label="${q.id}">${pctLabel(p.outer)}</b></span>
            <input type="range" min="0.5" max="40" step="0.5" ${B('pin.outer', 'pct', 'data-live="pin"')} value="${p.outer * 100}">
            <small class="hint">Au-delà : 0 point.</small></label>` : ''}`;
}

// Lieu connu choisi dans la liste : épingle et nom
document.addEventListener('change', e => {
    const sel = e.target.closest && e.target.closest('select[data-geo-place]');
    if (!sel || sel.value === '') return;
    const found = findQuestion(sel.dataset.geoPlace);
    if (!found) return;
    const q = found.q;
    const pl = (geoMapOf(q).places || [])[Number(sel.value)];
    if (!pl) return;
    q.pin.x = pl.x;
    q.pin.y = pl.y;
    q.pin.aspect = geoMapOf(q).aspect || q.pin.aspect;
    q.place = pl.n;
    touch();
    rerenderCard(q.id);
});

// Aperçu (grand écran) et téléphone
function geoPreviewMiddle(q, reveal) {
    const src = geoMapSrc(q);
    if (!src) return '';
    const p = q.pin;
    const overlay = reveal && p.x != null ? `<div class="pin-overlay static">${pinCirclesHtml(q)}</div>` : '';
    return reveal ? `<div class="board-wrap"><div class="board geo-edit-board"><img src="${esc(src)}" alt="">${overlay}</div></div>`
        : `<p class="hint">Les joueurs placent l'épingle sur la carte (${esc(geoMapOf(q).label)}) de leur téléphone.</p>`;
}

// =====================================================================
// MANCHE MIXTE : aperçu d'un type de question au survol des boutons « Ajouter une question »
// =====================================================================
const PEEK_SAMPLES = {
    buzzer: { q: 'Quelle planète possède la Grande Tache rouge ?' },
    progressive: { q: 'Je suis la plus grosse planète du Système…' },
    carte: { q: 'Choisissez un thème' },
    mixed: { q: 'Une manche, plusieurs types de questions' },
    reveal: { q: 'Quel est cet objet ?' },
    qcm: { q: 'Quelle est la plus grande planète ?', choices: ['Jupiter', 'Saturne', 'Neptune', 'Mars'] },
    truefalse: { q: 'La Lune possède une atmosphère épaisse.' },
    estimate: { q: 'Distance moyenne Terre-Lune ?', unit: 'km' },
    image: { q: 'Où se trouve la Grande Tache rouge ?' },
    sky: { q: 'Placez Bételgeuse sur la carte du ciel.' },
    skyid: { q: 'Quelle est cette étoile ?', choices: ['Bételgeuse', 'Rigel', 'Sirius', 'Véga'] },
    trace: { q: 'Reliez les étoiles de la constellation : Orion.' },
    geo: { q: 'Où cette photo a-t-elle été prise ?' },
    order: { q: 'Du plus proche au plus loin du Soleil :', items: ['Mercure', 'Vénus', 'Terre'] },
    sort: { q: 'Planète ou étoile ?', cats: ['Planète', 'Étoile'], sortItems: [['Mars', 0], ['Sirius', 1], ['Vénus', 0], ['Véga', 1]] },
    match: { q: 'Associez chaque planète à sa lune :', pairs: [['Terre', 'Lune'], ['Mars', 'Phobos'], ['Jupiter', 'Io']] },
    text: { q: 'Qui a marché le premier sur la Lune ?' },
    intrus: { q: "Trouvez l'intrus :", choices: ['Io', 'Europe', 'Titan', 'Callisto'] },
    timeline: { q: 'En quelle année a eu lieu Apollo 11 ?' },
    rafale: { q: 'Vrai ou faux, le plus vite possible !', statements: ['Mars est rouge', 'Vénus a des lunes', 'Saturne a des anneaux'] }
};

function peekSampleQuestion(type) {
    const s = PEEK_SAMPLES[type] || { q: '' };
    const q = QF.newQuestion(type);
    q.q = s.q;
    if (s.choices) q.choices = s.choices.map((text, i) => ({ text, correct: type === 'intrus' ? i === 2 : i === 0 }));
    if (s.unit) q.unit = s.unit;
    if (s.items) q.items = s.items.slice();
    if (s.cats) q.cats = s.cats.slice();
    if (s.sortItems) q.items = s.sortItems.map(([text, cat]) => ({ text, cat }));
    if (s.pairs) q.pairs = s.pairs.map(([left, right]) => ({ left, right }));
    if (s.statements) q.statements = s.statements.map((text, i) => ({ text, answer: i !== 1 }));
    if (type === 'image') q.variant = 'pin';
    if (type === 'timeline') { q.min = 1950; q.max = 2000; }
    return q;
}

// Ce que montre l'écran principal, en miniature
function peekScreenExtra(type, q) {
    switch (type) {
        case 'qcm': case 'intrus': return `<span class="peek-choices">${q.choices.map((c, i) => `<i class="c${i}">${esc(c.text)}</i>`).join('')}</span>`;
        case 'truefalse': return '<span class="peek-choices two"><i class="c2">Vrai</i><i class="c3">Faux</i></span>';
        case 'reveal': return '<span class="peek-art peek-blur"></span>';
        case 'image': return '<span class="peek-art peek-photo"></span>';
        case 'sky': case 'trace': return '<span class="peek-art peek-stars"></span>';
        case 'skyid': return `<span class="peek-art peek-stars"><em>◯</em></span><span class="peek-choices">${q.choices.map((c, i) => `<i class="c${i}">${esc(c.text)}</i>`).join('')}</span>`;
        case 'geo': return '<span class="peek-art peek-photo"><em>📷</em></span>';
        case 'order': return `<span class="peek-list">${q.items.slice().reverse().map(x => `<i>${esc(x)}</i>`).join('')}</span>`;
        case 'sort': return `<span class="peek-choices two">${q.cats.map((c, k) => `<i class="c${k}">${esc(c)}</i>`).join('')}</span><span class="peek-list">${q.items.map(x => `<i>${esc(x.text)}</i>`).join('')}</span>`;
        case 'match': return `<span class="peek-list">${q.pairs.map(p => `<i>${esc(p.left)} ↔ ?</i>`).join('')}</span>`;
        case 'timeline': return '<span class="peek-axis"><b>1950</b><i></i><b>2000</b></span>';
        case 'rafale': return '<span class="peek-list"><i>10 affirmations à enchaîner</i></span>';
        case 'buzzer': return '<span class="peek-list"><i>La première équipe qui buzze répond</i></span>';
        case 'progressive': return '<span class="peek-list"><i>Le texte apparaît lettre par lettre…</i></span>';
        case 'grid': return '<span class="peek-grid"><i>Planètes</i><i>Étoiles</i><i>Missions</i><b>10</b><b>10</b><b>10</b><b>20</b><b>20</b><b>20</b><b>30</b><b>30</b><b>30</b></span>';
        case 'carte': return '<span class="peek-choices"><i class="c0">Planètes</i><i class="c1">Étoiles</i><i class="c2">Missions</i><i class="c3">Histoire</i></span>';
        case 'mixed': return '<span class="peek-choices"><i class="c0">Buzzer</i><i class="c1">QCM</i><i class="c2">Estimation</i><i class="c3">Ordre</i></span>';
        default: return '';
    }
}

function typePeekHtml(type) {
    const q = peekSampleQuestion(type);
    let phone = '';
    try { phone = window.phoneMockHtml(q, type); } catch (e) { phone = ''; }
    if (!phone) phone = `<span class="ph-note">${esc((TYPE_SKETCH[type] || ['', ''])[1])}</span>`;
    return `<div class="peek-head"><span class="type-chip type-${type}">${esc(TYPES[type].short)}</span><b>${esc(TYPES[type].label)}</b></div>
        <div class="peek-body">
            <div class="peek-screen"><span class="peek-q">${esc(q.q)}</span>${peekScreenExtra(type, q)}</div>
            <div class="phone peek-phone">${phone}</div>
        </div>
        <p class="peek-desc">${esc(TYPES[type].desc)}</p>`;
}

let peekTimer = null;
function hideTypePeek() {
    clearTimeout(peekTimer);
    const el = document.getElementById('type-peek');
    if (el) el.remove();
}
function showTypePeek(chip) {
    hideTypePeek();
    const type = chip.dataset.qtype;
    if (!TYPES[type]) return;
    const el = document.createElement('div');
    el.id = 'type-peek';
    el.className = 'type-peek';
    el.setAttribute('role', 'tooltip');
    el.innerHTML = typePeekHtml(type);
    document.body.appendChild(el);
    const r = chip.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    const top = r.top - h - 10 >= 8 ? r.top - h - 10 : Math.min(window.innerHeight - h - 8, r.bottom + 10);
    el.style.left = left + 'px';
    el.style.top = top + 'px';
}
document.addEventListener('mouseover', e => {
    const chip = e.target.closest && e.target.closest('.add-q-types .type-chip[data-qtype], .type-switch .type-chip[data-qtype]');
    if (!chip) return;
    if (chip.title) { chip.dataset.title = chip.title; chip.removeAttribute('title'); }   // Pas de double infobulle
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => { if (chip.isConnected && chip.matches(':hover')) showTypePeek(chip); }, 220);
});
document.addEventListener('mouseout', e => {
    const chip = e.target.closest && e.target.closest('.type-chip[data-qtype]');
    if (chip && !(e.relatedTarget && chip.contains(e.relatedTarget))) hideTypePeek();
});
document.addEventListener('click', hideTypePeek, true);
window.addEventListener('scroll', () => { const el = document.getElementById('type-peek'); if (el) el.remove(); }, true);

// =====================================================================
// STATISTIQUES DES QUESTIONS (parties jouées sur cet ordinateur) : réussite affichée sur chaque question
// =====================================================================
function editorQuestionStat(q) {
    let store = null;
    try { store = JSON.parse(localStorage.getItem('qpa_qstats')); } catch (e) { store = null; }
    const quiz = store && store.quizzes && store.quizzes[state.quiz.meta.title || 'Quiz sans titre'];
    const e = quiz && quiz.q[QF.statKey(q.q)];
    if (!e || !e.asked) return null;
    const rate = e.mode === 'all' ? (e.n ? e.ok / e.n : null) : e.found / e.asked;
    return rate == null ? null : { rate, asked: e.asked, mode: e.mode };
}
// Ajuster les difficultés d'après les parties jouées : 70 % de réussite et plus = facile, moins de 35 % = difficile.
// Seulement les questions posées au moins CALIBRATE_MIN_ASKED fois, sans points libres.
const CALIBRATE_MIN_ASKED = 3;
function difficultyFromRate(rate) { return rate >= 0.7 ? 1 : rate >= 0.35 ? 2 : 3; }
function calibrationChanges() {
    const out = [];
    let measured = 0;
    QF.forEachQuestion(state.quiz, (q, round) => {
        const st = editorQuestionStat(q);
        if (!st || st.asked < CALIBRATE_MIN_ASKED || q.points != null) return;
        measured++;
        const d = difficultyFromRate(st.rate);
        if (d !== q.difficulty) out.push({ q, round, from: q.difficulty, to: d, rate: st.rate, asked: st.asked });
    });
    return { changes: out, measured };
}
function showCalibration() {
    const { changes, measured } = calibrationChanges();
    if (!changes.length) {
        showToast(measured ? `Les difficultés correspondent déjà aux parties jouées (${measured} question${measured > 1 ? 's' : ''} mesurée${measured > 1 ? 's' : ''}).`
            : `Pas encore assez de parties : il faut des questions posées au moins ${CALIBRATE_MIN_ASKED} fois sur cet ordinateur.`);
        return;
    }
    const L = QF.DIFFICULTY_LABELS;
    openModal(`
        <h2>Ajuster les difficultés</h2>
        <p class="hint">D'après les parties jouées sur cet ordinateur : 70 % de réussite et plus = facile (10 points), de 35 à 70 % = moyenne (20), moins de 35 % = difficile (30). Seules les questions posées au moins ${CALIBRATE_MIN_ASKED} fois et sans points libres sont prises en compte.</p>
        <ul class="calib-list">${changes.map((c, i) => `
            <li><label class="check"><input type="checkbox" data-calib="${i}" checked>
                <span class="calib-q">${esc(QF.plainText(c.q.q)).slice(0, 110) || 'Question sans texte'}</span>
                <span class="calib-move">${Math.round(c.rate * 100)} % · ${L[c.from]} → <b>${L[c.to]}</b></span></label></li>`).join('')}</ul>
        <div class="modal-actions">
            <button class="btn btn-ghost" data-act="modal-close">Annuler</button>
            <button class="btn btn-primary" data-act="calib-apply">Appliquer</button>
        </div>`, { wide: true });
    showCalibration.changes = changes;
}
ACTIONS['calibrate'] = () => showCalibration();
ACTIONS['calib-apply'] = () => {
    const changes = showCalibration.changes || [];
    const picked = [...document.querySelectorAll('[data-calib]')].filter(b => b.checked).map(b => changes[Number(b.dataset.calib)]).filter(Boolean);
    closeModal();
    if (!picked.length) return;
    undoNewStep = true;
    picked.forEach(c => { c.q.difficulty = c.to; });
    touch();
    renderAll();
    toastAction(`${picked.length} difficulté${picked.length > 1 ? 's' : ''} ajustée${picked.length > 1 ? 's' : ''}.`, 'Annuler', undo);
};

// Part réelle de chaque manche d'après les parties jouées : points gagnés en moyenne par une équipe.
// Buzzer : une seule équipe marque, donc réussite × points / nombre d'équipes ; téléphone : réussite × points.
// Renvoie { id: part en % } pour les manches qui ont des statistiques, ou null s'il n'y en a aucune.
function realRoundShares(quiz, plan, nTeams) {
    const exp = {};
    quiz.rounds.forEach((r, i) => {
        const row = plan.rows[i];
        const qs = QF.roundQuestions(r);
        if (!row || !row.max || !qs.length) return;
        const vals = [];
        qs.forEach(q => {
            const st = editorQuestionStat(q);
            if (!st) return;
            const P = QF.scaledPoints(QF.questionPoints(q), row.coef);
            const buzz = st.mode === 'buzz' && !r.themes;
            vals.push(st.rate * P / (buzz ? Math.max(1, nTeams) : 1));
        });
        if (!vals.length) return;
        const avgBase = qs.reduce((t, q) => t + QF.questionPoints(q), 0) / qs.length;
        const played = row.max / avgBase;
        exp[r.id] = vals.reduce((a, b) => a + b, 0) / vals.length * played;
    });
    const tot = Object.values(exp).reduce((a, b) => a + b, 0);
    if (!tot) return null;
    const out = {};
    Object.keys(exp).forEach(id => { out[id] = exp[id] / tot * 100; });
    return out;
}

const cardHeadInnerStatsBase = cardHeadInner;
window.cardHeadInner = function (q, i, round) {
    const html = cardHeadInnerStatsBase(q, i, round);
    const st = editorQuestionStat(q);
    if (!st) return html;
    const pct = Math.round(st.rate * 100);
    const cls = st.rate >= 0.9 ? ' qs-easy' : st.rate <= 0.15 ? ' qs-hard' : '';
    const tip = `${st.mode === 'all' ? 'Bonnes réponses' : 'Trouvée'} : ${pct} % (posée ${st.asked} fois sur cet ordinateur)${st.rate >= 0.9 ? ' : peut-être trop facile' : st.rate <= 0.15 ? ' : peut-être trop dure' : ''}`;
    return html.replace('<span class="q-badges">', `<span class="q-badges"><span class="badge badge-stat${cls}" title="${esc(tip)}">✓ ${pct} %</span>`);
};

// =====================================================================
// FUSION DE QUIZ ET PACKS (plusieurs .quiz.zip dans un seul zip)
// =====================================================================
// Lit des fichiers choisis : quiz ou packs → [{ quiz, images, name }]
async function readQuizFiles(files) {
    const out = [], failed = [];
    for (const f of files) {
        const bytes = new Uint8Array(await f.arrayBuffer());
        let pack = null;
        try { pack = QF.readQuizPack(bytes); } catch (e) { failed.push(f.name); continue; }
        for (const it of pack || [{ name: f.name, bytes }]) {
            try { const r = await QF.readQuizZip(it.bytes); out.push(Object.assign(r, { name: it.name })); }
            catch (e) { failed.push(it.name); }
        }
    }
    if (failed.length) showToast('Ignoré (pas un quiz) : ' + failed.join(', '), 'error');
    return out;
}

// « Fusionner des quiz » : les manches des quiz choisis s'ajoutent à la suite du quiz ouvert
function pickMergeFiles() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.zip,application/zip';
    input.multiple = true;
    input.addEventListener('change', () => { const f = [...input.files]; if (f.length) mergeQuizFiles(f); });
    input.click();
}
async function mergeQuizFiles(files) {
    const list = await readQuizFiles(files);
    if (!list.length) return;
    mergeIntoCurrent(list);
}
function mergeIntoCurrent(list) {
    const hasCurrent = !isEmptyQuiz();
    const cur = { quiz: state.quiz, images: new Map([...state.images].map(([p, im]) => [p, im.blob])) };
    const merged = QF.mergeQuizzes(hasCurrent ? [cur].concat(list) : list,
        hasCurrent ? { title: state.quiz.meta.title || '', keepDescription: true } : {});
    if (hasCurrent && !state.quiz.meta.title) merged.quiz.meta.title = list.map(x => x.quiz.meta.title).filter(Boolean).join(' + ');
    QF.forEachQuestion(merged.quiz, q => { if ('phoneImg' in q) q.phoneImg = null; });
    const before = hasCurrent ? state.quiz.rounds.length : 0;
    state.dirty = true;
    loadQuiz(merged.quiz, merged.images);
    showToast(`${plural(merged.quiz.rounds.length - before, 'manche')} ajoutée${merged.quiz.rounds.length - before > 1 ? 's' : ''} : ${plural(QF.countQuestions(merged.quiz), 'question')} au total.`, 'ok');
}

// Ouvrir un pack dans l'éditeur : choisir le quiz à ouvrir, ou tout fusionner
const openZipFileBase = openZipFile;
window.openZipFile = async function (file) {
    let pack = null;
    try { pack = QF.readQuizPack(new Uint8Array(await file.arrayBuffer())); } catch (e) { }
    if (!pack) return openZipFileBase(file);
    const list = [];
    for (const it of pack) { try { list.push(Object.assign(await QF.readQuizZip(it.bytes), { name: it.name, bytes: it.bytes })); } catch (e) { } }
    if (!list.length) { showToast('Ce pack ne contient aucun quiz lisible.', 'error'); return; }
    openModal(`
        <h2>Pack de ${list.length} quiz</h2>
        <p class="hint">« ${esc(file.name)} » contient plusieurs quiz : ouvrez-en un, ou réunissez-les en un seul quiz (les manches à la suite).</p>
        <ul class="pack-list">${list.map((x, i) => `<li><span><b>${esc(x.quiz.meta.title || x.name)}</b><small>${plural(x.quiz.rounds.length, 'manche')} · ${plural(QF.countQuestions(x.quiz), 'question')}</small></span>
            <button type="button" class="btn btn-secondary btn-xs" data-pack-open="${i}">Ouvrir</button></li>`).join('')}</ul>
        <div class="modal-actions">
            <button type="button" class="btn btn-ghost" data-act="modal-close">Annuler</button>
            ${!isEmptyQuiz() ? '<button type="button" class="btn btn-secondary" data-pack-add>Ajouter tout au quiz ouvert</button>' : ''}
            <button type="button" class="btn btn-primary" data-pack-all>Tout réunir dans un nouveau quiz</button>
        </div>`, { wide: true });
    const root = $('#modal-root');
    root.querySelectorAll('[data-pack-open]').forEach(b => b.addEventListener('click', () => {
        const x = list[Number(b.dataset.packOpen)];
        closeModal();
        openZipFileBase(new File([x.bytes], x.name, { type: 'application/zip' }));
    }));
    const all = root.querySelector('[data-pack-all]');
    all.addEventListener('click', async () => {
        closeModal();
        if (!(await confirmReplace('Le quiz réuni'))) return;
        const merged = QF.mergeQuizzes(list);
        QF.forEachQuestion(merged.quiz, q => { if ('phoneImg' in q) q.phoneImg = null; });
        state.dirty = true;
        loadQuiz(merged.quiz, merged.images);
        showToast(`Quiz réuni : ${plural(merged.quiz.rounds.length, 'manche')}, ${plural(QF.countQuestions(merged.quiz), 'question')}.`, 'ok');
    });
    const add = root.querySelector('[data-pack-add]');
    if (add) add.addEventListener('click', () => { closeModal(); mergeIntoCurrent(list); });
};

// Menu « Plus » : fusionner
(function () {
    const menu = document.getElementById('ed-more');
    if (!menu) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ed-more-item';
    b.id = 'btn-merge';
    b.textContent = 'Fusionner des quiz (.zip, packs)…';
    b.title = 'Ajouter à la suite les manches d\'autres quiz';
    b.addEventListener('click', () => { menu.hidden = true; pickMergeFiles(); });
    const ref = document.getElementById('btn-templates');
    if (ref && ref.nextSibling) menu.insertBefore(b, ref.nextSibling); else menu.appendChild(b);
})();
