// v1.3 : jokers et spéciaux prévus dans le quiz (éditeur), réglables un à un ; panneau « Spéciaux » de la télécommande
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5624;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(150)}return false}
const BUILD=`(()=>{const QF=window.QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Spéciaux';quiz.settings.jokerFifty=2;quiz.settings.jokerSecond=0;
  const qcm=(t,sp)=>{const q=QF.newQuestion('qcm');q.q=t;q.choices=[{text:'Mars',correct:true},{text:'Vénus',correct:false},{text:'Io',correct:false}];q.special=sp||'';return q;};
  const r1=QF.newRound('qcm');r1.settings.duration=30;r1.questions.push(qcm('Bonus ?','bonus'),qcm('Pari ?','bet'),qcm('Normale ?'));quiz.rounds.push(r1);
  const r2=QF.newRound('qcm');r2.duel='top2';r2.questions.push(qcm('Duel haut ?'));quiz.rounds.push(r2);
  const r3=QF.newRound('qcm');r3.duel='pick';r3.questions.push(qcm('Duel choisi ?'));quiz.rounds.push(r3);
  return quiz;})()`;
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,mobile)=>{const ctx=await br.newContext(mobile?{viewport:{width:390,height:800}}:{});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return page};
const h=await mk('host');await h.goto(B+'/index.html');
// Format : champs normalisés, ancienne option « jokers »
const fmt=await h.evaluate(b=>{const q=QuizFormat.normalizeQuiz(JSON.parse(JSON.stringify(eval(b))));const old=QuizFormat.normalizeQuiz({settings:{jokers:1},rounds:[{type:'qcm',duel:'nimporte',questions:[{q:'x',special:'zzz'}]}]});
  return {fifty:q.settings.jokerFifty,second:q.settings.jokerSecond,sp:q.rounds[0].questions[0].special,duel:q.rounds[1].duel,oldDuel:old.rounds[0].duel,oldSp:old.rounds[0].questions[0].special,noKey:!('jokerFifty' in old.settings)};},BUILD);
check(fmt.fifty===2&&fmt.second===0&&fmt.sp==='bonus'&&fmt.duel==='top2','format keeps jokers, specials and duel');
check(fmt.oldDuel===''&&fmt.oldSp===''&&fmt.noKey,'format: unknown values dropped, jokers left to the host when absent');
const mig=await h.evaluate(()=>{applySettings({jokers:1});const a=[settingsValues.jokerFifty,settingsValues.jokerSecond];applySettings({jokerFifty:0,jokerSecond:0});return a.join();});
check(mig==='1,1','old all-or-nothing jokers setting migrates to one of each');
const bytes=await h.evaluate(async b=>Array.from(await QuizFormat.writeQuizZip(eval(b),new Map())),BUILD);
await h.setInputFiles('#quiz-file-input',{name:'sp.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});
await waitFor(()=>h.evaluate(()=>!!customGame));await h.click('text=Démarrer');
check(await waitFor(()=>h.evaluate(()=>peer&&peer.open),40000),'room open');
const code=await h.evaluate(()=>roomCode),pin=await h.evaluate(()=>masterPin);
await h.evaluate(()=>{['Gamma','Delta','Epsilon'].forEach(n=>addTeam(n));});
check(await h.evaluate(()=>settingsValues.jokerFifty===2&&settingsValues.jokerSecond===0),'quiz jokers applied (50/50 ×2, no second chance)');
const m=await mk('master',true);await m.goto(B+'/master.html');await m.fill('#code-input',code);await m.fill('#pin-input',pin);await m.click('text=Connecter');
check(await waitFor(()=>m.isVisible('#master-screen'),40000),'remote joined');
await h.evaluate(()=>{applySettings({timer:0});goToRules();startPhase1();beginCustomRound();});
// Question bonus prévue
check(await waitFor(()=>h.evaluate(()=>currentScreen==='sim_q'&&isBonusQuestion())),'planned bonus question doubled automatically');
check(await waitFor(()=>m.evaluate(()=>/×2 Bonus/.test(document.getElementById('specials-strip').textContent))),'remote strip shows the bonus');
await m.click('#tool-specials');
check(await waitFor(()=>m.evaluate(()=>/½ 50\/50 ×2/.test(document.getElementById('sp-jokers-list').textContent)&&!/Deuxième chance/.test(document.getElementById('sp-jokers-list').textContent))),'remote lists the jokers left (only enabled kinds)');
check(await m.evaluate(()=>document.getElementById('sp-bonus-btn').textContent==='Retirer le bonus'),'remote offers to remove the planned bonus');
await m.evaluate(()=>closeOverlay('specials-overlay'));
// 50/50 utilisé : il en reste un
await h.evaluate(()=>onJokerRequest('Gamma',{kind:'fifty',qid:sim.qid}));
check(await h.evaluate(()=>jokerLeft(getTeam('Gamma'),'fifty')===1&&sim.fifty.Gamma.length===2),'fifty joker used, one left');
await h.evaluate(()=>{onSimAnswer('Gamma',{qid:sim.qid,value:0});closeSimAnswers();revealSim();});
check(await h.evaluate(()=>getTeam('Gamma').score>0&&getTeam('Gamma').score%2===0),'bonus points doubled '+await h.evaluate(()=>getTeam('Gamma').score));
// Question pariée prévue : paris ouverts automatiquement, clos à la fin des réponses
await h.evaluate(()=>skipQuestion());
check(await waitFor(()=>h.evaluate(()=>!!bets&&bets.open&&bets.planned)),'planned bet question opens the bets');
check(await h.evaluate(()=>!isBonusQuestion()),'bonus does not carry over');
const before=await h.evaluate(()=>getTeam('Gamma').score);
await h.evaluate(()=>{onTeamBet('Gamma',2);onSimAnswer('Gamma',{qid:sim.qid,value:0});closeSimAnswers();});
check(await h.evaluate(()=>bets&&!bets.open),'bets close with the answers');
await h.evaluate(()=>revealSim());
const after=await h.evaluate(()=>getTeam('Gamma').score);
check(after>before+2,'bet won on the planned question ('+before+' -> '+after+')');
await h.evaluate(()=>skipQuestion());
check(await waitFor(()=>h.evaluate(()=>bets===null)),'bet over on the next question');
// Spécial désactivé par l'animateur : ignoré
await h.evaluate(()=>{applySettings({specialBonus:0});toggleBonus();});
check(await h.evaluate(()=>!isBonusQuestion()),'disabled bonus cannot be turned on');
await h.evaluate(()=>applySettings({specialBonus:1}));
// Manche en duel : les deux premiers
await h.evaluate(()=>{addPoints('Delta',50);addPoints('Epsilon',1);revealSim&&sim&&!sim.results&&(closeSimAnswers(),revealSim());skipQuestion();});
await waitFor(()=>h.evaluate(()=>currentScreen==='c_end'));await h.evaluate(()=>nextCustomRound());
check(await waitFor(()=>h.evaluate(()=>currentScreen==='c_intro'&&!!duel)),'duel round starts a duel');
const pair=await h.evaluate(()=>({d:duel.join(),top:computeRanks().slice(0,2).map(r=>r.name).join(),intro:!!document.querySelector('.round-duel')}));
check(pair.d===pair.top&&pair.intro,'duel between the two leaders, announced on the intro '+JSON.stringify(pair));
await h.evaluate(()=>{beginCustomRound();});await waitFor(()=>h.evaluate(()=>currentScreen==='sim_q'));
await h.evaluate(()=>{closeSimAnswers();revealSim();skipQuestion();});
check(await waitFor(()=>h.evaluate(()=>currentScreen==='c_end'&&duel===null)),'duel ends with its round');
// Manche en duel au choix : choix demandé sur l'écran et la télécommande
await h.evaluate(()=>nextCustomRound());
check(await waitFor(()=>h.evaluate(()=>duelPick&&!!document.getElementById('duel-overlay'))),'pick duel round: chooser on the screen');
check(await waitFor(()=>m.evaluate(()=>/Choisir les équipes du duel/.test(document.getElementById('specials-strip').textContent))),'remote asks to choose the duel');
await m.click('#specials-strip');
await m.click('#sp-duel-pick >> text=Gamma');await m.click('#sp-duel-pick >> text=Epsilon');await m.click('#sp-duel-go');
check(await waitFor(()=>h.evaluate(()=>duel&&duel.join()==='Gamma,Epsilon'&&!duelPick)),'duel chosen from the remote');
await h.evaluate(()=>{openBets();onTeamBet('Delta',3);});await sleep(600);
await m.screenshot({path:path.join(__dirname,'output','remote-specials.png')});
await m.evaluate(()=>closeOverlay('specials-overlay'));await sleep(200);
await m.screenshot({path:path.join(__dirname,'output','remote-main.png')});
// Éditeur : jokers, spécial par question, duel par manche
const ed=await mk('editor');await ed.goto(B+'/editor.html');await waitFor(()=>ed.evaluate(()=>typeof state!=='undefined'&&!!state.quiz));
await ed.evaluate(b=>{loadQuiz(QF.normalizeQuiz(eval(b)),new Map());navigate('quiz');},BUILD);
check(await ed.evaluate(()=>/2 manches en duel/.test(document.body.textContent)&&/1 question bonus ×2/.test(document.body.textContent)),'editor summarises the planned specials');
check(await ed.evaluate(()=>document.querySelector('[data-path="settings.jokerFifty"]').value==='2'),'editor shows the quiz jokers');
await ed.selectOption('[data-path="settings.jokerSecond"]','');
check(await ed.evaluate(()=>!('jokerSecond' in QF.normalizeQuiz(state.quiz).settings)),'editor: jokers back to the host setting');
await ed.evaluate(()=>navigate(state.quiz.rounds[0].id));
check(await waitFor(()=>ed.evaluate(()=>document.querySelectorAll('.badge-special').length===2)),'editor: question cards show ×2 / pariée');
check(await ed.evaluate(()=>!!document.querySelector('[data-path="duel"]')),'editor: duel choice on the round');
await ed.click('.q-head >> nth=2');
await ed.evaluate(()=>document.querySelectorAll('details').forEach(d=>{d.open=true;}));
await ed.click('[data-path="special"][data-value="bonus"] >> visible=true');
check(await waitFor(()=>ed.evaluate(()=>state.quiz.rounds[0].questions[2].special==='bonus')),'editor: set a question as bonus');
console.log('Page errors:',errs.length?errs:'none');check(!errs.length,'no page errors');
console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
