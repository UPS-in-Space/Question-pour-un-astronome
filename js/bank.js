// js/bank.js : banque de quiz de l'association (facultative)
// ---------------------------------------------------------------------------
// Parle à un connecteur qui respecte serveur/BANQUE-INTERFACE.md (par ex. serveur/banque.php).
// Activée seulement si config/asso.js contient bank: { url: '…' }. Sans banque, rien ne change :
// les quiz s'ouvrent toujours depuis un fichier .quiz.zip ou le dossier public quizzes/.
// Chargé par l'écran de jeu (index.html, après js/game-extras.js) et l'éditeur (après js/editor-tools.js).
// ---------------------------------------------------------------------------
'use strict';

const QPABank = (function () {
    const cfg = (window.QPA && QPA.config && QPA.config.bank) || null;
    const url = cfg && typeof cfg.url === 'string' ? cfg.url.trim() : '';
    const name = (cfg && cfg.name) || 'Banque du club';
    let csrf = '';
    let user = null;
    let limits = { maxBytes: 30 * 1024 * 1024 };

    function endpoint(action, params) {
        const u = new URL(url, location.href);
        u.searchParams.set('action', action);
        Object.entries(params || {}).forEach(([k, v]) => u.searchParams.set(k, v));
        return u.href;
    }
    const sameSite = () => { try { return new URL(url, location.href).origin === location.origin; } catch (e) { return true; } };
    const creds = () => sameSite() ? 'same-origin' : 'include';

    class BankError extends Error { constructor(code, message) { super(message); this.code = code; } }

    async function call(action, { method = 'GET', body = null, params = null, raw = false } = {}) {
        const opts = { method, credentials: creds(), headers: {}, cache: 'no-store' };
        if (method === 'POST') {
            opts.headers['X-QPA-CSRF'] = csrf;
            if (body instanceof FormData) opts.body = body;
            else { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body || {}); }
        }
        let res;
        try { res = await fetch(endpoint(action, params), opts); }
        catch (e) { throw new BankError('network', 'La banque ne répond pas (réseau ou adresse dans config/asso.js).'); }
        const type = res.headers.get('Content-Type') || '';
        if (raw && res.ok && !type.includes('json')) return new Uint8Array(await res.arrayBuffer());
        let data = null;
        try { data = await res.json(); } catch (e) { throw new BankError('server', `Réponse illisible de la banque (HTTP ${res.status}).`); }
        if (data && data.csrf) csrf = data.csrf;
        if (!data || data.ok === false) {
            if (data && data.error === 'auth_required') user = null;
            throw new BankError(data && data.error || 'server', data && data.message || `Erreur de la banque (HTTP ${res.status}).`);
        }
        return data;
    }

    const api = {
        enabled: () => !!url,
        name,
        user: () => user,
        canWrite: () => !!user && (user.role === 'editor' || user.role === 'admin'),
        BankError,
        async info() {
            const d = await call('info');
            user = d.user || null;
            if (d.limits) limits = d.limits;
            return d;
        },
        async login(u, p) { const d = await call('login', { method: 'POST', body: { user: u, password: p } }); user = d.user; return d.user; },
        async logout() { await call('logout', { method: 'POST' }); user = null; },
        async list() { return (await call('list')).quizzes || []; },
        get: id => call('get', { params: { id }, raw: true }),
        async put(bytes, { id = '', isPublic = null, fileName = 'quiz.quiz.zip' } = {}) {
            if (bytes.length > limits.maxBytes) throw new BankError('too_large', `Quiz trop gros pour la banque (${Math.round(limits.maxBytes / 1048576)} Mo au plus).`);
            const fd = new FormData();
            fd.append('file', new Blob([bytes], { type: 'application/zip' }), fileName);
            if (id) fd.append('id', id);
            if (isPublic != null) fd.append('public', isPublic ? '1' : '0');
            return call('put', { method: 'POST', body: fd });
        },
        remove: id => call('delete', { method: 'POST', body: { id } }),
        setPublic: (id, isPublic) => call('public', { method: 'POST', body: { id, public: !!isPublic } }),
        async catalog() {
            const res = await fetch(endpoint('catalog'), { credentials: creds(), cache: 'no-cache' });
            if (!res.ok) return [];
            const list = await res.json();
            return Array.isArray(list) ? list : [];
        },
        catalogGet: async id => {
            const res = await fetch(endpoint('catalog_get', { id }), { credentials: creds(), cache: 'no-cache' });
            if (!res.ok) throw new BankError('not_found', 'Quiz introuvable dans la banque.');
            return new Uint8Array(await res.arrayBuffer());
        }
    };

    // ------------------------------------------------------------------ Fenêtre (écran de jeu et éditeur)
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    function injectCss() {
        if (document.getElementById('bank-css')) return;
        const st = document.createElement('style');
        st.id = 'bank-css';
        st.textContent = `
.bank-overlay { position: fixed; inset: 0; z-index: 3000; background: rgba(8, 6, 24, .8); display: flex; align-items: center; justify-content: center; padding: 20px; }
.bank-sheet { background: var(--surface, #24204a); color: var(--white, #fff); border-radius: 18px; padding: 22px 24px; width: min(680px, 100%); max-height: 88vh; overflow: auto; text-align: left; font-family: var(--font-body, sans-serif); }
.bank-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 10px; }
.bank-head h2 { margin: 0; font-size: 1.4rem; }
.bank-sheet label { display: block; margin: 10px 0 4px; font-weight: 700; }
.bank-sheet input[type=text], .bank-sheet input[type=password], .bank-sheet input[type=search] { width: 100%; box-sizing: border-box; padding: 10px 12px; border-radius: 10px; border: 1px solid rgba(255,255,255,.2); background: rgba(0,0,0,.25); color: inherit; font: inherit; }
.bank-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 14px; }
.bank-list { list-style: none; padding: 0; margin: 12px 0 0; }
.bank-list li { display: flex; gap: 10px; align-items: center; padding: 10px 0; border-bottom: 1px solid rgba(255,255,255,.08); }
.bank-list .bq-main { flex: 1; min-width: 0; }
.bank-list strong { display: block; }
.bank-list small { color: var(--muted, #A3A2C4); }
.bank-msg { min-height: 1.4em; margin: 8px 0 0; color: var(--muted, #A3A2C4); }
.bank-msg.err { color: #ff8a8a; }
.bank-pub { font-size: .75rem; padding: 2px 8px; border-radius: 999px; background: rgba(110,231,160,.2); color: #6ee7a0; margin-left: 6px; }`;
        document.head.appendChild(st);
    }
    function sheet(title, html) {
        injectCss();
        close();
        const o = document.createElement('div');
        o.className = 'bank-overlay';
        o.id = 'bank-overlay';
        o.innerHTML = `<div class="bank-sheet" role="dialog" aria-label="${esc(title)}"><div class="bank-head"><h2>${esc(title)}</h2>
            <button type="button" class="btn btn-ghost" data-bank="close">Fermer</button></div>${html}</div>`;
        o.addEventListener('click', e => { if (e.target === o || (e.target.dataset && e.target.dataset.bank === 'close')) close(); });
        document.addEventListener('keydown', escClose);
        document.body.appendChild(o);
        return o;
    }
    function escClose(e) { if (e.key === 'Escape') close(); }
    function close() { const o = document.getElementById('bank-overlay'); if (o) o.remove(); document.removeEventListener('keydown', escClose); }
    function setMsg(o, text, err) { const m = o.querySelector('.bank-msg'); if (m) { m.textContent = text; m.classList.toggle('err', !!err); } }

    // Connexion si besoin, puis suite (fn)
    async function withLogin(then) {
        try { await api.info(); } catch (e) { const o = sheet(name, '<p class="bank-msg err"></p>'); setMsg(o, e.message, true); return; }
        if (user) return then();
        const o = sheet(name, `<form class="bank-login"><label for="bank-user">Nom</label><input id="bank-user" type="text" autocomplete="username" required>
            <label for="bank-pass">Mot de passe</label><input id="bank-pass" type="password" autocomplete="current-password" required>
            <div class="bank-row"><button class="btn btn-primary" type="submit">Se connecter</button></div><p class="bank-msg"></p></form>`);
        o.querySelector('#bank-user').focus();
        o.querySelector('form').addEventListener('submit', async e => {
            e.preventDefault();
            setMsg(o, 'Connexion…');
            try { await api.login(o.querySelector('#bank-user').value.trim(), o.querySelector('#bank-pass').value); close(); then(); }
            catch (err) { setMsg(o, err.message, true); }
        });
    }

    // Liste des quiz ; onOpen(bytes, fileName, entry) reçoit le quiz choisi
    api.openPicker = function (onOpen) {
        withLogin(async () => {
            const o = sheet(name, `<input type="search" class="bank-filter" placeholder="Filtrer (titre, auteur)" aria-label="Filtrer">
                <ul class="bank-list"></ul><p class="bank-msg">Chargement…</p>
                <div class="bank-row"><small>Connecté : ${esc(user.name)}</small><button type="button" class="btn btn-ghost" data-bank="logout">Se déconnecter</button></div>`);
            let list = [];
            const render = () => {
                const f = o.querySelector('.bank-filter').value.trim().toLowerCase();
                const shown = list.filter(q => !f || (q.title + ' ' + q.author).toLowerCase().includes(f));
                o.querySelector('.bank-list').innerHTML = shown.map(q => `<li><span class="bq-main"><strong>${esc(q.title)}${q.public ? '<span class="bank-pub">public</span>' : ''}</strong>
                    <small>${[q.author, `${q.questions} question${q.questions > 1 ? 's' : ''}`, q.updated ? new Date(q.updated).toLocaleDateString('fr-FR') : '', q.updatedBy].filter(Boolean).map(esc).join(' · ')}</small></span>
                    <button type="button" class="btn btn-secondary" data-open="${esc(q.id)}">Ouvrir</button>
                    ${api.canWrite() ? `<button type="button" class="btn btn-ghost" data-pub="${esc(q.id)}" title="Visible sur l'écran d'accueil sans connexion">${q.public ? 'Rendre privé' : 'Rendre public'}</button>
                    <button type="button" class="btn btn-ghost" data-del="${esc(q.id)}">Supprimer</button>` : ''}</li>`).join('');
                setMsg(o, list.length ? '' : 'La banque est vide pour le moment.');
            };
            const load = async () => { try { list = await api.list(); render(); } catch (e) { setMsg(o, e.message, true); } };
            o.querySelector('.bank-filter').addEventListener('input', render);
            o.addEventListener('click', async e => {
                const t = e.target;
                if (t.dataset.bank === 'logout') { await api.logout().catch(() => { }); close(); return; }
                const q = list.find(x => x.id === (t.dataset.open || t.dataset.del || t.dataset.pub));
                if (!q) return;
                try {
                    if (t.dataset.open) {
                        setMsg(o, 'Téléchargement…');
                        const bytes = await api.get(q.id);
                        close();
                        onOpen(bytes, (q.title || 'quiz') + '.quiz.zip', q);
                    } else if (t.dataset.pub) {
                        await api.setPublic(q.id, !q.public); await load();
                    } else if (t.dataset.del) {
                        const text = `Supprimer « ${q.title} » de la banque ? (récupérable 30 jours par l'administrateur)`;
                        if (!(typeof uiConfirm === 'function' ? await uiConfirm(text, { ok: 'Supprimer', danger: true }) : confirm(text))) return;
                        await api.remove(q.id); await load();
                    }
                } catch (err) { setMsg(o, err.message, true); }
            });
            load();
        });
    };

    // Envoi d'un quiz (éditeurs) ; makeZip() renvoie { bytes, fileName, title } ; knownId = quiz déjà dans la banque
    api.openSender = function (makeZip, knownId, onSent) {
        withLogin(async () => {
            if (!api.canWrite()) { const o = sheet(name, '<p class="bank-msg err"></p>'); setMsg(o, "Votre compte permet d'ouvrir les quiz, pas d'en envoyer (demandez le rôle « éditeur »).", true); return; }
            let list = [];
            try { list = await api.list(); } catch (e) { }
            const known = knownId && list.find(q => q.id === knownId);
            const o = sheet('Envoyer dans la banque', `
                ${known ? `<label><input type="radio" name="bank-mode" value="replace" checked> Remplacer « ${esc(known.title)} » (la version précédente est gardée)</label>
                <label><input type="radio" name="bank-mode" value="new"> Ajouter comme nouveau quiz</label>` : '<p>Le quiz sera ajouté à la banque.</p>'}
                <label><input type="checkbox" class="bank-public" ${known && known.public ? 'checked' : ''}> Public : visible sur l'écran d'accueil du jeu, sans connexion (réponses comprises)</label>
                <div class="bank-row"><button type="button" class="btn btn-primary" data-bank="send">Envoyer</button></div><p class="bank-msg"></p>`);
            o.querySelector('[data-bank="send"]').addEventListener('click', async e => {
                e.target.disabled = true;
                setMsg(o, 'Préparation du quiz…');
                try {
                    const z = await makeZip();
                    setMsg(o, 'Envoi…');
                    const mode = o.querySelector('input[name="bank-mode"]:checked');
                    const r = await api.put(z.bytes, { id: mode && mode.value === 'replace' ? known.id : '', isPublic: o.querySelector('.bank-public').checked, fileName: z.fileName });
                    setMsg(o, r.replaced ? '✓ Quiz remplacé dans la banque.' : '✓ Quiz ajouté à la banque.');
                    if (onSent) onSent(r.id);
                    setTimeout(close, 1200);
                } catch (err) { setMsg(o, err.message, true); e.target.disabled = false; }
            });
        });
    };
    // Choix entre plusieurs sources (ex. « Depuis un fichier » / « Depuis la banque »)
    api.chooseSource = function (title, options) {
        const o = sheet(title, `<div class="bank-row">${options.map((x, i) => `<button type="button" class="btn ${i ? 'btn-secondary' : 'btn-primary'}" data-src="${i}">${esc(x.label)}</button>`).join('')}</div>`);
        o.addEventListener('click', e => { const i = e.target.dataset.src; if (i != null) { close(); options[+i].fn(); } });
    };
    return api;
})();

// ------------------------------------------------------------------ Branchement sur la page
(function () {
    if (!QPABank.enabled()) return;

    // Éditeur : deux entrées dans le menu « Plus »
    const menu = document.getElementById('ed-more');
    if (menu && typeof doExport === 'function') {
        let bankId = null;
        const item = (label, fn) => {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'ed-more-item'; b.textContent = label;
            b.addEventListener('click', () => { menu.hidden = true; fn(); });
            return b;
        };
        menu.prepend(
            item(`Ouvrir depuis la ${QPABank.name.toLowerCase().startsWith('banque') ? QPABank.name.toLowerCase() : 'banque'}`, () => QPABank.openPicker(async (bytes, fileName, entry) => {
                await openZipFile(new File([bytes], fileName, { type: 'application/zip' }));
                bankId = entry.id;
            })),
            item('Envoyer dans la banque', () => QPABank.openSender(buildExportZip, bankId, id => { bankId = id; }))
        );
        // « Importer d'un autre quiz » (dans une manche) : aussi depuis la banque
        if (typeof openLibrary === 'function') {
            const libBase = openLibrary;
            window.openLibrary = function (roundId) {
                QPABank.chooseSource("Reprendre des questions d'un autre quiz", [
                    { label: 'Depuis un fichier .zip', fn: () => libBase(roundId) },
                    { label: 'Depuis la banque', fn: () => QPABank.openPicker((bytes, fileName) => loadLibrary(roundId, [new File([bytes], fileName, { type: 'application/zip' })])) }
                ]);
            };
        }
        return;
    }

    // Écran de jeu : bouton sur l'accueil, et quiz publics de la banque dans la liste de l'association
    if (typeof customHomeHtml === 'function') {
        const homeBase = customHomeHtml;
        window.customHomeHtml = function () {
            // Bouton de la banque à côté de « Ouvrir un quiz (.zip) »
            const btn = `<button class="btn btn-ghost bank-home" onclick="QPABank.openPicker((b, n) => loadCustomQuizBytes(b, n))">${escapeHtml(QPABank.name)}</button>`;
            const html = homeBase();
            return /<span class="home-quiz-actions[^>]*>/.test(html) ? html.replace(/(<span class="home-quiz-actions[^>]*>)/, '$1' + btn) : html + btn;
        };
        // Fusion au moment de l'affichage : quizzes/index.json peut arriver avant ou après le catalogue
        let bankCatalog = [];
        const mergeCatalog = () => {
            bankCatalog.forEach(q => { if (sharedQuizzes.length < 50 && !sharedQuizzes.some(s => s.bankId === q.bankId)) sharedQuizzes.push(q); });
        };
        const htmlBase = sharedQuizzesHtml;
        window.sharedQuizzesHtml = function () { mergeCatalog(); return htmlBase(); };
        QPABank.catalog().then(list => {
            bankCatalog = list.filter(q => q && /^[a-f0-9]{12}$/.test(q.id || '')).map(q => Object.assign({}, q, { bankId: q.id }));
            if (bankCatalog.length && currentScreen === 'home' && !practiceMode) showHome();
        }).catch(() => { });
        const openBase = openSharedQuiz;
        window.openSharedQuiz = async function (i) {
            const q = sharedQuizzes[i];
            if (!q || !q.bankId) return openBase(i);
            showToast('Chargement du quiz…');
            try { await loadCustomQuizBytes(await QPABank.catalogGet(q.bankId), (q.title || 'quiz') + '.quiz.zip'); }
            catch (e) { (typeof uiAlert === 'function' ? uiAlert : alert)('Impossible de charger ce quiz : ' + (e.message || e)); }
        };
        if (currentScreen === 'home' && !practiceMode) showHome();
    }
})();
