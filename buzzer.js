// buzzer.js : téléphone d'une équipe
const SESSION_KEY = 'qpa_player_session';
const PLAYER_ID_KEY = 'qpa_player_id';

let client = null;
let myTeamName = "";
let joined = false;
let sendingTimer = null;
let selectedTheme = null;   // Thème touché, pas encore validé
let themeSending = false;
// Quiz personnalisé, écran de réponse (key : ce qui est affiché, pour ne pas tout redessiner à chaque message identique)
let askState = { key: null, qid: null, kind: null, value: null, sending: false, zoom: 1, sendTimer: null };

// Fonctions activées par l'écran de jeu (réactions, jokers)
let features = { reactions: false, jokers: false };
// Dernière image reçue pour une question (l'écran ne l'envoie qu'une fois par téléphone)
let askImgCache = { ref: null, src: null };
const AVATAR_KEY = 'qpa_avatar';
const REACTIONS = ['👏', '🔥', '😮', '😂', '🤯', '❤️'];
let lastReactionAt = 0;
// Mode « Chacun pour soi » (quiz personnalisé) : on parle de joueur, pas d'équipe
const SOLO = new URLSearchParams(window.location.search).get('mode') === 'solo';

// Minuteur de la question (compté localement entre deux messages de l'écran)
const bzTimer = { total: 0, remaining: 0, running: false, deadline: 0, expired: false, handle: null };
// Temps pour répondre après un buzz (prioritaire sur le minuteur de la question)
const bzAnswer = { total: 0, deadline: 0, expired: false, team: null, handle: null };

// Identifiant unique et permanent de ce téléphone : permet de retrouver son équipe
// après une coupure, même si le nom est retapé différemment.
function getPlayerId() {
    let id = storageGet(PLAYER_ID_KEY);
    if (!id) { id = randomId(); storageSet(PLAYER_ID_KEY, id); }
    return id;
}

window.onload = function() {
    const codeParam = new URLSearchParams(window.location.search).get('code');
    const saved = storageGet(SESSION_KEY);
    applySoloWording();
    renderAvatarPicker();
    renderReactionBar();

    // Session précédente sur le même salon : on rejoint automatiquement
    if (saved && saved.code && saved.teamName && (!codeParam || codeParam === saved.code)) {
        document.getElementById('code-input').value = saved.code;
        document.getElementById('team-input').value = saved.teamName;
        startSession(saved.code, saved.teamName);
        return;
    }
    if (codeParam) {
        document.getElementById('code-input').value = codeParam;
        // On met directement le focus (le curseur) sur le nom d'équipe pour gagner du temps !
        document.getElementById('team-input').focus();
    }
};

function applySoloWording() {
    if (!SOLO) return;
    document.querySelector('label[for="team-input"]').textContent = 'Votre prénom';
    document.getElementById('team-input').placeholder = 'Camille';
    document.getElementById('btn-leave').textContent = 'Changer de nom';
}

// Choix de l'avatar (gardé pour les prochaines parties ; l'écran en donne un autre s'il est déjà pris)
function renderAvatarPicker() {
    const list = document.getElementById('avatar-list');
    if (!list) return;
    let current = storageGet(AVATAR_KEY);
    if (!AVATARS.includes(current)) current = null;
    list.innerHTML = '';
    [null, ...AVATARS].forEach(a => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'avatar-btn' + (a === current ? ' selected' : '');
        b.textContent = a || '🎲';
        b.title = a ? 'Choisir ' + a : 'Au hasard';
        b.setAttribute('aria-pressed', a === current ? 'true' : 'false');
        b.addEventListener('click', () => {
            if (a) storageSet(AVATAR_KEY, a); else storageRemove(AVATAR_KEY);
            renderAvatarPicker();
        });
        list.appendChild(b);
    });
}

// Barre de réactions (emojis qui s'affichent sur l'écran de jeu)
function renderReactionBar() {
    const bar = document.getElementById('react-bar');
    if (!bar) return;
    bar.innerHTML = '';
    REACTIONS.forEach((e, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'react-btn';
        b.textContent = e;
        b.setAttribute('aria-label', 'Réaction ' + e);
        b.addEventListener('click', () => {
            const now = Date.now();
            if (!client || now - lastReactionAt < 1500) return;
            lastReactionAt = now;
            client.send({ type: 'react', e: i });
            b.classList.remove('sent'); void b.offsetWidth; b.classList.add('sent');
            if (navigator.vibrate) navigator.vibrate(10);
        });
        bar.appendChild(b);
    });
    updateReactionBar();
}

function updateReactionBar() {
    const bar = document.getElementById('react-bar');
    if (bar) bar.hidden = !features.reactions || !joined;
}

function useJoker(kind) {
    if (!client) return;
    const msg = { type: 'joker', kind };
    if (kind === 'fifty') msg.qid = askState.qid;
    if (client.send(msg)) {
        document.querySelectorAll('.joker-btn').forEach(b => { b.disabled = true; });
        if (navigator.vibrate) navigator.vibrate([20, 40, 20]);
    }
}

function setSecondChance(on) {
    const b = document.getElementById('btn-joker-second');
    if (!b) return;
    b.hidden = !on;
    b.disabled = false;
}

function joinGame() {
    const code = document.getElementById('code-input').value.trim();
    const teamName = document.getElementById('team-input').value.trim().slice(0, 15);
    if (!code || !teamName) return;
    startSession(code, teamName);
}

function startSession(code, teamName) {
    if (client) client.stop();
    myTeamName = teamName;
    joined = false;
    showLoginError('');
    storageSet(SESSION_KEY, { code, teamName });
    keepScreenAwake();

    const btn = document.getElementById('btn-connect');
    btn.innerText = "Connexion...";
    btn.style.opacity = "0.7";

    client = createReconnectingClient({
        code,
        onOpen: () => client.send({ type: 'join', teamName: myTeamName, playerId: getPlayerId(), emoji: storageGet(AVATAR_KEY) || null, v: APP_VERSION }),
        onData: handleData,
        onStatus: updateConnectionBadge
    });
    client.start();
}

// Revenir à l'écran de connexion (changer d'équipe ou de salon)
function leaveGame() {
    if (!confirm("Quitter la partie sur ce téléphone ?")) return;
    resetToLogin('');
}

function resetToLogin(errorMessage) {
    if (client) { client.stop(); client = null; }
    joined = false;
    updateReactionBar();
    setSecondChance(false);
    storageRemove(SESSION_KEY);
    document.body.className = '';
    handleTimer({ total: 0 });
    handleAnswerTimer({ total: 0 });
    document.getElementById('bz-score').hidden = true;
    document.getElementById('buzzer-screen').style.display = 'none';
    document.getElementById('theme-screen').style.display = 'none';
    document.getElementById('podium-screen').style.display = 'none';
    document.getElementById('login-screen').style.display = 'flex';
    const btn = document.getElementById('btn-connect');
    btn.innerText = "Jouer";
    btn.style.opacity = "1";
    showLoginError(errorMessage);
}

function showLoginError(text) {
    const el = document.getElementById('login-error');
    el.innerText = text || '';
    el.style.display = text ? 'block' : 'none';
}

const STATUS_LABELS = {
    'connecting': ['', 'Connexion…'],
    'reconnecting': ['', 'Reconnexion…'],
    'waiting-host': ['', "En attente de l'écran de jeu…"],
    'connected': ['', 'Connecté'],
    'offline': ['', 'Pas de réseau'],
    'error': ['', 'Navigateur non compatible']
};

function updateConnectionBadge(status, attempt) {
    const label = (STATUS_LABELS[status] || ['', ''])[1];
    const badge = document.getElementById('conn-badge');
    badge.innerText = label;
    badge.className = 'conn-badge conn-' + status;

    const btn = document.getElementById('btn-connect');
    if (!joined && status === 'waiting-host') btn.innerText = "Salon introuvable, nouvel essai…";
    // Conseil concret tant qu'on n'a pas rejoint (sinon le badge suffit)
    if (!joined && document.getElementById('login-screen').style.display !== 'none') {
        const help = status === 'connected' ? '' : connectionHelp(status, attempt);
        if (help) showLoginError(help);
    }
    if (status !== 'connected' && joined) {
        // Hors ligne : on désactive le buzzer pour ne pas croire qu'un buzz est parti
        setBuzzerLocked('Hors ligne', 'Reconnexion');
        document.getElementById('status-text').innerText = 'Reconnexion…';
    }
}

function handleData(data) {
    if (!data || typeof data !== 'object') return;

    // Bouton « deuxième chance » : seulement tant que l'écran le propose
    if (['lock', 'unlock', 'listen', 'ask', 'ask_result', 'choose_theme', 'podium_result'].includes(data.type)) setSecondChance(data.type === 'lock' && data.joker === 'second');

    if (data.type === 'joined') {
        joined = true;
        if (data.v) checkAppVersion(data.v);
        updateReactionBar();
        if (typeof data.teamName === 'string') {
            myTeamName = data.teamName; // Nom officiel (orthographe de l'écran)
            const saved = storageGet(SESSION_KEY);
            if (saved) storageSet(SESSION_KEY, { ...saved, teamName: myTeamName });
        }
        document.getElementById('my-team-name').innerText = (typeof data.emoji === 'string' ? data.emoji + ' ' : '') + myTeamName;
        document.getElementById('login-screen').style.display = 'none';
        if (document.getElementById('podium-screen').style.display !== 'flex') {
            document.getElementById('buzzer-screen').style.display = 'flex';
        }
    }
    else if (data.type === 'join_rejected') {
        if (data.reason === 'removed') { teamRemoved(); return; }
        const messages = {
            name_taken: "Ce nom d'équipe est déjà utilisé par un autre téléphone. Choisissez-en un autre.",
            invalid: "Nom d'équipe invalide."
        };
        resetToLogin(messages[data.reason] || "Connexion refusée.");
    }
    else if (data.type === 'choose_theme') {
        renderThemeChoice(data);
    }
    else if (data.type === 'features') {
        features = { reactions: !!data.reactions, jokers: !!data.jokers };
        updateReactionBar();
    }
    else if (data.type === 'recap') {
        renderRecap(Array.isArray(data.items) ? data.items : []);
    }
    else if (data.type === 'ask') {
        // Image déjà reçue pour cette question : l'écran ne la renvoie pas
        if (typeof data.img === 'string' && data.imgRef) askImgCache = { ref: data.imgRef, src: data.img };
        else if (data.imgRef && askImgCache.ref === data.imgRef) data.img = askImgCache.src;
        renderAsk(data);
    }
    else if (data.type === 'ask_result') {
        renderAskResult(data);
    }
    else if (data.type === 'unlock') {
        showMainScreen('buzzer');
        clearTimeout(sendingTimer);
        setBuzzer('buzzer-ready', 'BUZZ', 'Appuyez !');
        document.getElementById('status-text').innerText = 'À vous de jouer !';
        if(navigator.vibrate) navigator.vibrate([30, 50, 30]); // Double petite vibration
    }
    else if (data.type === 'lock') {
        showMainScreen('buzzer');
        clearTimeout(sendingTimer);
        if(data.winner === myTeamName) {
            document.getElementById('status-text').innerHTML = '<span class="status-highlight">C\'est à vous !</span>';
            setBuzzer('buzzer-winner', 'Parlez', 'Vous avez la main');
            if(navigator.vibrate) navigator.vibrate(200); // Longue vibration pour le gagnant
        } else {
            const text = typeof data.winner === 'string' && data.winner ? data.winner : 'Bloqué';
            // hand = true : « winner » est le nom de l'équipe qui a la main
            document.getElementById('status-text').innerText = data.hand ? text + ' a la main' : text.replace(/^⏳\s*/, '');
            if (text.startsWith('⏳')) setBuzzerLocked('Reçu', 'En attente');
            else if (text.startsWith('Faux départ')) {
                setBuzzer('buzzer-locked buzzer-false-start', 'Faux départ', text.includes('patientez') ? 'Patientez' : 'Trop tôt !');
                if (navigator.vibrate) navigator.vibrate([300, 80, 300]);
            }
            else if (text.startsWith('Buzz en cours')) setBuzzerLocked('Buzz', 'Une équipe a buzzé');
            else setBuzzerLocked(typeof data.label === 'string' && data.label ? data.label : 'Bloqué');
        }
    }
    else if (data.type === 'timer') {
        handleTimer(data);
    }
    else if (data.type === 'answer_timer') {
        handleAnswerTimer(data);
    }
    else if (data.type === 'listen') {
        // Lecture de la question : appuyer maintenant est un faux départ
        showMainScreen('buzzer');
        clearTimeout(sendingTimer);
        setBuzzer('buzzer-listen', 'Écoutez', 'Attendez la fin');
        document.getElementById('status-text').innerText = 'Écoutez la question…';
    }
    else if (data.type === 'removed') {
        if (data.reason === 'newGame') {
            storageSet(PLAYER_ID_KEY, randomId());
            resetToLogin("Nouvelle partie ! Rejoignez-la avec un nom d'équipe.");
        } else teamRemoved();
    }
    else if (data.type === 'score') {
        const el = document.getElementById('bz-score');
        const score = Number(data.score) || 0;
        const rank = Number(data.rank) || 1;
        const rankText = (rank === 1 ? '1er' : rank + 'e') + (data.tied ? ' ex æquo' : '');
        el.innerHTML = '';
        const pts = document.createElement('strong');
        pts.textContent = score + ' pt' + (Math.abs(score) > 1 ? 's' : '');
        el.append(pts, document.createTextNode(' · ' + rankText + (data.total > 1 ? ' sur ' + data.total : '')));
        el.hidden = false;
    }
    else if (data.type === 'replay') {
        // Nouvelle partie avec les mêmes équipes : retour au buzzer
        document.getElementById('podium-screen').style.display = 'none';
        document.body.classList.remove('rank-1', 'rank-2', 'rank-3');
        showMainScreen('buzzer');
    }
    else if (data.type === 'podium_result') {
        handleTimer({ total: 0 });
        handleAnswerTimer({ total: 0 });
        document.getElementById('buzzer-screen').style.display = 'none';
        document.getElementById('theme-screen').style.display = 'none';
        document.getElementById('ask-screen').style.display = 'none';
        const podScreen = document.getElementById('podium-screen');
        const alreadyShown = podScreen.style.display === 'flex';
        podScreen.style.display = 'flex';

        const rText = document.getElementById('podium-rank-text');
        document.getElementById('podium-score-text').innerText = data.score + ' pt' + (data.score > 1 ? 's' : '');

        document.body.className = '';
        if (data.rank >= 1 && data.rank <= 3) document.body.classList.add('rank-' + data.rank);
        rText.innerText = data.rank === 1 ? '1er !' : data.rank + 'e';
        if(navigator.vibrate && !alreadyShown) navigator.vibrate([100, 100, 100, 100, 300]); // Célébration
    }
}

function handleTimer(d) {
    clearInterval(bzTimer.handle);
    bzTimer.handle = null;
    bzTimer.total = Number(d.total) || 0;
    bzTimer.remaining = Math.max(0, Number(d.remaining) || 0);
    bzTimer.running = !!d.running && bzTimer.total > 0;
    bzTimer.expired = !!d.expired;
    bzTimer.deadline = performance.now() + bzTimer.remaining;
    if (bzTimer.running) bzTimer.handle = setInterval(renderBzTimer, 200);
    renderBzTimer();
}

function handleAnswerTimer(d) {
    clearInterval(bzAnswer.handle);
    bzAnswer.handle = null;
    bzAnswer.total = Number(d.total) || 0;
    bzAnswer.expired = !!d.expired;
    bzAnswer.team = typeof d.team === 'string' ? d.team : null;
    bzAnswer.deadline = performance.now() + Math.max(0, Number(d.remaining) || 0);
    if (bzAnswer.total && !bzAnswer.expired) bzAnswer.handle = setInterval(renderBzTimer, 200);
    renderBzTimer();
}

// Équipe retirée par l'animateur : nouvel identifiant pour pouvoir rejouer volontairement
function teamRemoved() {
    storageSet(PLAYER_ID_KEY, randomId());
    resetToLogin("Votre équipe a été retirée de la partie par l'animateur. Vous pouvez rejoindre la partie avec un nom d'équipe.");
}

function renderBzTimer() {
    renderAskTimer();
    const wrap = document.getElementById('buzzer-wrapper');
    const num = document.getElementById('bz-timer');
    // Une équipe a la main : on affiche son temps pour répondre
    if (bzAnswer.total) {
        const rem = bzAnswer.expired ? 0 : Math.max(0, bzAnswer.deadline - performance.now());
        const mine = bzAnswer.team === myTeamName;
        wrap.style.setProperty('--p', (rem / (bzAnswer.total * 1000)).toFixed(4));
        wrap.classList.add('has-timer', 'timer-answer');
        wrap.classList.remove('timer-paused');
        wrap.classList.toggle('timer-low', !bzAnswer.expired);
        wrap.classList.toggle('timer-expired', bzAnswer.expired);
        num.hidden = false;
        num.textContent = bzAnswer.expired ? 'Temps écoulé' : (mine ? 'Répondez : ' : 'Réponse : ') + Math.ceil(rem / 1000) + ' s';
        return;
    }
    wrap.classList.remove('timer-answer');
    if (!bzTimer.total) {
        wrap.classList.remove('has-timer', 'timer-low', 'timer-paused', 'timer-expired');
        num.hidden = true;
        return;
    }
    const rem = bzTimer.running ? Math.max(0, bzTimer.deadline - performance.now()) : bzTimer.remaining;
    if (bzTimer.running && rem <= 0) { clearInterval(bzTimer.handle); bzTimer.handle = null; }
    wrap.style.setProperty('--p', (rem / (bzTimer.total * 1000)).toFixed(4));
    wrap.classList.add('has-timer');
    wrap.classList.toggle('timer-low', !bzTimer.expired && rem <= 5000);
    wrap.classList.toggle('timer-paused', !bzTimer.running && !bzTimer.expired);
    wrap.classList.toggle('timer-expired', bzTimer.expired);
    num.hidden = false;
    num.textContent = bzTimer.expired ? 'Temps écoulé' : Math.ceil(rem / 1000) + ' s';
}

// Écran principal pendant la partie : le buzzer, ou le choix du thème (manche 2)
function showMainScreen(which) {
    if (!joined || document.getElementById('podium-screen').style.display === 'flex') return;
    document.getElementById('buzzer-screen').style.display = which === 'buzzer' ? 'flex' : 'none';
    document.getElementById('theme-screen').style.display = which === 'theme' ? 'flex' : 'none';
    document.getElementById('ask-screen').style.display = which === 'ask' ? 'flex' : 'none';
    if (which !== 'ask') askState.key = null;
}

let themeTurnVibrated = false;
function renderThemeChoice(data) {
    // Vibration une seule fois quand c'est notre tour (le message est renvoyé à chaque changement)
    const isNewTurn = document.getElementById('theme-screen') && document.getElementById('theme-screen').style.display !== 'flex';
    if (isNewTurn) themeTurnVibrated = false;
    if (!themeTurnVibrated && !(typeof data.chosen === 'string' && data.chosen)) {
        themeTurnVibrated = true;
        if (navigator.vibrate) navigator.vibrate([60, 60, 60]);
    }
    showMainScreen('theme');
    themeSending = false;
    document.getElementById('theme-team-name').textContent = myTeamName;
    const list = document.getElementById('theme-list');
    const chosenEl = document.getElementById('theme-chosen');
    const btn = document.getElementById('btn-theme-validate');
    const title = document.getElementById('theme-title');

    // Thème validé : on attend que l'animateur lance le thème
    if (typeof data.chosen === 'string' && data.chosen) {
        selectedTheme = null;
        title.textContent = 'Thème choisi';
        list.hidden = true;
        chosenEl.hidden = false;
        chosenEl.textContent = data.chosen;
        btn.hidden = true;
        document.getElementById('theme-note').textContent = "L'animateur va lancer le thème.";
        return;
    }

    title.textContent = 'Choisissez votre thème';
    list.hidden = false;
    chosenEl.hidden = true;
    btn.hidden = false;
    const themes = Array.isArray(data.themes) ? data.themes : [];
    if (selectedTheme && !themes.some(t => t.name === selectedTheme && !t.disabled)) selectedTheme = null;
    list.innerHTML = '';
    themes.forEach(t => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'theme-btn' + (t.name === selectedTheme ? ' selected' : '');
        b.textContent = t.name;
        b.disabled = !!t.disabled;
        b.addEventListener('click', () => {
            if (themeSending) return;
            selectedTheme = t.name;
            list.querySelectorAll('.theme-btn').forEach(x => x.classList.toggle('selected', x === b));
            updateThemeValidate();
            if (navigator.vibrate) navigator.vibrate(15);
        });
        list.appendChild(b);
    });
    updateThemeValidate();
}

function updateThemeValidate() {
    const btn = document.getElementById('btn-theme-validate');
    btn.disabled = !selectedTheme || themeSending;
    btn.textContent = themeSending ? 'Envoi…' : 'Valider ce thème';
    document.getElementById('theme-note').textContent = selectedTheme ? 'Sélectionné : ' + selectedTheme : 'Touchez un thème, puis validez.';
}

// Le thème n'est envoyé qu'au bouton « Valider » (évite les erreurs de doigt)
function validateTheme() {
    if (!selectedTheme || !client || themeSending) return;
    if (client.send({ type: 'choose_theme', cat: selectedTheme })) {
        themeSending = true;
        updateThemeValidate();
        if (navigator.vibrate) navigator.vibrate(40);
        setTimeout(() => { if (themeSending) { themeSending = false; updateThemeValidate(); } }, 5000);
    }
}

function setBuzzer(stateClass, label, sub) {
    const b = document.getElementById('big-buzzer');
    b.className = stateClass;
    b.innerHTML = '<span class="bz-label"></span>' + (sub ? '<span class="bz-sub"></span>' : '');
    b.querySelector('.bz-label').textContent = label;
    if (sub) b.querySelector('.bz-sub').textContent = sub;
}

function setBuzzerLocked(label, sub) { setBuzzer('buzzer-locked', label, sub); }

function triggerBuzz(e) {
    if (e) e.preventDefault();
    const btn = document.getElementById('big-buzzer');
    if (!client || !(btn.classList.contains('buzzer-ready') || btn.classList.contains('buzzer-listen'))) return;

    if (client.send({ type: 'buzz' })) {
        // Rendu immédiat pour la sensation de vitesse avant même le retour réseau
        setBuzzerLocked('Envoi…');
        if(navigator.vibrate) navigator.vibrate(50);
        // Sans réponse de l'écran, on ne reste pas bloqué sur « ENVOI... »
        clearTimeout(sendingTimer);
        sendingTimer = setTimeout(() => {
            document.getElementById('status-text').innerText = 'Pas de réponse, vérifiez la connexion';
        }, 4000);
    }
}

const btnBuzz = document.getElementById('big-buzzer');
btnBuzz.addEventListener('touchstart', triggerBuzz, { passive: false });
btnBuzz.addEventListener('mousedown', triggerBuzz);

// ---------------------------------------------------------------------------
// Quiz personnalisé : questions où chacun répond sur son téléphone
// ---------------------------------------------------------------------------
const ASK_KINDS = { qcm: 'QCM', truefalse: 'Vrai ou faux', estimate: 'Estimation', image: "Placer sur l'image", order: "Remettre dans l'ordre", match: 'Associer', text: 'Réponse libre' };

function askEl(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
}

function renderAskTimer() {
    const el = document.getElementById('ask-timer');
    if (!el) return;
    if (!bzTimer.total) { el.hidden = true; return; }
    const rem = bzTimer.running ? Math.max(0, bzTimer.deadline - performance.now()) : bzTimer.remaining;
    el.hidden = false;
    el.textContent = bzTimer.expired ? 'Temps écoulé' : Math.ceil(rem / 1000) + ' s';
    el.classList.toggle('low', !bzTimer.expired && rem <= 5000);
}

function renderAsk(data) {
    showMainScreen('ask');
    if (document.getElementById('ask-screen').style.display !== 'flex') return;
    const status = data.answered ? 'answered' : (data.closed ? 'closed' : 'open');
    const key = [data.qid, status, data.img ? 1 : 0, Array.isArray(data.choices) ? data.choices.length : 0, data.joker || ''].join('|');
    if (askState.key === key) return;   // Rien de nouveau : on garde la sélection en cours
    if (askState.qid !== data.qid) { askState.value = null; askState.zoom = 1; }
    askState.key = key;
    askState.qid = data.qid;
    askState.kind = data.kind;
    askState.sending = false;
    clearTimeout(askState.sendTimer);

    document.getElementById('ask-kind').textContent = ASK_KINDS[data.kind] || 'Question';
    document.getElementById('ask-question').textContent = typeof data.question === 'string' ? data.question : '';
    const body = document.getElementById('ask-body');
    body.innerHTML = '';
    body.className = 'ask-body ask-' + data.kind;

    if (status === 'answered') {
        body.className += ' ask-done';
        body.append(askEl('div', 'ask-check', '✓'), askEl('strong', null, 'Réponse envoyée'), askEl('span', 'ask-mine', String(data.answered)), askEl('p', 'ask-note', 'Regardez l\'écran pour la suite.'));
        return;
    }
    if (status === 'closed') {
        body.className += ' ask-done';
        body.append(askEl('strong', null, 'Temps écoulé'), askEl('p', 'ask-note', 'Pas de réponse envoyée pour cette question.'));
        return;
    }
    if (navigator.vibrate) navigator.vibrate([30, 50, 30]);

    if (data.kind === 'qcm') {
        const list = askEl('div', 'ask-choices');
        (Array.isArray(data.choices) ? data.choices : []).forEach((c, pos) => {
            const b = askEl('button', 'ask-choice c' + (pos % 4));
            b.type = 'button';
            b.append(askEl('span', 'ask-letter', c.letter), askEl('span', null, c.text));
            b.addEventListener('click', () => sendAskAnswer(c.i, b));
            list.appendChild(b);
        });
        body.appendChild(list);
        if (data.joker === 'fifty') {
            const j = askEl('button', 'btn btn-ghost joker-btn', '🃏 Joker 50/50');
            j.type = 'button';
            j.addEventListener('click', () => { if (confirm('Utiliser votre joker 50/50 ? (une seule fois par partie)')) useJoker('fifty'); });
            body.appendChild(j);
        }
    } else if (data.kind === 'truefalse') {
        const list = askEl('div', 'ask-choices ask-tf');
        [[true, 'Vrai', 'c2'], [false, 'Faux', 'c3']].forEach(([v, label, c]) => {
            const b = askEl('button', 'ask-choice ' + c, label);
            b.type = 'button';
            b.addEventListener('click', () => sendAskAnswer(v, b));
            list.appendChild(b);
        });
        body.appendChild(list);
    } else if (data.kind === 'estimate') {
        const row = askEl('div', 'ask-estimate');
        const input = askEl('input', 'field');
        input.type = 'text';
        input.inputMode = 'decimal';
        input.autocomplete = 'off';
        input.placeholder = 'Votre valeur';
        input.enterKeyHint = 'send';
        row.appendChild(input);
        if (data.unit) row.appendChild(askEl('span', 'ask-unit', data.unit));
        const btn = askEl('button', 'btn btn-primary btn-block btn-lg', 'Valider');
        btn.type = 'button';
        btn.disabled = true;
        const parse = () => {
            const t = input.value.replace(/[\s\u202f\u00a0]/g, '').replace(',', '.');
            const n = t === '' ? NaN : Number(t);
            return Number.isFinite(n) ? n : null;
        };
        input.addEventListener('input', () => { btn.disabled = parse() === null; });
        const submit = () => { const n = parse(); if (n !== null) sendAskAnswer(n, btn); };
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
        btn.addEventListener('click', submit);
        body.append(row, btn);
        setTimeout(() => input.focus(), 50);
    } else if (data.kind === 'image' && data.variant === 'grid' && data.grid) {
        const { rows, cols } = data.grid;
        const grid = askEl('div', 'ask-grid' + (data.img ? ' on-image' : ''));
        grid.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
        if (data.img) grid.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
        const btn = askEl('button', 'btn btn-primary btn-block btn-lg', 'Valider');
        btn.type = 'button';
        btn.disabled = askState.value == null;
        for (let i = 0; i < rows * cols; i++) {
            const cell = askEl('button', 'ask-cell' + (askState.value === i ? ' selected' : ''), String.fromCharCode(65 + (i % cols)) + (Math.floor(i / cols) + 1));
            cell.type = 'button';
            cell.addEventListener('click', () => {
                askState.value = i;
                grid.querySelectorAll('.ask-cell').forEach(x => x.classList.toggle('selected', x === cell));
                btn.disabled = false;
                if (navigator.vibrate) navigator.vibrate(15);
            });
            grid.appendChild(cell);
        }
        btn.addEventListener('click', () => { if (askState.value != null) sendAskAnswer(askState.value, btn); });
        if (data.img) {
            // Image allégée sous la grille : les cases se choisissent directement dessus
            const board = askEl('div', 'ask-grid-board');
            const img = askEl('img');
            img.alt = '';
            img.src = data.img;
            img.draggable = false;
            board.append(img, grid);
            body.append(askEl('p', 'ask-note', 'Touchez la bonne case, puis validez.'), board, btn);
        } else {
            body.append(askEl('p', 'ask-note', "Choisissez la case sur l'écran, puis validez."), grid, btn);
        }
    } else if (data.kind === 'order' && Array.isArray(data.items)) {
        renderAskOrder(body, data.items);
    } else if (data.kind === 'match' && Array.isArray(data.left) && Array.isArray(data.right)) {
        renderAskMatch(body, data.left, data.right);
    } else if (data.kind === 'text') {
        const input = askEl('input', 'field ask-text');
        input.type = 'text';
        input.maxLength = 100;
        input.autocomplete = 'off';
        input.autocapitalize = 'off';
        input.spellcheck = false;
        input.placeholder = 'Votre réponse';
        input.enterKeyHint = 'send';
        const btn = askEl('button', 'btn btn-primary btn-block btn-lg', 'Valider');
        btn.type = 'button';
        btn.disabled = true;
        input.addEventListener('input', () => { btn.disabled = !input.value.trim(); });
        const submit = () => { if (input.value.trim()) sendAskAnswer(input.value.trim(), btn); };
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
        btn.addEventListener('click', submit);
        body.append(input, btn);
        setTimeout(() => input.focus(), 50);
    } else if (data.kind === 'image') {
        if (!data.img) {
            body.append(askEl('p', 'ask-note', "Chargement de l'image…"));
            return;
        }
        renderAskPin(body, data.img);
    }
}

// Remettre dans l'ordre : on touche les éléments dans l'ordre voulu (toucher un élément classé le retire)
function renderAskOrder(body, items) {
    if (!Array.isArray(askState.value)) askState.value = [];
    const placed = askEl('ol', 'ask-order-placed');
    const pool = askEl('div', 'ask-order-pool');
    const btn = askEl('button', 'btn btn-primary btn-block btn-lg', 'Valider');
    btn.type = 'button';
    const reset = askEl('button', 'btn btn-ghost', 'Recommencer');
    reset.type = 'button';
    const draw = () => {
        const chosen = askState.value;
        placed.innerHTML = '';
        pool.innerHTML = '';
        chosen.forEach(i => {
            const it = items.find(x => x.i === i);
            const li = askEl('li', 'ask-order-item placed');
            const b = askEl('button', null, it ? it.text : '?');
            b.type = 'button';
            b.addEventListener('click', () => { askState.value = chosen.filter(x => x !== i); draw(); });
            li.appendChild(b);
            placed.appendChild(li);
        });
        items.filter(it => !chosen.includes(it.i)).forEach(it => {
            const b = askEl('button', 'ask-order-item', it.text);
            b.type = 'button';
            b.addEventListener('click', () => { askState.value = chosen.concat(it.i); draw(); if (navigator.vibrate) navigator.vibrate(10); });
            pool.appendChild(b);
        });
        placed.hidden = !chosen.length;
        btn.disabled = chosen.length !== items.length;
        reset.hidden = !chosen.length;
    };
    btn.addEventListener('click', () => { if (askState.value.length === items.length) sendAskAnswer(askState.value.slice(), btn); });
    reset.addEventListener('click', () => { askState.value = []; draw(); });
    body.append(askEl('p', 'ask-note', 'Touchez les éléments du premier au dernier.'), placed, pool, btn, reset);
    draw();
}

// Associer : pour chaque élément de gauche, choisir son partenaire
function renderAskMatch(body, left, right) {
    if (!Array.isArray(askState.value) || askState.value.length !== left.length) askState.value = left.map(() => null);
    const list = askEl('div', 'ask-match');
    const btn = askEl('button', 'btn btn-primary btn-block btn-lg', 'Valider');
    btn.type = 'button';
    const update = () => { btn.disabled = askState.value.some(v => v == null); };
    left.forEach((label, li) => {
        const row = askEl('label', 'ask-match-row');
        row.appendChild(askEl('span', 'ask-match-left', label));
        const sel = askEl('select', 'field ask-match-select');
        const none = askEl('option', null, 'Choisir…');
        none.value = '';
        sel.appendChild(none);
        right.forEach(r => {
            const o = askEl('option', null, r.text);
            o.value = String(r.i);
            if (askState.value[li] === r.i) o.selected = true;
            sel.appendChild(o);
        });
        sel.addEventListener('change', () => { askState.value[li] = sel.value === '' ? null : Number(sel.value); update(); });
        row.appendChild(sel);
        list.appendChild(row);
    });
    btn.addEventListener('click', () => { if (askState.value.every(v => v != null)) sendAskAnswer(askState.value.slice(), btn); });
    body.append(list, btn);
    update();
}

// Placer une épingle : toucher l'image, zoom pour plus de précision, puis valider
function renderAskPin(body, src) {
    const zooms = askEl('div', 'ask-zooms');
    const scroller = askEl('div', 'ask-pin-scroll');
    const board = askEl('div', 'ask-pin-board');
    const img = askEl('img');
    img.alt = '';
    img.src = src;
    img.draggable = false;
    const mark = askEl('span', 'ask-pin-mark');
    board.append(img, mark);
    scroller.appendChild(board);
    const btn = askEl('button', 'btn btn-primary btn-block btn-lg', 'Valider');
    btn.type = 'button';

    const place = () => {
        const v = askState.value;
        mark.hidden = !v;
        if (v) { mark.style.left = (v.x * 100) + '%'; mark.style.top = (v.y * 100) + '%'; }
        btn.disabled = !v;
    };
    const setZoom = z => {
        const old = askState.zoom;
        // On garde le même centre de vue en changeant de zoom
        const cx = (scroller.scrollLeft + scroller.clientWidth / 2) / (scroller.scrollWidth || 1);
        const cy = (scroller.scrollTop + scroller.clientHeight / 2) / (scroller.scrollHeight || 1);
        askState.zoom = z;
        board.style.width = (z * 100) + '%';
        zooms.querySelectorAll('button').forEach(b => b.classList.toggle('active', Number(b.dataset.z) === z));
        if (old !== z) requestAnimationFrame(() => {
            const v = askState.value;
            const fx = v ? v.x : cx, fy = v ? v.y : cy;
            scroller.scrollLeft = fx * scroller.scrollWidth - scroller.clientWidth / 2;
            scroller.scrollTop = fy * scroller.scrollHeight - scroller.clientHeight / 2;
        });
    };
    [1, 2, 4].forEach(z => {
        const b = askEl('button', 'btn btn-ghost', '×' + z);
        b.type = 'button';
        b.dataset.z = z;
        b.addEventListener('click', () => setZoom(z));
        zooms.appendChild(b);
    });
    board.addEventListener('click', e => {
        const r = img.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        if (x < 0 || x > 1 || y < 0 || y > 1) return;
        askState.value = { x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 };
        place();
        if (navigator.vibrate) navigator.vibrate(15);
    });
    btn.addEventListener('click', () => { if (askState.value) sendAskAnswer(askState.value, btn); });
    body.append(askEl('p', 'ask-note', "Touchez l'image pour placer votre réponse, puis validez."), zooms, scroller, btn);
    setZoom(askState.zoom || 1);
    place();
}

function sendAskAnswer(value, btn) {
    if (!client || askState.sending || askState.qid == null) return;
    if (!client.send({ type: 'answer', qid: askState.qid, value })) return;
    askState.sending = true;
    document.querySelectorAll('#ask-body button, #ask-body input').forEach(el => { el.disabled = true; });
    if (btn) btn.classList.add('sending');
    if (navigator.vibrate) navigator.vibrate(40);
    // Sans réponse de l'écran, on peut réessayer
    askState.sendTimer = setTimeout(() => {
        askState.sending = false;
        document.querySelectorAll('#ask-body button, #ask-body input').forEach(el => { el.disabled = false; });
        if (btn) btn.classList.remove('sending');
    }, 4000);
}

// Fin de partie : rappel de chaque question, de la réponse et du résultat de l'équipe
function renderRecap(items) {
    const box = document.getElementById('recap');
    if (!box) return;
    box.innerHTML = '';
    box.hidden = !items.length;
    if (!items.length) return;
    const good = items.filter(i => i.r === 'ok').length;
    const head = askEl('div', 'recap-head');
    head.append(askEl('span', 'eyebrow', 'Votre partie'), askEl('strong', null, `${good} bonne${good > 1 ? 's' : ''} réponse${good > 1 ? 's' : ''} sur ${items.length}`));
    box.appendChild(head);
    const list = askEl('ol', 'recap-list');
    items.forEach(it => {
        const li = askEl('li', 'recap-item ' + (it.r === 'ok' ? 'ok' : it.r === 'ko' ? 'ko' : 'none'));
        const det = document.createElement('details');
        const sum = document.createElement('summary');
        sum.append(askEl('span', 'recap-mark', it.r === 'ok' ? '✓' : it.r === 'ko' ? '✗' : '•'), askEl('span', 'recap-q', String(it.q || '')));
        if (it.p > 0) sum.append(askEl('b', 'recap-pts', '+' + it.p));
        det.appendChild(sum);
        if (it.a) det.appendChild(askEl('p', 'recap-a', 'Réponse : ' + it.a));
        if (it.d) det.appendChild(askEl('p', 'recap-d', String(it.d)));
        li.appendChild(det);
        list.appendChild(li);
    });
    box.appendChild(list);
}

function renderAskResult(data) {
    showMainScreen('ask');
    if (document.getElementById('ask-screen').style.display !== 'flex') return;
    // Les points font partie de la clé : une correction du maître du jeu redessine le résultat
    const key = [data.qid, 'result', data.points, data.correct ? 1 : 0].join('|');
    if (askState.key === key) return;
    askState.key = key;
    askState.sending = false;
    clearTimeout(askState.sendTimer);
    const body = document.getElementById('ask-body');
    body.innerHTML = '';
    const pts = Number(data.points) || 0;
    body.className = 'ask-body ask-done ask-result ' + (pts > 0 ? 'good' : 'bad');
    body.append(askEl('div', 'ask-check', pts > 0 ? '✓' : '✗'));
    body.append(askEl('strong', null, pts > 0 ? '+' + pts + ' pt' + (pts > 1 ? 's' : '') : (data.answered ? 'Raté !' : 'Pas de réponse')));
    if (data.mine) body.append(askEl('span', 'ask-mine', 'Votre réponse : ' + data.mine));
    if (data.answer) body.append(askEl('span', 'ask-answer', 'Réponse : ' + data.answer));
    if (navigator.vibrate) navigator.vibrate(pts > 0 ? [60, 60, 120] : 150);
}

// ---------------------------------------------------------------------------
// CLAVIER VIRTUEL : on garde le champ et le bouton d'envoi visibles
// ---------------------------------------------------------------------------
(function () {
    const isField = el => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['button', 'checkbox', 'radio', 'submit'].includes(el.type)));
    function revealSend() {
        const el = document.activeElement;
        if (!isField(el)) return;
        const box = el.closest('.ask-body, form, .login-card, .card') || el.parentElement;
        const send = box && box.querySelector('.btn-primary');
        (send || el).scrollIntoView({ block: 'end', behavior: 'smooth' });
    }
    document.addEventListener('focusin', e => {
        if (!isField(e.target)) return;
        document.body.classList.add('kbd-open');
        setTimeout(revealSend, 350); // le clavier met un instant à s'ouvrir
    });
    document.addEventListener('focusout', () => setTimeout(() => { if (!isField(document.activeElement)) document.body.classList.remove('kbd-open'); }, 100));
    if (window.visualViewport) window.visualViewport.addEventListener('resize', () => { if (document.body.classList.contains('kbd-open')) revealSend(); });
})();
