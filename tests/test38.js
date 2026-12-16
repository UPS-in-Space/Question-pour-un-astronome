// Classer : nouveau type (2 ou 3 catégories) - format, téléphone, points, révélation, éditeur
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5638;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const OUT=path.join(__dirname,'output','shots38');fs.mkdirSync(OUT,{recursive:true});
const BUILD=`(()=>{const QF=window.QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Classer';
  const r=QF.newRound('sort');r.title='Classer';const q=QF.newQuestion('sort');q.q='Planète ou étoile ?';q.cats=['Planète','Étoile'];
  q.items=[{text:'Mars',cat:0},{text:'Sirius',cat:1},{text:'Vénus',cat:0},{text:'Véga',cat:1}];r.questions.push(q);quiz.rounds.push(r);
  const r2=QF.newRound('mixed');r2.title='Mixte';const q2=QF.newQuestion('sort',true);q2.q='Où ?';q2.cats=['Lune','Mars','Soleil'];q2.scoring.mode='exact';
  q2.items=[{text:'Mer de la Tranquillité',cat:0},{text:'Olympus Mons',cat:1},{text:'Couronne',cat:2}];r2.questions.push(q2);quiz.rounds.push(r2);
  return quiz;})()`;
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async n=>{const ctx=await br.newContext();const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};
const h=await mk('host');await h.page.goto(B+'/index.html');
const info=await h.page.evaluate(async b=>{const QF=QuizFormat;const quiz=eval(b);const z=await QF.writeQuizZip(quiz,new Map());const back=await QF.readQuizZip(z);
  const bad=QF.normalizeQuiz({rounds:[{type:'sort',questions:[{type:'sort',q:'x',cats:['a','b','c','d'],items:[{text:'z',cat:9},{text:'y',cat:-3}]}]}]});
  const empty=Object.assign(QF.newQuestion('sort'),{q:'x'});
  return {bytes:Array.from(z),issues:QF.validateQuiz(back.quiz,()=>true).filter(i=>i.level==='error').map(i=>i.msg),q:back.quiz.rounds[0].questions[0],
    bad:bad.rounds[0].questions[0],emptyMsgs:QF.validateQuestion(empty,'sort').map(i=>i.msg),ans:QF.answerText(back.quiz.rounds[0].questions[0],'sort'),
    mix:QF.MIX_TYPES?QF.MIX_TYPES.includes('sort'):true,label:QF.TYPES.sort&&QF.TYPES.sort.label};},BUILD);
check(info.issues.length===0,'quiz with sort questions is valid '+JSON.stringify(info.issues));
check(info.q.cats.join()==='Planète,Étoile'&&info.q.items.length===4&&info.q.items[1].cat===1,'cats and items kept in the zip');
check(info.bad.cats.length===3&&info.bad.items[0].cat===2&&info.bad.items[1].cat===0,'normalize: max 3 cats, categories clamped');
check(info.emptyMsgs.some(m=>/catégorie/.test(m))&&info.emptyMsgs.some(m=>/éléments/.test(m)),'empty sort question flagged');
check(info.ans==='Planète : Mars, Vénus · Étoile : Sirius, Véga','answer text by category ('+info.ans+')');
check(info.label==='Classer','type label');
await h.page.setInputFiles('#quiz-file-input',{name:'t.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(info.bytes)});
await waitFor(()=>h.page.evaluate(()=>!!customGame));await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));const code=await h.page.evaluate(()=>roomCode);
const join=async(l,t,w=390,hh=800)=>{const p=await mk(l);await p.page.setViewportSize({width:w,height:hh});await p.page.goto(`${B}/buzzer.html?code=${code}`);await p.page.fill('#team-input',t);await p.page.click('#btn-connect');await waitFor(()=>p.page.isVisible('#buzzer-screen'));return p};
const c=await join('C','Gamma'),d=await join('D','Delta',320,568);
await h.page.evaluate(()=>{applySettings({timer:0});goToRules();startPhase1();});
await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_intro'));
await h.page.evaluate(()=>beginCustomRound());
check(await waitFor(()=>c.page.isVisible('.sort-current')),'phone shows the item to sort');
check(await c.page.evaluate(()=>/^Classer/.test(document.getElementById('ask-kind').textContent)),'phone says « Classer »');
check(await h.page.evaluate(()=>document.querySelectorAll('.sort-head').length===2&&document.querySelectorAll('.sort-pool .sort-chip').length===4),'screen: 2 category heads, 4 shuffled items');
check(await c.page.evaluate(()=>document.querySelectorAll('.sort-target').length===2&&/1 \/ 4/.test(document.querySelector('.sort-count').textContent)),'phone: 2 bins, counter 1 / 4');
// Gamma : tout juste (en lisant l'élément affiché)
const place=async(p,good)=>{for(let k=0;k<4;k++){const t=await p.page.evaluate(()=>document.querySelector('.sort-current .sort-item').textContent);
  const cat=['Mars','Vénus'].includes(t)?0:1;await p.page.click(`.sort-bin.k${good(t)?cat:1-cat} .sort-target`);await sleep(60);}};
await place(c,()=>true);
check(await c.page.evaluate(()=>document.querySelector('.sort-current').classList.contains('done')&&!document.querySelector('#ask-body .btn-primary').disabled),'all sorted: Valider enabled');
// Reclasser : toucher un élément rangé le remet en jeu
await c.page.click('.sort-bin.k0 .sort-chip >> nth=0');
check(await c.page.evaluate(()=>!document.querySelector('.sort-current').classList.contains('done')&&document.querySelector('#ask-body .btn-primary').disabled),'tapping a sorted item puts it back');
await c.page.click('.sort-bin.k0 .sort-target');
await c.page.click('#ask-body .btn-primary');await c.page.click('#ask-body .btn-primary');
// Delta (petit écran) : Sirius mal rangé
await place(d,t=>t!=='Sirius');
const fits=await d.page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1);
check(fits,'small phone: no horizontal overflow');
await d.page.screenshot({path:path.join(OUT,'phone-small.png')});
await d.page.click('#ask-body .btn-primary');await d.page.click('#ask-body .btn-primary');
check(await waitFor(()=>h.page.evaluate(()=>sim.closed)),'both answered → closed');
await h.page.evaluate(()=>revealSim());
const res=await h.page.evaluate(()=>({g:sim.results.Gamma,d:sim.results.Delta,P:QuizFormat.questionPoints(sim.q)*bonusFactor(),cols:document.querySelectorAll('.sort-col').length,
  rows:[...document.querySelectorAll('.sort-col')].map(c=>c.querySelectorAll('li').length),siriusWho:[...document.querySelectorAll('.sort-col li')].find(l=>/Sirius/.test(l.textContent)).querySelector('em')?.textContent||''}));
check(res.g.correct&&res.g.points>0,'perfect sort scores ('+res.g.points+')');
check(!res.d.correct&&res.d.points===Math.round(res.P*3/4),'partial: 3/4 of the points ('+res.d.points+' / '+res.P+')');
check(res.cols===2&&res.rows.join()==='2,2','reveal: items in their column');
check(res.siriusWho.length>0&&res.siriusWho.length<4,'reveal: only the teams that sorted Sirius right are shown next to it');
check(await waitFor(()=>c.page.evaluate(()=>/Planète : Mars/.test(document.body.textContent))),'phone result shows the right answer');
check(await d.page.evaluate(()=>/3 \/ 4 bien classés/.test(document.body.textContent)),'phone result: 3 / 4 bien classés');
await sleep(1500);await h.page.screenshot({path:path.join(OUT,'reveal.png')});
await c.page.screenshot({path:path.join(OUT,'phone-result.png')});
// ---------- Manche mixte : 3 catégories, tout ou rien
await h.page.evaluate(()=>skipQuestion());await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_end'));await h.page.evaluate(()=>{nextCustomRound();beginCustomRound();});
check(await waitFor(()=>c.page.evaluate(()=>document.querySelectorAll('.sort-target').length===3)),'mixed round: 3 bins');
await c.page.screenshot({path:path.join(OUT,'phone-3cats.png')});
const ans=await h.page.evaluate(()=>{sim.answers={Gamma:{value:[0,1,2],elapsed:1000},Delta:{value:[0,1,0],elapsed:1000}};sim.closed=true;revealSim();return {g:sim.results.Gamma.points,d:sim.results.Delta.points};});
check(ans.g>0&&ans.d===0,'exact mode: all or nothing');
// Répétition : réponses simulées valides
const rnd=await h.page.evaluate(()=>{const v=simRandomValue?simRandomValue(sim):null;return v;}).catch(()=>null);
// ---------- Éditeur
const e=await mk('editor');await e.page.setViewportSize({width:1300,height:900});await e.page.goto(B+'/editor.html');await e.page.evaluate(()=>localStorage.setItem('qpa_ed_alltypes','1'));
await e.page.evaluate(()=>indexedDB.deleteDatabase('qpa-editor'));await e.page.reload();
await e.page.click('.ed-sidebar >> text=Ajouter une manche');
check(await e.page.isVisible('.type-card[data-type="sort"]'),'type picker offers Classer');
await e.page.click('.type-card[data-type="sort"]');
await e.page.click('[data-act="add-question"]');
await e.page.fill('.q-card.open .sort-cats input >> nth=0','Planète');
await e.page.fill('.q-card.open .sort-cats input >> nth=1','Étoile');
await e.page.fill('.q-card.open .sort-row >> nth=0 >> input','Mars');
await e.page.click('.q-card.open .sort-row >> nth=0 >> [data-act="sort-cat"][data-k="1"]');
await e.page.click('.q-card.open [data-act="sort-add"]');
await e.page.click('.q-card.open [data-act="sort-cat-add"]');
await e.page.click('.q-card.open .sort-row >> nth=4 >> [data-act="sort-cat"][data-k="2"]');
let st=await e.page.evaluate(()=>{const q=state.quiz.rounds[0].questions[0];return {cats:q.cats.slice(),items:q.items.map(x=>x.text+':'+x.cat)};});
check(st.cats.length===3&&st.cats[0]==='Planète'&&st.items.length===5&&st.items[0]==='Mars:1'&&st.items[4]===':2','editor: names, category toggle, add item, 3rd category ('+JSON.stringify(st)+')');
await e.page.click('.q-card.open [data-act="sort-cat-del"]');
st=await e.page.evaluate(()=>{const q=state.quiz.rounds[0].questions[0];return {n:q.cats.length,max:Math.max(...q.items.map(x=>x.cat))};});
check(st.n===2&&st.max===1,'removing the 3rd category moves its items');
await e.page.screenshot({path:path.join(OUT,'editor.png')});
await e.page.setViewportSize({width:390,height:844});await sleep(200);
check(await e.page.evaluate(()=>{const c=document.querySelector('.q-card.open .sort-row');return c&&c.scrollWidth<=c.clientWidth+2;}),'editor sort row fits on a phone');
await e.page.screenshot({path:path.join(OUT,'editor-phone.png'),fullPage:false});
check(errs.length===0,'no page errors '+JSON.stringify(errs));
await br.close();server.close();console.log(fail?`\n${fail} FAILED`:'\nALL PASSED');process.exit(fail?1:0);})().catch(e=>{console.error(e);process.exit(1)});
