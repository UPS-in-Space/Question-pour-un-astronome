// Quiz personnalisé : chargement d'un .zip, chaque type de manche, réponses sur téléphone, aperçu depuis l'éditeur
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5595;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const SHOTS=path.join(__dirname,'output','shots9');fs.mkdirSync(SHOTS,{recursive:true});

// Construit le quiz de test dans la page (QuizFormat) ; renvoie { quiz, png }
const BUILD=`(async()=>{
  const QF=window.QuizFormat;
  const c=document.createElement('canvas');c.width=400;c.height=300;const g=c.getContext('2d');
  g.fillStyle='#123';g.fillRect(0,0,400,300);g.fillStyle='#fd3';g.beginPath();g.arc(200,150,20,0,7);g.fill();
  const png=await new Promise(r=>c.toBlob(r,'image/png'));
  const quiz=QF.newQuiz();quiz.meta.title='Quiz Test';quiz.meta.author='Club';
  const add=(type,title,fill)=>{const r=QF.newRound(type);r.title=title;fill(r);quiz.rounds.push(r);return r;};
  add('buzzer','Manche Buzz',r=>{['Q1 buzz ?','Q2 buzz ?'].forEach((t,i)=>{const q=QF.newQuestion('buzzer');q.q=t;q.a='R'+i;q.difficulty=2;r.questions.push(q);});});
  add('qcm','Manche QCM',r=>{const q=QF.newQuestion('qcm');q.q='Planète rouge ?';q.choices=[{text:'Vénus',correct:false},{text:'Mars',correct:true},{text:'Jupiter',correct:false},{text:'',correct:false}];q.difficulty=3;r.questions.push(q);});
  add('truefalse','Manche VF',r=>{const q=QF.newQuestion('truefalse');q.q='Le Soleil est une étoile.';q.answer=true;r.questions.push(q);});
  add('estimate','Manche Estimation',r=>{const q=QF.newQuestion('estimate');q.q='Distance Terre-Soleil ?';q.value=150;q.unit='Mkm';q.difficulty=2;r.questions.push(q);});
  add('image','Manche Grille',r=>{const q=QF.newQuestion('image');q.q='Où est le Soleil ?';q.img='images/ciel.png';q.grid={rows:2,cols:2,cells:[3]};r.questions.push(q);});
  add('image','Manche Épingle',r=>{const q=QF.newQuestion('image');q.q='Pointez le Soleil';q.img='images/ciel.png';q.variant='pin';q.pin={x:0.5,y:0.5,radius:0.06,outer:0.2,aspect:0.75,quality:'tiny'};q.scoring={mode:'gradient'};q.points=4;r.questions.push(q);});
  add('progressive','Manche Texte',r=>{const q=QF.newQuestion('progressive');q.q='Je suis <la> planète';q.a='Terre';r.questions.push(q);});
  add('carte','Manche Carte',r=>{const t=QF.newTheme('Lune');const q=QF.newQuestion('carte');q.q='Satellite ?';q.a='Lune';t.questions.push(q);r.themes.push(t);r.settings.steal=false;});
  return {quiz,png};
})()`;

(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,ctx)=>{ctx=ctx||await br.newContext();const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};

// ---------- 1. Chargement du .zip sur l'écran de jeu
const h=await mk('host');await h.page.goto(B+'/index.html');
check(await h.page.isVisible('text=Ouvrir des quiz (.zip)'),'home offers custom quiz button');
const bytes=await h.page.evaluate(async b=>{const {quiz,png}=await eval(b);window.__testQuiz=quiz;const z=await QuizFormat.writeQuizZip(quiz,new Map([['images/ciel.png',png]]));return Array.from(z);},BUILD);
await h.page.setInputFiles('#quiz-file-input',{name:'test.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});
check(await waitFor(()=>h.page.isVisible('.custom-quiz-box >> text=Quiz Test')),'custom quiz loaded on home');
await h.page.screenshot({path:SHOTS+'/1-home.png'});

// Rechargement : le quiz est retrouvé
await h.page.reload();
check(await waitFor(()=>h.page.isVisible('.custom-quiz-box >> text=Quiz Test')),'custom quiz restored after reload');

await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));const code=await h.page.evaluate(()=>roomCode);const pin=await h.page.evaluate(()=>masterPin);
const join=async(l,t)=>{const p=await mk(l);await p.page.goto(`${B}/buzzer.html?code=${code}`);await p.page.fill('#team-input',t);await p.page.click('#btn-connect');await waitFor(()=>p.page.isVisible('#buzzer-screen'));return p};
const a=await join('A','Alpha'),b=await join('B','Beta');
const m=await mk('master');await m.page.goto(B+'/master.html');await m.page.fill('#code-input',code);await m.page.fill('#pin-input',pin);await m.page.click('text=Connecter');await waitFor(()=>m.page.isVisible('#master-screen'));

await h.page.evaluate(()=>goToRules());
check(await h.page.isVisible('h1 >> text=Quiz Test'),'custom rules screen');
check(await h.page.locator('.rule-card').count()===8,'one rule card per round');
await h.page.screenshot({path:SHOTS+'/2-rules.png'});

// ---------- 2. Manche buzzer
await h.page.evaluate(()=>startPhase1());
check(await h.page.evaluate(()=>currentScreen==='c_intro'),'round intro screen');
await h.page.evaluate(()=>beginCustomRound());
check(await h.page.evaluate(()=>currentPhase==='p1'&&QUESTIONS.phase1.length===2),'buzzer round uses phase 1 mechanics');
check(await h.page.isVisible('text=Manche Buzz'),'round title shown');
check(await waitFor(()=>a.page.evaluate(()=>document.getElementById('big-buzzer').classList.contains('buzzer-ready'))),'phones unlocked');
await a.page.dispatchEvent('#big-buzzer','mousedown');
check(await waitFor(()=>h.page.evaluate(()=>currentBuzzedTeam==='Alpha')),'Alpha buzzed');
await h.page.evaluate(()=>resolveBuzz(true));
check(await h.page.evaluate(()=>getTeam('Alpha').score===20),'Alpha +20 (difficulty 2)');
await h.page.evaluate(()=>{goToNextQuestion();revealAnswer();goToNextQuestion();});
check(await h.page.evaluate(()=>currentScreen==='c_end'),'buzzer round ends on round-end screen');
check(await waitFor(()=>m.page.evaluate(()=>/Manche suivante/.test(document.body.innerText))),'master offers next round');

// ---------- 3. QCM
await h.page.evaluate(()=>{nextCustomRound();beginCustomRound();});
check(await h.page.evaluate(()=>currentScreen==='sim_q'&&sim&&sim.type==='qcm'),'qcm question on screen');
check(await waitFor(()=>a.page.isVisible('#ask-screen .ask-choice >> text=Mars')),'phone shows qcm choices');
check(await a.page.locator('.ask-choice').count()===3,'empty choice hidden');
check(await waitFor(()=>m.page.evaluate(()=>document.getElementById('ui-phase').innerText.includes('Manche QCM'))),'master shows round name');
await a.page.screenshot({path:SHOTS+'/3-phone-qcm.png'});
await a.page.click('.ask-choice >> text=Mars');
check(await waitFor(()=>a.page.isVisible('text=Réponse envoyée')),'phone A: answer sent');
check(await waitFor(()=>h.page.evaluate(()=>sim.answers.Alpha&&!sim.closed)),'host got Alpha answer, still open');
await b.page.click('.ask-choice >> text=Vénus');
check(await waitFor(()=>h.page.evaluate(()=>sim.closed)),'closed when every team answered');
await h.page.evaluate(()=>revealSim());
const qcmPts=await h.page.evaluate(()=>sim.results.Alpha.points);
check(qcmPts>=20&&qcmPts<=30,'Alpha gets speed-weighted points: '+qcmPts);
check(await h.page.evaluate(()=>sim.results.Beta.points===0),'Beta 0');
check(await waitFor(()=>a.page.isVisible('.ask-result.good')),'phone A shows success');
check(await waitFor(()=>b.page.isVisible('.ask-result.bad')),'phone B shows failure');
await h.page.screenshot({path:SHOTS+'/4-qcm-reveal.png'});
check(await waitFor(()=>m.page.evaluate(()=>!document.getElementById('btn-skip').disabled)),'master can skip after reveal');
await h.page.evaluate(()=>goToNextQuestion());
check(await h.page.evaluate(()=>currentScreen==='c_end'),'qcm round end');

// ---------- 4. Vrai / faux (une équipe ne répond pas, fin du temps)
await h.page.evaluate(()=>{nextCustomRound();beginCustomRound();});
await waitFor(()=>a.page.isVisible('.ask-tf'));
await a.page.click('.ask-choice >> text=Vrai');
await waitFor(()=>h.page.evaluate(()=>!!sim.answers.Alpha));
await h.page.evaluate(()=>onTimerExpired());
check(await waitFor(()=>b.page.isVisible('text=Temps écoulé')),'phone B: time is up');
await h.page.evaluate(()=>revealSim());
check(await h.page.evaluate(()=>sim.results.Alpha.points>0&&!sim.results.Beta),'true/false scored');
await h.page.evaluate(()=>goToNextQuestion());

// ---------- 5. Estimation
await h.page.evaluate(()=>{nextCustomRound();beginCustomRound();});
await waitFor(()=>a.page.isVisible('.ask-estimate'));
check(await a.page.isVisible('.ask-unit >> text=Mkm'),'unit shown on phone');
await a.page.fill('.ask-estimate input','140');await a.page.click('#ask-body >> text=Valider');
await b.page.fill('.ask-estimate input','2,5e2');
check(await b.page.isDisabled('#ask-body >> text=Valider')===false,'scientific notation accepted');
await b.page.fill('.ask-estimate input','200');await b.page.click('#ask-body >> text=Valider');
await waitFor(()=>h.page.evaluate(()=>sim.closed));
await h.page.evaluate(()=>revealSim());
check(await h.page.evaluate(()=>sim.results.Alpha.points===20&&sim.results.Beta.points===0),'closest estimate wins');
check(await h.page.isVisible('.sim-ranking li.win'),'ranking shown on host');
await h.page.screenshot({path:SHOTS+'/5-estimate.png'});
await h.page.evaluate(()=>goToNextQuestion());

// ---------- 6. Image, grille
await h.page.evaluate(()=>{nextCustomRound();beginCustomRound();});
await waitFor(()=>a.page.isVisible('.ask-grid'));
check(await a.page.locator('.ask-cell').count()===4,'grid 2x2 on phone');
await a.page.click('.ask-cell >> text=B2');await a.page.click('#ask-body >> text=Valider');
await b.page.click('.ask-cell >> text=A1');await b.page.click('#ask-body >> text=Valider');
await waitFor(()=>h.page.evaluate(()=>sim.closed));
await h.page.evaluate(()=>revealSim());
check(await h.page.evaluate(()=>sim.results.Alpha.correct&&!sim.results.Beta.correct),'grid scored');
check(await h.page.isVisible('.grid-overlay .cell.on'),'right cell highlighted on host');
await h.page.screenshot({path:SHOTS+'/6-grid.png'});
await h.page.evaluate(()=>goToNextQuestion());

// ---------- 7. Image, épingle avec dégradé
await h.page.evaluate(()=>{nextCustomRound();beginCustomRound();});
check(await waitFor(()=>a.page.isVisible('.ask-pin-board img')),'phone receives light image');
check(await a.page.evaluate(()=>document.querySelector('.ask-pin-board img').src.startsWith('data:image/')),'phone image is a data URL');
await a.page.waitForFunction(()=>document.querySelector('.ask-pin-board img').complete);
const box=await a.page.locator('.ask-pin-board img').boundingBox();
await a.page.mouse.click(box.x+box.width*0.5,box.y+box.height*0.5);
await a.page.screenshot({path:SHOTS+'/7-phone-pin.png'});
await a.page.click('#ask-body >> text=Valider');
await b.page.waitForFunction(()=>document.querySelector('.ask-pin-board img')&&document.querySelector('.ask-pin-board img').complete);
await b.page.click('.ask-zooms >> text=×2');
check(await b.page.evaluate(()=>document.querySelector('.ask-pin-board').style.width==='200%'),'zoom x2 on phone');
// Zoom ×2 : la cible est recentrée dans la zone qui défile avant de toucher
await b.page.waitForFunction(()=>{const sc=document.querySelector('.ask-pin-scroll'),im=document.querySelector('.ask-pin-board img');return im.offsetWidth>sc.clientWidth*1.5&&sc.scrollHeight>=im.offsetHeight;});
// Le téléphone recentre la vue à l'image suivante après un zoom : on attend qu'il ait fini avant de faire défiler
await b.page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
await b.page.evaluate(()=>{const sc=document.querySelector('.ask-pin-scroll'),im=document.querySelector('.ask-pin-board img');sc.scrollLeft=im.offsetWidth*0.6-sc.clientWidth/2;sc.scrollTop=im.offsetHeight*0.5-sc.clientHeight/2;});
const box2=await b.page.locator('.ask-pin-board img').boundingBox();
await b.page.mouse.click(box2.x+box2.width*0.6,box2.y+box2.height*0.5);// 0.1 de distance : dans le dégradé
await b.page.click('#ask-body >> text=Valider');
await waitFor(()=>h.page.evaluate(()=>sim.closed));
await h.page.evaluate(()=>revealSim());
const pinRes=await h.page.evaluate(()=>({a:sim.results.Alpha.points,b:sim.results.Beta.points}));
check(pinRes.a===4,'pin centre gets full points: '+pinRes.a);
check(pinRes.b>0&&pinRes.b<4,'pin in gradient gets partial points: '+pinRes.b);
check(await h.page.isVisible('.pin-outer')&&await h.page.locator('.team-pin').count()===2,'host shows gradient circle and team pins');
await h.page.screenshot({path:SHOTS+'/8-pin.png'});
await h.page.evaluate(()=>goToNextQuestion());

// ---------- 8. Texte progressif
await h.page.evaluate(()=>{nextCustomRound();beginCustomRound();});
check(await h.page.evaluate(()=>currentScreen==='p3_q'&&document.querySelectorAll('.p3-letter').length>5),'progressive round');
check(await h.page.evaluate(()=>!document.querySelector('.p3-word la')&&[...document.querySelectorAll('.p3-letter')].some(s=>s.textContent==='<')),'progressive text escaped');
await h.page.evaluate(()=>{currentQuestionIndex=99;renderPhase3Question();});
check(await h.page.evaluate(()=>currentScreen==='c_end'),'progressive round end');

// ---------- 9. À la carte, puis fin du jeu
await h.page.evaluate(()=>{nextCustomRound();beginCustomRound();});
check(await h.page.evaluate(()=>['p2_cat','tiebreak_intro'].includes(currentScreen)),'carte round starts: '+await h.page.evaluate(()=>currentScreen));
check(await h.page.evaluate(()=>customStealAllowed()===false),'steal disabled in this round');
check(await h.page.evaluate(()=>JSON.parse(localStorage.getItem('qpa_saved_game')).custom.roundIndex===7),'custom progress saved');
await h.page.evaluate(()=>{phase2Turn=99;startPhase2Categories();});
check(await h.page.evaluate(()=>currentScreen==='c_end'),'carte round end');
const exp=await h.page.evaluate(()=>customExportText());
check(exp.includes('Manche QCM')&&exp.includes('Mars')&&exp.includes('150 Mkm'),'export lists custom questions');
await h.page.evaluate(()=>nextCustomRound());
check(await h.page.evaluate(()=>currentScreen==='pre_podium'),'last round leads to podium');

// ---------- 10. Aperçu depuis l'éditeur (même navigateur que l'éditeur)
const ectx=await br.newContext();const e=await mk('editor',ectx);
await e.page.goto(B+'/editor.html');
await waitFor(()=>e.page.evaluate(()=>typeof state!=='undefined'&&!!state.quiz));
const qcmId=await e.page.evaluate(async b=>{const {quiz,png}=await eval(b);state.quiz=quiz;state.images=new Map([['images/ciel.png',{blob:png,url:URL.createObjectURL(png)}]]);state.view='quiz';renderAll();await saveDraft();return quiz.rounds[1].id;},BUILD);
const [pv]=await Promise.all([ectx.waitForEvent('page'),e.page.click('text=Tester le quiz')]);
pv.on('pageerror',x=>errs.push('preview: '+x.message));pv.on('dialog',d=>d.accept());
check(await waitFor(()=>pv.evaluate(()=>location.search.includes('preview')&&currentScreen==='teams')),'preview opens in practice with fake teams');
check(await pv.evaluate(()=>practiceMode&&teams.length>=3&&customGame&&customGame.source==='preview'),'preview loaded editor draft');
check(await pv.isVisible('#practice-banner >> text=Aperçu'),'banner says Aperçu');
await pv.evaluate(()=>goToRules());
check(await pv.isVisible('h1 >> text=Quiz Test'),'preview shows custom rules');
const closed=pv.waitForEvent('close',{timeout:5000}).then(()=>true).catch(()=>false);
await pv.click('#practice-banner >> text=Quitter');
check(await waitFor(()=>pv.isVisible('.ui-dialog .ui-dialog-text')),'quitting asks inside the page');await pv.click('.ui-dialog-ok');
check(await closed,'Quitter closes the preview tab');
// Aperçu d'une seule manche
await e.page.evaluate(id=>{state.view=id;renderAll();},qcmId);
const [pv2]=await Promise.all([ectx.waitForEvent('page'),e.page.click('text=Tester cette manche')]);
pv2.on('pageerror',x=>errs.push('preview2: '+x.message));
check(await waitFor(()=>pv2.evaluate(()=>currentScreen==='c_intro'&&currentRound().title==='Manche QCM')),'round preview starts at that round');
await pv2.evaluate(()=>beginCustomRound());
check(await waitFor(()=>pv2.evaluate(()=>sim&&sim.closed),15000),'fake teams answer automatically');
await pv2.evaluate(()=>revealSim());
check(await pv2.evaluate(()=>Object.keys(sim.results).length===teams.length),'fake answers scored');
await pv2.screenshot({path:SHOTS+'/9-preview.png'});
check(await pv2.evaluate(()=>localStorage.getItem('qpa_saved_game')===null),'preview never saves a game');

// ---------- 11. Retour au quiz de base
await h.page.evaluate(()=>{clearSavedGame();});
await h.page.goto(B+'/index.html');
await waitFor(()=>h.page.isVisible('.custom-quiz-box'));
await h.page.click('.custom-quiz-box >> text=Quiz de base');
check(await waitFor(()=>h.page.isVisible('text=Ouvrir des quiz (.zip)')),'back to base quiz');
await h.page.reload();await sleep(800);
check(!(await h.page.isVisible('.custom-quiz-box')),'base quiz stays after reload');

console.log('Page errors:',errs.length?errs:'none');if(errs.length)fail++;console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
