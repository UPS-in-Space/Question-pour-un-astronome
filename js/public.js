// js/public.js : le public (spectateurs sans équipe) vote et propose des questions
// ---------------------------------------------------------------------------
// Un spectateur ouvre la page des téléphones et choisit « Je suis dans le public » : pas d'équipe, pas de
// points. Il peut :
//   - voter : sur une question à choix (QCM, vrai ou faux, intrus), il répond comme les équipes ; sur une
//     question au buzzer, il parie sur l'équipe qui va trouver. À la révélation, l'écran compare le public
//     et les équipes ;
//   - proposer une question (et sa réponse). Elle n'apparaît nulle part sans l'animateur : la télécommande
//     la montre, l'animateur l'affiche à l'écran (pendant la pause, par exemple) ou la rejette.
// Réglages : Paramètres › Public (vote, questions), activés par défaut. Rien n'est gardé après la partie.
// ---------------------------------------------------------------------------
'use strict';

const publicConns = new Set();
let publicVote = null;      // { id, kind: 'choice' | 'team', q, choices, correct, votes: Map(conn → index), open, result }
let publicQs = [];          // [{ id, by, q, a, at }]
let publicShow = null;      // { id, answer: bool } question du public affichée à l'écran
let publicSeq = 0;
const PUBLIC_MAX = 200, PUBLIC_Q_MAX = 50, PUBLIC_Q_PER_CONN = 3;

function publicVoteOn() { return !!readSettings().publicVote; }
function publicQuestionsOn() { return !!readSettings().publicQuestions; }
function sendPublic(conn, msg) { safeSend(conn, msg); }
function broadcastPublic(msg) { publicConns.forEach(c => safeSend(c, msg)); }

// Messages des spectateurs (avant le reste du réseau)
const handleNetworkDataPublicBase = handleNetworkData;
window.handleNetworkData = function (conn, data) {
    if (!data || typeof data !== 'object') return;
    if (data.type === 'join_public') return onPublicJoin(conn, data);
    if (conn._public) {
        conn._seen = Date.now();
        if (data.type === 'pvote') onPublicVoteMsg(conn, data);
        else if (data.type === 'pquestion') onPublicQuestionMsg(conn, data);
        return;   // Un spectateur ne buzze pas, ne répond pas pour une équipe
    }
    return handleNetworkDataPublicBase(conn, data);
};

function onPublicJoin(conn, data) {
    if (!publicVoteOn() && !publicQuestionsOn()) { rejectJoin(conn, "Le public n'est pas ouvert pour cette partie."); return; }
    if (publicConns.size >= PUBLIC_MAX) { rejectJoin(conn, 'Le public est complet.'); return; }
    conn._public = true;
    conn._pubName = String(data.name || '').trim().slice(0, 20);
    conn._pubQs = 0;
    publicConns.add(conn);
    const drop = () => { publicConns.delete(conn); syncMaster(); };
    conn.on('close', drop);
    conn.on('error', drop);
    sendPublic(conn, { type: 'public_joined', v: APP_VERSION, features: { vote: publicVoteOn(), questions: publicQuestionsOn() }, title: customGame ? customGame.quiz.meta.title : '' });
    sendPublicState(conn);
    syncMaster();
}

// État envoyé à un spectateur : le vote en cours (ou son résultat)
function publicStateMsg(conn) {
    const v = publicVote;
    if (!v || !publicVoteOn()) return { type: 'pstate', vote: null, paused: !!pauseState, me: publicScoreOf(conn) };
    const mine = v.votes.has(conn) ? v.votes.get(conn) : null;
    return {
        type: 'pstate', paused: !!pauseState, me: publicScoreOf(conn),
        vote: { id: v.id, kind: v.kind, q: v.q, choices: v.choices, open: v.open, mine, result: v.result ? Object.assign({ correct: v.correct, ok: mine != null && mine === v.correct }, v.result) : null }
    };
}
// Bonnes réponses d'un spectateur et sa place dans le public (parmi ceux qui ont voté)
function publicScoreOf(conn) {
    if (!conn._pubN) return null;
    const ok = conn._pubOk || 0;
    const others = [...publicConns].filter(c => c._pubN);
    return { ok, n: conn._pubN, rank: 1 + others.filter(c => (c._pubOk || 0) > ok).length, of: others.length };
}
function sendPublicState(conn) { const m = publicStateMsg(conn); if (publicFinal) { m.final = true; m.vote = null; } sendPublic(conn, m); }
function broadcastPublicState() { publicConns.forEach(sendPublicState); }

// Ping des spectateurs (la connexion du téléphone se coupe sans nouvelles pendant 20 s)
setInterval(() => { const t = Date.now(); publicConns.forEach(c => safeSend(c, { type: 'ping', t })); }, 6000);

// ---------------------------------------------------------------------------
// VOTES
// ---------------------------------------------------------------------------
function publicVoteKey() { return outcomeKey(); }

function choiceVoteFromSim() {
    if (!sim || !sim.q) return null;
    const q = sim.q;
    if (sim.kind === 'truefalse') return { choices: ['Vrai', 'Faux'], correct: q.answer ? 0 : 1 };
    if (sim.multi) return null;   // Plusieurs bonnes réponses : pas de vote à un seul choix
    if (sim.type === 'qcm' && (sim.kind === 'qcm' || sim.kind === 'intrus' || sim.kind === 'skyid') && Array.isArray(q.choices)) {
        const order = Array.isArray(sim.choiceOrder) ? sim.choiceOrder : q.choices.map((c, i) => i);
        const list = order.map(i => q.choices[i]).filter(c => c && String(c.text || '').trim());
        return { choices: list.map(c => QuizFormat.plainText(c.text).slice(0, 80)), correct: list.findIndex(c => c.correct) };
    }
    return null;
}

// Question au buzzer : 4 propositions pour le public, la bonne réponse et 3 réponses d'autres questions du quiz
// (de longueur proche, chiffrées si la bonne l'est). null si la réponse est trop longue ou le quiz trop petit.
function publicAnswerPool() {
    const out = [];
    const add = q => { if (q && typeof q.a === 'string' && q.a) out.push(q.a); };
    if (typeof QUESTIONS === 'object' && QUESTIONS) {
        (QUESTIONS.phase1 || []).forEach(add);
        Object.values(QUESTIONS.phase2 || {}).forEach(l => (l || []).forEach(add));
        (QUESTIONS.phase3 || []).forEach(add);
    }
    if (customGame && customGame.quiz) customGame.quiz.rounds.forEach(r => QuizFormat.roundQuestions(r).forEach(add));
    else if (window.QUESTION_BANK) {
        (window.QUESTION_BANK.phase1 || []).forEach(add);
        Object.values(window.QUESTION_BANK.phase2 || {}).forEach(l => (l || []).forEach(add));
    }
    return out;
}
// Réponse affichée comme proposition : sans la précision finale entre parenthèses (« Un pulsar (ou étoile à neutrons) »)
function publicChoiceText(a) {
    const t = plainOf(a, 90);
    const short = t.replace(/\s*\([^()]*\)\s*$/, '').trim();
    return short.length >= 2 ? short : t;
}
function publicAnswerChoices(q) {
    const right = publicChoiceText(q && q.a);
    if (!right || right.length > 60) return null;
    const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    const digits = s => /\d/.test(s);
    const seen = new Set([norm(right)]);
    const cands = [];
    publicAnswerPool().forEach(a => {
        const t = publicChoiceText(a), k = norm(t);
        if (!t || t.length > 60 || !k || seen.has(k)) return;
        seen.add(k);
        cands.push({ t, s: Math.abs(t.length - right.length) / Math.max(8, right.length) + (digits(t) !== digits(right) ? 3 : 0) + Math.random() * 0.9 });
    });
    if (cands.length < 3) return null;
    cands.sort((a, b) => a.s - b.s);
    const choices = [right].concat(cands.slice(0, 3).map(c => c.t));
    for (let i = choices.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [choices[i], choices[j]] = [choices[j], choices[i]]; }
    return { choices, correct: choices.indexOf(right) };
}

// Nouvelle question à l'écran : un vote s'ouvre
function openPublicVoteIfNeeded() {
    if (!publicVoteOn()) { if (publicVote) { publicVote = null; broadcastPublicState(); } return; }
    const k = publicVoteKey();
    if (!k || currentScreen === 'tiebreak_q') { if (publicVote && publicVote.key !== k) { publicVote = null; broadcastPublicState(); } return; }
    if (publicVote && publicVote.key === k) return;
    let vote = null;
    if (currentScreen === 'sim_q') {
        const c = choiceVoteFromSim();
        if (c) vote = { kind: 'choice', q: QuizFormat.plainText(sim.q.q).slice(0, 240), choices: c.choices, correct: c.correct };
    } else if (['p1', 'p2_q', 'p3_q'].includes(currentScreen)) {
        const q = currentQuestionObject();
        const players = teams.filter(t => inDuel(t.name)).map(t => `${t.emoji} ${t.name}`);
        const ans = q && Number(readSettings().publicBuzzMode ?? 1) === 1 ? publicAnswerChoices(q) : null;
        if (ans) vote = { kind: 'answer', q: plainOf(q.q, 240), choices: ans.choices, correct: ans.correct };
        else if (q && players.length) vote = { kind: 'team', q: plainOf(q.q, 240), choices: players.concat(['Personne']), teamNames: teams.filter(t => inDuel(t.name)).map(t => t.name), correct: null };
    }
    publicVote = vote ? Object.assign(vote, { id: ++publicSeq, key: k, votes: new Map(), open: true, result: null }) : null;
    broadcastPublicState();
    syncMaster();
}

function onPublicVoteMsg(conn, data) {
    const v = publicVote;
    if (!v || !v.open || data.id !== v.id || !publicVoteOn()) { sendPublicState(conn); return; }
    const i = Number(data.choice);
    if (!Number.isInteger(i) || i < 0 || i >= v.choices.length) return;
    v.votes.set(conn, i);
    sendPublicState(conn);
    syncMaster();
}

function closePublicVote() {
    if (!publicVote || !publicVote.open) return;
    publicVote.open = false;
    broadcastPublicState();
    syncMaster();
}

// Réponse révélée : résultat du public, comparé aux équipes
function settlePublicVote() {
    const v = publicVote;
    if (!v || v.result || v.key !== publicVoteKey()) return;
    v.open = false;
    let teamsShare = null;
    if (v.kind === 'choice') {
        const res = sim && sim.results ? Object.values(sim.results) : [];
        if (res.length) teamsShare = res.filter(r => r.correct).length / res.length;
    } else if (v.kind === 'answer') {
        const out = qOutcomeKey === v.key ? qOutcome : {};
        v.teamFound = Object.keys(out).some(n => out[n].r === 'ok');
    } else {
        const out = qOutcomeKey === v.key ? qOutcome : {};
        const winner = Object.keys(out).find(n => out[n].r === 'ok');
        const i = winner ? v.teamNames.indexOf(winner) : -1;
        v.correct = i >= 0 ? i : v.choices.length - 1;   // « Personne »
    }
    const votes = [...v.votes.values()];
    const right = votes.filter(x => x === v.correct).length;
    // Score de chaque spectateur sur la partie
    v.votes.forEach((x, conn) => { conn._pubN = (conn._pubN || 0) + 1; if (x === v.correct) conn._pubOk = (conn._pubOk || 0) + 1; });
    const counts = v.choices.map((_, i) => votes.filter(x => x === i).length);
    v.result = { voters: votes.length, share: votes.length ? right / votes.length : null, teamsShare, counts };
    broadcastPublicState();
    if (votes.length) showPublicResult(v);
    syncMaster();
}

function showPublicResult(v) {
    const pct = x => Math.round(x * 100) + ' %';
    const r = v.result;
    let text, sub = `${r.voters} vote${r.voters > 1 ? 's' : ''} du public`;
    if (v.kind === 'choice' || v.kind === 'answer') {
        text = `🗳 Public : ${pct(r.share)} de bonnes réponses`;
        if (r.teamsShare != null) sub = `Équipes : ${pct(r.teamsShare)} · ` + sub;
    }
    else {
        const fav = r.counts.indexOf(Math.max(...r.counts));
        text = r.share >= 0.5 ? `🗳 Le public l'avait prédit : ${pct(r.share)} misaient sur ${v.choices[v.correct]}`
            : `🗳 Le public misait surtout sur ${v.choices[fav]} (${pct(r.counts[fav] / r.voters)})`;
    }
    let el = document.getElementById('public-result');
    if (!el) {
        el = document.createElement('div');
        el.id = 'public-result';
        el.className = 'public-result';
        el.setAttribute('role', 'status');
        document.body.appendChild(el);
    }
    // Sondage : la part du public sur chaque proposition, la bonne en vert
    const bars = v.kind === 'team' ? '' : `<div class="pr-bars">${v.choices.map((c, i) => {
        const p = r.voters ? Math.round(r.counts[i] / r.voters * 100) : 0;
        return `<div class="pr-bar${i === v.correct ? ' right' : ''}"><span class="pr-label">${escapeHtml(c)}</span><span class="pr-track"><i style="width:${p}%"></i></span><b>${p} %</b></div>`;
    }).join('')}</div>`;
    el.innerHTML = `<b>${escapeHtml(text)}</b>${bars}<small>${escapeHtml(sub)}</small>`;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(showPublicResult.t);
    showPublicResult.t = setTimeout(() => el.classList.remove('show'), 9000);
}

// Fin de partie : bilan du public à l'écran et sur chaque téléphone de spectateur
let publicFinal = false;
function showPublicFinal() {
    const voters = [...publicConns].filter(c => c._pubN);
    publicFinal = true;
    publicVote = null;
    broadcastPublicState();
    if (!voters.length || !publicVoteOn()) return;
    const ok = voters.reduce((s, c) => s + (c._pubOk || 0), 0), n = voters.reduce((s, c) => s + c._pubN, 0);
    const best = voters.reduce((b, c) => Math.max(b, (c._pubOk || 0)), 0);
    const bestN = voters.filter(c => (c._pubOk || 0) === best).length;
    let el = document.getElementById('public-result');
    if (!el) { el = document.createElement('div'); el.id = 'public-result'; el.className = 'public-result'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.innerHTML = `<b>🗳 Le public : ${Math.round(ok / n * 100)} % de bonnes réponses sur la partie</b><small>${voters.length} spectateur${voters.length > 1 ? 's' : ''} · meilleur score : ${best} bonne${best > 1 ? 's' : ''} réponse${best > 1 ? 's' : ''}${bestN > 1 ? ` (${bestN} ex æquo)` : ''}</small>`;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(showPublicResult.t);
    showPublicResult.t = setTimeout(() => el.classList.remove('show'), 12000);
}
gameHooks.after('showPodium', showPublicFinal);
// Nouvelle partie : scores du public remis à zéro
gameHooks.after('replayGame', () => { publicFinal = false; publicConns.forEach(c => { c._pubN = 0; c._pubOk = 0; }); broadcastPublicState(); });

gameHooks.after('afterRenderView', openPublicVoteIfNeeded);
gameHooks.after('triggerBuzzPopup', () => { if (publicVote && (publicVote.kind === 'team' || publicVote.kind === 'answer')) closePublicVote(); });   // Premier buzz : votes clos
gameHooks.after('closeSimAnswers', closePublicVote);
gameHooks.after('revealAnswer', settlePublicVote);
gameHooks.after('startPause', broadcastPublicState);
gameHooks.after('resumeFromPause', broadcastPublicState);

// ---------------------------------------------------------------------------
// QUESTIONS DU PUBLIC (validées par l'animateur)
// ---------------------------------------------------------------------------
function onPublicQuestionMsg(conn, data) {
    if (!publicQuestionsOn()) { sendPublic(conn, { type: 'pquestion_ack', ok: false, reason: "Les questions du public ne sont pas ouvertes." }); return; }
    const q = String(data.q || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const a = String(data.a || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    const by = (String(data.by || '').trim() || conn._pubName || 'Anonyme').slice(0, 20);
    if (q.length < 5 || !a) { sendPublic(conn, { type: 'pquestion_ack', ok: false, reason: 'Il faut une question et sa réponse.' }); return; }
    if (conn._pubQs >= PUBLIC_Q_PER_CONN || publicQs.length >= PUBLIC_Q_MAX) { sendPublic(conn, { type: 'pquestion_ack', ok: false, reason: 'Merci ! Vous avez déjà proposé assez de questions.' }); return; }
    conn._pubQs++;
    publicQs.push({ id: ++publicSeq, by, q, a, at: Date.now() });
    sendPublic(conn, { type: 'pquestion_ack', ok: true });
    if (typeof Sfx !== 'undefined') Sfx.play('pop');
    syncMaster();
}

function renderPublicShow() {
    let el = document.getElementById('public-q');
    const item = publicShow && publicQs.find(x => x.id === publicShow.id);
    if (!item) { if (el) el.remove(); publicShow = null; return; }
    if (!el) {
        el = document.createElement('div');
        el.id = 'public-q';
        el.className = 'public-q';
        document.body.appendChild(el);
    }
    el.innerHTML = `<div class="pq-box">
        <span class="eyebrow">Question du public · proposée par ${escapeHtml(item.by)}</span>
        <h2>${escapeHtml(item.q)}</h2>
        ${publicShow.answer ? `<div class="pq-answer"><span class="eyebrow">Réponse</span><b>${escapeHtml(item.a)}</b></div>` : ''}
    </div>`;
}

function publicQuestionAction(id, act) {
    const item = publicQs.find(x => x.id === id);
    if (!item) return;
    if (act === 'show') publicShow = { id, answer: false };
    else if (act === 'answer') publicShow = { id, answer: true };
    else if (act === 'close') publicShow = null;
    else if (act === 'reject' || act === 'done') {
        publicQs = publicQs.filter(x => x.id !== id);
        if (publicShow && publicShow.id === id) publicShow = null;
    }
    if (act === 'answer' && typeof Sfx !== 'undefined') Sfx.play('reveal');
    renderPublicShow();
    syncMaster();
}

// Télécommande
const handleMasterCommandPublicBase = handleMasterCommand;
window.handleMasterCommand = function (data) {
    if (data && data.action === 'publicQ') { publicQuestionAction(Number(data.id), String(data.act || '')); return; }
    return handleMasterCommandPublicBase(data);
};
const extrasMasterInfoPublicBase = extrasMasterInfo;
window.extrasMasterInfo = function () {
    const info = extrasMasterInfoPublicBase();
    const v = publicVote;
    info.publicCrowd = {
        count: publicConns.size,
        vote: v ? { kind: v.kind, open: v.open, voters: v.votes.size, choices: v.choices, counts: v.choices.map((_, i) => [...v.votes.values()].filter(x => x === i).length) } : null,
        questions: publicQs.map(x => ({ id: x.id, by: x.by, q: x.q, a: x.a })),
        showing: publicShow ? publicShow.id : null, answerShown: !!(publicShow && publicShow.answer)
    };
    return info;
};
