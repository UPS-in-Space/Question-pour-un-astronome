// Composition de la partie : nombre de questions, manches, types d'une manche mixte et répartition des difficultés,
// depuis l'écran de jeu (fenêtre « Composer la partie ») et depuis la télécommande ; quiz personnalisé et quiz de base
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5634;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const SHOTS=path.join(__dirname,'output','shots34');fs.mkdirSync(SHOTS,{recursive:true});

const BUILD=`(()=>{const QF=window.QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Composition';
  const qcm=(t,d)=>{const q=QF.newQuestion('qcm');q.q=t;q.difficulty=d;q.choices=[{text:'Oui',correct:true},{text:'Non',correct:false}];return q;};
  const r1=QF.newRound('qcm');r1.id='rq';r1.title='QCM';for(let i=0;i<12;i++)r1.questions.push(qcm('QCM '+i,1+(i%3)));quiz.rounds.push(r1);
  const r2=QF.newRound('truefalse');r2.id='rv';r2.title='Vrai ou faux';for(let i=0;i<6;i++){const q=QF.newQuestion('truefalse');q.q='VF '+i;q.answer=true;r2.questions.push(q);}quiz.rounds.push(r2);
  const r3=QF.newRound('mixed');r3.id='rm';r3.title='Mixte';
  for(let i=0;i<3;i++){const q=QF.newQuestion('buzzer',true);q.q='Buzz '+i;q.a='A';r3.questions.push(q);}
  for(let i=0;i<3;i++){const q=qcm('MQ '+i,2);q.type='qcm';r3.questions.push(q);}
  for(let i=0;i<2;i++){const q=QF.newQuestion('truefalse',true);q.q='MV '+i;q.answer=false;r3.questions.push(q);}
  quiz.rounds.push(r3);
  const r4=QF.newRound('carte');r4.id='rc';r4.title='À la carte';
  ['Lune','Mars'].forEach(n=>{const t=QF.newTheme(n);for(let i=0;i<5;i++){const q=QF.newQuestion('buzzer');q.q=n+' '+i;q.a='A';q.difficulty=1+(i%3);t.questions.push(q);}r4.themes.push(t);});
  quiz.rounds.push(r4);
  return quiz;})()`;

(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,opts)=>{const ctx=await br.newContext(opts||{});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};

// ---------- Quiz personnalisé
const h=await mk('host',{viewport:{width:1280,height:800}});await h.page.goto(B+'/index.html');
const bytes=await h.page.evaluate(async b=>Array.from(await QuizFormat.writeQuizZip(eval(b),new Map())),BUILD);
await h.page.setInputFiles('#quiz-file-input',{name:'c.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});
await waitFor(()=>h.page.evaluate(()=>!!customGame));
await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));const code=await h.page.evaluate(()=>roomCode),pin=await h.page.evaluate(()=>masterPin);
const p=await mk('phone',{viewport:{width:390,height:800}});await p.page.goto(`${B}/buzzer.html?code=${code}`);await p.page.fill('#team-input','Lyra');await p.page.click('#btn-connect');
await waitFor(()=>p.page.isVisible('#buzzer-screen'));
const m=await mk('master',{viewport:{width:390,height:900}});await m.page.goto(B+'/master.html');await m.page.fill('#code-input',code);await m.page.fill('#pin-input',pin);await m.page.click('text=Connecter');
await waitFor(()=>m.page.isVisible('#master-screen'));
await h.page.evaluate(()=>{applySettings({timer:0});goToRules();});

const model=()=>h.page.evaluate(()=>gameSetupModel());
let md=await model();
check(md&&md.total===26,'initial total = all questions of the quiz ('+(md&&md.total)+')');
check(md&&md.rows.map(r=>r.id).join(',')==='rq,rv,rm,rm|buzzer,rm|qcm,rm|truefalse,rc','rows: rounds, mixed types, à la carte');
// Télécommande connectée : l'écran masque ses boutons (on compose depuis la télécommande) ; on ouvre la fenêtre directement
check(await h.page.evaluate(()=>!!document.querySelector('#main-content .gs-open')),'"Composer la partie" button on the rules screen');

// Fenêtre de l'écran : total −1 puis préréglage
await h.page.evaluate(()=>openGameSetupDialog());
check(await waitFor(()=>h.page.isVisible('#game-setup-dialog .gs-total')),'setup dialog opens');
await h.page.click('#game-setup-dialog .gs-total button[aria-label^="Moins"]');
md=await model();
check(md.total===25,'total −1 from the dialog ('+md.total+')');
await h.page.click('#game-setup-dialog .gs-preset:has-text("Plutôt difficile")');
md=await model();
check(md.preset==='hard'&&md.diff.join()==='10,30,60','difficulty preset applied');
await h.page.screenshot({path:SHOTS+'/dialog.png'});
// Total réduit : répartition au prorata entre les manches
await h.page.evaluate(()=>onGameSetupCommand({op:'total',delta:-15}));
md=await model();
const cnt=id=>md.rows.find(r=>r.id===id).count;
check(md.total===10&&cnt('rq')>=4&&cnt('rv')>=2&&cnt('rm')>=2,'total 10 spread across rounds '+JSON.stringify(md.rows.map(r=>r.id+':'+r.count)));
// Une manche à 0 : retirée de la partie
await h.page.evaluate(()=>onGameSetupCommand({op:'count',id:'rv',delta:-20}));
check(await h.page.evaluate(()=>customGame.quiz.rounds.length===3&&document.querySelectorAll('.rules-grid .rule-card').length===3),'round at 0 removed from the game and the rules');
// Plafond : impossible de retirer toutes les manches
await h.page.evaluate(()=>{['rq','rm','rc'].forEach(id=>onGameSetupCommand({op:'count',id,delta:-50}));});
check(await h.page.evaluate(()=>customGame.quiz.rounds.length>=1),'at least one round always kept');
await h.page.evaluate(()=>onGameSetupCommand({op:'reset'}));
md=await model();
check(md.total===26&&md.preset==='equal'&&!md.touched,'reset back to the quiz as written');

// Télécommande : panneau et commandes
check(await waitFor(()=>m.page.isVisible('#game-setup')),'setup card on the remote');
await m.page.click('#game-setup-fold > summary');
await m.page.click('#game-setup-panel .gs-row:has-text("QCM") button[aria-label^="Moins"]');
check(await waitFor(async()=>(await model()).rows.find(r=>r.id==='rq').count===11),'remote changes a round count');
await m.page.click('#game-setup-panel .gs-preset:has-text("Plutôt difficile")');
check(await waitFor(async()=>(await model()).preset==='hard'),'remote changes the difficulty preset');
await m.page.click('#game-setup-panel .gs-diff.d1 button[aria-label^="Plus"]');
check(await waitFor(async()=>{const x=await model();return x.diff.join()==='20,30,50'&&x.preset==='custom';}),'remote fine-tunes a difficulty, others compensate');
await sleep(300);
await m.page.screenshot({path:SHOTS+'/remote.png',fullPage:true});

// Composition précise puis lancement : QCM 5 questions « plutôt difficile », mixte avec 1 QCM, 2 questions par thème
await h.page.evaluate(()=>{onGameSetupCommand({op:'reset'});onGameSetupCommand({op:'preset',id:'hard'});onGameSetupCommand({op:'count',id:'rq',delta:-7});
  onGameSetupCommand({op:'count',id:'rm|qcm',delta:-2});onGameSetupCommand({op:'count',id:'rc',delta:-3});});
md=await model();
check(cnt('rq')===5&&md.rows.find(r=>r.id==='rm|qcm').count===1&&md.rows.find(r=>r.id==='rm').count===6&&md.rows.find(r=>r.id==='rc').count===2,'precise composition '+JSON.stringify(md.rows.map(r=>r.id+':'+r.count)));
check(await h.page.evaluate(()=>{const s=loadSavedGame();return !!(s&&s.custom&&s.custom.setup&&s.custom.setup.counts.rq===5);}),'composition saved with the game (resume)');
await h.page.evaluate(()=>{startPhase1();beginCustomRound();});
await waitFor(()=>h.page.evaluate(()=>currentPhase==='sim'));
const drawn=await h.page.evaluate(()=>[1,2,3].map(d=>customGame.simList.filter(q=>q.difficulty===d).length));
check(drawn.join()==='0,2,3','QCM round: 5 questions, 0 easy / 2 medium / 3 hard ('+drawn+')');
check(!(await h.page.evaluate(()=>!!gameSetupModel())),'composition locked once the game is launched');
check(await waitFor(async()=>!(await m.page.isVisible('#game-setup'))),'remote card hidden once launched');
const mixed=await h.page.evaluate(()=>{const r=customGame.quiz.rounds.find(x=>x.id==='rm');const list=QuizFormat.orderQuestions(r.questions,r);return {n:list.length,qcm:list.filter(q=>q.type==='qcm').length,played:QuizFormat.playedCount(r)};});
check(mixed.n===6&&mixed.qcm===1&&mixed.played===6,'mixed round: 6 questions with 1 QCM '+JSON.stringify(mixed));

// ---------- Quiz de base
const b=await mk('base',{viewport:{width:1280,height:800}});await b.page.goto(B+'/index.html');
await b.page.click('text=Démarrer');
await waitFor(()=>b.page.evaluate(()=>currentScreen==='teams'));
await b.page.evaluate(()=>{teams.push({name:'Solo',score:0,emoji:'🚀'});goToRules();});
const bm=await b.page.evaluate(()=>gameSetupModel());
check(await b.page.isVisible('.gs-open'),'base quiz: "Composer la partie" button visible without a remote');
await b.page.click('.gs-open');
check(await waitFor(()=>b.page.isVisible('#game-setup-dialog .gs-rows')),'base quiz: dialog opens from the button');
await b.page.screenshot({path:SHOTS+'/base-dialog.png'});
await b.page.click('#gs-close');
check(bm&&bm.rows.map(r=>r.id).join()==='p1,p2,p3','base quiz: three rounds in the composition');
await b.page.evaluate(()=>{onGameSetupCommand({op:'preset',id:'easy'});onGameSetupCommand({op:'count',id:'p1',delta:-5});});
const base=await b.page.evaluate(()=>({n:QUESTIONS.phase1.length,p1:readSettings().p1,easy:QUESTIONS.phase1.filter(q=>q.pts===10).length,hard:QUESTIONS.phase1.filter(q=>q.pts===30).length,txt:document.querySelector('.rules-grid').textContent}));
check(base.n===10&&base.p1===10&&/10 questions/.test(base.txt),'base quiz: qualifications set to 10 questions');
// La banque de base n'a que 5 questions faciles en qualifications : on complète avec la voisine (moyenne)
check(base.easy===5&&base.hard===1,'base quiz: "plutôt facile" draw (5 easy = all, 1 hard) '+JSON.stringify({easy:base.easy,hard:base.hard}));
await b.page.evaluate(()=>onGameSetupCommand({op:'reset'}));

console.log('Page errors:',errs.length?errs:'none');
console.log(fail||errs.length?'SOME FAILED':'ALL PASSED');
await br.close();server.close();process.exit(fail||errs.length?1:0);})().catch(e=>{console.error(e);process.exit(1)});
