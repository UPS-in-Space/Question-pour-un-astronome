// js/public-phone.js : téléphone d'un spectateur (« Je suis dans le public »)
// ---------------------------------------------------------------------------
// Sans équipe ni points : le spectateur vote à chaque question (réponse à un QCM / vrai ou faux, ou pari
// sur l'équipe qui va trouver une question au buzzer), voit s'il avait vu juste, et peut proposer une
// question à l'animateur. Voir js/public.js (écran de jeu).
// ---------------------------------------------------------------------------
'use strict';

(function () {
    const PUBLIC_SESSION = 'qpa_public_session';
    let pclient = null;
    let state = { vote: null, features: { vote: true, questions: true }, paused: false };
    let sending = false;

    const $ = id => document.getElementById(id);
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

    // Bouton sur l'écran de connexion
    const form = document.querySelector('#login-screen .login-card');
    if (!form) return;
    const joinBtn = mk('button', 'btn btn-ghost btn-block public-join', 'Je suis dans le public (sans équipe)');
    joinBtn.type = 'button';
    form.appendChild(joinBtn);
    joinBtn.addEventListener('click', () => {
        const code = $('code-input').value.trim();
        if (!code) { showLoginError('Entrez le code du salon (affiché sur l\'écran).'); $('code-input').focus(); return; }
        startPublic(code);
    });

    // Écran du public
    const screen = mk('main', 'screen public-screen');
    screen.id = 'public-screen';
    screen.innerHTML = `
        <div class="pub-head">
            <span class="eyebrow">Public</span>
            <b id="pub-title">Vous êtes dans le public</b>
            <span id="pub-status" class="pub-status"></span>
        </div>
        <section id="pub-vote" class="pub-card" aria-live="polite"></section>
        <section id="pub-propose" class="pub-card pub-propose" hidden>
            <button type="button" class="btn btn-secondary btn-block" id="pub-propose-open">✍ Proposer une question</button>
            <form id="pub-propose-form" hidden>
                <label class="eyebrow" for="pub-q">Votre question</label>
                <textarea id="pub-q" class="field" maxlength="200" rows="3" placeholder="Quelle est la planète la plus chaude du Système solaire ?"></textarea>
                <label class="eyebrow" for="pub-a">La réponse</label>
                <input id="pub-a" class="field" maxlength="100" placeholder="Vénus" autocomplete="off">
                <label class="eyebrow" for="pub-by">Votre prénom (facultatif)</label>
                <input id="pub-by" class="field" maxlength="20" autocomplete="given-name">
                <div class="pub-row">
                    <button type="button" class="btn btn-ghost" id="pub-propose-cancel">Annuler</button>
                    <button type="submit" class="btn btn-primary">Envoyer</button>
                </div>
                <p class="pub-note">L'animateur choisit les questions à poser à tout le monde.</p>
            </form>
            <p id="pub-propose-msg" class="pub-msg" hidden></p>
        </section>
        <button type="button" class="btn btn-ghost" id="pub-leave">Quitter</button>`;
    document.body.appendChild(screen);

    $('pub-leave').addEventListener('click', () => {
        uiConfirm('Quitter le public ?', { ok: 'Quitter' }).then(ok => { if (ok) leavePublic(); });
    });
    $('pub-propose-open').addEventListener('click', () => { $('pub-propose-form').hidden = false; $('pub-propose-open').hidden = true; $('pub-propose-msg').hidden = true; $('pub-q').focus(); });
    $('pub-propose-cancel').addEventListener('click', closeForm);
    $('pub-propose-form').addEventListener('submit', e => {
        e.preventDefault();
        const q = $('pub-q').value.trim(), a = $('pub-a').value.trim();
        if (q.length < 5 || !a) { proposeMsg('Écrivez la question et sa réponse.', false); return; }
        if (!pclient || !pclient.send({ type: 'pquestion', q, a, by: $('pub-by').value.trim() })) proposeMsg('Pas de connexion : réessayez dans un instant.', false);
    });
    function closeForm() { $('pub-propose-form').hidden = true; $('pub-propose-open').hidden = false; }
    function proposeMsg(text, ok) { const m = $('pub-propose-msg'); m.hidden = false; m.textContent = text; m.className = 'pub-msg' + (ok ? ' ok' : ' ko'); }

    function startPublic(code) {
        if (typeof client !== 'undefined' && client) { try { client.stop(); } catch (e) { } }
        if (pclient) pclient.stop();
        showLoginError('');
        try { sessionStorage.setItem(PUBLIC_SESSION, JSON.stringify({ code })); } catch (e) { }
        $('login-screen').style.display = 'none';
        screen.style.display = 'flex';
        renderVote();
        pclient = createReconnectingClient({
            code,
            onOpen: () => pclient.send({ type: 'join_public', v: APP_VERSION }),
            onData: onData,
            onStatus: s => { $('pub-status').textContent = s === 'connected' ? '' : s === 'waiting-host' ? "En attente de l'écran de jeu…" : 'Connexion…'; }
        });
        pclient.start();
    }

    function leavePublic(error) {
        if (pclient) { pclient.stop(); pclient = null; }
        try { sessionStorage.removeItem(PUBLIC_SESSION); } catch (e) { }
        screen.style.display = 'none';
        $('login-screen').style.display = 'flex';
        if (error) showLoginError(error);
    }

    function onData(data) {
        if (!data || typeof data !== 'object') return;
        switch (data.type) {
            case 'join_rejected': leavePublic(data.reason || 'Connexion refusée.'); break;
            case 'public_joined':
                state.features = data.features || state.features;
                $('pub-title').textContent = data.title ? data.title : 'Vous êtes dans le public';
                $('pub-propose').hidden = !state.features.questions;
                renderVote();
                break;
            case 'pstate':
                state.vote = data.vote;
                state.paused = !!data.paused;
                state.me = data.me || null;
                state.final = data.final || null;
                sending = false;
                renderVote();
                break;
            case 'pquestion_ack':
                if (data.ok) { closeForm(); $('pub-q').value = ''; $('pub-a').value = ''; proposeMsg("Merci ! Votre question est arrivée chez l'animateur.", true); }
                else proposeMsg(data.reason || 'Question refusée.', false);
                break;
        }
    }

    // Bonnes réponses du spectateur sur la partie et sa place dans le public
    function scoreLine() {
        const me = state.me;
        if (!me || !me.n) return null;
        const place = me.of > 1 ? ` · ${me.rank === 1 ? '1er' : me.rank + 'e'} sur ${me.of} dans le public` : '';
        return mk('p', 'pub-score', `🎯 Vos bonnes réponses : ${me.ok} / ${me.n}${place}`);
    }
    function renderVote() {
        const box = $('pub-vote');
        box.innerHTML = '';
        const v = state.vote;
        const sl = scoreLine();
        if (state.final && sl) { box.appendChild(mk('span', 'eyebrow', 'Partie terminée')); box.appendChild(mk('p', 'pub-q', 'Merci d\'avoir joué avec nous !')); box.appendChild(sl); return; }
        if (!state.features.vote) { box.appendChild(mk('p', 'pub-empty', 'Le vote du public est fermé pour cette partie.')); return; }
        if (!v) {
            box.appendChild(mk('p', 'pub-empty', state.paused ? 'Pause : profitez-en pour proposer une question !' : "Regardez l'écran : un vote s'ouvre à chaque question."));
            if (sl) box.appendChild(sl);
            return;
        }
        box.appendChild(mk('span', 'eyebrow', v.kind === 'team' ? 'Qui va trouver ?' : v.kind === 'answer' ? 'Quelle est la réponse ? (avant le premier buzz)' : 'Votre réponse'));
        box.appendChild(mk('p', 'pub-q', v.q));
        const list = mk('div', 'pub-choices' + (v.kind === 'team' ? ' teams' : ''));
        v.choices.forEach((label, i) => {
            const b = mk('button', 'pub-choice', label);
            b.type = 'button';
            if (v.mine === i) b.classList.add('mine');
            if (v.result && i === v.result.correct) b.classList.add('right');
            b.disabled = !v.open || sending;
            b.setAttribute('aria-pressed', String(v.mine === i));
            b.addEventListener('click', () => {
                if (!pclient || !v.open) return;
                if (pclient.send({ type: 'pvote', id: v.id, choice: i })) {
                    v.mine = i; sending = true; renderVote();
                    if (navigator.vibrate) navigator.vibrate(25);
                }
            });
            list.appendChild(b);
        });
        box.appendChild(list);
        const pct = x => Math.round(x * 100) + ' %';
        if (v.result) {
            const r = v.result;
            const res = mk('div', 'pub-result ' + (v.mine == null ? 'none' : r.ok ? 'ok' : 'ko'));
            res.appendChild(mk('b', '', v.mine == null ? 'Vous n\'avez pas voté' : r.ok ? (v.kind === 'team' ? '✓ Bien vu !' : '✓ Bonne réponse !') : (v.kind === 'team' ? '✗ Raté !' : '✗ Mauvaise réponse')));
            if (r.voters) res.appendChild(mk('small', '', `Public : ${pct(r.share)} ${v.kind === 'team' ? 'avaient vu juste' : 'de bonnes réponses'}${r.teamsShare != null ? ` · équipes : ${pct(r.teamsShare)}` : ''}`));
            box.appendChild(res);
            if (sl) box.appendChild(sl);
        } else {
            box.appendChild(mk('p', 'pub-note', !v.open ? 'Votes clos : réponse dans un instant…' : v.mine == null ? 'Touchez votre choix (modifiable jusqu\'à la fin).' : 'Vote enregistré, vous pouvez encore changer.'));
            if (sl) box.appendChild(sl);
        }
    }

    // Rechargement de la page : on reste dans le public
    try {
        const s = JSON.parse(sessionStorage.getItem(PUBLIC_SESSION) || 'null');
        if (s && s.code) setTimeout(() => startPublic(s.code), 0);
    } catch (e) { }

    window.startPublicMode = startPublic;
})();
