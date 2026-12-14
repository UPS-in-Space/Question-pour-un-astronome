// v1.1 (1/n) : minuteur ±10 s, renommer, équipes sans téléphone, points négatifs, aperçu de la suite,
// ordre des manches, télécommande en lecture seule, sauvegarde dans un fichier, menu ⚙ du téléphone
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5616;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const BUILD=`(async()=>{const QF=window.QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Quiz v11';
  const r1=QF.newRound('buzzer');r1.title='Buzz';r1.settings.negative='1';
  ['Un','Deux','Trois'].forEach(t=>{const q=QF.newQuestion('buzzer');q.q='Question '+t+' ?';q.a='Réponse '+t;q.difficulty=2;r1.questions.push(q);});
  const r2=QF.newRound('qcm');r2.title='QCM';const q=QF.newQuestion('qcm');q.q='Planète rouge ?';q.choices=[{text:'Mars',correct:true},{text:'Vénus',correct:false}];r2.questions.push(q);
  quiz.rounds.push(r1,r2);return quiz;})()`;
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,opt)=>{const ctx=await br.newContext(Object.assign({acceptDownloads:true},opt||{}));const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept(d.type()==='prompt'?'Nouveau Nom':undefined));return {ctx,page}};
const e=await mk('editor');await e.page.goto(B+'/editor.html');
const bytes=await e.page.evaluate(async b=>{const quiz=await eval(b);return Array.from(await QuizFormat.writeQuizZip(quiz,new Map()));},BUILD);
const h=await mk('host');await h.page.goto(B+'/index.html');
await h.page.setInputFiles('#quiz-file-input',{name:'v11.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});
await waitFor(()=>h.page.isVisible('.custom-quiz-box >> text=Quiz v11'));await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));const code=await h.page.evaluate(()=>roomCode);const pin=await h.page.evaluate(()=>masterPin);
const a=await mk('A',{viewport:{width:390,height:780},isMobile:true,hasTouch:true});await a.page.goto(`${B}/buzzer.html?code=${code}`);await a.page.fill('#team-input','Alpha');await a.page.click('#btn-connect');await waitFor(()=>a.page.isVisible('#buzzer-screen'));
await h.page.evaluate(()=>addTeam('Papier'));   // équipe sans téléphone
const m=await mk('master');await m.page.goto(B+'/master.html');await m.page.fill('#code-input',code);await m.page.fill('#pin-input',pin);await m.page.click('text=Connecter');
await waitFor(()=>m.page.isVisible('#master-screen.is-visible'));
// Lecture seule
const v=await mk('viewer');await v.page.goto(B+'/master.html');const vpin=await h.page.evaluate(()=>viewerPinFor(masterPin));
check(/^\d{4}$/.test(vpin)&&vpin!==pin,'viewer PIN derived and different');
await v.page.fill('#code-input',code);await v.page.fill('#pin-input',vpin);await v.page.click('text=Connecter');
check(await waitFor(()=>v.page.evaluate(()=>document.body.classList.contains('read-only'))),'viewer remote is read-only');
check(!(await v.page.isVisible('#btn-reveal')),'viewer has no controls');

// Ordre des manches (règles), depuis la télécommande
await h.page.evaluate(()=>goToRules());
check(await waitFor(()=>m.page.isVisible('#round-order li >> text=QCM')),'remote shows round order before start');
await m.page.click('#round-order li >> nth=1 >> button >> nth=0');
check(await waitFor(()=>h.page.evaluate(()=>customGame.quiz.rounds[0].title==='QCM')),'remote moves a round');
await h.page.click('.rule-card >> nth=1 >> .btn-move >> nth=0');
check(await h.page.evaluate(()=>customGame.quiz.rounds[0].title==='Buzz'),'host moves it back from the rules screen');
// Viewer ne peut rien faire
await v.page.evaluate(()=>client.send({type:'master_cmd',action:'moveRound',index:1,dir:-1}));await sleep(500);
check(await h.page.evaluate(()=>customGame.quiz.rounds[0].title==='Buzz'),'viewer commands are ignored');

// Renommer
await m.page.click('#tab-btn-teams');await m.page.click('#score-list .score-row:has-text("Alpha") .score-who');await m.page.click('#score-list .score-row:has-text("Alpha") .rename');
check(await waitFor(()=>m.page.isVisible('.ui-dialog .ui-dialog-input')),'rename asks inside the page, not with a browser box');
await m.page.fill('.ui-dialog-input','Nouveau Nom');await m.page.click('.ui-dialog-ok');
check(await waitFor(()=>h.page.evaluate(()=>!!getTeam('Nouveau Nom')&&!getTeam('Alpha'))),'team renamed from the remote');
check(await waitFor(()=>a.page.evaluate(()=>document.getElementById('my-team-name').textContent.includes('Nouveau Nom'))),'phone shows new name');
check(await a.page.evaluate(()=>JSON.parse(localStorage.getItem('qpa_player_session')).teamName==='Nouveau Nom'),'phone keeps new name for reconnection');
await m.page.click('#score-overlay .btn-ghost >> text=Fermer');

// Partie : minuteur ±10 s
await h.page.evaluate(()=>{startPhase1();beginCustomRound();});
await waitFor(()=>h.page.evaluate(()=>currentScreen==='p1'&&qTimer.total>0));
const before=await h.page.evaluate(()=>timerRemainingMs());
await m.page.click('#timer-adjust >> text=+10 s');
check(await waitFor(()=>h.page.evaluate(b=>timerRemainingMs()>b+8000,before)),'+10 s from the remote');
await h.page.keyboard.press('-');
check(await h.page.evaluate(b=>timerRemainingMs()<b+3000,before),'- key removes 10 s');

// Équipe sans téléphone : buzz depuis la télécommande, mauvaise réponse = -1 (réglage de la manche)
check(await waitFor(()=>m.page.isVisible('#buzz-for >> text=Papier')),'remote offers buzz for phoneless team');
await h.page.evaluate(()=>addPoints('Papier',15));
await m.page.click('#buzz-for >> text=Papier');
check(await waitFor(()=>h.page.evaluate(()=>currentBuzzedTeam==='Papier')),'phoneless team buzzed');
await m.page.click('#buzz-overlay .btn-ko');
check(await waitFor(()=>h.page.evaluate(()=>getTeam('Papier').score===5)),'wrong answer costs 10 points (round setting)');
await h.page.evaluate(()=>undoLast());
check(await waitFor(()=>h.page.evaluate(()=>getTeam('Papier').score===15)),'undo restores the penalty');
// Aperçu de la question suivante
await h.page.evaluate(()=>revealAnswer());
check(await waitFor(()=>m.page.isVisible('#next-preview >> text=Question Deux')),'next question preview on remote');
// Touche 2 = buzz pour l'équipe n°2 (Papier, sans téléphone)
await h.page.evaluate(()=>goToNextQuestion());await waitFor(()=>h.page.evaluate(()=>isQuestionActive));
await h.page.keyboard.press('Digit2');
check(await waitFor(()=>h.page.evaluate(()=>currentBuzzedTeam==='Papier')),'digit key buzzes for phoneless team');
await h.page.keyboard.press('Digit1');await sleep(300);
check(await h.page.evaluate(()=>!buzzQueue.includes('Nouveau Nom')),'digit key ignored for a team with a phone');
await h.page.evaluate(()=>resolveBuzz(true));

// Sauvegarde dans un fichier puis reprise
const [dl]=await Promise.all([h.page.waitForEvent('download'),h.page.evaluate(()=>downloadGameSave())]);
const savePath=path.join(__dirname,'output','partie.qpa.json');await dl.saveAs(savePath);
const saved=JSON.parse(fs.readFileSync(savePath,'utf8'));
check(saved.format==='qpa-partie'&&saved.teams.length===2,'game saved to a file');
const h2=await mk('host2');await h2.page.goto(B+'/index.html');
await h2.page.setInputFiles('#quiz-file-input',{name:'v11.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});
await waitFor(()=>h2.page.isVisible('.custom-quiz-box >> text=Quiz v11'));
await h2.page.setInputFiles('#save-file-input',savePath);
check(await waitFor(()=>h2.page.evaluate(S=>teams.length===2&&getTeam('Papier')&&getTeam('Papier').score===S&&currentScreen==='p1',saved.teams.find(t=>t.name==='Papier').score)),'game resumed on another computer from the file');
await h2.ctx.close();

// Téléphone : menu ⚙
await a.page.click('#phone-menu-btn');
check(await a.page.isVisible('#phone-menu >> text=Gros caractères'),'phone settings menu');
await a.page.click('#phone-menu .pm-row:has-text("Gros caractères") input');
check(await a.page.evaluate(()=>document.documentElement.classList.contains('big-text')),'big text option');
await a.page.click('#phone-menu .pm-row:has-text("Couleurs adaptées") input');
check(await a.page.evaluate(()=>document.documentElement.classList.contains('cvd')&&JSON.parse(localStorage.getItem('qpa_phone_prefs')).cvd===1),'colour-blind option saved');
await a.page.click('#phone-menu .btn-ghost');

check(errs.length===0,'no page errors'+(errs.length?': '+errs.join(' | '):''));
await br.close();server.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})().catch(e=>{console.error(e);process.exit(1)});
