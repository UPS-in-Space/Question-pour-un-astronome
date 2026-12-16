// =====================================================================
// RÉPÉTITION AUTOMATIQUE : le quiz chargé (ou la partie classique) est joué de bout en bout par les
// équipes fictives de l'entraînement, sans personne au clavier. Sert à vérifier un quiz avant la soirée :
// chaque écran s'affiche, les buzz sont jugés au hasard, les questions simultanées reçoivent des réponses.
// À la fin : un rapport (durée, questions, erreurs relevées par le journal).
// =====================================================================
let rehearsal = null;

function startRehearsal() {
    if (currentScreen !== 'home') return;
    rehearsal = {
        startedAt: Date.now(), questions: 0, buzzes: 0, sims: 0, rounds: 0,
        errorsAtStart: typeof errorLog !== 'undefined' ? errorLog.length : 0,
        sig: '', since: Date.now(), lastPhase: '', seen: new Set(), done: false, stuck: null
    };
    startPractice();
    document.body.classList.add('rehearsal');
    renderPracticeBanner();
    rehearsal.timer = setInterval(rehearsalTick, 400);
}

// Une étape par appel ; chaque écran reste visible un court instant
function rehearsalTick() {
    const r = rehearsal;
    if (!r || r.done || !practiceMode) return;
    if (typeof pauseState !== 'undefined' && pauseState) { r.since = Date.now(); return; }
    const choice = typeof currentThemeChoice === 'function' ? currentThemeChoice() : null;
    const sig = [currentScreen, currentPhase, currentQuestionIndex, activeCategory, pendingTransition && pendingTransition.action,
        isAnswerRevealed, currentBuzzedTeam, !!readingPhase, typeof sim !== 'undefined' && sim ? sim.qid + ':' + sim.closed + ':' + !!sim.results : '',
        choice, p3CurrentIndex >= p3FullText.length, teams.filter(t => t.blocked).length].join('|');
    if (sig !== r.sig) { r.sig = sig; r.since = Date.now(); }
    const waited = (Date.now() - r.since) / 1000;
    if (currentPhase !== r.lastPhase) {
        // Manches : une intro par manche d'un quiz personnalisé ; partie classique : manches 1, 2 et 3 vues
        if (currentPhase === 'c_intro') r.rounds++;
        else if (!customGame && ['p1', 'p2_cat', 'p3_q'].includes(currentPhase)) r.seen.add(currentPhase);
        r.lastPhase = currentPhase;
    }
    // Rien ne bouge depuis longtemps : on arrête et on le signale (écran bloqué = bug à corriger)
    if (waited > 45) { r.stuck = `écran « ${currentScreen} » (phase ${currentPhase || '-'})`; finishRehearsal(); return; }

    if (currentScreen === 'podium' || currentScreen === 'stats' || currentPhase === 'podium') {
        if (waited >= 2) finishRehearsal();
        return;
    }
    // Choix du thème : l'équipe fictive choisit seule (js/extras.js) ; sinon au hasard
    if (currentScreen === 'p2_cat' && choosingTeam() && !choice) {
        if (waited >= 4) {
            const free = Object.keys(QUESTIONS.phase2).filter(c => !categoriesDone.includes(c));
            if (free.length) setThemeChoice(free[Math.floor(Math.random() * free.length)], 'host');
        }
        return;
    }
    // Grille de catégories : l'animateur choisit une case libre au hasard (js/grid-round.js)
    if (currentScreen === 'c_grid' && typeof gridActive === 'function' && gridActive() && !pendingTransition) {
        if (waited >= 2) {
            const free = [];
            gridState().cols.forEach((col, ci) => col.cells.forEach((c, ri) => { if (!c.used) free.push([ci, ri]); }));
            if (free.length) { const [ci, ri] = free[Math.floor(Math.random() * free.length)]; gridPick(ci, ri, 'host'); }
        }
        return;
    }
    if (pendingTransition) {
        if (pendingTransition.action === 'exportResults') { finishRehearsal(); return; }
        if (waited >= 1.5) handleMasterCommand({ action: pendingTransition.action === 'tiebreakQuestion' ? 'tiebreakRandom' : pendingTransition.action });
        return;
    }
    if (isAnswerRevealed) {
        if (waited >= 1.5) { r.questions++; skipQuestion(); }
        return;
    }
    // Question simultanée : les équipes fictives répondent (js/custom-game.js), on ferme puis on corrige
    if (currentPhase === 'sim' && sim) {
        if (!sim.closed) {
            const all = teams.every(t => simAnswerDone(t.name));
            if ((all && waited >= 1) || waited >= 10) closeSimAnswers();
        } else if (!sim.results && waited >= 1) { r.sims++; revealSim(); }
        return;
    }
    if (readingPhase) { if (waited >= 1) endReadingPhase(); return; }
    // Une équipe a la main : bonne réponse une fois sur deux
    if (currentBuzzedTeam) {
        if (waited >= 1.2) { r.buzzes++; resolveBuzz(Math.random() < 0.5); }
        return;
    }
    if (currentPhase === 'p3_q') {
        if (p3CurrentIndex < p3FullText.length) startP3Reveal();
        if (waited < 1.5) return;
    }
    if (['p1', 'p2_q', 'p3_q', 'tiebreak'].includes(currentPhase)) {
        const free = isQuestionActive ? teams.filter(t => !t.blocked && !(t.penaltyUntil > Date.now()) && (typeof inDuel !== 'function' || inDuel(t.name))) : [];
        if (free.length && waited >= 1.5) handleIncomingBuzz(free[Math.floor(Math.random() * free.length)].name, null);
        else if (!free.length && waited >= 2) currentPhase === 'p3_q' ? revealAnswerPhase3() : revealAnswer();
        return;
    }
}

function finishRehearsal() {
    const r = rehearsal;
    if (!r || r.done) return;
    r.done = true;
    clearInterval(r.timer);
    stopP3Reveal();
    const errors = typeof errorLog !== 'undefined' ? errorLog.slice(r.errorsAtStart) : [];
    const real = errors.filter(e => e.kind !== 'avertissement');
    const secs = Math.round((Date.now() - r.startedAt) / 1000);
    const ok = !r.stuck && !real.length;
    const box = document.createElement('div');
    box.id = 'rehearsal-report';
    box.className = 'gx-overlay';
    box.innerHTML = `<div class="gx-sheet gx-small">
        <div class="gx-head"><h2>Répétition ${ok ? 'réussie' : 'terminée avec des problèmes'}</h2><button class="btn btn-ghost" data-close>Fermer</button></div>
        <ul class="rehearsal-list">
            <li>Durée : ${Math.floor(secs / 60)} min ${String(secs % 60).padStart(2, '0')} s</li>
            <li>Manches : ${r.rounds || r.seen.size} · questions : ${r.questions} (dont ${r.sims} simultanées) · buzz jugés : ${r.buzzes}</li>
            <li class="${r.stuck ? 'bad' : 'good'}">${r.stuck ? 'Bloquée sur ' + escapeHtml(r.stuck) + ' : rien ne bougeait depuis 45 s.' : 'Aucun écran bloqué.'}</li>
            <li class="${real.length ? 'bad' : 'good'}">${real.length ? real.length + ' erreur(s) relevée(s) :' : 'Aucune erreur relevée.'}</li>
        </ul>
        ${errors.length ? `<pre class="rehearsal-errors">${errors.slice(-12).map(e => escapeHtml(`[${e.kind}] ${e.screen} : ${e.msg}`)).join('\n')}</pre>` : ''}
        <div class="rehearsal-actions">
            ${errors.length ? '<button class="btn btn-ghost" data-log>Télécharger le journal</button>' : ''}
            <button class="btn btn-primary" data-quit>Retour à l'accueil</button>
        </div></div>`;
    box.addEventListener('click', e => {
        if (e.target === box || e.target.closest('[data-close]')) box.remove();
        else if (e.target.closest('[data-log]')) downloadErrorLog();
        else if (e.target.closest('[data-quit]')) window.location.reload();
    });
    document.body.appendChild(box);
}
