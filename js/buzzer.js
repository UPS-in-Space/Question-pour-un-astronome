// js/buzzer.js : téléphone d'une équipe
const SESSION_KEY = 'qpa_player_session';
const PLAYER_ID_KEY = 'qpa_player_id';

let client = null;
let myTeamName = "";
let joined = false;
let sendingTimer = null;
let selectedTheme = null;   // Thème touché, pas encore validé
let themeSending = false;
// Quiz personnalisé, écran de réponse (key : ce qui est affiché, pour ne pas tout redessiner à chaque message identique)
let askState = { key: null, qid: null, kind: null, value: null, sending: false, zoom: 1, sendTimer: null, draftTimer: null };

// Sélection pas encore validée : envoyée à l'écran (sans compter comme réponse), pour être prise en compte
// si le temps se termine avant « Valider ». null = plus rien de sélectionné.
function askDraft(value) {
    if (!client || askState.qid == null || askState.sending) return;
    clearTimeout(askState.draftTimer);
    const qid = askState.qid;
    askState.draftTimer = setTimeout(() => { if (askState.qid === qid && !askState.sending) client.send({ type: 'draft', qid, value }); }, 120);
}

// Fonctions activées par l'écran de jeu (réactions, jokers)
let features = { reactions: false, jokers: false, reactionDelay: 0 };
// Dernière image reçue pour une question (l'écran ne l'envoie qu'une fois par téléphone)
let askImgCache = { ref: null, src: null };
const AVATAR_KEY = 'qpa_avatar';
let lastReactionAt = 0;
let lastScoreSeen = null;
// Mode « Chacun pour soi » (quiz personnalisé) : on parle de joueur, pas d'équipe
const SOLO = new URLSearchParams(window.location.search).get('mode') === 'solo';

// Minuteur de la question (compté localement entre deux messages de l'écran)
const bzTimer = { total: 0, remaining: 0, running: false, deadline: 0, expired: false, handle: null };
// Temps pour répondre après un buzz (prioritaire sur le minuteur de la question)
const bzAnswer = { total: 0, deadline: 0, expired: false, team: null, handle: null };

// Identifiant unique de ce téléphone : permet de retrouver son équipe après une coupure, même si
// le nom est retapé différemment. Gardé pour l'onglet (sessionStorage : rechargement) et pour
// l'appareil (localStorage : onglet fermé puis rouvert). Plusieurs onglets ou fenêtres privées du
// même navigateur partagent le localStorage : chacun garde sa propre identité (voir claimIdentity).
let myPlayerId = null;
const tabStore = {
    get(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch (e) { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) { } },
    remove(k) { try { sessionStorage.removeItem(k); } catch (e) { } }
};
function getPlayerId() {
    if (!myPlayerId) setPlayerId(tabStore.get(PLAYER_ID_KEY) || storageGet(PLAYER_ID_KEY) || randomId());
    return myPlayerId;
}
function setPlayerId(id) {
    myPlayerId = id;
    tabStore.set(PLAYER_ID_KEY, id);
    storageSet(PLAYER_ID_KEY, id);
}
function saveSession(value) {
    tabStore.set(SESSION_KEY, value);
    // Session de l'appareil : seulement pour l'identité de l'appareil (pas celle d'un onglet en plus)
    if (myPlayerId && myPlayerId === storageGet(PLAYER_ID_KEY)) storageSet(SESSION_KEY, value);
}

// Les onglets ouverts se signalent l'identifiant qu'ils utilisent
const idChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('qpa-buzzer-ids') : null;
if (idChannel) idChannel.onmessage = e => {
    if (e.data && e.data.ask && myPlayerId && e.data.ask === myPlayerId) idChannel.postMessage({ mine: myPlayerId });
};

// Au chargement : onglet rechargé = même identité ; sinon on reprend celle de l'appareil, sauf si un
// autre onglet ouvert l'utilise déjà (test à plusieurs fenêtres sur un ordinateur) : nouveau téléphone.
// Renvoie true pour un onglet « en plus » (pas de reconnexion automatique à l'équipe de l'autre onglet).
function claimIdentity() {
    const own = tabStore.get(PLAYER_ID_KEY);
    if (own) { myPlayerId = own; return Promise.resolve(false); }
    const stored = storageGet(PLAYER_ID_KEY);
    if (!stored || !idChannel) { getPlayerId(); return Promise.resolve(false); }
    return new Promise(resolve => {
        let taken = false;
        const listen = e => { if (e.data && e.data.mine === stored) taken = true; };
        idChannel.addEventListener('message', listen);
        idChannel.postMessage({ ask: stored });
        setTimeout(() => {
            idChannel.removeEventListener('message', listen);
            if (taken) { myPlayerId = randomId(); tabStore.set(PLAYER_ID_KEY, myPlayerId); }
            else setPlayerId(stored);
            resolve(taken);
        }, 250);
    });
}

let identityReady = null;
window.onload = async function() {
    const codeParam = new URLSearchParams(window.location.search).get('code');
    if (codeParam) document.getElementById('code-input').value = codeParam;
    identityReady = claimIdentity();
    const extraTab = await identityReady;
    const saved = extraTab ? null : (tabStore.get(SESSION_KEY) || storageGet(SESSION_KEY));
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
// Les 6 favorites dans la barre, toutes les autres derrière « + »
function sendReaction(i, btn) {
    const now = Date.now();
    const wait = features.reactionDelay || 0;
    if (!client || (wait && now - lastReactionAt < wait)) return;
    lastReactionAt = now;
    client.send({ type: 'react', e: i });
    if (btn) { btn.classList.remove('sent'); void btn.offsetWidth; btn.classList.add('sent'); }
    feel(10);
    // Petit délai visible : les boutons pâlissent le temps de pouvoir réagir à nouveau
    const bar = document.getElementById('react-bar');
    if (bar && wait >= 400) {
        bar.style.setProperty('--react-wait', wait + 'ms');
        bar.classList.remove('cooling'); void bar.offsetWidth; bar.classList.add('cooling');
        clearTimeout(sendReaction.t);
        sendReaction.t = setTimeout(() => bar.classList.remove('cooling'), wait);
    }
}

function reactButton(i) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'react-btn';
    b.textContent = REACTION_EMOJIS[i];
    b.setAttribute('aria-label', 'Réaction ' + REACTION_EMOJIS[i]);
    b.addEventListener('click', () => sendReaction(i, b));
    return b;
}

// Réactions : repliées derrière un seul bouton rond (en bas à droite) ; il déplie toutes les réactions,
// qui restent ouvertes pour en envoyer plusieurs, jusqu'à toucher ailleurs ou le bouton à nouveau
function setReactPanel(open) {
    const panel = document.querySelector('.react-panel');
    const toggle = document.querySelector('.react-toggle');
    if (!panel || !toggle) return;
    panel.hidden = !open;
    toggle.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? '✕' : '😊';
}
function renderReactionBar() {
    const bar = document.getElementById('react-bar');
    if (!bar) return;
    bar.innerHTML = '';
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'react-btn react-toggle';
    toggle.setAttribute('aria-label', 'Réactions');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.textContent = '😊';
    const panel = document.createElement('div');
    panel.className = 'react-panel';
    panel.hidden = true;
    const quick = document.createElement('div');
    quick.className = 'react-quick';
    for (let i = 0; i < REACTION_QUICK; i++) quick.appendChild(reactButton(i));
    const all = document.createElement('div');
    all.className = 'react-all';
    for (let i = REACTION_QUICK; i < REACTION_EMOJIS.length; i++) all.appendChild(reactButton(i));
    panel.append(quick, all);
    toggle.addEventListener('click', e => { e.stopPropagation(); setReactPanel(panel.hidden); });
    bar.append(panel, toggle);
    updateReactionBar();
}
// Toucher ailleurs replie les réactions
document.addEventListener('click', e => {
    const panel = document.querySelector('.react-panel');
    if (!panel || panel.hidden || e.target.closest('.react-bar')) return;
    setReactPanel(false);
});

// Pari : l'équipe choisit sa mise avant la question (bonne réponse + mise, mauvaise − mise)
function renderBet(data) {
    let panel = document.getElementById('bet-panel');
    if (!data.open) {
        if (panel) panel.remove();
        if (data.stake) showBetNote(`Mise : ${data.stake} pt${data.stake > 1 ? 's' : ''}`);
        return;
    }
    if (!panel) {
        panel = document.createElement('div');
        panel.id = 'bet-panel';
        panel.className = 'bet-panel';
        document.body.appendChild(panel);
    }
    const max = Math.max(0, data.max | 0);
    const value = Math.min(max, data.stake | 0);
    panel.innerHTML = `<div class="bet-box"><h2>🎲 Pari</h2>
        <p>Misez une partie de vos points sur la prochaine question : gagnée si vous répondez juste, perdue si vous vous trompez.</p>
        ${max ? `<input type="range" class="bet-range" min="0" max="${max}" step="1" value="${value}" aria-label="Mise">
        <div class="bet-value"><b>${value}</b> / ${max} pts</div>` : '<p class="bet-value">Pas encore de points à miser.</p>'}
        <button type="button" class="btn btn-primary btn-block bet-send">${data.stake != null && data.stake > 0 ? 'Changer la mise' : 'Valider'}</button></div>`;
    const range = panel.querySelector('.bet-range');
    if (range) range.addEventListener('input', () => { panel.querySelector('.bet-value b').textContent = range.value; });
    panel.querySelector('.bet-send').addEventListener('click', () => {
        if (!client) return;
        if (client.send({ type: 'bet', amount: range ? Number(range.value) : 0 })) {
            feel(30);
            panel.querySelector('.bet-send').textContent = 'Mise envoyée ✓';
        }
    });
}
function showBetNote(text, icon = '🎲 ') {
    let n = document.getElementById('bet-note');
    if (!n) { n = document.createElement('div'); n.id = 'bet-note'; n.className = 'bet-note'; document.body.appendChild(n); }
    n.textContent = icon + text;
    clearTimeout(showBetNote.t);
    showBetNote.t = setTimeout(() => n.remove(), 6000);
}

function updateReactionBar() {
    const bar = document.getElementById('react-bar');
    if (bar) bar.hidden = !features.reactions || !joined;
    const panel = document.querySelector('.react-panel');
    if (panel && (!features.reactions || !joined)) panel.hidden = true;
    if (!joined) { const jb = document.getElementById('joker-bar'); if (jb) jb.remove(); }
}

function useJoker(kind) {
    if (!client) return;
    const msg = { type: 'joker', kind };
    if (kind === 'fifty') msg.qid = askState.qid;
    if (client.send(msg)) {
        document.querySelectorAll('.joker-btn').forEach(b => { b.disabled = true; });
        feel([20, 40, 20]);
    }
}

// Jokers temps, indice, vol, bouclier : une barre de boutons, actifs seulement quand le joker sert
const JOKER_CONFIRM = {
    time: '10 secondes de plus pour répondre à cette question',
    hint: "afficher l'indice (coûte 10 points)",
    steal: 'prendre la main sans buzzer',
    shield: 'récupérer les points perdus'
};
const JOKER_CARD = { time: ['Temps', '+10 s'], hint: ['Indice', '−10 pts'], steal: ['Vol', 'prendre la main'], shield: ['Bouclier', 'récupérer'] };
let jokerBarKey = '';
function renderJokerBar(data) {
    const offers = Array.isArray(data.offers) ? data.offers.filter(o => o && o.left > 0 && JOKER_CONFIRM[o.kind]) : [];
    let bar = document.getElementById('joker-bar');
    const key = JSON.stringify([offers, data.shieldPts || 0]);
    if (!offers.length) { if (bar) bar.remove(); jokerBarKey = ''; }
    else if (key !== jokerBarKey || !bar) {
        jokerBarKey = key;
        if (!bar) { bar = document.createElement('div'); bar.id = 'joker-bar'; bar.className = 'joker-bar'; document.body.appendChild(bar); }
        bar.innerHTML = '';
        offers.forEach(o => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'joker-chip' + (o.ready ? ' ready' : '');
            b.disabled = !o.ready;
            b.dataset.kind = o.kind;
            // Carte : icône, nom, ce que ça fait (ou « plus tard » quand le joker ne peut pas servir), nombre restant
            const [name, what] = JOKER_CARD[o.kind] || [o.label, ''];
            const sub = o.kind === 'shield' && o.ready && data.shieldPts ? `+${data.shieldPts} pt${data.shieldPts > 1 ? 's' : ''}`
                : o.kind === 'hint' && o.ready && o.cost ? `−${o.cost} pt${o.cost > 1 ? 's' : ''}` : o.ready ? what : 'plus tard';
            const ico = askEl('span', 'jk-ico', o.icon);
            const txt = askEl('span', 'jk-txt');
            txt.append(askEl('b', '', name), askEl('small', '', sub));
            b.append(ico, txt);
            if (o.left > 1) b.appendChild(askEl('em', 'jk-left', '×' + o.left));
            b.setAttribute('aria-label', `Joker ${o.label}${o.ready ? '' : ' (pas maintenant)'}, il en reste ${o.left}`);
            b.addEventListener('click', () => useJoker(o.kind));   // Pas de confirmation : un joker se joue d'un geste
            bar.appendChild(b);
        });
    }
    let box = document.getElementById('hint-box');
    if (typeof data.hint === 'string' && data.hint) {
        if (!box) { box = document.createElement('div'); box.id = 'hint-box'; box.className = 'hint-box'; document.body.appendChild(box); }
        box.textContent = '💡 ' + data.hint;
    } else if (box) box.remove();
}

function setSecondChance(on) {
    const b = document.getElementById('btn-joker-second');
    if (!b) return;
    b.hidden = !on;
    b.disabled = false;
}

async function joinGame() {
    if (identityReady) await identityReady;   // Identité de l'onglet choisie avant de rejoindre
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
    saveSession({ code, teamName });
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
async function leaveGame() {
    if (!(await uiConfirm('Quitter la partie sur ce téléphone ?', { ok: 'Quitter', danger: true }))) return;
    resetToLogin('');
}

function resetToLogin(errorMessage) {
    if (client) { client.stop(); client = null; }
    joined = false;
    updateReactionBar();
    setSecondChance(false);
    storageRemove(SESSION_KEY); tabStore.remove(SESSION_KEY);
    clearPhoneHistory(); lastScoreSeen = null;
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

function updateConnectionBadge(status, attempt, diag) {
    const label = (STATUS_LABELS[status] || ['', ''])[1];
    const badge = document.getElementById('conn-badge');
    badge.innerText = label;
    badge.className = 'conn-badge conn-' + status;

    const btn = document.getElementById('btn-connect');
    if (!joined && status === 'waiting-host') btn.innerText = "Salon introuvable, nouvel essai…";
    // Conseil concret tant qu'on n'a pas rejoint (sinon le badge suffit)
    if (!joined && document.getElementById('login-screen').style.display !== 'none') {
        const help = status === 'connected' ? '' : connectionHelp(status, attempt, diag);
        if (help) showLoginError(help);
    }
    if (status !== 'connected' && joined) {
        // Hors ligne : on désactive le buzzer pour ne pas croire qu'un buzz est parti
        setBuzzerLocked('Hors ligne', 'Reconnexion');
        document.getElementById('status-text').innerText = 'Reconnexion…';
    }
    // Conseil sous le buzzer quand la reconnexion traîne (cause trouvée par le diagnostic)
    let hint = document.getElementById('conn-hint');
    const text = status === 'connected' || !joined ? '' : connectionHelp(status, attempt, diag);
    if (text) {
        if (!hint) { hint = document.createElement('p'); hint.id = 'conn-hint'; hint.className = 'conn-hint'; document.querySelector('#buzzer-screen .status-container').after(hint); }
        hint.textContent = text;
    } else if (hint) hint.remove();
}

function handleData(data) {
    if (!data || typeof data !== 'object') return;

    // Bouton « deuxième chance » : seulement tant que l'écran le propose
    if (['lock', 'unlock', 'listen', 'ask', 'ask_result', 'choose_theme', 'grid_pick', 'podium_result'].includes(data.type)) setSecondChance(data.type === 'lock' && data.joker === 'second');

    if (data.type === 'joined') {
        joined = true;
        if (data.v) checkAppVersion(data.v);
        updateReactionBar();
        if (typeof data.teamName === 'string') {
            myTeamName = data.teamName; // Nom officiel (orthographe de l'écran)
            const saved = tabStore.get(SESSION_KEY) || storageGet(SESSION_KEY);
            if (saved) saveSession({ ...saved, teamName: myTeamName });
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
        gridChoice = null;
        renderThemeChoice(data);
    }
    else if (data.type === 'grid_pick') {
        renderGridChoice(data);
    }
    else if (data.type === 'features') {
        features = { reactions: !!data.reactions, jokers: !!data.jokers, reactionDelay: Number.isFinite(data.reactionDelay) ? data.reactionDelay : 0 };
        document.body.classList.toggle('kids', !!data.kids);
        updateReactionBar();
    }
    else if (data.type === 'bet') {
        renderBet(data);
    }
    else if (data.type === 'jokers') {
        renderJokerBar(data);
    }
    // Annonce courte de l'écran de jeu (ex. vainqueur d'un duel)
    else if (data.type === 'note' && typeof data.text === 'string') {
        showBetNote(data.text.slice(0, 160), '');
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
        feel([30, 50, 30]); // Double petite vibration
    }
    else if (data.type === 'lock') {
        showMainScreen('buzzer');
        clearTimeout(sendingTimer);
        if(data.winner === myTeamName) {
            document.getElementById('status-text').innerHTML = '<span class="status-highlight">C\'est à vous !</span>';
            setBuzzer('buzzer-winner', 'Parlez', 'Vous avez la main');
            feel(200); // Longue vibration pour le gagnant
            phoneBeep('win');
        } else {
            const text = typeof data.winner === 'string' && data.winner ? data.winner : 'Bloqué';
            // hand = true : « winner » est le nom de l'équipe qui a la main
            document.getElementById('status-text').innerText = data.hand ? text + ' a la main' : text.replace(/^⏳\s*/, '');
            if (text.startsWith('⏳')) setBuzzerLocked('Reçu', 'En attente');
            else if (text.startsWith('Faux départ')) {
                setBuzzer('buzzer-locked buzzer-false-start', 'Faux départ', text.includes('patientez') ? 'Patientez' : 'Trop tôt !');
                feel([300, 80, 300]);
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
            setPlayerId(randomId());
            resetToLogin("Nouvelle partie ! Rejoignez-la avec un nom d'équipe.");
        } else teamRemoved();
    }
    else if (data.type === 'score') {
        const el = document.getElementById('bz-score');
        const score = Number(data.score) || 0;
        // Points gagnés ou perdus au buzzer : dans l'historique (les questions sur téléphone y sont déjà)
        if (typeof lastScoreSeen === 'number' && score !== lastScoreSeen && document.getElementById('ask-screen').style.display !== 'flex') {
            addPhoneHistory({ key: 'b' + Date.now(), q: 'Question au buzzer', points: score - lastScoreSeen });
        }
        lastScoreSeen = score;
        const rank = Number(data.rank) || 1;
        const rankText = (rank === 1 ? '1er' : rank + 'e') + (data.tied ? ' ex æquo' : '');
        el.innerHTML = '';
        const pts = document.createElement('strong');
        pts.textContent = score + ' pt' + (Math.abs(score) > 1 ? 's' : '');
        el.append(pts, document.createTextNode(' · ' + rankText + (data.total > 1 ? ' sur ' + data.total : '')));
        const streak = Number(data.streak) || 0;
        if (streak >= 3) {
            const fire = document.createElement('span');
            fire.className = 'bz-streak';
            fire.textContent = '🔥 ' + streak;
            fire.title = streak + " bonnes réponses d'affilée";
            el.appendChild(fire);
        }
        // Mode survie : les vies restantes (cœurs), et la secousse quand une vie est perdue
        if (Number.isFinite(data.lives)) {
            const lives = Math.max(0, data.lives), max = Math.max(lives, Number(data.livesMax) || lives);
            const box = document.createElement('span');
            box.className = 'bz-lives' + (lives ? '' : ' out');
            box.title = lives ? lives + ' vie' + (lives > 1 ? 's' : '') : 'Plus de vies';
            box.textContent = lives ? '❤'.repeat(lives) + '♡'.repeat(Math.min(5, max - lives)) : '💔';
            el.appendChild(box);
            if (typeof window.lastLivesSeen === 'number' && lives < window.lastLivesSeen) {
                el.classList.remove('bz-life-lost'); void el.offsetWidth; el.classList.add('bz-life-lost');
                if (navigator.vibrate) { try { navigator.vibrate([80, 60, 80]); } catch (e) { } }
            }
            window.lastLivesSeen = lives;
        } else window.lastLivesSeen = undefined;
        // Passage en feu : petite secousse et vibration
        if (streak >= 3 && (window.lastStreakSeen || 0) < 3) {
            el.classList.remove('bz-fire-pop'); void el.offsetWidth; el.classList.add('bz-fire-pop');
            if (navigator.vibrate) { try { navigator.vibrate([30, 40, 60]); } catch (e) { } }
        }
        window.lastStreakSeen = streak;
        el.classList.toggle('on-fire', streak >= 3);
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
        if (!alreadyShown) feel([100, 100, 100, 100, 300]); // Célébration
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
    setPlayerId(randomId());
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
        feel([60, 60, 60]);
    }
    showMainScreen('theme');
    themeSending = false;
    document.getElementById('theme-kind').textContent = 'À la carte';
    document.getElementById('theme-screen').classList.remove('grid-mode');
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
            feel(15);
        });
        list.appendChild(b);
    });
    updateThemeValidate();
}

function updateThemeValidate() {
    const btn = document.getElementById('btn-theme-validate');
    if (document.getElementById('theme-screen').classList.contains('grid-mode')) {
        btn.disabled = !gridChoice || themeSending;
        btn.textContent = themeSending ? 'Envoi…' : 'Jouer cette case';
        document.getElementById('theme-note').textContent = gridChoice ? 'Sélectionné : ' + gridChoice.label : 'Touchez une case, puis validez.';
        return;
    }
    btn.disabled = !selectedTheme || themeSending;
    btn.textContent = themeSending ? 'Envoi…' : 'Valider ce thème';
    document.getElementById('theme-note').textContent = selectedTheme ? 'Sélectionné : ' + selectedTheme : 'Touchez un thème, puis validez.';
}

// Grille de catégories : la grille sur le téléphone (colonnes = thèmes), on touche une case puis on valide
let gridChoice = null;   // { c, r } sélectionnée
function renderGridChoice(data) {
    const cols = Array.isArray(data.cols) ? data.cols : [];
    const cells = Array.isArray(data.cells) ? data.cells : [];
    const screen = document.getElementById('theme-screen');
    if (screen.style.display !== 'flex' || !screen.classList.contains('grid-mode')) { gridChoice = null; feel([60, 60, 60]); }
    showMainScreen('theme');
    themeSending = false;
    screen.classList.add('grid-mode');
    document.getElementById('theme-kind').textContent = 'Grille';
    document.getElementById('theme-team-name').textContent = myTeamName;
    document.getElementById('theme-title').textContent = 'Vous avez la main : choisissez une case';
    const list = document.getElementById('theme-list');
    document.getElementById('theme-chosen').hidden = true;
    document.getElementById('btn-theme-validate').hidden = false;
    list.hidden = false;
    list.innerHTML = '';
    const board = document.createElement('div');
    board.className = 'grid-phone';
    board.style.setProperty('--cols', String(Math.max(1, cols.length)));
    cols.forEach(name => {
        const h = document.createElement('div');
        h.className = 'grid-phone-theme';
        h.textContent = String(name);
        board.appendChild(h);
    });
    const rows = Math.max(0, ...cells.map(c => Array.isArray(c) ? c.length : 0));
    if (gridChoice && !(cells[gridChoice.c] && cells[gridChoice.c][gridChoice.r] != null)) gridChoice = null;
    for (let r = 0; r < rows; r++) {
        cols.forEach((_, c) => {
            const v = Array.isArray(cells[c]) ? cells[c][r] : undefined;
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'grid-phone-cell' + (v == null ? ' used' : '') + (gridChoice && gridChoice.c === c && gridChoice.r === r ? ' selected' : '');
            b.textContent = v == null ? '' : String(v);
            b.disabled = v == null;
            if (v === undefined) b.style.visibility = 'hidden';
            b.addEventListener('click', () => {
                if (themeSending) return;
                gridChoice = { c, r, label: cols[c] + ' · ' + v };
                board.querySelectorAll('.grid-phone-cell').forEach(x => x.classList.toggle('selected', x === b));
                updateThemeValidate();
                feel(15);
            });
            board.appendChild(b);
        });
    }
    list.appendChild(board);
    updateThemeValidate();
}

// Le thème n'est envoyé qu'au bouton « Valider » (évite les erreurs de doigt)
function validateTheme() {
    if (gridChoice && document.getElementById('theme-screen').classList.contains('grid-mode')) {
        if (!client || themeSending) return;
        if (client.send({ type: 'grid_pick', c: gridChoice.c, r: gridChoice.r })) {
            themeSending = true;
            updateThemeValidate();
            feel(40);
            setTimeout(() => { if (themeSending) { themeSending = false; updateThemeValidate(); } }, 5000);
        }
        return;
    }
    if (!selectedTheme || !client || themeSending) return;
    if (client.send({ type: 'choose_theme', cat: selectedTheme })) {
        themeSending = true;
        updateThemeValidate();
        feel(40);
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
        feel(50);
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
const ASK_KINDS = { qcm: 'QCM', truefalse: 'Vrai ou faux', estimate: 'Estimation', image: "Placer sur l'image", sky: 'Carte du ciel', trace: 'Constellation', order: "Remettre dans l'ordre", match: 'Associer', sort: 'Classer', text: 'Réponse libre', rafale: 'Vrai/faux en rafale' };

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
    if (askState.qid !== data.qid) { askState.value = null; askState.zoom = 1; askState.skyView = null; askState.finder = false; }
    if (askSky) { askSky.destroy(); askSky = null; }
    askState.key = key;
    askState.qid = data.qid;
    askState.kind = data.kind;
    askState.sending = false;
    clearTimeout(askState.sendTimer);

    document.getElementById('ask-kind').textContent = (data.allin ? 'Tout ou rien ×3 · ' : '') + (data.label || ASK_KINDS[data.kind] || 'Question') + (myTeamName ? ' · ' + myTeamName : '');
    document.getElementById('ask-question').textContent = typeof data.question === 'string' ? data.question : '';
    const body = document.getElementById('ask-body');
    body.innerHTML = '';
    body.className = 'ask-body ask-' + data.kind;

    if (status === 'answered') {
        body.className += ' ask-done';
        body.append(askEl('div', 'ask-check', '✓'), askEl('strong', null, data.auto ? 'Réponse prise en compte' : 'Réponse envoyée'));
        // Associer : on revoit ses traits plutôt qu'un texte
        if (data.board && window.MatchBoard) {
            const holder = askEl('div', 'ask-match-board');
            body.appendChild(holder);
            MatchBoard.create(holder, data.board);
        } else body.appendChild(askEl('span', 'ask-mine', String(data.answered)));
        body.append(askEl('p', 'ask-note', data.auto ? 'Temps écoulé : votre sélection a été gardée. Regardez l\'écran pour la suite.' : 'Regardez l\'écran pour la suite.'));
        return;
    }
    if (status === 'closed') {
        body.className += ' ask-done';
        body.append(askEl('strong', null, 'Temps écoulé'), askEl('p', 'ask-note', 'Pas de réponse envoyée pour cette question.'));
        return;
    }
    feel([30, 50, 30]);

    if (data.kind === 'qcm' && data.multi) {
        renderAskMulti(body, data);
    } else if (data.kind === 'qcm') {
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
            const left = data.jokerLeft || 1;
            if (left > 1) j.textContent += ` (×${left})`;
            j.addEventListener('click', () => useJoker('fifty'));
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
        input.placeholder = data.year ? 'Année' : 'Votre valeur';
        if (data.year) input.inputMode = 'numeric';
        input.enterKeyHint = 'send';
        row.appendChild(input);
        if (data.unit) row.appendChild(askEl('span', 'ask-unit', data.unit));
        // Ligne du temps : une frise à faire glisser (la saisie au clavier reste possible)
        let slider = null;
        if (data.year && data.range && data.range.max > data.range.min) {
            slider = askEl('input', 'ask-range');
            slider.type = 'range';
            slider.min = data.range.min;
            slider.max = data.range.max;
            slider.step = 1;
            slider.value = Math.round((data.range.min + data.range.max) / 2);
            slider.setAttribute('aria-label', 'Frise');
            slider.addEventListener('input', () => { input.value = slider.value; input.dispatchEvent(new Event('input')); });
            const ends = askEl('div', 'ask-range-ends');
            ends.append(askEl('span', null, String(data.range.min)), askEl('span', null, String(data.range.max)));
            body.append(slider, ends);
        }
        const btn = askEl('button', 'btn btn-primary btn-block btn-lg', 'Valider');
        btn.type = 'button';
        btn.disabled = true;
        const parse = () => {
            const t = input.value.replace(/[\s\u202f\u00a0]/g, '').replace(',', '.');
            const n = t === '' ? NaN : Number(t);
            return Number.isFinite(n) ? n : null;
        };
        input.addEventListener('input', () => { const n = parse(); btn.disabled = n === null; askDraft(n); });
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
                askDraft(i);
                feel(15);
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
    } else if (data.kind === 'rafale' && Array.isArray(data.statements)) {
        renderAskRafale(body, data);
    } else if (data.kind === 'order' && Array.isArray(data.items)) {
        renderAskOrder(body, data.items);
    } else if (data.kind === 'sort' && Array.isArray(data.cats) && Array.isArray(data.items)) {
        renderAskSort(body, data.cats, data.items);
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
        input.addEventListener('input', () => { btn.disabled = !input.value.trim(); askDraft(input.value.trim() || null); });
        const submit = () => { if (input.value.trim()) confirmThen(btn, () => sendAskAnswer(input.value.trim(), btn)); };
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
        btn.addEventListener('click', submit);
        body.append(input, btn);
        setTimeout(() => input.focus(), 50);
    } else if (data.kind === 'sky' && data.sky && data.sky.view && data.sky.view.mode === 'eyepiece') {
        renderAskEyepiece(body, data.sky);
    } else if (data.kind === 'sky') {
        renderAskSky(body, data.sky);
    } else if (data.kind === 'trace') {
        renderAskTrace(body, data.sky);
    } else if (data.kind === 'image') {
        if (!data.img) {
            body.append(askEl('p', 'ask-note', "Chargement de l'image…"));
            return;
        }
        // Image envoyée par l'écran de jeu, ou carte du site (géolocalisation)
        if (!/^data:image\//.test(data.img) && !/^assets\/maps\/[\w-]+\.(jpg|png|svg)$/.test(data.img)) return;
        renderAskPin(body, data.img);
        if (data.label && /^assets\/maps\//.test(data.img) || Array.isArray(data.places)) {
            const note = body.querySelector('.ask-note');
            if (note) note.textContent = 'Touchez la carte pour placer votre réponse (×2, ×4 pour zoomer), puis validez.';
        }
        // Noms des lieux connus sur la carte (si l'auteur du quiz les affiche)
        if (Array.isArray(data.places)) {
            const board = body.querySelector('.ask-pin-board');
            const names = askEl('div', 'ask-geo-names');
            data.places.slice(0, 60).forEach(p => {
                if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
                const s = askEl('span', '', String(p.n || '').slice(0, 60));
                s.style.left = (p.x * 100) + '%';
                s.style.top = (p.y * 100) + '%';
                names.appendChild(s);
            });
            if (board) board.insertBefore(names, board.querySelector('.ask-pin-mark'));
            // Taille des noms selon le zoom (×1 : petits, pour qu'ils ne se chevauchent pas)
            const sizeNames = () => { names.className = 'ask-geo-names z' + (askState.zoom || 1); };
            const zooms = body.querySelector('.ask-zooms');
            if (zooms) zooms.addEventListener('click', () => setTimeout(sizeNames, 0));
            sizeNames();
        }
    }
}

// Vrai/faux en rafale : une affirmation après l'autre ; chaque réponse part tout de suite (rien n'est perdu à la fin du temps)
function renderAskRafale(body, data) {
    const n = data.statements.length;
    if (!Array.isArray(askState.value) || askState.value.length !== n) {
        askState.value = Array.isArray(data.progress) && data.progress.length === n ? data.progress.slice() : new Array(n).fill(null);
    }
    const counter = askEl('div', 'rafale-count');
    const text = askEl('div', 'rafale-text');
    const list = askEl('div', 'ask-choices ask-tf');
    const show = () => {
        const i = askState.value.indexOf(null);
        if (i < 0) {
            body.innerHTML = '';
            body.className += ' ask-done';
            body.append(askEl('div', 'ask-check', '✓'), askEl('strong', null, 'Réponses envoyées'), askEl('p', 'ask-note', "Regardez l'écran pour la suite."));
            return;
        }
        counter.textContent = `${i + 1} / ${n}`;
        text.textContent = data.statements[i];
        text.classList.remove('in'); void text.offsetWidth; text.classList.add('in');
    };
    [[true, 'Vrai', 'c2'], [false, 'Faux', 'c3']].forEach(([v, label, c]) => {
        const b = askEl('button', 'ask-choice ' + c, label);
        b.type = 'button';
        b.addEventListener('click', () => {
            const i = askState.value.indexOf(null);
            if (i < 0 || !client) return;
            askState.value[i] = v;
            client.send({ type: 'answer', qid: askState.qid, value: askState.value.slice() });
            feel(15);
            show();
        });
        list.appendChild(b);
    });
    body.append(counter, text, list);
    show();
}

// QCM à plusieurs bonnes réponses : on coche, puis on valide (la sélection part en brouillon : gardée si le temps finit)
function renderAskMulti(body, data) {
    if (!Array.isArray(askState.value)) askState.value = [];
    const list = askEl('div', 'ask-choices ask-multi');
    const btn = askEl('button', 'btn btn-primary btn-block btn-lg', 'Valider');
    btn.type = 'button';
    const update = () => {
        list.querySelectorAll('.ask-choice').forEach(b => {
            const on = askState.value.includes(Number(b.dataset.i));
            b.classList.toggle('picked', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        btn.disabled = !askState.value.length;
        btn.textContent = askState.value.length ? `Valider (${askState.value.length} cochée${askState.value.length > 1 ? 's' : ''})` : 'Valider';
        askDraft(askState.value.length ? askState.value.slice() : null);
    };
    (Array.isArray(data.choices) ? data.choices : []).forEach((c, pos) => {
        const b = askEl('button', 'ask-choice c' + (pos % 4));
        b.type = 'button';
        b.dataset.i = String(c.i);
        b.append(askEl('span', 'ask-letter', c.letter), askEl('span', null, c.text), askEl('span', 'ask-tick', '✓'));
        b.addEventListener('click', () => {
            const i = c.i;
            askState.value = askState.value.includes(i) ? askState.value.filter(x => x !== i) : askState.value.concat(i);
            feel(10);
            update();
        });
        list.appendChild(b);
    });
    btn.addEventListener('click', () => { if (askState.value.length) confirmThen(btn, () => sendAskAnswer(askState.value.slice(), btn)); });
    body.append(askEl('p', 'ask-note ask-multi-note', `Plusieurs bonnes réponses (${data.multi}) : cochez toutes celles qui sont justes, puis validez.`), list, btn);
    update();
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
            b.addEventListener('click', () => { askState.value = chosen.concat(it.i); draw(); feel(10); });
            pool.appendChild(b);
        });
        placed.hidden = !chosen.length;
        btn.disabled = chosen.length !== items.length;
        askDraft(chosen.length === items.length ? chosen.slice() : null);
        reset.hidden = !chosen.length;
    };
    btn.addEventListener('click', () => { if (askState.value.length === items.length) confirmThen(btn, () => sendAskAnswer(askState.value.slice(), btn)); });
    reset.addEventListener('click', () => { askState.value = []; draw(); });
    body.append(askEl('p', 'ask-note', 'Touchez les éléments du premier au dernier.'), placed, pool, btn, reset);
    draw();
}

// Classer : un élément à la fois, on touche sa catégorie ; les éléments rangés restent visibles dans
// leur colonne (les toucher les remet de côté pour les reclasser)
function renderAskSort(body, cats, items) {
    const n = items.length;
    const maxI = Math.max(-1, ...items.map(it => it.i));
    if (!Array.isArray(askState.value) || askState.value.length !== maxI + 1) askState.value = new Array(maxI + 1).fill(null);
    const v = askState.value;
    let cur = null;
    const card = askEl('div', 'sort-current');
    const bins = askEl('div', 'sort-bins c' + cats.length);
    const btn = askEl('button', 'btn btn-primary btn-block btn-lg', 'Valider');
    btn.type = 'button';
    const binEls = cats.map((c, k) => {
        const bin = askEl('div', 'sort-bin k' + k);
        const head = askEl('button', 'sort-target', String(c));
        head.type = 'button';
        head.addEventListener('click', () => {
            if (cur == null) return;
            v[cur] = k;
            cur = null;
            feel(10);
            draw();
            const last = bin.querySelector('.sort-chip:last-child');
            if (last) last.classList.add('in');
        });
        const list = askEl('div', 'sort-in');
        bin.append(head, list);
        bins.appendChild(bin);
        return { head, list };
    });
    const draw = () => {
        const left = items.filter(it => v[it.i] == null);
        if (cur == null || v[cur] != null) cur = left.length ? left[0].i : null;
        card.innerHTML = '';
        if (cur != null) {
            const it = items.find(x => x.i === cur);
            card.append(askEl('span', 'sort-count', `${n - left.length + 1} / ${n}`), askEl('strong', 'sort-item', it ? it.text : '?'), askEl('small', 'ask-note', 'Touchez sa catégorie'));
            card.classList.remove('done');
        } else {
            card.append(askEl('strong', 'sort-item', 'Tout est rangé ✓'), askEl('small', 'ask-note', 'Touchez un élément pour le déplacer, ou validez.'));
            card.classList.add('done');
        }
        binEls.forEach((b, k) => {
            b.head.disabled = cur == null;
            b.list.innerHTML = '';
            items.filter(it => v[it.i] === k).forEach(it => {
                const chip = askEl('button', 'sort-chip', it.text);
                chip.type = 'button';
                chip.title = 'Reclasser';
                chip.addEventListener('click', () => { v[it.i] = null; cur = it.i; draw(); });
                b.list.appendChild(chip);
            });
        });
        const done = items.every(it => v[it.i] != null);
        btn.disabled = !done;
        askDraft(done ? v.slice() : null);
    };
    btn.addEventListener('click', () => { if (items.every(it => v[it.i] != null)) confirmThen(btn, () => sendAskAnswer(v.slice(), btn)); });
    body.append(card, bins, btn);
    draw();
}

// Associer : le joueur relie chaque élément de gauche à son partenaire de droite, au doigt
// (glisser d'une étiquette à l'autre, ou toucher l'une puis l'autre)
function renderAskMatch(body, left, right) {
    if (!Array.isArray(askState.value) || askState.value.length !== left.length) askState.value = left.map(() => null);
    const btn = askEl('button', 'btn btn-primary btn-block btn-lg', 'Valider');
    btn.type = 'button';
    const reset = askEl('button', 'btn btn-ghost', 'Tout effacer');
    reset.type = 'button';
    const update = () => {
        const missing = askState.value.some(v => v == null);
        btn.disabled = missing;
        reset.hidden = askState.value.every(v => v == null);
        askDraft(missing ? null : askState.value.slice());
    };
    const holder = askEl('div', 'ask-match-board');
    body.append(askEl('p', 'ask-note', "Reliez chaque élément de gauche à celui de droite : glissez le doigt de l'un à l'autre, ou touchez-les l'un après l'autre."), holder, btn, reset);
    const board = MatchBoard.create(holder, {
        left, right, value: askState.value, interactive: true,
        onChange: v => { askState.value = v; update(); }
    });
    btn.addEventListener('click', () => { if (askState.value.every(v => v != null)) sendAskAnswer(askState.value.slice(), btn); });
    reset.addEventListener('click', () => board.clear());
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
        askDraft(askState.value);
        feel(15);
    });
    btn.addEventListener('click', () => { if (askState.value) sendAskAnswer(askState.value, btn); });
    body.append(askEl('p', 'ask-note', "Touchez l'image pour placer votre réponse, puis validez."), zooms, scroller, btn);
    setZoom(askState.zoom || 1);
    place();
}

// Carte du ciel : toucher pour placer sa réponse ; carte libre : glisser pour se déplacer, pincer ou − / + pour zoomer
let askSky = null;
function renderAskSky(body, cfg) {
    if (typeof SkyMap === 'undefined' || !cfg || !cfg.view) { body.append(askEl('p', 'ask-note', 'Carte du ciel indisponible : rechargez la page.')); return; }
    const free = cfg.view.mode !== 'fixed';
    const start = Object.assign({ ra: cfg.view.ra, dec: cfg.view.dec, fov: cfg.view.fov }, cfg.site && cfg.site.horizon ? { az: cfg.site.az, alt: cfg.site.alt } : {});
    const wrap = askEl('div', 'ask-sky-map');
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', 'Carte du ciel : touchez pour placer votre réponse');
    wrap.appendChild(canvas);
    const btn = askEl('button', 'btn btn-primary btn-block btn-lg', 'Valider');
    btn.type = 'button';
    btn.disabled = !askState.value;
    const markers = () => askState.value ? [{ kind: 'pin', ra: askState.value.ra, dec: askState.value.dec, color: '#FFDE3B', big: true }] : [];
    askSky = SkyMap.create(canvas, {
        view: askState.skyView || start, show: cfg.show, site: cfg.site, interactive: free, markers: markers(),
        minFov: 8, maxFov: 180,
        onView: v => { askState.skyView = v; },
        onPick: pos => {
            askState.value = { ra: pos.ra, dec: pos.dec };
            askSky.setMarkers(markers());
            btn.disabled = false;
            askDraft(askState.value);
            feel(15);
        }
    });
    if (free) {
        const tools = askEl('div', 'ask-sky-tools');
        [['−', 'Dézoomer', () => askSky.zoom(1.4)], ['+', 'Zoomer', () => askSky.zoom(1 / 1.4)], ['⟲', 'Revenir à la vue de départ', () => { askState.skyView = null; askSky.setView(start); }]].forEach(([t, label, fn]) => {
            const b = askEl('button', 'ask-sky-btn', t);
            b.type = 'button';
            b.setAttribute('aria-label', label);
            b.addEventListener('click', fn);
            tools.appendChild(b);
        });
        wrap.appendChild(tools);
    }
    btn.addEventListener('click', () => { if (askState.value) sendAskAnswer(askState.value, btn); });
    body.append(askEl('p', 'ask-note', free ? 'Glissez pour vous déplacer, pincez pour zoomer. Touchez pour placer votre réponse, puis validez.' : 'Touchez la carte pour placer votre réponse, puis validez.'), wrap, btn);
}

// Oculaire : on glisse pour pointer le télescope (pas de zoom), le chercheur donne un champ plus large ;
// la réponse est le centre du champ (réticule) au moment de valider
function renderAskEyepiece(body, cfg) {
    if (typeof SkyMap === 'undefined' || !cfg || !cfg.view) { body.append(askEl('p', 'ask-note', 'Carte du ciel indisponible : rechargez la page.')); return; }
    const fov = Math.max(1, cfg.view.fov || 5);
    const finder = Math.min(40, Math.max(15, fov * 6));
    let wide = !!askState.finder;
    const wrap = askEl('div', 'ask-sky-map ask-eyepiece');
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', "Oculaire du télescope : glissez pour pointer, l'objet doit être au centre du réticule");
    wrap.appendChild(canvas);
    const start = askState.skyView || { ra: cfg.view.ra, dec: cfg.view.dec, fov: wide ? finder : fov };
    askSky = SkyMap.create(canvas, {
        view: Object.assign({}, start, { fov: wide ? finder : fov }), show: cfg.show, site: cfg.site, interactive: true, dragOnly: true, eyepiece: true,
        minFov: wide ? finder : fov, maxFov: wide ? finder : fov,
        onView: v => { askState.skyView = v; askDraft({ ra: v.ra, dec: v.dec }); }
    });
    const toggle = askEl('button', 'btn btn-secondary ask-finder', '');
    toggle.type = 'button';
    const label = () => { toggle.textContent = wide ? '🔭 Retour à l\'oculaire (' + fov + '°)' : '🔍 Chercheur (champ ' + finder + '°)'; toggle.setAttribute('aria-pressed', String(wide)); };
    label();
    toggle.addEventListener('click', () => {
        wide = !wide; askState.finder = wide;
        const f2 = wide ? finder : fov;
        askSky.setEyepiece(true, [f2, f2]);
        askSky.setView({ fov: f2 });
        label(); feel(10);
    });
    const btn = askEl('button', 'btn btn-primary btn-block btn-lg', 'Valider (au centre)');
    btn.type = 'button';
    btn.addEventListener('click', () => { const v = askSky.getView(); confirmThen(btn, () => sendAskAnswer({ ra: v.ra, dec: v.dec }, btn)); });
    body.append(askEl('p', 'ask-note', "Glissez pour pointer le télescope. Mettez l'objet au centre du réticule, puis validez."), wrap, toggle, btn);
}

// Tracer la constellation : toucher une étoile, puis la suivante pour tracer un trait (le crayon reste sur la
// dernière étoile) ; retoucher un trait existant entre les deux mêmes étoiles l'efface
function renderAskTrace(body, cfg) {
    if (typeof SkyMap === 'undefined' || !cfg || !cfg.view) { body.append(askEl('p', 'ask-note', 'Carte du ciel indisponible : rechargez la page.')); return; }
    const free = cfg.view.mode !== 'fixed';
    const start = Object.assign({ ra: cfg.view.ra, dec: cfg.view.dec, fov: cfg.view.fov }, cfg.site && cfg.site.horizon ? { az: cfg.site.az, alt: cfg.site.alt } : {});
    if (!Array.isArray(askState.value)) askState.value = [];
    let pen = null;
    const segs = askState.value;
    const wrap = askEl('div', 'ask-sky-map');
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', 'Carte du ciel : touchez les étoiles à relier');
    wrap.appendChild(canvas);
    const btn = askEl('button', 'btn btn-primary btn-block btn-lg', 'Valider');
    btn.type = 'button';
    const count = askEl('p', 'ask-note ask-trace-count', '');
    const same = (a, b) => Math.abs(a.ra - b.ra) < 0.01 && Math.abs(a.dec - b.dec) < 0.01;
    const refresh = () => {
        const m = [{ kind: 'segs', segs, color: '#FFDE3B', width: 3 }];
        if (pen) m.push({ kind: 'star', ra: pen.ra, dec: pen.dec, r: 10 });
        askSky.setMarkers(m);
        btn.disabled = !segs.length;
        count.textContent = segs.length ? `${segs.length} trait${segs.length > 1 ? 's' : ''}${pen ? ' · crayon posé' : ''}` : (pen ? 'Touchez l\'étoile suivante.' : 'Touchez une première étoile.');
        askDraft(segs.length ? segs.map(x => x.slice()) : null);
    };
    askSky = SkyMap.create(canvas, {
        view: askState.skyView || start, show: cfg.show, site: cfg.site, interactive: free, minFov: 8, maxFov: 180,
        onView: v => { askState.skyView = v; },
        onPick: (pos, px) => {
            const star = px ? askSky.nearestStar(px.x, px.y, 30) : null;
            if (!star) { feel(5); return; }
            if (pen && same(pen, star)) { pen = null; refresh(); return; }
            if (pen) {
                const i = segs.findIndex(sg => (same({ ra: sg[0], dec: sg[1] }, pen) && same({ ra: sg[2], dec: sg[3] }, star)) || (same({ ra: sg[2], dec: sg[3] }, pen) && same({ ra: sg[0], dec: sg[1] }, star)));
                if (i >= 0) segs.splice(i, 1);
                else if (segs.length < 80) segs.push([pen.ra, pen.dec, star.ra, star.dec]);
            }
            pen = star;
            feel(12);
            refresh();
        }
    });
    const tools = askEl('div', 'ask-sky-tools');
    const tool = (t, label, fn) => { const b = askEl('button', 'ask-sky-btn', t); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label; b.addEventListener('click', fn); tools.appendChild(b); };
    if (free) { tool('−', 'Dézoomer', () => askSky.zoom(1.4)); tool('+', 'Zoomer', () => askSky.zoom(1 / 1.4)); }
    tool('✎', 'Lever le crayon', () => { pen = null; refresh(); });
    tool('↶', 'Effacer le dernier trait', () => { segs.pop(); pen = null; refresh(); });
    wrap.appendChild(tools);
    btn.addEventListener('click', () => { if (segs.length) confirmThen(btn, () => sendAskAnswer(segs.map(x => x.slice()), btn)); });
    body.append(askEl('p', 'ask-note', 'Touchez une étoile, puis la suivante pour tracer un trait. ✎ lève le crayon, ↶ efface.'), wrap, count, btn);
    refresh();
}

// Confirmation légère (sans fenêtre) : le premier appui demande « Confirmer ? », le second envoie
function confirmThen(btn, action) {
    if (!btn) { action(); return; }
    if (btn.dataset.armedAt && Date.now() - Number(btn.dataset.armedAt) < 3500) {
        delete btn.dataset.armedAt;
        btn.classList.remove('arming');
        btn.textContent = btn.dataset.label || 'Valider';
        action();
        return;
    }
    btn.dataset.label = btn.dataset.label || btn.textContent;
    btn.dataset.armedAt = String(Date.now());
    btn.textContent = "Confirmer l'envoi";
    btn.classList.add('arming');
    feel(15);
    setTimeout(() => {
        if (btn.isConnected && btn.dataset.armedAt && Date.now() - Number(btn.dataset.armedAt) >= 3400) {
            delete btn.dataset.armedAt; btn.classList.remove('arming'); btn.textContent = btn.dataset.label;
        }
    }, 3500);
}

function sendAskAnswer(value, btn) {
    if (!client || askState.sending || askState.qid == null) return;
    if (!client.send({ type: 'answer', qid: askState.qid, value })) return;
    askState.sending = true;
    document.querySelectorAll('#ask-body button, #ask-body input').forEach(el => { el.disabled = true; });
    if (btn) btn.classList.add('sending');
    feel(40);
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
    body.append(askEl('strong', null, pts > 0 ? '+' + pts + ' pt' + (pts > 1 ? 's' : '') : pts < 0 ? '−' + (-pts) + ' pt' + (pts < -1 ? 's' : '') + ' (tout ou rien)' : (data.answered ? 'Raté !' : 'Pas de réponse')));
    if (data.board && window.MatchBoard) {
        // Associer : ses traits en vert (justes) ou rouge (faux), les bons traits manqués en pointillés
        if (data.mine) body.append(askEl('span', 'ask-mine', data.mine));
        const holder = askEl('div', 'ask-match-board');
        body.appendChild(holder);
        MatchBoard.create(holder, Object.assign({}, data.board, { animate: true }));
    } else {
        if (data.mine) body.append(askEl('span', 'ask-mine', 'Votre réponse : ' + data.mine));
        if (data.answer) body.append(askEl('span', 'ask-answer', 'Réponse : ' + data.answer));
    }
    addPhoneHistory({ key: data.qid, q: document.getElementById('ask-question').textContent || 'Question', mine: data.mine || '', answer: data.answer || '', points: pts });
    feel(pts > 0 ? [60, 60, 120] : 150);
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
