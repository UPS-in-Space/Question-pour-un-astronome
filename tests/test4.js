const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5595;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=20000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(150)}return false}
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async n=>{const ctx=await br.newContext();const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};
const h=await mk('host');await h.page.goto(B+'/index.html');await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));const code=await h.page.evaluate(()=>roomCode);const pin=await h.page.evaluate(()=>masterPin);
const join=async(l,t)=>{const p=await mk(l);await p.page.goto(`${B}/buzzer.html?code=${code}`);await p.page.fill('#team-input',t);await p.page.click('#btn-connect');await waitFor(()=>p.page.isVisible('#buzzer-screen'));return p};
const a=await join('A','Alpha'),b=await join('B','Beta'),c=await join('C','Gamma');
const m=await mk('master');await m.page.goto(B+'/master.html');await m.page.fill('#code-input',code);await m.page.fill('#pin-input',pin);await m.page.click('text=Connecter');
check(await waitFor(()=>m.page.isVisible('#master-screen')),'master connected');

// Réglages : faux départ doux, réponse 3 s, pas de minuteur de question
await m.page.click('text=Paramètres');
await m.page.click('#master-settings-body [data-key=falseStart] .seg-btn:has-text("Doux")');
for(let i=0;i<2;i++){await m.page.click('#master-settings-body [data-key=answerTime] .step-btn >> nth=0');await sleep(150);}
for(let i=0;i<4;i++){await m.page.click('#master-settings-body [data-key=timer] .step-btn >> nth=0');await sleep(150);}
await m.page.click('#settings-overlay >> text=Fermer');
check(await waitFor(()=>h.page.evaluate(()=>{const s=readSettings();return s.falseStart===1&&s.answerTime===3&&s.timer===0})),'false start / answer time settings from master');

// --- Lecture + faux départ (doux)
await h.page.evaluate(()=>{goToRules();startPhase1();});
check(await waitFor(()=>h.page.evaluate(()=>!!readingPhase)),'reading phase starts');
check(await waitFor(async()=>(await a.page.getAttribute('#big-buzzer','class'))==='buzzer-listen'),'phone shows Écoutez (pressable)');
check(await waitFor(()=>m.page.isVisible('#btn-open-now')),'master can open buzzers early');
await a.page.dispatchEvent('#big-buzzer','mousedown');
check(await waitFor(()=>h.page.evaluate(()=>getTeam('Alpha').falseStart&&!getTeam('Alpha').blocked)),'false start recorded (soft: not blocked)');
check(await waitFor(async()=>(await a.page.getAttribute('#big-buzzer','class')).includes('buzzer-false-start')),'phone A shows Faux départ');
check(await waitFor(()=>h.page.evaluate(()=>document.getElementById('toast').classList.contains('show'))),'host toast shown');
await m.page.click('#btn-open-now');
check(await waitFor(()=>h.page.evaluate(()=>!readingPhase&&isQuestionActive)),'buzzers opened from master');
check(await waitFor(async()=>(await b.page.getAttribute('#big-buzzer','class'))==='buzzer-ready'),'B can buzz right away');
check(await a.page.getAttribute('#big-buzzer','class').then(c=>c!=='buzzer-ready'),'A still in penalty');
await a.page.dispatchEvent('#big-buzzer','mousedown').catch(()=>{});
await h.page.evaluate(()=>handleIncomingBuzz('Alpha',connections['Alpha']));
check(await h.page.evaluate(()=>currentBuzzedTeam===null),'buzz during penalty ignored');
check(await waitFor(async()=>(await a.page.getAttribute('#big-buzzer','class'))==='buzzer-ready',5000),'A unlocked after 2 s penalty');

// --- Temps pour répondre : expiré puis validé quand même
await b.page.dispatchEvent('#big-buzzer','mousedown');
check(await waitFor(()=>h.page.evaluate(()=>currentBuzzedTeam==='Beta')),'Beta has the hand');
check(await waitFor(()=>m.page.evaluate(()=>!document.getElementById('buzz-overlay-timer').hidden)),'master shows answer countdown');
check(await waitFor(async()=>(await b.page.textContent('#bz-timer')).includes('Répondez')),'Beta phone shows Répondez countdown');
check(await waitFor(()=>h.page.evaluate(()=>aTimer.expired),6000),'answer time expires');
check(await h.page.evaluate(()=>currentBuzzedTeam==='Beta'&&document.getElementById('buzz-popup').style.display==='flex'),'no automatic decision at expiry');
check(await waitFor(async()=>(await m.page.textContent('#buzz-overlay-timer')).includes('Temps écoulé')),'master told time is up');
const pts=await h.page.evaluate(()=>getCurrentQuestionPoints());
await m.page.click('#buzz-overlay .btn-ok');
check(await waitFor(()=>h.page.evaluate(p=>getTeam('Beta').score===p&&!aTimer.total,pts)),'master validated after time up');

// --- Faux départ strict
await m.page.click('text=Paramètres');await m.page.click('#master-settings-body [data-key=falseStart] .seg-btn:has-text("Strict")');await m.page.click('#settings-overlay >> text=Fermer');
await waitFor(()=>h.page.evaluate(()=>readSettings().falseStart===2));
await h.page.evaluate(()=>skipQuestion());
await waitFor(async()=>(await c.page.getAttribute('#big-buzzer','class'))==='buzzer-listen');
await c.page.dispatchEvent('#big-buzzer','mousedown');
check(await waitFor(()=>h.page.evaluate(()=>getTeam('Gamma').blocked)),'strict: Gamma blocked for the question');
await h.page.evaluate(()=>endReadingPhase());
await sleep(2500);
check(await c.page.getAttribute('#big-buzzer','class').then(c=>c!=='buzzer-ready'),'strict: Gamma stays locked after opening');
check(await waitFor(async()=>(await a.page.getAttribute('#big-buzzer','class'))==='buzzer-ready'),'others open');

// --- Retrait d'équipe (double appui)
await m.page.click('#tab-btn-teams');
await m.page.locator('.score-row',{hasText:'Gamma'}).locator('.score-who').click();
const rm=()=>m.page.locator('.score-row',{hasText:'Gamma'}).locator('.btn-tiny.remove');
await rm().click();
await sleep(400);
check(await h.page.evaluate(()=>!!getTeam('Gamma')),'first tap does not remove');
check(await rm().textContent().then(t=>t.includes('Retirer')),'confirmation shown');
await rm().click();
check(await waitFor(()=>h.page.evaluate(()=>!getTeam('Gamma')&&teams.length===2)),'second tap removes team');
check(await waitFor(()=>c.page.isVisible('#login-screen')),'removed phone back to login');
check(await waitFor(async()=>(await c.page.textContent('#login-error')).includes('retirée')),'removed phone told why');
await c.page.reload();await sleep(4000);
check(await h.page.evaluate(()=>!getTeam('Gamma')),'removed phone does not come back automatically');
await c.page.fill('#code-input',code);await c.page.fill('#team-input','Gamma');await c.page.click('#btn-connect');
check(await waitFor(()=>h.page.evaluate(()=>!!getTeam('Gamma'))),'can rejoin on purpose (new team)');
await m.page.click('#score-overlay >> text=Fermer');

// --- Retrait de l'équipe qui a la main
await a.page.dispatchEvent('#big-buzzer','mousedown');
await waitFor(()=>h.page.evaluate(()=>currentBuzzedTeam==='Alpha'));
await h.page.evaluate(()=>removeTeam('Alpha'));
check(await waitFor(()=>h.page.evaluate(()=>!currentBuzzedTeam&&isQuestionActive&&document.getElementById('buzz-popup').style.display==='none')),'removing team with the hand reopens buzzers');

// --- Retrait pendant la manche 2 (équipe active)
await h.page.evaluate(()=>{getTeam('Beta').score=10;getTeam('Gamma').score=1;currentQuestionIndex=999;phase2Order=[];startPhase2Categories();});
await sleep(1500);
await h.page.evaluate(()=>selectCategory(Object.keys(QUESTIONS.phase2)[0],phase2Order[0]));
const r=await h.page.evaluate(()=>{const before=teams[activeTeamIndex].name;removeTeam(before);return {before,screen:currentScreen,next:teams[phase2Order[phase2Turn]]&&teams[phase2Order[phase2Turn]].name,order:phase2Order.length}});
check(r.before==='Gamma'&&r.screen==='p2_cat'&&r.next==='Beta'&&r.order===1,'p2: removing active team moves to next team ('+JSON.stringify(r)+')');

console.log('Page errors:',errs.length?errs:'none');console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
