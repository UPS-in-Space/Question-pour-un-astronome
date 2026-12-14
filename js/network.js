// js/network.js : partie réseau de l'écran public (hôte de la partie)
// Essais du code télécommande (limite contre les essais en série)
const masterAuth = { fails: 0, lockedUntil: 0 };
let peer = null;
let connections = {};          // nom d'équipe -> connexion PeerJS active
let masterConns = new Set();   // télécommandes authentifiées par le code PIN
let roomCode = "";
let masterPin = "";
let networkStarted = false;
let idRetries = 0;

// État réseau par équipe : latence moyenne (rtt), dernier signe de vie, en ligne ?
const teamNet = {};

let buzzQueue = [];
let isQuestionActive = false;
let currentBuzzedTeam = null;

// Équité du buzz : on attend un court instant après le premier buzz pour départager
// les buzz quasi simultanés en tenant compte de la latence de chaque téléphone.
// La durée d'attente est calculée à chaque buzz d'après les latences mesurées :
// juste le temps qu'un buzz parti plus tôt d'un téléphone plus lent puisse arriver.
const BUZZ_WINDOW_MAX_MS = 250;
const BUZZ_WINDOW_MARGIN_MS = 25;      // marge fixe pour les petites variations du réseau
const MAX_LATENCY_COMPENSATION_MS = 150;
let buzzWindow = null;

// Signe de vie : toutes les 3 s pendant une question (latence à jour pour l'équité du buzz),
// toutes les 8 s le reste du temps (moins de données sur le relais TURN, facturé au volume)
const HEARTBEAT_ACTIVE_MS = 3000;
const HEARTBEAT_IDLE_MS = 8000;
const OFFLINE_AFTER_MS = 20000;
let lastHeartbeatAt = 0;

function randomRoomCode() { return Math.floor(10000 + Math.random() * 90000).toString(); }
function randomPin() { return Math.floor(1000 + Math.random() * 9000).toString(); }

function initNetwork() {
    if (networkStarted) return;
    networkStarted = true;
    if (!roomCode) roomCode = randomRoomCode();
    if (!masterPin) masterPin = randomPin();
    updateRoomDisplay();
    startPeer();
    setInterval(heartbeat, 1000);
    setInterval(updateNetStats, 15000);
    // Libère l'identifiant du salon tout de suite si la page est rechargée
    window.addEventListener('beforeunload', () => { try { if (peer) peer.destroy(); } catch (e) { } });
}

async function startPeer() {
    const iceServers = await getIceServers();
    const p = new Peer('astro-' + roomCode, peerOptions(iceServers));
    peer = p;

    p.on('open', () => {
        idRetries = 0;
        console.log('Salon ouvert. Code :', roomCode);
        setNetBanner(null);
        updateRoomDisplay();
    });

    p.on('connection', setupIncomingConnection);

    // Perte du serveur de signalisation : les parties en cours continuent,
    // mais il faut se reconnecter pour accepter de nouveaux téléphones.
    p.on('disconnected', () => {
        if (p !== peer || p.destroyed) return;
        setNetBanner("Connexion au serveur perdue, nouvelle tentative…");
        setTimeout(() => { if (p === peer && !p.destroyed && p.disconnected) { try { p.reconnect(); } catch (e) { } } }, 2000);
    });

    p.on('error', (err) => {
        if (p !== peer) return;
        const type = err && err.type;
        if (type === 'unavailable-id') {
            try { p.destroy(); } catch (e) { }
            idRetries++;
            // Partie reprise après rechargement : l'ancien identifiant met parfois quelques
            // secondes à se libérer. On insiste pour garder le même code (les téléphones le connaissent).
            if (teams.length > 0 && idRetries <= 15) {
                setNetBanner("Récupération du salon " + roomCode + "…");
                setTimeout(startPeer, 2000);
            } else {
                roomCode = randomRoomCode();
                idRetries = 0;
                if (typeof saveGameState === 'function') saveGameState();
                updateRoomDisplay();
                startPeer();
            }
        } else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(type)) {
            setNetBanner("Problème réseau, nouvelle tentative…");
            setTimeout(() => {
                if (p !== peer) return;
                if (p.destroyed) startPeer();
                else if (p.disconnected) { try { p.reconnect(); } catch (e) { } }
            }, 3000);
        } else if (type !== 'peer-unavailable') {
            console.warn('Erreur PeerJS :', err);
        }
    });
}

function updateRoomDisplay() {
    const codeDisplay = document.getElementById('room-code-display');
    if (codeDisplay) codeDisplay.innerText = roomCode;
    const pinDisplay = document.getElementById('master-pin-value');
    if (pinDisplay) pinDisplay.innerText = masterPin;
    if (typeof renderRoomQr === 'function') renderRoomQr();
}

function setNetBanner(text) {
    const banner = document.getElementById('net-banner');
    if (!banner) return;
    banner.innerText = text || '';
    banner.style.display = text ? 'block' : 'none';
}

// ---------------------------------------------------------------------------
// Connexions entrantes
// ---------------------------------------------------------------------------
function setupIncomingConnection(conn) {
    conn.on('data', (data) => { conn._seen = Date.now(); handleNetworkData(conn, data); });
    conn.on('close', () => onConnectionClosed(conn));
    conn.on('error', () => onConnectionClosed(conn));
}

function onConnectionClosed(conn) {
    if (conn._isMaster) masterConns.delete(conn);
    const name = conn._teamName;
    if (name && connections[name] === conn) {
        delete connections[name];
        markTeamOnline(name, false);
    }
}

function safeSend(conn, msg) {
    if (conn && conn.open) {
        try {
            conn.send(msg);
            // Estimation du volume envoyé (JSON + en-têtes), pour le suivi du quota TURN
            conn._bytesOut = (conn._bytesOut || 0) + JSON.stringify(msg).length + 60;
        } catch (e) { }
    }
}

// Messages d'état « continus » : inutile de renvoyer exactement le même au même téléphone
const DEDUP_TYPES = ['score', 'timer', 'answer_timer', 'features', 'recap'];
function sendToTeam(teamName, msg) {
    const conn = connections[teamName];
    if (!conn) return;
    if (msg && DEDUP_TYPES.includes(msg.type)) {
        const json = JSON.stringify(msg);
        if (!conn._last) conn._last = {};
        if (conn._last[msg.type] === json) return;
        conn._last[msg.type] = json;
    }
    safeSend(conn, msg);
}

function broadcastToTeams(msg) { Object.keys(connections).forEach(name => sendToTeam(name, msg)); }

function handleNetworkData(conn, data) {
    if (!data || typeof data !== 'object') return;
    if (conn._teamName) touchTeam(conn._teamName);
    conn._bytesIn = (conn._bytesIn || 0) + 80;

    switch (data.type) {
        case 'pong': handlePong(conn, data); break;
        case 'join': handleJoin(conn, data); break;
        case 'join_master': {
            // Code à 4 chiffres : après 5 erreurs, plus aucun essai pendant 30 s (puis 1, 2, 4 min…), même avec le bon code
            const now = Date.now();
            if (now < masterAuth.lockedUntil) {
                safeSend(conn, { type: 'master_denied', locked: Math.ceil((masterAuth.lockedUntil - now) / 1000) });
                setTimeout(() => { try { conn.close(); } catch (e) { } }, 500);
                break;
            }
            const viewer = typeof viewerPinFor === 'function' && masterPin && String(data.pin || '') === viewerPinFor(masterPin);
            if (String(data.pin || '') === masterPin || viewer) {
                masterAuth.fails = 0;
                conn._isMaster = true;
                conn._readOnly = !!viewer;   // Co-animateur / arbitre : voit tout, ne commande rien
                masterConns.add(conn);
                safeSend(conn, { type: 'master_joined', v: APP_VERSION, readOnly: !!viewer });
                if (data.v && data.v !== APP_VERSION) showVersionWarning('La télécommande');
                if (typeof syncMaster === 'function') syncMaster();
            } else {
                masterAuth.fails++;
                let locked = 0;
                if (masterAuth.fails >= 5) {
                    const ms = Math.min(5 * 60000, 30000 * Math.pow(2, masterAuth.fails - 5));
                    masterAuth.lockedUntil = now + ms;
                    locked = Math.ceil(ms / 1000);
                    if (typeof showToast === 'function') showToast(`Code télécommande : trop d'essais, bloqué ${locked} s.`);
                }
                safeSend(conn, { type: 'master_denied', locked });
                setTimeout(() => { try { conn.close(); } catch (e) { } }, 500);
            }
            break;
        }
        case 'master_cmd':
            // Seules les télécommandes qui ont donné le bon code PIN peuvent piloter le jeu
            if (conn._isMaster && !conn._readOnly && typeof handleMasterCommand === 'function') handleMasterCommand(data);
            break;
        case 'buzz':
            // L'équipe est celle de la connexion, jamais celle annoncée dans le message
            if (conn._teamName && connections[conn._teamName] === conn) handleIncomingBuzz(conn._teamName, conn);
            break;
        case 'answer':
            // Quiz personnalisé : réponse à une question simultanée (QCM, estimation, image…)
            if (conn._teamName && connections[conn._teamName] === conn && typeof onSimAnswer === 'function') onSimAnswer(conn._teamName, data);
            break;
        case 'draft':
            // Sélection pas encore validée : gardée si le temps se termine avant « Valider »
            if (conn._teamName && connections[conn._teamName] === conn && typeof onSimDraft === 'function') onSimDraft(conn._teamName, data);
            break;
        case 'joker':
            // Joker utilisé depuis le téléphone (50/50 ou deuxième chance)
            if (conn._teamName && connections[conn._teamName] === conn && typeof onJokerRequest === 'function') onJokerRequest(conn._teamName, data);
            break;
        case 'react':
            // Réaction (emoji) envoyée depuis un téléphone
            if (conn._teamName && connections[conn._teamName] === conn && typeof onReaction === 'function') onReaction(conn._teamName, data.e);
            break;
        case 'bet':
            // Pari : mise envoyée depuis le téléphone
            if (conn._teamName && connections[conn._teamName] === conn && typeof onTeamBet === 'function') onTeamBet(conn._teamName, data.amount);
            break;
        case 'grid_pick':
            // Grille de catégories : l'équipe qui a la main choisit une case depuis son téléphone
            if (conn._teamName && connections[conn._teamName] === conn && typeof onGridPickRequest === 'function') onGridPickRequest(conn._teamName, data);
            break;
        case 'choose_theme':
            // Manche 2 : l'équipe valide son thème depuis son téléphone
            if (conn._teamName && connections[conn._teamName] === conn && typeof onTeamChoosesTheme === 'function') onTeamChoosesTheme(conn._teamName, data.cat);
            break;
    }
}

function rejectJoin(conn, reason) {
    safeSend(conn, { type: 'join_rejected', reason });
    setTimeout(() => { try { conn.close(); } catch (e) { } }, 500);
}

function handleJoin(conn, data) {
    const name = typeof data.teamName === 'string' ? data.teamName.trim().slice(0, 15) : '';
    const playerId = typeof data.playerId === 'string' ? data.playerId.slice(0, 64) : '';
    if (!name || !playerId) return rejectJoin(conn, 'invalid');
    // Équipe retirée par l'animateur : ce téléphone ne revient pas tout seul
    if (typeof removedPlayerIds !== 'undefined' && removedPlayerIds.includes(playerId)) return rejectJoin(conn, 'removed');

    // 1. Ce téléphone est déjà connu : c'est une reconnexion (quel que soit le nom tapé)
    let team = teams.find(t => t.playerId === playerId);

    if (!team) {
        const sameName = teams.find(t => t.name.toLowerCase() === name.toLowerCase());
        if (sameName) {
            // 2. Nom déjà pris par un téléphone connecté : refusé (évite le vol d'équipe)
            if (sameName.playerId && isTeamOnline(sameName.name)) return rejectJoin(conn, 'name_taken');
            // 3. Équipe ajoutée à la main, ou ancien téléphone hors ligne : on la reprend
            sameName.playerId = playerId;
            team = sameName;
        } else {
            team = addTeam(name, playerId, typeof data.emoji === 'string' ? data.emoji : null);
            if (!team) return rejectJoin(conn, 'invalid');
        }
    }
    if (data.v && data.v !== APP_VERSION) showVersionWarning('Le téléphone de « ' + team.name + ' »');

    const previous = connections[team.name];
    conn._teamName = team.name;
    connections[team.name] = conn;
    if (previous && previous !== conn) { try { previous.close(); } catch (e) { } }

    markTeamOnline(team.name, true);
    safeSend(conn, { type: 'joined', teamName: team.name, emoji: team.emoji, v: APP_VERSION });
    sendStateTo(team.name);
    if (typeof saveGameState === 'function') saveGameState();
    if (typeof syncMaster === 'function') syncMaster();
}

// ---------------------------------------------------------------------------
// Présence et latence (ping toutes les 3 s)
// ---------------------------------------------------------------------------
// Version différente sur un appareil (il se recharge tout seul, mais on prévient l'animateur)
let versionWarned = 0;
function showVersionWarning(who) {
    if (Date.now() - versionWarned < 10000 || typeof showToast !== 'function') return;
    versionWarned = Date.now();
    showToast(who + ' utilise une autre version du jeu : il va se recharger.');
}

function heartbeatActive() {
    return isQuestionActive || !!currentBuzzedTeam || !!buzzWindow ||
        (typeof readingPhase !== 'undefined' && !!readingPhase) ||
        (typeof sim !== 'undefined' && !!sim && !sim.closed);
}

function heartbeat() {
    const now = Date.now();
    // Téléphone silencieux depuis trop longtemps : hors ligne (vérifié chaque seconde)
    Object.keys(connections).forEach(name => {
        const st = teamNet[name];
        if (st && st.online && now - st.lastSeen > OFFLINE_AFTER_MS) markTeamOnline(name, false);
    });
    if (now - lastHeartbeatAt < (heartbeatActive() ? HEARTBEAT_ACTIVE_MS : HEARTBEAT_IDLE_MS) - 50) return;
    lastHeartbeatAt = now;
    Object.keys(connections).forEach(name => safeSend(connections[name], { type: 'ping', t: now }));
    masterConns.forEach(c => safeSend(c, { type: 'ping', t: now }));
}

function touchTeam(name) {
    if (!teamNet[name]) teamNet[name] = { rtt: null, lastSeen: 0, online: false };
    teamNet[name].lastSeen = Date.now();
    if (!teamNet[name].online && connections[name]) markTeamOnline(name, true);
}

function handlePong(conn, data) {
    const name = conn._teamName;
    if (!name || typeof data.t !== 'number') return;
    const rtt = Date.now() - data.t;
    if (rtt < 0 || rtt > 10000) return;
    const st = teamNet[name];
    // Variation de la latence (gigue) : sert à dimensionner la fenêtre d'équité
    st.jitter = st.rtt == null ? 0 : Math.round((st.jitter || 0) * 0.7 + Math.abs(rtt - st.rtt) * 0.3);
    st.rtt = st.rtt == null ? rtt : Math.round(st.rtt * 0.7 + rtt * 0.3);
}

// Temps de trajet estimé téléphone -> écran (moitié de l'aller-retour, plafonnée)
function oneWayMs(name) {
    const st = teamNet[name];
    if (!st || st.rtt == null) return MAX_LATENCY_COMPENSATION_MS; // inconnue : on reste prudent
    return Math.min(MAX_LATENCY_COMPENSATION_MS, st.rtt / 2);
}

// Durée de la fenêtre d'équité après le premier buzz reçu (celui de « firstTeam »)
function buzzWindowMs(firstTeam) {
    let wait = 0;
    Object.keys(connections).forEach(name => {
        if (name === firstTeam) return;
        const t = getTeam(name);
        if (!t || t.blocked || !isTeamOnline(name)) return; // ne peut pas buzzer
        const st = teamNet[name];
        const jitter = st && st.jitter ? Math.min(100, st.jitter) : 0;
        wait = Math.max(wait, oneWayMs(name) - oneWayMs(firstTeam) + jitter + BUZZ_WINDOW_MARGIN_MS);
    });
    return Math.round(Math.min(BUZZ_WINDOW_MAX_MS, Math.max(0, wait)));
}

function isTeamOnline(name) { return !!(teamNet[name] && teamNet[name].online && connections[name]); }

// Une équipe ajoutée à la main (sans téléphone) n'est jamais affichée « hors ligne »
function isTeamOffline(name) {
    const team = getTeam(name);
    return !!(team && team.playerId && !isTeamOnline(name));
}

function markTeamOnline(name, online) {
    if (!teamNet[name]) teamNet[name] = { rtt: null, lastSeen: 0, online: false };
    const st = teamNet[name];
    if (online) st.lastSeen = Date.now();
    if (st.online === online) return;
    st.online = online;
    refreshPresenceIndicators();
    if (typeof syncMaster === 'function') syncMaster();
}

function refreshPresenceIndicators() {
    document.querySelectorAll('[data-team]').forEach(el => {
        el.classList.toggle('offline', isTeamOffline(el.getAttribute('data-team')));
    });
}

// ---------------------------------------------------------------------------
// Suivi des données (quota du relais TURN)
// ---------------------------------------------------------------------------
// Pour chaque connexion : passe-t-elle par le relais TURN ? Combien d'octets échangés ?
// Mesuré par le navigateur (getStats) quand c'est possible, sinon estimé.
const netStats = { relayBytesDone: 0, totalBytesDone: 0, conns: new Map() };

async function connStats(conn) {
    const pc = conn && conn.peerConnection;
    const out = { relay: null, bytes: (conn._bytesOut || 0) + (conn._bytesIn || 0) };
    if (!pc || typeof pc.getStats !== 'function') return out;
    try {
        const report = await pc.getStats();
        let pair = null;
        report.forEach(r => {
            if (r.type === 'transport' && r.selectedCandidatePairId) pair = report.get(r.selectedCandidatePairId);
        });
        if (!pair) report.forEach(r => { if (r.type === 'candidate-pair' && (r.nominated || r.selected) && r.state === 'succeeded') pair = r; });
        if (pair) {
            const local = report.get(pair.localCandidateId), remote = report.get(pair.remoteCandidateId);
            out.relay = !!((local && local.candidateType === 'relay') || (remote && remote.candidateType === 'relay'));
            out.bytes = (pair.bytesSent || 0) + (pair.bytesReceived || 0);
        }
    } catch (e) { }
    return out;
}

async function updateNetStats() {
    const live = [...Object.values(connections), ...masterConns];
    for (const conn of live) {
        const st = await connStats(conn);
        netStats.conns.set(conn, st);
    }
    // Connexions fermées : leur total est gardé
    netStats.conns.forEach((st, conn) => {
        if (!live.includes(conn) && !conn.open) {
            netStats.totalBytesDone += st.bytes;
            if (st.relay) netStats.relayBytesDone += st.bytes;
            netStats.conns.delete(conn);
        }
    });
    if (typeof onNetStatsUpdated === 'function') onNetStatsUpdated();
}

function netStatsSummary() {
    let relayed = 0, phones = 0, relayBytes = netStats.relayBytesDone, totalBytes = netStats.totalBytesDone;
    netStats.conns.forEach((st, conn) => {
        if (!conn.open) return;
        phones++;
        totalBytes += st.bytes;
        if (st.relay) { relayed++; relayBytes += st.bytes; }
    });
    return { connections: phones, relayed, relayBytes, totalBytes };
}

// ---------------------------------------------------------------------------
// État à afficher sur un téléphone (utilisé à la reconnexion et après chaque buzz)
// ---------------------------------------------------------------------------
function computeRanks() {
    const sorted = [...teams].sort((a, b) => b.score - a.score);
    let rank = 1;
    return sorted.map((t, i) => {
        if (i > 0 && t.score < sorted[i - 1].score) rank++;
        return { name: t.name, score: t.score, rank };
    });
}

function isWaitingInBuzzQueue(teamName) {
    return buzzQueue.includes(teamName) || !!(buzzWindow && buzzWindow.entries.some(e => e.team === teamName));
}

function stateMessageFor(teamName) {
    const team = getTeam(teamName);
    const lock = (text) => ({ type: 'lock', winner: text });
    const screen = typeof currentScreen !== 'undefined' ? currentScreen : '';

    if (!team) return lock("Regardez l'écran");
    // Pause / entracte : tout le monde regarde l'écran
    if (typeof pauseState !== 'undefined' && pauseState && screen !== 'podium' && screen !== 'stats') return lock('Pause');
    if (screen === 'podium' || screen === 'stats') {
        const r = computeRanks().find(t => t.name === teamName);
        return { type: 'podium_result', rank: r.rank, score: r.score };
    }
    if (['home', 'teams', 'rules'].includes(screen)) return lock('En attente du début…');
    if (screen === 'pre_podium') return lock('Fin du jeu !');
    if (screen === 'p2_cat') return (typeof themeMessageFor === 'function' && themeMessageFor(teamName)) || lock('Choix du thème...');
    if (screen === 'tiebreak_intro') return lock('Égalité : départage…');
    // Quiz personnalisé : question où tout le monde répond sur son téléphone
    if (typeof simMessageFor === 'function') { const m = simMessageFor(teamName); if (m) return m; }
    if (screen === 'c_intro' || screen === 'c_end') return lock("Regardez l'écran");
    // Mode stand : pas de buzz (personne pour juger), on suit sur l'écran
    if (typeof standActive === 'function' && standActive()) return lock("Regardez l'écran");
    if (currentBuzzedTeam === teamName) return { type: 'lock', winner: teamName, hand: true };
    if (team.blocked) {
        const m = lock(team.blockedLabel || 'Bloqué');
        // Joker « deuxième chance » : proposé à l'équipe qui vient de se tromper
        if (typeof secondChanceAvailable === 'function' && secondChanceAvailable(team)) { m.joker = 'second'; m.jokerLeft = jokerLeft(team, 'second'); }
        return m;
    }
    if (isWaitingInBuzzQueue(teamName)) return lock('⏳ Buzz reçu, en attente…');
    if (typeof stealWaitActive === 'function' && stealWaitActive()) return lock('🦊 Vol possible…');
    if (buzzWindow) return lock('Buzz en cours…');
    if (currentBuzzedTeam) return { type: 'lock', winner: currentBuzzedTeam, hand: true };
    if (currentPhase === 'p2_q' && !isQuestionActive && !isAnswerRevealed) {
        const active = activeTeamIndex !== -1 ? teams[activeTeamIndex] : null;
        return active ? { type: 'lock', winner: active.name, hand: true } : lock('Écoutez bien...');
    }
    // Lecture de la question (option faux départ) : le bouton reste appuyable… à vos risques
    // Mode « verrouillé » : le bouton ne réagit pas du tout pendant la lecture (aucune pénalité)
    if (typeof readingPhase !== 'undefined' && readingPhase) {
        if (typeof teamFalseStartMode === 'function' && teamFalseStartMode(team) === 3) return lock('🔒 Écoutez la question…');
        return team.falseStart ? lock('Faux départ !') : { type: 'listen' };
    }
    if (team.penaltyUntil && team.penaltyUntil > Date.now()) return lock('Faux départ : patientez…');
    if (!isQuestionActive) return lock("Regardez l'écran");
    return { type: 'unlock' };
}

function sendStateTo(teamName) {
    sendToTeam(teamName, stateMessageFor(teamName));
    // Score, rang et minuteur (définis par js/index.js)
    if (typeof extraStateMessagesFor === 'function') extraStateMessagesFor(teamName).forEach(m => sendToTeam(teamName, m));
}

// ---------------------------------------------------------------------------
// Buzzers
// ---------------------------------------------------------------------------
let buzzOpenedAt = 0;   // Pour les statistiques (temps de réaction)
function openBuzzers() {
    isQuestionActive = true;
    buzzOpenedAt = performance.now();
    currentBuzzedTeam = null;
    buzzQueue = [];
    if (buzzWindow) { clearTimeout(buzzWindow.timer); buzzWindow = null; }
    // Annulation en cours : l'état réel des téléphones est renvoyé à la fin
    if (typeof isRestoring !== 'undefined' && isRestoring) return;
    Object.keys(connections).forEach(teamName => {
        const team = getTeam(teamName);
        if (team && !team.blocked && team.penaltyUntil > Date.now()) {
            // Faux départ (mode doux) : le buzzer s'ouvre un peu plus tard pour cette équipe
            sendToTeam(teamName, { type: 'lock', winner: 'Faux départ : patientez…' });
            setTimeout(() => sendStateTo(teamName), team.penaltyUntil - Date.now() + 50);
            return;
        }
        // Équipe bloquée : son état complet (avec, s'il reste, le joker « deuxième chance »)
        sendToTeam(teamName, team && team.blocked ? stateMessageFor(teamName) : { type: 'unlock' });
    });
}

function handleIncomingBuzz(teamName, conn) {
    const team = getTeam(teamName);
    // Question simultanée (quiz personnalisé) : on répond sur le téléphone, pas de buzz
    if (typeof currentPhase !== 'undefined' && currentPhase === 'sim') { if (team) sendStateTo(teamName); return; }
    // Pause / entracte : buzz ignoré
    if (typeof pauseState !== 'undefined' && pauseState) { if (team) sendStateTo(teamName); return; }
    // Buzz pendant la lecture de la question : faux départ
    if (team && typeof readingPhase !== 'undefined' && readingPhase) {
        if (!team.blocked && !team.falseStart && typeof onFalseStart === 'function') onFalseStart(teamName);
        sendStateTo(teamName);
        return;
    }
    if (team && team.penaltyUntil > Date.now()) { sendStateTo(teamName); return; }
    // Temps réservé au joker vol : buzzers fermés
    if (team && typeof stealWaitActive === 'function' && stealWaitActive()) { sendStateTo(teamName); return; }
    // Buzz refusé ou en double : on renvoie l'état réel pour ne pas laisser le téléphone sur « ENVOI… »
    if (!isQuestionActive || !team || team.blocked || currentBuzzedTeam === teamName || isWaitingInBuzzQueue(teamName)) {
        sendStateTo(teamName);
        return;
    }

    if (currentBuzzedTeam) {
        // Quelqu'un a déjà la main
        if (currentPhase !== 'p2_q') buzzQueue.push(teamName);
        sendStateTo(teamName);
        return;
    }

    // Mode stand : personne pour juger un buzz, les questions à buzzer sont seulement affichées
    if (typeof standActive === 'function' && standActive()) { sendStateTo(teamName); return; }
    const rtt = teamNet[teamName] && teamNet[teamName].rtt != null ? teamNet[teamName].rtt : 0;
    const compensation = Math.min(MAX_LATENCY_COMPENSATION_MS, rtt / 2);
    const isFirst = !buzzWindow;
    if (isFirst) {
        const duration = buzzWindowMs(teamName);
        buzzWindow = { entries: [], duration, timer: setTimeout(closeBuzzWindow, duration) };
    }
    buzzWindow.entries.push({ team: teamName, t: performance.now() - compensation });
    safeSend(conn, { type: 'lock', winner: '⏳ Buzz reçu, en attente…' });

    // Premier buzz : on verrouille tout de suite les autres téléphones.
    // Un buzz déjà parti reste accepté jusqu'à la fin de la fenêtre (équité inchangée).
    if (isFirst) {
        Object.keys(connections).forEach(name => {
            if (name === teamName) return;
            const t = getTeam(name);
            if (t && !t.blocked) sendToTeam(name, { type: 'lock', winner: 'Buzz en cours…' });
        });
    }
}

function closeBuzzWindow() {
    const w = buzzWindow;
    buzzWindow = null;
    if (!w) return;
    const ordered = w.entries
        .sort((a, b) => a.t - b.t)
        .map(e => e.team)
        .filter(name => { const t = getTeam(name); return t && !t.blocked; });

    // La question a été fermée entre-temps (réponse révélée...)
    if (!isQuestionActive || currentBuzzedTeam || ordered.length === 0) {
        w.entries.forEach(e => sendStateTo(e.team));
        return;
    }
    if (currentPhase !== 'p2_q') buzzQueue.push(...ordered.slice(1));
    // Statistiques : temps de réaction (depuis l'ouverture des buzzers, latence compensée)
    if (typeof recordBuzzReaction === 'function') w.entries.forEach(e => recordBuzzReaction(e.team, e.t));
    triggerBuzzPopup(ordered[0]);
    if (currentPhase === 'p2_q') ordered.slice(1).forEach(sendStateTo);
}

function processNextInQueue() {
    while (buzzQueue.length > 0) {
        const nextTeam = buzzQueue.shift();
        const team = getTeam(nextTeam);
        if (team && !team.blocked) { triggerBuzzPopup(nextTeam); return; }
    }
}

function triggerBuzzPopup(teamName) {
    currentBuzzedTeam = teamName;
    if (typeof Sfx !== 'undefined') Sfx.play('buzz');
    const team = getTeam(teamName);
    document.getElementById('buzz-team-name').innerText = (team ? team.emoji + ' ' : '') + teamName;
    document.getElementById('buzz-popup').style.display = 'flex';

    const btnReveal = document.getElementById('btn-reveal');
    if (btnReveal) btnReveal.style.display = 'none';
    // Le minuteur s'arrête pendant que l'équipe répond
    if (typeof pauseQuestionTimer === 'function') pauseQuestionTimer();
    // Compte à rebours pour répondre
    if (typeof startAnswerTimer === 'function') startAnswerTimer(teamName);

    broadcastToTeams({ type: 'lock', winner: teamName, hand: true });
    // Les équipes en file d'attente gardent leur message « en attente »
    buzzQueue.forEach(sendStateTo);

    if (typeof currentPhase !== 'undefined' && currentPhase === 'p3_q') {
        if (typeof p3RevealInterval !== 'undefined' && p3RevealInterval) {
            clearInterval(p3RevealInterval);
            p3RevealInterval = null;
        }
    }
    if (typeof syncMaster === 'function') syncMaster();
}

function resetBuzzerBlocks() {
    teams.forEach(t => { t.blocked = false; t.blockedLabel = ''; t.falseStart = false; t.penaltyUntil = 0; });
}
