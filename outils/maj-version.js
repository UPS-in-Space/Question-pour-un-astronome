// outils/maj-version.js
// ---------------------------------------------------------------------------
// À lancer avant chaque mise en ligne :   node outils/maj-version.js
//
// 1. Donne un nouveau numéro à APP_VERSION (js/common.js), ex. 2026.12.06-1430
// 2. Ajoute ce numéro aux fichiers CSS / JS des pages (.html) : « js/index.js?v=2026.12.06-1430 »
//
// Effet : les navigateurs ne peuvent plus garder une ancienne copie en cache, et les téléphones
// ou la télécommande restés ouverts se rechargent tout seuls en se connectant à l'écran de jeu.
// Option : node outils/maj-version.js 2027.01.15-a   (numéro choisi à la main)
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pad = n => String(n).padStart(2, '0');
const now = new Date();
const version = process.argv[2] ||
    `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
if (!/^[\w.-]+$/.test(version)) { console.error('Numéro de version invalide :', version); process.exit(1); }

// 1. js/common.js
const commonPath = path.join(root, 'js/common.js');
const common = fs.readFileSync(commonPath, 'utf8');
const updated = common.replace(/const APP_VERSION = '[^']*';/, `const APP_VERSION = '${version}';`);
if (updated === common && !common.includes(`'${version}'`)) { console.error('APP_VERSION introuvable dans js/common.js'); process.exit(1); }
fs.writeFileSync(commonPath, updated);

// 2. Pages HTML : fichiers locaux .js / .css
let count = 0;
fs.readdirSync(root).filter(f => f.endsWith('.html')).forEach(file => {
    const p = path.join(root, file);
    const html = fs.readFileSync(p, 'utf8');
    const out = html.replace(/(\b(?:src|href)=")(?!https?:|\/\/|data:)([^"?#]+\.(?:js|css))(?:\?v=[^"#]*)?(")/g, (m, a, file, z) => {
        count++;
        return `${a}${file}?v=${version}${z}`;
    });
    fs.writeFileSync(p, out);
});
console.log(`Version ${version} : js/common.js et ${count} fichier(s) référencé(s) dans les pages mis à jour.`);
