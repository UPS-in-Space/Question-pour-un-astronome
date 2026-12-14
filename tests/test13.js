// Quiz personnalisé : chargement d'un .zip, chaque type de manche, réponses sur téléphone, aperçu depuis l'éditeur
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5613;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}

// v1.0 : manche mixte (types mélangés dans une même manche)
const BUILD=`(async()=>{
  const QF=window.QuizFormat;
  const quiz=QF.newQuiz();quiz.meta.title='Quiz Mixte';
  const r=QF.newRound('mixed');r.title='Un peu de tout';
  const q1=QF.newQuestion('qcm',true);q1.q='Planète rouge ?';q1.choices=[{text:'Vénus',correct:false},{text:'Mars',correct:true}];r.questions.push(q1);
  const q2=QF.newQuestion('qcm',true);q2.q='Plus grosse ?';q2.choices=[{text:'Jupiter',correct:true},{text:'Mars',correct:false}];r.questions.push(q2);
  const q3=QF.newQuestion('buzzer',true);q3.q='Satellite de la Terre ?';q3.a='La Lune';q3.difficulty=2;r.questions.push(q3);
  const q4=QF.newQuestion('truefalse',true);q4.q='Le Soleil est une étoile.';q4.answer=true;r.questions.push(q4);
  quiz.rounds.push(r);
  const r2=QF.newRound('buzzer');r2.title='Fin';const q5=QF.newQuestion('buzzer');q5.q='Dernière ?';q5.a='Oui';r2.questions.push(q5);quiz.rounds.push(r2);
  return quiz;
})()`;
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async n=>{const ctx=await br.newContext();const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};
// Format : normalisation et validation
const e=await mk('editor');await e.page.goto(B+'/editor.html');
const fmt=await e.page.evaluate(async b=>{const quiz=await eval(b);const QF=QuizFormat;const z=await QF.writeQuizZip(quiz,new Map());const back=(await QF.readQuizZip(new Blob([z]))).quiz;
  return {types:back.rounds[0].questions.map(q=>q.type),issues:QF.validateQuiz(back).filter(i=>i.level==='error').length,bytes:Array.from(z)};},BUILD);
check(JSON.stringify(fmt.types)==='["qcm","qcm","buzzer","truefalse"]','mixed question types survive zip round-trip');
check(fmt.issues===0,'mixed quiz validates without errors');
// Éditeur : boutons d'ajout par type
await e.page.evaluate(async b=>{const quiz=await eval(b);loadQuiz(quiz,new Map());navigate(quiz.rounds[0].id);},BUILD);
check(await e.page.locator('.add-q-types .type-chip').count()===await e.page.evaluate(()=>QuizFormat.MIX_TYPES.length),'mixed round offers one add button per type');
await e.page.click('.add-q-types .type-estimate');
check(await e.page.evaluate(()=>{const r=state.quiz.rounds[0];const q=r.questions[r.questions.length-1];return q.type==='estimate'&&'value' in q;}),'adding an estimate question to a mixed round');
await e.page.evaluate(()=>document.querySelectorAll('.q-card.open details.more-opts').forEach(d=>d.open=true));
check(await e.page.isVisible('.q-card.open input[placeholder*="manche"]'),'estimate form shows its duration field');
check(await e.page.locator('.q-type-chip').count()===5,'type chip on each question card');
// Jeu
const h=await mk('host');await h.page.goto(B+'/index.html');
await h.page.setInputFiles('#quiz-file-input',{name:'mix.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(fmt.bytes)});
await waitFor(()=>h.page.isVisible('.custom-quiz-box >> text=Quiz Mixte'));
await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));const code=await h.page.evaluate(()=>roomCode);
const a=await mk('A');await a.page.goto(`${B}/buzzer.html?code=${code}`);await a.page.fill('#team-input','Alpha');await a.page.click('#btn-connect');await waitFor(()=>a.page.isVisible('#buzzer-screen'));
await h.page.evaluate(()=>goToRules());
check(await h.page.isVisible('.rule-card >> text=Un peu de tout'),'rules list the mixed round');
await h.page.evaluate(()=>{startPhase1();beginCustomRound();});
check(await h.page.evaluate(()=>currentScreen==='sim_q'&&sim.type==='qcm'&&customGame.segments.length===3),'mixed round starts with QCM segment (3 segments)');
await waitFor(()=>a.page.isVisible('.ask-choice >> text=Mars'));await a.page.click('.ask-choice >> text=Mars');
await waitFor(()=>h.page.evaluate(()=>sim.closed));await h.page.evaluate(()=>revealSim());
check(await h.page.evaluate(()=>getTeam('Alpha').score>0),'QCM scored');
await h.page.evaluate(()=>goToNextQuestion());
check(await h.page.evaluate(()=>sim&&sim.q.q==='Plus grosse ?'),'second QCM of the segment');
await h.page.evaluate(()=>{closeSimAnswers();revealSim();goToNextQuestion();});
check(await h.page.evaluate(()=>currentScreen==='p1'&&currentPhase==='p1'),'buzzer question follows directly (no round-end screen)');
check(await h.page.isVisible('text=Un peu de tout'),'round title kept');
// Sauvegarde / reprise au milieu de la manche mixte
await h.page.evaluate(()=>saveGameState());await h.page.reload();
await waitFor(()=>h.page.isVisible('text=Reprendre la partie'));await h.page.click('text=Reprendre la partie');
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='p1'&&customGame.segIndex===1&&QUESTIONS.phase1[0].q.includes('Satellite'))),'resume inside the mixed round');
const sc=await h.page.evaluate(()=>getTeam('Alpha').score);
check(await waitFor(()=>a.page.evaluate(()=>document.getElementById('big-buzzer').classList.contains('buzzer-ready')),20000),'phone buzzer open after resume');
await a.page.dispatchEvent('#big-buzzer','mousedown');
await waitFor(()=>h.page.evaluate(()=>currentBuzzedTeam==='Alpha'));await h.page.evaluate(()=>resolveBuzz(true));
check(await h.page.evaluate(s=>getTeam('Alpha').score===s+20,sc),'buzzer question scored (difficulty 2: 20 points)');
await h.page.evaluate(()=>goToNextQuestion());
check(await h.page.evaluate(()=>currentScreen==='sim_q'&&sim.type==='truefalse'),'true/false follows');
await h.page.evaluate(()=>{closeSimAnswers();revealSim();goToNextQuestion();});
check(await h.page.evaluate(()=>currentScreen==='c_end'),'round-end screen after the last segment');
await h.page.evaluate(()=>{nextCustomRound();beginCustomRound();});
check(await h.page.evaluate(()=>currentScreen==='p1'&&!customGame.segments&&QUESTIONS.phase1[0].q.includes('Dernière')),'next normal round plays normally');
console.log('Page errors:',errs.length?errs:'none');
console.log(fail?fail+' FAILURE(S)':'ALL PASSED');
await br.close();server.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(2)});
