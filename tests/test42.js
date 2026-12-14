// Éditeur remanié : réglages de manche repliables (ouverts pour une manche vide, résumé, état gardé),
// « + Question » en tête de liste, en-tête compact sur tablette (menu ⋯), barre d'actions en bas sur téléphone.
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5642;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const OUT=path.join(__dirname,'output','shots42');fs.mkdirSync(OUT,{recursive:true});
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const ctx=await br.newContext({viewport:{width:1366,height:850}});const e=await ctx.newPage();e.on('pageerror',x=>errs.push(x.message));e.on('dialog',d=>d.accept());
await e.goto(B+'/editor.html');await e.evaluate(()=>indexedDB.deleteDatabase('qpa-editor'));await e.reload();await sleep(500);
// Bureau : en-tête complet
check(await e.isVisible('.ed-actions >> text=Nouveau')&&await e.isVisible('.ed-actions >> text=Ouvrir un .zip'),'desktop: "Nouveau" and "Ouvrir un .zip" in the header');
check(await e.isVisible('text=Tester le quiz')&&await e.isVisible('text=Exporter le .zip'),'desktop: full labels');
// Manche vide : réglages ouverts
await e.click('.ed-sidebar >> text=Ajouter une manche');await e.click('.type-card[data-type="buzzer"]');
check(await waitFor(()=>e.evaluate(()=>document.querySelector('.round-settings')&&document.querySelector('.round-settings').open)),'empty round: settings open');
check(await e.isVisible('text=Texte d\'introduction'),'intro field visible');
// Questions ajoutées depuis la tête de liste
await e.click('.list-head [data-act="add-question"]');await e.click('.list-head [data-act="add-question"]');
check(await waitFor(()=>e.evaluate(()=>state.quiz.rounds[0].questions.length===2)),'"+ Question" in the list header adds questions');
// Rechargement de la vue : avec des questions et sans choix de l'auteur, les réglages sont repliés
await e.evaluate(()=>{roundSettingsState.clear();renderMain();});
check(await e.evaluate(()=>!document.querySelector('.round-settings').open),'round with questions: settings folded');
check(await e.evaluate(()=>/2 questions/.test(document.querySelector('.rs-sub').textContent)),'summary shown when folded ('+await e.evaluate(()=>document.querySelector('.rs-sub').textContent)+')');
await e.click('.rs-summary');await sleep(150);
check(await e.isVisible('text=Texte d\'introduction'),'one tap unfolds the settings');
await e.evaluate(()=>renderMain());
check(await e.evaluate(()=>document.querySelector('.round-settings').open),'choice kept when the view is redrawn');
await e.screenshot({path:path.join(OUT,'desktop.png')});
// Tablette : en-tête sur une ligne, Nouveau / Ouvrir dans le menu ⋯
await e.setViewportSize({width:820,height:1100});await sleep(300);
check(await e.isHidden('.ed-actions > .wide-only >> nth=0'),'tablet: "Nouveau" leaves the header');
{const r=await e.evaluate(()=>{const a=document.querySelector('.ed-actions').getBoundingClientRect(),b=document.querySelector('.ed-brand').getBoundingClientRect();return Math.abs((a.top+a.bottom)/2-(b.top+b.bottom)/2);});check(r<20,'tablet: actions on the same line as the logo');}
await e.click('#btn-more');
check(await e.isVisible('#ed-more >> text=Nouveau')&&await e.isVisible('#ed-more >> text=Ouvrir un .zip'),'tablet: "Nouveau" and "Ouvrir un .zip" in the ⋯ menu');
await e.screenshot({path:path.join(OUT,'tablet.png')});
await e.keyboard.press('Escape');await e.click('.ed-main',{position:{x:5,y:5}});
// Téléphone : barre d'actions en bas
await e.setViewportSize({width:390,height:844});await sleep(300);
{const r=await e.evaluate(()=>{const a=document.querySelector('.ed-actions').getBoundingClientRect();return {bottom:a.bottom,top:a.top,h:innerHeight,w:a.width};});
 check(Math.abs(r.bottom-r.h)<2&&r.w>=389,'phone: action bar pinned to the bottom, full width');}
check(await e.evaluate(()=>getComputedStyle(document.getElementById('btn-search'),'::after').content.includes('Chercher')),'phone: short labels');
const n0=await e.evaluate(()=>state.quiz.rounds[0].questions.length);
await e.click('#btn-undo');
check(await waitFor(()=>e.evaluate(n=>state.quiz.rounds[0].questions.length===n-1,n0)),'phone: undo from the bottom bar');
await e.click('#btn-more');
check(await waitFor(()=>e.evaluate(()=>{const m=document.getElementById('ed-more').getBoundingClientRect(),a=document.querySelector('.ed-actions').getBoundingClientRect();return !document.getElementById('ed-more').hidden&&m.bottom<=a.top+1&&m.top>=0;})),'phone: ⋯ menu opens above the bar, on screen');
await e.screenshot({path:path.join(OUT,'phone-menu.png')});
await e.click('#ed-more >> text=Nouveau');await e.click('#confirm-ok');
check(await waitFor(()=>e.evaluate(()=>state.quiz.rounds.length===0)),'phone: "Nouveau" from the menu starts a new quiz');
await e.screenshot({path:path.join(OUT,'phone.png')});
check(errs.length===0,'no page errors '+JSON.stringify(errs));
await br.close();server.close();console.log(fail?`\n${fail} FAILED`:'\nALL PASSED');process.exit(fail?1:0);})().catch(e=>{console.error(e);process.exit(1)});
