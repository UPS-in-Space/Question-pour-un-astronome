// Roue des événements : roue par défaut, effets (points, %, transfert, échange, multiplicateur, mort subite),
// cases retirées quand elles ne peuvent rien faire, ancien format, et roue du quiz modifiée dans l'éditeur
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5636;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const SHOTS=path.join(__dirname,'output','shots36');fs.mkdirSync(SHOTS,{recursive:true});

(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,opts)=>{const ctx=await br.newContext(opts||{});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};

// ---------- Format
const h=await mk('host',{viewport:{width:1280,height:800}});await h.page.goto(B+'/index.html');
const f=await h.page.evaluate(()=>{const QF=QuizFormat;const d=QF.defaultWheel();
  const legacy=QF.normalizeQuiz({format:'qpa-quiz',version:2,meta:{title:'x'},rounds:[],wheel:{events:['rain','gold','nope']}}).wheel.events;
  const custom=QF.normalizeWheelEvent({id:'a',emoji:'🐸',label:'Grenouille',effect:'transfer',from:'random',to:'leader',amount:500,unit:'pct'});
  const bad=QF.normalizeWheelEvent({effect:'zzz',label:''});
  return {ids:d.map(e=>e.id),effects:[...new Set(d.map(e=>e.effect))].sort().join(),legacy:legacy.map(e=>e.id+':'+e.effect).join(),custom,bad,
    desc:QF.wheelEventDesc(d.find(e=>e.id==='tax')),descCustom:QF.wheelEventDesc(Object.assign({},custom,{desc:'Mon texte'})),
    empty:QF.normalizeQuiz({format:'qpa-quiz',version:2,meta:{title:'x'},rounds:[],wheel:{events:[]}}).wheel===undefined};});
check(!f.ids.includes('rain')&&!f.ids.includes('calm')&&f.ids.length>=9,'default wheel has no "+10 for all" nor "nothing happens" ('+f.ids.join()+')');
check(f.effects==='catchup,jokers,multiplier,points,sudden,swap,transfer','default wheel mixes the challenging effects ('+f.effects+')');
check(f.legacy==='rain:points,gold:multiplier','old quizzes (list of ids) still read, unknown ids dropped');
check(f.custom.amount===100&&f.custom.from==='random'&&f.custom.to==='leader'&&f.custom.unit==='pct','custom case normalized and clamped');
check(f.bad.effect==='none'&&f.bad.label.length>0,'invalid case falls back to "nothing"');
check(/en tête donne 20 %/.test(f.desc)&&f.descCustom==='Mon texte','automatic description, author text wins ('+f.desc+')');
check(f.empty,'empty wheel = default wheel');

// ---------- Effets (quiz de base, 3 équipes sans téléphone)
await h.page.click('text=Démarrer');await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));
const ev=(o)=>h.page.evaluate(o=>{const e=QuizFormat.normalizeWheelEvent(o);const lines=applyWheelEvent(e,o.tag||'p2');return {lines,s:teams.map(t=>t.score)};},o);
await h.page.evaluate(()=>{teams.push({name:'A',score:100,emoji:'🚀',jokersUsed:{}},{name:'B',score:50,emoji:'🌙',jokersUsed:{}},{name:'C',score:10,emoji:'⭐',jokersUsed:{}});applySettings({animAll:0,jokerFifty:0,jokerSecond:0,jokerTime:0,jokerHint:0,jokerSteal:0,jokerShield:0});goToRules();});
let r=await ev({effect:'swap',who:'leaderLast'});
check(r.s.join()==='10,50,100','swap leader and last ('+r.s+')');
r=await ev({effect:'transfer',from:'leader',to:'last',amount:20,unit:'pct'});
check(r.s.join()==='30,50,80','leader gives 20 % to last ('+r.s+')');
r=await ev({effect:'points',target:'leader',amount:-25,unit:'pct'});
check(r.s.join()==='30,50,60','leader loses 25 % ('+r.s+')');
r=await ev({effect:'points',target:'bottomHalf',amount:15,unit:'pts'});
check(r.s.join()==='45,65,60','second half of the ranking +15 ('+r.s+')');
r=await ev({effect:'points',target:'all',amount:-1000,unit:'pts'});
check(r.s.join()==='0,0,0','scores never below 0');
r=await ev({effect:'points',target:'leader',amount:-20,unit:'pts'});
check(/égalité/.test(r.lines.join()),'all tied: nobody is "the leader"');
await h.page.evaluate(()=>{teams[0].score=40;teams[1].score=20;teams[2].score=0;updateScoreboard();});
// Cases impossibles retirées : jokers sans jokers en jeu
check(await h.page.evaluate(()=>!wheelEvents().some(e=>e.effect==='jokers')&&wheelEvents().some(e=>e.effect==='catchup')),'jokers case removed when no jokers are in play');
// Multiplicateur ×3 et mort subite sur la manche suivante (qualifications)
await h.page.evaluate(()=>{applyWheelEvent(QuizFormat.normalizeWheelEvent({effect:'multiplier',factor:3,emoji:'💥',label:'Supernova'}),'p1');applyWheelEvent(QuizFormat.normalizeWheelEvent({effect:'sudden'}),'p1');});
check(await h.page.evaluate(()=>!suddenRound&&bonusFactor()===1),'nothing changes before the round starts');
await h.page.evaluate(()=>startPhase1());
check(await waitFor(()=>h.page.evaluate(()=>bonusFactor()===3)),'×3 during the next round');
check(await h.page.evaluate(()=>suddenRound===true),'sudden death starts with the next round');
check(await waitFor(()=>h.page.isVisible('#wheel-gold-chip'))&&/×3/.test(await h.page.textContent('#wheel-gold-chip')),'chip shows ×3');
// Roue affichée : 16 cases au plus, libellés de l'auteur
await h.page.evaluate(()=>renderWheelOverlay(QuizFormat.defaultWheel(),0,()=>{},()=>{}));
check(await h.page.evaluate(()=>document.querySelectorAll('#wheel-overlay .wheel-svg path').length===10),'overlay draws one slice per case');
await h.page.evaluate(()=>document.getElementById('wheel-overlay').remove());

// ---------- Éditeur : personnaliser, modifier, ajouter, supprimer
const e=await mk('editor',{viewport:{width:1280,height:900}});await e.page.goto(B+'/editor.html');
await e.page.evaluate(async()=>{const QF=QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Roue';const r=QF.newRound('qcm');r.title='M1';const q=QF.newQuestion('qcm');q.q='Q';q.choices=[{text:'a',correct:true},{text:'b',correct:false}];r.questions.push(q);quiz.rounds.push(r);state.quiz=quiz;state.view='quiz';renderAll();document.getElementById('adv-settings').open=true;});
check(await e.page.isVisible('#wheel-panel .wheel-default'),'default wheel listed in the editor');
check(await e.page.evaluate(()=>document.querySelectorAll('#wheel-preview .wheel-svg path').length===10),'wheel preview in the editor');
await e.page.click('[data-act="wheel-custom"]');
check(await e.page.evaluate(()=>state.quiz.wheel.events.length===10)&&await e.page.isVisible('.wheel-row'),'customize: copy of the default wheel, editable');
// Renommer une case (aperçu mis à jour)
const first=e.page.locator('.wheel-row').first();
await first.locator('.wheel-label').fill('Or massif');
check(await e.page.evaluate(()=>state.quiz.wheel.events[0].label==='Or massif'&&/Or massif/.test(document.getElementById('wheel-preview').textContent)),'rename a case, preview follows');
// Changer l'effet : les réglages suivent
await first.locator('.wheel-effect select').selectOption('points');
check(await e.page.evaluate(()=>{const x=state.quiz.wheel.events[0];return x.effect==='points'&&x.target&&x.unit&&x.factor===undefined;}),'effect changed: its settings appear, old ones go');
await e.page.locator('.wheel-row').first().locator('.wheel-amount input').fill('-40');
await e.page.locator('.wheel-row').first().locator('.wheel-amount input').press('Tab');
check(await e.page.evaluate(()=>state.quiz.wheel.events[0].amount===-40),'amount edited');
// Ajouter puis supprimer
await e.page.click('[data-act="wheel-add"]');
check(await e.page.evaluate(()=>state.quiz.wheel.events.length===11),'add a case');
const lastId=await e.page.evaluate(()=>state.quiz.wheel.events[10].id);
await e.page.click(`[data-act="wheel-del"][data-id="${lastId}"]`);
check(await e.page.evaluate(()=>state.quiz.wheel.events.length===10),'delete a case');
await e.page.click(`[data-act="wheel-move"][data-delta="1"] >> nth=0`);
check(await e.page.evaluate(()=>state.quiz.wheel.events[1].label==='Or massif'),'move a case down');
await e.page.click('[data-act="wheel-test"]');
check(await waitFor(()=>e.page.evaluate(()=>document.getElementById('wheel-test-out').textContent.length>3)),'"Faire tourner" lands on a case');
await e.page.screenshot({path:SHOTS+'/editor.png',fullPage:false});
// Export / lecture dans le jeu : la roue du quiz est celle du jeu
const bytes=await e.page.evaluate(async()=>Array.from(await QuizFormat.writeQuizZip(state.quiz,new Map())));
const back=await h.page.evaluate(async b=>{const {quiz}=await QuizFormat.readQuizZip(new Blob([new Uint8Array(b)]));return QuizFormat.wheelEventsOf(quiz).map(x=>x.label);},bytes);
check(back.length===10&&back[1]==='Or massif','exported wheel is the one the game uses');
// Revenir à la roue par défaut
await e.page.click('[data-act="wheel-reset"]');
await e.page.click('.modal .btn-danger, .modal button:has-text("Revenir")').catch(()=>{});
check(await waitFor(()=>e.page.evaluate(()=>!state.quiz.wheel)),'back to the default wheel');

check(!errs.length,'no page errors '+errs.join(' | '));
await br.close();server.close();console.log(fail?`\n${fail} FAILED`:'\nALL PASS');process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
