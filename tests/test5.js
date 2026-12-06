const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5593;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=20000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async n=>{const ctx=await br.newContext();const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};
const h=await mk('host');await h.page.goto(B+'/index.html');await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));const code=await h.page.evaluate(()=>roomCode);const pin=await h.page.evaluate(()=>masterPin);
const join=async(l,t)=>{const p=await mk(l);await p.page.goto(`${B}/buzzer.html?code=${code}`);await p.page.fill('#team-input',t);await p.page.click('#btn-connect');await waitFor(()=>p.page.isVisible('#buzzer-screen'));return p};
const a=await join('A','Alpha'),b=await join('B','Beta'),c=await join('C','Gamma');
const m=await mk('master');await m.page.goto(B+'/master.html');await m.page.fill('#code-input',code);await m.page.fill('#pin-input',pin);await m.page.click('text=Connecter');
await waitFor(()=>m.page.isVisible('#master-screen'));

// --- Latence : fenêtre adaptée et verrouillage immédiat
await h.page.evaluate(()=>{applySettings({timer:0});goToRules();startPhase1();});
await waitFor(async()=>(await c.page.getAttribute('#big-buzzer','class'))==='buzzer-ready');
await sleep(3500); // au moins un ping mesuré
const net=await h.page.evaluate(()=>Object.fromEntries(Object.entries(teamNet).map(([k,v])=>[k,{rtt:v.rtt,jitter:v.jitter}])));
console.log('  latences mesurées', JSON.stringify(net));
await a.page.dispatchEvent('#big-buzzer','mousedown');
const w=await (async()=>{await waitFor(()=>h.page.evaluate(()=>!!buzzWindow||!!currentBuzzedTeam),3000);return h.page.evaluate(()=>buzzWindow?buzzWindow.duration:null)})();
console.log('  fenêtre d\'équité', w,'ms');
check(w===null||w<250,'window shorter than old fixed 250 ms on fast network');
check(await waitFor(async()=>(await c.page.textContent('#status-text')).match(/Buzz en cours|Alpha a la main/),3000),'other phones locked right away');
check(await waitFor(()=>h.page.evaluate(()=>currentBuzzedTeam==='Alpha')),'Alpha gets the hand');
await h.page.evaluate(()=>resolveBuzz(true));
// Fenêtre : une équipe lente fait attendre plus, mais jamais plus de 250 ms
const calc=await h.page.evaluate(()=>{const saved=JSON.parse(JSON.stringify(teamNet));teamNet['Beta'].rtt=200;teamNet['Beta'].jitter=0;teamNet['Alpha'].rtt=20;teamNet['Gamma'].rtt=20;
 const w1=buzzWindowMs('Alpha');teamNet['Beta'].rtt=900;const w2=buzzWindowMs('Alpha');const w3=buzzWindowMs('Beta');Object.assign(teamNet,saved);return {w1,w2,w3}});
check(calc.w1===Math.round(100-10+25),'slow team widens window ('+calc.w1+' ms)');
check(calc.w2<=250,'window capped at 250 ms ('+calc.w2+')');
check(calc.w3===0,'slow first buzzer: faster teams would already have arrived ('+calc.w3+')');

// --- Choix du thème par l'équipe
await h.page.evaluate(()=>{phase2OrderMode='highestFirst';getTeam('Beta').score=10;getTeam('Alpha').score=1;getTeam('Gamma').score=0;updateScoreboard();currentQuestionIndex=999;skipQuestion&&0;startPhase2Categories();});
check(await waitFor(()=>b.page.isVisible('#theme-screen'),5000),'chooser phone shows theme list');
check(await waitFor(async()=>(await a.page.textContent('#status-text')).includes('Beta choisit')),'others see who chooses');
check(await b.page.isDisabled('#btn-theme-validate'),'validate disabled before selection');
const cats=await h.page.evaluate(()=>Object.keys(QUESTIONS.phase2));
await b.page.click(`.theme-btn >> text="${cats[1]}"`);
await sleep(600);
check(await h.page.evaluate(()=>!currentThemeChoice()),'a tap alone does not choose');
await b.page.click(`.theme-btn >> text="${cats[2]}"`); // change d'avis
await b.page.click('#btn-theme-validate');
check(await waitFor(()=>h.page.evaluate(c=>currentThemeChoice()===c,cats[2])),'validated theme received by host');
check(await waitFor(async()=>(await b.page.textContent('#theme-chosen'))===cats[2]),'chooser phone shows chosen theme');
check(await waitFor(async()=>(await a.page.textContent('#status-text')).includes(cats[2])),'other phones show chosen theme');
check(await h.page.evaluate(c=>document.querySelector('.category-btn.selected').dataset.cat===c,cats[2]),'host highlights chosen theme');
check(await waitFor(async()=>(await m.page.textContent('#btn-phase-transition')).includes('Lancer le thème')),'master offers Lancer le thème');
check(await h.page.evaluate(()=>currentScreen==='p2_cat'),'theme not started before master launches');
// Autre équipe qui essaie de choisir : ignoré
await h.page.evaluate(()=>onTeamChoosesTheme('Alpha',Object.keys(QUESTIONS.phase2)[0]));
check(await h.page.evaluate(c=>currentThemeChoice()===c,cats[2]),'other team cannot choose');
// Changer de thème depuis la télécommande
await m.page.click('#btn-phase-alt');
check(await waitFor(()=>h.page.evaluate(()=>!currentThemeChoice())),'master cancels choice');
check(await waitFor(()=>b.page.isVisible('#theme-list')),'chooser can pick again');
// L'animateur choisit à la place de l'équipe
await waitFor(()=>m.page.isVisible('#ctrl-p2-cat'));
await m.page.click(`#p2-cat-grid >> text="${cats[3]}"`);
check(await waitFor(()=>h.page.evaluate(c=>currentThemeChoice()===c,cats[3])),'master can choose for the team');
await m.page.click('#btn-phase-transition');
check(await waitFor(()=>h.page.evaluate(c=>currentScreen==='p2_q'&&activeCategory===c&&teams[activeTeamIndex].name==='Beta',cats[3])),'master launches the theme');
check(await waitFor(async()=>(await b.page.getAttribute('#big-buzzer','class'))==='buzzer-winner'&&await b.page.isVisible('#buzzer-screen')),'chooser phone back to buzzer');
// Reprise après rechargement pendant un choix validé
await h.page.evaluate(()=>{currentQuestionIndex=999;renderPhase2Question();startPhase2Categories();});
await waitFor(()=>a.page.isVisible('#theme-screen'),5000);
await a.page.click('.theme-btn:not([disabled])');await a.page.click('#btn-theme-validate');
await waitFor(()=>h.page.evaluate(()=>!!currentThemeChoice()));
await h.page.reload();await h.page.click('text=Reprendre la partie');
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='p2_cat'&&!!currentThemeChoice()&&!!document.querySelector('.category-btn.selected')),40000),'choice kept after host reload');
console.log('Page errors:',errs.length?errs:'none');console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
