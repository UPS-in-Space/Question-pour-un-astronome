// QCM à plusieurs bonnes réponses, compositions enregistrées (charger, durée, tags, statistiques, aperçu et échange),
// série en feu (bonus, badge, téléphone) et roue des événements (télécommande, roue prévue dans le quiz, manche en or)
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5635;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const SHOTS=path.join(__dirname,'output','shots35');fs.mkdirSync(SHOTS,{recursive:true});

const BUILD=`(()=>{const QF=window.QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Fun';
  const rm=QF.newRound('qcm');rm.id='rm';rm.title='Multiple';
  const mq=QF.newQuestion('qcm');mq.q='Planètes telluriques ?';mq.choices=[{text:'Mercure',correct:true},{text:'Vénus',correct:true},{text:'Jupiter',correct:false},{text:'Saturne',correct:false}];rm.questions.push(mq);quiz.rounds.push(rm);
  const ra=QF.newRound('qcm');ra.id='ra';ra.title='Simple';
  for(let i=0;i<8;i++){const q=QF.newQuestion('qcm');q.q='Question '+i;q.tags=[i<4?'soleil':'lune'];q.choices=[{text:'Oui',correct:true},{text:'Non',correct:false}];ra.questions.push(q);}
  quiz.rounds.push(ra);
  const rb=QF.newRound('truefalse');rb.id='rb';rb.title='Vrai faux';rb.wheel=true;for(let i=0;i<2;i++){const q=QF.newQuestion('truefalse');q.q='VF '+i;q.answer=true;rb.questions.push(q);}quiz.rounds.push(rb);
  quiz.compositions=[{id:'c1',name:'Court',setup:{counts:{ra:3}}}];
  quiz.wheel={events:['rain']};
  return quiz;})()`;

(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,opts)=>{const ctx=await br.newContext(opts||{});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};

const h=await mk('host',{viewport:{width:1280,height:800}});await h.page.goto(B+'/index.html');
// Format : compositions, roue et QCM multiple gardés à la lecture
const fmt=await h.page.evaluate(b=>{const q=QuizFormat.normalizeQuiz(JSON.parse(JSON.stringify(eval(b))));return {comp:q.compositions.length,wheel:q.wheel.events.map(e=>e.id+':'+e.effect).join(),rw:q.rounds[2].wheel,multi:QuizFormat.isMultiChoice(q.rounds[0].questions[0]),single:QuizFormat.isMultiChoice(q.rounds[1].questions[0])};},BUILD);
check(fmt.comp===1&&fmt.wheel==='rain:points'&&fmt.rw===true,'format keeps compositions, wheel events and round wheel '+JSON.stringify(fmt));
check(fmt.multi&&!fmt.single,'multi-answer QCM detected from its choices');
const sc=await h.page.evaluate(b=>{const q=eval(b).rounds[0].questions[0];const S=p=>QuizFormat.multiChoiceScore(q,p);return [S([0,1]),S([0]),S([0,2]),S([2,3])].map(x=>[+x.ratio.toFixed(2),x.exact]);},BUILD);
check(JSON.stringify(sc)==='[[1,true],[0.5,false],[0,false],[0,false]]','multi-answer scoring: all, half, one wrong cancels, none '+JSON.stringify(sc));

const bytes=await h.page.evaluate(async b=>Array.from(await QuizFormat.writeQuizZip(eval(b),new Map())),BUILD);
await h.page.setInputFiles('#quiz-file-input',{name:'f.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});
await waitFor(()=>h.page.evaluate(()=>!!customGame));
await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));const code=await h.page.evaluate(()=>roomCode),pin=await h.page.evaluate(()=>masterPin);
const p=await mk('phone',{viewport:{width:390,height:800}});await p.page.goto(`${B}/buzzer.html?code=${code}`);await p.page.fill('#team-input','Lyra');await p.page.click('#btn-connect');
await waitFor(()=>p.page.isVisible('#buzzer-screen'));
const m=await mk('master',{viewport:{width:390,height:900}});await m.page.goto(B+'/master.html');await m.page.fill('#code-input',code);await m.page.fill('#pin-input',pin);await m.page.click('text=Connecter');
await waitFor(()=>m.page.isVisible('#master-screen'));
await h.page.evaluate(()=>{applySettings({timer:0,animAll:0,streakBonus:10});goToRules();});

// ---------- Composition
const model=()=>h.page.evaluate(()=>gameSetupModel());
const cmd=c=>h.page.evaluate(c=>onGameSetupCommand(c),c);
let md=await model();
check(md.total===11&&md.compositions.length===1,'setup model: 11 questions, 1 saved composition');
await cmd({op:'load',id:'c1'});
md=await model();
check(md.rows.find(r=>r.id==='ra').count===3&&md.compositions[0].active,'saved composition loaded (3 questions in round "Simple")');
// Aperçu puis échange d'une question
await cmd({op:'preview'});
md=await model();
const pr=md.preview&&md.preview.rounds.find(r=>r.id==='ra');
check(pr&&pr.items.length===3,'preview lists the 3 drawn questions');
const old=pr.items[0].qid;
await cmd({op:'swap',round:'ra',qid:old});
md=await model();
const pr2=md.preview.rounds.find(r=>r.id==='ra');
check(pr2.items.length===3&&!pr2.items.some(i=>i.qid===old)&&new Set(pr2.items.map(i=>i.qid)).size===3,'swap replaces the question with another one');
check(await h.page.evaluate(id=>QuizFormat.orderQuestions(customGame.quiz.rounds.find(r=>r.id==='ra').questions,customGame.quiz.rounds.find(r=>r.id==='ra')).map(q=>q.id).join()===customGame.preview.ra.join(),'x'),'the game plays the previewed draw');
check(await waitFor(()=>m.page.evaluate(()=>!!document.querySelector('#game-setup-panel .gs-preview')),5000),'preview shown on the remote');
await cmd({op:'previewHide'});await cmd({op:'reset'});
// Tags
await cmd({op:'tag',id:'soleil'});
md=await model();
check(md.tags.find(t=>t.tag==='soleil').on&&md.rows.find(r=>r.id==='ra').count<=4,'tag filter keeps only tagged questions ('+md.rows.find(r=>r.id==='ra').count+')');
await cmd({op:'tagsAll'});
// Durée visée
md=await model();const m0=md.minutes,t0=md.total;
await cmd({op:'minutes',delta:-5});
md=await model();
check(md.minutes<m0&&md.total<t0,`target duration: ${m0} → ${md.minutes} min, ${t0} → ${md.total} questions`);
await cmd({op:'reset'});
// Statistiques de jeu
await cmd({op:'stats'});
check((await model()).statsDiff===true,'stats-based difficulty toggled on');
await cmd({op:'stats'});

// ---------- Roue depuis la télécommande (écran des règles)
check(await waitFor(()=>m.page.isVisible('#wheel-card #wheel-spin')),'wheel card on the remote between rounds');
await m.page.click('#wheel-spin');
check(await waitFor(()=>h.page.isVisible('#wheel-overlay .wheel-result')),'wheel spins and shows the result');
check(await h.page.evaluate(()=>/Pluie/.test(document.querySelector('.wheel-res-label').textContent)),'only the events allowed by the quiz');
check(await h.page.evaluate(()=>getTeam('Lyra').score>0),'rain: points given ('+await h.page.evaluate(()=>getTeam('Lyra').score)+')');
await h.page.screenshot({path:SHOTS+'/wheel.png'});
await h.page.click('#wheel-overlay');
check(await waitFor(()=>h.page.evaluate(()=>!document.getElementById('wheel-overlay')&&!wheelSpinning)),'wheel closes');
const scoreAfterWheel=await h.page.evaluate(()=>getTeam('Lyra').score);

// ---------- QCM à plusieurs bonnes réponses
await h.page.evaluate(()=>{applySettings({animAll:1});startPhase1();beginCustomRound();});
check(await waitFor(()=>p.page.isVisible('.ask-multi')),'phone shows a multi-select QCM');
await p.page.click('.ask-choice >> text=Mercure');await p.page.click('.ask-choice >> text=Vénus');
check(await p.page.evaluate(()=>document.querySelectorAll('.ask-choice.picked').length===2),'two choices ticked');
const vbtn=p.page.locator('.ask-body .btn-primary');await vbtn.click();await vbtn.click();
check(await waitFor(()=>h.page.evaluate(()=>!!sim.answers.Lyra)),'multi answer received');
await h.page.evaluate(()=>revealSim());
check(await h.page.evaluate(()=>sim.results.Lyra.correct&&sim.results.Lyra.points>0),'all correct ticked: full points');
check(await waitFor(()=>p.page.isVisible('.ask-result.good')),'phone shows success');

// ---------- Série en feu
await h.page.evaluate(()=>{goToNextQuestion();nextCustomRound();beginCustomRound();});
const answer=async txt=>{await waitFor(()=>p.page.isVisible('.ask-choice >> text='+txt));await p.page.click('.ask-choice >> text='+txt);await waitFor(()=>h.page.evaluate(()=>!!sim.answers.Lyra));await h.page.evaluate(()=>revealSim());};
await answer('Oui');
check(await h.page.evaluate(()=>teamStreak('Lyra')===2&&!document.querySelector('.team-score.on-fire')),'2 in a row: not yet on fire');
const before3=await h.page.evaluate(()=>getTeam('Lyra').score);
await h.page.evaluate(()=>goToNextQuestion());
await answer('Oui');
check(await h.page.evaluate(()=>teamStreak('Lyra')===3),'3 in a row');
check(await waitFor(()=>h.page.evaluate(()=>!!document.querySelector('.team-score.on-fire .streak-badge.ignite'))),'flame lights up on the team badge');
check(await h.page.evaluate(()=>!document.querySelector('.fx-streak, .fx-streak-card')),'no full-screen animation');
check(await h.page.evaluate(()=>!!document.querySelector('.team-score.on-fire .streak-badge'))&&/3/.test(await h.page.textContent('.streak-badge')),'flame badge on the scoreboard');
const bonus=await h.page.evaluate(()=>Object.values(gameStats.streak.bonus.Lyra||{}).reduce((a,b)=>a+b,0));
check(bonus>0&&await h.page.evaluate(b=>getTeam('Lyra').score,0)-before3===await h.page.evaluate(()=>sim.results.Lyra.points)+bonus,'streak bonus added ('+bonus+')');
check(await waitFor(()=>p.page.evaluate(()=>/🔥 3/.test(document.getElementById('bz-score').textContent))),'phone shows 🔥 3');
await h.page.screenshot({path:SHOTS+'/fire.png'});
await h.page.evaluate(()=>goToNextQuestion());
await answer('Non');
check(await h.page.evaluate(()=>teamStreak('Lyra')===0&&!document.querySelector('.team-score.on-fire')),'a wrong answer puts the fire out');
check(await waitFor(()=>h.page.evaluate(()=>!!document.querySelector('.fx-streak-out'))),'"Série éteinte" shown');
check(await waitFor(()=>p.page.evaluate(()=>!/🔥/.test(document.getElementById('bz-score').textContent))),'phone flame gone');
// Correction : la série reprise retire le bonus
const sBefore=await h.page.evaluate(()=>getTeam('Lyra').score);
check(sBefore>scoreAfterWheel,'score kept');

// ---------- Manche en or
await h.page.evaluate(()=>{wheelState().mult={tag:liveRoundId(),factor:2,emoji:'✨',label:'Manche en or'};});
check(await h.page.evaluate(()=>bonusFactor()===2),'golden round doubles the points');
await h.page.evaluate(()=>{goToNextQuestion();});
check(await waitFor(()=>h.page.isVisible('#wheel-gold-chip')),'golden round chip shown');
await h.page.evaluate(()=>{wheelState().mult=null;renderWheelChip();});

// ---------- Roue prévue dans le quiz (manche « Vrai faux »)
await h.page.evaluate(()=>{applySettings({animAll:0});roundEndScreen();nextCustomRound();});
check(await h.page.evaluate(()=>currentScreen==='c_intro'&&pendingTransition.action==='spinWheel'&&/roue/i.test(document.querySelector('.transition-screen .btn-primary').textContent)),'planned wheel: the round intro offers "Lancer la roue"');
check(await waitFor(()=>m.page.evaluate(()=>/roue/i.test(document.getElementById('btn-phase-transition').innerText))),'remote transition button spins the wheel');
await m.page.click('#btn-phase-transition');
check(await waitFor(()=>h.page.isVisible('#wheel-overlay .wheel-result')),'planned wheel spins from the remote');
await h.page.click('#wheel-overlay');
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_intro'&&pendingTransition&&pendingTransition.action==='beginCustomRound')),'after the wheel: "Commencer la manche"');
check(await h.page.evaluate(()=>!canSpinWheel()||gameStats.wheel.done.c2===1),'planned wheel marked as done');
// Reprise : la roue n'est pas reproposée
await h.page.evaluate(()=>startCustomRound(customGame.roundIndex));
check(await h.page.evaluate(()=>pendingTransition.action==='beginCustomRound'),'planned wheel not offered twice');

// Réglage coupé : plus de roue ni de série
await h.page.evaluate(()=>applySettings({wheel:0,streak:0}));
check(await h.page.evaluate(()=>!canSpinWheel()&&teamStreak('Lyra')===0),'settings turn both off');

check(!errs.length,'no page errors '+errs.join(' | '));
await br.close();server.close();console.log(fail?`\n${fail} FAILED`:'\nALL PASS');process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
