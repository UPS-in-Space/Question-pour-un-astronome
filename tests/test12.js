// Quiz partagés (dossier quizzes/) et mode stand (partie automatique)
const http=require('http'),fs=require('fs'),path=require('path'),cp=require('child_process');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5591;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(150)}return false}
const zipPath=path.join(ROOT,'quizzes','test-partage.quiz.zip');
const indexPath=path.join(ROOT,'quizzes','index.json');
const indexBefore=fs.readFileSync(indexPath,'utf8');

(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async n=>{const ctx=await br.newContext();const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return {ctx,page}};
try{
// ---------- Quiz partagé
const h0=await mk('maker');await h0.page.goto(B+'/editor.html');
const bytes=await h0.page.evaluate(async()=>{const QF=QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Soirée partagée';quiz.meta.author='Club';const r=QF.newRound('truefalse');const q=QF.newQuestion('truefalse');q.q='La Lune tourne autour de la Terre.';r.questions.push(q);quiz.rounds.push(r);return Array.from(await QF.writeQuizZip(quiz,new Map()));});
fs.writeFileSync(zipPath,Buffer.from(bytes));
const out=cp.execFileSync('node',[path.join(ROOT,'outils','liste-quiz.js')]).toString();
check(/Soirée partagée/.test(out),'tool lists the shared quiz');
const h=await mk('host');await h.page.goto(B+'/index.html');
check(await waitFor(()=>h.page.isVisible('.shared-quiz:has-text("Soirée partagée")')),'shared quiz offered on home');
await h.page.click('.shared-quiz:has-text("Soirée partagée")');
check(await waitFor(()=>h.page.evaluate(()=>customGame&&customGame.quiz.meta.title==='Soirée partagée')),'shared quiz loaded in one click');
await h.ctx.close();

// ---------- Mode stand
const s=await mk('stand');await s.page.goto(B+'/index.html');
await s.page.click('text=Démarrer');
await waitFor(()=>s.page.evaluate(()=>peer&&peer.open));const code=await s.page.evaluate(()=>roomCode);
const p=await mk('phone');await p.page.goto(`${B}/buzzer.html?code=${code}`);await p.page.fill('#team-input','Visiteurs');await p.page.click('#btn-connect');
await waitFor(()=>s.page.evaluate(()=>teams.length===1));
await s.page.evaluate(()=>applySettings({stand:1,timer:3,p1:2}));
check(await s.page.evaluate(()=>standActive()),'stand mode on');
check(await waitFor(()=>p.page.evaluate(()=>document.getElementById('react-bar').hidden)),'no reactions in stand mode');
await s.page.evaluate(()=>goToRules());
check(await s.page.isVisible('#stand-badge'),'stand badge shown');
check(await waitFor(()=>s.page.evaluate(()=>currentScreen==='p1'),15000),'rules skipped automatically');
check(await waitFor(async()=>(await p.page.getAttribute('#big-buzzer','class'))==='buzzer-locked'),'phone buzzer stays locked (no judge)');
check(await waitFor(()=>s.page.evaluate(()=>isAnswerRevealed),10000),'answer revealed automatically');
const qi=await s.page.evaluate(()=>currentQuestionIndex);
check(await waitFor(()=>s.page.evaluate(i=>currentQuestionIndex>i||currentScreen!=='p1',qi),15000),'next question automatically');
await s.page.evaluate(()=>applySettings({stand:0}));
}finally{
try{fs.unlinkSync(zipPath);}catch(e){}
fs.writeFileSync(indexPath,indexBefore);
}
console.log('Page errors:',errs.length?errs:'none');
console.log(fail?fail+' FAILURE(S)':'ALL PASSED');
await br.close();server.close();process.exit(fail?1:0);
})().catch(e=>{console.error(e);try{fs.unlinkSync(zipPath);}catch(x){}fs.writeFileSync(indexPath,indexBefore);process.exit(2)});
