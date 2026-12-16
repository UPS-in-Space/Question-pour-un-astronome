// Éditeur de quiz : création de chaque type, image, sauvegarde auto, export, réouverture
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright-core');
const fflate = require('fflate');
const ROOT = process.argv[2]||path.join(__dirname,'..'), PORT = 5597;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const server = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(ROOT, p); fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); }).listen(PORT);
const B = `http://localhost:${PORT}`, sleep = ms => new Promise(r => setTimeout(r, ms));
let fail = 0; const check = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
async function waitFor(fn, t = 10000) { const t0 = Date.now(); while (Date.now() - t0 < t) { try { if (await fn()) return true; } catch (e) { } await sleep(100); } return false; }
const OUT = path.join(__dirname, 'output', 'shots7'); fs.mkdirSync(OUT, { recursive: true });
const LOGO = path.join(ROOT, 'assets/logo.png');

(async () => {
    const br = await chromium.launch({ channel: process.env.QPA_BROWSER||'msedge', headless: true });
    const ctx = await br.newContext({ acceptDownloads: true, viewport: { width: 1400, height: 900 } });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
    await page.goto(B + '/editor.html');
    await page.evaluate(() => localStorage.setItem('qpa_ed_alltypes','1')); // tous les types visibles dans le choix d'une manche
    check(await page.isVisible('text=Créer un quiz'), 'welcome screen');
    await page.screenshot({ path: path.join(OUT, '1-welcome.png') });

    await page.fill('[data-path="meta.title"]', 'Test éditeur');
    const addRound = async type => {
        await page.click('.ed-sidebar >> text=Ajouter une manche');
        await page.click(`.type-card[data-type="${type}"]`);
        await page.waitForSelector('.title-input');
    };
    const addQuestion = async () => {
        await page.click('[data-act="add-question"] >> nth=-1');
        await sleep(150);
        return page.evaluate(() => document.querySelector('.q-card.open:last-of-type, .q-card.open').dataset.qid);
    };
    const lastCard = () => page.locator('.q-card.open').last();

    // QCM
    await addRound('qcm');
    await page.fill('.title-input', 'QCM express');
    await addQuestion();
    let card = lastCard();
    await card.locator('.q-input').fill('Quelle est la plus grosse **planète** ?');
    const choiceInputs = card.locator('.choice input');
    await choiceInputs.nth(0).fill('Mars');
    await choiceInputs.nth(1).fill('Jupiter');
    await choiceInputs.nth(2).fill('Vénus');
    await card.locator('[data-act="choice-del"]').nth(3).click();
    await card.locator('[data-act="choice-correct"]').nth(0).click();   // retire A
    await lastCard().locator('[data-act="choice-correct"]').nth(1).click(); // B juste
    await page.evaluate(() => document.querySelectorAll('.more-opts').forEach(d => d.open = true));
    await lastCard().locator('[data-path="points"]').fill('7');
    await sleep(400);
    let q = await page.evaluate(() => state.quiz.rounds[0].questions[0]);
    check(q.choices.length === 3 && q.choices[1].correct && !q.choices[0].correct && q.points === 7, 'QCM choices / correct / free points');
    await page.click('.seg-btn >> text=Aléatoire');
    await page.check('[data-path="settings.shuffleChoices"]');
    await sleep(200);
    const r0 = await page.evaluate(() => state.quiz.rounds[0]);
    check(r0.draw.order === 'shuffle' && r0.settings.shuffleChoices === true, 'random question order + shuffled choices');
    const orders = await page.evaluate(() => {
        const r = { draw: { mode: 'all', order: 'shuffle' }, settings: { shuffleChoices: true } };
        const list = [1, 2, 3, 4, 5, 6, 7, 8].map(i => ({ id: i, difficulty: 1 }));
        const seen = new Set();
        for (let k = 0; k < 20; k++) seen.add(QuizFormat.orderQuestions(list, r).map(q => q.id).join());
        const fixed = QuizFormat.orderQuestions(list, { draw: { mode: 'random', count: 4, order: 'fixed' } }).map(q => q.id);
        const q = { choices: [{ text: 'a' }, { text: 'b' }, { text: '' }, { text: 'd' }] };
        return { shuffled: seen.size > 1, fixedSorted: fixed.every((v, i) => i === 0 || v > fixed[i - 1]) && fixed.length === 4, choices: QuizFormat.choiceOrder(q, r).sort().join() };
    });
    check(orders.shuffled && orders.fixedSorted && orders.choices === '0,1,3', 'orderQuestions / choiceOrder helpers');

    // Vrai / faux
    await addRound('truefalse');
    await addQuestion();
    await lastCard().locator('.q-input').fill('La Lune a une atmosphère épaisse.');
    await lastCard().locator('.seg-tf .seg-btn >> text=Faux').click();
    await page.evaluate(() => document.querySelectorAll('.more-opts').forEach(d => d.open = true));
    await lastCard().locator('.seg-diff .seg-btn >> text=Difficile').click();
    q = await page.evaluate(() => state.quiz.rounds[1].questions[0]);
    check(q.answer === false && q.difficulty === 3, 'true/false answer + difficulty');

    // Estimation
    await addRound('estimate');
    await addQuestion();
    await lastCard().locator('.q-input').fill('Distance Terre-Lune ?');
    await lastCard().locator('[data-path="value"]').fill('384 400,5');
    await lastCard().locator('[data-path="unit"]').fill('km');
    await lastCard().locator('.seg-btn >> text=Tous dans la marge').click();
    await lastCard().locator('[data-path="scoring.tolerance"]').fill('5');
    await sleep(300);
    q = await page.evaluate(() => state.quiz.rounds[2].questions[0]);
    check(q.value === 384400.5 && q.unit === 'km' && q.scoring.mode === 'zone' && q.scoring.tolerance === 5, 'estimate value parsed (comma, spaces) + zone');

    // Image : grille puis épingle
    await addRound('image');
    await addQuestion();
    let [fc] = await Promise.all([page.waitForEvent('filechooser'), lastCard().locator('.img-field.drop[data-path="img"]').click()]);
    await fc.setFiles(LOGO);
    check(await waitFor(() => page.isVisible('.board img')), 'image uploaded to board');
    await lastCard().locator('.q-input').fill('Où est le logo ?');
    await lastCard().locator('[data-path="grid.cols"]').fill('5');
    await lastCard().locator('[data-path="grid.cols"]').press('Tab');
    await sleep(200);
    check(await lastCard().locator('.grid-overlay .cell').count() === 15, 'grid resized 3x5');
    await lastCard().locator('.grid-overlay .cell').nth(7).click();
    q = await page.evaluate(() => state.quiz.rounds[3].questions[0]);
    check(q.grid.cols === 5 && q.grid.cells.join() === '7', 'grid cell selected');
    await page.screenshot({ path: path.join(OUT, '2-grid.png'), fullPage: false });

    await addQuestion();
    await lastCard().locator('.seg-btn >> text=Épingle').click();
    [fc] = await Promise.all([page.waitForEvent('filechooser'), lastCard().locator('.img-field.drop[data-path="img"]').click()]);
    await fc.setFiles(LOGO);
    await waitFor(() => lastCard().locator('.pin-overlay').isVisible());
    await lastCard().locator('.q-input').fill('Placez le centre');
    const box = await lastCard().locator('.pin-overlay').boundingBox();
    await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.75);
    await sleep(200);
    q = await page.evaluate(() => state.quiz.rounds[3].questions[1]);
    check(q.variant === 'pin' && Math.abs(q.pin.x - 0.25) < 0.02 && Math.abs(q.pin.y - 0.75) < 0.02, 'pin placed at click');
    check(await waitFor(() => page.locator('[data-phone-weight]').textContent().then(t => /envoyés/.test(t))), 'phone image weight computed');
    await lastCard().locator('input[type="range"]').fill('10');
    q = await page.evaluate(() => state.quiz.rounds[3].questions[1]);
    check(Math.abs(q.pin.radius - 0.1) < 1e-9, 'radius slider = 10 %');
    check(q.pin.aspect > 0.4 && q.pin.aspect < 0.8, 'image aspect stored with the pin: ' + q.pin.aspect);
    await lastCard().locator('.seg-btn >> text=Dégradé de points').click();
    await page.evaluate(() => document.querySelectorAll('.more-opts').forEach(d => d.open = true));
    await lastCard().locator('[data-path="points"]').fill('10');
    await lastCard().locator('[data-path="points"]').press('Tab');
    await lastCard().locator('[data-path="pin.outer"]').fill('30');
    await sleep(300);
    check(await lastCard().locator('.pin-outer').isVisible(), 'gradient circle drawn');
    const sc = await page.evaluate(() => {
        const q = state.quiz.rounds[3].questions[1];
        const at = d => QuizFormat.pinScore(q, { x: q.pin.x + d, y: q.pin.y }).points;
        return [q.scoring.mode, q.pin.outer, at(0), at(0.1), at(0.2), at(0.3), at(0.5)];
    });
    check(sc[0] === 'gradient' && Math.abs(sc[1] - 0.3) < 1e-9 && sc[2] === 10 && sc[3] === 10 && sc[4] === 5 && sc[5] === 0 && sc[6] === 0, 'gradient scoring 10 → 5 → 0: ' + sc.join(', '));
    await lastCard().locator('[data-path="pin.outer"]').fill('5');
    await sleep(400);
    check(await lastCard().locator('.q-issues').textContent().then(t => /plus grand/.test(t)), 'outer circle smaller than inner flagged');
    await lastCard().locator('[data-path="pin.outer"]').fill('30');
    await lastCard().screenshot({ path: path.join(OUT, '3-pin.png') });

    // À la carte + buzzer
    await addRound('carte');
    await page.fill('.theme-name', 'Planètes');
    await page.click('[data-act="add-question"]');
    await lastCard().locator('.q-input').fill('Planète rouge ?');
    await lastCard().locator('[data-path="a"]').fill('Mars');
    await addRound('buzzer');
    await addQuestion();
    await lastCard().locator('.q-input').fill('Question buzzer');
    await lastCard().locator('[data-path="a"]').fill('Réponse');
    await page.click('.seg-btn >> text=Tirage au sort');
    await page.fill('[data-path="draw.count"]', '4');
    await sleep(300);
    check(await page.evaluate(() => state.issues.some(i => /tirage de 4/.test(i.msg))), 'warning: draw count > available');

    // Champ vide => erreur
    await addQuestion();
    await sleep(400);
    check(await page.evaluate(() => state.issues.some(i => i.level === 'error' && /question est vide/.test(i.msg))), 'empty question flagged as error');
    await page.click('[data-act="q-del"] >> nth=-1');
    check(await page.evaluate(() => state.quiz.rounds[5].questions.length === 1), 'delete in one click');
    await page.click('#toast .toast-btn');
    check(await page.evaluate(() => state.quiz.rounds[5].questions.length === 2), 'delete undone from the toast');
    await page.click('[data-act="q-del"] >> nth=-1');

    // Aperçu
    await page.click('.ed-sidebar >> text=QCM express');
    await page.click('[data-act="q-preview"]');
    await page.click('text=Afficher la réponse');
    check(await page.isVisible('.pv-choice.right >> text=Jupiter'), 'preview reveals correct choice');
    await page.screenshot({ path: path.join(OUT, '4-preview.png') });
    await page.click('.modal >> text=Fermer');

    // Sauvegarde auto : rechargement
    await sleep(900);
    const before = await page.evaluate(() => JSON.stringify(state.quiz.rounds));
    await page.reload();
    await waitFor(() => page.evaluate(() => state.quiz.rounds.length === 6));
    check(await page.evaluate(() => JSON.stringify(state.quiz.rounds)) === before, 'draft restored after reload (IndexedDB)');
    check(await page.evaluate(() => state.images.size === 2), 'images restored after reload');

    // Export
    await page.click('text=Exporter le .zip');
    await page.waitForSelector('.modal');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act="export-anyway"]')]);
    const zipPath = path.join(OUT, dl.suggestedFilename());
    await dl.saveAs(zipPath);
    check(dl.suggestedFilename() === 'test-editeur.quiz.zip', 'export file name: ' + dl.suggestedFilename());
    const files = fflate.unzipSync(fs.readFileSync(zipPath));
    const names = Object.keys(files);
    const json = JSON.parse(fflate.strFromU8(files['quiz.json']));
    check(json.format === 'qpa-quiz' && json.version === 2 && json.rounds.length === 6, 'quiz.json format/version/rounds');
    const pinQ = json.rounds[3].questions[1];
    check(pinQ.phoneImg && names.includes(pinQ.phoneImg), 'phone image generated: ' + pinQ.phoneImg + ' (' + (files[pinQ.phoneImg] || []).length + ' o)');
    check(names.filter(n => n.startsWith('images/')).length === 2, 'two board images in zip: ' + names.join(', '));

    // Nouveau puis réouverture du zip
    await page.click('text=Nouveau');
    await page.click('#confirm-ok');
    check(await page.evaluate(() => state.quiz.rounds.length === 0), 'new quiz is empty');
    await page.setInputFiles('#open-zip', zipPath);
    await waitFor(() => page.evaluate(() => state.quiz.rounds.length === 6));
    const after = await page.evaluate(() => JSON.stringify(state.quiz.rounds));
    check(after === before, 'reopened zip equals the original quiz');
    check(await page.evaluate(() => state.images.size === 2), 'reopened zip images loaded (phone image dropped)');

    // Import du quiz de base
    await page.click('#btn-more');
    await page.click('text=Importer le quiz de base');
    await page.click('#confirm-ok');
    await waitFor(() => page.evaluate(() => state.quiz.rounds.length === 3));
    const counts = await page.evaluate(() => [QuizFormat.countQuestions(state.quiz),
        QUESTION_BANK.phase1.length + QUESTION_BANK.phase3.length + Object.values(QUESTION_BANK.phase2).flat().length,
        state.issues.filter(i => i.level === 'error').length]);
    check(counts[0] === counts[1], `base quiz imported: ${counts[0]} questions`);
    check(counts[2] === 0, 'base quiz has no errors (' + counts[2] + ')');
    await page.click('.ed-sidebar >> text=À la carte');
    await page.screenshot({ path: path.join(OUT, '5-carte.png') });

    // Zip invalide
    fs.writeFileSync(path.join(OUT, 'bad.zip'), fflate.zipSync({ 'hello.txt': fflate.strToU8('x') }));
    await page.setInputFiles('#open-zip', path.join(OUT, 'bad.zip'));
    await page.click('#confirm-ok');
    check(await waitFor(() => page.locator('#toast').textContent().then(t => /quiz\.json/.test(t))), 'invalid zip rejected with message');

    // Tablette
    await page.setViewportSize({ width: 820, height: 1100 });
    await page.screenshot({ path: path.join(OUT, '6-tablet.png') });

    console.log('Page errors:', errs.length ? errs : 'none');
    if (errs.length) fail++;
    console.log(fail ? fail + ' FAILURE(S)' : 'ALL PASSED');
    await br.close(); server.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
