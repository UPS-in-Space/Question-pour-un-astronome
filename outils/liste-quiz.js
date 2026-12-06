// outils/liste-quiz.js : liste les quiz partagés (dossier quizzes/) pour l'écran d'accueil
// ---------------------------------------------------------------------------
// Usage : node outils/liste-quiz.js
// Lit chaque .zip du dossier quizzes/ et écrit quizzes/index.json (titre, auteur,
// nombre de questions). À relancer après avoir ajouté, renommé ou retiré un quiz.
// ---------------------------------------------------------------------------
'use strict';
const fs = require('fs');
const path = require('path');
const fflate = require('../vendor/fflate.min.js');

const dir = path.join(__dirname, '..', 'quizzes');
if (!fs.existsSync(dir)) { console.error('Dossier quizzes/ introuvable.'); process.exit(1); }

const list = [];
fs.readdirSync(dir).filter(f => /\.zip$/i.test(f)).sort().forEach(file => {
    if (!/^[\w][\w .-]*\.zip$/i.test(file)) { console.warn(`Ignoré (nom de fichier avec caractères spéciaux) : ${file}`); return; }
    try {
        const files = fflate.unzipSync(new Uint8Array(fs.readFileSync(path.join(dir, file))), {
            filter: f => /(^|\/)quiz\.json$/i.test(f.name)
        });
        const name = Object.keys(files).sort((a, b) => a.split('/').length - b.split('/').length)[0];
        if (!name) throw new Error('pas de quiz.json');
        const quiz = JSON.parse(fflate.strFromU8(files[name]).replace(/^\uFEFF/, ''));
        const meta = quiz.meta || {};
        const questions = (quiz.rounds || []).reduce((n, r) =>
            n + (r.themes ? r.themes.reduce((m, t) => m + ((t.questions || []).length), 0) : (r.questions || []).length), 0);
        list.push({
            file,
            title: String(meta.title || file.replace(/\.quiz\.zip$|\.zip$/i, '')).slice(0, 120),
            author: String(meta.author || '').slice(0, 80),
            description: String(meta.description || '').slice(0, 300),
            playMode: meta.playMode === 'solo' ? 'solo' : 'teams',
            rounds: (quiz.rounds || []).length,
            questions
        });
        console.log(`✓ ${file} : ${list[list.length - 1].title} (${questions} questions)`);
    } catch (e) {
        console.warn(`✗ ${file} : illisible (${e.message})`);
    }
});
fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(list, null, 2) + '\n');
console.log(`quizzes/index.json : ${list.length} quiz.`);
