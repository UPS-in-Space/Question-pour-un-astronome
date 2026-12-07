// v1.1 (4/n) : fonctions de jeu en plus (js/game-extras.js) - paris, duel, version enfants, remontée du classement,
// historique / tournoi, questions déjà jouées, souvenirs, écran de veille, raccourcis, journal, télécommande
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5619;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const OUT=path.join(__dirname,'output','shots18');fs.mkdirSync(OUT,{recursive:true});
const BUILD=`(()=>{const QF=window.QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Soirée test';
  const r=QF.newRound('qcm');r.title='QCM';r.settings.shuffleChoices=false;r.settings.speedBonus=false;
  ['Planète rouge ?','Plus grosse planète ?'].forEach((t,i)=>{const q=QF.newQuestion('qcm');q.q=t;q.points=2;q.choices=[{text:i?'Jupiter':'Mars',correct:true},{text:'Vénus',correct:false}];r.questions.push(q);});
  quiz.rounds.push(r);
  const r2=QF.newRound('qcm');r2.title='Encore';r2.settings.shuffleChoices=false;r2.settings.speedBonus=false;
  const q=QF.newQuestion('qcm');q.q='Étoile la plus proche ?';q.points=1;q.choices=[{text:'Soleil',correct:true},{text:'Sirius',correct:false}];r2.questions.push(q);quiz.rounds.push(r2);
  return quiz;})()`;
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async n=>{const ctx=await br.newContext({acceptDownloads:true});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};
const h=await mk('host');await h.page.setViewportSize({width:1280,height:800});await h.page.goto(B+'/index.html');
await h.page.evaluate(()=>localStorage.clear());await h.page.reload();
check(await h.page.evaluate(()=>typeof openBets==='function'&&typeof showHistory==='function'),'js/game-extras.js loaded');
check(await h.page.isVisible('.home-links >> text=Historique')&&await h.page.isVisible('.home-links >> text=Aide'),'home: Historique and Aide links');

// ---------- Aide des raccourcis, historique vide
await h.page.keyboard.press('Shift+?');
check(await waitFor(()=>h.page.isVisible('#keys-overlay')),'« ? » opens the shortcuts help');
await h.page.keyboard.press('Escape');
check(await waitFor(async()=>!(await h.page.isVisible('#keys-overlay'))),'Escape closes it');

// ---------- Écran de veille (réglage du mode stand)
await h.page.evaluate(()=>{applySettings({screensaver:1});showScreensaver();});
check(await h.page.isVisible('#screensaver'),'screensaver shown on home');
await h.page.mouse.move(200,200);await h.page.mouse.move(300,300);
check(await waitFor(async()=>!(await h.page.isVisible('#screensaver'))),'screensaver closes on activity');
await h.page.evaluate(()=>applySettings({screensaver:0}));

// ---------- Partie
const info=await h.page.evaluate(async b=>{const quiz=eval(b);const z=await QuizFormat.writeQuizZip(quiz,new Map());return Array.from(z);},BUILD);
await h.page.setInputFiles('#quiz-file-input',{name:'t.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(info)});
await waitFor(()=>h.page.evaluate(()=>!!customGame));await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));
const code=await h.page.evaluate(()=>roomCode),pin=await h.page.evaluate(()=>masterPin);
check(await waitFor(()=>h.page.evaluate(()=>/Soirée test/.test(document.querySelector('.lobby-title').textContent))),'lobby: event title');
const join=async(l,t)=>{const p=await mk(l);await p.page.setViewportSize({width:390,height:800});await p.page.goto(`${B}/buzzer.html?code=${code}`);await p.page.fill('#team-input',t);await p.page.click('#btn-connect');await waitFor(()=>p.page.isVisible('#buzzer-screen'));return p};
const c=await join('C','Gamma'),d=await join('D','Delta'),x=await join('X','Epsilon');
check(await waitFor(()=>h.page.evaluate(()=>/3 équipes · 3 en ligne/.test(document.getElementById('lobby-count').textContent))),'lobby: team count');
await h.page.screenshot({path:path.join(OUT,'lobby.png')});

// ---------- Télécommande
const m=await mk('master');await m.page.goto(B+'/master.html');await m.page.fill('#code-input',code);await m.page.fill('#pin-input',pin);await m.page.click('text=Connecter');
await waitFor(()=>m.page.isVisible('#master-screen.is-visible'));

// ---------- Version enfants
await h.page.evaluate(()=>applySettings({kids:1,timer:0,answerTime:10}));
check(await waitFor(()=>c.page.evaluate(()=>document.body.classList.contains('kids'))),'kids: phones get the big text class');
const kids=await h.page.evaluate(()=>{startAnswerTimer('Gamma');const t=aTimer.total;stopAnswerTimer();return {t,pen:wrongAnswerPenaltyMode()};});
check(kids.t===15&&kids.pen===0,'kids: answer time ×1.5 and no penalty '+JSON.stringify(kids));
await h.page.evaluate(()=>applySettings({kids:0}));
check(await waitFor(()=>c.page.evaluate(()=>!document.body.classList.contains('kids'))),'kids off again');

await h.page.evaluate(()=>{goToRules();startPhase1();});
await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_intro'));
await h.page.evaluate(()=>{addPoints('Gamma',10);addPoints('Delta',3);updateScoreboard();});
await h.page.evaluate(()=>beginCustomRound());
check(await waitFor(()=>c.page.evaluate(()=>document.querySelectorAll('.ask-choice').length===2)),'first question on the phones');

// ---------- Paris (depuis la télécommande, sur la question suivante)
check(await waitFor(()=>m.page.isVisible('#tool-specials')),'remote: specials button');
await m.page.click('#tool-specials');
check(await waitFor(()=>m.page.isVisible('#sp-bet-btn')),'remote: bet button in the specials panel');
await m.page.click('#sp-bet-btn');
check(await waitFor(()=>c.page.isVisible('#bet-panel .bet-range')),'phone: bet panel');
check(await h.page.isVisible('#bet-banner'),'host: bet banner');
await c.page.evaluate(()=>{const r=document.querySelector('.bet-range');r.value='4';r.dispatchEvent(new Event('input'));});
await c.page.click('.bet-send');
await d.page.evaluate(()=>{const r=document.querySelector('.bet-range');r.value='3';r.dispatchEvent(new Event('input'));});
await d.page.click('.bet-send');
check(await waitFor(()=>m.page.evaluate(()=>/2 \/ 3 ont misé/.test(document.getElementById('sp-bets-note').textContent))),'remote: bet count');
check(await waitFor(()=>x.page.isVisible('#bet-panel')),'Epsilon (0 pt) also asked');
await x.page.click('.bet-send');
check(await waitFor(()=>h.page.evaluate(()=>bets&&!bets.open)),'bets close when every team has bet');
check(await waitFor(async()=>!(await c.page.isVisible('#bet-panel'))),'phone: bet panel closes');
// La question en cours : Gamma juste (+2 +4), Delta faux (−3), Epsilon sans mise
await c.page.click('.ask-choice:has-text("Mars")');await d.page.click('.ask-choice:has-text("Vénus")');await x.page.click('.ask-choice:has-text("Mars")');
await waitFor(()=>h.page.evaluate(()=>sim.closed));await h.page.evaluate(()=>revealSim());
const sc=await h.page.evaluate(()=>({g:getTeam('Gamma').score,d:getTeam('Delta').score,e:getTeam('Epsilon').score}));
check(sc.g===16&&sc.d===0&&sc.e===2,'bets settled: winner + stake, loser − stake '+JSON.stringify(sc));
await h.page.evaluate(()=>goToNextQuestion());
check(await waitFor(()=>h.page.evaluate(()=>bets===null&&!document.getElementById('bet-banner'))),'bet cleared on the next question');

// ---------- Duel
check(await waitFor(()=>m.page.isVisible('#sp-duel-pick')),'remote: duel picker');
await m.page.click('#sp-duel-pick >> text=Gamma');await m.page.click('#sp-duel-pick >> text=Delta');
check(await h.page.evaluate(()=>duel===null),'duel waits for the explicit launch button');
await m.page.click('#sp-duel-go');
check(await waitFor(()=>h.page.evaluate(()=>duel&&duel.join()==='Gamma,Delta')),'duel started from the remote');
check(await h.page.isVisible('#duel-banner'),'host: duel banner');
await waitFor(()=>x.page.evaluate(()=>document.querySelectorAll('.ask-choice').length===2));
await x.page.click('.ask-choice:has-text("Jupiter")');await sleep(400);
check(await h.page.evaluate(()=>!sim.answers.Epsilon),'duel: other team cannot answer');
await c.page.click('.ask-choice:has-text("Jupiter")');
check(await waitFor(()=>h.page.evaluate(()=>!!sim.answers.Gamma)),'duel: duellist can answer');
await m.page.click('#sp-duel-stop');await sleep(300);
check(await h.page.evaluate(()=>!!duel),'ending the duel needs a second tap');
await m.page.click('#sp-duel-stop');
check(await waitFor(()=>h.page.evaluate(()=>duel===null)),'duel stopped');
await h.page.evaluate(()=>{sim.closed=true;revealSim();});

// ---------- Fin de manche : remontée du classement
await h.page.evaluate(()=>skipQuestion());
check(await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_end')),'round end');
check(await waitFor(()=>h.page.evaluate(()=>document.querySelectorAll('.climb li').length===3)),'round end: climbing leaderboard');
await sleep(1800);await h.page.screenshot({path:path.join(OUT,'climb.png')});

// ---------- Données consommées sur la télécommande
check(await waitFor(()=>m.page.evaluate(()=>{const n=document.getElementById('net-stats');return !n.hidden&&/Données/.test(n.textContent);})),'remote: data counter');

// ---------- Questions déjà jouées
const played=await h.page.evaluate(()=>{const s=playedSet();return {n:s.size,has:s.has(questionPrint('Planète rouge ?'))};});
check(played.n>=1&&played.has,'played questions remembered '+JSON.stringify(played));
const fresh=await h.page.evaluate(()=>{applySettings({noRepeat:1});const list=[{q:'Planète rouge ?'},{q:'A'},{q:'B'},{q:'C'}];
  const r={draw:{mode:'random',count:2}};let seen=0;for(let i=0;i<30;i++){if(QuizFormat.orderQuestions(list.slice(),r).some(q=>q.q==='Planète rouge ?'))seen++;}
  const all=selectQuestions([{q:'Planète rouge ?',pts:1},{q:'A',pts:1}],2).length;applySettings({noRepeat:0});return {seen,all};});
check(fresh.seen===0,'noRepeat: played question not drawn while fresh ones remain');
check(fresh.all===2,'noRepeat: still plays everything when not enough fresh questions');

// ---------- Podium : historique, souvenir, diplômes
await h.page.evaluate(()=>showPodium());
check(await waitFor(()=>h.page.isVisible('#btn-souvenir')),'podium: souvenir buttons');
const [dl]=await Promise.all([h.page.waitForEvent('download'),h.page.click('#btn-souvenir')]);
check(/souvenir-.*\.png$/.test(dl.suggestedFilename()),'souvenir PNG downloaded');
const [pop]=await Promise.all([h.page.waitForEvent('popup'),h.page.click('text=Imprimer les diplômes')]);
await pop.waitForLoadState();check(await pop.evaluate(()=>document.querySelectorAll('.dip').length===3),'one diploma per team');await pop.close();
const hist=await h.page.evaluate(()=>{showPodium();return gameHistory();});
check(hist.length===1&&hist[0].teams[0].name==='Gamma','game saved once in the history');

// ---------- Tournoi
await h.page.evaluate(()=>{storageSet('qpa_tournament','Coupe');const l=gameHistory();l[0].tournament='Coupe';l.push({at:Date.now(),quiz:'x',tournament:'Coupe',teams:[{name:'gamma',score:5,rank:2},{name:'Delta',score:9,rank:1}]});storageSet('qpa_history',l);showHistory();});
const tour=await h.page.evaluate(()=>[...document.querySelectorAll('.gx-rank li')].map(li=>li.textContent.replace(/\s+/g,' ').trim()));
check(tour.length===3&&/^1. Gamma.*23 pts/.test(tour[0]),'tournament totals by team name '+JSON.stringify(tour));
await h.page.screenshot({path:path.join(OUT,'history.png')});
const [log]=await Promise.all([h.page.waitForEvent('download'),h.page.click('text=Télécharger le journal technique')]);
const logText=fs.readFileSync(await log.path(),'utf8');
check(/^Journal/.test(logText)&&/Gamma/.test(logText),'error log downloaded');
await h.page.click('text=Nouveau public');
check(await h.page.evaluate(()=>playedSet().size===0),'« Nouveau public » forgets played questions');

// ---------- Musique (réglage) : pas d'erreur même sans geste de l'utilisateur
await h.page.evaluate(()=>{applySettings({music:50});currentScreen='teams';musicUpdate();});
check(await h.page.evaluate(()=>!!music.ctx),'music: audio graph created');
await h.page.evaluate(()=>applySettings({music:0}));

// ---------- Aide
const a=await mk('aide');await a.page.goto(B+'/aide.html');
check(await a.page.isVisible('#hors-ligne')&&await a.page.isVisible('text=Vrai/faux en rafale'),'aide.html');

// ---------- Éditeur : question « phase de la Lune à une date »
const e=await mk('editor');await e.page.setViewportSize({width:1300,height:900});await e.page.goto(B+'/editor.html');
await e.page.evaluate(()=>indexedDB.deleteDatabase('qpa-editor'));await e.page.reload();
const ph=await e.page.evaluate(()=>[MOON_PHASES[moonPhaseIndex(new Date('2024-04-23T21:00:00Z'))],MOON_PHASES[moonPhaseIndex(new Date('2024-04-08T18:00:00Z'))]]);
check(ph[0]==='Pleine lune'&&ph[1]==='Nouvelle lune','moon phase computed '+ph.join(', '));
await e.page.click('.ed-sidebar >> text=Ajouter une manche');await e.page.click('.type-card[data-type="qcm"]');
await e.page.keyboard.press('Control+k');await e.page.fill('#palette-input','lune');await e.page.keyboard.press('Enter');
await e.page.fill('#moon-date','2024-04-23');await e.page.dispatchEvent('#moon-date','input');
check(await e.page.evaluate(()=>/Pleine lune/.test(document.getElementById('moon-result').textContent)),'moon dialog shows the phase');
await e.page.click('[data-act="moon-make"]');
const mq=await e.page.evaluate(()=>{const q=state.quiz.rounds[0].questions[0];return {q:q.q,n:q.choices.length,ok:q.choices.find(c=>c.correct).text,issues:QuizFormat.validateQuestion(q,'qcm').filter(i=>i.level==='error').length};});
check(mq.n===4&&mq.ok==='Pleine lune'&&/23 avril 2024/.test(mq.q)&&!mq.issues,'moon QCM added '+JSON.stringify(mq));

// ---------- Copie de secours (sw.js) : le site se recharge sans réseau
const o=await mk('offline');await o.page.goto(B+'/index.html');
const reg=await o.page.evaluate(async()=>{await navigator.serviceWorker.register('sw.js');await navigator.serviceWorker.ready;return true;}).catch(e=>String(e));
check(reg===true,'service worker registered '+reg);
await o.page.reload();await waitFor(()=>o.page.evaluate(()=>!!navigator.serviceWorker.controller));await sleep(1500);
await o.ctx.setOffline(true);
await o.page.reload().catch(()=>{});
check(await waitFor(()=>o.page.evaluate(()=>typeof showHistory==='function'&&!!document.querySelector('.home-logo'))),'site loads offline from the copy');
await o.ctx.setOffline(false);
check(await o.page.evaluate(()=>fetch('manifest.webmanifest').then(r=>r.json()).then(j=>j.icons.length===2)),'manifest with icons');

check(!errs.length,'no page errors '+errs.join(' | '));
await br.close();server.close();console.log(fail?`${fail} FAILED`:'ALL PASSED');process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
