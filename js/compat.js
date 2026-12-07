// js/compat.js : vérifie que le navigateur peut faire tourner le jeu
// ---------------------------------------------------------------------------
// Chargé en premier sur chaque page et écrit en JavaScript « ancien » (ES5) exprès :
// il doit fonctionner même sur un navigateur trop vieux pour le reste du jeu,
// pour afficher un message clair au lieu d'une page blanche ou d'un jeu qui plante.
// Navigateurs pris en charge : voir README.md (section « Navigateurs »).
// data-webrtc="1" sur la balise <script> : la page a aussi besoin de WebRTC (connexion des téléphones).
// ---------------------------------------------------------------------------
(function () {
    var me = document.currentScript;
    var needsWebrtc = !!(me && me.getAttribute('data-webrtc'));
    var missing = [];

    function has(test) { try { return !!test(); } catch (e) { return false; } }

    if (!has(function () { return window.Promise && window.fetch; })) missing.push('fetch / Promise');
    if (!has(function () { return Object.assign && Array.prototype.includes && Array.from; })) missing.push('ES2016');
    if (!has(function () { return window.CSS && CSS.supports && CSS.supports('--a', '0'); })) missing.push('variables CSS');
    // Pas de test de syntaxe par eval (bloqué par une CSP stricte) : ces fonctions n'existent que dans
    // les navigateurs qui comprennent aussi async/await, les classes, etc. (2019 et après)
    if (!has(function () { return Object.fromEntries && Promise.prototype.finally && String.prototype.padStart; })) missing.push('ES2019');
    if (needsWebrtc && !has(function () { return window.RTCPeerConnection || window.webkitRTCPeerConnection; })) missing.push('WebRTC');

    window.QPA_COMPAT = { ok: missing.length === 0, missing: missing };
    if (!missing.length) return;

    function show() {
        var box = document.createElement('div');
        box.setAttribute('role', 'alert');
        box.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:99999;background:#14213D;color:#FFF8E7;'
            + 'display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;'
            + 'font-family:sans-serif;font-size:18px;line-height:1.5';
        box.innerHTML = '<div style="font-size:48px">🔭</div>'
            + '<h1 style="font-size:24px;margin:12px 0;color:#FFDE3B">Navigateur trop ancien</h1>'
            + '<p style="max-width:420px;margin:0 0 12px">Ce navigateur ne permet pas de jouer à Questions pour un Astronome.</p>'
            + '<p style="max-width:420px;margin:0 0 12px">Mettez à jour votre téléphone ou ouvrez la page dans '
            + '<strong>Chrome</strong>, <strong>Safari</strong>, <strong>Firefox</strong> ou <strong>Edge</strong> récent.</p>'
            + '<p style="font-size:13px;opacity:.6;margin:0">Manquant : ' + missing.join(', ') + '</p>';
        document.body.appendChild(box);
    }
    if (document.body) show();
    else document.addEventListener('DOMContentLoaded', show);
})();
