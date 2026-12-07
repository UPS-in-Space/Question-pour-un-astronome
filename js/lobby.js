// js/lobby.js : écran d'attente pour le public, avant le début de la partie
// ---------------------------------------------------------------------------
// Depuis l'inscription des équipes (bouton « Écran d'attente », touche A, ou télécommande) : plein écran
// avec un grand QR code, le code du salon, les équipes qui arrivent en direct et, si on veut, un compte à
// rebours (« La partie commence dans 4:59 »). La musique d'ambiance continue (réglage Ambiance).
// Rien ne démarre tout seul : à la fin du compte à rebours, l'animateur lance la partie quand il veut.
// Échap, le bouton « Fermer » ou le passage aux règles referment l'écran d'attente.
// ---------------------------------------------------------------------------
'use strict';

const lobby = { on: false, endsAt: 0, minutes: 0, known: new Set(), tick: null };
const LOBBY_MINUTES = [0, 2, 5, 10, 15, 20, 30];

function lobbyEl() { return document.getElementById('lobby'); }

function openLobby() {
    if (currentScreen !== 'teams' || lobby.on) return;
    lobby.on = true;
    lobby.known = new Set(teams.map(t => t.name));
    const el = document.createElement('div');
    el.id = 'lobby';
    el.className = 'lobby';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', "Écran d'attente");
    const stars = Array.from({ length: 110 }, () => `<i style="left:${(Math.random() * 100).toFixed(2)}%;top:${(Math.random() * 100).toFixed(2)}%;--d:${(Math.random() * 4 + 2).toFixed(1)}s;--s:${(Math.random() * 2.6 + 0.8).toFixed(1)}px"></i>`).join('');
    const title = customGame ? (customGame.quiz.meta.title || '') : '';
    // Quiz de base : le logo sert de titre. Quiz personnalisé : petit logo + titre du quiz.
    const head = title
        ? `<img src="assets/logo.png" alt="Questions pour un Astronome" class="lobby-logo small"><h1 class="lobby-title">${escapeHtml(title)}</h1>`
        : `<h1 class="lobby-title-logo"><img src="assets/logo.png" alt="Questions pour un Astronome" class="lobby-logo"></h1>`;
    el.innerHTML = `
        <div class="ss-stars lobby-stars" aria-hidden="true">${stars}</div>
        <div class="lobby-glow" aria-hidden="true"></div>
        <div class="lobby-grid">
            <section class="lobby-join">
                <span class="lobby-label">Scannez pour jouer</span>
                <div class="lobby-qr" id="lobby-qr"></div>
                <div class="lobby-code"><span class="lobby-label">Code du salon</span><b id="lobby-code"></b></div>
                <div class="lobby-url" id="lobby-url"></div>
            </section>
            <section class="lobby-main">
                <div class="lobby-head">${head}</div>
                <div class="lobby-countdown" id="lobby-countdown" aria-live="polite"></div>
                <div class="lobby-teams-block">
                    <div class="lobby-teams-head lobby-label"><i aria-hidden="true"></i><b id="lobby-n"></b></div>
                    <div class="lobby-teams" id="lobby-teams"></div>
                </div>
            </section>
        </div>
        <div class="lobby-ctrl">
            <label>Compte à rebours
                <select id="lobby-minutes">${LOBBY_MINUTES.map(m => `<option value="${m}">${m ? m + ' min' : 'Aucun'}</option>`).join('')}</select>
            </label>
            <button type="button" class="btn btn-secondary btn-sm" id="lobby-close">Fermer</button>
        </div>`;
    document.body.appendChild(el);
    el.querySelector('#lobby-close').addEventListener('click', closeLobby);
    el.querySelector('#lobby-minutes').addEventListener('change', e => setLobbyCountdown(Number(e.target.value)));
    renderLobbyJoin();
    renderLobbyTeams();
    renderLobbyCountdown();
    clearInterval(lobby.tick);
    lobby.tick = setInterval(renderLobbyCountdown, 500);
    syncMaster();
}

function closeLobby() {
    if (!lobby.on) return;
    lobby.on = false;
    clearInterval(lobby.tick);
    const el = lobbyEl();
    if (el) el.remove();
    syncMaster();
}

function setLobbyCountdown(minutes) {
    const m = Math.max(0, Math.min(120, Number(minutes) || 0));
    lobby.endsAt = m ? Date.now() + m * 60000 : 0;
    lobby.minutes = m;
    const sel = document.getElementById('lobby-minutes');
    if (sel) sel.value = LOBBY_MINUTES.includes(m) ? String(m) : '0';
    renderLobbyCountdown();
    syncMaster();
}

function renderLobbyJoin() {
    const qr = document.getElementById('lobby-qr');
    if (!qr) return;
    document.getElementById('lobby-code').textContent = roomCode || '…';
    const url = (joinUrl().split('?')[0]).replace(/^https?:\/\//, '');
    document.getElementById('lobby-url').textContent = url;
    if (qr.dataset.code === String(roomCode) || !roomCode || typeof QRCode === 'undefined') return;
    qr.dataset.code = roomCode;
    qr.innerHTML = '';
    new QRCode(qr, { text: joinUrl(), width: 512, height: 512, colorDark: '#191631', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
}

function renderLobbyTeams() {
    const box = document.getElementById('lobby-teams');
    if (!box) return;
    const n = teams.length;
    document.getElementById('lobby-n').textContent = n ? `${n} ${n > 1 ? words().many : words().one} ${n > 1 ? 'inscrites' : 'inscrite'}` : `En attente des ${words().many}…`;
    // Mise à jour élément par élément : une équipe qui arrive s'anime, les autres ne bougent pas
    const have = new Map([...box.children].map(c => [c.dataset.name, c]));
    teams.forEach((t, i) => {
        let chip = have.get(t.name);
        if (!chip) {
            chip = document.createElement('span');
            chip.dataset.name = t.name;
            chip.className = 'lobby-team' + (lobby.known.has(t.name) ? '' : ' fresh');
            chip.textContent = `${t.emoji} ${t.name}`;
            if (!lobby.known.has(t.name) && typeof Sfx !== 'undefined') Sfx.play('pop');
        }
        have.delete(t.name);
        chip.classList.toggle('offline', isTeamOffline(t.name));
        if (box.children[i] !== chip) box.insertBefore(chip, box.children[i] || null);
    });
    have.forEach(c => c.remove());
    teams.forEach(t => lobby.known.add(t.name));
    box.classList.toggle('many', n > 12);
}

function lobbyLeftMs() { return lobby.endsAt ? Math.max(0, lobby.endsAt - Date.now()) : null; }

function renderLobbyCountdown() {
    const el = document.getElementById('lobby-countdown');
    if (!el) return;
    const sel = document.getElementById('lobby-minutes');
    const left = lobbyLeftMs();
    if (left === null) {
        el.innerHTML = '<span class="lobby-soon">La partie va bientôt commencer</span>';
        el.className = 'lobby-countdown';
        return;
    }
    const s = Math.ceil(left / 1000);
    el.className = 'lobby-countdown timed' + (s <= 10 ? ' soon' : '') + (s === 0 ? ' done' : '');
    el.innerHTML = s ? `<span class="lobby-label">La partie commence dans</span><b>${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</b>` : '<b>Ça commence !</b>';
}

// La liste suit les arrivées ; le QR suit le code du salon
gameHooks.after('renderTeamList', () => { if (lobby.on) { renderLobbyTeams(); renderLobbyJoin(); } });
gameHooks.after('refreshPresenceIndicators', () => { if (lobby.on) renderLobbyTeams(); });
// Quitter l'inscription referme l'écran d'attente
gameHooks.after('afterRenderView', () => { if (lobby.on && currentScreen !== 'teams') closeLobby(); });

// Bouton sur l'écran d'inscription
gameHooks.after('showTeamSetup', () => {
    const actions = mainContent.querySelector('.screen-actions');
    if (!actions || actions.querySelector('.lobby-open')) return;
    actions.insertAdjacentHTML('afterbegin', `<button type="button" class="btn btn-secondary lobby-open" onclick="openLobby()" title="Touche A">Écran d'attente</button>`);
});

document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (e.key === 'Escape' && lobby.on) { e.preventDefault(); closeLobby(); return; }
    if ((e.key === 'a' || e.key === 'A') && currentScreen === 'teams' && !document.querySelector('.ui-dialog, .settings-popup.open')) {
        e.preventDefault();
        if (lobby.on) closeLobby(); else openLobby();
    }
});

// Télécommande : afficher / masquer, compte à rebours
const handleMasterCommandLobbyBase = handleMasterCommand;
window.handleMasterCommand = function (data) {
    if (data && data.action === 'lobby') {
        if (data.on === false) closeLobby();
        else if (data.on === true) openLobby();
        if (data.minutes !== undefined && lobby.on) setLobbyCountdown(data.minutes);
        return;
    }
    return handleMasterCommandLobbyBase(data);
};
const extrasMasterInfoLobbyBase = extrasMasterInfo;
window.extrasMasterInfo = function () {
    const info = extrasMasterInfoLobbyBase();
    info.lobby = currentScreen === 'teams' ? { on: lobby.on, left: lobbyLeftMs() } : null;
    return info;
};
