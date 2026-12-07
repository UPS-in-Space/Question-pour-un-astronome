// v1.1 (2/n) : outils de l'éditeur (annuler / refaire, suppression annulable, recherche, tags, CSV et saisie rapide,
// modèles, changer le type, déplacer vers une autre manche, recadrage, versions, palette, champs en cause, thème clair)
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5617;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json','.zip':'application/zip'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=10000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const OUT=path.join(__dirname,'output','shots16');fs.mkdirSync(OUT,{recursive:true});
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const ctx=await br.newContext({viewport:{width:1600,height:950}});const page=await ctx.newPage();
page.on('pageerror',e=>errs.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!/404/.test(m.text()))errs.push('console: '+m.text())});
await page.goto(B+'/editor.html');await page.evaluate(()=>indexedDB.deleteDatabase('qpa-editor'));await page.reload();
check(await page.isVisible('.welcome-card[data-act="templates"]'),'welcome offers templates');

// Modèle de soirée
await page.click('.welcome-card[data-act="templates"]');
await page.click('[data-act="use-template"][data-id="soiree"]');
check(await waitFor(()=>page.evaluate(()=>state.quiz.rounds.length===4&&state.quiz.rounds[2].themes.length===3)),'template creates 4 rounds (themes ready)');

// Saisie rapide dans la manche 1 (buzzer)
await page.click('.ed-sidebar .round-item >> nth=0');
await page.click('#btn-more');await page.click('#btn-csv');
await page.fill('#csv-text','Quelle est la plus grande planète ? ; Jupiter\nCombien de lunes a Mars ? ; 2\nPremier homme sur la Lune ? ; Neil Armstrong');
await page.click('[data-act="csv-import"]');
check(await waitFor(()=>page.evaluate(()=>state.quiz.rounds[0].questions.length===3&&state.quiz.rounds[0].questions[0].a==='Jupiter')),'quick paste adds 3 buzzer questions');
// CSV avec titres dans le QCM
await page.click('.ed-sidebar .round-item >> nth=1');
await page.click('#btn-more');await page.click('#btn-csv');
await page.fill('#csv-text','question;réponse;choix;choix;choix;difficulté;tags\n"Planète rouge ?";Mars;Vénus;Jupiter;Saturne;2;planètes, facile\nÉtoile la plus proche ?;B;Sirius;Le Soleil;Véga;;étoiles');
await page.click('[data-act="csv-import"]');
const qcm=await page.evaluate(()=>state.quiz.rounds[1].questions);
check(qcm.length===2&&qcm[0].choices[0].text==='Mars'&&qcm[0].choices[0].correct&&qcm[0].choices.length===4&&qcm[0].difficulty===2,'CSV with header: QCM choices, correct first, difficulty');
check(qcm[1].choices[1].correct&&qcm[1].choices[1].text==='Le Soleil','CSV: letter B picks the 2nd choice');
check(qcm[0].tags.join('|')==='planètes|facile','CSV tags');
// Thèmes (à la carte) via colonne thème, nouvelle manche estimation
await page.click('#btn-more');await page.click('#btn-csv');
await page.fill('#csv-text','question;réponse;thème\nDistance Terre-Lune ?;384 400 km;Lune\nMasse de la Lune ?;7,35e22 kg;Lune');
await page.selectOption('#csv-round','new:estimate');
await page.click('[data-act="csv-import"]');
const est=await page.evaluate(()=>state.quiz.rounds[4]);
check(est&&est.type==='estimate'&&est.questions[0].value===384400&&est.questions[0].unit==='km','CSV into a new estimate round (value + unit parsed)');

// Annuler / refaire
const before=await page.evaluate(()=>state.quiz.rounds.length);
await page.evaluate(()=>document.activeElement&&document.activeElement.blur());await page.keyboard.press('Control+z');
check(await waitFor(()=>page.evaluate(n=>state.quiz.rounds.length===n-1,before)),'Ctrl+Z undoes the last import');
await page.keyboard.press('Control+y');
check(await waitFor(()=>page.evaluate(n=>state.quiz.rounds.length===n,before)),'Ctrl+Y redoes it');

// Suppression annulable
await page.click('.ed-sidebar .round-item >> nth=0');
await page.click('[data-act="q-del"] >> nth=0');
check(await page.evaluate(()=>state.quiz.rounds[0].questions.length===2),'question deleted in one click');
await page.click('#toast .toast-btn');
check(await page.evaluate(()=>state.quiz.rounds[0].questions.length===3&&state.quiz.rounds[0].questions[0].a==='Jupiter'),'toast « Annuler » restores it');

// Plus d'options, tags, champ en cause
await page.click('.q-card >> nth=0 >> .q-head');
check(await page.evaluate(()=>!document.querySelector('.q-card.open .more-opts').open),'more options closed when empty');
await page.fill('.q-card.open [data-path="a"]','');await sleep(500);
check(await waitFor(()=>page.isVisible('.q-card.open .field-issue >> text=La réponse est vide')),'issue shown under the faulty field');
await page.fill('.q-card.open [data-path="a"]','Jupiter');
await page.evaluate(()=>document.querySelector('.q-card.open .more-opts').open=true);
await page.fill('.q-card.open [data-path="tags"]','géantes, planètes');await page.press('.q-card.open [data-path="tags"]','Tab');
check(await waitFor(()=>page.evaluate(()=>state.quiz.rounds[0].questions[0].tags.join()==='géantes,planètes')),'tags saved');
check(await page.isVisible('.q-card.open .badge-tag >> text=#géantes'),'tag badge in the card head');

// Recherche
await page.keyboard.press('Escape');await page.evaluate(()=>document.activeElement&&document.activeElement.blur());await page.keyboard.press('/');
await page.fill('#search-text','lune');
check(await waitFor(()=>page.evaluate(()=>document.querySelectorAll('#search-results .search-row').length===4)),'search « lune » finds 4 (« lunes », « Lune »)');
await page.fill('#search-text','');await page.selectOption('#search-tag','planètes');
check(await waitFor(()=>page.evaluate(()=>document.querySelectorAll('#search-results .search-row').length===2)),'filter by tag');
await page.click('#search-results .search-row >> nth=1');
check(await waitFor(()=>page.evaluate(()=>state.view===state.quiz.rounds[1].id)),'result opens its round');

// Déplacer vers une autre manche (QCM → buzzer : type adapté)
const qid=await page.evaluate(()=>state.quiz.rounds[1].questions[0].id);
await page.click(`#card-${qid} [data-act="q-moveto"]`);
await page.click(`[data-act="q-moveto-do"][data-round="${await page.evaluate(()=>state.quiz.rounds[0].id)}"]`);
const moved=await page.evaluate(id=>{const f=findQuestion(id);return f&&{round:state.quiz.rounds.indexOf(f.round),a:f.q.a,choices:'choices' in f.q}},qid);
check(moved&&moved.round===0&&moved.a==='Mars'&&!moved.choices,'moved to the buzzer round, answer kept from the QCM');

// Manche mixte : changer le type
await page.evaluate(()=>{const r=QuizFormat.newRound('mixed');r.title='Mix';const q=QuizFormat.newQuestion('buzzer',true);q.q='Combien de planètes ?';q.a='8';r.questions.push(q);state.quiz.rounds.push(r);touch();renderAll();});
await page.click('.ed-sidebar .round-item >> text=Mix');
await page.click('.q-card >> nth=0 >> .q-head');
await page.click('.q-card.open [data-act="q-retype"][data-qtype="estimate"]');
check(await waitFor(()=>page.evaluate(()=>{const q=state.quiz.rounds[5].questions[0];return q.type==='estimate'&&q.value===8&&q.q==='Combien de planètes ?';})),'mixed: question retyped to estimate, value from the answer');

// Recadrage d'une image
const logo=fs.readFileSync(path.join(ROOT,'assets/logo.png'));
await page.evaluate(async b=>{const blob=new Blob([new Uint8Array(b)],{type:'image/png'});const p=addImage(blob,'png');state.quiz.rounds[5].questions[0].img=p;state.open.add(state.quiz.rounds[5].questions[0].id);touch();renderMain();},Array.from(logo));
await page.evaluate(()=>document.querySelector('.q-card.open .more-opts').open=true);
await page.click('.q-card.open [data-act="img-crop"]');
const st=await page.locator('#crop-stage').boundingBox();
await page.mouse.move(st.x+st.width*0.1,st.y+st.height*0.1);await page.mouse.down();await page.mouse.move(st.x+st.width*0.6,st.y+st.height*0.5,{steps:5});await page.mouse.up();
const oldImg=await page.evaluate(()=>state.quiz.rounds[5].questions[0].img);
await page.click('[data-act="img-crop-apply"]');
check(await waitFor(()=>page.evaluate(o=>{const q=state.quiz.rounds[5].questions[0];return q.img!==o&&hasImage(q.img);},oldImg)),'image cropped into a new file');
await page.evaluate(()=>document.activeElement&&document.activeElement.blur());await page.keyboard.press('Control+z');
check(await waitFor(()=>page.evaluate(o=>state.quiz.rounds[5].questions[0].img===o&&hasImage(o),oldImg)),'undo brings the original image back');

// Palette, durée, tableau de bord, aperçu permanent, thème clair
await page.keyboard.press('Control+k');await page.fill('#palette-input','manche 2');await page.keyboard.press('Enter');
check(await waitFor(()=>page.evaluate(()=>state.view===state.quiz.rounds[1].id)),'Ctrl+K « manche 2 » navigates');
check(await page.isVisible('.crumbs >> text=Manche 2'),'breadcrumb');
check(await page.evaluate(()=>/min/.test(document.querySelector('.round-item .round-dur').textContent)),'sidebar shows estimated duration');
check(await waitFor(()=>page.evaluate(()=>!!document.querySelector('#live-preview .pv-screen'))),'live preview column on a wide screen');
await page.click('.crumb');
check(await page.isVisible('.dashboard >> text=En un coup d'),'dashboard on the quiz view');
await page.click('#btn-more');await page.click('#btn-theme');await sleep(400);
check(await page.evaluate(()=>document.documentElement.classList.contains('ed-light')&&getComputedStyle(document.body).backgroundColor!=='rgb(25, 22, 49)'),'light theme');
await page.screenshot({path:path.join(OUT,'light.png')});await page.evaluate(()=>document.querySelector('.ed-sidebar').scrollIntoView());
await page.click('#btn-more');await page.click('#btn-theme');

// Versions : enregistrer, modifier, revenir
await page.click('#btn-more');await page.click('#btn-versions');await page.click('[data-act="version-now"]');
await waitFor(()=>page.isVisible('#toast >> text=Version enregistrée'));await sleep(300);await page.keyboard.press('Escape');
await page.evaluate(()=>{state.quiz.rounds.splice(0,3);touch();renderAll();});
await page.click('#btn-more');await page.click('#btn-versions');await page.click('.version-row >> nth=0 >> [data-act="version-restore"]');
check(await waitFor(()=>page.evaluate(()=>state.quiz.rounds.length===6)),'restored a previous version');

// Raccourcis : aide, Ctrl+Entrée
await page.click('.ed-sidebar .round-item >> nth=0');
const n0=await page.evaluate(()=>state.quiz.rounds[0].questions.length);
await page.evaluate(()=>document.activeElement&&document.activeElement.blur());await page.keyboard.press('Control+Enter');
check(await waitFor(()=>page.evaluate(n=>state.quiz.rounds[0].questions.length===n+1,n0)),'Ctrl+Enter adds a question');
await page.evaluate(()=>document.activeElement&&document.activeElement.blur());await page.keyboard.press('Shift+?');
check(await waitFor(()=>page.isVisible('.kbd-table')),'« ? » shows the shortcuts');
await page.keyboard.press('Escape');

// Tablette : barre latérale repliable
await page.setViewportSize({width:800,height:1000});
check(!(await page.isVisible('#sidebar')),'tablet: sidebar collapsed');
await page.click('#btn-side');check(await page.isVisible('#sidebar'),'tablet: sidebar opens');
await page.screenshot({path:path.join(OUT,'tablet.png')});

check(!errs.length,'no page errors '+errs.join(' | '));
await br.close();server.close();console.log(fail?`${fail} FAILED`:'ALL PASSED');process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
