// Carte du ciel : format, éditeur (catalogue, clic, vue des joueurs), téléphone (champ fixe et carte libre), points (dégradé, le plus proche)
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5628;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(150)}return false}
const OUT=path.join(__dirname,'output');fs.mkdirSync(OUT,{recursive:true});
// Véga (RA 279,23°, Déc +38,78°) ; Bételgeuse (RA 88,79°, Déc +7,41°)
const BUILD=`(()=>{const QF=QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Quiz Ciel';
  const r=QF.newRound('sky');r.title='Le ciel';
  const q1=QF.newQuestion('sky');q1.q='Placez Véga';q1.target={ra:279.23,dec:38.78,name:'Véga'};q1.view={mode:'fixed',ra:279.23,dec:38.78,fov:40};q1.scoring={mode:'gradient',radius:3,outer:20};q1.points=10;r.questions.push(q1);
  const q2=QF.newQuestion('sky');q2.q='Placez Bételgeuse';q2.target={ra:88.79,dec:7.41,name:'Bételgeuse'};q2.view={mode:'free',ra:88.79,dec:7.41,fov:60};q2.scoring={mode:'closest',radius:4,outer:25};q2.points=2;r.questions.push(q2);
  quiz.rounds.push(r);return quiz;})()`;
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,mobile)=>{const ctx=await br.newContext(mobile?{viewport:{width:360,height:740},hasTouch:false}:{viewport:{width:1280,height:900}});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return page};

// ---------- 1. Format
const e=await mk('editor');await e.goto(B+'/editor.html');
const fmt=await e.evaluate(async b=>{const QF=QuizFormat;const quiz=eval(b);const z=await QF.writeQuizZip(quiz,new Map());const back=(await QF.readQuizZip(new Blob([z]))).quiz;
  const q=back.rounds[0].questions[0];const empty=QF.newQuestion('sky');
  const far=JSON.parse(JSON.stringify(q));far.view={mode:'fixed',ra:0,dec:-60,fov:30};
  return {type:back.rounds[0].type,view:q.view.mode,target:q.target.name,errors:QF.validateQuiz(back).filter(i=>i.level==='error').length,
    emptyErr:QF.validateQuestion(empty,'sky').some(i=>i.level==='error'),farWarn:QF.validateQuestion(far,'sky').some(i=>i.level==='warning'),
    full:QF.skyScore(q,{ra:279.5,dec:38.9}).points,mid:QF.skyScore(q,{ra:279.23,dec:50}).points,none:QF.skyScore(q,{ra:279.23,dec:70}).points,
    answer:QF.answerText(q,'sky'),bytes:Array.from(z)};},BUILD);
check(fmt.type==='sky'&&fmt.view==='fixed'&&fmt.target==='Véga','sky round survives the zip round-trip');
check(fmt.errors===0,'sky quiz validates');
check(fmt.emptyErr,'a sky question without a position is an error');
check(fmt.farWarn,'warning when the target is outside the fixed field');
check(fmt.full===10&&fmt.mid>0&&fmt.mid<10&&fmt.none===0,'gradient scoring: '+[fmt.full,fmt.mid,fmt.none].join('/'));
check(/Véga/.test(fmt.answer),'answer text names the object');

// ---------- 2. Éditeur
await e.evaluate(b=>{const quiz=eval(b);loadQuiz(quiz,new Map());navigate(quiz.rounds[0].id);},BUILD);
await e.evaluate(()=>{const r=state.quiz.rounds[0];const q=QuizFormat.newQuestion('sky');r.questions.push(q);state.open.add(q.id);navigate(r.id);window.__qid=q.id;});
const qid=await e.evaluate(()=>window.__qid);
check(await waitFor(()=>e.isVisible(`canvas[data-sky-q="${qid}"][data-sky-mode="edit"]`)),'editor shows an interactive sky map');
await e.fill(`[data-sky-search="${qid}"]`,'NGC 7000');
check(await waitFor(()=>e.isVisible(`[data-sky-results="${qid}"] button`)),'catalogue search finds NGC objects');
await e.fill(`[data-sky-search="${qid}"]`,'andromede');
await waitFor(()=>e.isVisible(`[data-sky-results="${qid}"] >> text=M31`));
await e.click(`[data-sky-results="${qid}"] button >> text=M31`);
const picked=await e.evaluate(id=>{const q=findQuestion(id).q;return {ra:q.target.ra,dec:q.target.dec,name:q.target.name,q:q.q};},qid);
check(Math.abs(picked.ra-10.68)<0.2&&Math.abs(picked.dec-41.27)<0.2&&picked.name==="Galaxie d'Andromède (M31)",'picking M31 sets the target: '+JSON.stringify(picked));
check(/Placez .*Androm.* sur la carte du ciel/.test(picked.q),'question text filled in when empty');
// Clic sur la carte : position libre
await waitFor(()=>e.isVisible(`canvas[data-sky-q="${qid}"]`));await sleep(300);
const cb=await e.locator(`canvas[data-sky-q="${qid}"][data-sky-mode="edit"]`).boundingBox();
await e.mouse.click(cb.x+cb.width*0.5+40,cb.y+cb.height*0.5);
const clicked=await e.evaluate(id=>{const q=findQuestion(id).q;return {ra:q.target.ra,name:q.target.name};},qid);
check(clicked.ra!==picked.ra&&clicked.name==='','clicking the map places a free position');
check(await e.evaluate(id=>/position libre/.test(document.querySelector(`[data-sky-chosen="${id}"]`).textContent),qid),'chosen position shown under the search');
// Vue du joueur : champ fixe, puis « utiliser cette vue »
await e.click(`#card-${qid} .seg button >> text=Champ fixe`);
check(await e.evaluate(id=>findQuestion(id).q.view.mode==='fixed',qid),'fixed field mode');
await e.evaluate(id=>skyEditorViews.set(id,{ra:12,dec:40,fov:33.4}),qid);
await e.click(`#card-${qid} >> text=Utiliser cette vue pour les joueurs`);
check(await e.evaluate(id=>{const v=findQuestion(id).q.view;return v.ra===12&&v.dec===40&&v.fov===33;},qid),'"use this view" stores the field');
// Ce qui est dessiné, points
await e.click(`#card-${qid} .seg button >> text=Le plus proche`);
check(await e.evaluate(id=>findQuestion(id).q.scoring.mode==='closest'&&!document.querySelector(`#card-${id} input[data-path="scoring.outer"]`),qid),'closest mode hides the zone fields');
await e.click(`#card-${qid} .seg button >> text=Dégradé de points`);
check(await e.isVisible(`#card-${qid} input[data-path="scoring.outer"]`),'gradient mode shows the outer limit');
const lines=e.locator(`#card-${qid} input[data-path="show.lines"]`);
await lines.uncheck();
check(await e.evaluate(id=>findQuestion(id).q.show.lines===false,qid),'constellation lines can be hidden');
check(await e.isVisible(`#card-${qid} >> text=Catalogue NGC`),'NGC option offered');
await e.screenshot({path:path.join(OUT,'sky-editor.png'),fullPage:false});
// Aperçu
await e.evaluate(id=>showPreview(id,true),qid);
check(await waitFor(()=>e.isVisible('canvas[data-sky-q][data-sky-mode="reveal"]')),'preview shows the sky map');

// ---------- 3. Partie
const h=await mk('host');await h.goto(B+'/index.html');
await h.setInputFiles('#quiz-file-input',{name:'ciel.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(fmt.bytes)});
check(await waitFor(()=>h.isVisible('.custom-quiz-box >> text=Quiz Ciel')),'sky quiz loaded on the game screen');
await h.click('text=Démarrer');
await waitFor(()=>h.evaluate(()=>peer&&peer.open),40000);const code=await h.evaluate(()=>roomCode);
const join=async(n,t)=>{const p=await mk(n,true);await p.goto(`${B}/buzzer.html?code=${code}`);await p.fill('#team-input',t);await p.click('#btn-connect');await waitFor(()=>p.isVisible('#buzzer-screen'),40000);return p};
const a=await join('A','Alpha'),b=await join('B','Beta');
await h.evaluate(()=>{goToRules();startPhase1();beginCustomRound();});
check(await h.evaluate(()=>currentScreen==='sim_q'&&sim.type==='sky'),'sky question on the game screen');
check(await waitFor(()=>a.isVisible('.ask-sky canvas')),'phone shows the sky map');
check(await a.evaluate(()=>!document.querySelector('.ask-sky-tools')||getComputedStyle(document.querySelector('.ask-sky-tools')).display==='none'||!document.querySelector('.ask-sky-tools button')),'fixed field: no zoom buttons');
await sleep(400);
const tap=async(p,dx,dy)=>{const bb=await p.locator('.ask-sky canvas').boundingBox();await p.mouse.click(bb.x+bb.width/2+dx,bb.y+bb.height/2+dy);};
await tap(a,0,0);await a.screenshot({path:path.join(OUT,'sky-phone.png')});
await a.click('#ask-body >> text=Valider');
await tap(b,0,-50);await b.click('#ask-body >> text=Valider');
await waitFor(()=>h.evaluate(()=>sim.closed));
await h.evaluate(()=>revealSim());
const r1=await h.evaluate(()=>({a:sim.results.Alpha.points,b:sim.results.Beta.points}));
check(r1.a===10,'tap on the target gets full points: '+r1.a);
check(r1.b>0&&r1.b<10,'tap further away gets partial points: '+r1.b);
check(await waitFor(()=>h.isVisible('.sky-board canvas'))&&await h.isVisible('.sky-ranking'),'host shows the map with ranking');
await h.screenshot({path:path.join(OUT,'sky-host.png')});
await h.evaluate(()=>goToNextQuestion());
// Carte libre, le plus proche
check(await waitFor(()=>a.evaluate(()=>!!document.querySelector('.ask-sky canvas')&&/Bételgeuse/.test(document.body.textContent))),'second question on the phone');
check(await a.isVisible('.ask-sky button[aria-label="Zoomer"]'),'free map: zoom buttons');
await a.click('.ask-sky button[aria-label="Zoomer"]');await sleep(200);
await tap(a,0,0);await a.click('#ask-body >> text=Valider');
await tap(b,60,60);await b.click('#ask-body >> text=Valider');
await waitFor(()=>h.evaluate(()=>sim.closed));
await h.evaluate(()=>revealSim());
const r2=await h.evaluate(()=>({a:sim.results.Alpha.points,b:sim.results.Beta.points}));
check(r2.a===2&&r2.b===0,'closest answer wins: '+JSON.stringify(r2));
console.log('Page errors:',errs.length?errs:'none');check(!errs.length,'no page errors');
console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
