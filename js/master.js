const MASTER_SESSION_KEY = 'qpa_master_session';
let client=null, canSkip=false, p3PointerDown=false, transitionAction=null, transitionAlt=null;
// Vignettes des images d'un quiz personnalisé (reçues une seule fois chacune)
const thumbCache = new Map();
let settingsRendered = null;   // Réglages affichés (pour ne redessiner que s'ils changent)
let settingsTouchedAt = 0;
document.addEventListener('pointerdown', e => { if (e.target.closest && e.target.closest('#master-settings-body')) settingsTouchedAt = Date.now(); }, true);
// Temps pour répondre de l'équipe qui a la main
const mAnswer = { total: 0, deadline: 0, expired: false, handle: null };
// Lecture de la question en cours (option faux départ)
const mReading = { duration: 0, deadline: 0, handle: null };
// Retrait d'équipe : il faut appuyer deux fois (la 2e dans les 4 secondes)
let pendingRemoval = null;
let lastSync = null;

// Minuteur de la question (compté localement entre deux synchronisations)
const mTimer = { total: 0, remaining: 0, running: false, deadline: 0, expired: false, handle: null };

window.addEventListener('load', () => {
    const saved = storageGet(MASTER_SESSION_KEY);
    if (saved && saved.code && saved.pin) {
        document.getElementById('code-input').value = saved.code;
        document.getElementById('pin-input').value = saved.pin;
        startMaster(saved.code, saved.pin);
    }
});

function joinMaster(){
    const code=document.getElementById('code-input').value.trim();
    const pin=document.getElementById('pin-input').value.trim();
    if(!code || !pin) { setStatusMsg("Entrez le code du salon et le code télécommande."); return; }
    startMaster(code, pin);
}

function showMasterScreen(show){
    document.getElementById('login-screen').classList.toggle('is-hidden', show);
    document.getElementById('master-screen').classList.toggle('is-visible', show);
}

// Onglets : Jeu (commandes de l'instant), Équipes, Spéciaux, Paramètres. Les trois derniers sont des pages
// (#score-overlay, #specials-overlay, #settings-overlay) : openOverlay / closeOverlay passent d'un onglet à l'autre.
const TAB_PAGES = ['score-overlay', 'specials-overlay', 'settings-overlay'];
let currentTab = 'game';
function setTab(tab){
    if (tab !== 'game' && !TAB_PAGES.includes(tab)) tab = 'game';
    currentTab = tab;
    TAB_PAGES.forEach(id => { document.getElementById(id).style.display = id === tab ? 'flex' : 'none'; });
    document.querySelectorAll('.m-tab').forEach(b => {
        const on = b.dataset.tab === tab;
        b.classList.toggle('current', on);
        if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    document.body.dataset.tab = tab;
    if (tab === 'settings-overlay') { settingsRendered = null; renderMasterSettings(); }
    if (lastSync && tab === 'specials-overlay') renderSpecials(lastSync, true);
    if (lastSync && tab === 'score-overlay') renderScoreList(lastSync.teamsList);
    const page = TAB_PAGES.includes(tab) ? document.querySelector('#' + tab + ' .sheet') : document.getElementById('tab-game');
    if (page) page.scrollTop = 0;
}
function openOverlay(id){
    if (TAB_PAGES.includes(id)) { setTab(id); return; }
    document.getElementById(id).style.display = 'flex';
}
function closeOverlay(id){
    if (TAB_PAGES.includes(id)) { if (currentTab === id) setTab('game'); else document.getElementById(id).style.display = 'none'; return; }
    document.getElementById(id).style.display = 'none';
}
document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.m-tab');
    if (!b) return;
    setTab(b.dataset.tab === currentTab && b.dataset.tab !== 'game' ? 'game' : b.dataset.tab);
    if (navigator.vibrate) navigator.vibrate(10);
});

// Réponse masquée (télécommande posée à la vue des joueurs) : choix gardé sur ce téléphone
let answerHidden = (() => { try { return localStorage.getItem('qpa_answer_hidden') === '1'; } catch (e) { return false; } })();
function toggleAnswerHidden(){
    answerHidden = !answerHidden;
    try { localStorage.setItem('qpa_answer_hidden', answerHidden ? '1' : '0'); } catch (e) { }
    applyAnswerHidden();
}
function applyAnswerHidden(){
    const card = document.getElementById('answer-card');
    card.classList.toggle('answer-hidden', answerHidden);
    const b = document.getElementById('answer-eye');
    b.textContent = answerHidden ? 'Afficher' : 'Masquer';
    b.setAttribute('aria-pressed', String(answerHidden));
}
// Une réponse masquée se dévoile tant qu'on appuie dessus
document.addEventListener('pointerdown', e => { if (answerHidden && e.target.closest && e.target.closest('#answer-card .a-text, #answer-card .desc-box')) document.getElementById('answer-card').classList.add('peek'); });
['pointerup', 'pointercancel', 'pointerleave'].forEach(t => document.addEventListener(t, () => { const c = document.getElementById('answer-card'); if (c) c.classList.remove('peek'); }));

// Équipe sans téléphone ajoutée depuis la télécommande
function submitAddTeam(form){
    const name = form.elements.name.value.trim();
    if (!name) { form.elements.name.focus(); return; }
    if (masterSend({ type: 'master_cmd', action: 'addTeam', name })) { form.reset(); if (navigator.vibrate) navigator.vibrate(30); }
}

function startMaster(code, pin){
    if (client) client.stop();
    storageSet(MASTER_SESSION_KEY, { code, pin });
    setStatusMsg("Connexion en cours…");
    keepScreenAwake();

    client = createReconnectingClient({
        code,
        onOpen: () => client.send({ type: 'join_master', pin }),
        onData: (data) => {
            if (!data) return;
            if (data.type === 'master_joined') {
                if (data.v) checkAppVersion(data.v);
                document.body.classList.toggle('read-only', !!data.readOnly);
                showMasterScreen(true);
            } else if (data.type === 'master_denied') {
                client.stop(); client = null;
                storageRemove(MASTER_SESSION_KEY);
                showMasterScreen(false);
                setStatusMsg(data.locked ? `Trop d'essais : réessayez dans ${data.locked} s.` : "Code télécommande incorrect.");
            } else if (data.type === 'sync') { updateMasterUI(data); cmdFeedback('done'); }
            // L'écran de jeu sait ainsi que la télécommande est toujours là (écran épuré)
            else if (data.type === 'ping' && typeof data.t === 'number') client.send({ type: 'pong', t: data.t });
            else if (data.type === 'master_img' && typeof data.key === 'string' && typeof data.data === 'string' && data.data.startsWith('data:image/')) {
                thumbCache.set(data.key, data.data);
                if (lastSync) updateMasterUI(lastSync);
            }
        },
        onStatus: (status, attempt, diag) => {
            const dot = document.getElementById('conn-status');
            dot.dataset.status = status;
            const titles = { 'connected': 'Connecté', 'connecting': 'Connexion…', 'reconnecting': 'Reconnexion…', 'waiting-host': 'Salon introuvable', 'offline': 'Pas de réseau', 'error': 'Navigateur non compatible' };
            dot.title = titles[status] || status;
            const labels = { 'connecting': 'Connexion en cours…', 'reconnecting': 'Reconnexion…', 'waiting-host': "Salon introuvable, nouvel essai…", 'error': 'Navigateur non compatible.' };
            const help = connectionHelp(status, attempt, diag);
            if (help) setStatusMsg(help);
            else if (labels[status]) setStatusMsg(labels[status]);
        }
    });
    client.start();
}

function logoutMaster(){
    if (client) { client.stop(); client = null; }
    storageRemove(MASTER_SESSION_KEY);
    setTab('game');
    showMasterScreen(false);
    setStatusMsg('');
}

function setStatusMsg(text){ document.getElementById('status-msg').innerText = text; }

// Toutes les commandes passent par ici : « Envoyé… » tout de suite, « ✓ Fait » quand l'écran a répondu
let cmdWaiting = 0;
function masterSend(msg) {
    const ok = !!(client && client.send(msg));
    cmdFeedback(ok ? 'sent' : 'fail');
    return ok;
}
function cmdFeedback(state) {
    let el = document.getElementById('cmd-feedback');
    if (!el) { el = document.createElement('div'); el.id = 'cmd-feedback'; el.className = 'cmd-feedback'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    clearTimeout(cmdFeedback.t);
    if (state === 'sent') { cmdWaiting = Date.now(); el.textContent = 'Envoyé…'; el.dataset.state = 'sent'; }
    else if (state === 'done') { if (!cmdWaiting) return; cmdWaiting = 0; el.textContent = '✓ Fait'; el.dataset.state = 'done'; }
    else { cmdWaiting = 0; el.textContent = 'Pas de connexion avec l\'écran'; el.dataset.state = 'fail'; }
    el.classList.add('show');
    // Sans réponse de l'écran au bout de 4 s : on le dit
    if (state === 'sent') cmdFeedback.t = setTimeout(() => { if (cmdWaiting) { cmdWaiting = 0; el.textContent = "L'écran ne répond pas"; el.dataset.state = 'fail'; cmdFeedback.t = setTimeout(() => el.classList.remove('show'), 2500); } }, 4000);
    else cmdFeedback.t = setTimeout(() => el.classList.remove('show'), state === 'done' ? 1100 : 2500);
}

function sendCmd(action, isCorrect=null, extra=null){
    if(masterSend(Object.assign({type: 'master_cmd', action, isCorrect}, extra || {}))) {
        if(navigator.vibrate) navigator.vibrate(40);
    }
}

function sendTimerAdjust(dir) {
    if (masterSend({ type: 'master_cmd', action: 'timerAdjust', delta: dir }) && navigator.vibrate) navigator.vibrate(20);
}

async function requestRename(name) {
    const next = await uiPrompt(`Nouveau nom pour « ${name} » :`, name, { ok: 'Renommer', maxLength: 15 });
    if (next == null || !next.trim() || next.trim() === name) return;
    masterSend({ type: 'master_cmd', action: 'renameTeam', teamName: name, newName: next.trim() });
}

function sendBuzzFor(name) {
    if (masterSend({ type: 'master_cmd', action: 'buzzFor', teamName: name }) && navigator.vibrate) navigator.vibrate(40);
}

function sendScoreCmd(teamName, delta) {
    if(masterSend({type: 'master_cmd', action:'updateScore', teamName: teamName, delta: delta})) {
        if(navigator.vibrate) navigator.vibrate(30);
    }
}

// Passer une question ratée : deux appuis (le second dans les 4 secondes)
let discardArmedAt = 0;
function requestDiscard(){
    const btn = document.getElementById('btn-discard');
    if (Date.now() - discardArmedAt < 4000) {
        discardArmedAt = 0;
        btn.textContent = 'Passer la question'; btn.classList.remove('arming');
        sendCmd('discard');
        return;
    }
    discardArmedAt = Date.now();
    btn.textContent = 'Confirmer : passer ?'; btn.classList.add('arming');
    setTimeout(() => { if (Date.now() - discardArmedAt >= 3900) { btn.textContent = 'Passer la question'; btn.classList.remove('arming'); } }, 4000);
}

function requestSkip(){
    if(!canSkip) return;
    canSkip=false; updateSkipButton(); sendCmd('skip');
}

function updateSkipButton(){
    const btn=document.getElementById('btn-skip'), note=document.getElementById('skip-note');
    const revealed = !!(lastSync && lastSync.answerRevealed);
    btn.disabled=!canSkip;
    btn.hidden = !revealed;
    note.hidden = !revealed || canSkip;
    note.innerText = "Réponse révélée : la suite se lance depuis l'écran.";
}

function requestTransition(useAlt=false){
    const action = useAlt ? (transitionAlt && transitionAlt.action) : transitionAction;
    if(!action) return;
    transitionAction=null; transitionAlt=null;
    document.getElementById('btn-phase-transition').disabled=true;
    document.getElementById('btn-phase-alt').disabled=true;
    sendCmd(action);
}

function updateTimer(t){
    clearInterval(mTimer.handle); mTimer.handle=null;
    mTimer.total = (t && Number(t.total)) || 0;
    mTimer.remaining = (t && Number(t.remaining)) || 0;
    mTimer.running = !!(t && t.running) && mTimer.total > 0;
    mTimer.expired = !!(t && t.expired);
    mTimer.deadline = performance.now() + mTimer.remaining;
    if (mTimer.running) mTimer.handle = setInterval(renderTimer, 250);
    renderTimer();
}

function renderTimer(){
    const el=document.getElementById('m-timer');
    if(!mTimer.total){ el.hidden=true; return; }
    const rem = mTimer.running ? Math.max(0, mTimer.deadline - performance.now()) : mTimer.remaining;
    el.hidden=false;
    el.textContent = mTimer.expired ? 'Temps écoulé' : Math.ceil(rem/1000) + ' s' + (mTimer.running ? '' : ' · pause');
    el.className = 'm-timer' + (mTimer.expired ? ' expired' : (!mTimer.running ? ' paused' : (rem <= 5000 ? ' low' : '')));
}

function updateAnswerTimer(t){
    clearInterval(mAnswer.handle); mAnswer.handle=null;
    mAnswer.total = (t && Number(t.total)) || 0;
    mAnswer.expired = !!(t && t.expired);
    mAnswer.deadline = performance.now() + ((t && Number(t.remaining)) || 0);
    if (mAnswer.total && !mAnswer.expired) mAnswer.handle = setInterval(renderAnswerTimer, 200);
    renderAnswerTimer();
}

function renderAnswerTimer(){
    const el=document.getElementById('buzz-overlay-timer');
    const sheet=document.querySelector('#buzz-overlay .sheet');
    if(!mAnswer.total){ el.hidden=true; sheet.classList.remove('time-up'); return; }
    const rem = mAnswer.expired ? 0 : Math.max(0, mAnswer.deadline - performance.now());
    el.hidden=false;
    el.textContent = mAnswer.expired ? 'Temps écoulé : vous pouvez quand même valider' : Math.ceil(rem/1000) + ' s pour répondre';
    el.classList.toggle('expired', mAnswer.expired);
    sheet.classList.toggle('time-up', mAnswer.expired);
}

function updateReading(r){
    clearInterval(mReading.handle); mReading.handle=null;
    mReading.duration = (r && Number(r.duration)) || 0;
    mReading.deadline = performance.now() + ((r && Number(r.remaining)) || 0);
    if (mReading.duration) mReading.handle = setInterval(renderReading, 250);
    renderReading();
}

function renderReading(){
    if(!mReading.duration) return;
    const el=document.getElementById('m-timer');
    const rem=Math.max(0, mReading.deadline - performance.now());
    el.hidden=false;
    el.className='m-timer reading';
    el.textContent='Lecture ' + Math.ceil(rem/1000) + ' s';
}

function requestRemoveTeam(name){
    if (pendingRemoval && pendingRemoval.name === name && Date.now() < pendingRemoval.until) {
        pendingRemoval = null;
        if (masterSend({ type: 'master_cmd', action: 'removeTeam', teamName: name }) && navigator.vibrate) navigator.vibrate([40, 60, 40]);
    } else {
        pendingRemoval = { name, until: Date.now() + 4000 };
        setTimeout(() => { if (pendingRemoval && Date.now() >= pendingRemoval.until) { pendingRemoval = null; if (lastSync) renderScoreList(lastSync.teamsList); } }, 4100);
    }
    if (lastSync) renderScoreList(lastSync.teamsList);
}

const FS_LABELS = ['désactivé', 'doux', 'strict', 'verrouillé'];

// Scores et équipes : classement lisible (rang, avatar, score, écart), ±1 d'un appui ;
// toucher une équipe déplie sa gestion (±5, faux départ, renommer, buzzer pour elle, retirer)
const scoreOpen = new Set();
function renderScoreList(teamsList){
    if(!teamsList) return;
    const sList = document.getElementById('score-list');
    const sorted = [...teamsList].sort((a,b)=>b.score-a.score);
    [...scoreOpen].forEach(n => { if (!teamsList.some(t => t.name === n)) scoreOpen.delete(n); });
    const top = sorted.length ? Math.max(1, sorted[0].score) : 1;
    const online = teamsList.filter(t => t.online !== false).length;
    const sum = document.getElementById('score-summary');
    if (sum) sum.textContent = teamsList.length ? `${teamsList.length} équipe${teamsList.length > 1 ? 's' : ''} · ${online} connectée${online > 1 ? 's' : ''}` : 'Aucune équipe pour le moment';
    sList.innerHTML = '';
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    let rank = 0, prev = null;
    sorted.forEach((t, i) => {
        if (prev === null || t.score < prev) rank = i + 1;
        prev = t.score;
        const open = scoreOpen.has(t.name);
        const sv = lastSync && lastSync.survival ? lastSync.survival.lives.find(x => x.name === t.name) : null;
        const confirming = pendingRemoval && pendingRemoval.name === t.name && Date.now() < pendingRemoval.until;
        // Construit avec le DOM (et pas innerHTML) : un nom comme « L'Étoile » ne casse rien
        const row = el('div', 'score-row' + (open ? ' open' : '') + (rank <= 3 && t.score > 0 ? ' r' + rank : ''));
        row.classList.toggle('removing', !!confirming);
        const head = el('div', 'score-head');
        const who = el('button', 'score-who');
        who.type = 'button';
        who.setAttribute('aria-expanded', String(open));
        who.setAttribute('aria-label', (open ? 'Replier' : 'Gérer') + ' ' + t.name);
        who.append(el('span', 'score-rank', rank <= 3 && t.score > 0 ? ['🥇', '🥈', '🥉'][rank - 1] : String(rank)));
        const main = el('span', 'score-main');
        const name = el('span', 'score-name' + (t.online === false ? ' offline' : ''), (t.emoji ? t.emoji + ' ' : '') + t.name);
        if (sv) name.append(el('span', 'score-hearts' + (sv.lives ? '' : ' out'), sv.lives ? ' ❤' + sv.lives : ' 💔'));
        const gap = sorted[0].score - t.score;
        const sub = el('span', 'score-sub', t.online === false ? 'hors ligne' : i === 0 ? (sorted.length > 1 && sorted[1].score === t.score ? 'ex æquo en tête' : 'en tête') : (gap ? `à ${gap} pt${gap > 1 ? 's' : ''} de la tête` : 'ex æquo en tête'));
        const bar = el('span', 'score-bar');
        bar.style.setProperty('--w', Math.max(0, Math.min(100, t.score / top * 100)) + '%');
        main.append(name, sub, bar);
        who.append(main);
        who.addEventListener('click', () => { if (open) scoreOpen.delete(t.name); else scoreOpen.add(t.name); renderScoreList(lastSync ? lastSync.teamsList : teamsList); });
        const pts = el('span', 'score-pts', String(t.score));
        const quick = el('div', 'score-btns');
        [[-1, 'minus', '−1'], [1, 'plus', '+1']].forEach(([delta, cls, label]) => {
            const b = el('button', 'btn-tiny ' + cls, label);
            b.setAttribute('aria-label', (delta > 0 ? 'Ajouter un point à ' : 'Retirer un point à ') + t.name);
            b.addEventListener('click', () => sendScoreCmd(t.name, delta));
            quick.appendChild(b);
        });
        head.append(who, pts, quick);
        row.appendChild(head);

        const more = el('div', 'score-more');
        more.hidden = !open;
        const five = el('div', 'score-five');
        [[-10, 'minus', '−10'], [-5, 'minus', '−5'], [5, 'plus', '+5'], [10, 'plus', '+10']].forEach(([delta, cls, label]) => {
            const b = el('button', 'btn-tiny wide ' + cls, label);
            b.setAttribute('aria-label', (delta > 0 ? `Ajouter ${delta} points à ` : `Retirer ${-delta} points à `) + t.name);
            b.addEventListener('click', () => sendScoreCmd(t.name, delta));
            five.appendChild(b);
        });
        // « ± la question » : utile quand les questions valent beaucoup de points (barème en pourcentage)
        const qv = lastSync && lastSync.questionValue > 10 ? lastSync.questionValue : 0;
        if (qv) [[-1, 'minus', `− la question (${qv})`], [1, 'plus', `+ la question (${qv})`]].forEach(([sign, cls, label]) => {
            const b = el('button', 'btn-tiny wide q-value ' + cls, label);
            b.setAttribute('aria-label', (sign > 0 ? `Ajouter les ${qv} points de la question à ` : `Retirer les ${qv} points de la question à `) + t.name);
            b.addEventListener('click', () => { if (masterSend({ type: 'master_cmd', action: 'scoreQuestion', teamName: t.name, sign }) && navigator.vibrate) navigator.vibrate(30); });
            five.appendChild(b);
        });
        // Mode survie : vies de l'équipe, à rendre ou retirer
        let livesRow = null;
        if (sv) {
            livesRow = el('div', 'score-lives');
            const minus = el('button', 'btn-tiny minus', '−');
            minus.setAttribute('aria-label', 'Retirer une vie à ' + t.name);
            minus.disabled = sv.lives <= 0;
            minus.addEventListener('click', () => { if (masterSend({ type: 'master_cmd', action: 'survivalLife', teamName: t.name, delta: -1 }) && navigator.vibrate) navigator.vibrate(30); });
            const plus = el('button', 'btn-tiny plus', '+');
            plus.setAttribute('aria-label', 'Rendre une vie à ' + t.name);
            plus.addEventListener('click', () => { if (masterSend({ type: 'master_cmd', action: 'survivalLife', teamName: t.name, delta: 1 }) && navigator.vibrate) navigator.vibrate(30); });
            livesRow.append(el('span', 'lives-label', 'Vies'), minus, el('span', 'lives-hearts', sv.lives ? '❤'.repeat(sv.lives) : '💔 éliminée'), plus);
        }
        // Faux départ propre à l'équipe : un appui passe au mode suivant (général → désactivé → doux → strict)
        const fd = el('button', 'fd-btn' + (t.falseStartMode != null ? ' own' : ''));
        const general = lastSync && lastSync.settings ? lastSync.settings.falseStart : 0;
        fd.textContent = 'Faux départ : ' + (t.falseStartMode != null ? FS_LABELS[t.falseStartMode] : 'général (' + FS_LABELS[general] + ')');
        fd.setAttribute('aria-label', 'Changer le mode de faux départ de ' + t.name);
        fd.addEventListener('click', () => {
            const next = t.falseStartMode == null ? 0 : (t.falseStartMode === 3 ? null : t.falseStartMode + 1);
            if (masterSend({ type: 'master_cmd', action: 'setTeamFalseStart', teamName: t.name, mode: next }) && navigator.vibrate) navigator.vibrate(30);
        });
        const acts = el('div', 'score-acts');
        const ren = el('button', 'btn-tiny rename', '✎ Renommer');
        ren.setAttribute('aria-label', "Renommer l'équipe " + t.name);
        ren.addEventListener('click', () => requestRename(t.name));
        acts.appendChild(ren);
        if (t.online === false) {
            const bz = el('button', 'btn-tiny buzzfor', '🔔 Buzzer pour elle');
            bz.setAttribute('aria-label', 'Buzzer pour ' + t.name);
            bz.addEventListener('click', () => sendBuzzFor(t.name));
            acts.appendChild(bz);
        }
        const del = el('button', 'btn-tiny remove' + (confirming ? ' confirm' : ''), confirming ? 'Retirer ?' : '✕ Retirer');
        del.setAttribute('aria-label', confirming ? 'Confirmer le retrait de ' + t.name : "Retirer l'équipe " + t.name);
        del.addEventListener('click', () => requestRemoveTeam(t.name));
        acts.appendChild(del);
        more.append(five);
        if (livesRow) more.append(livesRow);
        more.append(fd, acts);
        row.appendChild(more);
        sList.appendChild(row);
    });
}

function updateMasterUI(data){
    lastSync = data;
    updateAnswerTimer(data.answerTimer);
    const names={p1:'Qualifications', p2_q:'À la carte', p3_q:'Jeu décisif', p2_cat:'Choix du thème', tiebreak:'Départage', pre_podium:'Fin de partie', podium:'Classement final', sim:'Question', c_intro:'Nouvelle manche', c_end:'Manche terminée'};
    // Quiz personnalisé : nom de la manche en cours
    const phaseName = (data.phaseLabel && ['p1','p2_q','p3_q','sim','c_intro','c_grid'].includes(data.phase)) ? data.phaseLabel : (names[data.phase]||'Préparation');
    document.getElementById('ui-phase').innerText=(data.practice ? 'Entraînement · ' : '') + phaseName;
    // Où en est la partie : manche k / n · question k / n
    const pr = data.progress || {};
    const sub = [pr.round ? `Manche ${pr.round.i} / ${pr.round.n}` : '', pr.q ? `Question ${pr.q.i} / ${pr.q.n}` : ''].filter(Boolean).join(' · ');
    const subEl = document.getElementById('ui-sub');
    subEl.hidden = !sub;
    subEl.textContent = sub;
    applyAnswerHidden();
    updateTimer(data.timer);
    updateReading(data.reading);
    document.getElementById('ui-question').innerHTML=data.question||'En attente…';
    const qImg=document.getElementById('ui-question-img');
    const imgSrc = typeof data.questionImg==='string' && data.questionImg ? data.questionImg
        : (typeof data.questionThumb==='string' && thumbCache.get(data.questionThumb)) || null;
    if(imgSrc){
        if(qImg.getAttribute('src')!==imgSrc){ qImg.onerror=()=>{ qImg.hidden=true; }; qImg.src=imgSrc; }
        qImg.hidden=false;
    } else { qImg.hidden=true; qImg.removeAttribute('src'); }
    document.getElementById('ui-answer').innerHTML=data.answer||'••••••••';

    const descBox=document.getElementById('ui-answer-description');
    const descText=document.getElementById('ui-answer-description-text');
    if(data.answerDescription){
        descText.innerHTML=data.answerDescription; descBox.style.display='block';
    } else {
        descBox.style.display='none'; descText.innerHTML='';
    }

    // Notes privées de l'animateur (quiz personnalisé), visibles dès l'affichage de la question
    const notesBox = document.getElementById('host-notes');
    notesBox.hidden = !data.hostNotes;
    document.getElementById('host-notes-text').innerHTML = data.hostNotes || '';

    // Rafraîchir la liste des scores dans la pop-up
    renderScoreList(data.teamsList);

    if (document.getElementById('settings-overlay').style.display === 'flex') renderMasterSettings();
    updateTools(data);
    renderTextReview(data.textReview);

    const answerRevealed = data.answerRevealed===true;
    canSkip = data.canSkip===true;   // Décidé par l'écran de jeu, quel que soit le type de question

    ['ctrl-standard', 'phase-transition', 'ctrl-p2', 'ctrl-p2-cat', 'ctrl-p3', 'buzz-overlay'].forEach(id => { document.getElementById(id).style.display = 'none'; });
    document.getElementById('btn-reveal').style.display = answerRevealed ? 'none' : 'flex';

    transitionAction = data.transitionAction || null;
    transitionAlt = data.transitionAlt || null;

    // Minuteur et annulation, sous les commandes
    const showTimerBtn = mTimer.total > 0 && !mTimer.expired && !data.buzzedTeam;
    const timerBtn = document.getElementById('btn-timer');
    timerBtn.style.display = showTimerBtn ? 'inline-flex' : 'none';
    timerBtn.innerText = mTimer.running ? 'Pause minuteur' : 'Reprendre minuteur';
    document.getElementById('btn-undo').style.display = data.canUndo ? 'inline-flex' : 'none';
    document.getElementById('btn-undo-overlay').style.display = data.canUndo ? 'inline-flex' : 'none';
    const showOpenNow = !!data.reading;
    document.getElementById('btn-open-now').style.display = showOpenNow ? 'inline-flex' : 'none';
    const showDiscard = !!data.canDiscard && !data.buzzedTeam;
    document.getElementById('btn-discard').style.display = showDiscard ? 'inline-flex' : 'none';
    document.getElementById('timer-adjust').style.display = showTimerBtn ? 'inline-flex' : 'none';
    document.getElementById('ctrl-extra').style.display = (showTimerBtn || showOpenNow) && !transitionAction ? 'flex' : 'none';
    const endBtn = document.getElementById('btn-end-round');
    endBtn.style.display = data.canEndRound ? 'inline-flex' : 'none';
    endBtn.onclick = () => armConfirm(endBtn, '⏭ Terminer la manche', 'Confirmer : terminer la manche ?', () => sendCmd('endRound'));
    document.getElementById('ctrl-danger').style.display = (data.canUndo || showDiscard || data.canEndRound) && !transitionAction ? 'flex' : 'none';
    renderGridCard(data.grid);
    renderCtrlHint(data);
    const offline = (data.teamsList || []).filter(t => t.online === false).length;
    const badge = document.getElementById('teams-badge');
    badge.hidden = !offline;
    badge.textContent = offline ? String(offline) : '';
    badge.title = offline ? `${offline} hors ligne` : '';
    renderTeamStrip(data);
    renderRulesNav(data.extras && data.extras.rules);
    renderLobbyCard(data.extras && data.extras.lobby);
    renderGuide(data.extras && data.extras.guide);
    renderPublicCard(data.extras && data.extras.publicCrowd);
    renderBuzzFor(data.buzzFor);
    renderNextPreview(data.nextPreview);
    renderRoundOrder(data.rounds);
    renderGameSetup(data.gameSetup);
    renderWheelCard(data.wheel);

    if (data.buzzedTeam) {
        document.getElementById('buzz-overlay').style.display='flex';
        document.getElementById('buzz-team-title').innerText = data.buzzedTeam;
    } 
    else if (transitionAction) {
        document.getElementById('phase-transition').style.display='block';
        document.getElementById('phase-transition-title').innerText=data.transitionTitle||'Transition';
        const tb = document.getElementById('btn-phase-transition');
        tb.innerText=data.transitionLabel||'Continuer'; tb.disabled=false;
        const alt = document.getElementById('btn-phase-alt');
        alt.style.display = transitionAlt ? 'flex' : 'none';
        alt.innerText = transitionAlt ? transitionAlt.label : ''; alt.disabled=false;
    }
    else if (data.phase==='p2_cat' && data.p2Cats) {
        document.getElementById('ctrl-p2-cat').style.display='block';
        document.getElementById('p2-cat-team-name').innerText = data.choosingTeamName || '';
        const grid = document.getElementById('p2-cat-grid');
        grid.innerHTML = '';
        data.p2Cats.forEach(cat => {
            const btn = document.createElement('button');
            btn.className = 'btn btn-cat btn-secondary';
            btn.innerText = cat.name;
            if (cat.disabled) btn.disabled = true;
            else btn.onclick = () => { if(masterSend({ type: 'master_cmd', action: 'chooseTheme', category: cat.name }) && navigator.vibrate) navigator.vibrate(30); };
            grid.appendChild(btn);
        });
    }
    else if (data.phase==='p2_q' && data.p2AwaitingAnswer) {
        document.getElementById('ctrl-p2').style.display='block';
        document.getElementById('p2-team-name').innerText=data.activeTeamName||'';
    }
    else if (data.grid && data.grid.picking) { /* la case se choisit dans la carte « Grille » */ }
    else if (data.phase==='p3_q') {
        document.getElementById('ctrl-p3').style.display='block';
        document.getElementById('ctrl-standard').style.display='block';
    }
    else { document.getElementById('ctrl-standard').style.display='block'; }

    updateSkipButton();
    applyPauseLock(data);
    updateDockMore(data);
}

// Partie en pause : rien ne se joue tant que l'animateur n'a pas repris (l'écran de jeu refuse aussi ces commandes)
function applyPauseLock(data) {
    const paused = !!data.paused;
    document.body.classList.toggle('is-paused', paused);
    document.getElementById('ctrl-paused').style.display = paused ? 'block' : 'none';
    if (!paused) return;
    ['ctrl-standard', 'phase-transition', 'ctrl-p2', 'ctrl-p2-cat', 'ctrl-p3', 'buzz-overlay', 'buzz-for'].forEach(id => { document.getElementById(id).style.display = 'none'; });
}

// Actions secondaires (téléphone) : repliées derrière « Plus », avec la liste de ce qu'il y a dedans
const DOCK_ITEMS = [['btn-open-now', 'ouvrir les buzzers'], ['btn-timer', 'minuteur'], ['tool-media', 'son / vidéo'], ['btn-undo', 'annuler'],
    ['btn-discard', 'passer la question'], ['btn-end-round', 'fin de manche'], ['tool-sound', 'son']];
let dockQuestion = null;
function toggleDockMore(force) {
    const open = typeof force === 'boolean' ? force : !document.body.classList.contains('dock-open');
    document.body.classList.toggle('dock-open', open);
    document.getElementById('dock-more-btn').setAttribute('aria-expanded', String(open));
    if (navigator.vibrate && typeof force !== 'boolean') navigator.vibrate(10);
}
function updateDockMore(data) {
    // Nouvelle question : on replie
    if (data.question !== dockQuestion) { dockQuestion = data.question; toggleDockMore(false); }
    const shown = id => {
        let el = document.getElementById(id);
        if (!el || el.style.display === 'none' || el.hidden) return false;
        for (let p = el.parentElement; p && p.id !== 'dock-more'; p = p.parentElement) if (p.style.display === 'none') return false;
        return true;
    };
    const items = DOCK_ITEMS.filter(([id]) => shown(id)).map(([, l]) => l);
    document.getElementById('dock-more-sum').textContent = items.length ? items.join(' · ') : '';
    document.getElementById('dock-more-btn').classList.toggle('has-undo', shown('btn-undo'));
}
// Toucher le minuteur de l'en-tête : pause / reprise du minuteur
function onHeaderTimer() {
    if (mTimer.total > 0 && !mTimer.expired && !(lastSync && lastSync.paused)) sendCmd('toggleTimer');
}

// Ce qu'il se passe, en une ligne, au-dessus de l'action principale
function renderCtrlHint(data) {
    const el = document.getElementById('ctrl-hint');
    const list = data.teamsList || [];
    const x = data.extras || {};
    let text = '', tone = '';
    if (data.paused) { text = '⏸ Partie en pause'; tone = 'warn'; }
    else if (data.buzzedTeam) text = '';
    else if (data.transitionAction) text = '';
    else if (data.grid && data.grid.picking) text = data.grid.control ? `${data.grid.control.emoji} ${data.grid.control.name} choisit une case` : 'Choisissez une case';
    else if (data.phase === 'sim' && !data.answerRevealed && x.simClosed) { text = '⏹ Réponses closes : révélez la réponse'; tone = 'ok'; }
    else if (data.phase === 'sim' && !data.answerRevealed) {
        const n = (x.answered || []).length;
        text = `✎ ${n} / ${list.length} ${n > 1 ? 'ont' : 'a'} répondu`;
        tone = n && n >= list.length ? 'ok' : '';
    }
    else if (data.reading) text = '📖 Lecture de la question… buzzers bientôt ouverts';
    else if (data.answerRevealed) { text = data.canSkip ? '✓ Réponse révélée : passez à la suite' : '✓ Réponse révélée'; tone = 'ok'; }
    else if (data.isQuestionActive && ['p1', 'p3_q', 'tiebreak', 'p2_q'].includes(data.phase)) text = '🔔 Buzzers ouverts';
    el.hidden = !text;
    el.textContent = text;
    el.dataset.tone = tone;
}

// Grille de catégories : choisir la case (sélection puis confirmation), donner la main
let gridSel = null;
function renderGridCard(g) {
    const card = document.getElementById('grid-card');
    card.hidden = !g;
    if (!g) { gridSel = null; return; }
    const title = document.getElementById('grid-title');
    const go = document.getElementById('grid-go');
    const board = document.getElementById('grid-board');
    const sig = JSON.stringify(g) + '|' + JSON.stringify(gridSel);
    if (card._sig === sig) return;
    card._sig = sig;
    if (!g.picking) {
        gridSel = null;
        const cur = g.cur && g.cols[g.cur.c] ? `${g.cols[g.cur.c].name} · ${g.cols[g.cur.c].cells[g.cur.r].pts} pts` : '';
        title.textContent = cur ? 'Grille · case en jeu : ' + cur : 'Grille';
    } else title.textContent = g.control ? `Grille · ${g.control.emoji} ${g.control.name} a la main` : 'Grille · choisissez une case';
    board.style.setProperty('--cols', String(g.cols.length));
    board.innerHTML = '';
    g.cols.forEach(col => { const h = document.createElement('div'); h.className = 'm-grid-theme'; h.textContent = col.name; board.appendChild(h); });
    const rows = Math.max(0, ...g.cols.map(c => c.cells.length));
    if (gridSel && !(g.cols[gridSel.c] && g.cols[gridSel.c].cells[gridSel.r] && !g.cols[gridSel.c].cells[gridSel.r].used)) gridSel = null;
    for (let r = 0; r < rows; r++) g.cols.forEach((col, c) => {
        const cell = col.cells[r];
        const b = document.createElement('button');
        b.type = 'button';
        if (!cell) { b.className = 'm-grid-cell empty'; b.disabled = true; board.appendChild(b); return; }
        const isCur = g.cur && g.cur.c === c && g.cur.r === r;
        b.className = 'm-grid-cell' + (cell.used ? ' used' : '') + (isCur ? ' cur' : '') + (gridSel && gridSel.c === c && gridSel.r === r ? ' selected' : '');
        b.textContent = cell.used ? (cell.by ? '✓' : '—') : String(cell.pts);
        if (cell.used && cell.by) b.title = cell.by;
        b.disabled = cell.used || !g.picking;
        b.addEventListener('click', () => { gridSel = { c, r }; renderGridCard(g); if (navigator.vibrate) navigator.vibrate(15); });
        board.appendChild(b);
    });
    go.hidden = !g.picking || !gridSel;
    if (gridSel) {
        go.textContent = `Jouer : ${g.cols[gridSel.c].name} · ${g.cols[gridSel.c].cells[gridSel.r].pts}`;
        go.onclick = () => { const s = gridSel; gridSel = null; masterSend({ type: 'master_cmd', action: 'gridPick', c: s.c, r: s.r }); if (navigator.vibrate) navigator.vibrate(30); };
    }
    const fold = document.getElementById('grid-hand-fold');
    fold.hidden = !g.picking;
    const hands = document.getElementById('grid-hands');
    hands.innerHTML = '';
    ((lastSync && lastSync.teamsList) || []).forEach(t => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip' + (g.control && g.control.name === t.name ? ' on' : '');
        b.textContent = `${t.emoji || ''} ${t.name}`;
        b.addEventListener('click', () => masterSend({ type: 'master_cmd', action: 'gridHand', teamName: t.name }));
        hands.appendChild(b);
    });
}

// Réglages : même panneau que sur l'écran de jeu (les nombres de questions se figent une fois la partie lancée)
function renderMasterSettings() {
    const body = document.getElementById('master-settings-body');
    if (!body || !lastSync || !lastSync.settings) return;
    const sig = JSON.stringify([lastSync.settings, lastSync.settingsLocked, lastSync.custom]);
    if (sig === settingsRendered) return;
    // L'animateur vient de toucher le panneau : on ne le redessine pas sous son doigt
    if (Date.now() - settingsTouchedAt < 1500 || body.querySelector('.step-btn:active')) return;
    settingsRendered = sig;
    const footer = document.createElement('div');
    footer.className = 'set-footer';
    footer.append(makeConfirmButton('Déconnecter la télécommande', 'Appuyer encore pour confirmer', logoutMaster, 'btn btn-secondary btn-block'));
    // Partie en cours : la recommencer ou revenir à l'accueil depuis la télécommande
    if (lastSync.settingsLocked && !document.body.classList.contains('read-only')) footer.append(dangerZone([
        ['Recommencer la partie', () => { masterSend({ type: 'master_cmd', action: 'replay', mode: 'same' }); closeOverlay('settings-overlay'); }],
        ["Revenir à l'accueil", () => { masterSend({ type: 'master_cmd', action: 'replay', mode: 'home' }); closeOverlay('settings-overlay'); }]
    ], "Scores remis à zéro. « Recommencer » : retour à l'inscription, mêmes équipes. « Accueil » : pour changer de quiz ; les téléphones restent connectés."));
    renderSettingsPanel(body, {
        values: lastSync.settings,
        isLocked: section => section.lockedInGame && !!lastSync.settingsLocked,
        isHidden: section => section.baseOnly && !!lastSync.custom,
        nav: document.getElementById('master-settings-nav'),
        onChange: (key, value) => {
            // Le panneau affiche déjà la nouvelle valeur : son retour par l'écran ne le redessine pas
            lastSync.settings = Object.assign({}, lastSync.settings, { [key]: value });
            settingsRendered = JSON.stringify([lastSync.settings, lastSync.settingsLocked, lastSync.custom]);
            if (SETTINGS_ITEMS.some(i => i.dependsOn === key)) { settingsRendered = null; settingsTouchedAt = 0; setTimeout(renderMasterSettings, 0); }
            masterSend({ type: 'master_cmd', action: 'updateSettings', [key]: value });
            if (navigator.vibrate) navigator.vibrate(15);
        },
        footer
    });
}

// Équipes sans téléphone : un bouton par équipe pendant une question à buzzer
function renderBuzzFor(list) {
    const box = document.getElementById('buzz-for');
    const el = document.getElementById('buzz-for-list');
    const names = Array.isArray(list) ? list : [];
    box.style.display = names.length ? 'block' : 'none';
    const sig = names.join('\n');
    if (el.dataset.sig === sig) return;
    el.dataset.sig = sig;
    el.innerHTML = '';
    names.forEach(n => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip';
        b.textContent = n;
        b.addEventListener('click', () => sendBuzzFor(n));
        el.appendChild(b);
    });
}

// Aperçu de la question suivante (une fois la réponse révélée)
function renderNextPreview(p) {
    const box = document.getElementById('next-preview');
    box.hidden = !p;
    if (!p) return;
    document.getElementById('next-preview-text').innerHTML = (p.q || '') + (p.a ? '<br><b>→ ' + p.a + '</b>' : '');
}

// Quiz personnalisé : ordre des manches, avant le lancement
function renderRoundOrder(titles) {
    const box = document.getElementById('round-order');
    const el = document.getElementById('round-order-list');
    box.hidden = !Array.isArray(titles);
    if (box.hidden) return;
    el.innerHTML = '';
    titles.forEach((t, i) => {
        const li = document.createElement('li');
        const label = document.createElement('span');
        label.textContent = t;
        li.appendChild(label);
        [[-1, '↑', 'Monter'], [1, '↓', 'Descendre']].forEach(([dir, txt, aria]) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn-tiny';
            b.textContent = txt;
            b.setAttribute('aria-label', aria + ' la manche ' + t);
            b.disabled = (i === 0 && dir < 0) || (i === titles.length - 1 && dir > 0);
            b.addEventListener('click', () => { masterSend({ type: 'master_cmd', action: 'moveRound', index: i, dir }); });
            li.appendChild(b);
        });
        el.appendChild(li);
    });
}

// Composition de la partie (écran des règles) : nombre de questions, manches, difficultés (js/game-setup.js)
function renderGameSetup(model) {
    const box = document.getElementById('game-setup');
    box.hidden = !model || typeof renderGameSetupPanel !== 'function';
    if (box.hidden) return;
    const json = JSON.stringify(model);
    if (box._last === json) return;
    box._last = json;
    const preset = model.presets.find(p => p.id === model.preset);
    document.getElementById('game-setup-sum').textContent = `${model.total} question${model.total > 1 ? 's' : ''}${model.perTheme.length ? ' + à la carte' : ''} · ${preset ? preset.label : 'difficulté sur mesure'}`;
    renderGameSetupPanel(document.getElementById('game-setup-panel'), model, cmd => masterSend(Object.assign({ type: 'master_cmd', action: 'gameSetup' }, cmd)));
}

// Roue des événements (js/wheel.js) : visible entre deux manches, ou pendant une manche en or
function renderWheelCard(w) {
    const box = document.getElementById('wheel-card');
    box.hidden = !w || !(w.can || w.spinning || w.goldLive);
    if (box.hidden) return;
    const btn = document.getElementById('wheel-spin');
    btn.hidden = !(w.can || w.spinning);
    btn.disabled = !!w.spinning;
    btn.textContent = w.spinning ? '🎡 La roue tourne…' : '🎡 Lancer la roue';
    document.getElementById('wheel-info').textContent = w.goldLive ? (w.multLive || 'Points multipliés pendant cette manche.')
        : w.spinning ? 'Regardez l’écran !' : 'Un événement tiré au sort avant la prochaine manche.';
    if (!btn._wired) {
        btn._wired = true;
        btn.addEventListener('click', () => { if (!btn.disabled) masterSend({ type: 'master_cmd', action: 'spinWheel' }); });
    }
}

// Réponse libre révélée : corriger une réponse (✓ ↔ ✗), les points suivent sur l'écran
function renderTextReview(list) {
    const box = document.getElementById('text-review');
    const el = document.getElementById('text-review-list');
    box.hidden = !Array.isArray(list) || !list.length;
    if (box.hidden) { el.innerHTML = ''; return; }
    el.innerHTML = '';
    list.forEach(r => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'review-btn ' + (r.ok ? 'ok' : 'ko');
        const mark = document.createElement('b');
        mark.textContent = r.ok ? '✓' : '✗';
        const who = document.createElement('span');
        who.textContent = r.team + ' : ' + r.answer;
        b.append(mark, who);
        b.addEventListener('click', () => { masterSend({ type: 'master_cmd', action: 'textVerdict', teamName: r.team }); });
        el.appendChild(b);
    });
}

// Outils de l'animateur : pause, question bonus, son / vidéo, effets sonores
function updateTools(data) {
    const show = (id, on) => { const el = document.getElementById(id); if (el) el.style.display = on ? 'inline-flex' : 'none'; };
    const started = !['', 'home'].includes(data.phase || '') || !!data.transitionAction && data.transitionAction !== 'startGame';
    show('tool-pause', started);
    document.getElementById('tool-pause').textContent = data.paused ? '▶ Reprendre' : '⏸ Pause';
    document.getElementById('tool-pause').setAttribute('aria-label', data.paused ? 'Reprendre la partie' : 'Mettre la partie en pause');
    document.getElementById('tool-pause').classList.toggle('active', !!data.paused);
    show('tool-media', !!data.hasMedia);
    const snd = document.getElementById('tool-sound');
    snd.textContent = data.sound ? '🔊 Son' : '🔇 Son coupé';
    snd.classList.toggle('active', !data.sound);
    document.getElementById('paused-banner').style.display = data.paused ? 'block' : 'none';
    updateExtrasTools(data);
}

// Règles du jeu à l'écran : toutes, ou une manche à la fois (cartes qui défilent)
// Guide de l'animateur : étape de la soirée, à dire, à faire (masquable, choix gardé sur ce téléphone)
let guideHidden = (() => { try { return localStorage.getItem('qpa_guide_hidden') === '1'; } catch (e) { return false; } })();
let lastGuide = null;
function setGuideHidden(on) {
    guideHidden = !!on;
    try { localStorage.setItem('qpa_guide_hidden', on ? '1' : '0'); } catch (e) { }
    renderGuide(lastGuide);
}
function renderGuide(g) {
    lastGuide = g;
    const card = document.getElementById('guide-card');
    const show = document.getElementById('guide-show');
    card.hidden = !g || guideHidden;
    show.hidden = !g || !guideHidden;
    if (!g || guideHidden) return;
    document.getElementById('guide-pos').textContent = `étape ${g.index + 1} sur ${g.steps.length}`;
    const ol = document.getElementById('guide-steps');
    ol.innerHTML = '';
    g.steps.forEach((label, i) => {
        const li = document.createElement('li');
        li.textContent = label;
        li.className = i < g.index ? 'done' : i === g.index ? 'now' : '';
        ol.appendChild(li);
    });
    const now = ol.children[g.index];
    if (now) ol.scrollLeft = Math.max(0, now.offsetLeft - 40);
    const say = document.getElementById('guide-say');
    say.hidden = !g.say;
    say.textContent = g.say ? `« ${g.say} »` : '';
    document.getElementById('guide-todo').textContent = g.todo || '';
}

// Public : spectateurs, vote en cours, questions proposées (à afficher ou à rejeter)
function renderPublicCard(p) {
    const card = document.getElementById('public-card');
    card.hidden = !p || (!p.count && !p.questions.length);
    if (card.hidden) return;
    document.getElementById('public-count').textContent = `${p.count} spectateur${p.count > 1 ? 's' : ''}`;
    const vote = document.getElementById('public-vote');
    vote.innerHTML = '';
    if (p.vote && p.vote.voters) {
        const total = p.vote.voters;
        vote.appendChild(Object.assign(document.createElement('small'), { textContent: `${p.vote.kind === 'team' ? 'Qui va trouver ?' : 'Réponses du public'} · ${total} vote${total > 1 ? 's' : ''}${p.vote.open ? '' : ' · clos'}` }));
        p.vote.choices.forEach((label, i) => {
            const row = document.createElement('div');
            row.className = 'pv-row';
            const pct = Math.round((p.vote.counts[i] || 0) / total * 100);
            row.innerHTML = `<span></span><i><b style="width:${pct}%"></b></i><em>${pct} %</em>`;
            row.firstChild.textContent = label;
            vote.appendChild(row);
        });
    }
    const qs = document.getElementById('public-qs');
    qs.innerHTML = '';
    p.questions.forEach(x => {
        const item = document.createElement('div');
        item.className = 'pq-item' + (p.showing === x.id ? ' showing' : '');
        const head = document.createElement('div');
        head.className = 'pq-text';
        head.innerHTML = '<b></b><small></small><span></span>';
        head.children[0].textContent = x.q;
        head.children[1].textContent = 'Réponse : ' + x.a;
        head.children[2].textContent = 'Proposée par ' + x.by;
        item.appendChild(head);
        const acts = document.createElement('div');
        acts.className = 'pq-acts';
        const add = (label, act, cls) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn-tiny ' + (cls || '');
            b.textContent = label;
            b.onclick = () => sendCmd('publicQ', null, { id: x.id, act });
            acts.appendChild(b);
        };
        if (p.showing === x.id) {
            if (!p.answerShown) add('Montrer la réponse', 'answer', 'plus');
            add('Fermer', 'close');
            add('Terminé', 'done');
        } else {
            add("Afficher à l'écran", 'show', 'plus');
            add('Rejeter', 'reject', 'minus');
        }
        item.appendChild(acts);
        qs.appendChild(item);
    });
}

// Écran d'attente (inscription des équipes) : afficher / masquer, compte à rebours
let lobbyLeftAt = null;
function renderLobbyCard(l) {
    const box = document.getElementById('lobby-card');
    box.hidden = !l;
    if (!l) return;
    document.getElementById('lobby-on-btn').classList.toggle('on', !!l.on);
    document.getElementById('lobby-off-btn').classList.toggle('on', !l.on);
    document.getElementById('lobby-m-row').hidden = !l.on;
    const chips = document.getElementById('lobby-m-chips');
    if (!chips.childElementCount) {
        [0, 2, 5, 10, 15].forEach(m => {
            const b = document.createElement('button');
            b.className = 'btn-tiny';
            b.textContent = m ? m + ' min' : 'Aucun';
            b.type = 'button';
            b.onclick = () => sendCmd('lobby', null, { minutes: m });
            chips.appendChild(b);
        });
    }
    lobbyLeftAt = l.on && l.left != null ? Date.now() + l.left : null;
    tickLobbyCard();
}
function tickLobbyCard() {
    const out = document.getElementById('lobby-left');
    if (!out) return;
    if (lobbyLeftAt == null) { out.textContent = ''; return; }
    const s = Math.ceil(Math.max(0, lobbyLeftAt - Date.now()) / 1000);
    out.textContent = s ? `Début dans ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Compte à rebours terminé';
}
setInterval(tickLobbyCard, 1000);

function renderRulesNav(r) {
    const box = document.getElementById('rules-nav');
    box.hidden = !r;
    if (!r) return;
    document.getElementById('rules-grid-btn').classList.toggle('on', !r.carousel);
    document.getElementById('rules-car-btn').classList.toggle('on', !!r.carousel);
    document.getElementById('rules-title').textContent = r.carousel ? r.title : `${r.count} manche${r.count > 1 ? 's' : ''}`;
    document.getElementById('rules-count').textContent = r.carousel ? `${r.index + 1} / ${r.count}` : 'Toutes les règles affichées';
    document.getElementById('rules-prev').disabled = r.carousel && r.index === 0;
    document.getElementById('rules-next').disabled = r.carousel && r.index >= r.count - 1;
}

// Équipes d'un coup d'œil : score, a buzzé, a répondu, hors ligne (toucher = fenêtre des scores)
function renderTeamStrip(data) {
    const box = document.getElementById('team-strip');
    const list = data.teamsList || [];
    box.hidden = !list.length;
    if (!list.length) return;
    const answered = new Set((data.extras && data.extras.answered) || []);
    const drafting = new Set((data.extras && data.extras.drafting) || []);
    const duel = (data.extras && data.extras.duel) || null;
    box.innerHTML = '';
    [...list].sort((a, b) => b.score - a.score).forEach(t => {
        const chip = document.createElement('button');
        chip.type = 'button';
        const st = !t.online ? 'offline' : data.buzzedTeam === t.name ? 'buzzed' : answered.has(t.name) ? 'answered' : drafting.has(t.name) ? 'drafting' : '';
        chip.className = 'team-chip' + (st ? ' ' + st : '') + (duel && !duel.includes(t.name) ? ' out' : '');
        const mark = { offline: '📵', buzzed: '🔔', answered: '✓', drafting: '✎' }[st] || '';
        chip.innerHTML = `<span class="tc-name"></span><b></b>${mark ? `<i aria-hidden="true">${mark}</i>` : ''}`;
        chip.querySelector('.tc-name').textContent = `${t.emoji || ''} ${t.name}`;
        chip.querySelector('b').textContent = t.score;
        chip.title = { offline: 'Hors ligne', buzzed: 'A buzzé', answered: 'A répondu', drafting: 'A choisi sans valider (comptera à la fin du temps)' }[st] || '';
        chip.onclick = () => openOverlay('score-overlay');
        box.appendChild(chip);
    });
}

// Paris, duel, données consommées (js/game-extras.js sur l'écran principal)
function updateExtrasTools(data) {
    const x = data.extras || {};
    const playing = !['', 'home', 'teams'].includes(data.phase || '') && !data.stand && (data.teamsList || []).length > 1;
    renderSpecials(data, playing);
    const net = document.getElementById('net-stats');
    if (x.net && x.net.connections) {
        const mb = b => (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + ' Mo';
        net.hidden = false;
        net.textContent = `Données : ${mb(x.net.total)}` + (x.net.relay ? ` · relais ${mb(x.net.relay)} (${x.net.relayed} tél.)` : ' · aucun relais');
    } else net.hidden = true;
}
// ---------------------------------------------------------------------------
// SPÉCIAUX : bonus ×2, paris, duel, jokers (panneau dédié)
// Sécurité : rien ne part d'un seul appui sur l'écran principal de la télécommande ; le panneau
// s'ouvre d'abord, les commandes envoient l'état voulu (un double appui ne l'inverse pas) et ce qui
// annule (pari, duel) demande un second appui dans les 4 secondes.
// ---------------------------------------------------------------------------
const duelPicked = new Set();
function openSpecials() {
    openOverlay('specials-overlay');
    if (lastSync) renderSpecials(lastSync, true);
}

// Second appui dans les 4 s pour confirmer ; le bouton dit ce qui va se passer
function armConfirm(btn, label, confirmLabel, fn) {
    if (btn.dataset.armed && Date.now() - Number(btn.dataset.armed) < 4000) {
        delete btn.dataset.armed; btn.classList.remove('arming'); btn.textContent = label; fn(); return;
    }
    btn.dataset.armed = String(Date.now());
    btn.classList.add('arming');
    btn.textContent = confirmLabel;
    setTimeout(() => { if (btn.dataset.armed && Date.now() - Number(btn.dataset.armed) >= 3900) { delete btn.dataset.armed; btn.classList.remove('arming'); btn.textContent = label; } }, 4000);
}

function renderSpecials(data, playing) {
    const x = data.extras || {};
    const sp = x.specials || {};
    const list = data.teamsList || [];
    const jokers = x.jokerKinds || [];
    const anyOn = sp.bonus || sp.bets || sp.duel || sp.allin || sp.sudden || sp.catchup || jokers.length;
    const tool = document.getElementById('tool-specials');
    tool.classList.toggle('dim', !((playing && anyOn) || x.bets || x.duel || data.bonus || x.sudden || x.catchup || data.survival));
    const active = (data.bonus ? 1 : 0) + (x.allin ? 1 : 0) + (x.bets ? 1 : 0) + (x.duel ? 1 : 0) + (x.sudden ? 1 : 0) + (x.catchup ? 1 : 0);
    const count = document.getElementById('specials-count');
    count.hidden = !active && !x.duelPick;
    count.textContent = x.duelPick ? '!' : String(active);
    tool.classList.toggle('active', !!active || !!x.duelPick);

    // Bande d'état au-dessus des commandes
    const pills = [];
    if (data.bonus) pills.push('<span class="sp-pill gold">×2 Bonus</span>');
    else if (x.planned === 'bonus') pills.push('<span class="sp-pill dim">×2 prévu (désactivé)</span>');
    if (x.allin) pills.push('<span class="sp-pill alert">×3 Tout ou rien</span>');
    else if (x.planned === 'allin' && !sp.allin) pills.push('<span class="sp-pill dim">×3 prévu (désactivé)</span>');
    if (x.sudden) pills.push(`<span class="sp-pill alert">💀 Mort subite${x.suddenScope === 'question' ? ' (question)' : ''}${x.eliminated && x.eliminated.length ? ' · ' + x.eliminated.length + ' éliminé' + (x.eliminated.length > 1 ? 's' : '') : ''}</span>`);
    if (x.catchup) pills.push(`<span class="sp-pill">🛟 Rattrapage${x.catchupScope === 'question' ? ' (question)' : ''}</span>`);
    if (x.bets) pills.push(`<span class="sp-pill">${x.finalBet ? 'Grand pari final · ' : ''}${x.bets.open ? `🎲 Paris ouverts · ${x.bets.count} / ${list.length}` : '🎲 Question pariée'}</span>`);
    else if (x.planned === 'bet') pills.push(`<span class="sp-pill dim">🎲 Pari prévu${sp.bets ? '' : ' (désactivé)'}</span>`);
    if (x.duel) pills.push(`<span class="sp-pill">⚔ ${escapeHtml(x.duel[0])} / ${escapeHtml(x.duel[1])}</span>`);
    else if (x.duelPick) pills.push('<span class="sp-pill alert">⚔ Choisir les équipes du duel</span>');
    const strip = document.getElementById('specials-strip');
    strip.hidden = !pills.length;
    strip.innerHTML = pills.join('');

    if (data.survival) {
        const alive = data.survival.lives.filter(l => l.lives > 0);
        pills.push(`<span class="sp-pill${data.survival.last ? ' alert' : ''}">❤ Survie · ${data.survival.last ? escapeHtml(data.survival.last) + ' seule en lice' : alive.length + ' en lice'}</span>`);
        strip.hidden = false;
        strip.innerHTML = pills.join('');
    }
    if (document.getElementById('specials-overlay').style.display !== 'flex') return;
    const $ = id => document.getElementById(id);
    $('sp-off').hidden = !!anyOn || !!data.survival;
    // Mode survie : vies de chaque équipe, fin de partie quand une seule reste en lice
    const sv = data.survival;
    $('sp-survival').hidden = !sv;
    if (sv) {
        const alive = sv.lives.filter(l => l.lives > 0);
        $('sp-survival-state').textContent = `${sv.max} vie${sv.max > 1 ? 's' : ''} au départ`;
        $('sp-survival-note').textContent = sv.last ? `${sv.last} est la dernière équipe en lice : terminez la partie, ou continuez.`
            : `${alive.length} équipe${alive.length > 1 ? 's' : ''} en lice. Une erreur (ou pas de réponse sur le téléphone) coûte une vie. Vies à rendre ou retirer : onglet Équipes.`;
        $('sp-survival-list').innerHTML = sv.lives.map(l => `<li><span>${escapeHtml((l.emoji || '') + ' ' + l.name)}</span><b>${l.lives ? '❤'.repeat(l.lives) : '💔 éliminée'}</b></li>`).join('');
        const end = $('sp-survival-end');
        end.hidden = !sv.last;
        end.onclick = () => armConfirm(end, 'Terminer la partie : podium', 'Confirmer : terminer la partie ?', () => sendCmd('survivalEnd'));
    }

    // Bonus ×2
    $('sp-bonus').hidden = !sp.bonus && !data.bonus;
    $('sp-bonus-state').textContent = data.bonus ? 'Activé' : '';
    $('sp-bonus-note').textContent = data.bonus ? 'Les points de cette question sont doublés.'
        : data.canBonus ? 'Double les points de la question affichée.' : 'Pendant une question, avant la réponse.';
    const bb = $('sp-bonus-btn');
    bb.disabled = !data.canBonus && !data.bonus;
    bb.textContent = data.bonus ? 'Retirer le bonus' : 'Doubler cette question';
    bb.onclick = () => sendCmd('bonus', null, { on: !data.bonus });

    // Tout ou rien ×3 (remplace le bonus ×2 s'il était mis)
    $('sp-allin').hidden = !sp.allin && !x.allin;
    $('sp-allin-state').textContent = x.allin ? 'Activé' : '';
    $('sp-allin-note').textContent = x.allin ? 'Points triplés ; une erreur coûte autant.'
        : data.canBonus ? 'Triple les points de la question affichée, mais une erreur coûte autant.' : 'Pendant une question, avant la réponse.';
    const ab = $('sp-allin-btn');
    ab.disabled = !data.canBonus && !x.allin;
    ab.textContent = x.allin ? 'Retirer le tout ou rien' : 'Tout ou rien sur cette question';
    ab.onclick = () => x.allin ? sendCmd('allin', null, { on: false })
        : armConfirm(ab, 'Tout ou rien sur cette question', 'Confirmer : tout ou rien ×3 ?', () => sendCmd('allin', null, { on: true }));

    // Mort subite, rattrapage : prévus par le quiz, ou lancés ici sur la question ou toute la manche
    liveSpecialCard('sudden', x, playing, {
        on: !!x.sudden, scope: x.suddenScope, enabled: !!sp.sudden, minTeams: 2, teams: list.length,
        idle: "Une erreur et l'équipe ne joue plus : sur la question affichée ou jusqu'à la fin de la manche.",
        active: (x.suddenScope === 'question' ? 'Sur cette question. ' : x.suddenScope === 'plan' ? 'Prévue par le quiz pour la manche. ' : 'Toute la manche. ')
            + (x.eliminated && x.eliminated.length ? 'Éliminés : ' + x.eliminated.join(', ') + '.' : "Personne n'est éliminé.")
    });
    liveSpecialCard('catchup', x, playing, {
        on: !!x.catchup, scope: x.catchupScope, enabled: !!sp.catchup, minTeams: 3, teams: list.length, blocked: !!(x.duel || x.duelPick),
        idle: 'Seule la moitié la moins bien classée joue : les autres regardent (au moins 3 équipes).',
        active: (x.catchupScope === 'question' ? 'Sur cette question. ' : x.catchupScope === 'plan' ? 'Prévu par le quiz pour la manche. ' : 'Toute la manche. ')
            + (x.catchup ? 'Jouent : ' + x.catchup.join(', ') + '.' : '')
    });

    // Paris
    $('sp-bets').hidden = !sp.bets && !x.bets;
    $('sp-bets-state').textContent = !x.bets ? '' : x.bets.open ? 'Mises ouvertes' : 'En jeu';
    $('sp-bets-note').textContent = !x.bets ? "Chaque équipe mise une partie de ses points depuis son téléphone : + la mise si elle a juste, − la mise sinon."
        : x.bets.open ? `${x.bets.count} / ${list.length} ont misé. Les mises se closent seules au premier buzz.` : 'Les mises sont réglées avec le résultat de la question.';
    $('sp-bets-list').innerHTML = x.bets ? list.map(t => `<li><span>${escapeHtml((t.emoji || '') + ' ' + t.name)}</span><b>${x.bets.stakes[t.name] != null ? x.bets.stakes[t.name] : '…'}</b></li>`).join('') : '';
    const betBtn = $('sp-bet-btn');
    betBtn.hidden = !!x.bets && !x.bets.open;
    betBtn.disabled = !x.bets && !(playing && list.length > 1);
    betBtn.textContent = !x.bets ? 'Ouvrir les paris' : 'Clore les mises';
    betBtn.onclick = () => sendCmd(!x.bets ? 'betOpen' : 'betClose');
    const betCancel = $('sp-bet-cancel');
    betCancel.hidden = !x.bets;
    betCancel.onclick = () => armConfirm(betCancel, 'Annuler le pari', 'Confirmer : annuler le pari ?', () => sendCmd('betCancel'));

    // Duel
    $('sp-duel').hidden = !sp.duel && !x.duel;
    $('sp-duel-state').textContent = x.duel ? 'En cours' : x.duelPick ? 'À choisir' : '';
    $('sp-duel-note').textContent = x.duel ? `${x.duel[0]} contre ${x.duel[1]} : les autres regardent.${x.duelFromRound ? ' Prévu par le quiz pour cette manche.' : ''}`
        : x.duelPick ? 'Cette manche se joue en duel : choisissez deux équipes.' : 'Seules deux équipes peuvent buzzer ou répondre.';
    const pick = $('sp-duel-pick');
    [...duelPicked].forEach(n => { if (!list.some(t => t.name === n)) duelPicked.delete(n); });
    pick.hidden = !!x.duel;
    pick.innerHTML = '';
    list.forEach(t => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-ghost' + (duelPicked.has(t.name) ? ' active' : '');
        b.textContent = `${t.emoji || ''} ${t.name}`;
        b.onclick = () => {
            if (duelPicked.has(t.name)) duelPicked.delete(t.name);
            else { if (duelPicked.size >= 2) duelPicked.delete([...duelPicked][0]); duelPicked.add(t.name); }
            renderSpecials(lastSync, playing);
        };
        pick.appendChild(b);
    });
    const go = $('sp-duel-go');
    go.hidden = !!x.duel;
    go.disabled = duelPicked.size !== 2;
    go.textContent = duelPicked.size === 2 ? `Lancer le duel : ${[...duelPicked].join(' contre ')}` : 'Lancer le duel (choisissez 2 équipes)';
    go.onclick = () => { if (duelPicked.size !== 2) return; masterSend({ type: 'master_cmd', action: 'duel', teams: [...duelPicked] }); duelPicked.clear(); };
    const stop = $('sp-duel-stop');
    stop.hidden = !x.duel;
    stop.onclick = () => armConfirm(stop, 'Fin du duel', 'Confirmer : fin du duel ?', () => sendCmd('duelStop'));

    // Jokers
    $('sp-jokers').hidden = !jokers.length;
    $('sp-jokers-list').innerHTML = list.map(t => {
        const left = (x.jokers || {})[t.name] || {};
        return `<li><span>${escapeHtml((t.emoji || '') + ' ' + t.name)}</span><b>${jokers.map(j => `<em class="${left[j.kind] ? '' : 'used'}" title="${escapeHtml(j.label)}">${j.icon} ${escapeHtml(j.label)} ×${left[j.kind] || 0}</em>`).join(' ')}</b></li>`;
    }).join('');
}

// Carte « Mort subite » ou « Rattrapage » : lancer sur la question ou la manche (second appui pour confirmer), arrêter
function liveSpecialCard(kind, x, playing, o) {
    const $ = id => document.getElementById(id);
    const name = kind === 'sudden' ? 'Mort subite' : 'Rattrapage';
    $('sp-' + kind).hidden = !o.enabled && !o.on;
    $('sp-' + kind + '-state').textContent = o.on ? 'Activé' : '';
    const enough = o.teams >= o.minTeams;
    $('sp-' + kind + '-note').textContent = o.on ? o.active : !enough ? `Il faut au moins ${o.minTeams} équipes.` : o.blocked ? 'Impossible pendant un duel.' : o.idle;
    const box = $('sp-' + kind + '-actions');
    box.innerHTML = '';
    const mk = (label, cls, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + cls; b.textContent = label; b.onclick = () => fn(b); box.appendChild(b); return b; };
    if (o.on) {
        mk('Arrêter', 'btn-ghost', b => armConfirm(b, 'Arrêter', `Confirmer : arrêter ?`, () => sendCmd(kind, null, { on: false })));
        return;
    }
    const can = playing && enough && !o.blocked;
    const q = mk('Cette question', 'btn-secondary', b => armConfirm(b, 'Cette question', `Confirmer : ${name.toLowerCase()} sur la question ?`, () => sendCmd(kind, null, { on: true, scope: 'question' })));
    const r = mk('Toute la manche', 'btn-secondary', b => armConfirm(b, 'Toute la manche', `Confirmer : ${name.toLowerCase()} sur la manche ?`, () => sendCmd(kind, null, { on: true, scope: 'round' })));
    q.disabled = !can;
    r.disabled = !can || !x.liveRound;
}

const btnP3 = document.getElementById('btn-p3-anim');
btnP3.addEventListener('pointerdown', (e) => { e.preventDefault(); if(p3PointerDown) return; p3PointerDown=true; if(btnP3.setPointerCapture) btnP3.setPointerCapture(e.pointerId); sendCmd('p3_down'); });
const stopP3 = (e) => { if(!p3PointerDown) return; e.preventDefault(); p3PointerDown=false; sendCmd('p3_up'); };
btnP3.addEventListener('pointerup', stopP3); btnP3.addEventListener('pointercancel', stopP3);
btnP3.addEventListener('lostpointercapture', () => { if(p3PointerDown){ p3PointerDown=false; sendCmd('p3_up'); } });