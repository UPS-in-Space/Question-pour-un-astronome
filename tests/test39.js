// Mode survie : vies, pas de réponse = une vie, élimination (buzz et réponses refusés), dernière équipe en lice,
// personne n'est éliminé si tout le monde tombe ensemble, vies rendues par la télécommande, podium
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5639;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const OUT=path.join(__dirname,'output','shots39');fs.mkdirSync(OUT,{recursive:true});
const BUILD=`(()=>{const QF=window.QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Survie';
  const r=QF.newRound('qcm');r.title='QCM';r.settings.speedBonus=false;
  for(let i=0;i<6;i++){const q=QF.newQuestion('qcm');q.q='Question '+(i+1);q.choices=[{text:'Bon',correct:true},{text:'Faux',correct:false}];r.questions.push(q);}
  quiz.rounds.push(r);return quiz;})()`;
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async n=>{const ctx=await br.newContext();const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};
const h=await mk('host');await h.page.setViewportSize({width:1280,height:720});await h.page.goto(B+'/index.html');
const bytes=await h.page.evaluate(async b=>Array.from(await QuizFormat.writeQuizZip(eval(b),new Map())),BUILD);
await h.page.setInputFiles('#quiz-file-input',{name:'s.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});
await waitFor(()=>h.page.evaluate(()=>!!customGame));await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));const code=await h.page.evaluate(()=>roomCode);
const join=async(l,t)=>{const p=await mk(l);await p.page.setViewportSize({width:390,height:800});await p.page.goto(`${B}/buzzer.html?code=${code}`);await p.page.fill('#team-input',t);await p.page.click('#btn-connect');await waitFor(()=>p.page.isVisible('#buzzer-screen'));return p};
const a=await join('A','Alpha'),b=await join('B','Beta'),c=await join('C','Gamma');
await h.page.evaluate(()=>{applySettings({timer:0,survival:1,survivalLives:2,streak:0,wheel:0});goToRules();startPhase1();});
await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_intro'));
await h.page.evaluate(()=>beginCustomRound());
await waitFor(()=>h.page.evaluate(()=>currentScreen==='sim_q'));
const hearts=()=>h.page.evaluate(()=>Object.fromEntries(teams.map(t=>{const el=[...scoreboard.children].find(c=>c.getAttribute('data-team')===t.name);return [t.name,el?el.querySelectorAll('.lives .heart:not(.lost)').length:-1];})));
check(JSON.stringify(await hearts())==='{"Alpha":2,"Beta":2,"Gamma":2}','2 hearts per team on the scoreboard');
check(await waitFor(()=>a.page.evaluate(()=>/❤❤/.test(document.getElementById('bz-score').textContent))),'phone shows its lives');
const answer=(t,v)=>h.page.evaluate(([t,v])=>onSimAnswer(t,{qid:sim.qid,value:v}),[t,v]);
const reveal=async()=>{await h.page.evaluate(()=>{if(!sim.closed)closeSimAnswers();revealSim();});await sleep(150);};
const next=async()=>{await h.page.evaluate(()=>skipQuestion());await waitFor(()=>h.page.evaluate(()=>currentScreen==='sim_q'&&!sim.results));};
// Q1 : Alpha bon, Beta faux, Gamma ne répond pas
await answer('Alpha',0);await answer('Beta',1);await reveal();
check(JSON.stringify(await hearts())==='{"Alpha":2,"Beta":1,"Gamma":1}','wrong answer and no answer each cost a life '+JSON.stringify(await hearts()));
check(await waitFor(()=>b.page.evaluate(()=>{const l=document.querySelector('.bz-lives');return l&&l.textContent==='❤♡';})),'phone: one heart left');
// Correction (annuler la révélation) : la vie revient
await h.page.evaluate(()=>undoLast());await sleep(300);
check(await h.page.evaluate(()=>survivalLives('Beta')===2&&survivalLives('Gamma')===2),'undo gives the lives back');
await reveal();
check(await h.page.evaluate(()=>survivalLives('Beta')===1&&survivalLives('Gamma')===1),'reveal again: lives lost again');
await next();
// Q2 : Beta et Gamma se trompent → Alpha seul en lice
await answer('Alpha',0);await answer('Beta',1);await answer('Gamma',1);await reveal();
check(await h.page.evaluate(()=>survivalOut('Beta')&&survivalOut('Gamma')&&!survivalOut('Alpha')),'Beta and Gamma are out');
check(await waitFor(()=>h.page.isVisible('.survival-win')),'last team standing announced');
check(await h.page.evaluate(()=>/Alpha/.test(document.querySelector('.survival-win h2').textContent)),'announcement names Alpha');
await h.page.screenshot({path:path.join(OUT,'last-standing.png')});
check(await h.page.evaluate(()=>[...scoreboard.children].find(c=>c.getAttribute('data-team')==='Beta').classList.contains('survival-out')),'eliminated team greyed on the scoreboard');
await h.page.click('.survival-win [data-sv="close"]');
await next();
check(await waitFor(()=>b.page.evaluate(()=>/Plus de vies/.test(document.body.innerText))),'eliminated phone is locked with the reason');
await answer('Beta',0);
check(await h.page.evaluate(()=>!sim.answers.Beta),'answer from an eliminated team refused');
await answer('Alpha',0);
check(await h.page.evaluate(()=>sim.closed),'question closes when the teams still playing have answered');
await reveal();
check(await h.page.evaluate(()=>survivalLives('Beta')===0&&survivalLives('Gamma')===0),'no-answer does not hit eliminated teams again');
// Télécommande : une vie rendue à Beta
await h.page.evaluate(()=>handleMasterCommand({action:'survivalLife',teamName:'Beta',delta:1}));
check(await h.page.evaluate(()=>survivalLives('Beta')===1&&inDuel('Beta')),'remote gives a life back: Beta plays again');
check(await h.page.evaluate(()=>{const m=survivalModel();return m&&m.max===2&&m.lives.find(x=>x.name==='Beta').lives===1;}),'remote model');
await next();
// Q4 : Alpha (2) et Beta (1) se trompent : Alpha 1, Beta 0 ; puis Q5 : Alpha se trompe seul → tout le monde à 0 → personne n'est éliminé
await answer('Alpha',1);await answer('Beta',1);await reveal();
check(await h.page.evaluate(()=>survivalLives('Alpha')===1&&survivalOut('Beta')),'Alpha 1 life, Beta out again');
await h.page.evaluate(()=>document.querySelectorAll('.survival-win').forEach(e=>e.remove()));
await next();
await answer('Alpha',1);await reveal();
check(await h.page.evaluate(()=>survivalLives('Alpha')===1&&!survivalOut('Alpha')),'everyone falling at once: nobody is eliminated (a life back)');
// Fin : podium avec la dernière équipe en lice
await h.page.evaluate(()=>handleMasterCommand({action:'survivalEnd'}));
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='pre_podium')),'remote ends the game (pre-podium)');
await h.page.evaluate(()=>showPodium());
check(await waitFor(()=>h.page.evaluate(()=>/Alpha/.test((document.querySelector('.survival-podium')||{}).textContent||''))),'podium names the last team standing');
await h.page.screenshot({path:path.join(OUT,'podium.png')});
// Désactivé : pas de cœurs
await h.page.evaluate(()=>applySettings({survival:0}));await h.page.evaluate(()=>updateScoreboard());
check(await h.page.evaluate(()=>!document.querySelector('#scoreboard .lives')&&survivalModel()===null),'survival off: no hearts');
check(errs.length===0,'no page errors '+JSON.stringify(errs));
await br.close();server.close();console.log(fail?`\n${fail} FAILED`:'\nALL PASSED');process.exit(fail?1:0);})().catch(e=>{console.error(e);process.exit(1)});
