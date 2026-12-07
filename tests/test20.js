// v1.1 : une sélection faite sur le téléphone mais pas validée compte quand même à la fin du temps
// (estimation, case de la grille, réponse libre, ordre) ; une sélection effacée ne compte pas.
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5621;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const BUILD=`(()=>{const QF=window.QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Sélections non validées';
  const add=(type,fill)=>{const r=QF.newRound(type);r.settings.duration=4;fill(r);quiz.rounds.push(r);};
  add('estimate',r=>{const q=QF.newQuestion('estimate');q.q='Combien ?';q.value=40;q.unit='';r.questions.push(q);});
  add('image',r=>{const q=QF.newQuestion('image');q.q='Quelle case ?';q.variant='grid';q.grid={rows:2,cols:2,cells:[1]};r.questions.push(q);});
  add('text',r=>{const q=QF.newQuestion('text');q.q='Planète rouge ?';q.a='Mars';r.questions.push(q);});
  add('order',r=>{const q=QF.newQuestion('order');q.q='Dans l\\'ordre';q.items=['Un','Deux','Trois'];r.questions.push(q);});
  return quiz;})()`;
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async n=>{const ctx=await br.newContext();const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};
const h=await mk('host');await h.page.goto(B+'/index.html');
const bytes=await h.page.evaluate(async b=>Array.from(await QuizFormat.writeQuizZip(eval(b),new Map())),BUILD);
await h.page.setInputFiles('#quiz-file-input',{name:'t.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});
await waitFor(()=>h.page.evaluate(()=>!!customGame));await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));const code=await h.page.evaluate(()=>roomCode);
const join=async(l,t)=>{const p=await mk(l);await p.page.setViewportSize({width:390,height:800});await p.page.goto(`${B}/buzzer.html?code=${code}`);await p.page.fill('#team-input',t);await p.page.click('#btn-connect');await waitFor(()=>p.page.isVisible('#buzzer-screen'));return p};
const c=await join('C','Gamma'),d=await join('D','Delta');
await h.page.evaluate(()=>{applySettings({timer:0});goToRules();startPhase1();});
await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_intro'));
const closed=()=>waitFor(()=>h.page.evaluate(()=>sim&&sim.closed),12000);
const answers=()=>h.page.evaluate(()=>JSON.parse(JSON.stringify(sim.answers)));
const next=async()=>{await h.page.evaluate(()=>revealSim());await h.page.evaluate(()=>skipQuestion());await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_end'));await h.page.evaluate(()=>{nextCustomRound();beginCustomRound();});};

// ---------- Estimation : Gamma tape sans valider, Delta valide
await h.page.evaluate(()=>beginCustomRound());
await waitFor(()=>c.page.isVisible('.ask-estimate input'));await waitFor(()=>d.page.isVisible('.ask-estimate input'));
await c.page.fill('.ask-estimate input','42');
await d.page.fill('.ask-estimate input','39');await d.page.click('#ask-body .btn-primary');
check(await waitFor(()=>h.page.evaluate(()=>!!sim.answers.Delta)),'validated answer received');
check(await h.page.evaluate(()=>!sim.answers.Gamma&&!sim.closed),'unvalidated selection is not an answer while time runs');
check(await waitFor(()=>h.page.evaluate(()=>extrasMasterInfo().drafting.join()==='Gamma'),3000),'remote info lists the team that selected without validating');
check(await closed(),'question closes at the end of the timer');
let a=await answers();
check(a.Gamma&&a.Gamma.value===42&&a.Gamma.auto===true,'unvalidated estimate kept at the end ('+JSON.stringify(a.Gamma)+')');
check(a.Delta&&a.Delta.value===39&&!a.Delta.auto,'validated estimate unchanged');
check(await waitFor(()=>c.page.evaluate(()=>/Réponse prise en compte/.test(document.getElementById('ask-body').textContent))),'phone says the selection was kept');
check(await d.page.evaluate(()=>/Réponse envoyée/.test(document.getElementById('ask-body').textContent)),'validating phone unchanged');
await next();

// ---------- Grille : Gamma touche une case, Delta touche puis rien d'autre ; personne ne valide
await waitFor(()=>c.page.isVisible('.ask-cell'));await waitFor(()=>d.page.isVisible('.ask-cell'));
await c.page.click('.ask-cell >> nth=1');await d.page.click('.ask-cell >> nth=3');await c.page.click('.ask-cell >> nth=2');
check(await closed(),'grid closes');
a=await answers();
check(a.Gamma&&a.Gamma.value===2&&a.Delta&&a.Delta.value===3,'last touched cell kept for each team ('+JSON.stringify(a)+')');
await next();

// ---------- Réponse libre : Gamma tape sans valider ; Delta tape puis efface
await waitFor(()=>c.page.isVisible('input.ask-text'));await waitFor(()=>d.page.isVisible('input.ask-text'));
await c.page.fill('input.ask-text','Mars');await d.page.fill('input.ask-text','Vénus');await sleep(300);await d.page.fill('input.ask-text','');
check(await closed(),'text closes');
a=await answers();
check(a.Gamma&&a.Gamma.value==='Mars'&&!a.Delta,'typed text kept; erased text gives no answer ('+JSON.stringify(a)+')');
check(await waitFor(()=>d.page.evaluate(()=>/Temps écoulé/.test(document.getElementById('ask-body').textContent))),'phone without selection says time is up');
await next();

// ---------- Ordre : Gamma classe tout sans valider ; Delta n'en classe que deux (incomplet : ne compte pas)
await waitFor(()=>c.page.isVisible('.ask-order-item'));await waitFor(()=>d.page.isVisible('.ask-order-item'));
for(const t of ['Trois','Un','Deux'])await c.page.click(`.ask-order-pool .ask-order-item:has-text("${t}")`);
for(const t of ['Un','Deux'])await d.page.click(`.ask-order-pool .ask-order-item:has-text("${t}")`);
check(await closed(),'order closes');
a=await answers();
check(a.Gamma&&Array.isArray(a.Gamma.value)&&a.Gamma.value.length===3&&!a.Delta,'complete order kept, incomplete one ignored ('+JSON.stringify(a)+')');

check(errs.length===0,'no page errors '+errs.join(' | '));
await br.close();server.close();console.log(fail?fail+' FAILED':'ALL PASSED');process.exit(fail?1:0);})();
