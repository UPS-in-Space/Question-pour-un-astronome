// v1.1 (5/n) : banque de quiz (js/bank.js) avec un faux connecteur (mock-banque.js, même interface que serveur/banque.php)
// Éditeur : connexion, envoi, remplacement, ouverture ; rôles ; quiz refusé. Écran de jeu : catalogue public et ouverture.
// Sans banque configurée : aucun bouton (le jeu reste 100 % hors serveur).
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');const {createBank}=require('./mock-banque.js');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5620;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const bank=createBank();let bankOn=true;
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';
  if(p==='/banque.php'){const chunks=[];q.on('data',c=>chunks.push(c));q.on('end',()=>bank.handle(q,r,Buffer.concat(chunks)));return;}
  const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}
    if(p==='/config/asso.js'&&bankOn)d=Buffer.concat([d,Buffer.from("\nwindow.QPA_CONFIG.bank = { url: 'banque.php', name: 'Banque test' };\n")]);
    r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const OUT=path.join(__dirname,'output','shots19');fs.mkdirSync(OUT,{recursive:true});
const BUILD=`(()=>{const QF=window.QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Quiz de la banque';quiz.meta.author='Camille';
  const r=QF.newRound('qcm');r.title='QCM';const q=QF.newQuestion('qcm');q.q='Planète rouge ?';q.choices=[{text:'Mars',correct:true},{text:'Vénus',correct:false}];r.questions.push(q);quiz.rounds.push(r);return quiz;})()`;
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async n=>{const ctx=await br.newContext();const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};

// ---------- Éditeur : envoi
const e=await mk('editor');await e.page.setViewportSize({width:1300,height:900});await e.page.goto(B+'/editor.html');
await e.page.evaluate(()=>indexedDB.deleteDatabase('qpa-editor'));await e.page.reload();
await e.page.evaluate(b=>{loadQuiz(eval(b),new Map());},BUILD);
await e.page.click('#btn-more');
check(await e.page.isVisible('#ed-more >> text=Envoyer dans la banque'),'editor: bank items in the More menu');
await e.page.click('#ed-more >> text=Envoyer dans la banque');
check(await waitFor(()=>e.page.isVisible('#bank-user')),'login asked first');
await e.page.fill('#bank-user','camille');await e.page.fill('#bank-pass','faux');await e.page.click('.bank-login button[type=submit]');
check(await waitFor(()=>e.page.evaluate(()=>/incorrect/.test(document.querySelector('.bank-msg').textContent))),'wrong password: clear message');
await e.page.fill('#bank-pass','motdepasse-editeur');await e.page.click('.bank-login button[type=submit]');
check(await waitFor(()=>e.page.isVisible('[data-bank="send"]')),'send dialog after login');
await e.page.check('.bank-public');await e.page.click('[data-bank="send"]');
check(await waitFor(()=>Object.keys(bank.quizzes).length===1),'quiz stored in the bank');
const id1=Object.keys(bank.quizzes)[0];
check(bank.quizzes[id1].meta.public&&bank.quizzes[id1].meta.title==='Quiz de la banque'&&bank.quizzes[id1].meta.updatedBy==='camille','public flag, title and author kept');
await waitFor(async()=>!(await e.page.isVisible('#bank-overlay')));

// ---------- Ouvrir depuis la banque, puis renvoyer = remplacer
await e.page.evaluate(()=>{state.quiz.meta.title='Autre';renderAll();});
await e.page.click('#btn-more');await e.page.click('#ed-more >> text=/Ouvrir depuis/');
check(await waitFor(()=>e.page.isVisible('.bank-list >> text=Quiz de la banque')),'bank list shown');
await e.page.screenshot({path:path.join(OUT,'editor-list.png')});
await e.page.click('[data-open]');
await e.page.click('#confirm-ok').catch(()=>{});
check(await waitFor(()=>e.page.evaluate(()=>state.quiz.meta.title==='Quiz de la banque')),'quiz opened from the bank');
await e.page.evaluate(()=>{state.quiz.rounds[0].questions[0].q='Planète rouge, vraiment ?';});
await e.page.click('#btn-more');await e.page.click('#ed-more >> text=Envoyer dans la banque');
check(await waitFor(()=>e.page.isVisible('input[name="bank-mode"][value="replace"]:checked')),'replace offered for a quiz opened from the bank');
await e.page.click('[data-bank="send"]');
check(await waitFor(()=>e.page.evaluate(()=>/remplacé/.test(document.querySelector('.bank-msg')?.textContent||''))),'replace confirmed');
check(Object.keys(bank.quizzes).length===1,'still one quiz after replacing');

// ---------- Quiz refusé par le connecteur (fichier interdit dans le zip)
const refused=await e.page.evaluate(async()=>{const z=await QuizFormat.writeQuizZip(QuizFormat.newQuiz(),new Map());
  const files=fflate.unzipSync(z);files['script.js']=fflate.strToU8('alert(1)');const qj=JSON.parse(fflate.strFromU8(files['quiz.json']));qj.rounds=[{type:'buzzer',questions:[]}];files['quiz.json']=fflate.strToU8(JSON.stringify(qj));
  try{await QPABank.put(fflate.zipSync(files));return 'accepted';}catch(err){return err.code+': '+err.message;}});
check(/^invalid_quiz: Fichier non autorisé/.test(refused),'zip with a script refused with a clear reason ('+refused+')');

// ---------- Lecteur : ne peut pas envoyer
await e.page.evaluate(()=>QPABank.logout());
await e.page.click('#btn-more');await e.page.click('#ed-more >> text=Envoyer dans la banque');
await waitFor(()=>e.page.isVisible('#bank-user'));await e.page.fill('#bank-user','lou');await e.page.fill('#bank-pass','motdepasse-lecteur');await e.page.click('.bank-login button[type=submit]');
check(await waitFor(()=>e.page.evaluate(()=>/éditeur/.test(document.querySelector('.bank-msg')?.textContent||''))),'reader cannot send (explained)');

// ---------- Bibliothèque : reprendre des questions d'un quiz de la banque (lecteur connecté)
await e.page.click('[data-bank="close"]').catch(()=>{});
await e.page.evaluate(()=>{const r=QuizFormat.newRound('qcm');r.title='Nouvelle';state.quiz.rounds.push(r);renderAll();navigate(r.id);});
await e.page.click('[data-act="library"]');
await e.page.click('[data-src="1"]');
check(await waitFor(()=>e.page.isVisible('[data-open]')),'library: bank list');
await e.page.click('[data-open]');
check(await waitFor(()=>e.page.isVisible('.lib-row >> text=Planète rouge, vraiment ?')),'library: questions from the bank quiz offered');
await e.page.click('[data-act="library-import"]');
check(await waitFor(()=>e.page.evaluate(()=>state.quiz.rounds[state.quiz.rounds.length-1].questions.length===1)),'library: question added to the round');

// ---------- Écran de jeu : quiz public sur l'accueil, et ouverture par la banque
const h=await mk('host');await h.page.setViewportSize({width:1280,height:800});await h.page.goto(B+'/index.html');
check(await waitFor(()=>h.page.isVisible('.shared-quiz >> text=Quiz de la banque')),'host: public bank quiz listed on home');
check(await h.page.isVisible('.bank-home'),'host: bank button');
await h.page.screenshot({path:path.join(OUT,'host-home.png')});
await h.page.click('.shared-quiz >> text=Quiz de la banque');
check(await waitFor(()=>h.page.evaluate(()=>customGame&&customGame.quiz.rounds[0].questions[0].q==='Planète rouge, vraiment ?')),'host: public quiz opened (latest version)');
bank.quizzes[id1].meta.public=false;
await h.page.click('.bank-home');
await waitFor(()=>h.page.isVisible('#bank-user'));await h.page.fill('#bank-user','lou');await h.page.fill('#bank-pass','motdepasse-lecteur');await h.page.click('.bank-login button[type=submit]');
check(await waitFor(()=>h.page.isVisible('[data-open]')),'host: private quizzes after login');
check(!(await h.page.isVisible('[data-del]')),'reader sees no delete button');
await h.page.click('[data-open]');
check(await waitFor(()=>h.page.evaluate(()=>customGame&&customGame.quiz.meta.title==='Quiz de la banque')),'host: quiz opened from the bank');

// ---------- Page d'installation
const ins=await mk('install');await ins.page.goto(B+'/installation.html');
check(await waitFor(()=>ins.page.evaluate(()=>document.querySelectorAll('#site li').length>=6)),'installation: site checks listed');
check(await waitFor(()=>ins.page.evaluate(()=>[...document.querySelectorAll('#bank li')].some(li=>li.className==='ok'&&/joignable/.test(li.textContent)))),'installation: bank reachable');
check(await waitFor(()=>ins.page.evaluate(()=>document.querySelectorAll('#net li:not(.wait)').length>=3),30000),'installation: connection checks done');
await ins.page.screenshot({path:path.join(OUT,'installation.png'),fullPage:true});

// ---------- Sans banque configurée : rien ne change
bankOn=false;
const n=await mk('nobank');await n.page.goto(B+'/index.html');await sleep(1200);
check(!(await n.page.isVisible('.bank-home'))&&await n.page.evaluate(()=>!QPABank.enabled()),'no bank configured: no bank button');
await n.page.goto(B+'/editor.html');await n.page.click('#btn-more');
check(!(await n.page.isVisible('#ed-more >> text=Envoyer dans la banque')),'no bank configured: editor menu unchanged');

check(!errs.length,'no page errors '+errs.join(' | '));
await br.close();server.close();console.log(fail?`${fail} FAILED`:'ALL PASSED');process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
