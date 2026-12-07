// Test rapide sous Firefox (le reste de la suite tourne sous Edge / Chrome) : écran, téléphone, télécommande,
// buzz, question sur téléphone, éditeur. Firefox de Playwright : npx playwright-core install firefox
// Lancement : node firefox.js (pas inclus dans « npm test », job séparé dans .github/workflows/tests.yml)
const http=require('http'),fs=require('fs'),path=require('path');const {firefox}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5630;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json','.webmanifest':'application/manifest+json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=20000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(200)}return false}
const BUILD=`(()=>{const QF=window.QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Firefox';
  const r1=QF.newRound('buzzer');const q1=QF.newQuestion('buzzer');q1.q='Planète rouge ?';q1.a='Mars';r1.questions.push(q1);quiz.rounds.push(r1);
  const r2=QF.newRound('qcm');r2.settings.duration=15;const q2=QF.newQuestion('qcm');q2.q='Plus grosse planète ?';q2.choices=[{text:'Jupiter',correct:true},{text:'Mars',correct:false},{text:'Vénus',correct:false}];r2.questions.push(q2);quiz.rounds.push(r2);
  return quiz;})()`;
(async()=>{
  // Pas d'adresses .local masquées : les deux contextes se trouvent directement sur cette machine
  const br=await firefox.launch({headless:true,firefoxUserPrefs:{'media.peerconnection.ice.obfuscate_host_addresses':false,'media.navigator.permission.disabled':true}});
  const errs=[];
  const mk=async(n,mobile)=>{const ctx=await br.newContext(mobile?{viewport:{width:390,height:800}}:{});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return page};
  const h=await mk('host');await h.goto(B+'/index.html');
  const bytes=await h.evaluate(async b=>Array.from(await QuizFormat.writeQuizZip(eval(b),new Map())),BUILD);
  await h.setInputFiles('#quiz-file-input',{name:'ff.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});
  check(await waitFor(()=>h.evaluate(()=>!!customGame)),'quiz zip read in Firefox');
  await h.click('text=Démarrer');
  check(await waitFor(()=>h.evaluate(()=>peer&&peer.open),40000),'room opened');
  const code=await h.evaluate(()=>roomCode),pin=await h.evaluate(()=>masterPin);
  const phone=await mk('phone',true);await phone.goto(`${B}/buzzer.html?code=${code}`);await phone.fill('#team-input','Renard');await phone.click('#btn-connect');
  check(await waitFor(()=>phone.isVisible('#buzzer-screen'),40000),'Firefox phone joined');
  const m=await mk('master',true);await m.goto(B+'/master.html');await m.fill('#code-input',code);await m.fill('#pin-input',pin);await m.click('text=Connecter');
  check(await waitFor(()=>m.isVisible('#master-screen'),40000),'Firefox remote joined');
  await h.evaluate(()=>{applySettings({timer:0});goToRules();startPhase1();beginCustomRound();});
  check(await waitFor(async()=>(await phone.getAttribute('#big-buzzer','class'))==='buzzer-ready'),'buzzer unlocked');
  await phone.dispatchEvent('#big-buzzer','mousedown');
  check(await waitFor(()=>h.evaluate(()=>currentBuzzedTeam==='Renard')),'buzz received by the screen');
  check(await waitFor(()=>m.isVisible('#buzz-overlay .btn-ok')),'remote shows the buzz');
  await m.click('#buzz-overlay .btn-ok');
  check(await waitFor(()=>h.evaluate(()=>teams[0].score>0)),'remote validated the answer');
  await h.evaluate(()=>{skipQuestion();});
  await waitFor(()=>h.evaluate(()=>currentScreen==='c_end'));await h.evaluate(()=>{nextCustomRound();beginCustomRound();});
  check(await waitFor(()=>phone.isVisible('#ask-body .ask-choice, #ask-body button')),'phone shows the choices');
  await phone.click('#ask-body button >> nth=0');
  check(await waitFor(()=>h.evaluate(()=>!!(sim&&sim.answers.Renard))),'phone answer received');
  const ed=await mk('editor');await ed.goto(B+'/editor.html');
  check(await waitFor(()=>ed.evaluate(()=>typeof state!=='undefined'&&!!state.quiz)),'editor loads');
  console.log('Page errors:',errs.length?errs:'none');check(!errs.length,'no page errors');
  console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(2)});
