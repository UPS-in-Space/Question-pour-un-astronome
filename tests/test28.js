// Scores jamais négatifs, vainqueur du duel, rafales de réactions, Paramètres › Animations, écran épuré avec la télécommande, bouton Pause
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5629;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(150)}return false}
const OUT=path.join(__dirname,'output');fs.mkdirSync(OUT,{recursive:true});
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,mobile)=>{const ctx=await br.newContext(mobile?{viewport:{width:360,height:740}}:{viewport:{width:1440,height:900}});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return page};
const h=await mk('host');await h.goto(B+'/index.html');
// Accueil remanié
check(await h.isVisible('.home-quiz >> text=Quiz de base')&&await h.isVisible('.home-start'),'home: chosen quiz card and start button');
check(await h.locator('.home-links .home-tool').count()>=7,'home: tools grouped at the bottom');
await h.screenshot({path:path.join(OUT,'home.png')});
await h.click('text=Démarrer');
check(await waitFor(()=>h.evaluate(()=>peer&&peer.open),40000),'room open');
const code=await h.evaluate(()=>roomCode),pin=await h.evaluate(()=>masterPin);
const p=await mk('phone',true);await p.goto(`${B}/buzzer.html?code=${code}`);await p.fill('#team-input','Alpha');await p.click('#btn-connect');
check(await waitFor(()=>p.isVisible('#buzzer-screen'),40000),'phone joined');
await h.evaluate(()=>{addTeam('Beta');addTeam('Gamma');});
await h.evaluate(()=>{applySettings({timer:0,negative:2});goToRules();startPhase1();if(readingPhase)endReadingPhase();});

// ---------- 1. Jamais sous 0
const neg=await h.evaluate(()=>{const r={};r.add=addPoints('Beta',-5);r.score=getTeam('Beta').score;addPoints('Beta',3);r.partial=addPoints('Beta',-10);r.after=getTeam('Beta').score;
  handleIncomingBuzz('Gamma',null);resolveBuzz(false);r.gamma=getTeam('Gamma').score;return r;});
check(neg.add===0&&neg.score===0,'a team at 0 stays at 0: '+JSON.stringify(neg));
check(neg.partial===-3&&neg.after===0,'only what the team has is removed');
check(neg.gamma===0,'wrong buzz penalty stops at 0');

// ---------- 2. Bouton Pause sans télécommande
check(await waitFor(()=>h.isVisible('#host-dock >> text=Pause')),'pause button on the game screen without a remote');
await h.click('#host-dock >> text=Pause');
check(await waitFor(()=>h.evaluate(()=>!!pauseState&&document.getElementById('pause-overlay').style.display==='flex')),'pause button pauses the game');
check(await h.evaluate(()=>document.getElementById('host-dock').hidden),'dock hidden during the pause');
await h.click('#pause-overlay >> text=Reprendre la partie');
check(await waitFor(()=>h.evaluate(()=>!pauseState&&!document.getElementById('host-dock').hidden)),'resume: dock back');

// ---------- 3. Vainqueur du duel
await h.evaluate(()=>startDuel('Alpha','Beta'));
await h.evaluate(()=>{addPoints('Alpha',4);addPoints('Beta',1);});
await h.keyboard.press('KeyD');
check(await waitFor(()=>h.isVisible('.fx-duel')),'duel end: winner animation');
check(await h.evaluate(()=>/Alpha l'emporte/.test(document.querySelector('.fx-duel h2').textContent)&&!!document.querySelector('.fx-duel-card.win .fx-duel-crown')),'winner named, crown on the winner');
check(await waitFor(()=>p.evaluate(()=>{const n=document.getElementById('bet-note');return n&&/Alpha remporte le duel/.test(n.textContent);})),'phones told who won the duel');
await sleep(1800);await h.screenshot({path:path.join(OUT,'duel-winner.png')});
await h.click('.fx-duel');
check(await waitFor(()=>h.evaluate(()=>!document.querySelector('.fx-duel'))),'click closes the duel screen');
// Fin silencieuse (partie abandonnée) : pas d'annonce
await h.evaluate(()=>{startDuel('Alpha','Gamma');stopDuel(true);});
await sleep(200);
check(await h.evaluate(()=>!document.querySelector('.fx-duel')),'silent duel stop shows nothing');

// ---------- 4. Rafales de réactions
await h.evaluate(()=>applySettings({reactions:1,reactionDelay:0}));
await h.evaluate(()=>{for(let i=0;i<8;i++)onReaction('Alpha',1);});   // 🔥
check(await waitFor(()=>h.evaluate(()=>document.querySelectorAll('#fx-layer .fx-flame').length>10)),'fire burst: flames rise');
check(await h.evaluate(()=>/🔥 ×\d+/.test(document.querySelector('.fx-burst-count').textContent)),'burst counter shown');
await sleep(500);await h.screenshot({path:path.join(OUT,'burst-fire.png')});
const few=await h.evaluate(async()=>{await new Promise(r=>setTimeout(r,2600));for(let i=0;i<3;i++)onReaction('Alpha',0);return document.querySelectorAll('#fx-layer .fx-wave').length;});
check(few===0,'a few reactions do not trigger a burst');
await h.evaluate(()=>applySettings({animBursts:0}));
await h.evaluate(()=>{for(let i=0;i<10;i++)onReaction('Alpha',27);});   // 🚀
await sleep(300);
check(await h.evaluate(()=>!document.querySelector('#fx-layer .fx-rocket')),'bursts can be switched off');

// ---------- 5. Paramètres › Animations
await h.keyboard.press('KeyS');
check(await waitFor(()=>h.isVisible('#settings-body .set-section[data-section="anim"]')),'animations section in the settings');
check(await h.evaluate(()=>!document.querySelector('#settings-body details.set-fold').open),'per-animation list folded by default');
await h.click('#settings-body .set-fold-sum');
check(await h.isVisible('#settings-body .set-row[data-key="animDuel"]'),'unfolds to show each animation');
await h.click('#settings-body .set-row[data-key="animScreens"] .switch');
check(await h.evaluate(()=>document.body.classList.contains('no-animScreens')&&!settingsValues.animScreens),'one animation off: body class set');
check(await h.evaluate(()=>document.querySelector('#settings-body details.set-fold').open),'fold stays open after a change');
await h.click('#settings-body .set-row[data-key="animAll"] .switch');
check(await h.evaluate(()=>document.body.classList.contains('no-anim')&&document.querySelector('#settings-body .set-row[data-key="animDuel"] .switch').disabled),'all off: everything greyed');
check(await h.evaluate(()=>JSON.parse(localStorage.getItem('qpa_prefs')).animAll===0),'kept on this computer');
await h.evaluate(()=>{startDuel('Alpha','Beta');addPoints('Beta',2);stopDuel();});
await sleep(300);
check(await h.evaluate(()=>!document.querySelector('.fx-duel')),'animations off: duel result as a simple message');
await h.click('#settings-body .set-row[data-key="animAll"] .switch');
await h.evaluate(()=>toggleSettings(false));

// ---------- 6. Télécommande : écran épuré
await h.evaluate(()=>{handleIncomingBuzz('Gamma',null);});
check(await waitFor(()=>h.isVisible('.buzz-actions')),'without remote: buzz buttons visible');
const m=await mk('master',true);await m.goto(B+'/master.html');await m.fill('#code-input',code);await m.fill('#pin-input',pin);await m.click('text=Connecter');
check(await waitFor(()=>m.isVisible('#master-screen'),40000),'remote joined');
check(await waitFor(()=>h.evaluate(()=>document.body.classList.contains('remote-on'))),'remote connected: clean screen');
check(await h.evaluate(()=>!document.querySelector('.buzz-actions').offsetParent&&!document.querySelector('#host-dock:not([hidden])')),'command buttons and pause dock hidden');
check(await h.isVisible('#remote-chip'),'small "remote connected" chip');
await h.screenshot({path:path.join(OUT,'remote-clean.png')});
await h.click('#remote-chip');
check(await waitFor(()=>h.evaluate(()=>!document.body.classList.contains('remote-on')&&!!document.querySelector('.buzz-actions').offsetParent)),'chip shows the commands again');
await h.click('#remote-chip');
check(await waitFor(()=>h.evaluate(()=>document.body.classList.contains('remote-on'))),'and hides them again');
await m.close();
check(await waitFor(()=>h.evaluate(()=>!document.body.classList.contains('remote-on')&&!document.getElementById('remote-chip')),32000),'remote gone: commands back');
console.log('Page errors:',errs.length?errs:'none');check(!errs.length,'no page errors');
console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
