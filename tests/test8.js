const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5594;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=20000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async n=>{const ctx=await br.newContext();const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};
const h=await mk('host');await h.page.goto(B+'/index.html');await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));const code=await h.page.evaluate(()=>roomCode);const pin=await h.page.evaluate(()=>masterPin);
const join=async(l,t)=>{const p=await mk(l);await p.page.goto(`${B}/buzzer.html?code=${code}`);await p.page.fill('#team-input',t);await p.page.click('#btn-connect');await waitFor(()=>p.page.isVisible('#buzzer-screen'));return p};
const a=await join('A','Alpha'),b=await join('B','Beta');
const c=await join('C','Gamma');
const m=await mk('master');await m.page.goto(B+'/master.html');await m.page.fill('#code-input',code);await m.page.fill('#pin-input',pin);await m.page.click('text=Connecter');await waitFor(()=>m.page.isVisible('#master-screen'));

// 1. Plus d'étoile sur l'écran de classement
check(await a.page.locator('#podium-screen .medal').count()===0,'no star on podium screen');

// 2. Faux départ par équipe (réglage général désactivé)
await h.page.evaluate(()=>applySettings({falseStart:0}));   // « Verrouillé » par défaut : on teste ici le réglage par équipe
check(await waitFor(()=>h.page.evaluate(()=>readSettings().falseStart===0)),'global false start disabled');
await sleep(300);
await m.page.click('#tab-btn-teams');
await m.page.locator('#score-list .score-row',{hasText:'Beta'}).locator('.score-who').click();
const fd=()=>m.page.locator('#score-list .score-row',{hasText:'Beta'}).locator('.fd-btn');
check(await waitFor(async()=>/général \(désactivé\)/.test(await fd().textContent())),'master shows general mode for Beta');
for(let i=0;i<3;i++){const before=await fd().textContent();await fd().click();await waitFor(async()=>(await fd().textContent())!==before);}
check(await h.page.evaluate(()=>getTeam('Beta').falseStartMode===2),'Beta set to strict from master');
check(/strict/.test(await fd().textContent()),'master button shows strict');
await m.page.screenshot({path:'shots7/8-master-fd.png'});
await h.page.evaluate(()=>{goToRules();startPhase1();});
check(await waitFor(()=>h.page.evaluate(()=>!!readingPhase)),'reading phase runs because one team has false start on');
await b.page.dispatchEvent('#big-buzzer','mousedown');
check(await waitFor(()=>h.page.evaluate(()=>getTeam('Beta').blocked&&getTeam('Beta').blockedLabel==='Faux départ')),'Beta blocked (strict)');
await a.page.dispatchEvent('#big-buzzer','mousedown');
await sleep(500);
check(await h.page.evaluate(()=>!getTeam('Alpha').falseStart&&!getTeam('Alpha').blocked),'Alpha (general: off) not penalised');
{const before=await fd().textContent();await fd().click();await waitFor(async()=>(await fd().textContent())!==before);} // strict -> verrouillé
check(await waitFor(()=>h.page.evaluate(()=>getTeam('Beta').falseStartMode===3))&&/verrouillé/.test(await fd().textContent()),'next mode: locked during reading');
await fd().click(); // verrouillé -> général
check(await waitFor(()=>h.page.evaluate(()=>getTeam('Beta').falseStartMode===null&&!getTeam('Beta').blocked)),'back to general mode unblocks Beta');
check(await h.page.evaluate(()=>JSON.parse(localStorage.getItem('qpa_saved_game')).teams.some(t=>'falseStartMode' in t)),'per-team mode saved');

// 3. Ordre de choix des thèmes : le moins de points d'abord
await h.page.evaluate(()=>{cancelReadingPhase();getTeam('Alpha').score=5;getTeam('Beta').score=2;getTeam('Gamma').score=9;updateScoreboard();currentQuestionIndex=999;startPhase2Categories();});
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='p2_cat')),'phase 2 themes');
const order=await h.page.evaluate(()=>phase2Order.map(i=>teams[i].name).join(','));
check(order==='Beta,Alpha,Gamma','lowest score chooses first: '+order);
check(await waitFor(()=>b.page.isVisible('#theme-screen')),'Beta (lowest) gets the theme list');
const rules=await h.page.evaluate(()=>{phase2Order=[];phase2OrderMode='highestFirst';const ok=ensurePhase2Order();return ok&&phase2Order.map(i=>teams[i].name).join(',')});
check(rules==='Gamma,Alpha,Beta','highestFirst still available: '+rules);
const rnd=await h.page.evaluate(()=>{phase2Order=[];phase2OrderMode='random';ensurePhase2Order();return phase2Order.length});
check(rnd===3,'random order has every team');
console.log('Page errors:',errs.length?errs:'none');console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
