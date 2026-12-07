// js/phone-prefs.js : réglages personnels du téléphone d'une équipe (son, gros caractères, couleurs adaptées
// au daltonisme), retour visuel quand le téléphone ne vibre pas (iPhone) et historique des réponses.
// ---------------------------------------------------------------------------
// Chargé par buzzer.html avant js/buzzer.js. Tout reste sur le téléphone (localStorage / sessionStorage).
// ---------------------------------------------------------------------------
'use strict';

const PHONE_PREFS_KEY = 'qpa_phone_prefs';
const PHONE_HISTORY_KEY = 'qpa_phone_history';
const phonePrefs = Object.assign({ sound: 1, big: 0, cvd: 0 }, storageGet(PHONE_PREFS_KEY) || {});
const CAN_VIBRATE = typeof navigator.vibrate === 'function';

function applyPhonePrefs() {
    document.documentElement.classList.toggle('big-text', !!phonePrefs.big);
    document.documentElement.classList.toggle('cvd', !!phonePrefs.cvd);
}
applyPhonePrefs();

function setPhonePref(key, value) {
    phonePrefs[key] = value ? 1 : 0;
    storageSet(PHONE_PREFS_KEY, phonePrefs);
    applyPhonePrefs();
    renderPhoneMenu();
}

// Vibration, ou à défaut un éclair à l'écran (Safari sur iPhone ne sait pas vibrer)
function feel(pattern) {
    if (CAN_VIBRATE) { try { navigator.vibrate(pattern); } catch (e) { } return; }
    const total = Array.isArray(pattern) ? pattern.reduce((a, b) => a + b, 0) : Number(pattern) || 0;
    if (total < 60) return; // Petits retours (appui sur un bouton) : rien
    const el = document.getElementById('feel-flash') || Object.assign(document.createElement('div'), { id: 'feel-flash' });
    if (!el.isConnected) document.body.appendChild(el);
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
}

// Petit son quand l'équipe gagne le buzz (désactivable dans le menu ⚙)
let phoneAudio = null;
function phoneBeep(kind) {
    if (!phonePrefs.sound) return;
    try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        phoneAudio = phoneAudio || new AC();
        if (phoneAudio.state === 'suspended') phoneAudio.resume();
        const notes = kind === 'win' ? [660, 880, 1320] : [440];
        notes.forEach((f, i) => {
            const t0 = phoneAudio.currentTime + i * 0.09;
            const o = phoneAudio.createOscillator(), g = phoneAudio.createGain();
            o.type = 'triangle'; o.frequency.value = f;
            g.gain.setValueAtTime(0.0001, t0);
            g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.01);
            g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.18);
            o.connect(g).connect(phoneAudio.destination);
            o.start(t0); o.stop(t0 + 0.2);
        });
    } catch (e) { }
}
// iOS : le son doit être débloqué pendant un geste
['touchend', 'pointerdown'].forEach(t => window.addEventListener(t, () => {
    if (!phonePrefs.sound || phoneAudio) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
        phoneAudio = new AC();
        const src = phoneAudio.createBufferSource();
        src.buffer = phoneAudio.createBuffer(1, 1, 22050);
        src.connect(phoneAudio.destination); src.start(0);
    } catch (e) { }
}, { capture: true, passive: true }));

// ---------------------------------------------------------------------------
// HISTORIQUE DES RÉPONSES DE L'ÉQUIPE (pendant la partie, sur ce téléphone)
// ---------------------------------------------------------------------------
function phoneHistory() { try { return JSON.parse(sessionStorage.getItem(PHONE_HISTORY_KEY)) || []; } catch (e) { return []; } }
function addPhoneHistory(item) {
    const list = phoneHistory();
    if (item.key && list.some(i => i.key === item.key)) {
        const i = list.findIndex(x => x.key === item.key);
        list[i] = item;
    } else list.push(item);
    try { sessionStorage.setItem(PHONE_HISTORY_KEY, JSON.stringify(list.slice(-60))); } catch (e) { }
    renderPhoneMenu();
}
function clearPhoneHistory() { try { sessionStorage.removeItem(PHONE_HISTORY_KEY); } catch (e) { } }

// ---------------------------------------------------------------------------
// MENU ⚙ (réglages + historique)
// ---------------------------------------------------------------------------
function togglePhoneMenu(open) {
    const box = document.getElementById('phone-menu');
    if (!box) return;
    const show = open == null ? box.hidden : open;
    box.hidden = !show;
    if (show) renderPhoneMenu();
}

function renderPhoneMenu() {
    const box = document.getElementById('phone-menu-body');
    if (!box || document.getElementById('phone-menu').hidden) return;
    const row = (key, label, hint) => `
        <label class="pm-row"><span><b>${label}</b><small>${hint}</small></span>
            <input type="checkbox" ${phonePrefs[key] ? 'checked' : ''} onchange="setPhonePref('${key}', this.checked)"></label>`;
    const hist = phoneHistory().slice().reverse();
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    box.innerHTML = `
        ${row('sound', 'Son', 'Petit son quand votre équipe a la main')}
        ${row('big', 'Gros caractères', 'Textes et boutons plus grands')}
        ${row('cvd', 'Couleurs adaptées', 'Bleu / orange et symboles ✓ ✗ au lieu de vert / rouge')}
        <h3 class="pm-title">Vos réponses</h3>
        ${hist.length ? `<ol class="pm-history">${hist.map(h => `
            <li class="${h.points > 0 ? 'good' : h.points < 0 ? 'bad' : ''}">
                <span class="pm-q">${esc(h.q)}</span>
                ${h.mine ? `<span>Votre réponse : ${esc(h.mine)}</span>` : ''}
                ${h.answer ? `<span>Réponse : ${esc(h.answer)}</span>` : ''}
                <b>${h.points > 0 ? '+' + h.points : h.points} pt${Math.abs(h.points) > 1 ? 's' : ''}</b>
            </li>`).join('')}</ol>` : '<p class="pm-empty">Aucune réponse pour le moment.</p>'}`;
}

document.addEventListener('DOMContentLoaded', () => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'phone-menu-btn';
    btn.className = 'phone-menu-btn';
    btn.textContent = '⚙';
    btn.setAttribute('aria-label', 'Réglages et réponses');
    btn.addEventListener('click', () => togglePhoneMenu());
    const box = document.createElement('div');
    box.id = 'phone-menu';
    box.className = 'phone-menu';
    box.hidden = true;
    box.setAttribute('role', 'dialog');
    box.innerHTML = `<div class="pm-sheet"><div class="pm-head"><h2>Réglages</h2>
        <button type="button" class="btn btn-ghost" onclick="togglePhoneMenu(false)">Fermer</button></div>
        <div id="phone-menu-body"></div></div>`;
    box.addEventListener('click', e => { if (e.target === box) togglePhoneMenu(false); });
    document.body.append(btn, box);
});
