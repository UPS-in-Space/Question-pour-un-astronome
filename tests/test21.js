// v1.2 : répétition automatique - le quiz banc d'essai et la partie classique sont joués seuls jusqu'au rapport
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5622;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(250)}return false}
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async n=>{const ctx=await br.newContext();const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());await page.goto(B+'/index.html');return page};
const run=async(label,page)=>{
  await page.click('text=Répétition automatique');
  check(await waitFor(()=>page.evaluate(()=>practiceMode&&!!rehearsal)),label+': rehearsal started in practice mode');
  check(await waitFor(()=>page.isVisible('#rehearsal-report'),1200000),label+': report shown at the end');
  const rep=await page.evaluate(()=>({r:{rounds:rehearsal.rounds||rehearsal.seen.size,questions:rehearsal.questions,sims:rehearsal.sims,buzzes:rehearsal.buzzes,stuck:rehearsal.stuck},title:document.querySelector('#rehearsal-report h2').textContent,errors:errorLog.map(e=>e.kind+': '+e.msg)}));
  console.log(label,JSON.stringify(rep));
  check(!rep.r.stuck,label+': never stuck');
  check(/réussie/.test(rep.title),label+': report says success');
  return rep;
};
const quiz=await mk('quiz');
await quiz.setInputFiles('#quiz-file-input',path.join(ROOT,'quizzes','banc-essai.quiz.zip'));
await waitFor(()=>quiz.evaluate(()=>!!customGame));
const classic=await mk('classic');
const [a,b]=await Promise.all([run('banc-essai',quiz),run('classique',classic)]);
check(a.r.rounds===21&&a.r.sims>=25&&!a.r.stuck,'benchmark: all 21 rounds (every question type) played, simultaneous questions answered');
check(b.r.rounds===3&&b.r.buzzes>0,'classic: 3 rounds played with judged buzzes');
console.log('Page errors:',errs.length?errs:'none');console.log(fail?fail+' FAILURE(S)':'ALL PASSED');
await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
