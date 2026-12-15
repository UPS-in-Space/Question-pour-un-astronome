// js/quiz-library.js : bibliothèque de quiz de cet ordinateur (écran de jeu)
// ---------------------------------------------------------------------------
// - « Ouvrir des quiz » accepte plusieurs .zip à la fois, et des packs (un zip qui contient des .quiz.zip,
//   comme le dossier quizzes/ du serveur zippé). Chaque quiz est gardé dans le navigateur (IndexedDB) et
//   apparaît sur l'accueil, comme les quiz de l'association : un appui le charge.
// - Glisser des fichiers sur la page fait la même chose.
// - « Fusionner » : cocher plusieurs quiz → un seul quiz (manches à la suite), gardé lui aussi.
// - « Exporter en pack » : un seul fichier avec tous les quiz et l'index.json, à ouvrir sur un autre ordinateur
//   ou à décompresser dans le dossier quizzes/ du serveur.
// Rangement : base « qpa-game », magasin « files » : « libidx » (la liste) et « lib:<id> » (le zip de chaque quiz).
// ---------------------------------------------------------------------------
'use strict';

const LIB_MAX = 200;
let libIndex = [];          // [{ id, name, info, key, size, addedAt }]
let libMerge = null;        // null, ou Set des id cochés pour la fusion
let libReady = false;

async function libLoad() {
    try { libIndex = (await gameDbOp('readonly', s => s.get('libidx'))) || []; } catch (e) { libIndex = []; }
    libReady = true;
}
async function libSaveIndex() {
    try { await gameDbOp('readwrite', s => s.put(libIndex, 'libidx')); } catch (e) { }
}
async function libBytes(id) {
    const rec = await gameDbOp('readonly', s => s.get('lib:' + id));
    if (!rec || !rec.bytes) throw new Error('quiz introuvable dans la bibliothèque');
    return rec.bytes;
}

// Ajoute un quiz (zip) : remplace celui qui a le même titre et la même date de création
async function libAddQuiz(bytes, name) {
    const { quiz } = await QF_().readQuizZip(bytes);
    if (!quiz.rounds.length) throw new Error('aucune manche');
    const key = customQuizKey(quiz);
    const old = libIndex.find(x => x.key === key);
    const id = old ? old.id : QF_().uid('l');
    await gameDbOp('readwrite', s => s.put({ bytes }, 'lib:' + id));
    const entry = { id, name: name || 'quiz.zip', info: QF_().quizInfo(quiz, name), key, size: bytes.length, addedAt: Date.now() };
    if (old) Object.assign(old, entry);
    else libIndex.unshift(entry);
    if (libIndex.length > LIB_MAX) {
        const drop = libIndex.splice(LIB_MAX);
        for (const d of drop) { try { await gameDbOp('readwrite', s => s.delete('lib:' + d.id)); } catch (e) { } }
    }
    return entry;
}

// Fichiers choisis ou déposés : quiz et packs. Un seul quiz → il est aussi chargé (comme avant).
async function libAddFiles(files) {
    if (!libReady) await libLoad();
    const added = [], failed = [];
    let fromPack = false;
    for (const file of files) {
        let bytes;
        try { bytes = new Uint8Array(await file.arrayBuffer()); } catch (e) { failed.push(file.name); continue; }
        let pack = null;
        try { pack = QF_().readQuizPack(bytes); } catch (e) { failed.push(file.name + ' (' + (e.message || e) + ')'); continue; }
        const items = pack || [{ name: file.name, bytes }];
        if (pack) fromPack = true;
        for (const it of items) {
            try { added.push(await libAddQuiz(it.bytes, it.name)); }
            catch (e) { failed.push(it.name + ' (' + (e.message || e) + ')'); }
        }
    }
    await libSaveIndex();
    if (added.length === 1 && !fromPack) {
        await loadCustomQuizBytes(await libBytes(added[0].id), added[0].name);
    } else {
        if (currentScreen === 'home') showHome();
        if (added.length) showToast(`${added.length} quiz ajouté${added.length > 1 ? 's' : ''} à la bibliothèque de cet ordinateur`);
    }
    if (failed.length) uiAlert('Non ajouté' + (failed.length > 1 ? 's' : '') + ' :\n' + failed.join('\n'));
    return added;
}

async function libOpen(id) {
    const e = libIndex.find(x => x.id === id);
    if (!e) return;
    try { await loadCustomQuizBytes(await libBytes(id), e.name); }
    catch (err) { uiAlert('Impossible de charger ce quiz : ' + (err.message || err)); }
}

async function libRemove(id) {
    const e = libIndex.find(x => x.id === id);
    if (!e) return;
    if (!(await uiConfirm(`Retirer « ${e.info.title} » de la bibliothèque de cet ordinateur ?`, { ok: 'Retirer', danger: true }))) return;
    libIndex = libIndex.filter(x => x.id !== id);
    try { await gameDbOp('readwrite', s => s.delete('lib:' + id)); } catch (err) { }
    await libSaveIndex();
    if (libMerge) libMerge.delete(id);
    showHome();
}

async function libClear() {
    if (!libIndex.length) return;
    if (!(await uiConfirm(`Retirer les ${libIndex.length} quiz de la bibliothèque de cet ordinateur ? (Les fichiers .zip ne sont pas touchés.)`, { ok: 'Tout retirer', danger: true }))) return;
    for (const e of libIndex) { try { await gameDbOp('readwrite', s => s.delete('lib:' + e.id)); } catch (err) { } }
    libIndex = [];
    libMerge = null;
    await libSaveIndex();
    showHome();
}

function libPick() {
    let input = document.getElementById('lib-file-input');
    if (!input) {
        input = document.createElement('input');
        input.type = 'file';
        input.id = 'lib-file-input';
        input.accept = '.zip,application/zip';
        input.multiple = true;
        input.hidden = true;
        input.addEventListener('change', () => { const f = [...input.files]; input.value = ''; if (f.length) libAddFiles(f); });
        document.body.appendChild(input);
    }
    input.click();
}

// Fusion : cocher les quiz dans l'ordre voulu, puis « Jouer ensemble »
function libToggleMerge(on) {
    libMerge = on ? new Set() : null;
    libMergeOrder = [];
    showHome();
}
let libMergeOrder = [];
function libMergeCheck(id) {
    if (!libMerge) return;
    if (libMerge.has(id)) { libMerge.delete(id); libMergeOrder = libMergeOrder.filter(x => x !== id); }
    else { libMerge.add(id); libMergeOrder.push(id); }
    showHome();
}
async function libMergeRun() {
    const ids = libMergeOrder.filter(id => libIndex.some(e => e.id === id));
    if (ids.length < 2) { showToast('Cochez au moins deux quiz'); return; }
    showToast('Fusion en cours…');
    try {
        const list = [];
        for (const id of ids) list.push(await QF_().readQuizZip(await libBytes(id)));
        const merged = QF_().mergeQuizzes(list);
        const bytes = await QF_().writeQuizZip(merged.quiz, merged.images);
        const name = (merged.quiz.meta.title || 'quiz-fusionne').replace(/[^\w .+-]+/g, '-').slice(0, 60) + '.quiz.zip';
        await libAddQuiz(bytes, name);
        await libSaveIndex();
        libMerge = null;
        libMergeOrder = [];
        await loadCustomQuizBytes(bytes, name);
        showToast(`Quiz fusionné : ${merged.quiz.rounds.length} manches, ${QF_().countQuestions(merged.quiz)} questions`);
    } catch (e) {
        uiAlert('Fusion impossible : ' + (e.message || e));
    }
}

// Exporter toute la bibliothèque (ou les quiz cochés) en un seul fichier
async function libExportPack() {
    const ids = libMerge && libMerge.size ? libMergeOrder : libIndex.map(e => e.id);
    if (!ids.length) return;
    try {
        const list = [];
        for (const id of ids) {
            const e = libIndex.find(x => x.id === id);
            if (e) list.push({ name: e.name, bytes: await libBytes(id), info: e.info });
        }
        const bytes = QF_().writeQuizPack(list);
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
        a.download = `pack-${list.length}-quiz-${new Date().toISOString().slice(0, 10)}.zip`;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
        showToast(`Pack de ${list.length} quiz exporté`);
    } catch (e) {
        uiAlert('Export impossible : ' + (e.message || e));
    }
}

// Accueil : « Vos quiz », sous les quiz de l'association
function quizLibraryHtml() {
    if (!libIndex.length) return '';
    const loadedKey = customGame && customGame.source === 'file' ? customQuizKey(customGame.quiz) : null;
    const merging = !!libMerge;
    const cards = libIndex.map(e => {
        const i = e.info || {};
        const meta = [i.author, i.rounds ? i.rounds + ' manche' + (i.rounds > 1 ? 's' : '') : '', i.questions ? i.questions + ' question' + (i.questions > 1 ? 's' : '') : '', i.playMode === 'solo' ? 'Chacun pour soi' : ''].filter(Boolean);
        const n = merging ? libMergeOrder.indexOf(e.id) + 1 : 0;
        const act = merging ? `libMergeCheck('${e.id}')` : `libOpen('${e.id}')`;
        return `<div class="shared-quiz lib-quiz${e.key === loadedKey ? ' is-loaded' : ''}${n ? ' is-checked' : ''}">
            <button type="button" class="lib-main" onclick="${act}" ${merging ? `aria-pressed="${!!n}"` : ''}>
                ${merging ? `<span class="lib-check" aria-hidden="true">${n || ''}</span>` : ''}
                <strong>${escapeHtml(i.title || e.name)}</strong>
                <span>${meta.map(escapeHtml).join(' · ')}</span>
                ${e.key === loadedKey ? '<em class="lib-badge">Chargé</em>' : ''}
            </button>
            ${merging ? '' : `<button type="button" class="lib-del" onclick="libRemove('${e.id}')" title="Retirer de cet ordinateur" aria-label="Retirer ${escapeHtml(i.title || e.name)}">✕</button>`}
        </div>`;
    }).join('');
    const count = merging ? libMergeOrder.length : 0;
    const bar = merging
        ? `<div class="lib-bar"><span class="lib-hint">Touchez les quiz dans l'ordre où les jouer (${count} choisi${count > 1 ? 's' : ''})</span>
            <button type="button" class="btn btn-primary" onclick="libMergeRun()" ${count < 2 ? 'disabled' : ''}>Jouer ces ${count > 1 ? count + ' ' : ''}quiz ensemble</button>
            <button type="button" class="btn btn-ghost" onclick="libExportPack()" ${count ? '' : 'disabled'}>Exporter ces quiz en pack</button>
            <button type="button" class="btn btn-ghost" onclick="libToggleMerge(false)">Annuler</button></div>`
        : `<div class="lib-bar">
            <button type="button" class="btn btn-ghost" onclick="libPick()">+ Ajouter des quiz</button>
            ${libIndex.length > 1 ? '<button type="button" class="btn btn-ghost" onclick="libToggleMerge(true)">Fusionner / choisir…</button>' : ''}
            <button type="button" class="btn btn-ghost" onclick="libExportPack()" title="Un seul fichier avec tous ces quiz, à ouvrir sur un autre ordinateur ou à mettre sur le serveur">Exporter en pack</button>
            <button type="button" class="btn btn-ghost lib-clear" onclick="libClear()">Tout retirer</button></div>`;
    return `
        <div class="shared-quizzes lib-quizzes">
            <span class="eyebrow">Vos quiz, gardés sur cet ordinateur (${libIndex.length})</span>
            <div class="shared-list">${cards}</div>
            ${bar}
        </div>`;
}

// Glisser des fichiers sur l'accueil
document.addEventListener('dragover', e => {
    if (currentScreen !== 'home' || !e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault();
    document.body.classList.add('lib-dropping');
});
document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('lib-dropping'); });
document.addEventListener('drop', e => {
    document.body.classList.remove('lib-dropping');
    if (currentScreen !== 'home' || !e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault();
    const files = [...e.dataTransfer.files].filter(f => /\.zip$/i.test(f.name));
    if (files.length) libAddFiles(files);
    else showToast('Déposez des fichiers .zip (quiz ou pack de quiz)');
});

// « Ouvrir un quiz » de l'accueil : plusieurs fichiers et packs acceptés
(function () {
    const input = document.getElementById('quiz-file-input');
    if (input) input.multiple = true;
    window.onCustomQuizFile = async function (el) {
        const files = el.files ? [...el.files] : [];
        try { el.value = ''; } catch (e) { }
        if (files.length) await libAddFiles(files);
    };
})();

libLoad().then(() => { if (libIndex.length && currentScreen === 'home' && !practiceMode) showHome(); });
