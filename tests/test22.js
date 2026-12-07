// v1.2 : aperçu de l'écran des règles depuis l'éditeur, alerte de règle trop longue, accroches du jeu (gameHooks)
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5623;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(150)}return false}
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const ctx=await br.newContext();ctx.on('page',p=>p.on('pageerror',e=>errs.push(e.message)));
const ed=await ctx.newPage();ed.on('dialog',d=>d.accept());await ed.goto(B+'/editor.html');
await waitFor(()=>ed.evaluate(()=>typeof state!=='undefined'&&!!state.quiz));
// Quiz avec règles, sept manches, une règle de manche trop longue
await ed.evaluate(()=>{const quiz=QF.newQuiz();quiz.meta.title='Règles';quiz.meta.rules='Pas de **téléphone** pour chercher !';
  for(let i=0;i<7;i++){const r=QF.newRound('qcm');r.title='M'+(i+1);const q=QF.newQuestion('qcm');q.q='Q'+i;q.choices=[{text:'a',correct:true},{text:'b',correct:false}];r.questions.push(q);quiz.rounds.push(r);}
  quiz.rounds[0].rules='Une règle '+'très '.repeat(40)+'longue.';quiz.rounds[1].rules='Règle courte.';loadQuiz(quiz,new Map());});
const issues=await ed.evaluate(()=>QF.validateQuiz(state.quiz).map(i=>i.msg));
check(issues.some(m=>/Manche 1 : règle longue/.test(m)),'long round rule warned');
check(!issues.some(m=>/Manche 2 : règle longue/.test(m)),'short round rule not warned');
await ed.evaluate(()=>navigate('quiz'));
check(await waitFor(()=>ed.isVisible('[data-act="rules-preview"]')),'rules preview button in quiz settings');
const [pv]=await Promise.all([ctx.waitForEvent('page'),ed.click('[data-act="rules-preview"]')]);
check(await waitFor(()=>pv.evaluate(()=>currentScreen==='rules')),'preview opens directly on the rules screen');
check(await waitFor(async()=>/téléphone/.test(await pv.textContent('.rules-own'))),'own rules shown on the preview');
check(/Règle courte/.test(await pv.textContent('.rules-grid')),'round rule shown on its card');
// Accroches : une accroche qui plante ne bloque pas le jeu, false annule l'appel
const hooks=await pv.evaluate(()=>{const out={};let n=0;window.hookProbe=x=>{n+=x;return n};
  gameHooks.after('hookProbe',()=>{throw new Error('accroche cassée')});const before=errorLog.length;
  out.ran=hookProbe(2)===2;out.logged=errorLog.length>before;
  gameHooks.before('hookProbe',x=>x<0?false:undefined);out.cancel=hookProbe(-5)===undefined&&n===2;return out;});
check(hooks.ran&&hooks.logged,'failing hook logged, game function still ran');
check(hooks.cancel,'before hook returning false cancels the call');
console.log('Page errors:',errs.length?errs:'none');check(!errs.length,'no page errors');
console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
