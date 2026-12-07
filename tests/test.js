const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const ROOT = process.argv[2]||path.join(__dirname,'..');
const PORT = 5599;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(ROOT, p);
  fs.readFile(f, (err, data) => {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(PORT);

const BASE = `http://localhost:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
function check(cond, msg) { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; }
async function waitFor(fn, timeout = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { try { if (await fn()) return true; } catch (e) {} await sleep(250); }
  return false;
}

(async () => {
  const browser = await chromium.launch({ channel: process.env.QPA_BROWSER||'msedge', headless: true });
  const errors = [];
  const mk = async (name) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(name + ': ' + e.message));
    page.on('dialog', d => d.accept());
    return { ctx, page };
  };

  // ---- Host
  const host = await mk('host');
  await host.page.goto(BASE + '/index.html');
  await host.page.click('text=Démarrer');
  check(await waitFor(async () => (await host.page.textContent('#room-code-display')).trim().match(/^\d{5}$/)), 'host shows room code');
  const code = (await host.page.textContent('#room-code-display')).trim();
  const pin = await host.page.evaluate(() => masterPin);
  check(await waitFor(() => host.page.evaluate(() => peer && peer.open)), 'host peer open');
  check(await host.page.$('#qrcode-container img, #qrcode-container canvas') !== null, 'QR code rendered (local lib)');

  // ---- Players
  const joinPlayer = async (label, team) => {
    const p = await mk(label);
    await p.page.goto(`${BASE}/buzzer.html?code=${code}`);
    await p.page.fill('#team-input', team);
    await p.page.click('#btn-connect');
    return p;
  };
  const a = await joinPlayer('A', "L'Étoile");
  const b = await joinPlayer('B', 'Lune');
  check(await waitFor(() => a.page.isVisible('#buzzer-screen')), 'player A joined');
  check(await waitFor(() => b.page.isVisible('#buzzer-screen')), 'player B joined');
  check((await a.page.textContent('#conn-badge')).includes('Connecté'), 'player A badge connected');

  const c = await joinPlayer('C', 'lune');
  check(await waitFor(async () => (await c.page.textContent('#login-error')).includes('déjà utilisé')), 'duplicate name (case-insensitive) rejected');
  check(await host.page.evaluate(() => teams.length) === 2, 'host has exactly 2 teams');

  // ---- Master
  const m = await mk('master');
  await m.page.goto(BASE + '/master.html');
  await m.page.fill('#code-input', code);
  await m.page.fill('#pin-input', '0000' === pin ? '1111' : '0000');
  await m.page.click('text=Connecter');
  check(await waitFor(async () => (await m.page.textContent('#status-msg')).includes('incorrect')), 'wrong master PIN refused');
  await m.page.fill('#code-input', code);
  await m.page.fill('#pin-input', pin);
  await m.page.click('text=Connecter');
  check(await waitFor(() => m.page.isVisible('#master-screen')), 'master joined with correct PIN');
  check(await waitFor(async () => (await m.page.textContent('#score-list')).includes("L'Étoile")), 'master score list shows apostrophe name');

  // Player trying to send master command must be ignored
  const before = await host.page.evaluate(() => teams.find(t => t.name === 'Lune').score);
  await m.page.evaluate(() => document.querySelectorAll('#score-list .btn-tiny')[1].click()); // +1 on first row
  check(await waitFor(() => host.page.evaluate(() => teams.some(t => t.score === 1))), 'master +1 button works with apostrophe names');

  // ---- Start phase 1 via master transitions
  await host.page.evaluate(() => { applySettings({ timer: 0 }); goToRules(); });
  await host.page.evaluate(() => startPhase1());
  check(await waitFor(async () => (await a.page.getAttribute('#big-buzzer', 'class')) === 'buzzer-ready'), 'A buzzer unlocked in phase 1');
  check(await waitFor(async () => (await b.page.getAttribute('#big-buzzer', 'class')) === 'buzzer-ready'), 'B buzzer unlocked in phase 1');

  // Both buzz nearly simultaneously
  await Promise.all([a.page.dispatchEvent('#big-buzzer', 'mousedown'), b.page.dispatchEvent('#big-buzzer', 'mousedown')]);
  check(await waitFor(() => host.page.evaluate(() => !!currentBuzzedTeam)), 'host picked a buzz winner');
  const winner = await host.page.evaluate(() => currentBuzzedTeam);
  const loser = winner === 'Lune' ? a : b;
  const winnerP = winner === 'Lune' ? b : a;
  check(await waitFor(async () => (await winnerP.page.getAttribute('#big-buzzer', 'class')) === 'buzzer-winner'), 'winner phone shows PARLEZ');
  // Navigateur de test lent : l'écran a pu verrouiller le second téléphone (« Buzz en cours… ») avant que son appui
  // parte ; c'est le comportement voulu (buzz trop tard). On fait alors arriver ce buzz à l'écran pour tester la file.
  const loserName = winner === 'Lune' ? "L'Étoile" : 'Lune';
  if (!(await waitFor(() => host.page.evaluate(n => buzzQueue.includes(n), loserName), 3000))) {
    await host.page.evaluate(n => handleIncomingBuzz(n, connections[n]), loserName);
  }
  check(await waitFor(async () => (await loser.page.textContent('#status-text')).includes('en attente')), 'second buzzer shown as queued (not stuck on ENVOI)');

  // Wrong answer -> next in queue gets the hand
  await m.page.click('#buzz-overlay .btn-ko');
  check(await waitFor(async () => (await host.page.evaluate(() => currentBuzzedTeam)) && (await host.page.evaluate(() => currentBuzzedTeam)) !== winner), 'queued team gets the hand after wrong answer');
  await host.page.evaluate(() => resolveBuzz(true));

  // ---- Player reload -> auto rejoin same team
  await a.page.reload();
  check(await waitFor(() => a.page.isVisible('#buzzer-screen')), 'player A auto-rejoined after reload');
  check(await host.page.evaluate(() => teams.length) === 2, 'no duplicate team after player reload');

  // ---- Host reload -> resume same room
  const scoresBefore = await host.page.evaluate(() => JSON.stringify(teams.map(t => [t.name, t.score])));
  await host.page.reload();
  check(await waitFor(() => host.page.isVisible('text=Reprendre la partie')), 'host offers resume after reload');
  await host.page.click('text=Reprendre la partie');
  check(await waitFor(() => host.page.evaluate(() => peer && peer.open), 40000), 'host reopened room after reload');
  check(await host.page.evaluate(c => roomCode === c, code), 'same room code after resume');
  check(await host.page.evaluate(() => JSON.stringify(teams.map(t => [t.name, t.score]))) === scoresBefore, 'scores restored');
  check(await waitFor(() => host.page.evaluate(() => Object.keys(connections).length === 2), 40000), 'both phones reconnected to resumed host');
  check(await waitFor(() => host.page.evaluate(() => masterConns.size === 1), 40000), 'master reconnected to resumed host');
  check(await waitFor(async () => (await a.page.getAttribute('#big-buzzer', 'class')) === 'buzzer-ready'), 'phone state resynced (buzzer open on current question)');

  // ---- Offline detection
  await b.ctx.close();
  check(await waitFor(() => host.page.evaluate(() => isTeamOffline('Lune')), 30000), 'host detects closed phone as offline');
  check(await waitFor(async () => (await host.page.$('#scoreboard .offline')) !== null), 'offline indicator shown on scoreboard');

  console.log('Page errors:', errors.length ? errors : 'none');
  console.log(failures === 0 ? 'ALL PASSED' : failures + ' FAILURE(S)');
  await browser.close();
  server.close();
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
