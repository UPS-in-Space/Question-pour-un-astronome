// Écran d'attente, statistiques des questions, déroulé guidé, vote et questions du public
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5633;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(150)}return false}
const OUT=path.join(__dirname,'output');fs.mkdirSync(OUT,{recursive:true});
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,mobile)=>{const ctx=await br.newContext(mobile?{viewport:{width:360,height:740}}:{viewport:{width:1440,height:900}});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return page};
const h=await mk('host');await h.goto(B+'/index.html');
await h.click('text=Démarrer');
check(await waitFor(()=>h.evaluate(()=>peer&&peer.open),40000),'room open');
const code=await h.evaluate(()=>roomCode),pin=await h.evaluate(()=>masterPin);
const m=await mk('master',true);await m.goto(B+'/master.html');await m.fill('#code-input',code);await m.fill('#pin-input',pin);await m.click('text=Connecter');
check(await waitFor(()=>m.isVisible('#master-screen'),40000),'remote joined');

// ---------- 1. Écran d'attente
check(await h.isVisible('.screen-actions .lobby-open'),'team setup: "waiting screen" button');
check(await waitFor(()=>m.isVisible('#lobby-card')),'remote: waiting screen card on the team setup');
check(await waitFor(()=>m.evaluate(()=>!document.getElementById('guide-card').hidden&&/étape 1 sur 6/.test(document.getElementById('guide-pos').textContent)&&/scannez le QR code/i.test(document.getElementById('guide-say').textContent))),'guide: step 1 of 6, what to say at sign-up');
await h.click('.lobby-open');
check(await waitFor(()=>h.evaluate(()=>{const q=document.getElementById('lobby-qr');return q.childElementCount>0&&q.getBoundingClientRect().width>300;})),'waiting screen: big QR code');
check(await h.evaluate(c=>document.getElementById('lobby-code').textContent===c,code),'room code shown');
const p=await mk('phone',true);await p.goto(`${B}/buzzer.html?code=${code}`);await p.fill('#team-input','Alpha');await p.click('#btn-connect');
check(await waitFor(()=>h.evaluate(()=>/Alpha/.test(document.getElementById('lobby-teams').textContent))),'team appears live on the waiting screen');
check(await h.evaluate(()=>!!document.querySelector('.lobby-team.fresh')),'new arrival highlighted');
await m.click('#lobby-m-chips >> text=5 min');
check(await waitFor(()=>h.evaluate(()=>/4:5\d|5:00/.test(document.getElementById('lobby-countdown').textContent))),'remote starts a 5 min countdown');
check(await waitFor(()=>m.evaluate(()=>/Début dans [45]:/.test(document.getElementById('lobby-left').textContent))),'remote shows the time left');
await sleep(900);await h.screenshot({path:path.join(OUT,'lobby.png')});
await m.click('#lobby-off-btn');
check(await waitFor(()=>h.evaluate(()=>!document.getElementById('lobby'))),'remote closes the waiting screen');
await h.keyboard.press('a');
check(await waitFor(()=>h.isVisible('#lobby')),'key A opens it');
await h.evaluate(()=>goToRules());
check(await waitFor(()=>h.evaluate(()=>!document.getElementById('lobby'))),'going to the rules closes it');
check(await waitFor(()=>m.evaluate(()=>document.getElementById('lobby-card').hidden)),'remote card gone after the team setup');

// ---------- 2. Statistiques des questions
await h.evaluate(()=>{startPhase1();if(readingPhase)endReadingPhase();});
await waitFor(()=>h.evaluate(()=>isQuestionActive&&!readingPhase));
const q1=await h.evaluate(()=>QUESTIONS.phase1[currentQuestionIndex].q);
await h.evaluate(()=>handleIncomingBuzz('Alpha',connections['Alpha']));
check(await waitFor(()=>h.evaluate(()=>currentBuzzedTeam==='Alpha')),'Alpha buzzes');
check(await waitFor(()=>m.evaluate(()=>/Alpha a la main/.test(document.getElementById('guide-todo').textContent)&&document.querySelector('#guide-steps li.now').textContent==='Qualifications')),'guide: during a buzz, what to do now; current step highlighted');
await m.evaluate(()=>document.getElementById('guide-hide').click());
check(await waitFor(()=>m.evaluate(()=>document.getElementById('guide-card').hidden&&!document.getElementById('guide-show').hidden)),'guide can be hidden');
await m.evaluate(()=>document.getElementById('guide-show').click());
check(await waitFor(()=>m.evaluate(()=>!document.getElementById('guide-card').hidden)),'and shown again');
await h.evaluate(()=>resolveBuzz(true));
check(await waitFor(()=>h.evaluate(k=>{const s=JSON.parse(localStorage.getItem('qpa_qstats'));const e=s&&s.quizzes['Quiz de base'].q[QuizFormat.statKey(k)];return e&&e.asked===1&&e.found===1&&e.mode==='buzz';},q1)),'found question counted for the base quiz');
await h.evaluate(()=>revealAnswer());
check(await h.evaluate(k=>JSON.parse(localStorage.getItem('qpa_qstats')).quizzes['Quiz de base'].q[QuizFormat.statKey(k)].asked===1,q1),'revealed again: still counted once');
await sleep(600);await m.screenshot({path:path.join(OUT,'remote-guide.png')});
await h.evaluate(()=>{goToNextQuestion();});await waitFor(()=>h.evaluate(()=>isQuestionActive||readingPhase));await h.evaluate(()=>{if(readingPhase)endReadingPhase();revealAnswer();});
await h.evaluate(()=>showHistory());
check(await waitFor(()=>h.isVisible('#history-overlay .qs-open')),'history: question statistics entry');
await h.click('#history-overlay .qs-open');
check(await waitFor(()=>h.evaluate(()=>document.querySelectorAll('#qstats-overlay .qs-table tbody tr').length===2)),'two questions listed');
check(await h.evaluate(()=>{const r=[...document.querySelectorAll('#qstats-overlay tbody tr')];return /0 %/.test(r[0].textContent)&&/Trop dure/.test(r[0].textContent)&&/100 %/.test(r[1].textContent)&&/Trop facile/.test(r[1].textContent);}),'sorted hardest first, with "too hard / too easy" hints');
await h.screenshot({path:path.join(OUT,'question-stats.png')});
const [dl]=await Promise.all([h.waitForEvent('download'),h.click('#qstats-overlay [data-qs=csv]')]);
const csv=fs.readFileSync(await dl.path(),'utf8');
check(/Réussite/.test(csv)&&csv.trim().split(String.fromCharCode(10)).length===3,'CSV export');
await h.evaluate(()=>{document.getElementById('qstats-overlay').remove();document.getElementById('history-overlay').remove();});
// Éditeur : la réussite s'affiche sur la question
const e=await mk('editor');await e.goto(B+'/editor.html');
await e.fill('[data-path="meta.title"]','Quiz stats');
await e.click('.ed-sidebar >> text=Ajouter une manche');await e.click('.type-card[data-type="buzzer"]');await e.waitForSelector('.title-input');
await e.evaluate(()=>{const q=state.quiz.rounds[0].questions[0]||null;});
await e.evaluate(()=>{localStorage.setItem('qpa_qstats',JSON.stringify({v:1,quizzes:{'Quiz stats':{title:'Quiz stats',q:{[QF.statKey('Quelle est la plus grosse planète ?')]:{label:'x',mode:'buzz',asked:4,found:4,ok:4,ko:0,n:0}}}}}));});
await e.evaluate(()=>{const r=state.quiz.rounds[0];if(!r.questions.length)r.questions.push(QF.newQuestion('buzzer'));r.questions[0].q='Quelle est la plus **grosse** planète ?';renderMain();});
check(await waitFor(()=>e.evaluate(()=>{const b=document.querySelector('.q-card .badge-stat');return b&&/100 %/.test(b.textContent)&&b.classList.contains('qs-easy');})),'editor: success rate on the question card');

// ---------- 4. Public : pari sur l'équipe (buzzer), vote sur un QCM, question proposée
const s1=await mk('spectator',true);await s1.goto(`${B}/buzzer.html?code=${code}`);
await s1.click('.public-join');
check(await waitFor(()=>s1.isVisible('#public-screen')),'phone: "I am in the audience" opens the audience screen');
check(await waitFor(()=>h.evaluate(()=>publicConns.size===1)),'host counts one spectator');
check(await h.evaluate(()=>!teams.some(t=>/public/i.test(t.name))&&teams.length===1),'no team created for the spectator');
await h.evaluate(()=>applySettings({publicBuzzMode:0}));   // Réglage « pour l'équipe qui trouvera »
await h.evaluate(()=>{goToNextQuestion();});await waitFor(()=>h.evaluate(()=>isQuestionActive||readingPhase));await h.evaluate(()=>{if(readingPhase)endReadingPhase();});
check(await waitFor(()=>s1.evaluate(()=>/Qui va trouver/.test(document.getElementById('pub-vote').textContent)&&document.querySelectorAll('.pub-choice').length===2)),'buzzer question: audience bets on a team (Alpha or nobody)');
await s1.click('.pub-choice:has-text("Alpha")');
check(await waitFor(()=>m.evaluate(()=>!document.getElementById('public-card').hidden&&/1 spectateur/.test(document.getElementById('public-count').textContent)&&/1 vote/.test(document.getElementById('public-vote').textContent))),'remote: spectators and live vote count');
await h.evaluate(()=>handleIncomingBuzz('Alpha',connections['Alpha']));await waitFor(()=>h.evaluate(()=>currentBuzzedTeam==='Alpha'));
check(await waitFor(()=>s1.evaluate(()=>[...document.querySelectorAll('.pub-choice')].every(b=>b.disabled))),'first buzz closes the bets');
await h.evaluate(()=>resolveBuzz(true));
check(await waitFor(()=>s1.evaluate(()=>/Bien vu/.test(document.getElementById('pub-vote').textContent))),'spectator: "well predicted"');
check(await waitFor(()=>h.evaluate(()=>{const e=document.getElementById('public-result');return e&&e.classList.contains('show')&&/prédit/.test(e.textContent);})),'screen: what the audience predicted');
await s1.screenshot({path:path.join(OUT,'public-phone.png')});
// Réglage par défaut : le public vote pour la réponse (4 propositions), sondage à l'écran, score du spectateur
await h.evaluate(()=>applySettings({publicBuzzMode:1}));
await h.evaluate(()=>{goToNextQuestion();});await waitFor(()=>h.evaluate(()=>isQuestionActive||readingPhase));await h.evaluate(()=>{if(readingPhase)endReadingPhase();});
check(await waitFor(()=>h.evaluate(()=>publicVote&&publicVote.kind==='answer'&&publicVote.choices.length===4&&publicVote.choices[publicVote.correct]===publicChoiceText(currentQuestionObject().a))),'buzzer question: audience votes for the answer (4 choices incl. the right one)');
check(await h.evaluate(()=>new Set(publicVote.choices.map(c=>c.toLowerCase())).size===4),'4 different propositions');
check(await waitFor(()=>s1.evaluate(()=>/Quelle est la réponse/.test(document.getElementById('pub-vote').textContent)&&document.querySelectorAll('.pub-choice').length===4)),'phone: "Quelle est la réponse ?" with 4 choices');
{const right=await h.evaluate(()=>publicVote.choices[publicVote.correct]);await s1.click(`.pub-choice >> text="${right}"`);}
await waitFor(()=>h.evaluate(()=>publicVote.votes.size===1));
await h.evaluate(()=>handleIncomingBuzz('Alpha',connections['Alpha']));await waitFor(()=>h.evaluate(()=>currentBuzzedTeam==='Alpha'));
check(await h.evaluate(()=>!publicVote.open),'first buzz closes the answer vote');
await h.evaluate(()=>resolveBuzz(false));await h.evaluate(()=>{if(!isAnswerRevealed)revealAnswer();});
check(await waitFor(()=>s1.evaluate(()=>/Bonne réponse/.test(document.getElementById('pub-vote').textContent))),'spectator: right answer');
check(await waitFor(()=>h.evaluate(()=>{const e=document.getElementById('public-result');return e&&e.classList.contains('show')&&e.querySelectorAll('.pr-bar').length===4&&/100/.test(e.querySelector('.pr-bar.right').textContent);})),'screen: audience poll with one bar per proposition');
check(await waitFor(()=>s1.evaluate(()=>/Vos bonnes réponses\s: 2 \/ 2/.test(document.getElementById('pub-vote').textContent))),'spectator: running score 2 / 2');
await sleep(600);await h.screenshot({path:path.join(OUT,'public-poll.png')});await s1.screenshot({path:path.join(OUT,'public-phone-answer.png')});
// Question du public
await s1.click('#pub-propose-open');await s1.fill('#pub-q','Quelle planète a les plus beaux anneaux ?');await s1.fill('#pub-a','Saturne');await s1.fill('#pub-by','Léa');
await s1.click('#pub-propose-form button[type=submit]');
check(await waitFor(()=>s1.evaluate(()=>/Merci/.test(document.getElementById('pub-propose-msg').textContent))),'question sent, thanks shown');
check(await waitFor(()=>m.evaluate(()=>/plus beaux anneaux/.test(document.getElementById('public-qs').textContent)&&/Léa/.test(document.getElementById('public-qs').textContent))),'remote lists the question with its author');
check(await h.evaluate(()=>!document.getElementById('public-q')),'nothing on screen before the host decides');
await h.evaluate(()=>startPause());
await m.click('#public-qs >> text=Afficher à l\'écran');
check(await waitFor(()=>h.evaluate(()=>/plus beaux anneaux/.test((document.getElementById('public-q')||{}).textContent||'')&&!/Saturne/.test(document.getElementById('public-q').textContent))),'host shows it on screen, answer hidden');
await m.click('#public-qs >> text=Montrer la réponse');
check(await waitFor(()=>h.evaluate(()=>/Saturne/.test(document.getElementById('public-q').textContent))),'then the answer');
await sleep(500);await h.screenshot({path:path.join(OUT,'public-question.png')});
await m.click('#public-qs >> text=Terminé');
check(await waitFor(()=>h.evaluate(()=>!document.getElementById('public-q')&&publicQs.length===0)),'done: closed and removed from the list');
await h.evaluate(()=>resumeFromPause());
// QCM (quiz personnalisé) : le public répond comme les équipes
const h2=await mk('host2');await h2.goto(B+'/index.html');
await h2.evaluate(()=>{const quiz=QuizFormat.newQuiz();quiz.meta.title='Quiz public';const r=QuizFormat.newRound('qcm');const q=QuizFormat.newQuestion('qcm');q.q='Quelle est la plus grande planète ?';q.choices=[{text:'Jupiter',correct:true},{text:'Mars',correct:false},{text:'Vénus',correct:false},{text:'Terre',correct:false}];r.questions=[q];quiz.rounds=[r];setCustomQuiz(QuizFormat.normalizeQuiz(quiz),new Map(),'file');showHome();});
await h2.click('text=Démarrer');await waitFor(()=>h2.evaluate(()=>peer&&peer.open),40000);const code2=await h2.evaluate(()=>roomCode);
await h2.evaluate(()=>{addTeam('Beta');addTeam('Gamma');});
const s2=await mk('spectator2',true);await s2.goto(`${B}/buzzer.html?code=${code2}`);await s2.click('.public-join');
await waitFor(()=>h2.evaluate(()=>publicConns.size===1));
await h2.evaluate(()=>{applySettings({timer:0});goToRules();startPhase1();});await waitFor(()=>h2.evaluate(()=>currentScreen==='c_intro'));await h2.evaluate(()=>beginCustomRound());
check(await waitFor(()=>s2.evaluate(()=>document.querySelectorAll('.pub-choice').length===4&&/Votre réponse/.test(document.getElementById('pub-vote').textContent))),'QCM: the audience gets the 4 choices');
await s2.click('.pub-choice:has-text("Jupiter")');
await waitFor(()=>h2.evaluate(()=>publicVote&&publicVote.votes.size===1));
await h2.evaluate(()=>{sim.answers['Beta']={value:1,elapsed:1000};revealSim();});
check(await waitFor(()=>s2.evaluate(()=>/Bonne réponse/.test(document.getElementById('pub-vote').textContent)&&/Public : 100 %/.test(document.getElementById('pub-vote').textContent))),'spectator: right answer, audience score');
check(await waitFor(()=>h2.evaluate(()=>/Public\s: 100\s% de bonnes réponses[\s\S]*Équipes\s: 0\s%/.test((document.getElementById('public-result')||{}).textContent||''))),'screen compares the audience (100 %) and the teams (0 %)');
await sleep(700);await h2.screenshot({path:path.join(OUT,'public-result.png')});
// Public fermé dans les paramètres
await h2.evaluate(()=>applySettings({publicVote:0,publicQuestions:0}));
const s3=await mk('spectator3',true);await s3.goto(`${B}/buzzer.html?code=${code2}`);await s3.click('.public-join');
check(await waitFor(()=>s3.evaluate(()=>/public n'est pas ouvert/.test(document.getElementById('login-error').textContent))),'audience closed in the settings: polite refusal');

console.log('Page errors:',errs.length?errs:'none');check(!errs.length,'no page errors');
console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
