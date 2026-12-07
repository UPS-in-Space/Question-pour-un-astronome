// js/question-stats.js : statistiques des questions, gardées sur cet ordinateur d'une soirée à l'autre
// ---------------------------------------------------------------------------
// À chaque réponse révélée, la question est comptée pour son quiz (titre du quiz) : combien de fois elle a été
// posée et combien elle a été trouvée. Questions au buzzer : « trouvée » si une équipe a donné la bonne réponse.
// Questions où tout le monde répond : part des équipes qui ont bon. Une question est reconnue à son texte
// (QuizFormat.statKey), si bien que l'éditeur, sur le même ordinateur, peut afficher sa réussite.
// Rien n'est envoyé nulle part. Entraînement et répétition automatique ne comptent pas.
// ---------------------------------------------------------------------------
'use strict';

const QSTATS_KEY = 'qpa_qstats';
const qsGame = { ref: null, given: {} };   // Ce qui a déjà été compté pour la partie en cours (une question révélée deux fois ne compte qu'une fois)

function qstatsAll() {
    const s = storageGet(QSTATS_KEY);
    return s && typeof s === 'object' && s.quizzes ? s : { v: 1, quizzes: {} };
}
function qstatsQuizTitle() { return customGame ? (customGame.quiz.meta.title || 'Quiz sans titre') : 'Quiz de base'; }

// Réussite d'une question : part des équipes qui ont bon (tout le monde répond) ou part des fois où elle a été trouvée (buzzer)
function qstatRate(e) {
    if (!e || !e.asked) return null;
    return e.mode === 'all' ? (e.n ? e.ok / e.n : null) : e.found / e.asked;
}

gameHooks.after('commitQuestionStats', function () {
    if (practiceMode || (typeof rehearsal !== 'undefined' && rehearsal) || currentPhase === 'tiebreak') return;
    const k = outcomeKey();
    const entry = k && gameStats.questions.find(e => e.key === k);
    if (!entry) return;
    const raw = currentPhase === 'sim' && sim ? sim.q.q : (currentQuestionObject() || {}).q;
    const sk = QuizFormat.statKey(raw);
    if (!sk) return;
    if (qsGame.ref !== gameStats) { qsGame.ref = gameStats; qsGame.given = {}; }
    const mode = currentPhase === 'sim' ? 'all' : 'buzz';
    const n = mode === 'all' ? teams.filter(t => inDuel(t.name)).length : 0;
    const add = { asked: 1, found: entry.ok > 0 ? 1 : 0, ok: entry.ok, ko: entry.ko, n };
    const store = qstatsAll();
    const title = qstatsQuizTitle();
    const quiz = store.quizzes[title] = store.quizzes[title] || { title, q: {} };
    quiz.at = Date.now();
    const e = quiz.q[sk] = quiz.q[sk] || { label: entry.label, mode, asked: 0, found: 0, ok: 0, ko: 0, n: 0 };
    const before = qsGame.given[k];
    if (before) Object.keys(add).forEach(f => { e[f] -= before[f]; });   // Réponse révélée de nouveau : on remplace
    Object.keys(add).forEach(f => { e[f] = Math.max(0, (e[f] || 0) + add[f]); });
    e.label = entry.label;
    e.mode = mode;
    const recap = Object.values(gameStats.recap).map(l => l.find(x => x.key === k)).find(Boolean);
    if (recap && recap.a) e.a = recap.a;
    qsGame.given[k] = add;
    storageSet(QSTATS_KEY, store);
});

function qstatVerdict(e) {
    const r = qstatRate(e);
    if (r == null) return '';
    if (r >= 0.9) return '<span class="qs-tag easy">Trop facile ?</span>';
    if (r <= 0.15) return '<span class="qs-tag hard">Trop dure ?</span>';
    return '';
}

function showQuestionStats(title) {
    const store = qstatsAll();
    const titles = Object.values(store.quizzes).sort((a, b) => (b.at || 0) - (a.at || 0)).map(q => q.title);
    const cur = title && store.quizzes[title] ? title : (store.quizzes[qstatsQuizTitle()] ? qstatsQuizTitle() : titles[0]);
    const quiz = cur ? store.quizzes[cur] : null;
    const rows = quiz ? Object.values(quiz.q).sort((a, b) => (qstatRate(a) ?? 2) - (qstatRate(b) ?? 2)) : [];
    const old = document.getElementById('qstats-overlay');
    if (old) old.remove();
    const box = document.createElement('div');
    box.className = 'gx-overlay';
    box.id = 'qstats-overlay';
    const pct = r => r == null ? '–' : Math.round(r * 100) + ' %';
    box.innerHTML = `
        <div class="gx-sheet qs-sheet">
            <div class="gx-head"><h2>Statistiques des questions</h2><button class="btn btn-ghost" data-qs="close">Fermer</button></div>
            ${titles.length ? `
            <p class="muted">Sur cet ordinateur, toutes parties confondues : la réussite de chaque question aide à repérer celles qui sont trop faciles ou trop dures. Les mêmes chiffres s'affichent dans l'éditeur, sur chaque question.</p>
            <div class="gx-row">
                <select class="field" data-qs="quiz" aria-label="Quiz">${titles.map(t => `<option${t === cur ? ' selected' : ''}>${escapeHtml(t)}</option>`).join('')}</select>
                <button class="btn btn-secondary" data-qs="csv">Exporter (CSV)</button>
                <button class="btn btn-ghost" data-qs="clear">Effacer ce quiz</button>
            </div>
            <table class="qs-table">
                <thead><tr><th>Question</th><th>Posée</th><th>Réussite</th><th></th></tr></thead>
                <tbody>${rows.map(e => {
                    const r = qstatRate(e);
                    return `<tr><td><span class="qs-q">${escapeHtml(e.label)}</span>${e.a ? `<small>${escapeHtml(e.a)}</small>` : ''}</td>
                        <td>${e.asked} fois</td>
                        <td><span class="qs-bar" title="${e.mode === 'all' ? `${e.ok} bonne(s) réponse(s) sur ${e.n}` : `trouvée ${e.found} fois sur ${e.asked}`}"><i style="width:${r == null ? 0 : Math.round(r * 100)}%"></i></span><b>${pct(r)}</b></td>
                        <td>${qstatVerdict(e)}</td></tr>`;
                }).join('')}</tbody>
            </table>
            <p class="muted qs-note">Au buzzer : part des fois où la question a été trouvée. Quand tout le monde répond : part des équipes qui ont bon.</p>`
            : '<p class="muted">Aucune question comptée pour le moment : les statistiques se remplissent à chaque réponse révélée pendant une vraie partie.</p>'}
        </div>`;
    box.addEventListener('click', e => {
        const a = e.target.closest('[data-qs]');
        if (e.target === box || (a && a.dataset.qs === 'close')) { box.remove(); return; }
        if (!a) return;
        if (a.dataset.qs === 'csv') downloadText(qstatsCsv(quiz), `statistiques-${(cur || 'quiz').replace(/[^\w-]+/g, '-').toLowerCase()}.csv`);
        if (a.dataset.qs === 'clear') uiConfirm(`Effacer les statistiques de « ${cur} » ?`, { ok: 'Effacer', danger: true }).then(ok => {
            if (!ok) return;
            const s = qstatsAll();
            delete s.quizzes[cur];
            storageSet(QSTATS_KEY, s);
            showQuestionStats();
        });
    });
    box.addEventListener('change', e => { if (e.target.dataset.qs === 'quiz') showQuestionStats(e.target.value); });
    document.body.appendChild(box);
}

function qstatsCsv(quiz) {
    const cell = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
    const lines = [['Question', 'Réponse', 'Type', 'Posée', 'Trouvée', 'Bonnes réponses', 'Mauvaises réponses', 'Réussite (%)'].map(cell).join(';')];
    Object.values(quiz ? quiz.q : {}).forEach(e => {
        const r = qstatRate(e);
        lines.push([e.label, e.a || '', e.mode === 'all' ? 'Tout le monde répond' : 'Buzzer', e.asked, e.found, e.ok, e.ko, r == null ? '' : Math.round(r * 100)].map(cell).join(';'));
    });
    return '﻿' + lines.join('\r\n');
}

// Accès : historique des parties, et écran des statistiques de fin de partie
gameHooks.after('showHistory', () => {
    const sheet = document.querySelector('#history-overlay .gx-sheet');
    if (!sheet || sheet.querySelector('.qs-open')) return;
    const sec = document.createElement('section');
    sec.className = 'gx-section';
    sec.innerHTML = `<h3>Statistiques des questions</h3><p class="muted">Réussite de chaque question, toutes parties confondues : pour repérer les questions trop faciles ou trop dures.</p>
        <button class="btn btn-secondary qs-open" onclick="showQuestionStats()">Voir les statistiques des questions</button>`;
    const first = sheet.querySelector('.gx-section');
    sheet.insertBefore(sec, first ? first.nextSibling : null);
});
gameHooks.after('showStats', () => {
    const actions = mainContent.querySelector('.screen-actions');
    if (actions && !actions.querySelector('.qs-open')) actions.insertAdjacentHTML('beforeend', '<button class="btn btn-ghost btn-lg qs-open" onclick="showQuestionStats()">Statistiques des questions</button>');
});
