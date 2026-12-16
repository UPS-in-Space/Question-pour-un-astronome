// Créer un quiz plus vite : mode tableau, collage « Q : / R : », « à compléter » distinct des erreurs,
// page « Le quiz » avec réglages repliés, textes et spéciaux de manche repliés, types les plus utilisés,
// modèles avec barème, aperçu à côté sur écran moyen, nouvelle question qui reprend la précédente.
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5644;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(100)}return false}
const OUT=path.join(__dirname,'output','shots43');fs.mkdirSync(OUT,{recursive:true});
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const ctx=await br.newContext({viewport:{width:1366,height:900}});const e=await ctx.newPage();e.on('pageerror',x=>errs.push(x.message));e.on('dialog',d=>d.accept());
await e.goto(B+'/editor.html');await e.evaluate(()=>{indexedDB.deleteDatabase('qpa-editor');localStorage.clear();});await e.reload();await sleep(500);

// ---------- Choix du type : les plus utilisés d'abord, les autres sur demande
await e.click('.ed-sidebar >> text=Ajouter une manche');
check(await waitFor(()=>e.isVisible('.tp-common .type-card[data-type="buzzer"]')),'type picker: most used types first');
check(await e.evaluate(()=>document.querySelectorAll('.tp-common .type-card').length===6&&document.querySelector('.tp-all').hidden),'6 common types, the others folded');
await e.click('[data-act="tp-all"]');
check(await e.isVisible('.tp-all .type-card[data-type="trace"]'),'"see all types" shows every family');
check(await e.evaluate(()=>localStorage.getItem('qpa_ed_alltypes')==='1'),'choice remembered for next time');
await e.click('.tp-common .type-card[data-type="buzzer"]');await e.waitForSelector('.title-input');

// ---------- Manche vide : « à compléter », pas une erreur
check(await waitFor(()=>e.evaluate(()=>{const p=document.getElementById('check-count');return p.classList.contains('todo')&&/✎/.test(p.textContent);})),'empty round: "to fill in" pill, not an error');
check(await waitFor(()=>e.evaluate(()=>!!document.querySelector('.round-item .issue-dot.todo'))),'sidebar: neutral dot for the empty round');
// Textes et spéciaux repliés tant qu'ils ne servent pas
check(await e.evaluate(()=>{const g=[...document.querySelectorAll('.rs-sub-group')];return g.length===2&&g.every(d=>!d.open)&&/automatiques/.test(g[0].textContent)&&/aucun/.test(g[1].textContent);}),'round texts and specials folded, with a summary');
await e.evaluate(()=>{const d=document.querySelectorAll('.rs-sub-group')[1];d.open=true;});await sleep(100);
await e.click('[data-path="duel"][data-value="top"]').catch(()=>{});
await e.evaluate(()=>{const b=[...document.querySelectorAll('[data-path="duel"]')].find(x=>x.dataset.value&&x.dataset.value!=='');if(b)b.click();});
check(await waitFor(()=>e.evaluate(()=>state.quiz.rounds[0].duel&&document.querySelectorAll('.rs-sub-group')[1].open)),'specials stay open after the view is redrawn');
await e.evaluate(()=>{const b=[...document.querySelectorAll('[data-path="duel"]')].find(x=>x.dataset.value==='');if(b)b.click();});

// ---------- Mode tableau
await e.click('[data-act="qt-mode"][data-mode="table"]');
check(await waitFor(()=>e.isVisible('.qt-list .qt-new-q')),'table mode: an empty row to type in');
await e.click('.qt-new-q');await e.keyboard.type('Quelle est la plus grande planète ?');
check(await waitFor(()=>e.evaluate(()=>state.quiz.rounds[0].questions.length===1&&state.quiz.rounds[0].questions[0].q==='Quelle est la plus grande planète ?')),'typing in the empty row creates the question');
check(await e.evaluate(()=>document.activeElement.classList.contains('qt-q')&&!document.activeElement.classList.contains('qt-new-q')),'cursor stays in the new row');
await e.keyboard.press('Tab');await e.keyboard.type('Jupiter');
check(await waitFor(()=>e.evaluate(()=>state.quiz.rounds[0].questions[0].a==='Jupiter')),'Tab: answer typed in the next cell');
await e.keyboard.press('Tab');await e.keyboard.press('ArrowDown');await sleep(100);
await e.evaluate(()=>{const s=document.querySelector('.qt-row .qt-diff');s.value='2';s.dispatchEvent(new Event('change',{bubbles:true}));});
check(await waitFor(()=>e.evaluate(()=>state.quiz.rounds[0].questions[0].difficulty===2)),'difficulty chosen in the row');
await e.focus('.qt-row[data-qid] .qt-a');await e.keyboard.press('Enter');
check(await e.evaluate(()=>document.activeElement.classList.contains('qt-new-q')),'Enter: goes to the next row (the empty one)');
await e.keyboard.type('Combien de lunes a Mars ?');
check(await waitFor(()=>e.evaluate(()=>state.quiz.rounds[0].questions.length===2&&state.quiz.rounds[0].questions[1].difficulty===2)),'second question created, keeps the previous difficulty');
check(await e.evaluate(()=>document.querySelectorAll('.qt-row[data-qid]').length===2&&!document.querySelector('.q-card')),'two rows, no cards');
check(await waitFor(()=>e.evaluate(()=>{const s=document.querySelectorAll('.qt-row[data-qid] .qt-state')[1];return s&&/error/.test(s.innerHTML);})),'missing answer: error shown on the row');
await e.screenshot({path:path.join(OUT,'tableau.png')});
// Fiche complète depuis une ligne
await e.click('.qt-row[data-qid] [data-act="qt-open"]');
check(await waitFor(()=>e.evaluate(()=>!!document.querySelector('.q-card.open')&&localStorage.getItem('qpa_ed_table')==='0')),'"open card": back to cards, question open');
await e.click('[data-act="qt-mode"][data-mode="table"]');

// QCM, vrai ou faux et estimation en tableau
await e.evaluate(()=>{const add=t=>{const r=QF.newRound(t);r.title=t;const q=QF.newQuestion(t);q.q='Q '+t;r.questions.push(q);state.quiz.rounds.push(r);return r;};
  window._qcm=add('qcm').id;window._tf=add('truefalse').id;window._est=add('estimate').id;touch();renderAll();});
await e.evaluate(()=>navigate(window._qcm));
check(await waitFor(()=>e.evaluate(()=>document.querySelectorAll('.qt-row[data-qid] .qt-choice').length===4&&document.querySelector('.qt-choice.ok'))),'QCM row: 4 propositions, the right one marked');
await e.fill('.qt-choice.ok','Jupiter');
check(await waitFor(()=>e.evaluate(()=>findRound(window._qcm).questions[0].choices.find(c=>c.correct).text==='Jupiter')),'right answer typed in the row');
await e.evaluate(()=>navigate(window._tf));
await e.selectOption('.qt-tf','false');
check(await waitFor(()=>e.evaluate(()=>findRound(window._tf).questions[0].answer===false)),'true/false row: answer set to false');
await e.evaluate(()=>navigate(window._est));
await e.fill('.qt-value','384 400');await e.fill('.qt-unit','km');await e.press('.qt-unit','Tab');
check(await waitFor(()=>e.evaluate(()=>{const q=findRound(window._est).questions[0];return q.value===384400&&q.unit==='km';})),'estimate row: value and unit');
await e.click('[data-act="qt-mode"][data-mode="cards"]');

// ---------- Collage « Q : / R : »
await e.evaluate(()=>navigate(state.quiz.rounds[0].id));
await e.evaluate(()=>showCsvImport());
await e.fill('#csv-text','Q : Quelle planète a des anneaux bien visibles ?\nR : Saturne\nAnecdote : Ils sont faits de glace.\nDifficulté : 1\n\nQ : Qui a marché sur la Lune en premier ?\nR : Neil Armstrong');
check(await waitFor(()=>e.evaluate(()=>/2 questions \(format Q \/ R\)/.test(document.getElementById('csv-count').textContent))),'Q/R text recognised (2 questions)');
await e.click('[data-act="csv-import"]');
check(await waitFor(()=>e.evaluate(()=>{const qs=state.quiz.rounds[0].questions;const s=qs.find(q=>/anneaux/.test(q.q));return qs.length===4&&s&&s.a==='Saturne'&&/glace/.test(s.d)&&s.difficulty===1;})),'Q/R imported with answer, anecdote and difficulty');
await e.evaluate(()=>{const r=findRound(window._qcm);importRows('Q : Étoile la plus proche ?\nA) Sirius\nB) Le Soleil\nC) Véga\nR : B',r.id);});
check(await e.evaluate(()=>{const q=findRound(window._qcm).questions[1];return q&&q.choices.length===3&&q.choices.find(c=>c.correct).text==='Le Soleil';}),'Q/R QCM: "R : B" points at proposition B');

// ---------- Fiches : la nouvelle question reprend la précédente, la précédente se replie
await e.evaluate(()=>{const qs=state.quiz.rounds[0].questions;qs[qs.length-1].tags=['lune'];state.open.add(qs[qs.length-1].id);touch();renderMain();});
await e.click('[data-act="add-question"]');
check(await waitFor(()=>e.evaluate(()=>{const qs=state.quiz.rounds[0].questions;const n=qs[qs.length-1],p=qs[qs.length-2];return qs.length===5&&n.tags.join()==='lune'&&!state.open.has(p.id)&&state.open.has(n.id);})),'new card: keeps the tags, previous card folded');
check(await e.evaluate(()=>{const qs=state.quiz.rounds[0].questions;const c=document.getElementById('card-'+qs[qs.length-1].id);return /À compléter/.test(c.textContent)&&!c.querySelector('.field-issue');}),'blank card: "to fill in" badge, no red under the fields');
check(await e.evaluate(()=>{showCheck();const t=document.querySelector('.check-body').textContent;closeModal();return /à compléter/.test(t);}),'check window lists the "to fill in" items apart');

// ---------- Page « Le quiz » : réglages de la partie repliés sous les manches
await e.evaluate(()=>navigate('quiz'));
check(await waitFor(()=>e.evaluate(()=>{const d=document.getElementById('adv-settings');return d&&!d.open&&/points des questions/.test(d.querySelector('.adv-summary').textContent);})),'quiz page: game settings folded with a summary');
check(await e.evaluate(()=>{const m=document.getElementById('main');const list=m.querySelector('.summary-list'),adv=document.getElementById('adv-settings'),dash=m.querySelector('.dashboard');return list&&dash&&(list.compareDocumentPosition(adv)&Node.DOCUMENT_POSITION_FOLLOWING)&&(dash.compareDocumentPosition(adv)&Node.DOCUMENT_POSITION_FOLLOWING);}),'rounds and dashboard come before the settings');
await e.click('#adv-settings > summary');
check(await waitFor(()=>e.isVisible('#scoring-panel')),'opening shows the scoring panel');
await e.evaluate(()=>renderMain());
check(await e.evaluate(()=>document.getElementById('adv-settings').open&&localStorage.getItem('qpa_ed_adv')==='1'),'open state kept');
await e.screenshot({path:path.join(OUT,'le-quiz.png'),fullPage:true});

// ---------- Modèles avec barème et réglages
await e.evaluate(()=>{state.dirty=false;});
await e.evaluate(()=>showTemplates());await sleep(300);
check(await e.isVisible('[data-act="use-template"][data-id="soiree1h"]')&&await e.isVisible('[data-act="use-template"][data-id="scolaire"]')&&await e.isVisible('[data-act="use-template"][data-id="nuit"]'),'new templates: 1 h evening, school, star night');
await e.click('[data-act="use-template"][data-id="soiree1h"]');
await e.evaluate(()=>{const b=document.querySelector('#modal-root [data-act="confirm-ok"], #modal-root .btn-danger, #modal-root .btn-primary');if(b)b.click();});
check(await waitFor(()=>e.evaluate(()=>state.quiz.meta.title==='Soirée 1 h'&&state.quiz.scoring.mode==='percent'&&state.quiz.rounds.map(r=>r.weight).join()==='15,20,25,15,25')),'"1 h evening": scored on 1000 with round weights');
const scol=await e.evaluate(()=>{const tpl=QUIZ_TEMPLATES.find(t=>t.id==='scolaire');const q=templateQuiz(tpl);return {qcm:q.rounds[1].settings.speedBonus,neg:q.rounds[3].settings.negative};});
check(scol.qcm===false&&scol.neg==='0','"school": no speed bonus, no penalty at the buzzer');

// ---------- Aperçu à côté sur écran moyen
await e.evaluate(()=>navigate(state.quiz.rounds[0].id));
check(await waitFor(()=>e.isVisible('.live-toggle')),'medium screen: "preview beside" button');
check(await e.evaluate(()=>getComputedStyle(document.getElementById('live-preview')).display==='none'),'preview hidden by default');
await e.click('.live-toggle');
check(await waitFor(()=>e.evaluate(()=>getComputedStyle(document.getElementById('live-preview')).display!=='none'&&localStorage.getItem('qpa_ed_live')==='1')),'preview shown beside, choice remembered');
await e.screenshot({path:path.join(OUT,'apercu-a-cote.png')});

check(!errs.length,'no page errors '+errs.join(' | '));
await br.close();server.close();console.log(fail?`\n${fail} FAILED`:'\nALL PASSED');process.exit(fail?1:0);
})().catch(e=>{console.error(e);process.exit(1)});
