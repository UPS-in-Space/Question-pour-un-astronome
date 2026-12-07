// Faux connecteur de banque pour les tests : mêmes réponses que serveur/banque.php (serveur/BANQUE-INTERFACE.md),
// en mémoire. Sert à tester js/bank.js (éditeur et écran de jeu) sans PHP.
const fflate = require('fflate');
const crypto = require('crypto');

function createBank() {
    const users = { camille: { pass: 'motdepasse-editeur', role: 'editor' }, lou: { pass: 'motdepasse-lecteur', role: 'reader' } };
    const quizzes = {};   // id → { meta, bytes }
    const sessions = {};  // sid → { user, csrf }
    const ALLOWED = /\.(jpe?g|png|webp|gif|mp3|ogg|m4a|wav|mp4|webm)$/i;

    function inspect(bytes) {
        let files;
        try { files = fflate.unzipSync(bytes); } catch (e) { return { error: "Ce fichier n'est pas un zip lisible." }; }
        let quizName = null;
        for (const n of Object.keys(files)) {
            if (n.endsWith('/')) continue;
            if (n.includes('..') || n.startsWith('/')) return { error: 'Chemin de fichier refusé dans le zip : ' + n };
            if (/(^|\/)quiz\.json$/i.test(n)) { if (!quizName || n.split('/').length < quizName.split('/').length) quizName = n; continue; }
            if (!ALLOWED.test(n)) return { error: `Fichier non autorisé dans le quiz : ${n} (seulement images, sons et vidéos).` };
        }
        if (!quizName) return { error: 'Pas de quiz.json dans le zip.' };
        let quiz;
        try { quiz = JSON.parse(fflate.strFromU8(files[quizName]).replace(/^﻿/, '')); } catch (e) { return { error: 'quiz.json illisible ou sans manche.' }; }
        if (!Array.isArray(quiz.rounds) || !quiz.rounds.length) return { error: 'quiz.json illisible ou sans manche.' };
        const m = quiz.meta || {};
        const questions = quiz.rounds.reduce((n, r) => n + (r.themes ? r.themes.reduce((k, t) => k + (t.questions || []).length, 0) : (r.questions || []).length), 0);
        return { info: { title: m.title || 'Sans titre', author: m.author || '', description: m.description || '', playMode: m.playMode === 'solo' ? 'solo' : 'teams', rounds: quiz.rounds.length, questions, bytes: bytes.length } };
    }

    // Lecture minimale d'un corps multipart/form-data
    function multipart(buf, type) {
        const b = /boundary=(?:"([^"]+)"|([^;]+))/.exec(type);
        if (!b) return {};
        const sep = Buffer.from('--' + (b[1] || b[2]));
        const out = {};
        let pos = buf.indexOf(sep);
        while (pos >= 0) {
            const next = buf.indexOf(sep, pos + sep.length);
            if (next < 0) break;
            const part = buf.slice(pos + sep.length + 2, next - 2);
            const headEnd = part.indexOf('\r\n\r\n');
            const head = part.slice(0, headEnd).toString();
            const body = part.slice(headEnd + 4);
            const name = /name="([^"]+)"/.exec(head);
            if (name) out[name[1]] = /filename=/.test(head) ? body : body.toString();
            pos = next;
        }
        return out;
    }

    function handle(req, res, body) {
        const url = new URL(req.url, 'http://x');
        const action = url.searchParams.get('action') || 'info';
        const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', ...(res._cookie ? { 'Set-Cookie': res._cookie } : {}) }); res.end(JSON.stringify(obj)); };
        const fail = (error, message, code) => send(code, { ok: false, error, message });
        const sid = (/qpa_banque=([a-f0-9]+)/.exec(req.headers.cookie || '') || [])[1];
        let s = sid && sessions[sid];
        if (!s) { const id = crypto.randomBytes(8).toString('hex'); s = sessions[id] = { user: null, csrf: crypto.randomBytes(8).toString('hex') }; res._cookie = `qpa_banque=${id}; HttpOnly; SameSite=Strict; Path=/`; }
        const user = s.user ? { name: s.user, role: users[s.user].role } : null;
        const rank = r => ({ reader: 1, editor: 2, admin: 3 })[r] || 0;
        const need = role => { if (!user) { fail('auth_required', 'Connectez-vous pour utiliser la banque.', 401); return false; } if (rank(user.role) < rank(role)) { fail('forbidden', 'Votre compte ne permet pas cette action.', 403); return false; } return true; };
        if (req.method === 'POST' && req.headers['x-qpa-csrf'] !== s.csrf) return fail('csrf', 'Session expirée : rechargez la page.', 403);
        const json = () => { try { return JSON.parse(body.toString() || '{}'); } catch (e) { return {}; } };
        const zip = (q) => { res.writeHead(200, { 'Content-Type': 'application/zip' }); res.end(Buffer.from(q.bytes)); };
        switch (action) {
            case 'info': return send(200, { ok: true, api: 1, name: 'Banque test', connector: 'test', installed: true, user, csrf: s.csrf, limits: { maxBytes: 30 * 1048576 } });
            case 'login': {
                const b = json();
                const u = users[b.user];
                if (!u || u.pass !== b.password) return fail('bad_credentials', 'Nom ou mot de passe incorrect.', 401);
                s.user = b.user; s.csrf = crypto.randomBytes(8).toString('hex');
                return send(200, { ok: true, user: { name: b.user, role: u.role }, csrf: s.csrf });
            }
            case 'logout': s.user = null; return send(200, { ok: true, csrf: s.csrf });
            case 'list': if (!need('reader')) return; return send(200, { ok: true, quizzes: Object.entries(quizzes).map(([id, q]) => Object.assign({ id }, q.meta)) });
            case 'get': { if (!need('reader')) return; const q = quizzes[url.searchParams.get('id')]; if (!q) return fail('not_found', 'Quiz introuvable.', 404); return zip(q); }
            case 'put': {
                if (!need('editor')) return;
                const f = multipart(body, req.headers['content-type'] || '');
                if (!f.file) return fail('bad_request', 'Aucun fichier reçu.', 400);
                const r = inspect(new Uint8Array(f.file));
                if (r.error) return fail('invalid_quiz', r.error, 422);
                let id = f.id && quizzes[f.id] ? f.id : null;
                const replaced = !!id;
                if (!id) id = crypto.randomBytes(6).toString('hex');
                const pub = f.public != null ? f.public === '1' : (replaced ? quizzes[id].meta.public : false);
                quizzes[id] = { bytes: new Uint8Array(f.file), meta: Object.assign(r.info, { public: pub, updated: new Date().toISOString(), updatedBy: user.name }) };
                return send(200, { ok: true, id, replaced });
            }
            case 'delete': { if (!need('editor')) return; const id = json().id; if (!quizzes[id]) return fail('not_found', 'Quiz introuvable.', 404); delete quizzes[id]; return send(200, { ok: true }); }
            case 'public': { if (!need('editor')) return; const b = json(); if (!quizzes[b.id]) return fail('not_found', 'Quiz introuvable.', 404); quizzes[b.id].meta.public = !!b.public; return send(200, { ok: true }); }
            case 'catalog': return send(200, Object.entries(quizzes).filter(([, q]) => q.meta.public).map(([id, q]) => ({ id, file: id + '.quiz.zip', title: q.meta.title, author: q.meta.author, description: q.meta.description, playMode: q.meta.playMode, rounds: q.meta.rounds, questions: q.meta.questions })));
            case 'catalog_get': { const q = quizzes[url.searchParams.get('id')]; if (!q || !q.meta.public) return fail('not_found', 'Quiz introuvable.', 404); return zip(q); }
            default: return fail('bad_request', 'Action inconnue.', 400);
        }
    }
    return { handle, quizzes };
}
module.exports = { createBank };
