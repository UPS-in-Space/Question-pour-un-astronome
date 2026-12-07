// Spéciaux en plus : jokers temps, indice, vol, bouclier (barre du téléphone) ; tout ou rien ×3 ; mort subite ; rattrapage ; grand pari final
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5626;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(150)}return false}
const BUILD=`(()=>{const QF=window.QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Spéciaux plus';
  Object.assign(quiz.settings,{jokerTime:1,jokerHint:1,jokerSteal:1,jokerShield:1,jokerFifty:0,jokerSecond:0,finalBet:1});
  const qcm=(t,sp,hint)=>{const q=QF.newQuestion('qcm');q.q=t;q.choices=[{text:'Mars',correct:true},{text:'Vénus',correct:false},{text:'Io',correct:false}];q.special=sp||'';q.hint=hint||'';return q;};
  const buz=t=>{const q=QF.newQuestion('buzzer');q.q=t;q.a='Mars';return q;};
  const r1=QF.newRound('qcm');r1.settings.duration=60;r1.questions.push(qcm('Tout ou rien ?','allin','Planète rouge'));quiz.rounds.push(r1);
  const r2=QF.newRound('buzzer');r2.sudden=true;r2.questions.push(buz('Mort subite 1 ?'),buz('Mort subite 2 ?'));quiz.rounds.push(r2);
  const r3=QF.newRound('qcm');r3.catchup=true;r3.settings.duration=60;r3.questions.push(qcm('Rattrapage et pari final ?'));quiz.rounds.push(r3);
  return quiz;})()`;
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,mobile)=>{const ctx=await br.newContext(mobile?{viewport:{width:390,height:800}}:{});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return page};
const h=await mk('host');await h.goto(B+'/index.html');
// Format
const fmt=await h.evaluate(b=>{const q=QuizFormat.normalizeQuiz(JSON.parse(JSON.stringify(eval(b))));const bad=QuizFormat.normalizeQuiz({settings:{jokerTime:9,finalBet:'x'},rounds:[{type:'qcm',sudden:'oui',questions:[{q:'x',hint:42}]}]});
  return {t:q.settings.jokerTime,fb:q.settings.finalBet,sp:q.rounds[0].questions[0].special,hint:q.rounds[0].questions[0].hint,sudden:q.rounds[1].sudden,catchup:q.rounds[2].catchup,
    badT:bad.settings.jokerTime,badFb:bad.settings.finalBet,badS:bad.rounds[0].sudden,badH:bad.rounds[0].questions[0].hint};},BUILD);
check(fmt.t===1&&fmt.fb===1&&fmt.sp==='allin'&&fmt.hint==='Planète rouge'&&fmt.sudden===true&&fmt.catchup===true,'format keeps the new jokers and specials');
check(fmt.badT===3&&fmt.badFb===0&&fmt.badS===false&&fmt.badH==='42','format clamps and cleans bad values '+JSON.stringify(fmt));
const bytes=await h.evaluate(async b=>Array.from(await QuizFormat.writeQuizZip(eval(b),new Map())),BUILD);
await h.setInputFiles('#quiz-file-input',{name:'plus.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});
await waitFor(()=>h.evaluate(()=>!!customGame));await h.click('text=Démarrer');
check(await waitFor(()=>h.evaluate(()=>peer&&peer.open),40000),'room open');
const code=await h.evaluate(()=>roomCode),pin=await h.evaluate(()=>masterPin);
const p=await mk('phone',true);await p.goto(`${B}/buzzer.html?code=${code}`);await p.fill('#team-input','Alpha');await p.click('#btn-connect');
check(await waitFor(()=>p.isVisible('#buzzer-screen'),40000),'phone joined');
await h.evaluate(()=>{['Gamma','Delta','Epsilon'].forEach(n=>addTeam(n));});
check(await h.evaluate(()=>settingsValues.jokerTime===1&&settingsValues.jokerShield===1&&settingsValues.finalBet===1),'quiz jokers and final bet applied');
const m=await mk('master',true);await m.goto(B+'/master.html');await m.fill('#code-input',code);await m.fill('#pin-input',pin);await m.click('text=Connecter');
check(await waitFor(()=>m.isVisible('#master-screen'),40000),'remote joined');
await h.evaluate(()=>{applySettings({timer:0});goToRules();startPhase1();beginCustomRound();});
// --- Tout ou rien prévu, avec indice
check(await waitFor(()=>h.evaluate(()=>currentScreen==='sim_q'&&isAllinQuestion()&&bonusFactor()===3)),'planned all-or-nothing question: points tripled');
check(await waitFor(()=>m.evaluate(()=>/Tout ou rien/.test(document.getElementById('specials-strip').textContent))),'remote strip shows all-or-nothing');
check(await waitFor(()=>p.evaluate(()=>document.querySelectorAll('#joker-bar .joker-chip').length===4)),'phone shows the four jokers');
check(await waitFor(()=>p.evaluate(()=>{const b=document.querySelector('#joker-bar [data-kind=hint]');return b&&!b.disabled;})),'hint joker ready (the question has a hint)');
check(await p.evaluate(()=>document.querySelector('#joker-bar [data-kind=steal]').disabled&&document.querySelector('#joker-bar [data-kind=shield]').disabled),'steal and shield not usable yet');
await p.screenshot({path:path.join(__dirname,'output','phone-jokers.png')});
await h.evaluate(()=>{addPoints('Alpha',15);addPoints('Gamma',30);});   // Les scores ne descendent pas sous 0
await p.click('#joker-bar [data-kind=hint]');
check(await waitFor(()=>p.evaluate(()=>/Planète rouge/.test((document.getElementById('hint-box')||{}).textContent||''))),'hint shown on the phone');
check(await h.evaluate(()=>getTeam('Alpha').score===5&&jokerLeft(getTeam('Alpha'),'hint')===0),'hint costs 10 points');
await p.click('#joker-bar [data-kind=time]');
check(await waitFor(()=>h.evaluate(()=>sim.extend&&sim.extend.Alpha)),'time joker taken');
// Fin du temps : la question reste ouverte pour Alpha seulement
await h.evaluate(()=>{onSimAnswer('Gamma',{qid:sim.qid,value:1});onTimerExpired();});
check(await h.evaluate(()=>sim.mainClosed&&!sim.closed),'timer over: question still open for the extended team');
await h.evaluate(()=>onSimAnswer('Delta',{qid:sim.qid,value:0}));
check(await h.evaluate(()=>!sim.answers.Delta),'other teams cannot answer during the extra time');
await h.evaluate(()=>onSimAnswer('Alpha',{qid:sim.qid,value:0}));
check(await waitFor(()=>h.evaluate(()=>sim.closed)),'answers close once the extended team answered');
const P=await h.evaluate(()=>QuizFormat.questionPoints(sim.q));
await h.evaluate(()=>revealSim());
check(await h.evaluate(P=>getTeam('Gamma').score===30-3*P,P),'all-or-nothing: wrong answer costs triple points');
check(await h.evaluate(P=>getTeam('Alpha').score>=4+P*1.5,P),'all-or-nothing: right answer tripled');
// Bouclier : Gamma récupère ses points
await h.evaluate(()=>onJokerRequest('Gamma',{kind:'shield'}));
check(await h.evaluate(()=>getTeam('Gamma').score===30&&jokerLeft(getTeam('Gamma'),'shield')===0),'shield gives the lost points back');
await h.evaluate(()=>skipQuestion());
await waitFor(()=>h.evaluate(()=>currentScreen==='c_end'));
check(await h.evaluate(()=>!isAllinQuestion()),'all-or-nothing does not carry over');
// --- Manche en mort subite (buzzer) + vol
await h.evaluate(()=>{nextCustomRound();});
check(await waitFor(()=>h.evaluate(()=>suddenRound&&!!document.querySelector('.round-plus'))),'sudden death round announced');
await h.evaluate(()=>beginCustomRound());
await waitFor(()=>h.evaluate(()=>['p1','p3_q'].includes(currentPhase)));
await h.evaluate(()=>{if(readingPhase)endReadingPhase();if(!isQuestionActive)openBuzzers();});
await h.evaluate(()=>{handleIncomingBuzz('Gamma',null);});
await waitFor(()=>h.evaluate(()=>currentBuzzedTeam==='Gamma'));
await h.evaluate(()=>resolveBuzz(false));
check(await h.evaluate(()=>eliminated.has('Gamma')&&/Éliminé/.test(stateMessageFor('Gamma').winner||'')),'wrong answer eliminates the team for the round');
check(await waitFor(()=>p.evaluate(()=>{const b=document.querySelector('#joker-bar [data-kind=steal]');return b&&!b.disabled;})),'steal joker ready after another team failed');
await p.click('#joker-bar [data-kind=steal]');
check(await waitFor(()=>h.evaluate(()=>currentBuzzedTeam==='Alpha')),'steal gives the hand to the team');
await h.evaluate(()=>resolveBuzz(true));
await h.evaluate(()=>skipQuestion());
await waitFor(()=>h.evaluate(()=>isQuestionActive||readingPhase));
await h.evaluate(()=>{if(readingPhase)endReadingPhase();});
check(await h.evaluate(()=>getTeam('Gamma').blocked&&!getTeam('Delta').blocked),'eliminated team stays out on the next question');
await h.evaluate(()=>handleIncomingBuzz('Gamma',null));await sleep(400);
check(await h.evaluate(()=>currentBuzzedTeam!=='Gamma'),'eliminated team cannot buzz');
await h.evaluate(()=>{if(!isAnswerRevealed)revealAnswer();skipQuestion();});
await waitFor(()=>h.evaluate(()=>currentScreen==='c_end'));
check(await h.evaluate(()=>!suddenRound&&eliminated.size===0),'sudden death ends with the round');
// --- Rattrapage + grand pari final (dernière question)
await h.evaluate(()=>{teams.forEach(t=>{t.score=0;});addPoints('Alpha',30);addPoints('Delta',20);addPoints('Gamma',10);nextCustomRound();});
check(await waitFor(()=>h.evaluate(()=>catchupTeams&&catchupTeams.slice().sort().join()==='Epsilon,Gamma')),'catch-up round: only the bottom half plays');
await h.evaluate(()=>beginCustomRound());
check(await waitFor(()=>h.evaluate(()=>currentScreen==='sim_q'&&!!bets&&bets.open&&bets.final)),'final bet opens on the last question');
check(await waitFor(()=>h.evaluate(()=>/Grand pari final/.test((document.getElementById('bet-banner')||{}).textContent||''))),'final bet banner');
await h.evaluate(()=>onSimAnswer('Alpha',{qid:sim.qid,value:0}));
check(await h.evaluate(()=>!sim.answers.Alpha&&stateMessageFor('Alpha').type==='lock'),'team outside the catch-up cannot answer (phone locked)');
await h.evaluate(()=>{onSimAnswer('Gamma',{qid:sim.qid,value:0});onSimAnswer('Epsilon',{qid:sim.qid,value:1});});
check(await waitFor(()=>h.evaluate(()=>sim.closed)),'question closes when the catch-up teams answered');
await h.evaluate(()=>{revealSim();skipQuestion();});
console.log('Page errors:',errs.length?errs:'none');check(!errs.length,'no page errors');
// Éditeur : indice, mort subite, rattrapage, grand pari final
const ed=await mk('editor');await ed.goto(B+'/editor.html');await waitFor(()=>ed.evaluate(()=>typeof state!=='undefined'&&!!state.quiz));
await ed.evaluate(b=>{loadQuiz(QF.normalizeQuiz(eval(b)),new Map());navigate('quiz');},BUILD);
check(await ed.evaluate(()=>/question tout ou rien/.test(document.body.textContent)&&/manche en mort subite/.test(document.body.textContent)&&/manche de rattrapage/.test(document.body.textContent)),'editor summarises the new specials');
check(await ed.evaluate(()=>document.querySelector('[data-path="settings.finalBet"]').value==='1'&&document.querySelector('[data-path="settings.jokerSteal"]').value==='1'),'editor shows final bet and new jokers');
await ed.evaluate(()=>navigate(state.quiz.rounds[1].id));
check(await waitFor(()=>ed.evaluate(()=>document.querySelector('[data-path="sudden"]').checked&&!document.querySelector('[data-path="catchup"]').checked)),'editor: sudden death and catch-up on the round');
await ed.evaluate(()=>navigate(state.quiz.rounds[0].id));
check(await waitFor(()=>ed.evaluate(()=>/Tout ou rien/.test(document.body.textContent)&&/💡/.test(document.body.textContent))),'editor: question card badges');
console.log('Page errors:',errs.length?errs:'none');
console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
