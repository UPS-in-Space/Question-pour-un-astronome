// about.js : réglages de l'association (config/asso.js), logo de l'association et encart « À propos »
// ---------------------------------------------------------------------------
// Chargé par toutes les pages, juste après config/asso.js. Expose window.QPA :
//   QPA.config        configuration complète (valeurs par défaut + config/asso.js)
//   QPA.version       version du site (numéro ?v= ajouté par outils/maj-version.js)
//   QPA.assoLogoHtml  balise <img> du logo de l'association (ou '' sans logo)
//   QPA.openAbout()   ouvre l'encart « À propos » (crédits, licence, code source, données)
// ---------------------------------------------------------------------------
(function () {
    'use strict';

    const DEFAULTS = {
        association: { name: 'UPS in Space', logo: 'assets/ups-in-space.png', url: '' },
        adaptedBy: '',
        sourceUrl: 'https://github.com/loxuskingstar/Question-pour-un-astronome',
        accentColor: '',
        theme: null,
        turnCredentialsUrl: '',
        peerServer: null,
        offlineCache: true,
        bank: null
    };
    const user = (window.QPA_CONFIG && typeof window.QPA_CONFIG === 'object') ? window.QPA_CONFIG : {};
    const cfg = Object.assign({}, DEFAULTS, user);
    cfg.association = Object.assign({}, DEFAULTS.association, user.association || {});

    const me = document.currentScript;
    const vMatch = me && /[?&]v=([^&#]+)/.exec(me.src || '');
    const version = vMatch ? decodeURIComponent(vMatch[1]) : '';

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    function safeUrl(u) { return /^https?:\/\//i.test(String(u || '')) ? String(u) : ''; }

    // Couleur d'accent de l'association (remplace le jaune de la charte)
    if (/^#[0-9a-f]{3,8}$/i.test(cfg.accentColor || '')) document.documentElement.style.setProperty('--sun', cfg.accentColor);

    // Thème du club (config/asso.js › theme) : palette, image de fond, police des titres
    (function applyTheme(t) {
        if (!t || typeof t !== 'object') return;
        const root = document.documentElement.style;
        const color = v => /^#[0-9a-f]{3,8}$/i.test(String(v || ''));
        const map = { background: '--navy', surface: '--surface', surface2: '--surface-2', text: '--white', title: '--cream', muted: '--muted', accent: '--sun', slate: '--slate', ink: '--ink' };
        Object.entries(map).forEach(([k, v]) => { if (t.colors && color(t.colors[k])) root.setProperty(v, t.colors[k]); });
        if (t.backgroundImage && /^[\w./-]+\.(png|jpe?g|webp|svg)$/i.test(t.backgroundImage)) {
            const css = document.createElement('style');
            css.textContent = `body { background-image: linear-gradient(rgba(0,0,0,.35), rgba(0,0,0,.35)), url("${t.backgroundImage}"); background-size: cover; background-attachment: fixed; background-position: center; }`;
            document.head.appendChild(css);
        }
        if (t.titleFont && t.titleFont.name && /^[\w ./-]+$/.test(t.titleFont.name)) {
            if (t.titleFont.url && /^[\w./-]+\.(woff2?|ttf|otf)$/i.test(t.titleFont.url)) {
                const css = document.createElement('style');
                css.textContent = `@font-face { font-family: "${t.titleFont.name}"; src: url("${t.titleFont.url}"); font-display: swap; }`;
                document.head.appendChild(css);
            }
            root.setProperty('--font-title', `"${t.titleFont.name}", sans-serif`);
        }
    })(cfg.theme);

    // Copie de secours du site (sw.js) : réseau d'abord, la copie ne sert que si Internet ne répond pas.
    // Seulement en https (ou sur cet ordinateur) ; jamais pendant les tests automatiques.
    (function offlineCopy() {
        if (!('serviceWorker' in navigator) || !window.isSecureContext || navigator.webdriver) return;
        if (cfg.offlineCache === false) {
            navigator.serviceWorker.getRegistrations().then(list => list.forEach(r => r.unregister())).catch(() => { });
            if (window.caches) caches.delete('qpa-site').catch(() => { });
            return;
        }
        window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => { }); });
    })();

    function assoLogoHtml(cls) {
        if (!cfg.association.logo) return '';
        return `<img class="${esc(cls || '')}" src="${esc(cfg.association.logo)}" alt="${esc(cfg.association.name)}" onerror="this.remove()">`;
    }

    // <img data-asso-logo> écrits dans les pages : reçoivent le logo configuré (ou disparaissent)
    function applyLogos(root) {
        (root || document).querySelectorAll('img[data-asso-logo]').forEach(img => {
            if (!cfg.association.logo) { img.remove(); return; }
            img.alt = cfg.association.name || '';
            img.onerror = () => img.remove();
            img.src = cfg.association.logo;
            img.removeAttribute('data-asso-logo');
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => applyLogos());
    else applyLogos();

    function openAbout() {
        closeAbout();
        const name = esc(cfg.association.name || 'UPS in Space');
        const assoUrl = safeUrl(cfg.association.url);
        const source = safeUrl(cfg.sourceUrl) || DEFAULTS.sourceUrl;
        const box = document.createElement('div');
        box.className = 'about-overlay';
        box.id = 'about-overlay';
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-modal', 'true');
        box.setAttribute('aria-labelledby', 'about-title');
        box.innerHTML = `
            <div class="about-sheet">
                <span class="eyebrow">À propos</span>
                <h2 id="about-title">Questions pour un Astronome</h2>
                <p class="about-credit">Un projet <strong>UPS in Space</strong><span>développé par Nathan</span></p>
                ${cfg.adaptedBy ? `<p class="about-adapted">Version adaptée par <strong>${esc(cfg.adaptedBy)}</strong></p>` : ''}
                ${cfg.association.name && cfg.association.name !== 'UPS in Space'
                    ? `<p class="about-adapted">Proposé par ${assoUrl ? `<a href="${esc(assoUrl)}" target="_blank" rel="noopener">${name}</a>` : `<strong>${name}</strong>`}</p>` : ''}
                <dl class="about-list">
                    <dt>Version</dt><dd>${esc(version || (typeof APP_VERSION !== 'undefined' ? APP_VERSION : '?'))}</dd>
                    <dt>Licence</dt><dd>Logiciel libre sous licence <a href="https://www.gnu.org/licenses/agpl-3.0.fr.html" target="_blank" rel="noopener">GNU AGPL-3.0</a></dd>
                    <dt>Code source</dt><dd><a href="${esc(source)}" target="_blank" rel="noopener">${esc(source.replace(/^https?:\/\//, ''))}</a></dd>
                </dl>
                <h3>Vos données</h3>
                <p>Pas de compte, pas de publicité, aucun suivi. Les noms d'équipe, avatars et réglages restent dans votre navigateur.
                   Les téléphones échangent directement avec l'écran de jeu (connexion chiffrée), avec l'aide d'un serveur de mise en relation
                   et, si besoin, d'un relais : rien n'y est conservé par le jeu.</p>
                <h3>Composants utilisés</h3>
                <p class="about-small">PeerJS (MIT), fflate (MIT), qrcode.js (MIT), canvas-confetti (ISC), polices Chau Philomene One et Josefin Sans (SIL OFL 1.1).</p>
                <div class="about-actions"><button type="button" class="btn btn-primary" data-about-close>Fermer</button></div>
            </div>`;
        box.addEventListener('click', e => { if (e.target === box || e.target.closest('[data-about-close]')) closeAbout(); });
        document.body.appendChild(box);
        const btn = box.querySelector('[data-about-close]');
        if (btn) btn.focus();
        document.addEventListener('keydown', onKey, true);
    }
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closeAbout(); } }
    function closeAbout() {
        const el = document.getElementById('about-overlay');
        if (el) el.remove();
        document.removeEventListener('keydown', onKey, true);
    }

    window.QPA = { config: cfg, version, assoLogoHtml, applyLogos, openAbout, closeAbout };
})();
