// v1.1 (3/n) : nouveaux types - intrus, ligne du temps (frise, points selon l'écart), vrai/faux en rafale ;
// dans une manche mixte, et dans l'éditeur (formulaires, CSV)
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5618;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const OUT=path.join(__dirname,'output','shots17');fs.mkdirSync(OUT,{recursive:true});
const BUILD=`(()=>{const QF=window.QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Nouveaux types';
  const add=(type,title,fill)=>{const r=QF.newRound(type);r.title=title;fill(r);quiz.rounds.push(r);return r;};
  add('intrus','Intrus',r=>{r.settings.shuffleChoices=false;const q=QF.newQuestion('intrus');q.q='Lequel n\\'est pas une planète ?';q.choices=[{text:'Mars',correct:false},{text:'Pluton',correct:true},{text:'Vénus',correct:false},{text:'Saturne',correct:false}];r.questions.push(q);});
  add('timeline','Frise',r=>{const q=QF.newQuestion('timeline');q.q='Premiers pas sur la Lune ?';q.value=1969;q.min=1900;q.max=2030;q.scoring.tolerance=20;q.points=10;r.questions.push(q);});
  add('rafale','Rafale',r=>{const q=QF.newQuestion('rafale');q.q='Vrai ou faux ?';q.statements=[{text:'Mars est rouge',answer:true},{text:'La Lune est une étoile',answer:false},{text:'Jupiter est une géante',answer:true}];r.questions.push(q);});
  add('mixed','Mixte',r=>{const q=QF.newQuestion('intrus',true);q.q='Intrus ?';q.choices=[{text:'Io',correct:false},{text:'Europe',correct:false},{text:'Titan',correct:true}];r.questions.push(q);});
  return quiz;})()`;
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async n=>{const ctx=await br.newContext();const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};
const h=await mk('host');await h.page.goto(B+'/index.html');
const info=await h.page.evaluate(async b=>{const quiz=eval(b);const z=await QuizFormat.writeQuizZip(quiz,new Map());const back=await QuizFormat.readQuizZip(z);
  return {bytes:Array.from(z),issues:QuizFormat.validateQuiz(back.quiz,()=>true).filter(i=>i.level==='error').map(i=>i.msg),tl:back.quiz.rounds[1].questions[0],rf:back.quiz.rounds[2].questions[0].statements.length,
    bad:QuizFormat.validateQuestion(Object.assign(QuizFormat.newQuestion('intrus'),{q:'x'}),'intrus').map(i=>i.msg)};},BUILD);
check(info.issues.length===0,'quiz with intrus / timeline / rafale is valid '+JSON.stringify(info.issues));
check(info.tl.value===1969&&info.tl.min===1900&&info.tl.scoring.mode==='gradient'&&info.tl.scoring.tolerance===20,'timeline fields kept in the zip');
check(info.rf===3,'rafale statements kept');
check(info.bad.some(m=>/intrus/.test(m)),'empty intrus flagged');
await h.page.setInputFiles('#quiz-file-input',{name:'t.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(info.bytes)});
await waitFor(()=>h.page.evaluate(()=>!!customGame));await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));const code=await h.page.evaluate(()=>roomCode);
const join=async(l,t)=>{const p=await mk(l);await p.page.setViewportSize({width:390,height:800});await p.page.goto(`${B}/buzzer.html?code=${code}`);await p.page.fill('#team-input',t);await p.page.click('#btn-connect');await waitFor(()=>p.page.isVisible('#buzzer-screen'));return p};
const c=await join('C','Gamma'),d=await join('D','Delta');
await h.page.evaluate(()=>{applySettings({timer:0});goToRules();startPhase1();});
await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_intro'));
const next=async()=>{await h.page.evaluate(()=>skipQuestion());await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_end'));await h.page.evaluate(()=>{nextCustomRound();beginCustomRound();});};

// ---------- Intrus (moteur QCM)
await h.page.evaluate(()=>beginCustomRound());
check(await waitFor(()=>c.page.evaluate(()=>document.querySelectorAll('.ask-choice').length===4)),'intrus: 4 choices on the phone');
check(await c.page.evaluate(()=>/^Intrus/.test(document.getElementById('ask-kind').textContent)),'phone says « Intrus »');
check(await h.page.evaluate(()=>/Intrus/.test(document.querySelector('.q-team').textContent)),'host says « Intrus »');
await c.page.click('.ask-choice:has-text("Pluton")');await d.page.click('.ask-choice:has-text("Mars")');
await waitFor(()=>h.page.evaluate(()=>sim.closed));await h.page.evaluate(()=>revealSim());
const it=await h.page.evaluate(()=>({g:sim.results.Gamma,d:sim.results.Delta,a:document.querySelector('#answer .answer-main').textContent}));
check(it.g.correct&&it.g.points>0&&!it.d.correct,'intrus scored');
check(it.a==='Pluton','intrus answer shown');
await next();

// ---------- Ligne du temps
check(await waitFor(()=>c.page.isVisible('.ask-range')),'timeline: slider on the phone');
await c.page.fill('.ask-estimate input','1969');await c.page.click('#ask-body .btn-primary');
await d.page.evaluate(()=>{const r=document.querySelector('.ask-range');r.value='1979';r.dispatchEvent(new Event('input'));});
check(await d.page.evaluate(()=>document.querySelector('.ask-estimate input').value==='1979'),'slider fills the year');
await d.page.click('#ask-body .btn-primary');
await waitFor(()=>h.page.evaluate(()=>sim.closed));await h.page.evaluate(()=>revealSim());
const tl=await h.page.evaluate(()=>({g:sim.results.Gamma,d:sim.results.Delta,marks:document.querySelectorAll('.timeline .tl-team').length,right:!!document.querySelector('.tl-right'),a:document.querySelector('#answer .answer-main').textContent}));
check(tl.g.points===10&&tl.d.points===5,'timeline points by distance: exact 10, 10 years off 5 ('+tl.g.points+', '+tl.d.points+')');
check(tl.marks===2&&tl.right,'timeline drawn with the teams');
check(tl.a==='1969','year shown without thousands separator');
await h.page.screenshot({path:path.join(OUT,'timeline.png')});
await next();

// ---------- Rafale
check(await waitFor(()=>c.page.isVisible('.rafale-text')),'rafale on the phone');
check(await c.page.evaluate(()=>document.querySelector('.rafale-count').textContent==='1 / 3'),'rafale counter');
await c.page.click('.ask-choice:has-text("Vrai")');
check(await waitFor(()=>c.page.evaluate(()=>document.querySelector('.rafale-text').textContent==='La Lune est une étoile')),'next statement after a tap');
check(await waitFor(()=>h.page.evaluate(()=>sim.answers.Gamma&&sim.answers.Gamma.value[0]===true&&sim.answers.Gamma.value[1]===null)),'partial answers reach the host');
check(await h.page.evaluate(()=>!sim.closed),'partial answers do not close the question');
await c.page.click('.ask-choice:has-text("Faux")');await c.page.click('.ask-choice:has-text("Vrai")');
check(await waitFor(()=>c.page.evaluate(()=>{const b=document.querySelector('#ask-body.ask-done');return !!b&&/Réponses? envoyées?/.test(b.textContent);})),'phone done after the last statement');
await d.page.click('.ask-choice:has-text("Faux")');await d.page.click('.ask-choice:has-text("Faux")');
// Delta n'a pas fini : on révèle (2 réponses sur 3)
await h.page.evaluate(()=>revealSim());
const rf=await h.page.evaluate(()=>({g:sim.results.Gamma,d:sim.results.Delta,P:QuizFormat.questionPoints(sim.q),rows:document.querySelectorAll('.rafale-list li').length}));
check(rf.g.points===rf.P&&rf.g.correct,'rafale: 3/3 → all the points ('+rf.g.points+')');
check(rf.d.points===Math.round(rf.P/3)&&!rf.d.correct,'rafale: unfinished, 1 good of 3 → a third of the points ('+rf.d.points+')');
check(rf.rows===3,'statements listed with the answers');
await h.page.screenshot({path:path.join(OUT,'rafale.png')});
await c.page.screenshot({path:path.join(OUT,'phone-rafale.png')});
await next();

// ---------- Manche mixte : intrus
check(await waitFor(()=>c.page.evaluate(()=>document.querySelectorAll('.ask-choice').length===3&&/^Intrus/.test(document.getElementById('ask-kind').textContent))),'mixed round plays an intrus question');

// ---------- Éditeur
const e=await mk('editor');await e.page.setViewportSize({width:1300,height:900});await e.page.goto(B+'/editor.html');await e.page.evaluate(()=>localStorage.setItem('qpa_ed_alltypes','1'));
await e.page.evaluate(()=>indexedDB.deleteDatabase('qpa-editor'));await e.page.reload();
await e.page.click('.ed-sidebar >> text=Ajouter une manche');
check(await e.page.isVisible('.type-card[data-type="timeline"] .type-sketch'),'type picker shows the new types with a sketch');
await e.page.hover('.type-card[data-type="geo"]');
check(await waitFor(()=>e.page.evaluate(()=>/Géolocalisation/.test(document.querySelector('.tp-preview .peek-head').textContent)&&!!document.querySelector('.tp-preview .peek-phone'))),'type picker: hovered type shown large with screen and phone');
check(await e.page.evaluate(()=>document.querySelectorAll('.tp-group').length===5),'type picker: types sorted into families');
await e.page.click('.type-card[data-type="rafale"]');
await e.page.click('[data-act="add-question"]');
await e.page.fill('.q-card.open .rafale-row >> nth=0 >> input','Le Soleil est une étoile');
await e.page.click('.q-card.open [data-act="rafale-toggle"] >> nth=1');
await e.page.click('.q-card.open [data-act="rafale-add"]');
check(await e.page.evaluate(()=>{const q=state.quiz.rounds[0].questions[0];return q.statements.length===4&&q.statements[0].text==='Le Soleil est une étoile'&&q.statements[1].answer===true;}),'rafale editor: text, toggle, add');
await e.page.click('.ed-sidebar >> text=Ajouter une manche');await e.page.click('.type-card[data-type="intrus"]');
await e.page.click('[data-act="add-question"]');
await e.page.click('.q-card.open [data-act="choice-correct"] >> nth=2');
check(await e.page.evaluate(()=>state.quiz.rounds[1].questions[0].choices.map(c=>c.correct).join()==='false,false,true,false'),'intrus editor: only one intrus');
await e.page.click('#btn-more');await e.page.click('#btn-csv');
await e.page.fill('#csv-text','Premier satellite ? ; 1957');await e.page.selectOption('#csv-round','new:timeline');await e.page.click('[data-act="csv-import"]');
check(await waitFor(()=>e.page.evaluate(()=>state.quiz.rounds[2]&&state.quiz.rounds[2].questions[0].value===1957)),'CSV into a timeline round');
await e.page.click('[data-act="q-preview"]');await e.page.click('text=Afficher la réponse');
check(await e.page.isVisible('.pv-axis b >> text=1957'),'timeline preview');

check(!errs.length,'no page errors '+errs.join(' | '));
await br.close();server.close();console.log(fail?`${fail} FAILED`:'ALL PASSED');process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
