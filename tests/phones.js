// Petits téléphones (320 x 568 et 360 x 640) : aucune question ne défile, le clavier ne cache ni le champ ni le bouton d'envoi
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5615;let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const BUILD=`(async()=>{const QF=window.QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Petit';const r=QF.newRound('mixed');r.title='Tout';
const L='Une question assez longue pour occuper deux ou trois lignes sur un petit téléphone, comme en vrai ?';
const a=QF.newQuestion('qcm',true);a.q=L;a.choices=[{text:'Le fond diffus cosmologique',correct:true},{text:'La ceinture de Kuiper et ses objets',correct:false},{text:'Les points de Lagrange L4 et L5',correct:false},{text:'La limite de Chandrasekhar',correct:false}];r.questions.push(a);
const b=QF.newQuestion('truefalse',true);b.q=L;r.questions.push(b);
const c=QF.newQuestion('estimate',true);c.q=L;c.value=42;c.unit='années-lumière';r.questions.push(c);
const d=QF.newQuestion('text',true);d.q=L;d.a='Neptune';r.questions.push(d);
const e=QF.newQuestion('order',true);e.q=L;e.items=['Mercure','Vénus','La Terre','Mars','Jupiter','Saturne'];r.questions.push(e);
const f=QF.newQuestion('match',true);f.q=L;f.pairs=[{left:'Phobos',right:'Mars'},{left:'Titan',right:'Saturne'},{left:'Io',right:'Jupiter'},{left:'Triton',right:'Neptune'}];r.questions.push(f);
quiz.rounds.push(r);return quiz;})()`;
async function run(br,W,H){
const e=await (await br.newContext()).newPage();await e.goto(B+'/editor.html');
const bytes=await e.evaluate(async b=>{const quiz=await eval(b);return Array.from(await QuizFormat.writeQuizZip(quiz,new Map()));},BUILD);
const h=await (await br.newContext()).newPage();await h.goto(B+'/index.html');
await h.setInputFiles('#quiz-file-input',{name:'p.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(bytes)});
await waitFor(()=>h.isVisible('.custom-quiz-box >> text=Petit'));await h.click('text=Démarrer');
await waitFor(()=>h.evaluate(()=>peer&&peer.open));const code=await h.evaluate(()=>roomCode);
const ctx=await br.newContext({viewport:{width:W,height:H},isMobile:true,hasTouch:true,deviceScaleFactor:2});const a=await ctx.newPage();
await a.goto(`${B}/buzzer.html?code=${code}`);
const m=async(name)=>{const r=await a.evaluate(()=>{const s=document.getElementById('ask-screen');const vis=s&&getComputedStyle(s).display!=='none';return {sh:document.scrollingElement.scrollHeight,ih:innerHeight,sw:document.scrollingElement.scrollWidth,iw:innerWidth,inner:vis?s.scrollHeight-s.clientHeight:0}});if(name!=='login')check(!(r.sh>r.ih+1||r.sw>r.iw+1||r.inner>1),`${W}x${H} ${name}: no scrolling`+(r.inner>1?` (${r.inner}px)`:''));await a.screenshot({path:`output/phones/${W}x${H}-${name}.png`});};
fs.mkdirSync('output/phones',{recursive:true});
await m('login');
await a.fill('#team-input','Les Astronomes Fous');await a.click('#btn-connect');await waitFor(()=>a.isVisible('#buzzer-screen'));
await m('buzzer');
await h.evaluate(()=>{goToRules();startPhase1();beginCustomRound();});
for(const n of ['qcm','truefalse','estimate','text','order','match']){
  await waitFor(()=>a.isVisible('#ask-screen'));await sleep(500);await m(n);
  if(n==='text'||n==='estimate'){ // clavier virtuel : la fenêtre rétrécit
    await a.focus(n==='text'?'.ask-text':'.ask-estimate .field');await a.setViewportSize({width:W,height:Math.round(H*0.55)});await sleep(900);
    const v=await a.evaluate(()=>{const els=[document.activeElement,document.querySelector('#ask-screen .btn-primary, #ask-screen button[type=submit], .ask-send')].filter(Boolean);return els.map(el=>{const r=el.getBoundingClientRect();return el.className+':'+(r.top>=0&&r.bottom<=innerHeight?'visible':'HIDDEN '+Math.round(r.top)+'-'+Math.round(r.bottom)+'/'+innerHeight)})});
    check(v.length===2&&v.every(x=>x.endsWith(':visible')),`${W}x${H} ${n}: keyboard leaves field and send button visible`);await a.screenshot({path:`output/phones/${W}x${H}-${n}-kbd.png`});await a.setViewportSize({width:W,height:H});
  }
  await h.evaluate(()=>{if(currentScreen==='sim_q'){closeSimAnswers();revealSim();}goToNextQuestion();});await sleep(300);
}
await ctx.close();await e.context().close();await h.context().close();}
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});
await run(br,320,568);await run(br,360,640);
await br.close();server.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})().catch(e=>{console.error(e);process.exit(1)});
