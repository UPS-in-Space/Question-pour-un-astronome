// js/game-setup.js
// ---------------------------------------------------------------------------
// Composition de la partie : avant de lancer la partie (écran des règles), l'animateur choisit
// - le nombre de questions (total réparti au prorata, ou manche par manche ; 0 retire une manche),
//   et dans une manche mixte, le nombre de chaque type ;
// - la durée visée (le nombre de questions s'ajuste) ;
// - les mots-clés (tags) des questions à garder ;
// - la répartition des difficultés, éventuellement d'après les parties déjà jouées (statistiques) ;
// - une composition prévue par l'auteur du quiz (éditeur), d'un clic ;
// - et peut voir les questions tirées, et en changer une avant de lancer.
//
// Le même panneau (renderGameSetupPanel) sert sur l'écran de jeu (fenêtre « Composer la partie »),
// sur la télécommande, et dans l'éditeur pour préparer les compositions enregistrées dans le quiz.
// Tout passe par un « contexte » :
//   { kind: 'custom' | 'base' | 'editor', entries, setup, nTeams, settings, title, compositions }
// gsModel(ctx) décrit le panneau, gsCommand(ctx, cmd) le modifie.
//
// Quiz personnalisé : la composition modifie le tirage de chaque manche (round.draw) et la liste de ses
// questions (mots-clés) ; les manches sans question sont retirées. Quiz de base : nombre de questions des
// manches (paramètres p1, p2, p3) et tirage (selectQuestions).
//
// Chargé par l'écran de jeu, la télécommande (panneau seul) et l'éditeur (panneau et contexte « editor »).
// ---------------------------------------------------------------------------
'use strict';

const DIFF_PRESETS = [
    { id: 'equal', label: 'Équilibré', w: [34, 33, 33] },
    { id: 'easy', label: 'Plutôt facile', w: [60, 30, 10] },
    { id: 'hard', label: 'Plutôt difficile', w: [10, 30, 60] },
    { id: 'kids', label: 'Débutants', w: [80, 20, 0] }
];
const DIFF_NAMES = ['Faciles', 'Moyennes', 'Difficiles'];
const GS_ROUND_SECS = 40;   // Introduction et fin d'une manche (estimation de la durée)

function newGameSetup() { return { diff: null, counts: {}, types: {}, tags: [], statsDiff: false }; }

// Composition lue d'un quiz ou d'une sauvegarde : valeurs sûres
function gsCleanSetup(raw) {
    const s = newGameSetup();
    if (!raw || typeof raw !== 'object') return s;
    if (Array.isArray(raw.diff) && raw.diff.length === 3 && raw.diff.every(x => Number.isFinite(Number(x)))) s.diff = raw.diff.map(x => Math.max(0, Math.min(100, Math.round(Number(x)))));
    if (raw.counts && typeof raw.counts === 'object') Object.keys(raw.counts).forEach(k => { const n = Math.round(Number(raw.counts[k])); if (Number.isFinite(n) && n >= 0) s.counts[k] = Math.min(500, n); });
    if (raw.types && typeof raw.types === 'object') Object.keys(raw.types).forEach(k => {
        if (!raw.types[k] || typeof raw.types[k] !== 'object') return;
        s.types[k] = {};
        Object.keys(raw.types[k]).forEach(t => { const n = Math.round(Number(raw.types[k][t])); if (Number.isFinite(n) && n >= 0) s.types[k][t] = Math.min(500, n); });
    });
    if (Array.isArray(raw.tags)) s.tags = [...new Set(raw.tags.filter(t => typeof t === 'string' && t.trim()).map(t => t.trim().slice(0, 40)))].slice(0, 50);
    s.statsDiff = raw.statsDiff === true;
    return s;
}

function gsSameSetup(a, b) {
    const norm = s => { const c = gsCleanSetup(s); c.tags.sort(); return JSON.stringify(c); };
    return norm(a) === norm(b);
}

// ---------------------------------------------------------------------------
// Difficulté d'après les parties jouées (statistiques gardées sur cet ordinateur, js/question-stats.js)
// Réussite ≥ 70 % : facile ; ≤ 35 % : difficile ; sinon moyenne. Il faut assez de parties pour juger.
// ---------------------------------------------------------------------------
function gsStatsQuiz(title) {
    let store = null;
    try { store = JSON.parse(localStorage.getItem('qpa_qstats')); } catch (e) { store = null; }
    return store && store.quizzes && store.quizzes[title] ? store.quizzes[title].q || {} : {};
}
function gsStatDifficulty(stats, text) {
    const e = stats[QuizFormat.statKey(text)];
    if (!e || !e.asked) return null;
    const rate = e.mode === 'all' ? (e.n >= 3 ? e.ok / e.n : null) : (e.asked >= 2 ? e.found / e.asked : null);
    if (rate == null) return null;
    return rate >= 0.7 ? 1 : rate <= 0.35 ? 3 : 2;
}

// ---------------------------------------------------------------------------
// Contextes
// ---------------------------------------------------------------------------
// Quiz personnalisé en jeu : liste complète des manches (y compris celles retirées) et état d'origine
function gameSetupInit() {
    if (typeof customGame === 'undefined' || !customGame || customGame.allRounds) return;
    customGame.allRounds = customGame.quiz.rounds.slice();
    customGame.origDraw = {};
    customGame.allRounds.forEach(r => {
        customGame.origDraw[r.id] = {
            draw: QuizFormat.clone(r.draw), perTheme: r.settings ? r.settings.perTheme : undefined,
            questions: r.questions || null,
            themes: r.themes ? r.themes.map(t => ({ id: t.id, questions: t.questions })) : null,
            themeObjs: r.themes ? r.themes.slice() : null   // Thèmes d'origine (un thème vidé par les mots-clés disparaît, puis revient)
        };
    });
    customGame.setup = newGameSetup();
    customGame.preview = null;
}

// Quiz de base : la répartition, les mots-clés (sans objet) et l'aperçu sont gardés ici ; les nombres sont des paramètres
let baseGameSetup = Object.assign(newGameSetup(), { previewOn: false });

function isCustomGame() { return typeof customGame !== 'undefined' && !!customGame; }

function currentGameSetup() {
    if (isCustomGame()) { gameSetupInit(); return customGame.setup; }
    return baseGameSetup;
}

// La composition se règle jusqu'au lancement de la partie
function canEditGameSetup() {
    if (typeof currentScreen === 'undefined' || currentScreen !== 'rules') return false;
    if (isCustomGame()) return customGame.roundIndex < 0;
    return !!window.QUESTION_BANK;
}

function gsGameCtx() {
    if (isCustomGame()) {
        gameSetupInit();
        return {
            kind: 'custom', setup: customGame.setup, title: customGame.quiz.meta.title || 'Quiz sans titre',
            entries: customGame.allRounds.map(r => ({ r, orig: customGame.origDraw[r.id] })),
            nTeams: Math.max(1, teams.length), settings: readSettings(), compositions: customGame.quiz.compositions || []
        };
    }
    return { kind: 'base', setup: baseGameSetup, title: 'Quiz de base', entries: [], nTeams: Math.max(1, teams.length), settings: readSettings(), compositions: [] };
}

// Éditeur : `comp.setup` d'une composition enregistrée dans le quiz
function gsEditorCtx(quiz, setup, nTeams) {
    return {
        kind: 'editor', setup, title: quiz.meta.title || 'Quiz sans titre', nTeams: Math.max(1, nTeams || 6),
        settings: Object.assign({ timer: 20, answerTime: 5 }, quiz.settings),
        entries: quiz.rounds.map(r => ({ r, orig: { draw: r.draw, perTheme: r.settings ? r.settings.perTheme : undefined, questions: r.questions || null, themes: r.themes ? r.themes.map(t => ({ id: t.id, questions: t.questions })) : null } })),
        compositions: []
    };
}

// Difficulté de tirage de chaque question (id → 1..3) quand « d'après les parties jouées » est choisi
function gsDiffOf(ctx) {
    if (!ctx.setup.statsDiff || ctx.kind === 'base') return null;
    const stats = gsStatsQuiz(ctx.title);
    const out = {};
    ctx.entries.forEach(({ orig }) => {
        const all = orig.themes ? orig.themes.flatMap(t => t.questions) : (orig.questions || []);
        all.forEach(q => { const d = gsStatDifficulty(stats, q.q); if (d) out[q.id] = d; });
    });
    return out;
}

// Quiz de base : difficulté d'après les parties jouées, pour selectQuestions (texte de la question → 1..3)
function gameSetupBaseDiffOf() {
    if (isCustomGame() || !baseGameSetup.statsDiff) return null;
    const stats = gsStatsQuiz('Quiz de base');
    return q => gsStatDifficulty(stats, q.q);
}
function gameSetupDiff() { return currentGameSetup().diff; }

// Questions gardées par les mots-clés choisis (aucun choisi : toutes)
function gsKeep(ctx) {
    const tags = ctx.setup.tags || [];
    if (!tags.length) return () => true;
    return q => Array.isArray(q.tags) && q.tags.some(t => tags.includes(t));
}

// Durée estimée d'une question (secondes) : temps de réponse + lecture, révélation et commentaire
function gsQuestionSecs(type, round, q, settings) {
    const QF = QuizFormat;
    if (type === 'progressive') return 55;
    if (type === 'carte' || (QF.TYPES[type] && QF.TYPES[type].buzzer)) {
        const t = settings.timer > 0 ? settings.timer : 20;
        return Math.round(t * 0.6 + (settings.answerTime || 5) + 22);
    }
    const d = (q && q.duration) || (round.settings && round.settings.duration) || 20;
    return d + 22;
}
const gsAvgSecs = (list, fn) => list.length ? list.reduce((t, q) => t + fn(q), 0) / list.length : 30;

// ---------------------------------------------------------------------------
// Lignes du panneau
// { id, label, count, min, max, unit, sub, flex (compte dans le total), parent, themes, avail [F, M, D], secs, carte }
// ---------------------------------------------------------------------------
function gsRows(ctx) {
    const QF = QuizFormat;
    const rows = [];
    if (ctx.kind === 'base') {
        const bank = window.QUESTION_BANK;
        if (!bank) return rows;
        const s = ctx.settings;
        const dOf = gameSetupBaseDiffOf();
        const avail = list => [1, 2, 3].map(d => (list || []).filter(q => ((dOf && dOf(q)) || q.pts) === d).length);
        const cats = Object.keys(bank.phase2 || {});
        const longest = Math.max(1, ...cats.map(c => bank.phase2[c].length));
        const buzz = gsQuestionSecs('buzzer', {}, null, s);
        rows.push({ id: 'p1', label: 'Qualifications', count: Math.min(s.p1, bank.phase1.length), min: 1, max: bank.phase1.length, unit: 'questions', flex: true, avail: avail(bank.phase1), secs: buzz });
        rows.push({ id: 'p2', label: 'À la carte', count: Math.min(s.p2, longest), min: 1, max: longest, unit: 'par thème', themes: cats.length, avail: avail(cats.flatMap(c => bank.phase2[c])), secs: buzz, carte: { maxTotal: s.p2max } });
        rows.push({ id: 'p3', label: 'Jeu décisif', count: Math.min(s.p3, bank.phase3.length), min: 1, max: bank.phase3.length, unit: 'questions', flex: true, avail: avail(bank.phase3), secs: gsQuestionSecs('progressive') });
        return rows;
    }
    const setup = ctx.setup;
    const keep = gsKeep(ctx);
    const diffOf = gsDiffOf(ctx);
    ctx.entries.forEach(({ r, orig }) => {
        const title = r.title || QF.TYPES[r.type].label;
        if (orig.themes) {
            if (!orig.themes.some(t => t.questions.length)) return;
            const themes = orig.themes.map(t => t.questions.filter(keep)).filter(l => l.length);
            const longest = themes.length ? Math.max(...themes.map(l => l.length)) : 0;
            const def = orig.perTheme > 0 ? Math.min(orig.perTheme, longest) : longest;
            const all = themes.flat();
            rows.push({ id: r.id, label: title, count: Math.min(longest, setup.counts[r.id] != null ? setup.counts[r.id] : def), min: 0, max: longest, unit: 'par thème', themes: themes.length,
                avail: QF.diffCounts(all, diffOf), secs: gsQuestionSecs('carte', r, null, ctx.settings), carte: { maxTotal: (r.settings && r.settings.maxTotal) || 30 } });
            return;
        }
        const full = orig.questions || [];
        if (!full.length) return;
        const list = full.filter(keep);
        if (r.type === 'mixed') {
            const types = [...new Set(full.map(q => QF.questionType(q, r)))];
            const pools = types.map(t => list.filter(q => QF.questionType(q, r) === t));
            const counts = gsMixedCounts(ctx, r, orig, types, pools);
            rows.push({ id: r.id, label: title, count: counts.reduce((t, n) => t + n, 0), min: 0, max: list.length, unit: 'questions', avail: QF.diffCounts(list, diffOf), parent: true, secs: 0 });
            types.forEach((t, i) => rows.push({ id: r.id + '|' + t, label: QF.TYPES[t].label, count: counts[i], min: 0, max: pools[i].length, unit: '', sub: true, flex: true,
                avail: QF.diffCounts(pools[i], diffOf), secs: gsAvgSecs(pools[i], q => gsQuestionSecs(t, r, q, ctx.settings)) }));
            return;
        }
        const def = orig.draw.mode === 'random' ? Math.min(orig.draw.count, list.length) : list.length;
        rows.push({ id: r.id, label: title, count: Math.min(list.length, setup.counts[r.id] != null ? setup.counts[r.id] : def), min: 0, max: list.length, unit: 'questions', flex: true,
            avail: QF.diffCounts(list, diffOf), secs: gsAvgSecs(list, q => gsQuestionSecs(r.type, r, q, ctx.settings)) });
    });
    return rows;
}

// Manche mixte : nombre de questions de chaque type (réglage, sinon tirage d'origine réparti au prorata)
function gsMixedCounts(ctx, r, orig, types, pools) {
    const set = ctx.setup.types[r.id];
    if (set) return types.map((t, i) => Math.min(pools[i].length, set[t] || 0));
    if (orig.draw.mode !== 'random') return pools.map(p => p.length);
    const total = pools.reduce((t, p) => t + p.length, 0);
    return spreadByWeight(pools.map(p => p.length), Math.min(orig.draw.count, total), pools.map(p => p.length));
}

// Répartit `count` selon `weights`, dans la limite de `caps` (plus fort reste)
function spreadByWeight(weights, count, caps) {
    const sum = weights.reduce((t, x) => t + x, 0) || 1;
    const exact = weights.map(w => count * w / sum);
    const out = exact.map((x, i) => Math.min(caps[i], Math.floor(x)));
    let left = count - out.reduce((t, n) => t + n, 0);
    const order = exact.map((x, i) => i).sort((a, b) => (exact[b] % 1) - (exact[a] % 1));
    while (left > 0) {
        const i = order.find(k => out[k] < caps[k]);
        if (i == null) break;
        out[i]++; left--;
        order.push(order.splice(order.indexOf(i), 1)[0]);
    }
    return out;
}

// Questions jouées par une ligne À la carte : questions par thème (limitées par le maximum de la manche) × équipes
function gsCartePlayed(row, nTeams) {
    if (!row.count) return 0;
    const per = Math.max(1, Math.min(row.count, Math.floor(row.carte.maxTotal / Math.max(1, nTeams))));
    return per * Math.max(1, nTeams);
}

// Durée estimée de la partie (secondes)
function gsEstimateSecs(ctx, rows) {
    let secs = 0, rounds = new Set();
    rows.filter(r => !r.parent).forEach(r => {
        const n = r.carte ? gsCartePlayed(r, ctx.nTeams) : r.count;
        if (n > 0) { secs += n * r.secs; rounds.add(r.sub ? r.id.split('|')[0] : r.id); }
    });
    return secs + rounds.size * GS_ROUND_SECS;
}

// ---------------------------------------------------------------------------
// Modèle envoyé au panneau (écran de jeu, télécommande, éditeur)
// ---------------------------------------------------------------------------
function gsModel(ctx) {
    const QF = QuizFormat;
    const rows = gsRows(ctx);
    if (!rows.length) return null;
    const setup = ctx.setup;
    const counted = rows.filter(r => !r.sub);
    const total = counted.filter(r => !r.carte).reduce((t, r) => t + r.count, 0);
    const perTheme = counted.filter(r => r.carte && r.count > 0);
    // Répartition attendue des difficultés (tirage) : pour info
    const w = setup.diff || [1, 1, 1];
    const planned = [0, 0, 0];
    rows.filter(r => !r.parent).forEach(r => {
        const n = r.carte ? Math.min(r.count * r.themes, gsCartePlayed(r, ctx.nTeams)) : r.count;
        const all = r.avail.reduce((t, x) => t + x, 0);
        const q = n >= all ? r.avail : QF.diffQuotas(r.avail, n, w);
        q.forEach((x, i) => { planned[i] += x; });
    });
    const avail = [0, 0, 0];
    counted.forEach(r => r.avail.forEach((x, i) => { avail[i] += x; }));
    const preset = setup.diff ? (DIFF_PRESETS.find(p => p.w.every((x, i) => x === setup.diff[i])) || { id: 'custom' }).id : 'equal';
    const maxTotal = counted.filter(r => !r.carte).reduce((t, r) => t + r.max, 0);
    // Mots-clés des questions du quiz (avec leur nombre)
    const tagCount = {};
    ctx.entries.forEach(({ orig }) => (orig.themes ? orig.themes.flatMap(t => t.questions) : (orig.questions || [])).forEach(q => (q.tags || []).forEach(t => { tagCount[t] = (tagCount[t] || 0) + 1; })));
    const tags = Object.keys(tagCount).sort((a, b) => tagCount[b] - tagCount[a] || a.localeCompare(b)).slice(0, 40)
        .map(t => ({ tag: t, n: tagCount[t], on: (setup.tags || []).includes(t) }));
    // Questions dont la difficulté est connue par les parties jouées
    let statsKnown = 0;
    if (ctx.kind === 'base') {
        const dOf = (() => { const st = gsStatsQuiz('Quiz de base'); return q => gsStatDifficulty(st, q.q); })();
        const bank = window.QUESTION_BANK;
        statsKnown = bank ? [bank.phase1, bank.phase3, ...Object.values(bank.phase2 || {})].flat().filter(q => dOf(q)).length : 0;
    } else {
        const stats = gsStatsQuiz(ctx.title);
        ctx.entries.forEach(({ orig }) => (orig.themes ? orig.themes.flatMap(t => t.questions) : (orig.questions || [])).forEach(q => { if (gsStatDifficulty(stats, q.q)) statsKnown++; }));
    }
    return {
        kind: ctx.kind, total, maxTotal,
        minutes: Math.max(1, Math.round(gsEstimateSecs(ctx, rows) / 60)),
        perTheme: perTheme.map(r => ({ label: r.label, count: r.count, themes: r.themes })),
        rows: rows.map(r => ({ id: r.id, label: r.label, count: r.count, min: r.min, max: r.max, unit: r.unit, sub: !!r.sub })),
        diff: setup.diff ? setup.diff.slice() : [34, 33, 33], preset, presets: DIFF_PRESETS.map(p => ({ id: p.id, label: p.label })),
        planned, avail, tags, statsDiff: !!setup.statsDiff, statsKnown,
        compositions: (ctx.compositions || []).map(c => ({ id: c.id, name: c.name || 'Sans nom', active: gsSameSetup(c.setup, setup) })),
        touched: !gsSameSetup(setup, newGameSetup()),
        preview: ctx.kind === 'editor' ? undefined : gsPreviewModel(ctx)
    };
}

// ---------------------------------------------------------------------------
// Commandes :
//   { op: 'count', id, delta } | { op: 'total', delta } | { op: 'minutes', delta } | { op: 'preset', id }
//   | { op: 'diff', index, delta } | { op: 'tag', id } | { op: 'tagsAll' } | { op: 'stats' } | { op: 'load', id }
//   | { op: 'reset' } | { op: 'preview' } | { op: 'previewHide' } | { op: 'swap', round, qid }
// Renvoie true si quelque chose a changé.
// ---------------------------------------------------------------------------
function gsCommand(ctx, cmd) {
    if (!cmd || typeof cmd.op !== 'string') return false;
    if (['preview', 'previewHide', 'swap'].includes(cmd.op)) return gsPreviewCommand(ctx, cmd);
    const setup = ctx.setup;
    const before = JSON.stringify(setup) + JSON.stringify(ctx.kind === 'base' ? gsBaseCounts() : null);
    const delta = Math.max(-60, Math.min(60, Math.round(Number(cmd.delta) || 0)));
    let rows = gsRows(ctx);
    const setRow = (row, n) => {
        n = Math.max(row.min, Math.min(row.max, n));
        row.count = n;
        if (ctx.kind === 'base') { applySettings({ [row.id]: n }); return; }
        if (row.sub) {
            // Manche mixte : on garde le nombre de chaque type de la manche
            const rid = row.id.split('|')[0];
            setup.types[rid] = {};
            rows.filter(x => x.sub && x.id.startsWith(rid + '|')).forEach(x => { setup.types[rid][x.id.split('|')[1]] = x.count; });
        } else setup.counts[row.id] = n;
    };

    if (cmd.op === 'count') {
        const row = rows.find(r => r.id === cmd.id);
        if (!row || !delta) return false;
        if (row.parent) spreadDelta(rows.filter(x => x.sub && x.id.startsWith(row.id + '|')), delta, setRow);
        else setRow(row, row.count + delta);
    } else if (cmd.op === 'total') {
        if (!delta) return false;
        spreadDelta(rows.filter(r => r.flex), delta, setRow);
    } else if (cmd.op === 'minutes') {
        // Durée visée : arrondie à 5 minutes, puis on ajoute ou retire des questions pour s'en approcher
        if (!delta) return false;
        const now = gsEstimateSecs(ctx, rows) / 60;
        const target = Math.max(5, (delta > 0 ? Math.floor(now / 5) * 5 + 5 : Math.ceil(now / 5) * 5 - 5)) * 60;
        const flex = rows.filter(r => r.flex);
        for (let k = 0; k < 600; k++) {
            const est = gsEstimateSecs(ctx, rows);
            if (est > target) { if (!spreadDelta(flex, -1, setRow)) break; }
            else {
                // Une question de plus dépasse-t-elle la cible ? (on garde la plus proche)
                const snapshot = flex.map(r => r.count);
                if (!spreadDelta(flex, 1, setRow)) break;
                const after = gsEstimateSecs(ctx, rows);
                if (after > target && after - target > target - est) { flex.forEach((r, i) => { if (r.count !== snapshot[i]) setRow(r, snapshot[i]); }); break; }
            }
        }
    } else if (cmd.op === 'preset') {
        const p = DIFF_PRESETS.find(x => x.id === cmd.id);
        if (!p) return false;
        setup.diff = p.id === 'equal' ? null : p.w.slice();
    } else if (cmd.op === 'diff') {
        const i = Number(cmd.index);
        if (![0, 1, 2].includes(i) || !delta) return false;
        setup.diff = shiftDiff(setup.diff || [34, 33, 33], i, delta);
    } else if (cmd.op === 'tag') {
        if (typeof cmd.id !== 'string' || !cmd.id) return false;
        const tags = setup.tags || [];
        setup.tags = tags.includes(cmd.id) ? tags.filter(t => t !== cmd.id) : tags.concat(cmd.id);
    } else if (cmd.op === 'tagsAll') {
        setup.tags = [];
    } else if (cmd.op === 'stats') {
        setup.statsDiff = !setup.statsDiff;
    } else if (cmd.op === 'load') {
        const comp = (ctx.compositions || []).find(c => c.id === cmd.id);
        if (!comp) return false;
        Object.assign(setup, gsCleanSetup(comp.setup));
    } else if (cmd.op === 'reset') {
        Object.assign(setup, newGameSetup());
        if (ctx.kind === 'base') {
            const defs = {};
            SETTINGS_SCHEMA.find(sc => sc.id === 'game').items.forEach(it => { defs[it.key] = it.def; });
            applySettings(defs);
        }
    } else return false;
    return JSON.stringify(setup) + JSON.stringify(ctx.kind === 'base' ? gsBaseCounts() : null) !== before;
}

function gsBaseCounts() { const s = readSettings(); return [s.p1, s.p2, s.p3]; }

// +1 : à la ligne la moins remplie (en proportion) ; −1 : à la plus remplie, sans vider une manche tant qu'on peut l'éviter.
// Renvoie false si rien n'a pu bouger.
function spreadDelta(rows, delta, setRow) {
    const step = delta > 0 ? 1 : -1;
    let moved = false;
    for (let k = 0; k < Math.abs(delta); k++) {
        let pick;
        if (step > 0) {
            const free = rows.filter(r => r.count < r.max);
            if (!free.length) break;
            pick = free.sort((a, b) => (a.count + 1) / a.max - (b.count + 1) / b.max || b.max - a.max)[0];
        } else {
            const can = rows.filter(r => r.count > r.min);
            if (!can.length) break;
            const keep = can.filter(r => r.count > 1);
            pick = (keep.length ? keep : can).sort((a, b) => b.count / b.max - a.count / a.max || b.count - a.count)[0];
        }
        setRow(pick, pick.count + step);
        moved = true;
    }
    return moved;
}

// Change une difficulté de `delta` points (%), les deux autres compensent pour garder 100 %
function shiftDiff(diff, i, delta) {
    const d = diff.slice();
    const target = Math.max(0, Math.min(100, d[i] + delta));
    let rest = target - d[i];
    d[i] = target;
    const others = [0, 1, 2].filter(k => k !== i);
    // On prend (ou on rend) d'abord à la plus grande des deux autres
    while (rest !== 0) {
        const sorted = others.slice().sort((a, b) => rest > 0 ? d[b] - d[a] : d[a] - d[b]);
        const k = sorted.find(x => rest > 0 ? d[x] > 0 : d[x] < 100);
        if (k == null) break;
        const take = rest > 0 ? Math.min(rest, d[k], 5) : Math.max(rest, d[k] - 100, -5);
        d[k] -= take;
        rest -= take;
    }
    const sum = d[0] + d[1] + d[2];
    if (sum !== 100) d[i] += 100 - sum;
    return d;
}

// ---------------------------------------------------------------------------
// Application au jeu (quiz personnalisé) : tirage de chaque manche, questions gardées, manches retirées
// ---------------------------------------------------------------------------
function applyGameSetup() {
    if (!isCustomGame()) return;
    gameSetupInit();
    const QF = QuizFormat;
    const ctx = gsGameCtx();
    const setup = customGame.setup;
    const keep = gsKeep(ctx);
    const diffOf = gsDiffOf(ctx);
    customGame.allRounds.forEach(r => {
        const orig = customGame.origDraw[r.id];
        r.draw = QF.clone(orig.draw);
        if (r.settings && orig.perTheme !== undefined) r.settings.perTheme = orig.perTheme;
        r.skipped = false;
        if (orig.themes) {
            // Mots-clés : chaque thème ne garde que ses questions retenues ; un thème vide disparaît de la manche
            orig.themeObjs.forEach(t => { const o = orig.themes.find(x => x.id === t.id); if (o) t.questions = o.questions.filter(keep); });
            r.themes = orig.themeObjs.filter(t => t.questions.length);
            const c = setup.counts[r.id];
            if (c === 0 || !r.themes.some(t => t.questions.length)) { r.skipped = true; return; }
            if (c != null) r.settings.perTheme = c;
            if (setup.diff || diffOf) {
                r.draw.mix = setup.diff ? setup.diff.slice() : [1, 1, 1];
                if (diffOf) r.draw.diffOf = diffOf;
                r.draw.perTheme = typeof computeP2PerTheme === 'function' ? computeP2PerTheme(Math.max(1, teams.length), r) : (r.settings.perTheme || 0);
            }
            return;
        }
        const list = (orig.questions || []).filter(keep);
        r.questions = list;
        if (!list.length) { r.skipped = true; return; }
        if (r.type === 'mixed' && setup.types[r.id]) {
            const types = [...new Set(list.map(q => QF.questionType(q, r)))];
            const t = {};
            let total = 0, full = true;
            types.forEach(k => {
                const pool = list.filter(q => QF.questionType(q, r) === k).length;
                t[k] = Math.min(pool, setup.types[r.id][k] || 0);
                total += t[k];
                if (t[k] < pool) full = false;
            });
            if (!total) { r.skipped = true; return; }
            if (!full) Object.assign(r.draw, { mode: 'random', count: total, types: t });
            else r.draw.mode = 'all';
        } else if (setup.counts[r.id] != null) {
            const c = setup.counts[r.id];
            if (c === 0) { r.skipped = true; return; }
            if (c >= list.length) r.draw.mode = 'all';
            else Object.assign(r.draw, { mode: 'random', count: c });
        } else if (r.draw.mode === 'random' && r.draw.count > list.length) r.draw.mode = 'all';
        if (setup.diff) r.draw.mix = setup.diff.slice();
        if (diffOf) r.draw.diffOf = diffOf;
    });
    customGame.quiz.rounds = customGame.allRounds.filter(r => !r.skipped);
    customGame.coefs = null;   // Barème en pourcentage : recalculé avec les nouvelles manches
}

// Reprise d'une partie : composition et aperçu choisis avant le lancement
function restoreGameSetup(setup, preview) {
    if (!isCustomGame() || !setup) return;
    gameSetupInit();
    customGame.setup = gsCleanSetup(setup);
    applyGameSetup();
    customGame.preview = preview && typeof preview === 'object' ? preview : null;
}

// ---------------------------------------------------------------------------
// Aperçu avant le lancement : les questions sont tirées maintenant et ce tirage sera joué.
// « Changer » remplace une question par une autre de la même manche (même difficulté si possible).
// ---------------------------------------------------------------------------
// customGame.preview = { idManche: [ids] } ou, À la carte, { idManche: { idThème: [ids] } }
function gsPreviewModel(ctx) {
    const plain = s => QuizFormat.plainText(s || '').replace(/\s+/g, ' ').trim();
    const cut = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
    const item = (q, type, theme) => ({
        qid: q.id, text: cut(plain(q.q), 120), answer: cut(plain(QuizFormat.answerText(q, type) || q.a), 70),
        diff: q.difficulty || q.pts || 1, type: QuizFormat.TYPES[type] ? QuizFormat.TYPES[type].short : '', theme: theme || ''
    });
    if (ctx.kind === 'base') {
        if (!baseGameSetup.previewOn || !QUESTIONS) return null;
        const per = typeof computeP2PerTheme === 'function' ? computeP2PerTheme(teams.length) : 5;
        const rounds = [
            { id: 'p1', title: 'Qualifications', items: (QUESTIONS.phase1 || []).map(q => ({ qid: q.q, text: cut(plainOf(q.q), 120), answer: cut(plainOf(q.a), 70), diff: Math.round(q.pts / 10), type: 'Buzzer', theme: '' })) },
            { id: 'p2', title: 'À la carte', items: Object.keys(QUESTIONS.phase2 || {}).flatMap(cat => QUESTIONS.phase2[cat].slice(0, per).map(q => ({ qid: cat + '|' + q.q, text: cut(plainOf(q.q), 120), answer: cut(plainOf(q.a), 70), diff: Math.round(q.pts / 10), type: 'Buzzer', theme: cat }))) },
            { id: 'p3', title: 'Jeu décisif', items: (QUESTIONS.phase3 || []).map(q => ({ qid: q.q, text: cut(plainOf(q.q), 120), answer: cut(plainOf(q.a), 70), diff: Math.round(q.pts / 10), type: 'Progressif', theme: '' })) }
        ];
        return { rounds };
    }
    if (!customGame.preview) return null;
    const QF = QuizFormat;
    return {
        rounds: customGame.quiz.rounds.map(r => {
            const pre = customGame.preview[r.id];
            if (!pre) return null;
            if (r.themes) {
                const per = typeof computeP2PerTheme === 'function' ? computeP2PerTheme(Math.max(1, teams.length), r) : 5;
                return { id: r.id, title: r.title || QF.TYPES[r.type].label, items: r.themes.flatMap(t => (pre[t.id] || []).slice(0, per).map(id => t.questions.find(q => q.id === id)).filter(Boolean).map(q => item(q, 'buzzer', t.name))) };
            }
            return { id: r.id, title: r.title || QF.TYPES[r.type].label, items: pre.map(id => r.questions.find(q => q.id === id)).filter(Boolean).map(q => item(q, QF.questionType(q, r), '')) };
        }).filter(Boolean)
    };
}

function gsPreviewCommand(ctx, cmd) {
    if (ctx.kind === 'editor') return false;
    if (ctx.kind === 'base') {
        if (cmd.op === 'preview') { baseGameSetup.previewOn = true; if (typeof buildGameQuestions === 'function') buildGameQuestions(); return true; }
        if (cmd.op === 'previewHide') { const was = baseGameSetup.previewOn; baseGameSetup.previewOn = false; return was; }
        return gsBaseSwap(cmd);
    }
    if (cmd.op === 'preview') { gsDrawPreview(); return true; }
    if (cmd.op === 'previewHide') { const was = !!customGame.preview; customGame.preview = null; return was; }
    return gsCustomSwap(ctx, cmd);
}

// Tirage de toutes les manches maintenant (il sera joué tel quel)
function gsDrawPreview() {
    const QF = QuizFormat;
    customGame.preview = null;   // Le tirage passe par le tirage habituel (questions déjà jouées, etc.)
    const out = {};
    customGame.quiz.rounds.forEach(r => {
        if (r.themes) {
            out[r.id] = {};
            r.themes.forEach(t => { out[r.id][t.id] = QF.orderQuestions(t.questions, r).map(q => q.id); });
        } else out[r.id] = QF.orderQuestions(r.questions, r).map(q => q.id);
    });
    customGame.preview = out;
}

function gsCustomSwap(ctx, cmd) {
    if (!customGame.preview || typeof cmd.round !== 'string' || typeof cmd.qid !== 'string') return false;
    const QF = QuizFormat;
    const r = customGame.quiz.rounds.find(x => x.id === cmd.round);
    const pre = r && customGame.preview[r.id];
    if (!pre) return false;
    const diffOf = gsDiffOf(ctx);
    const dOf = q => QF.drawDifficulty(q, diffOf);
    const pick = (pool, used, old) => {
        const free = pool.filter(q => !used.includes(q.id));
        if (!free.length) return null;
        const same = free.filter(q => dOf(q) === dOf(old) && (r.type !== 'mixed' || QF.questionType(q, r) === QF.questionType(old, r)));
        const sameType = free.filter(q => r.type !== 'mixed' || QF.questionType(q, r) === QF.questionType(old, r));
        const from = same.length ? same : sameType.length ? sameType : free;
        return from[Math.floor(Math.random() * from.length)];
    };
    if (r.themes) {
        const t = r.themes.find(x => (pre[x.id] || []).includes(cmd.qid));
        if (!t) return false;
        const per = typeof computeP2PerTheme === 'function' ? computeP2PerTheme(Math.max(1, teams.length), r) : 5;
        const ids = pre[t.id];
        const i = ids.indexOf(cmd.qid);
        // À la carte : on échange avec une question du thème qui ne sera pas posée
        const shown = ids.slice(0, per);
        const old = t.questions.find(q => q.id === cmd.qid);
        const repl = pick(t.questions.filter(q => !shown.includes(q.id)), shown, old);
        if (!repl) return false;
        const j = ids.indexOf(repl.id);
        ids[i] = repl.id;
        if (j >= 0) ids[j] = cmd.qid;
        return true;
    }
    const i = pre.indexOf(cmd.qid);
    if (i < 0) return false;
    const old = r.questions.find(q => q.id === cmd.qid);
    const repl = old && pick(r.questions, pre, old);
    if (!repl) return false;
    pre[i] = repl.id;
    return true;
}

function gsBaseSwap(cmd) {
    if (!QUESTIONS || typeof cmd.round !== 'string' || typeof cmd.qid !== 'string') return false;
    const bank = window.QUESTION_BANK;
    const scale = q => Object.assign({}, q, { pts: q.pts * QuizFormat.POINT_SCALE });
    const swapIn = (list, pool, text) => {
        const i = list.findIndex(q => q.q === text);
        if (i < 0) return false;
        const used = new Set(list.map(q => q.q));
        const free = pool.filter(q => !used.has(q.q));
        if (!free.length) return false;
        const same = free.filter(q => q.pts * QuizFormat.POINT_SCALE === list[i].pts);
        const from = same.length ? same : free;
        list[i] = scale(from[Math.floor(Math.random() * from.length)]);
        return true;
    };
    if (cmd.round === 'p1') return swapIn(QUESTIONS.phase1, bank.phase1, cmd.qid);
    if (cmd.round === 'p3') return swapIn(QUESTIONS.phase3, bank.phase3, cmd.qid);
    if (cmd.round === 'p2') {
        const k = cmd.qid.indexOf('|');
        const cat = cmd.qid.slice(0, k);
        return !!QUESTIONS.phase2[cat] && swapIn(QUESTIONS.phase2[cat], bank.phase2[cat] || [], cmd.qid.slice(k + 1));
    }
    return false;
}

// Jeu : le tirage de l'aperçu est celui qui sera joué
if (window.QuizFormat && typeof customGame !== 'undefined') {
    const gsOrderBase = QuizFormat.orderQuestions;
    QuizFormat.orderQuestions = function (list, round) {
        const pre = isCustomGame() && customGame.preview && round && customGame.allRounds && customGame.allRounds.includes(round) ? customGame.preview[round.id] : null;
        if (pre && Array.isArray(list) && list.length) {
            if (round.themes) {
                const t = round.themes.find(x => list.every(q => x.questions.includes(q)));
                const ids = t && pre[t.id];
                if (ids) {
                    const first = ids.map(id => t.questions.find(q => q.id === id)).filter(Boolean);
                    return first.concat(t.questions.filter(q => !first.includes(q)));
                }
            } else if (Array.isArray(pre)) {
                return pre.map(id => round.questions.find(q => q.id === id)).filter(Boolean);
            }
        }
        return gsOrderBase(list, round);
    };
}

// ---------------------------------------------------------------------------
// Écran de jeu : commande venue de la fenêtre ou de la télécommande
// ---------------------------------------------------------------------------
function gameSetupModel() { return canEditGameSetup() ? gsModel(gsGameCtx()) : null; }

function gameSetupCommand(cmd) {
    if (!cmd || !canEditGameSetup()) return false;
    const custom = isCustomGame();
    if (custom) gameSetupInit();
    const ctx = gsGameCtx();
    const before = custom ? JSON.stringify(customGame.setup) : null;
    const isPreview = ['preview', 'previewHide', 'swap'].includes(cmd.op);
    if (!gsCommand(ctx, cmd)) return false;
    if (isPreview) return true;
    if (custom) {
        applyGameSetup();
        // Il reste toujours au moins une manche à jouer
        if (!customGame.quiz.rounds.some(r => QuizFormat.playedCount(r) > 0)) {
            customGame.setup = gsCleanSetup(JSON.parse(before));
            applyGameSetup();
            return false;
        }
        // La composition a changé : l'aperçu est retiré (ou retiré pour être refait)
        if (customGame.preview) gsDrawPreview();
    } else if (typeof buildGameQuestions === 'function') {
        buildGameQuestions();
    }
    return true;
}

function onGameSetupCommand(cmd) {
    if (!gameSetupCommand(cmd)) {
        if (cmd && cmd.op === 'swap' && typeof showToast === 'function') showToast("Pas d'autre question disponible pour la remplacer.");
        return;
    }
    if (currentScreen === 'rules') {
        const scrollY = window.scrollY;
        showRules();
        window.scrollTo(0, scrollY);
    }
    refreshGameSetupDialog();
    if (typeof saveGameState === 'function') saveGameState();
    if (typeof syncMaster === 'function') syncMaster();
}

// ---------------------------------------------------------------------------
// Panneau (commun à l'écran de jeu, à la télécommande et à l'éditeur)
// opts.confirmPreview : fonction (async) qui confirme avant d'afficher les questions (écran projeté)
// ---------------------------------------------------------------------------
function renderGameSetupPanel(box, model, send, opts = {}) {
    box.innerHTML = '';
    if (!model) return;
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const button = (cls, text, onClick, label) => {
        const b = mk('button', cls, text);
        b.type = 'button';
        if (label) b.setAttribute('aria-label', label);
        b.addEventListener('click', onClick);
        return b;
    };
    const stepper = (value, label, onMinus, onPlus, minusOff, plusOff, big) => {
        const wrap = mk('span', 'gs-stepper' + (big ? ' big' : ''));
        const minus = button('gs-step', '−', onMinus, 'Moins : ' + label);
        const plus = button('gs-step', '+', onPlus, 'Plus : ' + label);
        minus.disabled = !!minusOff;
        plus.disabled = !!plusOff;
        wrap.append(minus, mk('b', 'gs-value', value), plus);
        return wrap;
    };
    const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
    const title = text => box.appendChild(mk('div', 'gs-title', text));

    // Compositions prévues par l'auteur du quiz
    if (model.compositions && model.compositions.length) {
        title('Compositions prévues par le quiz');
        const list = mk('div', 'gs-presets gs-comps');
        model.compositions.forEach(c => {
            const b = button('gs-preset gs-comp' + (c.active ? ' active' : ''), c.name, () => send({ op: 'load', id: c.id }));
            b.setAttribute('aria-pressed', c.active ? 'true' : 'false');
            list.appendChild(b);
        });
        box.appendChild(list);
    }

    // Total et durée
    const head = mk('div', 'gs-total');
    const tl = mk('span', 'gs-total-label');
    tl.append(mk('strong', null, 'Questions de la partie'));
    const extra = model.perTheme.map(p => `${p.label} : ${p.count} par thème (${plural(p.themes, 'thème')})`);
    tl.append(mk('small', null, extra.length ? '+ ' + extra.join(' · ') : `sur ${model.maxTotal} disponibles`));
    head.append(tl, stepper(String(model.total), 'questions de la partie', () => send({ op: 'total', delta: -1 }), () => send({ op: 'total', delta: 1 }), model.total <= 1, model.total >= model.maxTotal, true));
    box.appendChild(head);
    const dur = mk('div', 'gs-total gs-duration');
    const dl = mk('span', 'gs-total-label');
    dl.append(mk('strong', null, 'Durée estimée'), mk('small', null, model.kind === 'editor' ? 'Avec 6 équipes ; − / + : le nombre de questions s\'ajuste' : '− / + : le nombre de questions s\'ajuste (par 5 minutes)'));
    dur.append(dl, stepper(`≈ ${model.minutes} min`, 'durée de la partie', () => send({ op: 'minutes', delta: -5 }), () => send({ op: 'minutes', delta: 5 }), model.minutes <= 5, model.total >= model.maxTotal, true));
    box.appendChild(dur);

    // Mots-clés
    if (model.tags && model.tags.length) {
        title('Mots-clés des questions');
        const tags = mk('div', 'gs-presets gs-tags');
        const any = model.tags.some(t => t.on);
        const all = button('gs-preset' + (!any ? ' active' : ''), 'Toutes', () => send({ op: 'tagsAll' }));
        all.setAttribute('aria-pressed', !any ? 'true' : 'false');
        tags.appendChild(all);
        model.tags.forEach(t => {
            const b = button('gs-preset gs-tag' + (t.on ? ' active' : ''), `${t.tag} · ${t.n}`, () => send({ op: 'tag', id: t.tag }));
            b.setAttribute('aria-pressed', t.on ? 'true' : 'false');
            tags.appendChild(b);
        });
        box.appendChild(tags);
        if (any) box.appendChild(mk('p', 'gs-note', 'Seules les questions qui portent au moins un de ces mots-clés sont tirées.'));
    }

    // Manches
    title(model.kind === 'base' ? 'Par manche (quiz de base)' : 'Par manche');
    const list = mk('div', 'gs-rows');
    model.rows.forEach(r => {
        const row = mk('div', 'gs-row' + (r.sub ? ' sub' : '') + (r.count === 0 ? ' off' : ''));
        const label = mk('span', 'gs-label');
        label.append(mk('span', null, r.label), mk('small', null, r.max === 0 ? 'aucune question avec ces mots-clés' : r.count === 0 ? 'retirée de la partie' : `${r.unit ? r.unit + ' · ' : ''}${r.max} dispo.`));
        row.append(label, stepper(String(r.count), r.label, () => send({ op: 'count', id: r.id, delta: -1 }), () => send({ op: 'count', id: r.id, delta: 1 }), r.count <= r.min, r.count >= r.max));
        list.appendChild(row);
    });
    box.appendChild(list);

    // Difficultés
    title('Difficulté des questions tirées');
    const presets = mk('div', 'gs-presets');
    model.presets.forEach(p => {
        const b = button('gs-preset' + (model.preset === p.id ? ' active' : ''), p.label, () => send({ op: 'preset', id: p.id }));
        b.setAttribute('aria-pressed', model.preset === p.id ? 'true' : 'false');
        presets.appendChild(b);
    });
    box.appendChild(presets);
    const diffs = mk('div', 'gs-diffs');
    DIFF_NAMES.forEach((name, i) => {
        const row = mk('div', 'gs-diff d' + (i + 1));
        const label = mk('span', 'gs-label');
        label.append(mk('span', null, name), mk('small', null, `≈ ${model.planned[i]} jouée${model.planned[i] > 1 ? 's' : ''} · ${model.avail[i]} dispo.`));
        const bar = mk('span', 'gs-bar');
        const fill = mk('i');
        fill.style.width = model.diff[i] + '%';
        bar.appendChild(fill);
        row.append(label, bar, stepper(model.diff[i] + ' %', name, () => send({ op: 'diff', index: i, delta: -10 }), () => send({ op: 'diff', index: i, delta: 10 }), model.diff[i] <= 0, model.diff[i] >= 100));
        diffs.appendChild(row);
    });
    box.appendChild(diffs);
    // Difficulté d'après les parties jouées
    const stats = mk('label', 'gs-switch' + (model.statsKnown ? '' : ' off'));
    const cb = mk('input');
    cb.type = 'checkbox';
    cb.checked = model.statsDiff;
    cb.disabled = !model.statsKnown && !model.statsDiff;
    cb.addEventListener('change', () => send({ op: 'stats' }));
    const st = mk('span');
    st.append(mk('b', null, "Difficulté d'après les parties jouées"),
        mk('small', null, model.statsKnown ? `${plural(model.statsKnown, 'question')} déjà assez jouée${model.statsKnown > 1 ? 's' : ''} sur cet ordinateur : réussie à 70 % ou plus = facile, 35 % ou moins = difficile. Les points ne changent pas.` : 'Pas encore assez de parties jouées avec ce quiz sur cet ordinateur.'));
    stats.append(cb, st);
    box.appendChild(stats);
    box.appendChild(mk('p', 'gs-note', "La répartition compte quand on pose moins de questions qu'il n'y en a : s'il manque des questions d'une difficulté, on complète avec la voisine."));

    // Aperçu des questions tirées (pas dans l'éditeur)
    if (model.preview !== undefined) {
        title('Questions tirées');
        if (!model.preview) {
            box.appendChild(mk('p', 'gs-note', 'Tirer les questions maintenant pour les voir, et en changer une avant de lancer. Ce tirage sera joué.'));
            box.appendChild(button('btn btn-secondary gs-preview-btn', 'Tirer et voir les questions', async () => {
                if (opts.confirmPreview && !(await opts.confirmPreview())) return;
                send({ op: 'preview' });
            }));
        } else {
            const pv = mk('div', 'gs-preview');
            model.preview.rounds.forEach(r => {
                const sec = mk('div', 'gs-pv-round');
                sec.appendChild(mk('div', 'gs-pv-title', `${r.title} · ${plural(r.items.length, 'question')}`));
                const ol = mk('ol', 'gs-pv-list');
                r.items.forEach(it => {
                    const li = mk('li', 'gs-pv-item');
                    const txt = mk('span', 'gs-pv-text');
                    const meta = [it.theme, it.type, DIFF_NAMES[it.diff - 1] ? DIFF_NAMES[it.diff - 1].replace(/s$/, '') : ''].filter(Boolean).join(' · ');
                    txt.append(mk('span', 'gs-pv-q', it.text), mk('small', 'gs-pv-a', (it.answer ? '→ ' + it.answer : '') + (meta ? (it.answer ? '  ·  ' : '') + meta : '')));
                    li.append(mk('i', 'gs-pv-d d' + it.diff), txt, button('gs-pv-swap', '↻', () => send({ op: 'swap', round: r.id, qid: it.qid }), 'Changer cette question : ' + it.text));
                    ol.appendChild(li);
                });
                sec.appendChild(ol);
                pv.appendChild(sec);
            });
            box.appendChild(pv);
            const acts = mk('div', 'gs-pv-actions');
            acts.append(button('btn btn-ghost', 'Refaire tout le tirage', () => send({ op: 'preview' })), button('btn btn-ghost', 'Masquer', () => send({ op: 'previewHide' })));
            box.appendChild(acts);
        }
    }

    if (model.touched) box.appendChild(button('btn btn-ghost gs-reset', model.kind === 'editor' ? 'Tout remettre à zéro' : 'Revenir au quiz tel quel', () => send({ op: 'reset' })));
}

// ---------------------------------------------------------------------------
// Écran de jeu : fenêtre « Composer la partie »
// ---------------------------------------------------------------------------
function openGameSetupDialog() {
    if (!canEditGameSetup()) return;
    closeGameSetupDialog();
    const back = document.createElement('div');
    back.className = 'ui-dialog-back gs-dialog-back';
    back.id = 'game-setup-dialog';
    const box = document.createElement('div');
    box.className = 'ui-dialog gs-dialog';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'gs-dialog-title');
    box.innerHTML = `<div class="gs-dialog-head"><h2 id="gs-dialog-title">Composer la partie</h2>
        <button type="button" class="btn btn-primary" id="gs-close">Terminé</button></div><div class="gs-panel" id="gs-panel"></div>`;
    back.appendChild(box);
    document.body.appendChild(back);
    back.addEventListener('click', e => { if (e.target === back) closeGameSetupDialog(); });
    box.querySelector('#gs-close').addEventListener('click', closeGameSetupDialog);
    refreshGameSetupDialog();
    box.querySelector('#gs-close').focus();
}

function closeGameSetupDialog() {
    const el = document.getElementById('game-setup-dialog');
    if (el) el.remove();
}

function refreshGameSetupDialog() {
    const panel = document.getElementById('gs-panel');
    if (!panel) return;
    const model = gameSetupModel();
    if (!model) { closeGameSetupDialog(); return; }
    // On garde le bouton qui avait le focus (clavier) après le nouveau rendu
    const focused = document.activeElement && panel.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') || document.activeElement.textContent : null;
    renderGameSetupPanel(panel, model, onGameSetupCommand, {
        // L'écran de jeu est souvent projeté : on prévient avant d'afficher les questions
        confirmPreview: () => (typeof uiDialog === 'function' && document.body.classList.contains('remote-on'))
            ? Promise.resolve(true)
            : uiDialog("Les questions et leurs réponses vont s'afficher sur cet écran. S'il est projeté, le public les verra (la télécommande les montre sans risque).", { ok: 'Afficher quand même' })
    });
    if (focused) {
        const again = [...panel.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') || b.textContent) === focused);
        if (again && !again.disabled) again.focus();
    }
}

document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.getElementById('game-setup-dialog')) { e.stopPropagation(); closeGameSetupDialog(); }
}, true);

// Résumé sur l'écran des règles (avec le bouton qui ouvre la fenêtre)
function gameSetupSummaryHtml() {
    const model = gameSetupModel();
    if (!model) return '';
    const comp = model.compositions.find(c => c.active);
    const preset = model.presets.find(p => p.id === model.preset);
    const diff = comp ? comp.name : preset ? preset.label : `${model.diff[0]} % faciles, ${model.diff[1]} % moyennes, ${model.diff[2]} % difficiles`;
    return `<button class="btn btn-secondary btn-lg gs-open" onclick="openGameSetupDialog()" title="Nombre de questions, durée, manches, mots-clés, difficulté">Composer la partie <small>${model.total} question${model.total > 1 ? 's' : ''}${model.perTheme.length ? ' + à la carte' : ''} · ≈ ${model.minutes} min · ${escapeHtml(diff)}</small></button>`;
}
