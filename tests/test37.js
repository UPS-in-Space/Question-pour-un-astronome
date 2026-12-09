// Carte du ciel : magnitude limite choisie dans l'éditeur (demi-magnitudes, carte redessinée, respectée en jeu),
// figures habituelles des constellations (Stellarium) ou détaillées, et délai entre deux réactions à 0 par défaut
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5637;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}

(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,opts)=>{const ctx=await br.newContext(opts||{});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};

// ---------- Réglage par défaut des réactions
const h=await mk('host');await h.page.goto(B+'/index.html');
check(await h.page.evaluate(()=>readSettings().reactionDelay===0),'reaction delay defaults to 0');

// ---------- Format : magnitudes
const mags=await h.page.evaluate(()=>{const QF=QuizFormat;const n=m=>QF.normalizeQuestion?null:null;
  const quiz=v=>QF.normalizeQuiz({format:'qpa-quiz',version:2,meta:{title:'x'},rounds:[{type:'sky',questions:[{type:'sky',q:'?',show:{mag:v}}]}]}).rounds[0].questions[0].show.mag;
  return [quiz(4.5),quiz(4.3),quiz(9),quiz(1),quiz('x'),QF.SKY_MAGS.join()];});
check(JSON.stringify(mags)==='[4.5,4.5,6,2,5,"2,2.5,3,3.5,4,4.5,5,5.5,6"]','half magnitudes kept, others rounded and clamped '+JSON.stringify(mags));

// ---------- Figures
await h.page.evaluate(()=>SkyMap.load());
const fig=await h.page.evaluate(()=>{const n=(id,m)=>SkyMap.figure(id,m).stars;
  return {aurS:n('Aur','simple'),aurF:n('Aur','full'),andS:n('And','simple'),andF:n('And','full'),cepS:n('Cep','simple'),perS:n('Per','simple'),perF:n('Per','full'),
    all:Object.keys(SKY_DATA.figures).length,src:SKY_DATA.source,
    // chaque sommet d'une figure est une étoile du catalogue
    snapped:Object.keys(SKY_DATA.figures).every(id=>SkyMap.figure(id).segs.every(s=>{const ok=(ra,dec)=>{for(let i=0;i<SKY_DATA.stars.length;i+=3)if(SKY_DATA.stars[i]===ra&&SKY_DATA.stars[i+1]===dec)return SKY_DATA.stars[i+2]<=6;return false};return ok(s[0],s[1])&&ok(s[3],s[4]);}))};});
check(fig.all===88,'88 usual figures');
check(fig.aurS===6&&fig.cepS===5&&fig.andS<fig.andF&&fig.perS<fig.perF,`usual figures are the familiar ones (Auriga ${fig.aurS}, Cepheus ${fig.cepS}, Andromeda ${fig.andS}/${fig.andF}, Perseus ${fig.perS}/${fig.perF})`);
check(fig.snapped,'every figure vertex is a catalogue star up to magnitude 6');
check(/Stellarium/.test(fig.src)&&fs.existsSync(path.join(ROOT,'vendor/stellarium-figures.LICENSE')),'source and licence credited');

// ---------- Éditeur : magnitude et tracé
const e=await mk('editor',{viewport:{width:1280,height:900}});await e.page.goto(B+'/editor.html');
await e.page.evaluate(async()=>{await SkyMap.load();const QF=QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Ciel';
  const r=QF.newRound('sky');r.title='Ciel';const q=QF.newQuestion('sky');q.q='Où est Vega ?';q.target={ra:279.23,dec:38.78,name:'Véga',body:''};r.questions.push(q);
  const r2=QF.newRound('trace');r2.title='Tracer';const t=QF.newQuestion('trace');r2.questions.push(t);quiz.rounds.push(r,r2);
  state.quiz=quiz;state.view=r.id;state.open.add(q.id);renderAll();});
const sel='select[data-path="show.mag"]';
check(await waitFor(()=>e.page.isVisible(sel)),'magnitude selector shown');
check(await e.page.evaluate(s=>document.querySelectorAll(s+' option').length===9,sel),'nine choices from 2 to 6');
const canvasBefore=await e.page.evaluate(()=>document.querySelector('canvas[data-sky-mode="edit"]'));
await e.page.selectOption(sel,'4.5');
check(await e.page.evaluate(()=>state.quiz.rounds[0].questions[0].show.mag===4.5),'magnitude 4.5 saved as a number');
check(await waitFor(()=>e.page.evaluate(()=>{const c=document.querySelector('canvas[data-sky-mode="edit"]');return c&&!c.dataset.old;})),'map redrawn');
check(await e.page.evaluate(s=>document.querySelector(s).value==='4.5',sel),'selector keeps the chosen value');
await e.page.selectOption(sel,'6');
check(await e.page.evaluate(()=>state.quiz.rounds[0].questions[0].show.mag===6),'magnitude 6 (maximum) can be chosen');
// Tracé : habituel par défaut, détaillé au choix
await e.page.evaluate(()=>{const r=state.quiz.rounds[1];state.view=r.id;state.open.add(r.questions[0].id);renderAll();});
await waitFor(()=>e.page.isVisible('select[data-trace-con]'));
await e.page.selectOption('select[data-trace-con]','Aur');
const t1=await e.page.evaluate(()=>{const q=state.quiz.rounds[1].questions[0];return {n:q.lines.length,fig:q.figure};});
check(t1.fig==='simple'&&t1.n===6,'trace: usual Auriga pentagon (6 lines) by default ('+t1.n+')');
await e.page.click('[data-act="trace-figure"][data-value="full"]');
const t2=await e.page.evaluate(()=>{const q=state.quiz.rounds[1].questions[0];return {n:q.lines.length,fig:q.figure};});
check(t2.fig==='full'&&t2.n>6,'trace: detailed figure on demand ('+t2.n+' lines)');
// Ancien quiz (sans « figure ») : on garde son tracé, marqué détaillé
const old=await e.page.evaluate(()=>QuizFormat.normalizeQuiz({format:'qpa-quiz',version:2,meta:{title:'x'},rounds:[{type:'trace',questions:[{type:'trace',con:'Ori',lines:[[88.79,7.41,81.28,6.35]]}]}]}).rounds[0].questions[0].figure);
check(old==='full','older trace questions keep their figure');

// ---------- En jeu : la magnitude choisie est respectée même en grand champ
const shown=await h.page.evaluate(()=>{const c=document.createElement('canvas');c.width=400;c.height=400;document.body.appendChild(c);
  const m=SkyMap.create(c,{view:{ra:90,dec:20,fov:170},show:Object.assign({},SkyMap.DEFAULT_SHOW,{mag:6})});return true;});
check(shown,'wide map with magnitude 6 draws without error');

check(!errs.length,'no page errors '+errs.join(' | '));
await br.close();server.close();console.log(fail?`\n${fail} FAILED`:'\nALL PASS');process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
