// v1.0 : passer une question, blocage du code télécommande, notes de l'animateur, rejouer,
// À propos et logo de l'association, test de connexion, barre de temps, navigateurs, conseils de connexion
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5614;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const BUILD=`(async()=>{const QF=window.QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Quiz v1';
  const r=QF.newRound('buzzer');r.title='Manche 1';
  ['Un','Deux','Trois','Quatre'].forEach((t,i)=>{const q=QF.newQuestion('buzzer');q.q='Question '+t+' ?';q.a='Réponse '+t;if(i===0)q.notes='Note secrète : accepter Pluton';r.questions.push(q);});
  quiz.rounds.push(r);return quiz;})()`;
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,opt)=>{const ctx=await br.newContext(opt||{});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};
const e=await mk('editor');await e.page.goto(B+'/editor.html');
const bytes=await e.page.evaluate(async b=>{const quiz=await eval(b);return Array.from(await QuizFormat.writeQuizZip(quiz,new Map()));},BUILD);
check(await e.page.evaluate(()=>window.QPA_COMPAT&&window.QPA_COMPAT.ok),'editor: browser check passes');
await e.page.click('#btn-more');await e.page.click('#ed-more >> text=À propos');check(await e.page.isVisible('#about-overlay >> text=UPS in Space'),'editor: About overlay');

// Écran de jeu : logo de l'association, À propos
const h=await mk('host');await h.page.goto(B+'/index.html');
check(await h.page.evaluate(()=>window.QPA_COMPAT.ok),'host: browser check passes');
// Logo : affiché si le fichier existe, sinon retiré proprement (pas d'image cassée)
const logoFile=fs.existsSync(path.join(ROOT,'assets','ups-in-space.png'));await sleep(500);
check(await h.page.evaluate(f=>{const i=document.querySelector('.assoc-head-logo');return f?!!(i&&i.complete&&i.naturalWidth>0):!i;},logoFile),'host: association logo in header'+(logoFile?'':' (file missing: image removed)'));
await h.page.evaluate(()=>QPA.openAbout());
check(await h.page.isVisible('#about-overlay >> text=GNU AGPL-3.0'),'About: licence');
check(await h.page.isVisible('#about-overlay >> text=UPS in Space')&&!(await h.page.evaluate(()=>/Nathan/.test(document.getElementById('about-overlay').textContent))),'About: credit (association only)');
await h.page.keyboard.press('Escape');check(!(await h.page.isVisible('#about-overlay')),'About closes with Escape');

// Barre de temps : suit le minuteur à chaque image (pas de transition CSS qui saccade)
const bars=await h.page.evaluate(async()=>{
  document.body.insertAdjacentHTML('beforeend','<div id="q-timer" class="q-timer" style="position:fixed;top:0;left:0;right:0"><div class="q-timer-track"><span class="q-timer-fill"></span></div><span class="q-timer-num"></span></div>');
  const f=document.querySelector('#q-timer .q-timer-fill');
  const m=()=>new DOMMatrix(getComputedStyle(f).transform).a;
  setTimerBar(f,0.3);const a=m();setTimerBar(f,0.9);const b=m();
  qTimer.total=30;qTimer.running=true;qTimer.deadline=performance.now()+15000;
  const seen=new Set();await new Promise(r=>{const t0=performance.now();(function s(){seen.add(f.style.transform);if(performance.now()-t0<500)requestAnimationFrame(s);else r();})();});
  const c=m();qTimer.total=0;qTimer.running=false;document.getElementById('q-timer').remove();
  return {a,b,c,steps:seen.size,trans:getComputedStyle(f).transitionProperty};});
check(Math.abs(bars.a-0.3)<0.01&&Math.abs(bars.b-0.9)<0.01,'timer bar: set immediately');
check(bars.c>0.45&&bars.c<0.5&&bars.steps>10&&!/transform/.test(bars.trans),'timer bar: follows the timer frame by frame ('+bars.steps+' steps)');

await h.page.setInputFiles('#quiz-file-input',{name:'v1.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});
await waitFor(()=>h.page.isVisible('.custom-quiz-box >> text=Quiz v1'));await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));const code=await h.page.evaluate(()=>roomCode);const pin=await h.page.evaluate(()=>masterPin);

// Test de connexion (sans réseau extérieur : on vérifie la fenêtre et la liste)
await h.page.click('text=Tester la connexion');
check(await waitFor(()=>h.page.evaluate(()=>document.querySelectorAll('#conn-test .conn-test-list li').length>=4),15000),'connection test lists its checks');
await h.page.click('#conn-test [data-close]');

const a=await mk('A');await a.page.goto(`${B}/buzzer.html?code=${code}`);
check(await a.page.evaluate(()=>window.QPA_COMPAT.ok&&/code/.test(connectionHelp('waiting-host',3))&&connectionHelp('waiting-host',0)===''),'phone: compat ok, connection help messages');
await a.page.fill('#team-input','Alpha');await a.page.click('#btn-connect');await waitFor(()=>a.page.isVisible('#buzzer-screen'));

// Télécommande : 5 mauvais codes => blocage, même avec le bon code
const bad=pin==='0000'?'1111':'0000';
const m=await mk('master');await m.page.goto(B+'/master.html');
check(await m.page.getAttribute('#pin-input','inputmode')==='numeric','PIN field uses numeric keypad');
for(let i=1;i<=5;i++){await m.page.fill('#code-input',code);await m.page.fill('#pin-input',bad);await m.page.click('text=Connecter');
  await waitFor(()=>m.page.evaluate(n=>/incorrect|Trop/.test(document.getElementById('status-msg').innerText)&&window.__n!==n&&(window.__n=n),i));await sleep(600);}
check(await h.page.evaluate(()=>masterAuth.fails===5&&masterAuth.lockedUntil>Date.now()),'5 wrong PINs lock the remote');
await m.page.fill('#code-input',code);await m.page.fill('#pin-input',pin);await m.page.click('text=Connecter');
check(await waitFor(()=>m.page.evaluate(()=>/Trop d'essais/.test(document.getElementById('status-msg').innerText))),'right PIN refused while locked');
await h.page.evaluate(()=>{masterAuth.lockedUntil=0;});await sleep(700);
await m.page.fill('#code-input',code);await m.page.fill('#pin-input',pin);await m.page.click('text=Connecter');
check(await waitFor(()=>m.page.isVisible('#master-screen, .master-screen, #btn-correct')),'remote connects after lock expires');
check(await h.page.evaluate(()=>masterAuth.fails===0),'success resets the fail count');

// Notes de l'animateur sur la télécommande, jamais sur les téléphones
await h.page.evaluate(()=>{goToRules();startPhase1();beginCustomRound();});
check(await waitFor(()=>m.page.isVisible('#host-notes >> text=Note secrète')),'host notes shown on the remote');
check(!(await a.page.evaluate(()=>document.body.innerText.includes('Note secrète'))),'notes never reach the phones');
check(!(await h.page.evaluate(()=>document.getElementById('main-content').innerText.includes('Note secrète'))),'notes not on the big screen');

// Passer la question : depuis l'écran (deux appuis), puis depuis la télécommande
// Télécommande connectée : écran épuré ; le petit bouton réaffiche les commandes
check(await waitFor(()=>h.page.evaluate(()=>document.body.classList.contains('remote-on')))&&!(await h.page.isVisible('.btn-discard')),'remote connected: host buttons hidden');
await h.page.click('#remote-chip');
check(await waitFor(()=>h.page.isVisible('.btn-discard')),'discard button on host');
await h.page.click('.btn-discard');check(await h.page.evaluate(()=>currentQuestionIndex===0),'first tap only arms');
await h.page.click('.btn-discard');
check(await waitFor(()=>h.page.evaluate(()=>currentQuestionIndex===1&&!isAnswerRevealed)),'second tap skips to next question');
check(await h.page.evaluate(()=>getTeam('Alpha').score===0),'no points given');
check(await waitFor(()=>m.page.isVisible('#btn-discard')),'discard button on remote');
check(await waitFor(()=>m.page.evaluate(()=>document.getElementById('host-notes').hidden&&/Deux/.test(document.body.innerText))),'notes follow the current question');
await m.page.click('#btn-discard');await m.page.click('#btn-discard');
check(await waitFor(()=>h.page.evaluate(()=>currentQuestionIndex===2)),'remote discards the question');
// Une vraie question jouée : elle compte, celles passées non
await h.page.evaluate(()=>{revealAnswer();});await sleep(300);
const stats=await h.page.evaluate(()=>typeof gameStats!=='undefined'?JSON.stringify(gameStats):'');
check(!/Question Un|Question Deux/.test(stats),'skipped questions absent from stats');

// Rejouer : mêmes équipes
await h.page.evaluate(()=>{getTeam('Alpha').score=7;showPodium();});
check(await waitFor(()=>h.page.isVisible('.replay-container')),'replay buttons on the podium');
await h.page.click('.replay-container >> nth=0 >> button >> nth=0');
check(await h.page.evaluate(()=>currentScreen==='podium'),'replay needs a confirmation');
await h.page.click('.replay-container button >> nth=0');
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='teams'&&teams.length===1&&teams[0].score===0)),'replay (same teams): scores reset, team kept');
check(await waitFor(()=>a.page.isVisible('#buzzer-screen')),'phone stays in the game');
// Nouvelle partie : téléphones renvoyés à la connexion
await h.page.evaluate(()=>{showPodium();});await waitFor(()=>h.page.isVisible('.replay-container'));
await h.page.click('.replay-container button >> nth=1');await h.page.click('.replay-container button >> nth=1');
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='teams'&&teams.length===0)),'new game: teams cleared');
check(await waitFor(()=>a.page.isVisible('#login-screen >> text=Nouvelle partie')),'phone back to login with message');
await a.page.fill('#team-input','Beta');await a.page.click('#btn-connect');
check(await waitFor(()=>h.page.evaluate(()=>teams.length===1&&teams[0].name==='Beta')),'phone can rejoin the new game');
// Accueil
await h.page.evaluate(()=>{showPodium();});await waitFor(()=>h.page.isVisible('.replay-container'));
await h.page.click('.replay-container button >> nth=2');await h.page.click('.replay-container button >> nth=2');
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='home'&&teams.length===1)),'home: back to home, team kept');

// Média bloqué par le navigateur : bouton « Lire »
const mp=await h.page.evaluate(async()=>{const box=document.getElementById('main-content');box.insertAdjacentHTML('beforeend','<audio id="fake-a"></audio>');const au=document.getElementById('fake-a');
  au.play=()=>Promise.reject(Object.assign(new Error('x'),{name:'NotAllowedError'}));playMediaOrAsk(au);await new Promise(r=>setTimeout(r,50));const ok=!!document.getElementById('media-play-btn');au.remove();removeMediaPlayButton();return ok;});
check(mp,'blocked media shows a Play button');

check(errs.length===0,'no page errors'+(errs.length?': '+errs.join(' | '):''));
await br.close();server.close();console.log(fail?`\n${fail} FAIL`:'\nALL PASS');process.exit(fail?1:0);})().catch(e=>{console.error(e);process.exit(1)});
