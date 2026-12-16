// Grille de catégories : grille thèmes × valeurs, choix de la case (téléphone, écran, télécommande),
// la main passe à l'équipe qui trouve, clés de question distinctes, fin de manche, éditeur
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5640;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const OUT=path.join(__dirname,'output','shots40');fs.mkdirSync(OUT,{recursive:true});
const BUILD=`(()=>{const QF=window.QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Grille';
  const r=QF.newRound('grid');r.title='La grille';r.settings.first='highest';
  ['Planètes','Étoiles','Missions'].forEach((n,ti)=>{const t=QF.newTheme(n);[2,1].forEach((d,k)=>{const q=QF.newQuestion('grid');q.q=n+' '+d;q.a='R'+ti+d;q.difficulty=d;t.questions.push(q);});r.themes.push(t);});
  quiz.rounds.push(r);const r2=QF.newRound('buzzer');r2.title='Après';const q=QF.newQuestion('buzzer');q.q='x';q.a='y';r2.questions.push(q);quiz.rounds.push(r2);return quiz;})()`;
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async n=>{const ctx=await br.newContext();const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};
const h=await mk('host');await h.page.setViewportSize({width:1280,height:720});await h.page.goto(B+'/index.html');
const info=await h.page.evaluate(async b=>{const QF=QuizFormat;const quiz=eval(b);const z=await QF.writeQuizZip(quiz,new Map());const back=await QF.readQuizZip(z);
  const r=back.quiz.rounds[0];return {bytes:Array.from(z),issues:QF.validateQuiz(back.quiz,()=>true).filter(i=>i.level==='error').map(i=>i.msg),first:r.settings.first,
   col:QF.gridColumn(r.themes[0].questions,r).map(q=>q.difficulty),played:QF.playedCount(r),label:QF.TYPES.grid.label};},BUILD);
check(info.issues.length===0,'grid quiz is valid '+JSON.stringify(info.issues));
check(info.first==='highest','settings.first kept');
check(info.col.join()==='1,2','cells sorted by value (easy first)');
check(info.played===6&&info.label==='Grille de catégories','played count and label');
await h.page.setInputFiles('#quiz-file-input',{name:'g.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(info.bytes)});
await waitFor(()=>h.page.evaluate(()=>!!customGame));await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));const code=await h.page.evaluate(()=>roomCode);
const join=async(l,t,w=390,hh=800)=>{const p=await mk(l);await p.page.setViewportSize({width:w,height:hh});await p.page.goto(`${B}/buzzer.html?code=${code}`);await p.page.fill('#team-input',t);await p.page.click('#btn-connect');await waitFor(()=>p.page.isVisible('#buzzer-screen'));return p};
const c=await join('C','Gamma'),d=await join('D','Delta',320,568);
await h.page.evaluate(()=>{applySettings({timer:0,wheel:0,streak:0,falseStart:0});addPoints('Gamma',5);goToRules();startPhase1();});
await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_intro'));
await h.page.evaluate(()=>beginCustomRound());
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_grid')),'grid screen');
check(await h.page.evaluate(()=>document.querySelectorAll('.grid-theme').length===3&&document.querySelectorAll('button.grid-cell').length===6),'3 themes, 6 cells');
check(await h.page.evaluate(()=>gridControl()==='Gamma'&&/Gamma/.test(document.querySelector('.grid-turn').textContent)),'highest score has the hand (Gamma)');
check(await waitFor(()=>c.page.evaluate(()=>document.querySelectorAll('.grid-phone-cell:not(.used)').length===6)),'Gamma phone shows the grid');
check(await waitFor(()=>d.page.evaluate(()=>/Gamma choisit une case/.test(document.body.innerText))),'Delta phone waits');
await sleep(1500);await h.page.screenshot({path:path.join(OUT,'grid.png')});
await c.page.screenshot({path:path.join(OUT,'phone-grid.png')});
// Gamma choisit Étoiles · 20 (colonne 1, ligne 1) sur son téléphone
await c.page.click('.grid-phone-cell >> nth=4');
check(await c.page.evaluate(()=>/Étoiles · 20/.test(document.getElementById('theme-note').textContent)),'phone: selection shown before validating');
await c.page.click('#btn-theme-validate');
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='p1')),'cell picked from the phone → buzzer question');
const q1=await h.page.evaluate(()=>({i:currentQuestionIndex,q:QUESTIONS.phase1[currentQuestionIndex].q,meta:document.querySelector('.q-meta').textContent,pts:getCurrentQuestionPoints()}));
check(q1.q==='Étoiles 2'&&/Étoiles/.test(q1.meta)&&!/Question \d/.test(q1.meta),'right question, header shows the theme ('+q1.meta.replace(/\s+/g,' ').trim()+')');
// Delta buzze et trouve
await h.page.evaluate(()=>{handleIncomingBuzz('Delta',null);});
await waitFor(()=>h.page.evaluate(()=>currentBuzzedTeam==='Delta'));
await h.page.evaluate(()=>resolveBuzz(true));
check(await h.page.evaluate(p=>getTeam('Delta').score===p,q1.pts),'Delta gets the cell points ('+q1.pts+')');
await h.page.evaluate(()=>skipQuestion());
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_grid')),'back to the grid');
check(await h.page.evaluate(()=>document.querySelectorAll('button.grid-cell').length===5&&document.querySelectorAll('.grid-cell.used').length===1),'cell taken');
check(await h.page.evaluate(()=>gridControl()==='Delta'),'the hand passes to Delta');
check(await waitFor(()=>d.page.evaluate(()=>document.querySelectorAll('.grid-phone-cell:not(.used)').length===5)),'Delta phone now shows the grid (5 left)');
// Écran : clic sur une case ; personne ne trouve → la main reste
await h.page.click('button.grid-cell >> nth=0');
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='p1')),'host click picks a cell');
await h.page.evaluate(()=>revealAnswer());await h.page.evaluate(()=>skipQuestion());
await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_grid'));
check(await h.page.evaluate(()=>gridControl()==='Delta'&&document.querySelectorAll('.grid-cell.used .none').length===1),'nobody found: the hand stays, cell marked —');
check(await h.page.evaluate(()=>new Set(gameStats.questions.map(q=>q.key)).size===gameStats.questions.length&&gameStats.questions.length===2),'each cell has its own question key in the stats');
// Télécommande : main donnée à Gamma, puis case choisie
await h.page.evaluate(()=>handleMasterCommand({action:'gridHand',teamName:'Gamma'}));
check(await h.page.evaluate(()=>gridControl()==='Gamma'),'remote gives the hand');
check(await h.page.evaluate(()=>{const m=gridModel();return m&&m.picking&&m.cols.length===3&&m.control.name==='Gamma';}),'remote grid model');
// Téléphone qui n'a pas la main : refusé
await h.page.evaluate(()=>onGridPickRequest('Delta',{c:2,r:1}));
check(await h.page.evaluate(()=>currentScreen==='c_grid'),'pick from a team without the hand is refused');
for(let k=0;k<4;k++){await h.page.evaluate(()=>{const g=gridModel();let done=false;g.cols.forEach((col,ci)=>col.cells.forEach((c,ri)=>{if(!done&&!c.used){handleMasterCommand({action:'gridPick',c:ci,r:ri});done=true;}}));});
  await waitFor(()=>h.page.evaluate(()=>currentScreen==='p1'));await h.page.evaluate(()=>{revealAnswer();skipQuestion();});await sleep(100);}
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_end')),'all cells played → end of round');
await h.page.evaluate(()=>{nextCustomRound();});
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_intro'&&!gridActive())),'next round starts normally');
// ---------- Éditeur
const e=await mk('editor');await e.page.setViewportSize({width:1300,height:900});await e.page.goto(B+'/editor.html');await e.page.evaluate(()=>localStorage.setItem('qpa_ed_alltypes','1'));
await e.page.evaluate(()=>indexedDB.deleteDatabase('qpa-editor'));await e.page.reload();
await e.page.click('.ed-sidebar >> text=Ajouter une manche');
check(await e.page.isVisible('.type-card[data-type="grid"]'),'type picker offers the grid');
await e.page.click('.type-card[data-type="grid"]');
check(await e.page.isVisible('text=Qui choisit la première case'),'grid settings shown');
await e.page.click('.seg-btn[data-path="settings.first"][data-value="random"]');
check(await e.page.evaluate(()=>state.quiz.rounds[0].settings.first==='random'),'first-pick setting saved');
await e.page.screenshot({path:path.join(OUT,'editor.png')});
check(errs.length===0,'no page errors '+JSON.stringify(errs));
await br.close();server.close();console.log(fail?`\n${fail} FAILED`:'\nALL PASSED');process.exit(fail?1:0);})().catch(e=>{console.error(e);process.exit(1)});
