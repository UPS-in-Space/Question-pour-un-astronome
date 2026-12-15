// Nouveaux types (dévoilement, ordre, association, réponse libre, son) + éditeur (tester une question, bibliothèque, impression)
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5592;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const SHOTS=path.join(__dirname,'output','shots11');fs.mkdirSync(SHOTS,{recursive:true});

const BUILD=`(async()=>{
  const QF=window.QuizFormat;
  const c=document.createElement('canvas');c.width=400;c.height=300;const g=c.getContext('2d');
  g.fillStyle='#246';g.fillRect(0,0,400,300);g.fillStyle='#fd3';g.beginPath();g.arc(200,150,60,0,7);g.fill();
  const png=await new Promise(r=>c.toBlob(r,'image/png'));
  // Petit son WAV (0,2 s de silence)
  const n=1600,buf=new ArrayBuffer(44+n*2),v=new DataView(buf);const w=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i))};
  w(0,'RIFF');v.setUint32(4,36+n*2,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,8000,true);v.setUint32(28,16000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,n*2,true);
  const wav=new Blob([buf],{type:'audio/wav'});
  const quiz=QF.newQuiz();quiz.meta.title='Quiz Types';
  const add=(type,title,fill)=>{const r=QF.newRound(type);r.title=title;fill(r);quiz.rounds.push(r);return r;};
  add('reveal','Dévoilement',r=>{r.settings.duration=12;const q=QF.newQuestion('reveal');q.q='Quel astre ?';q.a='Le Soleil';q.img='images/astre.png';r.questions.push(q);});
  add('order','Ordre',r=>{const q=QF.newQuestion('order');q.q='Du plus proche au plus loin du Soleil';q.items=['Mercure','Vénus','Terre'];q.points=3;r.questions.push(q);});
  add('match','Associer',r=>{const q=QF.newQuestion('match');q.q='Planète et satellite';q.pairs=[{left:'Terre',right:'Lune'},{left:'Mars',right:'Phobos'},{left:'Jupiter',right:'Europe'}];r.questions.push(q);});
  add('text','Libre',r=>{const q=QF.newQuestion('text');q.q='Premier homme sur la Lune ?';q.a='Neil Armstrong';q.accept=['Armstrong'];q.media='media/son.wav';q.points=2;r.questions.push(q);});
  return {quiz,files:new Map([['images/astre.png',png],['media/son.wav',wav]])};
})()`;

(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,ctx)=>{ctx=ctx||await br.newContext();const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};

// ---------- Zip : format
const h=await mk('host');await h.page.goto(B+'/index.html');
const zipInfo=await h.page.evaluate(async b=>{const {quiz,files}=await eval(b);const z=await QuizFormat.writeQuizZip(quiz,files);const back=await QuizFormat.readQuizZip(z);
  return {bytes:Array.from(z),media:back.images.has('media/son.wav'),mediaType:back.images.get('media/son.wav')&&back.images.get('media/son.wav').type,
    issues:QuizFormat.validateQuiz(back.quiz,p=>back.images.has(p)).filter(i=>i.level==='error').map(i=>i.msg),
    t1:QuizFormat.textAnswerMatches(back.quiz.rounds[3].questions[0],'neil armstrong'),t2:QuizFormat.textAnswerMatches(back.quiz.rounds[3].questions[0],'Armstron'),t3:QuizFormat.textAnswerMatches(back.quiz.rounds[3].questions[0],'Gagarine')};},BUILD);
check(zipInfo.media&&zipInfo.mediaType==='audio/wav','sound kept in the zip');
check(zipInfo.issues.length===0,'quiz with new types is valid '+JSON.stringify(zipInfo.issues));
check(zipInfo.t1&&zipInfo.t2&&!zipInfo.t3,'free answer matching (case, typo, wrong)');

await h.page.setInputFiles('#quiz-file-input',{name:'t.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(zipInfo.bytes)});
await waitFor(()=>h.page.evaluate(()=>!!customGame));
await h.page.click('text=Démarrer');
await waitFor(()=>h.page.evaluate(()=>peer&&peer.open));const code=await h.page.evaluate(()=>roomCode);const pin=await h.page.evaluate(()=>masterPin);
const join=async(l,t)=>{const p=await mk(l);await p.page.setViewportSize({width:390,height:800});await p.page.goto(`${B}/buzzer.html?code=${code}`);await p.page.fill('#team-input',t);await p.page.click('#btn-connect');await waitFor(()=>p.page.isVisible('#buzzer-screen'));return p};
const c=await join('C','Gamma'),d=await join('D','Delta');
const m=await mk('master');await m.page.goto(B+'/master.html');await m.page.fill('#code-input',code);await m.page.fill('#pin-input',pin);await m.page.click('text=Connecter');
await waitFor(()=>m.page.isVisible('#master-screen'));
await h.page.evaluate(()=>{applySettings({timer:0,falseStart:0});goToRules();startPhase1();});
await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_intro'));

// ---------- Image qui se dévoile
await h.page.evaluate(()=>beginCustomRound());
check(await waitFor(()=>h.page.evaluate(()=>!!document.querySelector('.reveal-img.mode-blur'))),'reveal image shown blurred');
check(await h.page.evaluate(()=>qTimer.total===12),'reveal round uses its own duration (even with no general timer)');
await sleep(1500);
const p1=await h.page.evaluate(()=>Number(document.querySelector('.reveal-img').style.getPropertyValue('--p')));
check(p1>0.05&&p1<0.5,'image gets sharper with time ('+p1+')');
await c.page.dispatchEvent('#big-buzzer','mousedown');
await waitFor(()=>h.page.evaluate(()=>currentBuzzedTeam==='Gamma'));
const pA=await h.page.evaluate(()=>document.querySelector('.reveal-img').style.getPropertyValue('--p'));await sleep(800);
const pB=await h.page.evaluate(()=>document.querySelector('.reveal-img').style.getPropertyValue('--p'));
check(pA===pB,'reveal pauses while a team answers');
await h.page.evaluate(()=>resolveBuzz(true));
check(await waitFor(()=>h.page.evaluate(()=>document.querySelector('.reveal-img').style.getPropertyValue('--p')==='1.000')),'image fully revealed with the answer');
await h.page.screenshot({path:SHOTS+'/reveal.png'});
await h.page.evaluate(()=>skipQuestion());
await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_end'));
await h.page.evaluate(()=>{nextCustomRound();beginCustomRound();});

// ---------- Remettre dans l'ordre
check(await waitFor(()=>c.page.evaluate(()=>document.querySelectorAll('.ask-order-pool .ask-order-item').length===3)),'order items on phone');
for(const t of ['Mercure','Vénus','Terre']) await c.page.click(`.ask-order-pool .ask-order-item:has-text("${t}")`);
await c.page.screenshot({path:SHOTS+'/phone-order.png'});
await c.page.click('#ask-body .btn-primary');await c.page.click('#ask-body .btn-primary'); // confirmation légère
for(const t of ['Vénus','Mercure','Terre']) await d.page.click(`.ask-order-pool .ask-order-item:has-text("${t}")`);
await d.page.click('#ask-body .btn-primary');await d.page.click('#ask-body .btn-primary'); // confirmation légère
await waitFor(()=>h.page.evaluate(()=>sim.closed));
await h.page.evaluate(()=>revealSim());
const ord=await h.page.evaluate(()=>({g:sim.results.Gamma,d:sim.results.Delta}));
check(ord.g.correct&&ord.g.points===3,'perfect order gets all points');
check(!ord.d.correct&&ord.d.points===1,'partial order gets part of the points ('+ord.d.points+')');
await h.page.screenshot({path:SHOTS+'/order.png'});
await h.page.evaluate(()=>skipQuestion());
await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_end'));
await h.page.evaluate(()=>{nextCustomRound();beginCustomRound();});

// ---------- Associer
check(await waitFor(()=>c.page.evaluate(()=>document.querySelectorAll('.ask-match-board .mb-left .mb-item').length===3)),'match board on phone');
// Relier au doigt : glisser de l'étiquette de gauche à celle de droite (Gamma), ou toucher l'une puis l'autre (Delta)
const dragLink=async(p,from,to)=>{const a=await p.page.locator('.mb-left .mb-item',{hasText:from}).boundingBox(),b=await p.page.locator('.mb-right .mb-item',{hasText:to}).boundingBox();
  await p.page.mouse.move(a.x+a.width/2,a.y+a.height/2);await p.page.mouse.down();await p.page.mouse.move((a.x+b.x)/2,(a.y+b.y)/2,{steps:4});await p.page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:4});await p.page.mouse.up();};
const tapLink=async(p,from,to)=>{await p.page.locator('.mb-left .mb-item',{hasText:from}).click();await p.page.locator('.mb-right .mb-item',{hasText:to}).click();};
check(await c.page.isDisabled('#ask-body .btn-primary'),'match: validate disabled until all linked');
await dragLink(c,'Terre','Lune');await dragLink(c,'Mars','Phobos');await dragLink(c,'Jupiter','Europe');
check(await c.page.evaluate(()=>document.querySelectorAll('.ask-match-board .mb-link').length===3),'match: three lines drawn by dragging');
await tapLink(d,'Terre','Phobos');await tapLink(d,'Mars','Lune');await tapLink(d,'Jupiter','Europe');
// Relier un élément déjà pris remplace l'ancien lien (un seul partenaire)
await tapLink(d,'Jupiter','Lune');
check(await d.page.evaluate(()=>document.querySelectorAll('.ask-match-board .mb-link').length===2),'match: one partner per item');
await tapLink(d,'Mars','Lune');await tapLink(d,'Jupiter','Europe');
await c.page.screenshot({path:SHOTS+'/match-phone.png'});
await c.page.click('#ask-body .btn-primary');await d.page.click('#ask-body .btn-primary');
await waitFor(()=>h.page.evaluate(()=>sim.closed));
await h.page.evaluate(()=>revealSim());
const mt=await h.page.evaluate(()=>({g:sim.results.Gamma,d:sim.results.Delta}));
check(mt.g.correct&&!mt.d.correct&&mt.d.points<mt.g.points,'matching scored');
check(await waitFor(()=>h.page.evaluate(()=>document.querySelectorAll('#sim-match .mb-link.ok').length===3)),'match reveal: correct pairs linked on screen');
check(await h.page.evaluate(()=>!document.querySelector('#answer .answer-main')&&!/=/.test(document.getElementById('answer').textContent)),'match reveal: no "X = Y" answer text');
check(await waitFor(()=>c.page.evaluate(()=>document.querySelectorAll('.ask-result .mb-link.ok').length===3)),'match result on phone: own lines shown');
check(await waitFor(()=>d.page.evaluate(()=>document.querySelectorAll('.ask-result .mb-link.bad').length===2&&document.querySelectorAll('.ask-result .mb-link.missing').length===2)),'match result on phone: wrong and missed lines');
await sleep(1500);await h.page.screenshot({path:SHOTS+'/match-reveal.png'});
await d.page.screenshot({path:SHOTS+'/match-result.png'});
await h.page.evaluate(()=>skipQuestion());
await waitFor(()=>h.page.evaluate(()=>currentScreen==='c_end'));
await h.page.evaluate(()=>{nextCustomRound();beginCustomRound();});

// ---------- Réponse libre + son
check(await waitFor(()=>h.page.evaluate(()=>!!document.querySelector('#main-content audio'))),'question sound player on host');
check(await waitFor(()=>m.page.isVisible('#tool-media')),'master offers to play the sound');
await m.page.click('#tool-media');
check(await waitFor(()=>c.page.isVisible('#ask-body .ask-text')),'free text input on phone');
await c.page.fill('#ask-body .ask-text','neil armstrong');await c.page.click('#ask-body .btn-primary');await c.page.click('#ask-body .btn-primary'); // confirmation légère
await d.page.fill('#ask-body .ask-text','Gagarine');await d.page.click('#ask-body .btn-primary');await d.page.click('#ask-body .btn-primary'); // confirmation légère
await waitFor(()=>h.page.evaluate(()=>sim.closed));
await h.page.evaluate(()=>revealSim());
const tx=await h.page.evaluate(()=>({g:sim.results.Gamma,d:sim.results.Delta,ds:getTeam('Delta').score}));
check(tx.g.correct&&!tx.d.correct,'free answers judged automatically');
check(await waitFor(()=>m.page.evaluate(()=>document.querySelectorAll('#text-review-list .review-btn').length===2)),'master can review free answers');
await m.page.click('#text-review-list .review-btn:has-text("Delta")');
check(await waitFor(()=>h.page.evaluate(s=>sim.results.Delta.correct&&getTeam('Delta').score===s+2,tx.ds)),'master correction gives the points');
check(await waitFor(()=>d.page.evaluate(()=>document.querySelector('#ask-body').classList.contains('good'))),'phone updated after correction');
await h.page.click('.verdict-btn[data-team="Delta"]');
check(await waitFor(()=>h.page.evaluate(s=>!sim.results.Delta.correct&&getTeam('Delta').score===s,tx.ds)),'host correction can be reverted');
await h.page.screenshot({path:SHOTS+'/text.png'});

// ---------- Éditeur
const e=await mk('editor');await e.page.goto(B+'/editor.html');
await e.page.evaluate(async b=>{const {quiz,files}=await eval(b);state.quiz=quiz;state.images=new Map([...files].map(([p,blob])=>[p,{blob,url:URL.createObjectURL(blob)}]));state.view=quiz.rounds[1].id;quiz.rounds[1].questions.forEach(q=>state.open.add(q.id));renderAll();await saveDraft();},BUILD);
check(await e.page.evaluate(()=>document.querySelectorAll('.seq-row').length===3),'order items editable');
await e.page.click('[data-act="seq-add"]');
check(await e.page.evaluate(()=>state.quiz.rounds[1].questions[0].items.length===4),'add an order item');
await e.page.click('.seq-row >> nth=3 >> [data-act="seq-del"]');
await e.page.click('.seq-row >> nth=0 >> [data-act="seq-move"][data-delta="1"]');
check(await e.page.evaluate(()=>state.quiz.rounds[1].questions[0].items.join(',')==='Vénus,Mercure,Terre'),'move an order item');
await e.page.click('.seq-row >> nth=0 >> [data-act="seq-move"][data-delta="1"]');
// Tester une question
const [pv]=await Promise.all([e.ctx.waitForEvent('page'),e.page.click('.q-card >> nth=0 >> [data-act="q-test"]')]);
pv.on('pageerror',x=>errs.push('preview: '+x.message));
check(await waitFor(()=>pv.evaluate(()=>customGame&&customGame.quiz.rounds.length===1&&QuizFormat.roundQuestions(customGame.quiz.rounds[0]).length===1&&currentScreen==='c_intro')),'"test this question" opens a one-question preview');
await pv.close();
// Bibliothèque
const added=await e.page.evaluate(async()=>{
  const QF=QuizFormat;const old=QF.newQuiz();const r=QF.newRound('order');const q=QF.newQuestion('order');q.q='Ancienne question';q.items=['A','B'];r.questions.push(q);
  const dup=QF.clone(state.quiz.rounds[1].questions[0]);r.questions.push(dup);old.rounds.push(r);
  const z=await QF.writeQuizZip(old,new Map());
  const before=state.quiz.rounds[1].questions.length;
  await loadLibrary(state.quiz.rounds[1].id,[new File([z],'ancien.quiz.zip')]);
  const rows=document.querySelectorAll('.lib-row').length,dupUnchecked=!document.querySelector('.lib-row.dup input').checked;
  importFromLibrary();
  return {rows,dupUnchecked,added:state.quiz.rounds[1].questions.length-before};
});
check(added.rows===2&&added.dupUnchecked&&added.added===1,'library imports questions from an old zip (duplicates unchecked) '+JSON.stringify(added));
// Impression
const [pr]=await Promise.all([e.ctx.waitForEvent('page'),e.page.evaluate(()=>{window.print=()=>{};printQuiz(true);})]);
await pr.waitForLoadState();
const prText=await pr.evaluate(()=>{window.print=()=>{};return document.body.innerText;});
check(prText.includes('Quiz Types')&&prText.includes('Réponse')&&prText.includes('Mercure → Vénus → Terre'),'print sheet with answers');
await pr.close();
// Média dans l'éditeur
await e.page.evaluate(()=>{navigate(state.quiz.rounds[3].id);state.open.add(state.quiz.rounds[3].questions[0].id);renderMain();});
check(await e.page.evaluate(()=>!!document.querySelector('.media-field audio')),'sound shown in the editor');
await e.page.screenshot({path:SHOTS+'/editor-text.png',fullPage:false});

console.log('Page errors:',errs.length?errs:'none');
console.log(fail?fail+' FAILURE(S)':'ALL PASSED');
await br.close();server.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(2)});
