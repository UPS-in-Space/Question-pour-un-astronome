// Nouveautés : paramètres, sons, bonus, jokers, pause, réactions, récap, stats, export, annulation et reprise des questions simultanées
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5594;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
fs.mkdirSync('shots10',{recursive:true});

const BUILD=`(async()=>{
  const QF=window.QuizFormat;
  const c=document.createElement('canvas');c.width=400;c.height=300;const g=c.getContext('2d');
  g.fillStyle='#123';g.fillRect(0,0,400,300);g.fillStyle='#fd3';g.beginPath();g.arc(300,220,20,0,7);g.fill();
  const png=await new Promise(r=>c.toBlob(r,'image/png'));
  const quiz=QF.newQuiz();quiz.meta.title='Quiz Nouveautés';
  const add=(type,title,fill)=>{const r=QF.newRound(type);r.title=title;fill(r);quiz.rounds.push(r);return r;};
  add('qcm','Manche QCM',r=>{r.settings.order='fixed';const q=QF.newQuestion('qcm');q.q='Planète rouge ?';q.choices=[{text:'Vénus',correct:false},{text:'Mars',correct:true},{text:'Jupiter',correct:false},{text:'Saturne',correct:false}];r.questions.push(q);
    const q2=QF.newQuestion('qcm');q2.q='Plus grosse planète ?';q2.choices=[{text:'Jupiter',correct:true},{text:'Mars',correct:false},{text:'Terre',correct:false},{text:'',correct:false}];r.questions.push(q2);});
  add('image','Manche Grille',r=>{const q=QF.newQuestion('image');q.q='Où est le Soleil ?';q.img='images/ciel.png';q.grid={rows:2,cols:2,cells:[3]};r.questions.push(q);});
  return {quiz,png};
})()`;

(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,ctx)=>{ctx=ctx||await br.newContext();const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};

// ================= Partie de base =================
const h=await mk('host');await h.page.setViewportSize({width:1280,height:720});await h.page.goto(B+'/index.html');await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));const code=await h.page.evaluate(()=>roomCode);const pin=await h.page.evaluate(()=>masterPin);
const join=async(l,t,avatar)=>{const p=await mk(l);await p.page.goto(`${B}/buzzer.html?code=${code}`);
  if(avatar) await p.page.click(`.avatar-btn:has-text("${avatar}")`);
  await p.page.fill('#team-input',t);await p.page.click('#btn-connect');await waitFor(()=>p.page.isVisible('#buzzer-screen'));return p};
const a=await join('A','Alpha','🛸'),b=await join('B','Beta');
check(await h.page.evaluate(()=>getTeam('Alpha').emoji==='🛸'),'avatar chosen on phone is used');
check(await waitFor(async()=>(await a.page.textContent('#my-team-name')).includes('🛸')),'phone shows its avatar');
check(await h.page.isVisible('.wifi-tip'),'Wi-Fi tip on team setup');
const m=await mk('master');await m.page.goto(B+'/master.html');await m.page.fill('#code-input',code);await m.page.fill('#pin-input',pin);await m.page.click('text=Connecter');
check(await waitFor(()=>m.page.isVisible('#master-screen')),'master connected');

// --- Paramètres de l'écran
await h.page.click('#btn-settings-toggle');
check(await h.page.isVisible('#settings-popup .settings-sheet'),'settings window opens');
check(await h.page.evaluate(()=>document.querySelectorAll('#settings-body .set-section').length>=4),'settings grouped in sections');
await h.page.screenshot({path:'shots10/settings.png'});
await h.page.click('#settings-body [data-key=sound] .switch');
check(await h.page.evaluate(()=>settingsValues.sound===0&&!Sfx.isEnabled()),'sound effects can be switched off');
check(await waitFor(()=>h.page.evaluate(()=>document.querySelector('#settings-body [data-key=volume]').classList.contains('dim'))),'volume dimmed when sound is off');
check(await h.page.evaluate(()=>JSON.parse(localStorage.getItem('qpa_prefs')).sound===0),'sound preference remembered');
// Mode stand : il faut confirmer
await h.page.click('#settings-body [data-key=stand] .switch');
check(await h.page.evaluate(()=>settingsValues.stand===0&&!!document.querySelector('#settings-body [data-key=stand] .arming')),'stand mode needs a second tap (armed, not applied)');
await sleep(4300);
check(await h.page.evaluate(()=>settingsValues.stand===0&&!document.querySelector('#settings-body [data-key=stand] .arming')),'arming expires after 4 s');
await h.page.click('#settings-body [data-key=jokerSecond] .step-btn >> nth=1');
await h.page.click('#settings-body [data-key=jokerFifty] .step-btn >> nth=1');
check(await h.page.evaluate(()=>settingsValues.jokerSecond===1&&settingsValues.jokerFifty===1),'jokers enabled one by one');
await h.page.click('#settings-body [data-key=sound] .switch');
await h.page.keyboard.press('Escape');
check(await h.page.evaluate(()=>!isSettingsOpen()),'Escape closes settings');

// Verrou après le lancement
await h.page.evaluate(()=>{applySettings({timer:0});goToRules();toggleSettings(true);});
check(await h.page.evaluate(()=>{const s=document.querySelector('#settings-body .set-section[data-section=game]');return s.classList.contains('locked')&&[...s.querySelectorAll('button:not(.set-info)')].every(b=>b.disabled)}),'question counts locked once the game started');
const p1Before=await h.page.evaluate(()=>readSettings().p1);
await m.page.evaluate(()=>client.send({type:'master_cmd',action:'updateSettings',p1:3}));
await sleep(500);
check(await h.page.evaluate(p=>readSettings().p1===p,p1Before),'master cannot change locked settings');
await h.page.evaluate(()=>{toggleSettings(false);startPhase1();});

// --- Bonus ×2
await waitFor(()=>h.page.evaluate(()=>currentScreen==='p1'&&isQuestionActive));
const basePts=await h.page.evaluate(()=>QUESTIONS.phase1[0].pts);
await m.page.click('#tool-specials');
check(await waitFor(()=>m.page.isVisible('#sp-bonus-btn')),'remote: specials panel with bonus');
await m.page.click('#sp-bonus-btn');
check(await waitFor(()=>h.page.evaluate(()=>isBonusQuestion())),'bonus toggled from master');
check(await h.page.evaluate(p=>getCurrentQuestionPoints()===2*p&&document.querySelector('.pts-badge').textContent.includes('×2'),basePts),'bonus doubles points and shows badge');
check(await waitFor(()=>m.page.evaluate(()=>document.getElementById('tool-specials').classList.contains('active')&&/×2/.test(document.getElementById('specials-strip').textContent))),'master shows bonus active');
// Double appui (commande « on: true » renvoyée) : le bonus reste actif
await m.page.evaluate(()=>sendCmd('bonus',null,{on:true}));await sleep(300);
check(await h.page.evaluate(()=>isBonusQuestion()),'repeated bonus command does not toggle it off');
await m.page.evaluate(()=>closeOverlay('specials-overlay'));

// --- Joker deuxième chance
await a.page.dispatchEvent('#big-buzzer','mousedown');
await waitFor(()=>h.page.evaluate(()=>currentBuzzedTeam==='Alpha'));
await m.page.click('#buzz-overlay .btn-ko');
check(await waitFor(()=>a.page.isVisible('#btn-joker-second')),'second-chance joker offered to the team that missed');
check(!(await b.page.isVisible('#btn-joker-second')),'other team has no joker button');
await a.page.click('#btn-joker-second');
check(await waitFor(()=>h.page.evaluate(()=>!getTeam('Alpha').blocked&&jokerLeft(getTeam('Alpha'),'second')===0)),'second chance unblocks the team (once)');
check(await waitFor(async()=>(await a.page.getAttribute('#big-buzzer','class'))==='buzzer-ready'),'phone buzzer ready again');
await a.page.dispatchEvent('#big-buzzer','mousedown');
await waitFor(()=>h.page.evaluate(()=>currentBuzzedTeam==='Alpha'));
await m.page.click('#buzz-overlay .btn-ok');
check(await waitFor(()=>h.page.evaluate(p=>getTeam('Alpha').score===2*p,basePts)),'bonus points given');

// --- Pause
await m.page.click('#tool-pause');
check(await waitFor(()=>h.page.isVisible('#pause-overlay .pz-ranking')),'pause screen with ranking');
check(await waitFor(async()=>(await b.page.textContent('#status-text')).includes('Pause')),'phones show pause');
check(await waitFor(()=>m.page.isVisible('#ctrl-paused')&&m.page.isVisible('#btn-resume')),'master shows the pause card with "Reprendre"');
await h.page.screenshot({path:'shots10/pause.png'});
await h.page.keyboard.press('KeyE');
check(await waitFor(()=>h.page.evaluate(()=>!pauseState&&document.getElementById('pause-overlay').style.display==='none')),'E resumes the game');

// --- Réactions
check(await waitFor(()=>a.page.isVisible('#react-bar')),'reaction bar on phone');
// Réactions repliées derrière un bouton : il déplie toutes les réactions
check(await a.page.evaluate(()=>document.querySelector('.react-panel').hidden),'reactions folded by default');
await a.page.click('#react-bar .react-toggle');
check(await waitFor(()=>a.page.isVisible('.react-panel')),'toggle opens every reaction');
check(await a.page.evaluate(()=>document.querySelectorAll('.react-panel .react-btn').length===REACTION_EMOJIS.length&&document.querySelectorAll('.react-quick .react-btn').length===REACTION_QUICK),'panel lists the favourites first, then the others');
await a.page.click('.react-quick .react-btn >> nth=1');
check(await waitFor(()=>h.page.evaluate(()=>!!document.querySelector('#reactions-layer .reaction'))),'reaction floats on host screen');
check(await a.page.isVisible('.react-panel'),'panel stays open to send several');
await sleep(600);
await a.page.screenshot({path:require('path').join(__dirname,'output','reactions-panel.png')});
await a.page.click('.react-panel .react-btn:has-text("🚀")');
check(await waitFor(()=>h.page.evaluate(()=>[...document.querySelectorAll('#reactions-layer .reaction')].some(r=>r.textContent.includes('🚀')))),'extra emoji shows on the screen');
await a.page.mouse.click(200,100);
check(await waitFor(()=>a.page.evaluate(()=>document.querySelector('.react-panel').hidden)),'tapping elsewhere closes the panel');
await h.page.evaluate(()=>applySettings({reactionDelay:0}));
check(await waitFor(()=>a.page.evaluate(()=>features.reactionDelay===0)),'phone gets the reaction delay');
await h.page.evaluate(()=>{window.__added=0;new MutationObserver(l=>l.forEach(m=>{window.__added+=m.addedNodes.length;})).observe(document.getElementById('reactions-layer'),{childList:true});});
const n0=await h.page.evaluate(()=>window.__added);
await sleep(400);
await a.page.click('#react-bar .react-toggle');
for(let i=0;i<3;i++){await a.page.click('.react-quick .react-btn >> nth=0');await sleep(220);}
check(await waitFor(()=>h.page.evaluate(n=>window.__added>=n+3,n0)),'no delay: quick reactions all shown');
await h.page.evaluate(()=>applySettings({reactionDelay:5000}));await waitFor(()=>a.page.evaluate(()=>features.reactionDelay===5000));await sleep(5200);
const n1=await h.page.evaluate(()=>window.__added);
for(let i=0;i<3;i++){await a.page.click('.react-quick .react-btn >> nth=0');await sleep(220);}
await sleep(500);
check(await h.page.evaluate(n=>window.__added===n+1,n1),'5 s delay: one reaction only');
await a.page.mouse.click(200,100);
await h.page.evaluate(()=>applySettings({reactionDelay:500}));

// --- Question suivante (stats), puis podium
await h.page.evaluate(()=>skipQuestion());
await waitFor(()=>h.page.evaluate(()=>isQuestionActive));
check(await h.page.evaluate(()=>!isBonusQuestion()),'bonus only for one question');
await b.page.dispatchEvent('#big-buzzer','mousedown');
await waitFor(()=>h.page.evaluate(()=>currentBuzzedTeam==='Beta'));
await h.page.evaluate(()=>resolveBuzz(false));
await h.page.evaluate(()=>revealAnswer());
await h.page.evaluate(()=>showPodium());
check(await waitFor(()=>a.page.isVisible('#recap .recap-item')),'personal recap on phone at the end');
check(await a.page.evaluate(()=>document.querySelectorAll('#recap .recap-item.ok').length===1),'recap marks the right answer');
check(await waitFor(()=>b.page.evaluate(()=>document.querySelectorAll('#recap .recap-item.ko').length===1)),'recap marks the wrong answer');
await h.page.click('text=Statistiques');
check(await waitFor(()=>h.page.isVisible('.stats-grid')),'stats screen');
check(await h.page.evaluate(()=>document.querySelector('.stats-grid').textContent.includes('Réflexes')),'stats show reaction times');
await h.page.screenshot({path:'shots10/stats.png'});
const exported=await h.page.evaluate(()=>{let out='';const old=window.downloadText;window.downloadText=c=>{out=c};exportResults();window.downloadText=old;return out;});
check(exported.includes('RÉSULTATS PAR ÉQUIPE')&&exported.includes('✓ Q1'),'export contains per-team answers');
await h.page.click('text=Retour au podium');
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='podium')),'back to podium');
await h.ctx.close();await a.ctx.close();await b.ctx.close();await m.ctx.close();

// ================= Quiz personnalisé : QCM, 50/50, annulation, reprise =================
const h2=await mk('host2');await h2.page.goto(B+'/index.html');
const bytes=await h2.page.evaluate(async b=>{const {quiz,png}=await eval(b);const z=await QuizFormat.writeQuizZip(quiz,new Map([['images/ciel.png',png]]));return Array.from(z);},BUILD);
await h2.page.setInputFiles('#quiz-file-input',{name:'n.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});
await waitFor(()=>h2.page.evaluate(()=>!!customGame));
await h2.page.click('text=Démarrer');
await waitFor(()=>h2.page.evaluate(()=>peer&&peer.open));const code2=await h2.page.evaluate(()=>roomCode);
const join2=async(l,t)=>{const p=await mk(l);await p.page.goto(`${B}/buzzer.html?code=${code2}`);await p.page.fill('#team-input',t);await p.page.click('#btn-connect');await waitFor(()=>p.page.isVisible('#buzzer-screen'));return p};
const c=await join2('C','Gamma'),d=await join2('D','Delta');
await h2.page.evaluate(()=>{applySettings({jokers:1});goToRules();startPhase1();});
await waitFor(()=>h2.page.evaluate(()=>currentScreen==='c_intro'));
await h2.page.evaluate(()=>beginCustomRound());
check(await h2.page.evaluate(()=>{const p=tiebreakPool();return p.length>0}),'tiebreak falls back to base questions when the quiz has none');
check(await waitFor(()=>c.page.isVisible('#ask-body .joker-btn')),'50/50 joker offered on QCM');
await c.page.click('#ask-body .joker-btn');
check(await waitFor(()=>c.page.evaluate(()=>document.querySelectorAll('#ask-body .ask-choice').length===2)),'50/50 leaves two choices');
check(await c.page.evaluate(()=>[...document.querySelectorAll('#ask-body .ask-choice')].some(b=>b.textContent.includes('Mars'))),'right answer kept by 50/50');
check(await d.page.evaluate(()=>document.querySelectorAll('#ask-body .ask-choice').length===4),'other team still has four choices');
await c.page.click('#ask-body .ask-choice:has-text("Mars")');
await d.page.click('#ask-body .ask-choice:has-text("Vénus")');
await waitFor(()=>h2.page.evaluate(()=>sim.closed));
await h2.page.evaluate(()=>revealSim());
const gScore=await h2.page.evaluate(()=>getTeam('Gamma').score);
check(gScore>0,'correct answer scored');
// Annuler la révélation
check(await h2.page.evaluate(()=>!!undoSnapshot),'undo available after revealing a simultaneous question');
await h2.page.evaluate(()=>undoLast());
check(await waitFor(()=>h2.page.evaluate(()=>getTeam('Gamma').score===0&&sim&&!sim.results&&Object.keys(sim.answers).length===2&&!isAnswerRevealed)),'undo restores scores and keeps answers');
check(await waitFor(()=>c.page.evaluate(()=>document.querySelector('#ask-body').classList.contains('ask-done')&&!document.querySelector('#ask-body').classList.contains('ask-result'))),'phone back to "answer sent"');
await h2.page.evaluate(()=>revealSim());
check(await h2.page.evaluate(g=>getTeam('Gamma').score===g,gScore),'reveal again gives the same points');
// Question 2 : une réponse, puis rechargement de l'écran
await h2.page.evaluate(()=>skipQuestion());
await waitFor(()=>c.page.isVisible('#ask-body .ask-choice'));
await c.page.click('#ask-body .ask-choice:has-text("Jupiter")');
await waitFor(()=>h2.page.evaluate(()=>!!sim.answers.Gamma));
await sleep(300);
await h2.page.reload();
check(await waitFor(()=>h2.page.isVisible('text=Reprendre la partie')),'resume offered after reload');
await waitFor(()=>h2.page.evaluate(()=>!!customGame));
await h2.page.click('text=Reprendre la partie');
check(await waitFor(()=>h2.page.evaluate(()=>currentScreen==='sim_q'&&sim&&!!sim.answers.Gamma&&!sim.closed)),'simultaneous question resumed with its answers');
check(await h2.page.evaluate(()=>qTimer.total>0&&timerRemainingMs()<qTimer.total*1000),'timer resumed where it was');
check(await waitFor(()=>c.page.evaluate(()=>document.querySelector('#ask-body').classList.contains('ask-done')),20000),'answered phone stays on "answer sent" after host reload');
await h2.page.evaluate(()=>closeSimAnswers());
await h2.page.evaluate(()=>revealSim());
// Grille avec image allégée
await h2.page.evaluate(()=>skipQuestion());
await waitFor(()=>h2.page.evaluate(()=>currentScreen==='c_end'));
await h2.page.evaluate(()=>nextCustomRound());
await h2.page.evaluate(()=>beginCustomRound());
check(await waitFor(()=>c.page.isVisible('#ask-body .ask-grid-board img')),'grid question shows the light image on the phone');
const sent=await h2.page.evaluate(()=>{const k=sim.qid+'|'+sim.phoneImgKey;return connections.Gamma._imgs&&connections.Gamma._imgs.has(k)});
check(sent,'image marked as sent for this phone');
const imgAgain=await h2.page.evaluate(()=>{const m=simMessageFor('Gamma');return !!m.img||!m.imgRef});
check(!imgAgain,'image not sent twice to the same phone');
await c.page.click('#ask-body .ask-cell >> nth=3');await c.page.click('#ask-body .btn-primary');
check(await waitFor(()=>h2.page.evaluate(()=>sim.answers.Gamma&&sim.answers.Gamma.value===3)),'grid answer on image received');
await c.page.screenshot({path:'shots10/phone-grid.png'});

console.log('Page errors:',errs.length?errs:'none');
console.log(fail?fail+' FAILURE(S)':'ALL PASSED');
await br.close();server.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(2)});
