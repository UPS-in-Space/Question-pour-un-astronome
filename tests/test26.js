// Paramètres › Zone de danger : recommencer la partie ou revenir à l'accueil en pleine partie (écran de jeu et télécommande)
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5627;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(150)}return false}
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,mobile)=>{const ctx=await br.newContext(mobile?{viewport:{width:360,height:740}}:{});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return page};
const h=await mk('host');await h.goto(B+'/index.html');
await h.evaluate(()=>toggleSettings(true));
check(await h.evaluate(()=>!document.querySelector('#settings-body .set-danger')),'no danger zone on the home screen');
await h.evaluate(()=>toggleSettings(false));
await h.click('text=Démarrer');
check(await waitFor(()=>h.evaluate(()=>peer&&peer.open),40000),'room open');
const code=await h.evaluate(()=>roomCode),pin=await h.evaluate(()=>masterPin);
const p=await mk('phone',true);await p.goto(`${B}/buzzer.html?code=${code}`);await p.fill('#team-input','Alpha');await p.click('#btn-connect');
check(await waitFor(()=>p.isVisible('#buzzer-screen'),40000),'phone joined');
await h.evaluate(()=>addTeam('Gamma'));
// Partie en cours, en plein buzz
const startGame=()=>h.evaluate(()=>{applySettings({timer:0});goToRules();startPhase1();if(readingPhase)endReadingPhase();});
await startGame();
await h.evaluate(()=>{addPoints('Alpha',5);handleIncomingBuzz('Gamma',null);});
await waitFor(()=>h.evaluate(()=>currentBuzzedTeam==='Gamma'));
await h.keyboard.press('KeyS');
check(await waitFor(()=>h.isVisible('#settings-body .set-danger')),'danger zone at the bottom of the settings during a game');
const btn=h.locator('#settings-body .set-danger button',{hasText:'Recommencer la partie'});
await btn.click();
check(await h.evaluate(()=>currentScreen!=='teams'&&/Appuyer encore/.test(document.querySelector('#settings-body .set-danger button').textContent)),'first tap only arms the button');
await h.locator('#settings-body .set-danger button.arming').click();
check(await waitFor(()=>h.evaluate(()=>currentScreen==='teams')),'restart: back to team registration');
check(await h.evaluate(()=>teams.length===2&&teams.every(t=>t.score===0)&&!currentBuzzedTeam&&!isSettingsOpen()&&document.getElementById('buzz-popup').style.display==='none'),'same teams, scores reset, buzz popup and settings closed');
check(await waitFor(()=>p.evaluate(()=>document.getElementById('big-buzzer').className==='buzzer-locked')),'phone locked, waiting for the new game');
// Télécommande : revenir à l'accueil en pleine partie
const m=await mk('master',true);await m.goto(B+'/master.html');await m.fill('#code-input',code);await m.fill('#pin-input',pin);await m.click('text=Connecter');
check(await waitFor(()=>m.isVisible('#master-screen'),40000),'remote joined');
await m.click('text=Paramètres');
check(await m.evaluate(()=>!document.querySelector('#master-settings-body .set-danger')),'remote: no danger zone before the game starts');
await m.evaluate(()=>closeOverlay('settings-overlay'));
await startGame();
await h.evaluate(()=>addPoints('Gamma',3));
await m.click('text=Paramètres');
check(await waitFor(()=>m.evaluate(()=>!!document.querySelector('#master-settings-body .set-danger'))),'remote: danger zone during the game');
await m.evaluate(()=>document.querySelector('#master-settings-body .set-danger').scrollIntoView());await sleep(300);
await m.screenshot({path:path.join(__dirname,'output','remote-danger.png')});
const home=m.locator('#master-settings-body .set-danger button',{hasText:"Revenir à l'accueil"});
await home.click();await sleep(300);
check(await h.evaluate(()=>currentScreen!=='home'),'remote: first tap does nothing yet');
await m.locator('#master-settings-body .set-danger button.arming').click();
check(await waitFor(()=>h.evaluate(()=>currentScreen==='home')),'remote: back to the home screen');
check(await h.evaluate(()=>teams.length===2&&teams.every(t=>t.score===0)&&Object.keys(connections).length===1),'teams and phone kept, scores reset');
check(await waitFor(()=>m.evaluate(()=>document.getElementById('settings-overlay').style.display!=='flex')),'remote settings closed');
// Écran de jeu revenu à l'accueil : « Démarrer » relance une partie dans le même salon
await h.click('text=Démarrer');
check(await waitFor(()=>h.evaluate(c=>currentScreen==='teams'&&roomCode===c,code)),'Démarrer from home reopens team registration in the same room');
await startGame();
check(await waitFor(()=>h.evaluate(()=>currentPhase==='p1'&&isQuestionActive&&teams.length===2)),'a new game starts normally afterwards');
console.log('Page errors:',errs.length?errs:'none');check(!errs.length,'no page errors');
console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
