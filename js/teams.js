// js/teams.js
const SPACE_EMOJIS = AVATARS;   // Liste commune (js/common.js) : les téléphones peuvent en choisir un
let availableEmojis = [...SPACE_EMOJIS];
let teams = [];

const TEAM_NAME_MAX_LENGTH = 15;

// Jokers déjà utilisés par une équipe (le nombre permis vient des paramètres : js/extras.js)
function freshJokers() { return {}; }

// playerId : identifiant unique du téléphone de l'équipe (null si ajoutée à la main)
// wantedEmoji : avatar choisi sur le téléphone (gardé s'il n'est pas déjà pris)
function addTeam(rawName, playerId = null, wantedEmoji = null) {
    const name = (typeof rawName === 'string' ? rawName : '').trim().slice(0, TEAM_NAME_MAX_LENGTH);
    if (!name) return null;

    // Évite les doublons (sans tenir compte des majuscules)
    const existing = teams.find(t => t.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing;

    let emoji;
    if (wantedEmoji && AVATARS.includes(wantedEmoji) && !teams.some(t => t.emoji === wantedEmoji)) {
        emoji = wantedEmoji;
        availableEmojis = availableEmojis.filter(e => e !== wantedEmoji);
    } else {
        emoji = availableEmojis.length > 0
            ? availableEmojis.splice(Math.floor(Math.random() * availableEmojis.length), 1)[0]
            : '⭐';
    }

    const team = {
        name: name,
        playerId: playerId,
        score: 0,
        emoji: emoji,
        jokersUsed: freshJokers(),
        blocked: false // Devient true si l'équipe buzze et se trompe
    };
    teams.push(team);
    if (typeof Sfx !== 'undefined' && playerId) Sfx.play('join');

    renderTeamList(); // Met à jour l'écran d'accueil
    updateScoreboard(); // Met à jour le bandeau haut
    if (typeof saveGameState === 'function') saveGameState();
    return team;
}

function getTeam(name) {
    return teams.find(t => t.name === name);
}

// Un score ne descend jamais sous 0 : renvoie les points vraiment ajoutés (ou retirés)
function addPoints(teamName, points) {
    const team = getTeam(teamName);
    if (!team) return 0;
    const before = team.score;
    team.score = Math.max(0, before + (Number(points) || 0));
    updateScoreboard();
    if (typeof saveGameState === 'function') saveGameState();
    return team.score - before;
}

function blockTeam(teamName) {
    const team = getTeam(teamName);
    if (team) team.blocked = true;
}
