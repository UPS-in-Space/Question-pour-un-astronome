// Vérifie que chaque écran tient dans l'affichage, sans défilement, à plusieurs tailles
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5596;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
fs.mkdirSync('shotsfit',{recursive:true});
const BUILD=fs.readFileSync(path.join(__dirname,'test9.js'),'utf8').match(/const BUILD=`([\s\S]*?)`;/)[1];
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
for(const [W,H] of [[1732,954],[1280,720]]){
 const ctx=await br.newContext({viewport:{width:W,height:H}});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(e.message));page.on('dialog',d=>d.accept());
 await page.goto(B+'/index.html');
 const shot=async(name)=>{await sleep(900);
   const r=await page.evaluate(()=>{const m=document.getElementById('main-content');const o=m.querySelector('.fit-outer');const mr=m.getBoundingClientRect(),or=o.getBoundingClientRect();
     const inner=o.firstElementChild.getBoundingClientRect();
     return {scroll:m.scrollHeight-m.clientHeight,top:or.top-mr.top,bottom:mr.bottom-inner.bottom,doc:document.documentElement.scrollHeight-innerHeight,scale:o.firstElementChild.style.transform||'1'}});
   check(r.scroll<=1&&r.top>=-1&&r.doc<=1&&r.bottom>=-1,`${W}x${H} ${name} fits (scale ${r.scale}, scroll ${r.scroll}, bottom ${Math.round(r.bottom)})`);
   await page.screenshot({path:`shotsfit/${W}-${name}.png`});};
 await shot('home');
 // Quiz de base, entraînement
 await page.evaluate(()=>{startPractice();['Les Pulsars','Andromède','Nébuleuse du Crabe','Trou noir','Quasar','Comète'].forEach(n=>addTeam(n));});
 await shot('teams');
 await page.evaluate(()=>goToRules());await shot('rules-base');
 await page.evaluate(()=>{startPhase1();});await sleep(300);
 await page.evaluate(()=>{const q=QUESTIONS.phase1[currentQuestionIndex];q.img='assets/logo.png';q.imgAnswer='assets/logo.png';q.d='Une anecdote assez longue pour prendre de la place sur l\'écran, avec plusieurs lignes de texte qui expliquent la réponse en détail. '.repeat(3);renderGeneralPhase('Qualifications',QUESTIONS.phase1,'startPhase2Categories');});
 await shot('p1-question-img');
 await page.evaluate(()=>revealAnswer());await sleep(800);await shot('p1-answer-img');
 await page.evaluate(()=>{currentQuestionIndex=999;startPhase2Categories();});await shot('p2-cat');
 await page.evaluate(()=>{showPodium&&showPodium();});await sleep(1500);await shot('podium');
 // Quiz personnalisé (8 manches)
 await page.goto(B+'/index.html');
 await page.evaluate(async b=>{const {quiz,png}=await eval(b);setCustomQuiz(quiz,new Map([['images/ciel.png',png]]),'file');showHome();},BUILD);
 await shot('home-custom');
 await page.evaluate(()=>{startPractice();['Les Pulsars','Andromède','Nébuleuse','Trou noir'].forEach(n=>addTeam(n));goToRules();});
 await shot('rules-custom-8');
 for(const [i,n] of [[1,'qcm'],[3,'estimate'],[5,'pin']]){
   await page.evaluate(i=>{startCustomRound(i);beginCustomRound();},i);await shot(n);
   await page.evaluate(()=>{onTimerExpired();revealSim();});await sleep(800);await shot(n+'-reveal');
 }
 await ctx.close();
}
console.log('Page errors:',errs.length?errs:'none');console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
