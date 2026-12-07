// js/host-guide.js : déroulé guidé de la soirée, affiché sur la télécommande
// ---------------------------------------------------------------------------
// Pour qu'une personne qui n'a jamais animé puisse le faire : où on en est dans la soirée (inscription,
// règles, chaque manche, podium), ce qu'il faut dire au public et ce qu'il faut faire ensuite.
// L'écran calcule le guide (il connaît l'état du jeu) et l'envoie avec les infos de la télécommande.
// ---------------------------------------------------------------------------
'use strict';

let guideLastStep = 'teams';

function guideSteps() {
    const steps = [{ id: 'teams', label: 'Inscription' }, { id: 'rules', label: 'Règles' }];
    if (customGame) customGame.quiz.rounds.forEach((r, i) => steps.push({ id: 'r' + i, label: r.title || (QuizFormat.TYPES[r.type] || {}).label || 'Manche ' + (i + 1) }));
    else steps.push({ id: 'p1', label: 'Qualifications' }, { id: 'p2', label: 'À la carte' }, { id: 'p3', label: 'Jeu décisif' });
    steps.push({ id: 'end', label: 'Podium' });
    return steps;
}

function guideStepId() {
    const s = currentScreen;
    let id = null;
    if (['home', 'resume', 'teams'].includes(s)) id = 'teams';
    else if (s === 'rules') id = 'rules';
    else if (['pre_podium', 'podium', 'stats'].includes(s)) id = 'end';
    else if (s.startsWith('tiebreak')) id = guideLastStep;
    else if (customGame && customGame.roundIndex >= 0) id = 'r' + customGame.roundIndex;
    else if (s === 'p1') id = 'p1';
    else if (s.startsWith('p2')) id = 'p2';
    else if (s.startsWith('p3')) id = 'p3';
    if (id) guideLastStep = id;
    return guideLastStep;
}

const isQuestionScreen = s => ['p1', 'p2_q', 'p3_q', 'sim_q', 'tiebreak_q'].includes(s);

// Ce qu'il faut dire (say) et faire (todo) maintenant
function guideNow() {
    const s = currentScreen;
    const n = teams.length;
    const who = words();
    if (pauseState) return { say: '', todo: 'Pause : reprenez quand vous voulez (bouton Reprendre).' };
    switch (s) {
        case 'home': case 'resume':
            return { say: '', todo: 'Lancez la partie (« Démarrer ») ou reprenez la partie sauvegardée.' };
        case 'teams':
            return {
                say: `Bienvenue ! Sortez vos téléphones, scannez le QR code et choisissez un nom d'${who.one === 'joueur' ? 'joueur' : 'équipe'}.`,
                todo: `${n ? `${n} ${n > 1 ? who.many : who.one} inscrite${n > 1 ? 's' : ''}. ` : ''}Quand tout le monde est là : « Voir les règles ». L'écran d'attente affiche le QR code en grand.`
            };
        case 'rules': {
            const nb = guideSteps().length - 3;
            return { say: `La partie se joue en ${nb} manche${nb > 1 ? 's' : ''}. Voici les règles.`, todo: 'Présentez les règles (« Une par une » pour les faire défiler), puis lancez la première manche.' };
        }
        case 'c_intro': {
            const r = customGame && customGame.quiz.rounds[customGame.roundIndex];
            const t = r && QuizFormat.TYPES[r.type];
            return { say: r ? `Manche ${customGame.roundIndex + 1} : ${r.title || (t ? t.label : '')}. ${t ? t.desc : ''}` : '', todo: 'Lancez la première question de la manche.' };
        }
        case 'c_end': return { say: 'Fin de la manche ! Voici le classement.', todo: 'Commentez les scores, puis passez à la manche suivante.' };
        case 'p2_cat': return { say: "C'est au tour d'une équipe de choisir son thème.", todo: "L'équipe choisit sur son téléphone (ou touchez un thème si elle n'a pas de téléphone)." };
        case 'p2_theme_done': return { say: 'Thème terminé !', todo: 'Annoncez les scores, puis au thème suivant.' };
        case 'p3_intro': return { say: 'Jeu décisif : les questions défilent lettre par lettre. Plus vous buzzez tôt, plus vous prenez de risques !', todo: 'Lancez la première question.' };
        case 'tiebreak_intro': return { say: 'Égalité ! Une question de départage pour vous séparer.', todo: 'Lancez la question de départage.' };
        case 'pre_podium': return { say: 'La partie est terminée… place au podium !', todo: 'Affichez le podium.' };
        case 'podium': return { say: 'Bravo à tous, et félicitations aux gagnants !', todo: "Diplômes et carte souvenir : boutons sous le podium. Les statistiques de la soirée sont à côté." };
        case 'stats': return { say: 'Quelques chiffres de la soirée…', todo: 'Retour au podium, ou exportez les résultats.' };
    }
    if (isQuestionScreen(s)) {
        if (isAnswerRevealed) return { say: "Donnez la réponse, et l'explication si elle est prévue (notes de l'animateur).", todo: 'Puis « Question suivante ».' };
        if (s === 'sim_q') return { say: 'Tout le monde répond sur son téléphone !', todo: 'Quand toutes les réponses sont arrivées, la réponse se révèle (ou « Révéler »).' };
        if (currentBuzzedTeam) return { say: '', todo: `${currentBuzzedTeam} a la main : écoutez sa réponse, puis « Bonne » ou « Mauvaise ».` };
        if (readingPhase) return { say: 'Lisez la question à voix haute.', todo: 'Les buzzers s’ouvrent à la fin de la lecture (ou « Ouvrir les buzzers »).' };
        if (typeof stealWaitActive === 'function' && stealWaitActive()) return { say: '', todo: 'Temps réservé au joker vol…' };
        return { say: 'Lisez la question à voix haute.', todo: 'Attendez un buzz. Personne ne trouve ? « Révéler la réponse ».' };
    }
    return { say: '', todo: '' };
}

const extrasMasterInfoGuideBase = extrasMasterInfo;
window.extrasMasterInfo = function () {
    const info = extrasMasterInfoGuideBase();
    const steps = guideSteps();
    const now = guideStepId();
    const idx = Math.max(0, steps.findIndex(x => x.id === now));
    const g = guideNow();
    info.guide = { steps: steps.map(x => x.label), index: idx, say: g.say, todo: g.todo };
    return info;
};
// Le guide suit la lecture, le buzz et le temps réservé au vol
['triggerBuzzPopup', 'endReadingPhase'].forEach(f => { try { gameHooks.after(f, () => syncMaster()); } catch (e) { } });
