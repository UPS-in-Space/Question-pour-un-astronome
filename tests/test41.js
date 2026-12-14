// Télécommande remaniée : onglets (Jeu, Équipes, Spéciaux, Paramètres), équipe ajoutée sans téléphone, ±5 / ±10,
// grille (choix de case, main donnée), vies du mode survie, consigne du moment, réponse masquée, fin de manche anticipée.
// Captures téléphone (390×844) et tablette (1024×768).
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5641;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const OUT=path.join(__dirname,'output','shots41');fs.mkdirSync(OUT,{recursive:true});
const BUILD=`(()=>{const QF=window.QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Télécommande';
  const r=QF.newRound('grid');r.title='La grille';r.settings.first='lowest';
  ['Planètes','Étoiles','Missions'].forEach((n,ti)=>{const t=QF.newTheme(n);[1,2].forEach(d=>{const q=QF.newQuestion('grid');q.q=n+' '+d;q.a='Réponse '+n+' '+d;q.difficulty=d;t.questions.push(q);});r.themes.push(t);});
  quiz.rounds.push(r);
  const s=QF.newRound('qcm');s.title='QCM';s.settings.speedBonus=false;
  for(let i=0;i<3;i++){const q=QF.newQuestion('qcm');q.q='QCM '+(i+1);q.choices=[{text:'Bon',correct:true},{text:'Faux',correct:false}];s.questions.push(q);}
  quiz.rounds.push(s);return quiz;})()`;
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,vp)=>{const ctx=await br.newContext({viewport:vp||{width:1280,height:720},hasTouch:!!vp,isMobile:!!vp&&vp.width<500});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return page};
const h=await mk('host');await h.goto(B+'/index.html');
const bytes=await h.evaluate(async b=>Array.from(await QuizFormat.writeQuizZip(eval(b),new Map())),BUILD);
await h.setInputFiles('#quiz-file-input',{name:'t.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});
await waitFor(()=>h.evaluate(()=>!!customGame));await h.click('text=Démarrer');
await waitFor(()=>h.evaluate(()=>peer&&peer.open));
const code=await h.evaluate(()=>roomCode),pin=await h.evaluate(()=>masterPin);
const p=await mk('phone',{width:390,height:800});await p.goto(`${B}/buzzer.html?code=${code}`);await p.fill('#team-input','Alpha');await p.click('#btn-connect');await waitFor(()=>p.isVisible('#buzzer-screen'));
const m=await mk('master',{width:390,height:844});await m.goto(B+'/master.html');await m.fill('#code-input',code);await m.fill('#pin-input',pin);await m.click('text=Connecter');
check(await waitFor(()=>m.isVisible('#master-screen'),40000),'remote joined');
check(await m.evaluate(()=>document.querySelectorAll('.m-tab').length===4&&document.querySelector('.m-tab.current').dataset.tab==='game'),'4 tabs, "Jeu" selected');
{const r=await m.evaluate(()=>{const t=document.getElementById('m-tabs').getBoundingClientRect();return {bottom:t.bottom,h:innerHeight};});check(Math.abs(r.bottom-r.h)<2,'tab bar pinned to the bottom');}
await sleep(500);await m.screenshot({path:path.join(OUT,'phone-lobby.png')});
// Onglet Équipes : ajout d'une équipe sans téléphone
await m.click('#tab-btn-teams');
check(await waitFor(()=>m.evaluate(()=>document.getElementById('score-overlay').style.display==='flex'&&document.body.dataset.tab==='score-overlay')),'"Équipes" tab opens the teams page');
{const r=await m.evaluate(()=>[document.getElementById('score-overlay').getBoundingClientRect().bottom,document.getElementById('m-tabs').getBoundingClientRect().top]);check(r[0]<=r[1]+1,'page stops above the tab bar');}
await m.fill('#add-team-form input[name="name"]','Bêta');await m.click('#add-team-form button[type="submit"]');
check(await waitFor(()=>h.evaluate(()=>!!getTeam('Bêta'))),'team added from the remote');
check(await waitFor(()=>m.evaluate(()=>/Bêta/.test(document.getElementById('score-list').textContent))),'remote lists the new team');
// ±5 dans le détail de l'équipe
await m.click('#score-list .score-row:has-text("Alpha") .score-who');
await m.click('#score-list .score-row:has-text("Alpha") .score-five >> text=+5');
check(await waitFor(()=>h.evaluate(()=>getTeam('Alpha').score===5)),'+5 from the team details');
await m.click('#tab-btn-teams');
check(await waitFor(()=>m.evaluate(()=>document.body.dataset.tab==='game'&&document.getElementById('score-overlay').style.display==='none')),'tapping the current tab goes back to "Jeu"');
// Mode survie et grille
await h.evaluate(()=>{applySettings({timer:0,wheel:0,streak:0,survival:1,survivalLives:3});goToRules();startPhase1();});
await waitFor(()=>h.evaluate(()=>currentScreen==='c_intro'));
await h.evaluate(()=>beginCustomRound());
check(await waitFor(()=>h.evaluate(()=>currentScreen==='c_grid')),'grid on screen');
check(await waitFor(()=>m.isVisible('#grid-card')),'remote: grid card');
check(await m.evaluate(()=>document.querySelectorAll('#grid-board .m-grid-cell:not(.empty)').length===6&&document.querySelectorAll('#grid-board .m-grid-theme').length===3),'3 themes, 6 cells on the remote');
check(await m.evaluate(()=>/Bêta/.test(document.getElementById('grid-title').textContent)),'title names the team with the hand (lowest score: Bêta)');
check(await m.evaluate(()=>!document.getElementById('ctrl-hint').hidden&&/choisit une case/.test(document.getElementById('ctrl-hint').textContent)),'hint: who picks');
check(await m.isHidden('#grid-go'),'no "Jouer" before a cell is selected');
// Main donnée à Alpha
await m.click('#grid-hand-fold summary');await m.click('#grid-hands .chip:has-text("Alpha")');
check(await waitFor(()=>h.evaluate(()=>gridControl()==='Alpha')),'remote gives the hand to Alpha');
await sleep(400);await m.screenshot({path:path.join(OUT,'phone-grid.png')});
await m.click('#grid-board .m-grid-cell >> nth=4');
check(await m.evaluate(()=>!document.getElementById('grid-go').hidden&&/Étoiles · 20/.test(document.getElementById('grid-go').textContent)),'selected cell shown on the "Jouer" button');
await m.click('#grid-go');
check(await waitFor(()=>h.evaluate(()=>currentScreen==='p1'&&QUESTIONS.phase1[currentQuestionIndex].q==='Étoiles 2')),'remote picks the cell → question');
check(await waitFor(()=>m.evaluate(()=>/Étoiles 2/.test(document.getElementById('ui-question').textContent))),'remote shows the question');
check(await waitFor(()=>m.evaluate(()=>/Réponse Étoiles 2/.test(document.querySelector('#answer-card .a-text').textContent))),'remote shows the answer');
// Réponse masquée
await m.click('#answer-eye');
check(await m.evaluate(()=>document.getElementById('answer-card').classList.contains('answer-hidden')&&localStorage.getItem('qpa_answer_hidden')==='1'),'answer can be hidden (kept on this phone)');
check(await m.evaluate(()=>getComputedStyle(document.querySelector('#answer-card .a-text')).filter.includes('blur')),'hidden answer is blurred');
await m.click('#answer-eye');
check(await m.evaluate(()=>!document.getElementById('answer-card').classList.contains('answer-hidden')),'answer shown again');
// Vies : la télécommande en retire une
await m.click('#tab-btn-teams');
await m.click('#score-list .score-row:has-text("Bêta") .score-who');
check(await waitFor(()=>m.isVisible('#score-list .score-row:has-text("Bêta") .score-lives')),'lives row in the team details');
await m.click('#score-list .score-row:has-text("Bêta") .score-lives .minus');
check(await waitFor(()=>h.evaluate(()=>survivalLives('Bêta')===2)),'remote takes a life');
check(await waitFor(()=>m.evaluate(()=>[...document.querySelectorAll('#score-list .score-row')].some(r=>/Bêta/.test(r.textContent)&&r.querySelector('.lives-hearts')&&r.querySelector('.lives-hearts').textContent==='❤❤'))),'remote shows 2 hearts '+await m.evaluate(()=>[...document.querySelectorAll('#score-list .lives-hearts')].map(e=>e.textContent).join('|')));
await sleep(300);await m.screenshot({path:path.join(OUT,'phone-teams.png')});
// Spéciaux : carte survie
await m.click('#tool-specials');
check(await waitFor(()=>m.isVisible('#sp-survival')),'"Spéciaux" tab shows the survival card');
await sleep(300);await m.screenshot({path:path.join(OUT,'phone-specials.png')});
await m.click('#tab-btn-game');
check(await waitFor(()=>m.evaluate(()=>document.body.dataset.tab==='game')),'"Jeu" tab');
// Pause : la télécommande n'affiche plus que « Reprendre », l'écran refuse les commandes de jeu
check(await m.isVisible('#tool-pause')&&await m.evaluate(()=>!!document.querySelector('.m-header #tool-pause')),'pause button in the header');
await m.click('#tool-pause');
check(await waitFor(()=>m.isVisible('#ctrl-paused')),'paused: "Reprendre" card');
check(await m.isHidden('#btn-reveal')&&await m.isHidden('#dock-more-btn'),'paused: reveal and other actions hidden');
await sleep(300);await m.screenshot({path:path.join(OUT,'phone-paused.png')});
await h.evaluate(()=>handleMasterCommand({action:'reveal'}));
check(await h.evaluate(()=>!isAnswerRevealed&&!!pauseState),'host ignores "reveal" during the pause');
await h.evaluate(()=>handleMasterCommand({action:'updateScore',teamName:'Alpha',delta:1}));
check(await h.evaluate(()=>getTeam('Alpha').score===6),'scores still editable during the pause');
await m.click('#btn-resume');
check(await waitFor(()=>h.evaluate(()=>!pauseState)),'"Reprendre la partie" resumes');
check(await waitFor(()=>m.isVisible('#btn-reveal')),'controls back after the pause');
// Téléphone : actions secondaires derrière « Plus »
check(await m.isVisible('#dock-more-btn')&&await m.isHidden('#btn-end-round'),'phone: secondary actions folded behind "Plus"');
check(await m.evaluate(()=>/fin de manche/.test(document.getElementById('dock-more-sum').textContent)),'"Plus" lists what it holds ('+await m.evaluate(()=>document.getElementById('dock-more-sum').textContent)+')');
await m.click('#dock-more-btn');
// Fin de manche anticipée (deux appuis)
check(await waitFor(()=>m.isVisible('#btn-end-round')),'"Terminer la manche" offered');
await m.click('#btn-end-round');
check(await h.evaluate(()=>currentScreen==='p1'),'one tap only arms the button');
await m.click('#btn-end-round');
check(await waitFor(()=>h.evaluate(()=>currentScreen==='c_end')),'second tap ends the round');
check(await waitFor(()=>m.isHidden('#grid-card')),'grid card gone');
// Manche suivante (QCM) : consigne « x / n ont répondu », progression
await h.evaluate(()=>nextCustomRound());await waitFor(()=>h.evaluate(()=>currentScreen==='c_intro'));
await h.evaluate(()=>beginCustomRound());
check(await waitFor(()=>h.evaluate(()=>currentScreen==='sim_q')),'QCM round');
check(await waitFor(()=>m.evaluate(()=>/0 \/ 2/.test(document.getElementById('ctrl-hint').textContent))),'hint: 0 / 2 answered');
check(await waitFor(()=>m.evaluate(()=>/Manche 2 \/ 2/.test(document.getElementById('ui-sub').textContent)&&/1 \/ 3/.test(document.getElementById('ui-sub').textContent))),'progress: round 2 / 2, question 1 / 3 ('+await m.evaluate(()=>document.getElementById('ui-sub').textContent)+')');
await h.evaluate(()=>onSimAnswer('Alpha',{qid:sim.qid,value:0}));
check(await waitFor(()=>m.evaluate(()=>/Réponses closes/.test(document.getElementById('ctrl-hint').textContent))),'hint: answers closed (the only phone answered) '+await m.evaluate(()=>document.getElementById('ctrl-hint').textContent));
await sleep(300);await m.screenshot({path:path.join(OUT,'phone-question.png')});
// Tablette : commandes à droite
await m.setViewportSize({width:1024,height:768});await sleep(400);
{const r=await m.evaluate(()=>{const c=document.querySelector('.content-area').getBoundingClientRect(),d=document.querySelector('.control-area').getBoundingClientRect();return {cr:c.right,dl:d.left,dt:d.top,ct:c.top};});
 check(r.dl>=r.cr-1&&Math.abs(r.dt-r.ct)<2,'tablet: controls on the right of the content');}
await m.screenshot({path:path.join(OUT,'tablet-question.png')});
await m.click('#tab-btn-teams');await sleep(300);await m.screenshot({path:path.join(OUT,'tablet-teams.png')});
await m.click('#tab-btn-settings');
check(await waitFor(()=>m.evaluate(()=>document.getElementById('settings-overlay').style.display==='flex'&&document.getElementById('score-overlay').style.display==='none')),'one page at a time');
await sleep(300);await m.screenshot({path:path.join(OUT,'tablet-settings.png')});
check(errs.length===0,'no page errors '+JSON.stringify(errs));
await br.close();server.close();console.log(fail?`\n${fail} FAILED`:'\nALL PASSED');process.exit(fail?1:0);})().catch(e=>{console.error(e);process.exit(1)});
