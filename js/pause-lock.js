// js/pause-lock.js : partie en pause = la télécommande ne fait plus avancer le jeu
// ---------------------------------------------------------------------------
// Chargé après tous les fichiers qui enrichissent handleMasterCommand : ce filtre passe en premier.
// Pendant la pause, seules les commandes qui ne font pas jouer restent permises (reprendre, son, questions du public,
// scores, équipes, réglages, annuler une décision, zone de danger). Le reste est ignoré, avec un
// message sur l'écran de jeu, et la télécommande est resynchronisée (elle affiche « Reprendre »).
// ---------------------------------------------------------------------------
'use strict';

const PAUSE_ALLOWED = new Set([
    'pause', 'sound', 'updateSettings', 'updateScore', 'renameTeam', 'removeTeam', 'setTeamFalseStart',
    'addTeam', 'survivalLife', 'undo', 'replay', 'gameSetup', 'moveRound', 'lobby', 'rulesView', 'rulesStep',
    'publicQ'   // questions du public : la pause est faite pour les poser
]);

(function () {
    const original = window.handleMasterCommand;
    window.handleMasterCommand = function (data) {
        if (typeof pauseState !== 'undefined' && pauseState && data && !PAUSE_ALLOWED.has(data.action)) {
            if (typeof showToast === 'function') showToast('⏸ Partie en pause : commande de la télécommande ignorée');
            if (typeof syncMaster === 'function') syncMaster();
            return;
        }
        return original.apply(this, arguments);
    };
})();
