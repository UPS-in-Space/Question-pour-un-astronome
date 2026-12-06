// common.js : outils partagés par l'écran public, les buzzers et la télécommande.
// À charger APRÈS vendor/peerjs.min.js et turn-config.js.

// ---------------------------------------------------------------------------
// Version du jeu
// ---------------------------------------------------------------------------
// À changer à chaque mise en ligne (commande : node outils/maj-version.js), en même temps que
// les « ?v=… » des fichiers .html : un téléphone ou une télécommande restés ouverts avec une
// ancienne version le voient en se connectant à l'écran, et se rechargent tout seuls.
const APP_VERSION = '2026.12.06-1';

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
const AVATARS = ['🚀', '🛸', '🪐', '☄️', '🛰️', '🔭', '👽', '🌠', '🌕', '🌌', '👩‍🚀', '🌞', '🌟', '🌍', '🔥', '🦄'];

// ---------------------------------------------------------------------------
// Serveurs ICE (STUN / TURN)
// ---------------------------------------------------------------------------
const STUN_FALLBACK = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun.relay.metered.ca:80" }
];
let iceCache = null;

function isTurnConfigured() {
    return typeof TURN_CREDENTIALS_URL === 'string' && TURN_CREDENTIALS_URL.trim() !== '';
}

// Récupère les serveurs TURN à l'exécution (rien n'est écrit en dur dans le code).
// En cas d'échec, on se rabat sur du STUN seul pour ne jamais bloquer la partie.
async function getIceServers() {
    if (iceCache && Date.now() - iceCache.at < 30 * 60 * 1000) return iceCache.servers;
    if (!isTurnConfigured()) {
        console.warn("TURN non configuré (turn-config.js) : STUN seul.");
        return STUN_FALLBACK;
    }
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 5000);
    try {
        const res = await fetch(TURN_CREDENTIALS_URL.trim(), { signal: ctrl.signal, cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const servers = await res.json();
        if (!Array.isArray(servers) || servers.length === 0) throw new Error('Réponse invalide');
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
function createReconnectingClient({ code, onOpen, onData, onStatus }) {
    let peer = null, conn = null;
    let stopped = false, creatingPeer = false;
    let retryTimer = null, connectTimer = null;
    let attempt = 0, lastMessageAt = 0;

    const status = (s) => { if (onStatus) onStatus(s); };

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

        peer = new Peer({ secure: true, config: { iceServers } });
        peer.on('open', () => { if (!stopped) openConnection(); });
        peer.on('disconnected', () => { if (!stopped) scheduleRetry(); });
        peer.on('error', (err) => {
            if (stopped) return;
            if (err && err.type === 'peer-unavailable') status('waiting-host');
            else if (err && err.type === 'browser-incompatible') { status('error'); return; }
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
            if (conn === c && !c.open) { conn = null; try { c.close(); } catch (e) { } status('reconnecting'); scheduleRetry(); }
        }, 8000);

        c.on('open', () => {
            if (conn !== c) return;
            clearTimeout(connectTimer);
            attempt = 0;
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
