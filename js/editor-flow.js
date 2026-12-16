// js/editor-flow.js : créer un quiz plus vite
// - mode tableau : une ligne par question, Tab d'une case à l'autre, Entrée pour la suivante ;
//   la dernière ligne, vide, crée la question dès qu'on y tape ;
// - collage « Q : … / R : … » (texte d'un document) en plus des lignes « question ; réponse » ;
// - types de manche les plus utilisés en premier, les autres sur demande ;
// - modèles avec durée, barème et réglages déjà posés ;
// - aperçu à côté de la saisie sur un écran moyen ;
// - une nouvelle question reprend la difficulté et les mots-clés de la précédente, la précédente se replie.
// Chargé après editor.js, editor-tools.js et editor-sky.js.

// =====================================================================
// MODE TABLEAU
// =====================================================================
const TABLE_KEY = 'qpa_ed_table';
function tableMode() { try { return localStorage.getItem(TABLE_KEY) === '1'; } catch (e) { return false; } }
function setTableMode(on) { try { localStorage.setItem(TABLE_KEY, on ? '1' : '0'); } catch (e) { /* stockage plein */ } }

// Case « Réponse » selon le type de la question
function qtAnswerHtml(q, type) {
    const T = TYPES[type];
    if (T.hasAnswerText) {
        return `<input class="input qt-a" ${bind('question', q.id, 'a')} value="${valueAttr(q.a)}" placeholder="Réponse" maxlength="300" aria-label="Réponse">`;
    }
    if ((type === 'qcm' || type === 'intrus') && q.choices && q.choices.length <= 4) {
        const good = type === 'intrus' ? "L'intrus" : 'Bonne réponse';
        return `<div class="qt-choices">${q.choices.map((c, i) => `<input class="input qt-choice${c.correct ? ' ok' : ''}" ${bind('question', q.id, `choices.${i}.text`)} value="${valueAttr(c.text)}" placeholder="${c.correct ? good : 'Autre proposition'}" maxlength="200" aria-label="${c.correct ? good : 'Proposition ' + (i + 1)}" title="${c.correct ? good : 'Autre proposition'} (la bonne réponse se change dans la fiche)">`).join('')}</div>`;
    }
    if (type === 'truefalse') {
        return `<select class="input qt-tf" ${bind('question', q.id, 'answer', 'boolstr')} aria-label="Réponse">
            <option value="true" ${q.answer ? 'selected' : ''}>Vrai</option><option value="false" ${q.answer ? '' : 'selected'}>Faux</option></select>`;
    }
    if (type === 'estimate' || type === 'timeline') {
        return `<div class="qt-num-ans">
            <input class="input qt-value" inputmode="decimal" ${bind('question', q.id, 'value', 'numnull')} value="${q.value == null ? '' : q.value}" placeholder="${type === 'timeline' ? 'Année' : 'Valeur exacte'}" aria-label="${type === 'timeline' ? 'Année' : 'Valeur exacte'}">
            ${type === 'estimate' ? `<input class="input qt-unit" ${bind('question', q.id, 'unit')} value="${valueAttr(q.unit)}" placeholder="Unité" maxlength="30" aria-label="Unité">` : ''}</div>`;
    }
    const ans = QF.plainText(QF.answerText(q, type) || '');
    return `<button type="button" class="qt-more" data-act="qt-open" data-id="${q.id}" title="Ce type se remplit dans la fiche (image, carte, éléments…)">${ans ? esc(ans) + ' · ' : ''}<u>compléter dans la fiche</u></button>`;
}

function qtStateHtml(q, round) {
    if (isBlankQuestion(q)) return '<span class="qt-dot todo" title="À compléter">✎</span>';
    const list = questionIssues(q, round);
    const err = list.filter(i => i.level === 'error');
    if (err.length) return `<span class="qt-dot error" title="${esc(err.map(i => i.msg).join('\n'))}">${err.length}</span>`;
    const warn = list.filter(i => i.level === 'warning');
    if (warn.length) return `<span class="qt-dot warning" title="${esc(warn.map(i => i.msg).join('\n'))}">${warn.length}</span>`;
    return '<span class="qt-dot ok" title="Complète">✓</span>';
}

function qtRowHtml(q, i, round) {
    const type = QF.questionType(q, round);
    const chip = round.type === 'mixed' ? `<span class="type-chip type-${type}">${TYPES[type].short}</span>` : '';
    return `
        <div class="qt-row" id="qtr-${q.id}" data-qid="${q.id}">
            <span class="qt-n">${i + 1}${chip}</span>
            <textarea class="input qt-q" rows="1" ${bind('question', q.id, 'q')} placeholder="${type === 'truefalse' ? 'Affirmation' : 'Question'}" maxlength="1000" aria-label="Question ${i + 1}">${esc(q.q)}</textarea>
            <div class="qt-ans">${qtAnswerHtml(q, type)}</div>
            <select class="input qt-diff d${q.difficulty}" ${bind('question', q.id, 'difficulty', 'int')} aria-label="Difficulté" title="Difficulté${q.points != null ? ' (points libres dans la fiche)' : ''}">
                ${[1, 2, 3].map(d => `<option value="${d}" ${q.difficulty === d ? 'selected' : ''}>${QF.DIFFICULTY_LABELS[d]}</option>`).join('')}
            </select>
            <span class="qt-state">${qtStateHtml(q, round)}</span>
            <span class="qt-tools">
                <button class="icon-btn" data-act="qt-open" data-id="${q.id}" title="Ouvrir la fiche complète (image, anecdote, notes…)">${ICON.layout}</button>
                <button class="icon-btn danger" data-act="q-del" data-id="${q.id}" title="Supprimer (annulable)">${ICON.trash}</button>
            </span>
        </div>`;
}

function qtNewRowHtml(roundId, themeId) {
    return `
        <div class="qt-row qt-new">
            <span class="qt-n">+</span>
            <textarea class="input qt-q qt-new-q" rows="1" data-round="${roundId}" data-theme="${themeId || ''}" placeholder="Nouvelle question : tapez ici, Entrée pour la suivante" aria-label="Nouvelle question"></textarea>
            <span class="qt-new-hint muted">La réponse et la difficulté s'ajoutent sur la ligne créée.</span>
        </div>`;
}

const QT_HEAD = `<div class="qt-row qt-head" aria-hidden="true"><span>N°</span><span>Question</span><span>Réponse</span><span>Difficulté</span><span></span><span></span></div>`;

// Les cartes deviennent des lignes en mode tableau
const questionCardHtmlFlowBase = questionCardHtml;
window.questionCardHtml = function (q, i, round) {
    return tableMode() ? qtRowHtml(q, i, round) : questionCardHtmlFlowBase(q, i, round);
};

// Bascule Fiches / Tableau dans l'en-tête de la liste, et liste en tableau
const roundViewHtmlFlowBase = roundViewHtml;
window.roundViewHtml = function (round) {
    let html = roundViewHtmlFlowBase(round);
    const on = tableMode();
    const toggle = `<span class="seg seg-sm qt-toggle" role="group" aria-label="Affichage des questions">
        <button type="button" class="seg-btn ${on ? '' : 'on'}" data-act="qt-mode" data-mode="cards" title="Une fiche par question, avec tous les champs">Fiches</button>
        <button type="button" class="seg-btn ${on ? 'on' : ''}" data-act="qt-mode" data-mode="table" title="Une ligne par question : saisie à la chaîne">Tableau</button></span>`;
    html = html.replace('<button class="btn btn-ghost btn-xs" data-act="library"', toggle + '<button class="btn btn-ghost btn-xs" data-act="library"');
    // Aperçu à côté (écran moyen) : bouton dans le fil d'Ariane
    const live = document.body.classList.contains('live-on');
    html = html.replace('<span class="spacer"></span>', `<span class="spacer"></span><button type="button" class="btn btn-ghost btn-xs live-toggle${live ? ' on' : ''}" data-act="live-toggle" aria-pressed="${live}" title="Afficher l'aperçu de la question à côté de la saisie">${ICON.eye} Aperçu à côté</button>`);
    if (on) {
        html = html.replace(/<div class="q-list">/g, `<div class="q-list qt-list">${QT_HEAD}`)
            .replace(/<p class="empty">Aucune question pour l'instant\.<\/p>/, '')
            .replace(/<button class="btn btn-ghost btn-xs" data-act="expand-all"[^>]*>[^<]*<\/button>/, '')
            .replace(/<button class="btn btn-ghost btn-xs" data-act="collapse-all"[^>]*>[^<]*<\/button>/, '');
    }
    return html;
};

// Après le rendu : ligne vide en bas de chaque liste, hauteur des cases de question
const renderMainFlowBase = renderMain;
window.renderMain = function () {
    renderMainFlowBase();
    if (!tableMode()) return;
    const round = findRound(state.view);
    if (!round) return;
    document.querySelectorAll('#main .qt-list').forEach(list => {
        const block = list.closest('.theme-block');
        list.insertAdjacentHTML('beforeend', qtNewRowHtml(round.id, block ? block.id.replace(/^theme-/, '') : ''));
    });
    document.querySelectorAll('#main .qt-q').forEach(autoGrow);
};

function autoGrow(ta) {
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight + 2, 240) + 'px';
}

ACTIONS['qt-mode'] = el => {
    const on = el.dataset.mode === 'table';
    if (on === tableMode()) return;
    setTableMode(on);
    renderMain();
};
// Ouvrir une ligne en fiche complète
ACTIONS['qt-open'] = el => {
    const id = el.dataset.id;
    setTableMode(false);
    state.open.add(id);
    renderMain();
    const card = document.getElementById('card-' + id);
    if (card) {
        card.scrollIntoView({ block: 'center' });
        const input = card.querySelector('.q-input');
        if (input) input.focus({ preventScroll: true });
    }
};

// Une case modifiée : on ne redessine que l'état de la ligne (le curseur reste où il est)
const afterChangeFlowBase = afterChange;
window.afterChange = function (el, final) {
    const row = el.closest && el.closest('.qt-row');
    if (!row || !row.dataset.qid) return afterChangeFlowBase(el, final);
    const f = findQuestion(row.dataset.qid);
    if (!f) return;
    const st = row.querySelector('.qt-state');
    if (st) st.innerHTML = qtStateHtml(f.q, f.round);
    if (el.classList.contains('qt-diff')) el.className = `input qt-diff d${f.q.difficulty}`;
    renderSidebar();
};

// Taper dans la ligne vide crée la question
function createQuestionFromRow(ta) {
    const round = findRound(ta.dataset.round);
    if (!round) return;
    const theme = ta.dataset.theme ? findTheme(ta.dataset.theme) : null;
    const list = theme ? theme.theme.questions : round.questions;
    const prev = list[list.length - 1];
    const q = round.type === 'mixed' ? QF.newQuestion(prev && prev.type ? prev.type : 'buzzer', true) : QF.newQuestion(round.type);
    inheritFromPrevious(q, prev);
    q.q = ta.value;
    list.push(q);
    touch();
    renderMain();
    const fresh = document.querySelector(`#qtr-${q.id} .qt-q`);
    if (fresh) {
        fresh.focus();
        fresh.setSelectionRange(fresh.value.length, fresh.value.length);
    }
}

document.addEventListener('input', e => {
    const el = e.target;
    if (!el.classList) return;
    if (el.classList.contains('qt-new-q')) { if (el.value.trim()) createQuestionFromRow(el); return; }
    if (el.classList.contains('qt-q')) autoGrow(el);
});

// Entrée : même colonne, ligne suivante (Maj + Entrée : retour à la ligne dans la question)
document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const el = e.target;
    const row = el.closest && el.closest('.qt-row');
    if (!row || el.tagName === 'BUTTON') return;
    e.preventDefault();
    if (el.tagName !== 'SELECT') el.dispatchEvent(new Event('change', { bubbles: true }));
    const col = [...row.querySelectorAll('input, textarea, select')].indexOf(el);
    const rows = [...row.parentElement.querySelectorAll('.qt-row:not(.qt-head)')];
    const next = rows[rows.indexOf(row) + 1];
    if (!next) return;
    const fields = [...next.querySelectorAll('input, textarea, select')];
    const target = fields[Math.min(Math.max(col, 0), fields.length - 1)] || fields[0];
    if (target) { target.focus(); if (target.select && target.tagName !== 'SELECT') target.select(); }
});

// Aperçu à droite : la ligne en cours de saisie
document.addEventListener('focusin', e => {
    const row = e.target.closest && e.target.closest('.qt-row');
    if (row && row.dataset.qid && row.dataset.qid !== liveQid) { liveQid = row.dataset.qid; scheduleLivePreview(); }
});

// Ctrl + Entrée en mode tableau : aller à la ligne vide
const addQuestionHereFlowBase = addQuestionHere;
window.addQuestionHere = function () {
    if (!tableMode() || !findRound(state.view)) return addQuestionHereFlowBase();
    const row = document.activeElement && document.activeElement.closest && document.activeElement.closest('.qt-list');
    const ghost = (row || document).querySelector('.qt-new-q');
    if (ghost) { ghost.focus(); ghost.scrollIntoView({ block: 'center' }); }
};

// =====================================================================
// SAISIE À LA CHAÎNE EN FICHES : la nouvelle question reprend la précédente
// =====================================================================
function inheritFromPrevious(q, prev) {
    if (!prev) return;
    q.difficulty = prev.difficulty;
    if (prev.tags && prev.tags.length) q.tags = prev.tags.slice();
}

const addQuestionFlowBase = ACTIONS['add-question'];
ACTIONS['add-question'] = el => {
    const round = findRound(el.dataset.id);
    const list = round && (el.dataset.theme ? findTheme(el.dataset.theme).theme.questions : round.questions);
    const prev = list && list[list.length - 1];
    // La précédente, déjà remplie et sans erreur, se replie : la liste reste lisible
    if (prev && !isBlankQuestion(prev) && !questionIssues(prev, round).some(i => i.level === 'error')) state.open.delete(prev.id);
    addQuestionFlowBase(el);
    const now = list && list[list.length - 1];
    // Mode tableau : le curseur va dans la ligne créée
    if (now && now !== prev && tableMode()) {
        const ta = document.querySelector(`#qtr-${now.id} .qt-q`);
        if (ta) { ta.focus({ preventScroll: true }); ta.scrollIntoView({ block: 'center' }); }
    }
    if (now && now !== prev && prev && prev.tags && prev.tags.length && !(now.tags && now.tags.length)) {
        now.tags = prev.tags.slice();
        refreshCardHead(now.id);
        const tagInput = document.querySelector(`#card-${now.id} [data-path="tags"]`);
        if (tagInput) tagInput.value = now.tags.join(', ');
    }
};

// =====================================================================
// COLLAGE « Q : … / R : … » (questions écrites dans un document)
// =====================================================================
// Q : / Question : → nouvelle question ; R : / Réponse : → réponse ; A) B) C) D) ou « - » → propositions ;
// Anecdote : / Info : → anecdote ; Difficulté : 1-3. Une ligne sans préfixe prolonge la ligne précédente.
const QR_LINE = /^\s*(q|question|r|rep|réponse|reponse|a|b|c|d|anecdote|info|infos|explication|difficulté|difficulte|niveau|thème|theme)\s*[:.)]\s*(.*)$/i;
function looksLikeQr(text) {
    const lines = String(text || '').split(/\r?\n/).filter(l => l.trim());
    const q = lines.filter(l => /^\s*(q|question)\s*[:.)]/i.test(l)).length;
    return q >= 1 && lines.some(l => /^\s*(r|rep|réponse|reponse)\s*[:.)]/i.test(l));
}
function parseQr(text) {
    const out = [];
    let cur = null, last = null;
    String(text || '').split(/\r?\n/).forEach(line => {
        if (!line.trim()) return;
        const m = QR_LINE.exec(line);
        const dash = /^\s*[-•*]\s+(.*)$/.exec(line);
        if (m) {
            const k = fold(m[1]).toLowerCase();
            const v = m[2].trim();
            if (k === 'q' || k === 'question') { cur = { q: v, a: '', choices: [], d: '', diff: '', theme: cur ? cur.theme : '' }; out.push(cur); last = 'q'; return; }
            if (!cur) return;
            if (k === 'r' || k === 'rep' || k === 'reponse') { cur.a = v; last = 'a'; }
            else if (['a', 'b', 'c', 'd'].includes(k)) { cur.choices.push(v); last = 'c'; }
            else if (k === 'difficulte' || k === 'niveau') { cur.diff = v; last = null; }
            else if (k === 'theme') { cur.theme = v; last = null; }
            else { cur.d = v; last = 'd'; }
        } else if (dash && cur) { cur.choices.push(dash[1].trim()); last = 'c'; }
        else if (cur && last) {
            const t = line.trim();
            if (last === 'q') cur.q += '\n' + t;
            else if (last === 'a') cur.a += ' ' + t;
            else if (last === 'd') cur.d += ' ' + t;
            else if (last === 'c' && cur.choices.length) cur.choices[cur.choices.length - 1] += ' ' + t;
        }
    });
    return out.filter(x => x.q.trim());
}
// Les questions « Q/R » passent par l'import du tableur (mêmes règles par type) : une ligne avec titres de colonnes
function qrToRows(items) {
    const esc2 = s => '"' + String(s || '').replace(/"/g, '""') + '"';
    const head = ['question', 'réponse', 'anecdote', 'difficulté', 'thème', 'choix', 'choix', 'choix', 'choix'].join('\t');
    return [head].concat(items.map(it => {
        // « R : B » avec des propositions A) B)… : la lettre désigne la bonne
        const letter = /^[A-D]$/i.test(it.a.trim()) && it.choices.length >= 2;
        let answer = it.a, others = it.choices;
        if (!letter && it.choices.length && it.a) others = it.choices.filter(c => fold(c).trim() !== fold(it.a).trim());
        return [it.q, answer, it.d, it.diff, it.theme, ...others.slice(0, 4)].map(esc2).join('\t');
    })).join('\n');
}

const importRowsFlowBase = importRows;
window.importRows = function (text, roundId) {
    if (looksLikeQr(text)) text = qrToRows(parseQr(text));
    return importRowsFlowBase(text, roundId);
};

const showCsvImportFlowBase = showCsvImport;
window.showCsvImport = function () {
    showCsvImportFlowBase();
    const help = document.querySelector('#modal-root .modal p.muted');
    if (help) help.insertAdjacentHTML('afterend', '<p class="hint">Questions écrites dans un document : collez-les telles quelles avec <code>Q :</code> et <code>R :</code> au début des lignes (propositions <code>A)</code> <code>B)</code>… ou <code>- </code>, <code>Anecdote :</code>, <code>Difficulté : 2</code>).</p>');
    const ta = document.getElementById('csv-text');
    const count = document.getElementById('csv-count');
    if (!ta || !count) return;
    ta.addEventListener('input', () => {
        if (!looksLikeQr(ta.value)) return;
        const n = parseQr(ta.value).length;
        count.textContent = n ? `${plural(n, 'question')} (format Q / R)` : '';
    });
};
ACTIONS['csv'] = () => showCsvImport();

// =====================================================================
// CHOIX DU TYPE DE MANCHE : les plus utilisés d'abord
// =====================================================================
const COMMON_TYPES = ['buzzer', 'carte', 'qcm', 'truefalse', 'estimate', 'reveal'];
const ALL_TYPES_KEY = 'qpa_ed_alltypes';
function allTypesShown() { try { return localStorage.getItem(ALL_TYPES_KEY) === '1'; } catch (e) { return false; } }

const showTypePickerFlowBase = window.showTypePicker;
window.showTypePicker = function () {
    showTypePickerFlowBase();
    const modal = document.querySelector('#modal-root .modal.type-picker');
    const list = modal && modal.querySelector('.tp-list');
    if (!list) return;
    const card = k => {
        const src = list.querySelector(`.type-card[data-type="${k}"]`);
        return src ? src.outerHTML : '';
    };
    const shown = allTypesShown();
    const common = COMMON_TYPES.map(card).join('');
    const families = [...list.children];
    const wrap = document.createElement('div');
    wrap.className = 'tp-all';
    families.forEach(f => wrap.appendChild(f));
    wrap.hidden = !shown;
    list.innerHTML = `
        <section class="tp-common">
            <h3>Les plus utilisés <small>Un bon début pour une soirée</small></h3>
            <div class="type-grid">${common}</div>
        </section>
        <button type="button" class="btn btn-ghost btn-sm tp-more" data-act="tp-all" aria-expanded="${shown}">${shown ? 'Masquer les autres types' : `Voir les ${QF.TYPE_KEYS.length} types (ciel, image, frise, classer…)`}</button>`;
    list.appendChild(wrap);
};
ACTIONS['tp-all'] = el => {
    const wrap = document.querySelector('#modal-root .tp-all');
    if (!wrap) return;
    wrap.hidden = !wrap.hidden;
    try { localStorage.setItem(ALL_TYPES_KEY, wrap.hidden ? '0' : '1'); } catch (e) { /* stockage plein */ }
    el.setAttribute('aria-expanded', String(!wrap.hidden));
    el.textContent = wrap.hidden ? `Voir les ${QF.TYPE_KEYS.length} types (ciel, image, frise, classer…)` : 'Masquer les autres types';
    if (!wrap.hidden) wrap.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
};

// =====================================================================
// MODÈLES PRÊTS À REMPLIR : durée, barème et réglages déjà posés
// =====================================================================
// Manche : [type, titre, introduction, poids (% en barème sur 1000), réglages]
QUIZ_TEMPLATES.unshift(
    {
        id: 'soiree1h', title: 'Soirée 1 h', desc: '5 manches, environ 40 questions, notée sur 1000 : échauffement, QCM, à la carte, estimation et finale au buzzer.',
        scoring: { mode: 'percent', total: 1000 },
        rounds: [
            ['buzzer', 'Échauffement', 'La première équipe qui buzze répond.', 15],
            ['qcm', 'QCM rapide', 'Tout le monde répond sur son téléphone : la rapidité rapporte un bonus.', 20],
            ['carte', 'À la carte', 'Chaque équipe choisit un thème à son tour.', 25],
            ['estimate', 'Estimation', 'Le plus proche de la bonne valeur gagne.', 15],
            ['buzzer', 'Finale', 'Dernière ligne droite : la première équipe qui buzze répond.', 25]
        ]
    },
    {
        id: 'scolaire', title: 'Scolaire 30 min', desc: "4 manches courtes, sans points négatifs ni course à la vitesse : tout le monde répond, puis un buzzer pour finir.",
        rounds: [
            ['truefalse', 'Vrai ou faux ?', 'Une affirmation : vrai ou faux ?', null, { speedBonus: false }],
            ['qcm', 'QCM', 'Quatre propositions, une seule bonne réponse.', null, { speedBonus: false }],
            ['image', 'Où est-ce ?', "Trouvez la bonne case sur l'image."],
            ['buzzer', 'Au buzzer', "La première équipe qui buzze répond. Une erreur ne coûte rien.", null, { negative: '0' }]
        ]
    },
    {
        id: 'nuit', title: 'Nuit des étoiles', desc: 'Pour une soirée d\'observation : carte du ciel, « quel astre ? », image qui se dévoile, vrai ou faux et buzzer.',
        rounds: [
            ['truefalse', 'Idées reçues', 'Vrai ou faux ? Méfiez-vous des évidences.'],
            ['skyid', 'Quel astre ?', 'Un astre est entouré sur le ciel : lequel est-ce ?'],
            ['sky', 'Sur la carte du ciel', "Placez l'astre demandé sur la carte."],
            ['reveal', 'Image mystère', "L'image devient nette petit à petit : buzzez dès que vous l'avez reconnue."],
            ['buzzer', 'Finale', 'La première équipe qui buzze répond.']
        ]
    }
);

const templateQuizFlowBase = templateQuiz;
window.templateQuiz = function (tpl) {
    const quiz = templateQuizFlowBase(tpl);
    if (tpl.scoring) quiz.scoring = Object.assign({}, quiz.scoring || {}, tpl.scoring);
    tpl.rounds.forEach((r, i) => {
        const round = quiz.rounds[i];
        if (!round) return;
        if (r[3] != null) round.weight = r[3];
        if (r[4]) Object.keys(r[4]).forEach(k => { if (k === 'negative' || k in round.settings) round.settings[k] = r[4][k]; });
    });
    return quiz;
};

// =====================================================================
// APERÇU À CÔTÉ DE LA SAISIE SUR UN ÉCRAN MOYEN (toujours affiché au-delà de 1500 px)
// =====================================================================
const LIVE_KEY = 'qpa_ed_live';
function applyLiveSide() {
    let on = false;
    try { on = localStorage.getItem(LIVE_KEY) === '1'; } catch (e) { /* rien */ }
    document.body.classList.toggle('live-on', on);
    document.querySelectorAll('.live-toggle').forEach(b => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
}
ACTIONS['live-toggle'] = () => {
    const on = !document.body.classList.contains('live-on');
    try { localStorage.setItem(LIVE_KEY, on ? '1' : '0'); } catch (e) { /* stockage plein */ }
    applyLiveSide();
    scheduleLivePreview();
};
applyLiveSide();
