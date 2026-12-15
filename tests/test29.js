// Géolocalisation (format, éditeur, partie), aperçu des types au survol, verdict vert / rouge, mort subite et rattrapage en direct
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5631;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(150)}return false}
const OUT=path.join(__dirname,'output');fs.mkdirSync(OUT,{recursive:true});
// Cratère Gale (Curiosity) : lat -4,59°, lon 137,44° → x 0,8818, y 0,5255
const BUILD=`(async()=>{const QF=QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Quiz Géo';
  const r=QF.newRound('geo');r.title='Où est-ce ?';
  const q=QF.newQuestion('geo');q.q='Où Curiosity a-t-il pris cette photo ?';q.map='mars';q.place='Cratère Gale (Curiosity)';q.pin.x=0.8818;q.pin.y=0.5255;q.pin.radius=0.02;q.pin.outer=0.15;q.points=10;q.showNames=true;
  const c=document.createElement('canvas');c.width=320;c.height=200;const g=c.getContext('2d');g.fillStyle='#b5651d';g.fillRect(0,0,320,200);g.fillStyle='#fff';g.fillText('Mars',140,100);
  const blob=await new Promise(res=>c.toBlob(res,'image/png'));q.img='images/clue.png';
  r.questions.push(q);quiz.rounds.push(r);return {quiz,images:new Map([['images/clue.png',blob]])};})()`;
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,mobile)=>{const ctx=await br.newContext(mobile?{viewport:{width:360,height:740}}:{viewport:{width:1366,height:900}});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return page};

// ---------- 1. Format
const e=await mk('editor');await e.goto(B+'/editor.html');
const fmt=await e.evaluate(async b=>{const QF=QuizFormat;const {quiz,images}=await eval(b);const z=await QF.writeQuizZip(quiz,images);const back=(await QF.readQuizZip(new Blob([z]))).quiz;
  const q=back.rounds[0].questions[0];const empty=QF.newQuestion('geo');const custom=QF.newQuestion('geo');custom.map='custom';custom.pin.x=0.5;custom.pin.y=0.5;
  return {type:back.rounds[0].type,map:q.map,place:q.place,names:q.showNames,errors:QF.validateQuiz(back).filter(i=>i.level==='error').length,
    emptyErr:QF.validateQuestion(empty,'geo').some(i=>i.level==='error'),customErr:QF.validateQuestion(custom,'geo').some(i=>/importer la carte/.test(i.msg)),
    full:QF.pinScore(q,{x:0.885,y:0.53}).points,mid:QF.pinScore(q,{x:0.95,y:0.53}).points,none:QF.pinScore(q,{x:0.2,y:0.2}).points,
    answer:QF.answerText(q,'geo'),mixed:QF.MIX_TYPES.includes('geo'),bytes:Array.from(z)};},BUILD);
check(fmt.type==='geo'&&fmt.map==='mars'&&fmt.place==='Cratère Gale (Curiosity)'&&fmt.names,'geo round survives the zip round-trip');
check(fmt.errors===0,'geo quiz validates');
check(fmt.emptyErr&&fmt.customErr,'missing pin / missing imported map are errors');
check(fmt.full===10&&fmt.mid>0&&fmt.mid<10&&fmt.none===0,'gradient scoring on the map: '+[fmt.full,fmt.mid,fmt.none].join('/'));
check(/Gale/.test(fmt.answer)&&fmt.mixed,'answer names the place; available in mixed rounds');

// ---------- 2. Éditeur
await e.evaluate(b=>{(async()=>{const {quiz,images}=await eval(b);const m=new Map();images.forEach((blob,p)=>m.set(p,blob));loadQuiz(quiz,m);navigate(quiz.rounds[0].id);})();},BUILD);
await sleep(500);
const qid=await e.evaluate(()=>state.quiz.rounds[0].questions[0].id);
await e.evaluate(id=>{state.open.add(id);navigate(state.quiz.rounds[0].id);},qid);
check(await waitFor(()=>e.isVisible(`#board-${qid} img[src="assets/maps/mars.jpg"]`)),'editor shows the Mars map');
check(await e.isVisible(`#card-${qid} .geo-names span >> text=Olympus Mons`),'place names drawn on the map when enabled');
await e.selectOption(`select[data-geo-place="${qid}"]`,{label:'Olympus Mons'});
const picked=await e.evaluate(id=>{const q=findQuestion(id).q;return {x:q.pin.x,y:q.pin.y,place:q.place};},qid);
check(Math.abs(picked.x-0.1283)<0.002&&picked.place==='Olympus Mons','known place sets the pin and the name: '+JSON.stringify(picked));
const ov=e.locator(`#board-${qid} .pin-overlay`);await ov.scrollIntoViewIfNeeded();const bb=await ov.boundingBox();
await ov.click({position:{x:bb.width*0.25,y:bb.height*0.5}});
check(await e.evaluate(id=>Math.abs(findQuestion(id).q.pin.x-0.25)<0.01,qid),'clicking the map moves the pin');
await e.screenshot({path:path.join(OUT,'geo-editor.png')});
await e.click(`#card-${qid} .seg button >> text=Ma carte`);
check(await waitFor(()=>e.isVisible(`#card-${qid} >> text=Importer la carte (image)`)),'"Ma carte": import your own map');
await e.click(`#card-${qid} .seg button >> text=Lune`);
check(await waitFor(()=>e.isVisible(`#board-${qid} img[src="assets/maps/lune.jpg"]`)),'switch to the Moon map');
// Aperçu au survol dans une manche mixte
await e.evaluate(()=>{const r=QuizFormat.newRound('mixed');r.title='Mixte';state.quiz.rounds.push(r);navigate(r.id);});
await waitFor(()=>e.isVisible('.add-q-types .type-chip[data-qtype="qcm"]'));
await e.hover('.add-q-types .type-chip[data-qtype="qcm"]');
check(await waitFor(()=>e.isVisible('#type-peek')),'hovering a type shows a preview');
check(await e.evaluate(()=>/QCM/.test(document.querySelector('#type-peek .peek-head').textContent)&&document.querySelectorAll('#type-peek .peek-choices i').length===4&&!!document.querySelector('#type-peek .phone .pv-choice')),'preview: screen and phone of a QCM');
await e.screenshot({path:path.join(OUT,'type-peek.png')});
await e.hover('.add-q-types .type-chip[data-qtype="geo"]');
check(await waitFor(()=>e.evaluate(()=>/Géolocalisation/.test((document.querySelector('#type-peek')||{}).textContent||''))),'preview follows the hovered type');
await e.mouse.move(5,5);
check(await waitFor(()=>e.evaluate(()=>!document.getElementById('type-peek'))),'preview hides when the mouse leaves');

// ---------- 3. Partie
const h=await mk('host');await h.goto(B+'/index.html');
await h.setInputFiles('#quiz-file-input',{name:'geo.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(fmt.bytes)});
check(await waitFor(()=>h.isVisible('.custom-quiz-box >> text=Quiz Géo')),'geo quiz loaded');
await h.click('text=Démarrer');
check(await waitFor(()=>h.evaluate(()=>peer&&peer.open),40000),'room open');
const code=await h.evaluate(()=>roomCode),pin=await h.evaluate(()=>masterPin);
const join=async(n,t)=>{const p=await mk(n,true);await p.goto(`${B}/buzzer.html?code=${code}`);await p.fill('#team-input',t);await p.click('#btn-connect');await waitFor(()=>p.isVisible('#buzzer-screen'),40000);return p};
const a=await join('A','Alpha'),b=await join('B','Beta');
await h.evaluate(()=>{goToRules();startPhase1();beginCustomRound();});
check(await h.evaluate(()=>currentScreen==='sim_q'&&sim.kind==='geo'&&sim.type==='image'),'geo question played as a pin on the map');
check(await waitFor(()=>h.isVisible('.geo-box img.geo-clue')),'host shows the photo to locate');
check(await waitFor(()=>a.isVisible('.ask-pin-board img[src="assets/maps/mars.jpg"]')),'phone loads the map from the site');
check(await a.evaluate(()=>document.querySelectorAll('.ask-geo-names span').length>10),'phone shows the place names');
const tap=async(p,fx,fy)=>{const r=await p.locator('.ask-pin-board img').boundingBox();await p.mouse.click(r.x+r.width*fx,r.y+r.height*fy);};
await tap(a,0.8818,0.5255);await a.screenshot({path:path.join(OUT,'geo-phone.png')});
await a.click('#ask-body >> text=Valider');
await tap(b,0.95,0.56);await b.click('#ask-body >> text=Valider');
await waitFor(()=>h.evaluate(()=>sim.closed));
await h.evaluate(()=>revealSim());
const r1=await h.evaluate(()=>({a:sim.results.Alpha.points,b:sim.results.Beta.points}));
check(r1.a===10&&r1.b>0&&r1.b<10,'closer pin earns more: '+JSON.stringify(r1));
check(await waitFor(()=>h.isVisible('.geo-board .geo-label >> text=Cratère Gale (Curiosity)')),'reveal: map with the place name');
check(await h.evaluate(()=>document.querySelectorAll('.geo-board .team-pin').length===2),'reveal: both teams\' pins');
await h.screenshot({path:path.join(OUT,'geo-host.png')});
await a.close();await b.close();

// ---------- 4. Verdict vert / rouge, mort subite et rattrapage en direct (quiz de base)
const g=await mk('host2');await g.goto(B+'/index.html');
await g.click('text=Démarrer');
check(await waitFor(()=>g.evaluate(()=>peer&&peer.open),40000),'second room open');
const code2=await g.evaluate(()=>roomCode),pin2=await g.evaluate(()=>masterPin);
await g.evaluate(()=>{addTeam('Alpha');addTeam('Beta');addTeam('Gamma');applySettings({timer:0,negative:0,falseStart:0});goToRules();startPhase1();if(readingPhase)endReadingPhase();});
await g.evaluate(()=>{handleIncomingBuzz('Alpha',null);});
await waitFor(()=>g.isVisible('#buzz-popup'));
await g.evaluate(()=>resolveBuzz(true));
check(await g.evaluate(()=>!!document.querySelector('.fx-verdict.ok')&&/Bonne réponse/.test(document.querySelector('.fx-verdict.ok').textContent)&&document.getElementById('buzz-popup').style.display==='none'),'right answer: green flash, real popup closed at once');
await sleep(400);await g.screenshot({path:path.join(OUT,'verdict-ok.png')});
await g.evaluate(()=>goToNextQuestion());
await sleep(300);
// Mort subite sur la question, depuis la télécommande
await g.evaluate(()=>handleMasterCommand({action:'sudden',on:true,scope:'question'}));
check(await g.evaluate(()=>specialsPlusState().suddenRound&&specialsPlusState().suddenScope==='question'),'remote command: sudden death on this question');
await g.evaluate(()=>{handleIncomingBuzz('Beta',null);});
await waitFor(()=>g.isVisible('#buzz-popup'));
await g.evaluate(()=>resolveBuzz(false));
check(await g.evaluate(()=>!!document.querySelector('.fx-verdict.ko')),'wrong answer: red flash');
check(await g.evaluate(()=>specialsPlusState().eliminated.includes('Beta')),'wrong answer eliminates under sudden death');
await g.evaluate(()=>{revealAnswer();goToNextQuestion();});
check(await waitFor(()=>g.evaluate(()=>!specialsPlusState().suddenRound&&!getTeam('Beta').blocked&&inDuel('Beta'))),'next question: sudden death over, Beta plays again');
// Rattrapage sur toute la manche
await g.evaluate(()=>{getTeam('Alpha').score=9;getTeam('Beta').score=5;getTeam('Gamma').score=1;handleMasterCommand({action:'catchup',on:true,scope:'round'});});
check(await g.evaluate(()=>JSON.stringify(specialsPlusState().catchupTeams)==='["Gamma"]'&&!inDuel('Alpha')&&inDuel('Gamma')),'catch-up for the round: only the last team plays');
await g.evaluate(()=>goToNextQuestion());await sleep(300);
check(await g.evaluate(()=>!!specialsPlusState().catchupTeams),'round catch-up survives the next question');
// Télécommande : cartes Mort subite / Rattrapage
const m=await mk('master',true);await m.goto(B+'/master.html');await m.fill('#code-input',code2);await m.fill('#pin-input',pin2);await m.click('text=Connecter');
check(await waitFor(()=>m.isVisible('#master-screen'),40000),'remote joined');
await waitFor(()=>m.isVisible('#tool-specials'));await m.click('#tool-specials');
check(await waitFor(()=>m.isVisible('#sp-catchup >> text=Arrêter')),'remote: catch-up shown as active with a stop button');
check(await m.isVisible('#sp-sudden >> text=Cette question')&&await m.isVisible('#sp-sudden >> text=Toute la manche'),'remote: sudden death for the question or the round');
await m.click('#sp-sudden >> text=Toute la manche');
check(await m.isVisible('#sp-sudden >> text=Confirmer'),'second tap needed to confirm');
await m.click('#sp-sudden >> text=Confirmer');
check(await waitFor(()=>g.evaluate(()=>specialsPlusState().suddenRound&&specialsPlusState().suddenScope==='round')),'remote starts sudden death for the round');
check(await waitFor(()=>m.isVisible('#sp-sudden >> text=Arrêter')),'remote shows it active');
await m.screenshot({path:path.join(OUT,'remote-sudden.png')});
await m.click('#sp-catchup >> text=Arrêter');await m.click('#sp-catchup >> text=Confirmer');
check(await waitFor(()=>g.evaluate(()=>!specialsPlusState().catchupTeams&&inDuel('Alpha'))),'remote stops the catch-up');
console.log('Page errors:',errs.length?errs:'none');check(!errs.length,'no page errors');
console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
