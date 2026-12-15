// Fusion de quiz, packs (zip de .quiz.zip) et bibliothèque de l'accueil :
// mergeQuizzes (id uniques, images renommées, ordre des manches), aller-retour readQuizPack/writeQuizPack,
// plusieurs .zip d'un coup → « Vos quiz », un pack → tous ses quiz, fusion depuis l'accueil, export en pack,
// retrait, persistance après rechargement ; éditeur : ouvrir un pack (choix), « Fusionner des quiz ».
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5643;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const OUT=path.join(__dirname,'output','shots43');fs.mkdirSync(OUT,{recursive:true});
// Trois quiz : A et B partagent les mêmes id de manche/question et le même chemin d'image
const MAKE=`async (title,n,col)=>{const QF=window.QuizFormat;const quiz=QF.newQuiz();quiz.meta.title=title;quiz.meta.created='2026-01-0'+n;
  const r=QF.newRound('classic');r.id='r1';r.title=title+' manche';
  for(let i=0;i<2;i++){const q=QF.newQuestion('classic');q.id='q'+i;q.q=title+' Q'+(i+1);q.a='R';r.questions.push(q);}
  r.questions[0].img='images/pic.png';quiz.rounds.push(r);
  const c=document.createElement('canvas');c.width=c.height=4;const x=c.getContext('2d');x.fillStyle=col;x.fillRect(0,0,4,4);
  const blob=await new Promise(res=>c.toBlob(res,'image/png'));
  return Array.from(await QF.writeQuizZip(quiz,new Map([['images/pic.png',blob]])));}`;
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const ctx=await br.newContext({viewport:{width:1280,height:800},acceptDownloads:true});
const h=await ctx.newPage();h.on('pageerror',e=>errs.push('host: '+e.message));h.on('dialog',d=>d.accept());
await h.goto(B+'/index.html');
const za=await h.evaluate(`(${MAKE})('Alpha',1,'#f00')`),zb=await h.evaluate(`(${MAKE})('Bravo',2,'#0f0')`),zc=await h.evaluate(`(${MAKE})('Charlie',3,'#00f')`);
// --- mergeQuizzes
const m=await h.evaluate(async([a,b])=>{const QF=QuizFormat;const A=await QF.readQuizZip(new Uint8Array(a)),Bq=await QF.readQuizZip(new Uint8Array(b));
  const r=QF.mergeQuizzes([A,Bq]);const ids=[];QF.forEachQuestion(r.quiz,q=>ids.push(q.id));
  const imgs=r.quiz.rounds.map(x=>x.questions[0].img);
  const cols=[];for(const p of imgs){const bm=await createImageBitmap(r.images.get(p));const c=new OffscreenCanvas(4,4).getContext('2d');c.drawImage(bm,0,0);cols.push([...c.getImageData(1,1,1,1).data].slice(0,3).join(','));}
  return {title:r.quiz.meta.title,rounds:r.quiz.rounds.map(x=>x.title),rids:new Set(r.quiz.rounds.map(x=>x.id)).size,ids:ids.length,uids:new Set(ids).size,imgs,nimg:r.images.size,cols};},[za,zb]);
check(m.title==='Alpha + Bravo','merged title '+m.title);
check(m.rounds.join('|')==='Alpha manche|Bravo manche','rounds kept in order');
check(m.rids===2&&m.ids===4&&m.uids===4,'round and question ids made unique');
check(m.imgs[0]!==m.imgs[1]&&m.nimg===2,'colliding image path renamed '+m.imgs.join(' / '));
check(m.cols[0]==='255,0,0'&&m.cols[1]==='0,255,0','each round keeps its own picture');
// --- pack aller-retour
const pk=await h.evaluate(([a,b,c])=>{const QF=QuizFormat;const pack=QF.writeQuizPack([{name:'a.quiz.zip',bytes:new Uint8Array(a)},{name:'a.quiz.zip',bytes:new Uint8Array(b)},{name:'c',bytes:new Uint8Array(c)}]);
  const back=QF.readQuizPack(pack);return {n:back.length,names:back.map(x=>x.name),single:QF.readQuizPack(new Uint8Array(a)),pack:Array.from(pack)};},[za,zb,zc]);
check(pk.n===3&&new Set(pk.names).size===3,'pack round trip: 3 quizzes, unique names '+pk.names.join(','));
check(pk.single===null,'a plain quiz is not a pack');
// --- accueil : deux zips d'un coup
await h.setInputFiles('#quiz-file-input',[{name:'alpha.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(za)},{name:'bravo.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(zb)}]);
check(await waitFor(()=>h.evaluate(()=>document.querySelectorAll('.lib-quiz').length===2)),'two zips → two quizzes in "Vos quiz"');
check(await h.evaluate(()=>!customGame),'several zips: nothing loaded yet');
await h.click('.lib-quiz:has-text("Bravo") .lib-main');
check(await waitFor(()=>h.evaluate(()=>customGame&&customGame.quiz.meta.title==='Bravo')),'click loads the quiz');
check(await waitFor(()=>h.evaluate(()=>{const e=document.querySelector('.lib-quiz.is-loaded');return e&&/Bravo/.test(e.textContent)})),'loaded quiz is marked');
// pack : Charlie ajouté, Alpha/Bravo non dupliqués
await h.evaluate(()=>{customGame=null;showHome();});
await h.setInputFiles('#quiz-file-input',{name:'pack.zip',mimeType:'application/zip',buffer:Buffer.from(pk.pack)});
check(await waitFor(()=>h.evaluate(()=>document.querySelectorAll('.lib-quiz').length===3)),'pack adds its quizzes, no duplicates ('+await h.evaluate(()=>document.querySelectorAll('.lib-quiz').length)+')');
await sleep(300);await h.screenshot({path:path.join(OUT,'home-library.png'),fullPage:true});
// fusion depuis l'accueil
await h.click('text=Fusionner / choisir…');
await h.click('.lib-quiz:has-text("Charlie") .lib-main');await h.click('.lib-quiz:has-text("Alpha") .lib-main');
check(await h.evaluate(()=>document.querySelector('.lib-quiz:has(.lib-check)')&&[...document.querySelectorAll('.lib-quiz.is-checked .lib-check')].map(e=>e.textContent).sort().join()==='1,2'),'picked quizzes numbered');
await h.screenshot({path:path.join(OUT,'home-merge.png'),fullPage:true});
await h.click('text=Jouer ces 2 quiz ensemble');
check(await waitFor(()=>h.evaluate(()=>customGame&&customGame.quiz.meta.title==='Charlie + Alpha')),'merged quiz loaded (order of the taps)');
check(await h.evaluate(()=>customGame.quiz.rounds.length===2&&customGame.blobs.size===2),'merged quiz: 2 rounds, 2 pictures');
check(await waitFor(()=>h.evaluate(()=>libIndex.length===4)),'merged quiz kept in the library');
// export en pack
await h.evaluate(()=>{customGame=null;showHome();});
const [dl]=await Promise.all([h.waitForEvent('download'),h.click('text=Exporter en pack')]);
const dp=await dl.path();const dbytes=fs.readFileSync(dp);
check(/^pack-4-quiz-/.test(dl.suggestedFilename()),'pack file name '+dl.suggestedFilename());
check(await h.evaluate(b=>{const p=QuizFormat.readQuizPack(new Uint8Array(b));const idx=fflate.unzipSync(new Uint8Array(b))['index.json'];return p&&p.length===4&&!!idx;},Array.from(dbytes)),'exported pack holds 4 quizzes and index.json');
// retrait
await h.click('.lib-quiz:has-text("Bravo") .lib-del');await h.click('.ui-dialog-ok');
check(await waitFor(()=>h.evaluate(()=>document.querySelectorAll('.lib-quiz').length===3)),'quiz removed');
// persistance
await h.reload();
check(await waitFor(()=>h.evaluate(()=>document.querySelectorAll('.lib-quiz').length===3)),'library kept after reload');
await h.click('.lib-quiz:has-text("Charlie + Alpha") .lib-main');
check(await waitFor(()=>h.evaluate(()=>customGame&&customGame.quiz.rounds.length===2)),'stored quiz loads after reload');
// --- éditeur
const e=await ctx.newPage();e.on('pageerror',x=>errs.push('editor: '+x.message));e.on('dialog',d=>d.accept());
await e.goto(B+'/editor.html');await sleep(800);
// ouvrir un pack → choix
await e.setInputFiles('#open-zip',{name:'pack.zip',mimeType:'application/zip',buffer:Buffer.from(pk.pack)});
check(await waitFor(()=>e.evaluate(()=>document.querySelectorAll('.pack-list li').length===3)),'editor: pack → list of its quizzes');
await e.screenshot({path:path.join(OUT,'editor-pack.png')});
await e.click('.pack-list li:has-text("Bravo") [data-pack-open]');
await e.click('.modal .btn-primary').catch(()=>{});
check(await waitFor(()=>e.evaluate(()=>state.quiz.meta.title==='Bravo')),'editor: one quiz of the pack opened');
// fusionner des quiz dans le quiz ouvert
await e.evaluate(()=>{const m=document.getElementById('ed-more');m.hidden=false;});
check(await e.evaluate(()=>!!document.getElementById('btn-merge')),'editor: "Fusionner des quiz" in the menu');
const [fc]=await Promise.all([e.waitForEvent('filechooser'),e.click('#btn-merge')]);
await fc.setFiles([{name:'alpha.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(za)},{name:'charlie.quiz.zip',mimeType:'application/zip',buffer:Buffer.from(zc)}]);
check(await waitFor(()=>e.evaluate(()=>state.quiz.rounds.length===3)),'editor: rounds appended');
check(await e.evaluate(()=>state.quiz.meta.title==='Bravo'&&state.quiz.rounds.map(r=>r.title).join('|')==='Bravo manche|Alpha manche|Charlie manche'),'editor: title kept, order kept');
check(await e.evaluate(()=>state.images.size===3&&state.dirty),'editor: 3 pictures, marked as modified');
check(errs.length===0,'no page errors '+errs.join(' | '));
await br.close();server.close();console.log(fail?`${fail} FAIL`:'ALL PASS');process.exit(fail?1:0);})().catch(e=>{console.error(e);process.exit(1)});
