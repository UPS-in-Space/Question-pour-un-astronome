// js/common.js : outils partagés par l'écran public, les buzzers et la télécommande.
// À charger APRÈS vendor/peerjs.min.js et config/turn-config.js.

// ---------------------------------------------------------------------------
// Version du jeu
// ---------------------------------------------------------------------------
// À changer à chaque mise en ligne (commande : node outils/maj-version.js), en même temps que
// les « ?v=… » des fichiers .html : un téléphone ou une télécommande restés ouverts avec une
// ancienne version le voient en se connectant à l'écran, et se rechargent tout seuls.
const APP_VERSION = '2026.12.07-2132';

// Appelé par les téléphones et la télécommande avec la version annoncée par l'écran de jeu.
// Recharge la page une seule fois par version (pas de boucle si l'écran est lui-même en retard).
function checkAppVersion(hostVersion) {
    if (typeof hostVersion !== 'string' || !hostVersion || hostVersion === APP_VERSION) return true;
    let already = null;
    try { already = sessionStorage.getItem('qpa_reloaded_for'); } catch (e) { }
    if (already === hostVersion) {
        console.warn('Version différente de l\'écran de jeu :', APP_VERSION, '≠', hostVersion);
        return false;
    }
    try { sessionStorage.setItem('qpa_reloaded_for', hostVersion); } catch (e) { }
    // Adresse avec la version : la page est relue sans cache, et ses fichiers « ?v=… » aussi
    const url = new URL(window.location.href);
    url.searchParams.set('_v', hostVersion);
    window.location.replace(url.toString());
    return false;
}

// Avatars proposés aux équipes (téléphone) et attribués à celles ajoutées à la main
// Réactions des joueurs : les 6 premières sont dans la barre du téléphone, les autres derrière « + ».
// Le téléphone envoie l'indice dans cette liste : ne jamais réordonner, seulement ajouter à la fin.
const REACTION_EMOJIS = ['👏', '🔥', '😮', '😂', '🤯', '❤️',
    '🎉', '🙌', '👍', '👎', '😱', '😭', '🤔', '😎', '🥳', '😴', '🤞', '💪', '🙏', '😅', '😬', '🤩', '😡', '🤣',
    '💯', '⭐', '🚀', '🪐', '👽', '🌟', '☄️', '🛸', '🌙', '🔭', '🍀', '🏆', '👀', '💥', '🧠', '⏰'];
const REACTION_QUICK = 6;

const AVATARS = ['🚀', '🛸', '🪐', '☄️', '🛰️', '🔭', '👽', '🌠', '🌕', '🌌', '👩‍🚀', '🌞', '🌟', '🌍', '🔥', '🦄'];

// ---------------------------------------------------------------------------
// Serveurs ICE (STUN / TURN)
// ---------------------------------------------------------------------------
const STUN_FALLBACK = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun.relay.metered.ca:80" }
];
let iceCache = null;

// Nettoie la liste reçue du relais, pour qu'aucun navigateur ne la refuse :
// « turns: » (TLS) ne fonctionne qu'en TCP ; une adresse « turns:…?transport=udp » (envoyée par turnix.io)
// peut faire échouer toute la connexion sur certains navigateurs (Firefox, Safari). Renvoie null si rien d'utilisable.
function cleanIceServers(list) {
    if (!Array.isArray(list)) return null;
    const out = [];
    list.forEach(s => {
        if (!s || typeof s !== 'object') return;
        const urls = [].concat(s.urls || s.url || []).filter(u => typeof u === 'string' &&
            /^(stun|stuns|turn|turns):/i.test(u) && !/^turns:.*[?&]transport=udp/i.test(u));
        if (!urls.length) return;
        const needsAuth = urls.some(u => /^turns?:/i.test(u));
        if (needsAuth && !(typeof s.username === 'string' && typeof s.credential === 'string')) return;
        out.push(needsAuth ? { urls, username: s.username, credential: s.credential } : { urls });
    });
    return out.length ? out : null;
}

// Adresse des identifiants TURN : config/asso.js, sinon config/turn-config.js
function turnCredentialsUrl() {
    const own = window.QPA && QPA.config && typeof QPA.config.turnCredentialsUrl === 'string' ? QPA.config.turnCredentialsUrl.trim() : '';
    if (own) return own;
    return typeof TURN_CREDENTIALS_URL === 'string' ? TURN_CREDENTIALS_URL.trim() : '';
}
function isTurnConfigured() { return turnCredentialsUrl() !== ''; }

// Types de chemins réseau que ce navigateur obtient avec ces serveurs : host (réseau local),
// srflx (direct via STUN), relay (relais TURN). Ensemble vide = WebRTC bloqué (extension, réglage).
async function gatherIceTypes(servers, ms) {
    const types = new Set();
    try {
        const pc = new RTCPeerConnection({ iceServers: servers });
        pc.createDataChannel('test');
        const done = new Promise(resolve => {
            const t = setTimeout(resolve, ms || 6000);
            pc.onicecandidate = e => {
                if (!e.candidate) { clearTimeout(t); resolve(); return; }
                const m = / typ (\w+)/.exec(e.candidate.candidate || '');
                if (m) types.add(m[1]);
                if (types.has('relay') && types.has('srflx')) { clearTimeout(t); resolve(); }
            };
        });
        await pc.setLocalDescription(await pc.createOffer());
        await done;
        pc.close();
    } catch (e) { /* WebRTC indisponible */ }
    return types;
}

// Région d'un relais turnix (ex. « us-west ») d'après ses adresses ; null si inconnue
function turnRegion(servers) {
    for (const s of servers || []) for (const u of [].concat(s.urls || [])) {
        const m = /^turns?:([a-z]+-[a-z]+)\.turnix\.io/i.exec(u);
        if (m) return m[1].toLowerCase();
    }
    return null;
}

// ---------------------------------------------------------------------------
// ACCROCHES : ajouter un comportement avant ou après une fonction du jeu (js/game-extras.js…)
// sans empiler les enrobages à la main. Une accroche qui plante est notée dans le journal mais
// n'empêche jamais la fonction du jeu de s'exécuter. Une accroche « avant » qui renvoie false annule l'appel.
//   gameHooks.before('handleIncomingBuzz', (team, conn) => { ... });
//   gameHooks.after('showPodium', () => { ... });
// ---------------------------------------------------------------------------
const gameHooks = (() => {
    const table = new Map();
    function install(name) {
        let h = table.get(name);
        if (h) return h;
        const original = window[name];
        if (typeof original !== 'function') throw new Error('Accroche impossible, fonction absente : ' + name);
        h = { before: [], after: [] };
        table.set(name, h);
        window[name] = function (...args) {
            for (const fn of h.before) {
                try { if (fn.apply(this, args) === false) return undefined; }
                catch (e) { console.error(`Accroche avant ${name} :`, e); }
            }
            const out = original.apply(this, args);
            for (const fn of h.after) {
                try { fn.apply(this, args); }
                catch (e) { console.error(`Accroche après ${name} :`, e); }
            }
            return out;
        };
        return h;
    }
    return {
        before(name, fn) { install(name).before.push(fn); },
        after(name, fn) { install(name).after.push(fn); }
    };
})();

// ---------------------------------------------------------------------------
// TEST DE CONNEXION (avant la soirée) : relais TURN, STUN et serveur de mise en relation
// ---------------------------------------------------------------------------
// Renvoie [{ id, label, ok, detail }]. `ok` : true, false, ou null (non testé / sans objet).
async function runConnectionTest(peerOpen) {
    const out = [];
    out.push({ id: 'online', label: 'Accès à Internet', ok: navigator.onLine !== false,
        detail: navigator.onLine === false ? "Cet appareil n'est pas connecté à Internet." : '' });
    if (typeof peerOpen === 'boolean') {
        out.push({ id: 'peer', label: 'Serveur de mise en relation (PeerJS)', ok: peerOpen,
            detail: peerOpen ? '' : "Le serveur PeerJS ne répond pas : vérifiez Internet, ou le pare-feu du lieu (WebSocket sécurisé, port 443)." });
    }
    // Identifiants TURN
    let servers = STUN_FALLBACK, turnOk = null, turnDetail = '';
    if (!isTurnConfigured()) {
        turnDetail = "Aucun relais configuré (config/asso.js ou config/turn-config.js) : les téléphones en 4G risquent de ne pas pouvoir se connecter.";
        turnOk = false;
    } else {
        try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 6000);
            const res = await fetch(turnCredentialsUrl(), { signal: ctrl.signal, cache: 'no-store' });
            clearTimeout(t);
            if (!res.ok) throw new Error('HTTP ' + res.status);
            const list = cleanIceServers(await res.json());
            if (!list) throw new Error('réponse vide');
            servers = list;
            iceCache = { at: Date.now(), servers: list };
            turnOk = true;
        } catch (e) {
            turnOk = false;
            turnDetail = e instanceof TypeError
                // Échec réseau ou refus CORS (le navigateur ne distingue pas les deux)
                ? "Le relais ne répond pas ou refuse ce site. Vérifiez l'adresse du relais, et que « " + location.origin +
                  " » figure dans ALLOWED_ORIGINS (Worker Cloudflare) ou allowed_origins (turn-credentials.php)."
                : "Impossible d'obtenir les identifiants du relais (" + (e.name === 'AbortError' ? 'délai dépassé' : e.message) + ") : vérifiez l'adresse et le quota du fournisseur TURN.";
        }
    }
    out.push({ id: 'turnCreds', label: 'Identifiants du relais TURN', ok: turnOk, detail: turnDetail });
    // Région du relais : loin de l'Europe, les identifiants peuvent ne pas fonctionner (et la latence monte)
    const region = turnOk ? turnRegion(servers) : null;
    if (region && !/^eu-/.test(region)) {
        out.push({ id: 'turnRegion', label: 'Région du relais', ok: false,
            detail: `Le relais fourni est en « ${region} », loin de la France. Mettez à jour le Worker (serveur/turn-worker/worker.js, qui demande l'Europe), ou ajoutez la variable TURN_REGION = eu-central.` });
    }
    // Candidats ICE : direct (STUN) et relais (TURN)
    const types = await gatherIceTypes(servers, 6000);
    if (!types.size) {
        out.push({ id: 'webrtc', label: 'Connexions WebRTC', ok: false,
            detail: "Ce navigateur ne crée aucune connexion : une extension (VPN, anti-pistage) ou un réglage de confidentialité bloque WebRTC. Désactivez cette protection pour ce site, ou utilisez un autre navigateur." });
    }
    out.push({ id: 'stun', label: 'Connexion directe (STUN)', ok: types.has('srflx'),
        detail: types.has('srflx') ? '' : "Le réseau bloque la connexion directe : seuls les appareils du même Wi-Fi, ou passant par le relais, pourront jouer." });
    out.push({ id: 'relay', label: 'Relais TURN joignable', ok: turnOk ? types.has('relay') : null,
        detail: turnOk && !types.has('relay') ? "Le relais ne répond pas depuis ce réseau (pare-feu ?) : les téléphones en 4G risquent de ne pas pouvoir se connecter." : '' });
    return out;
}

// Options PeerJS : serveur public par défaut, ou celui de l'association (config/asso.js)
function peerOptions(iceServers) {
    const opts = { secure: true, config: { iceServers } };
    const ps = window.QPA && QPA.config ? QPA.config.peerServer : null;
    if (ps && typeof ps === 'object' && ps.host) {
        Object.assign(opts, { host: String(ps.host), port: Number(ps.port) || 443, path: ps.path || '/', secure: ps.secure !== false });
        if (ps.key) opts.key = String(ps.key);
    }
    return opts;
}

// Récupère les serveurs TURN à l'exécution (rien n'est écrit en dur dans le code).
// En cas d'échec, on se rabat sur du STUN seul pour ne jamais bloquer la partie.
async function getIceServers() {
    if (iceCache && Date.now() - iceCache.at < 30 * 60 * 1000) return iceCache.servers;
    if (!isTurnConfigured()) {
        console.warn("TURN non configuré (config/turn-config.js) : STUN seul.");
        return STUN_FALLBACK;
    }
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 5000);
    try {
        const res = await fetch(turnCredentialsUrl(), { signal: ctrl.signal, cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const servers = cleanIceServers(await res.json());
        if (!servers) throw new Error('Réponse invalide');
        iceCache = { at: Date.now(), servers };
        return servers;
    } catch (e) {
        console.warn("Serveurs TURN indisponibles, STUN seul :", e);
        return iceCache ? iceCache.servers : STUN_FALLBACK;
    } finally {
        clearTimeout(timeout);
    }
}

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------
function escapeHtml(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function randomId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}

function storageGet(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
}
function storageSet(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* stockage plein ou désactivé */ }
}
function storageRemove(key) {
    try { localStorage.removeItem(key); } catch (e) { }
}

// Empêche l'écran de se mettre en veille (sinon le navigateur coupe la connexion).
let wakeLockWanted = false;
let wakeLockSentinel = null;
async function keepScreenAwake() {
    wakeLockWanted = true;
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    if (wakeLockSentinel && !wakeLockSentinel.released) return;
    try { wakeLockSentinel = await navigator.wakeLock.request('screen'); } catch (e) { /* refusé : pas grave */ }
}
document.addEventListener('visibilitychange', () => {
    if (wakeLockWanted && document.visibilityState === 'visible') keepScreenAwake();
});

// ---------------------------------------------------------------------------
// Client réseau qui se reconnecte tout seul (buzzers et télécommande)
// ---------------------------------------------------------------------------
// onStatus reçoit : 'connecting' | 'connected' | 'reconnecting' | 'waiting-host' | 'error'
// Conseil à afficher selon l'état de la connexion (téléphones et télécommande).
// attempt = nombre de tentatives ratées d'affilée : les conseils deviennent plus précis avec le temps.
function connectionHelp(status, attempt, diag) {
    attempt = attempt || 0;
    if (diag && status !== 'connected' && status !== 'waiting-host') {
        if (!diag.host && !diag.srflx && !diag.relay) return "Ce navigateur bloque les connexions du jeu (WebRTC) : une extension VPN ou anti-pistage, ou un réglage de confidentialité. Désactivez cette protection pour ce site, ou ouvrez la page dans un autre navigateur.";
        if (!diag.relay && !diag.srflx) return "Le réseau bloque les connexions et le relais ne répond pas. Passez en 4G/5G (ou sur le Wi-Fi de la salle), et prévenez l'animateur (« Tester la connexion »).";
        if (!diag.relay) return "Le relais de connexion ne répond pas depuis ce réseau. Essayez le Wi-Fi de la salle (ou l'inverse : la 4G/5G), et prévenez l'animateur.";
    }
    if (status === 'error') return "Ce navigateur ne permet pas de jouer. Ouvrez la page dans Chrome, Safari, Firefox ou Edge à jour.";
    if (status === 'offline') return "Pas d'accès à Internet. Vérifiez le Wi-Fi ou les données mobiles, le jeu réessaie tout seul.";
    if (status === 'waiting-host') return attempt >= 3
        ? "Salon introuvable. Vérifiez le code affiché sur l'écran de jeu, et que l'écran est bien ouvert."
        : '';
    if (status === 'reconnecting' && attempt >= 4) return "La connexion n'aboutit pas. Essayez de passer en 4G/5G (ou l'inverse), ou demandez à l'animateur de tester la connexion.";
    return '';
}

function createReconnectingClient({ code, onOpen, onData, onStatus }) {
    let peer = null, conn = null;
    let stopped = false, creatingPeer = false;
    let retryTimer = null, connectTimer = null;
    let attempt = 0, lastMessageAt = 0;
    let iceFails = 0, diag = null, diagRunning = false;

    const status = (s) => { if (onStatus) onStatus(s, attempt, diag); };
    // Deux tentatives qui n'aboutissent pas : on cherche pourquoi (WebRTC bloqué ? relais injoignable ?)
    function diagnose() {
        if (diagRunning || diag) return;
        diagRunning = true;
        getIceServers().then(servers => gatherIceTypes(servers, 5000)).then(types => {
            diagRunning = false;
            diag = { host: types.has('host'), srflx: types.has('srflx'), relay: types.has('relay') };
            if (!stopped && !(conn && conn.open)) status('reconnecting');
        }).catch(() => { diagRunning = false; });
    }

    async function ensurePeer() {
        if (peer && !peer.destroyed) {
            if (peer.disconnected) { try { peer.reconnect(); } catch (e) { } return false; }
            return peer.open;
        }
        if (creatingPeer) return false;
        creatingPeer = true;
        const iceServers = await getIceServers();
        creatingPeer = false;
        if (stopped) return false;

        peer = new Peer(peerOptions(iceServers));
        peer.on('open', () => { if (!stopped) openConnection(); });
        peer.on('disconnected', () => { if (!stopped) scheduleRetry(); });
        peer.on('error', (err) => {
            if (stopped) return;
            const t = err && err.type;
            if (t === 'peer-unavailable') status('waiting-host');
            else if (t === 'browser-incompatible') { status('error'); return; }
            else if (!navigator.onLine || ['network', 'server-error', 'socket-error', 'socket-closed'].includes(t)) status('offline');
            // La tentative en cours a échoué : on l'abandonne pour pouvoir réessayer
            if (conn && !conn.open) { const c = conn; conn = null; try { c.close(); } catch (e) { } }
            scheduleRetry();
        });
        return false;
    }

    async function connectNow() {
        clearTimeout(retryTimer); retryTimer = null;
        if (stopped) return;
        if (conn) return; // déjà connecté ou tentative en cours
        status(attempt === 0 ? 'connecting' : 'reconnecting');
        if (await ensurePeer()) openConnection();
    }

    function openConnection() {
        if (stopped || !peer || !peer.open || conn) return;
        const c = peer.connect('astro-' + code, { reliable: true });
        conn = c;
        clearTimeout(connectTimer);
        connectTimer = setTimeout(() => {
            if (conn === c && !c.open) {
                conn = null; try { c.close(); } catch (e) { }
                if (++iceFails >= 2) diagnose();
                status('reconnecting'); scheduleRetry();
            }
        }, 8000);

        c.on('open', () => {
            if (conn !== c) return;
            clearTimeout(connectTimer);
            attempt = 0; iceFails = 0; diag = null;
            lastMessageAt = Date.now();
            status('connected');
            if (onOpen) onOpen();
        });
        c.on('data', (data) => {
            if (conn !== c) return;
            lastMessageAt = Date.now();
            if (data && data.type === 'ping') { try { c.send({ type: 'pong', t: data.t }); } catch (e) { } return; }
            if (onData) onData(data);
        });
        c.on('close', () => connectionLost(c));
        c.on('error', () => connectionLost(c));
    }

    function connectionLost(c) {
        if (c !== conn || stopped) return;
        conn = null;
        try { c.close(); } catch (e) { }
        status('reconnecting');
        scheduleRetry();
    }

    function scheduleRetry() {
        if (stopped || retryTimer) return;
        const delay = Math.min(5000, Math.round(800 * Math.pow(1.6, attempt++)));
        retryTimer = setTimeout(() => { retryTimer = null; connectNow(); }, delay);
    }

    // L'écran public envoie un "ping" toutes les 3 s pendant les questions, toutes les 8 s sinon
    // (économie de données) : sans nouvelles depuis 20 s, la connexion est morte (veille,
    // changement de réseau...) même si le navigateur ne l'a pas vu.
    const watchdog = setInterval(() => {
        if (!stopped && conn && conn.open && Date.now() - lastMessageAt > 20000) connectionLost(conn);
    }, 2000);

    const retryImmediately = () => {
        if (stopped || (conn && conn.open)) return;
        attempt = 0;
        connectNow();
    };
    const onVisibility = () => { if (document.visibilityState === 'visible') retryImmediately(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', retryImmediately);

    return {
        start: connectNow,
        send(msg) {
            if (conn && conn.open) { try { conn.send(msg); return true; } catch (e) { } }
            return false;
        },
        isConnected: () => !!(conn && conn.open),
        stop() {
            stopped = true;
            clearInterval(watchdog); clearTimeout(retryTimer); clearTimeout(connectTimer);
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('online', retryImmediately);
            try { if (conn) conn.close(); } catch (e) { }
            try { if (peer) peer.destroy(); } catch (e) { }
            conn = null; peer = null;
        }
    };
}

// ---------------------------------------------------------------------------
// Petites fenêtres dans la page (à la place de confirm / prompt / alert du navigateur, qui sortent du jeu)
// uiConfirm(texte) → Promise<booléen> ; uiPrompt(texte, valeur) → Promise<texte ou null> ; uiAlert(texte) → Promise
// ---------------------------------------------------------------------------
function uiDialog(text, opts = {}) {
    return new Promise(resolve => {
        const prev = document.activeElement;
        const back = document.createElement('div');
        back.className = 'ui-dialog-back';
        const box = document.createElement('div');
        box.className = 'ui-dialog';
        box.setAttribute('role', opts.input != null ? 'dialog' : 'alertdialog');
        box.setAttribute('aria-modal', 'true');
        const p = document.createElement('p');
        p.className = 'ui-dialog-text';
        p.textContent = text;
        p.id = 'ui-dialog-text';
        box.setAttribute('aria-labelledby', p.id);
        box.appendChild(p);
        let input = null;
        if (opts.input != null) {
            input = document.createElement('input');
            input.className = 'ui-dialog-input';
            input.type = 'text';
            input.value = opts.input;
            if (opts.maxLength) input.maxLength = opts.maxLength;
            input.setAttribute('aria-labelledby', p.id);
            box.appendChild(input);
        }
        const row = document.createElement('div');
        row.className = 'ui-dialog-actions';
        const mk = (label, cls) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + cls; b.textContent = label; return b; };
        const okBtn = mk(opts.ok || 'OK', 'btn-primary ui-dialog-ok' + (opts.danger ? ' danger' : ''));
        if (!opts.alert) row.appendChild(mk(opts.cancel || 'Annuler', 'btn-ghost ui-dialog-cancel'));
        row.appendChild(okBtn);
        box.appendChild(row);
        back.appendChild(box);
        document.body.appendChild(back);
        const done = ok => {
            document.removeEventListener('keydown', onKey, true);
            back.remove();
            if (prev && prev.focus && prev.isConnected) { try { prev.focus({ preventScroll: true }); } catch (e) { } }
            resolve(opts.input != null ? (ok ? input.value : null) : !!ok);
        };
        const onKey = e => {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(!!opts.alert); }
            else if (e.key === 'Enter' && (!e.target || e.target === input || !e.target.closest || !e.target.closest('button'))) { e.preventDefault(); e.stopPropagation(); done(true); }
            else e.stopPropagation();   // Pas de raccourcis du jeu pendant la fenêtre
        };
        document.addEventListener('keydown', onKey, true);
        back.addEventListener('click', e => {
            if (e.target === back) done(!!opts.alert);
            else if (e.target.closest('.ui-dialog-ok')) done(true);
            else if (e.target.closest('.ui-dialog-cancel')) done(false);
        });
        setTimeout(() => { if (input) { input.focus(); input.select(); } else okBtn.focus(); }, 0);
    });
}
function uiConfirm(text, opts) { return uiDialog(text, opts || {}); }
function uiPrompt(text, value, opts) { return uiDialog(text, Object.assign({}, opts || {}, { input: value == null ? '' : String(value) })); }
function uiAlert(text) { return uiDialog(text, { alert: true }); }
