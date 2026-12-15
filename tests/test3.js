const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5597;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=20000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(200)}return false}
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async n=>{const ctx=await br.newContext();const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};
const h=await mk('host');await h.page.goto(B+'/index.html');await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));const code=await h.page.evaluate(()=>roomCode);const pin=await h.page.evaluate(()=>masterPin);
const join=async(l,t)=>{const p=await mk(l);await p.page.goto(`${B}/buzzer.html?code=${code}`);await p.page.fill('#team-input',t);await p.page.click('#btn-connect');await waitFor(()=>p.page.isVisible('#buzzer-screen'));return p};
const a=await join('A','Alpha'),b=await join('B','Beta');
const m=await mk('master');await m.page.goto(B+'/master.html');await m.page.fill('#code-input',code);await m.page.fill('#pin-input',pin);await m.page.click('text=Connecter');
check(await waitFor(()=>m.page.isVisible('#master-screen')),'master connected');

// --- Réglages depuis la télécommande
await m.page.evaluate(()=>client.send({type:'master_cmd',action:'updateSettings',timer:4}));
check(await waitFor(()=>h.page.evaluate(()=>readSettings().timer===4)),'timer setting sent from master');


// --- Images
await h.page.evaluate(()=>{goToRules();QUESTIONS.phase1[0]={...QUESTIONS.phase1[0],img:'assets/logo.png',imgAnswer:'assets/blob.svg'};startPhase1();});
check(await waitFor(()=>h.page.evaluate(()=>{const i=document.querySelector('.question-box .q-img');return i&&i.complete&&i.naturalWidth>0})),'question image shown on host');
check(await h.page.evaluate(()=>!!document.querySelector('#answer .a-img')),'answer image in answer box');
check(await waitFor(()=>m.page.evaluate(()=>{const i=document.getElementById('ui-question-img');return !i.hidden&&i.getAttribute('src')==='assets/logo.png'})),'question thumbnail on master');

// --- Minuteur
check(await waitFor(()=>h.page.evaluate(()=>!document.getElementById('q-timer').hidden&&qTimer.running)),'host timer running');
check(await waitFor(()=>a.page.evaluate(()=>!document.getElementById('bz-timer').hidden&&document.getElementById('buzzer-wrapper').classList.contains('has-timer'))),'phone shows timer ring');
check(await waitFor(()=>m.page.evaluate(()=>!document.getElementById('m-timer').hidden)),'master shows timer');
check(await waitFor(async()=>(await a.page.textContent('#bz-score')).includes('0 pt')),'phone shows score once game started');

// Buzz -> pause ; Faux -> reprise
await a.page.dispatchEvent('#big-buzzer','mousedown');
check(await waitFor(()=>h.page.evaluate(()=>currentBuzzedTeam==='Alpha')),'Alpha buzzed');
check(await h.page.evaluate(()=>!qTimer.running&&qTimer.remaining>0),'timer paused while a team answers');
await m.page.click('#buzz-overlay .btn-ko');
check(await waitFor(()=>h.page.evaluate(()=>getTeam('Alpha').blocked&&qTimer.running)),'wrong answer: Alpha blocked, timer resumed');

// --- Annuler (télécommande)
check(await waitFor(()=>m.page.isVisible('#btn-undo')),'undo offered on master');
await m.page.click('#btn-undo');
check(await waitFor(()=>h.page.evaluate(()=>currentBuzzedTeam==='Alpha'&&!getTeam('Alpha').blocked)),'undo: Alpha has the hand again, unblocked');
check(await waitFor(async()=>(await a.page.getAttribute('#big-buzzer','class'))==='buzzer-winner'),'undo: phone A back to PARLEZ');
check(await h.page.evaluate(()=>!qTimer.running),'undo: timer paused again');
const pts=await h.page.evaluate(()=>getCurrentQuestionPoints());
await m.page.click('#buzz-overlay .btn-ok');
check(await waitFor(()=>h.page.evaluate(p=>getTeam('Alpha').score===p,pts)),'correct answer gives points');
check(await waitFor(async()=>(await a.page.textContent('#bz-score')).includes('1er')),'phone A shows 1st rank');
check(await waitFor(async()=>(await b.page.textContent('#bz-score')).includes('2e')),'phone B shows 2nd rank');
check(await h.page.evaluate(()=>document.getElementById('btn-undo').style.display!=='none'),'undo button visible on host');
await h.page.keyboard.press('Control+z');
check(await waitFor(()=>h.page.evaluate(()=>getTeam('Alpha').score===0&&currentBuzzedTeam==='Alpha'&&!isAnswerRevealed)),'Ctrl+Z restores score and question');
await h.page.evaluate(()=>resolveBuzz(true));
await h.page.evaluate(()=>skipQuestion());
check(await h.page.evaluate(()=>undoSnapshot===null),'undo cleared on next question');

// Pause manuelle (touche T) puis fin du temps -> réponse révélée
await waitFor(()=>h.page.evaluate(()=>qTimer.running));
await h.page.keyboard.press('t');
check(await h.page.evaluate(()=>!qTimer.running&&qTimer.manualPause),'T pauses timer');
await sleep(800);
await h.page.keyboard.press('t');
check(await h.page.evaluate(()=>qTimer.running),'T resumes timer');
check(await waitFor(()=>h.page.evaluate(()=>isAnswerRevealed),8000),'timer expiry reveals the answer in phase 1');
check(await waitFor(async()=>(await a.page.getAttribute('#big-buzzer','class'))==='buzzer-locked'),'phones locked after expiry');

// --- Égalité -> départage
await h.page.evaluate(()=>{getTeam('Alpha').score=5;getTeam('Beta').score=5;updateScoreboard();currentQuestionIndex=999;startPhase2Categories();});
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='tiebreak_intro')),'tie detected: tiebreak intro');
check(await waitFor(()=>m.page.isVisible('#btn-phase-alt')),'master offers random order');
check(await waitFor(async()=>(await a.page.textContent('#status-text')).includes('Égalité')),'phones told about the tiebreak');
await m.page.click('#btn-phase-transition');
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='tiebreak_q')),'tiebreak question shown');
check(await waitFor(async()=>(await b.page.getAttribute('#big-buzzer','class'))==='buzzer-ready'),'tied team can buzz');
await b.page.dispatchEvent('#big-buzzer','mousedown');
check(await waitFor(()=>h.page.evaluate(()=>currentBuzzedTeam==='Beta')),'Beta buzzed in tiebreak');
await m.page.click('#buzz-overlay .btn-ok');
check(await waitFor(()=>h.page.evaluate(()=>isAnswerRevealed&&getTeam('Beta').score===5)),'tiebreak correct: no points awarded');
await h.page.evaluate(()=>skipQuestion());
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='p2_cat'&&phase2Order.indexOf(teams.findIndex(t=>t.name==='Beta'))<phase2Order.indexOf(teams.findIndex(t=>t.name==='Alpha')))),'tiebreak winner Beta chooses before Alpha');

// --- Nombre de questions par thème selon le nombre d'équipes
check(await h.page.evaluate(()=>p2PerTheme===Math.min(5,Math.floor(30/2))),'p2PerTheme computed (2 teams)');

// --- Mode entraînement (autre navigateur)
const pr=await mk('practice');await pr.page.goto(B+'/index.html');await pr.page.click('text=Mode entraînement');
check(await waitFor(()=>pr.page.evaluate(()=>teams.length===4&&practiceMode)),'practice: 4 fictive teams');
check(await pr.page.isVisible('#practice-banner'),'practice banner visible');
await pr.page.evaluate(()=>{applySettings({falseStart:0});goToRules();startPhase1();});
await pr.page.keyboard.press('2');
check(await waitFor(()=>pr.page.evaluate(()=>currentBuzzedTeam===teams[1].name)),'practice: key 2 buzzes team 2');
check(await pr.page.evaluate(()=>localStorage.getItem('qpa_saved_game')===null),'practice: nothing saved');

// --- Plus d'équipes que de thèmes
const r=await pr.page.evaluate(()=>{
  ['E5','E6','E7','E8','E9','E10','E11','E12','E13','E14'].forEach(n=>addTeam(n));
  applySettings({p2max:30});
  teams.forEach((t,i)=>t.score=100-i); // pas d'égalité
  currentBuzzedTeam=null;document.getElementById('buzz-popup').style.display='none';
  phase2Order=[];p2PerTheme=0;tiebreak=null;categoriesDone=[];phase2Turn=0;
  startPhase2Categories();
  const per=p2PerTheme;
  const cats=Object.keys(QUESTIONS.phase2);
  const first=cats.map(c=>p2Questions(c).map(q=>q.q));
  // Toutes les équipes jouent jusqu'à épuisement des thèmes
  cats.forEach((c,i)=>{p2Played.push({cat:c,team:teams[phase2Order[i]].name,questions:p2Questions(c)});categoriesDone.push(c);});
  phase2Turn=cats.length;
  currentScreen='p2_theme_done';
  startPhase2Categories();
  const second=cats.map(c=>p2Questions(c).map(q=>q.q));
  const overlap=cats.some((c,i)=>second[i].some(q=>first[i].includes(q)));
  return {per,teams:teams.length,cats:cats.length,reopened:categoriesDone.length===0&&themesReopened,overlap,screen:currentScreen};
});
check(r.per===2,'14 teams, max 30 -> 2 questions per theme (got '+r.per+')');
check(r.teams>r.cats&&r.reopened,'themes reopened when teams > themes');
check(!r.overlap,'reopened themes use questions not yet asked');
check(r.screen==='p2_cat','phase 2 continues for remaining teams');

console.log('Page errors:',errs.length?errs:'none');console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
