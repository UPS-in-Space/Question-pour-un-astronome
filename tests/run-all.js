// Lance tous les tests de bout en bout, l'un après l'autre : npm test (depuis le dossier tests/)
// Quelques fichiers seulement : node run-all.js test13.js test14.js
// Autre navigateur : QPA_BROWSER=chrome npm test
// Captures d'écran et fichiers produits : tests/output/ (ignoré par git)
const { spawnSync } = require('child_process');
const fs = require('fs'), path = require('path');

const OUT = path.join(__dirname, 'output');
fs.mkdirSync(OUT, { recursive: true });
const only = process.argv.slice(2);
const num = f => f === 'test.js' ? 1 : parseInt(f.slice(4), 10);
const files = [...fs.readdirSync(__dirname).filter(f => /^test\d*\.js$/.test(f)).sort((a, b) => num(a) - num(b)), 'fit.js', 'phones.js']
    .filter(f => !only.length || only.includes(f));
if (!files.length) { console.error('Aucun fichier de test ne correspond à :', only.join(' ')); process.exit(1); }

const results = [];
for (const f of files) {
    const t0 = Date.now();
    console.log(`\n=== ${f} ===`);
    const r = spawnSync(process.execPath, [path.join(__dirname, f), path.join(__dirname, '..')], { cwd: OUT, stdio: 'inherit', timeout: (f === 'test21.js' ? 15 : 10) * 60000 });   // test21 : répétition du banc d'essai (21 manches, ~10 min)
    results.push({ f, ok: r.status === 0, s: Math.round((Date.now() - t0) / 1000) });
}
console.log('\n=== Résumé ===');
results.forEach(r => console.log(`${r.ok ? 'OK   ' : 'ÉCHEC'} ${r.f} (${r.s} s)`));
const failed = results.filter(r => !r.ok).length;
console.log(failed ? `\n${failed} fichier(s) en échec` : '\nTout est vert.');
process.exit(failed ? 1 : 0);
