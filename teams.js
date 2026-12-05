// teams.js
const SPACE_EMOJIS = ['🚀', '🛸', '🪐', '☄️', '🛰️', '🔭', '👽', '🌠', '🌕', '🌌', '👩‍🚀', '☄️'];
let availableEmojis = [...SPACE_EMOJIS];
let teams = [];

const TEAM_NAME_MAX_LENGTH = 15;

// playerId : identifiant unique du téléphone de l'équipe (null si ajoutée à la main)
function addTeam(rawName, playerId = null) {
    const name = (typeof rawName === 'string' ? rawName : '').trim().slice(0, TEAM_NAME_MAX_LENGTH);
    if (!name) return null;

    // Évite les doublons (sans tenir compte des majuscules)
    const existing = teams.find(t => t.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing;

    const emoji = availableEmojis.length > 0
        ? availableEmojis.splice(Math.floor(Math.random() * availableEmojis.length), 1)[0]
        : '⭐';

    const team = {
        name: name,
        playerId: playerId,
        score: 0,
        emoji: emoji,
        blocked: false // Devient true si l'équipe buzze et se trompe
    };
    teams.push(team);

    renderTeamList(); // Met à jour l'écran d'accueil
    updateScoreboard(); // Met à jour le bandeau haut
    if (typeof saveGameState === 'function') saveGameState();
    return team;
}

function getTeam(name) {
    return teams.find(t => t.name === name);
}

function addPoints(teamName, points) {
    const team = getTeam(teamName);
    if (team) {
        team.score += points;
        updateScoreboard();
        if (typeof saveGameState === 'function') saveGameState();
    }
}

function blockTeam(teamName) {
    const team = getTeam(teamName);
    if (team) team.blocked = true;
}
