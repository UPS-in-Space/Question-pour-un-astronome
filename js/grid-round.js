// js/grid-round.js : manche « Grille de catégories » (type 'grid')
// ---------------------------------------------------------------------------
// - Une grille thèmes (colonnes) × valeurs (cases) : chaque case est une question au buzzer qui vaut ses points.
// - L'équipe qui a la main choisit une case (sur son téléphone, sur l'écran ou depuis la télécommande),
//   tout le monde buzze (moteur des manches au buzzer : file d'attente, pénalités, jokers…),
//   l'équipe qui trouve prend la main. Personne ne trouve : la main ne change pas.
// - Toutes les questions de la grille sont dans QUESTIONS.phase1 : chaque case garde ainsi sa propre clé
//   (statistiques, récapitulatif, bonus) et la partie se reprend après un rechargement.
// - État (sauvegardé avec la partie) : gameStats.grid = { roundId, cols: [{ name, cells: [{ i, pts, used, by }] }],
//   first, cur: { c, r } | null }
// ---------------------------------------------------------------------------
'use strict';

function gridState() { return gameStats.grid || null; }
function gridRound() {
    const r = customGame && typeof currentRound === 'function' ? currentRound() : null;
    return r && r.type === 'grid' ? r : null;
}
function gridActive() { const r = gridRound(), g = gridState(); return !!(r && g && g.roundId === r.id); }

// Début de la manche : construction de la grille et de la liste des questions
gameHooks.before('playCurrentRound', function () {
    const r = gridRound();
    if (!r) return;
    const QF = QF_();
    if (!QUESTIONS) QUESTIONS = { phase1: [], phase2: {}, phase3: [] };
    const list = [];
    const cols = r.themes.filter(t => t.questions.length).map(t => ({
        name: t.name || 'Thème',
        cells: QF.gridColumn(t.questions, r).map(q => {
            const lq = toLegacy(q, r);
            list.push(lq);
            return { i: list.length - 1, pts: lq.pts, used: false, by: null };
        })
    }));
    QUESTIONS.phase1 = list;
    currentQuestionIndex = 0;
    isAnswerRevealed = false;
    pendingTransition = null;
    customGame.log.push({ title: r.title, questions: [] });
    gameStats.grid = { roundId: r.id, cols, first: gridFirstTeam(r), cur: null, log: customGame.log.length - 1 };
    if (!cols.length) { gameStats.grid = null; roundEndScreen(); return false; }
    renderGrid();
    notifyPhonesScores();
    return false;
});

function gridFirstTeam(r) {
    if (!teams.length) return null;
    const mode = (r.settings && r.settings.first) || 'lowest';
    if (mode === 'random') return teams[Math.floor(Math.random() * teams.length)].name;
    const sorted = [...teams].sort((a, b) => mode === 'highest' ? b.score - a.score : a.score - b.score);
    const best = sorted.filter(t => t.score === sorted[0].score);
    return best[Math.floor(Math.random() * best.length)].name;
}

// Équipe qui a la main : la dernière qui a trouvé (sinon celle du départ), si elle joue encore
function gridControl() {
    const g = gridState();
    if (!g) return null;
    // La case trouvée le plus récemment (après une main donnée par l'animateur)
    const since = g.handAt || 0;
    const won = g.cols.flatMap(col => col.cells).filter(c => c.used && c.by && getTeam(c.by) && (c.at || 0) > since).sort((a, b) => b.at - a.at);
    const name = won.length ? won[0].by : g.first;
    const playing = t => t && (typeof inDuel !== 'function' || inDuel(t.name));
    if (playing(getTeam(name))) return name;
    const alt = [...teams].filter(playing).sort((a, b) => a.score - b.score)[0];
    return alt ? alt.name : name;
}

function gridLeft() { const g = gridState(); return g ? g.cols.reduce((n, col) => n + col.cells.filter(c => !c.used).length, 0) : 0; }

// L'écran de la grille
function renderGrid() {
    const g = gridState(), r = gridRound();
    if (!g || !r) return;
    if (!gridLeft()) { gameStats.grid = null; roundEndScreen(); return; }
    currentScreen = 'c_grid';
    currentPhase = 'c_grid';
    isAnswerRevealed = false;
    isQuestionActive = false;
    currentBuzzedTeam = null;
    pendingTransition = null;
    g.cur = null;
    const ctl = getTeam(gridControl());
    const rows = Math.max(...g.cols.map(c => c.cells.length));
    const head = g.cols.map(col => `<div class="grid-theme">${escapeHtml(col.name)}</div>`).join('');
    let cells = '';
    for (let ri = 0; ri < rows; ri++) {
        g.cols.forEach((col, ci) => {
            const c = col.cells[ri];
            if (!c) { cells += '<span class="grid-cell empty"></span>'; return; }
            const by = c.by && getTeam(c.by);
            cells += c.used
                ? `<span class="grid-cell used" title="${by ? escapeHtml(by.name) : 'Personne'}">${by ? `<i>${by.emoji}</i>` : '<i class="none">—</i>'}</span>`
                : `<button class="grid-cell" onclick="gridPick(${ci}, ${ri}, 'host')" style="--d:${(ri * g.cols.length + ci) * 25}ms"><b>${c.pts}</b></button>`;
        });
    }
    renderView(`
        <div class="q-meta"><span class="q-phase">${customRoundTitle('')}</span><span class="q-sep"></span><span>${gridLeft()} case${gridLeft() > 1 ? 's' : ''} restante${gridLeft() > 1 ? 's' : ''}</span></div>
        <div class="grid-board" style="--cols:${g.cols.length}">${head}${cells}</div>
        <p class="grid-turn">${ctl ? `<span class="grid-hand">${ctl.emoji} <b>${escapeHtml(ctl.name)}</b></span> a la main : choisissez une case${isTeamOnline(ctl.name) ? ' sur votre téléphone' : ''}.` : 'Choisissez une case.'}</p>`);
    lockAllBuzzers();
    Object.keys(connections).forEach(n => { try { sendStateTo(n); } catch (e) { } });
    saveGameState();
    syncMaster();
}

// Une case choisie : la question au buzzer
function gridPick(ci, ri, who) {
    const g = gridState();
    if (!gridActive() || currentScreen !== 'c_grid' || !g) return false;
    const col = g.cols[ci], c = col && col.cells[ri];
    if (!c || c.used) return false;
    // Depuis un téléphone : seulement l'équipe qui a la main
    if (who && who !== 'host' && who !== 'master' && who !== gridControl()) return false;
    g.cur = { c: ci, r: ri };
    currentQuestionIndex = c.i;
    const entry = customGame.log[g.log];
    if (entry && Array.isArray(entry.questions)) entry.questions.push(QUESTIONS.phase1[c.i]);
    if (typeof Sfx !== 'undefined') { try { Sfx.play('whoosh'); } catch (e) { } }
    renderGeneralPhase(customRoundTitle(''), QUESTIONS.phase1, 'nextCustomRound');
    return true;
}

// Question d'une case : en-tête « Thème · valeur » plutôt que « Question k / n »
gameHooks.after('renderGeneralPhase', function () {
    const g = gridState();
    if (!gridActive() || !g || !g.cur || currentScreen !== 'p1') return;
    const col = g.cols[g.cur.c];
    const meta = document.querySelector('#main-content .q-meta');
    if (!meta || !col) return;
    const spans = meta.querySelectorAll(':scope > span:not(.q-phase):not(.q-sep):not(.pts-badge)');
    const last = spans[spans.length - 1];
    if (last) last.textContent = col.name;
    meta.classList.add('grid-meta');
});

// Réponse donnée (ou personne) : on revient à la grille, la case est prise
gameHooks.before('goToNextQuestion', function () {
    const g = gridState();
    if (!gridActive() || !g || currentPhase !== 'p1' || !g.cur) return;
    const c = g.cols[g.cur.c] && g.cols[g.cur.c].cells[g.cur.r];
    if (c) {
        const k = outcomeKey();
        const o = qOutcomeKey === k ? qOutcome : {};
        c.used = true;
        c.by = Object.keys(o).find(t => o[t].r === 'ok') || null;
        c.at = Date.now();
    }
    g.cur = null;
    renderGrid();
    return false;
});

// Téléphones : l'équipe qui a la main reçoit la grille, les autres attendent
const stateMessageForGridBase = stateMessageFor;
window.stateMessageFor = function (teamName) {
    if (currentScreen === 'c_grid' && gridActive() && getTeam(teamName) && !(typeof pauseState !== 'undefined' && pauseState)) {
        const g = gridState(), ctl = gridControl();
        if (teamName === ctl) {
            return {
                type: 'grid_pick',
                cols: g.cols.map(col => col.name),
                cells: g.cols.map(col => col.cells.map(c => c.used ? null : c.pts))
            };
        }
        const t = getTeam(ctl);
        return { type: 'lock', label: 'Grille', winner: t ? `${t.emoji} ${t.name} choisit une case…` : 'Choix de la case…' };
    }
    return stateMessageForGridBase(teamName);
};
function onGridPickRequest(teamName, data) {
    if (!data || !Number.isInteger(data.c) || !Number.isInteger(data.r)) return;
    if (!gridPick(data.c, data.r, teamName)) sendStateTo(teamName);
}

// Télécommande : la grille et le choix d'une case
function gridModel() {
    const g = gridState();
    if (!gridActive() || !g) return null;
    const ctl = getTeam(gridControl());
    return {
        picking: currentScreen === 'c_grid',
        control: ctl ? { name: ctl.name, emoji: ctl.emoji } : null,
        cols: g.cols.map(col => ({ name: col.name, cells: col.cells.map(c => ({ pts: c.pts, used: c.used, by: c.by })) })),
        cur: g.cur
    };
}
gameHooks.before('handleMasterCommand', function (data) {
    if (data && data.action === 'gridPick') { gridPick(Number(data.c), Number(data.r), 'master'); syncMaster(); return false; }
    if (data && data.action === 'gridHand' && typeof data.teamName === 'string') { gridGiveHand(data.teamName); return false; }
});
// L'animateur donne la main à une autre équipe (litige, équipe absente…)
function gridGiveHand(name) {
    const g = gridState();
    if (!gridActive() || !g || !getTeam(name)) return;
    g.first = name;
    g.handAt = Date.now();
    if (currentScreen === 'c_grid') renderGrid(); else { saveGameState(); syncMaster(); }
}
