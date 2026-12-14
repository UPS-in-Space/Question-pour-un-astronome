// Règles en cartes qui défilent (écran, clavier, télécommande), réactions repliées et cartes de jokers sur le téléphone, scores de la télécommande
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5632;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(150)}return false}
const OUT=path.join(__dirname,'output');fs.mkdirSync(OUT,{recursive:true});
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,mobile)=>{const ctx=await br.newContext(mobile?{viewport:{width:360,height:740}}:{viewport:{width:1440,height:900}});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return page};
const h=await mk('host');await h.goto(B+'/index.html');
await h.click('text=Démarrer');
check(await waitFor(()=>h.evaluate(()=>peer&&peer.open),40000),'room open');
const code=await h.evaluate(()=>roomCode),pin=await h.evaluate(()=>masterPin);
const p=await mk('phone',true);await p.goto(`${B}/buzzer.html?code=${code}`);await p.fill('#team-input','Alpha');await p.click('#btn-connect');
check(await waitFor(()=>p.isVisible('#buzzer-screen'),40000),'phone joined');
await h.evaluate(()=>{addTeam('Beta');addTeam('Gamma');getTeam('Beta').score=7;getTeam('Gamma').score=3;updateScoreboard();});

// ---------- 1. Règles : toutes, ou une par une
await h.evaluate(()=>goToRules());
check(await waitFor(()=>h.isVisible('.rules-viewbar >> text=Une par une')),'rules screen offers "one at a time"');
check(await h.evaluate(()=>!document.querySelector('.rules-grid').classList.contains('rules-carousel')),'grid by default');
await h.click('.rules-viewbar >> text=Une par une');
check(await waitFor(()=>h.evaluate(()=>document.querySelector('.rules-grid.rules-carousel .rule-card.is-active')&&document.querySelectorAll('.rules-carousel .rule-card.is-active').length===1)),'carousel: one card in front');
check(await h.evaluate(()=>/1 \/ 3/.test(document.querySelector('.rv-count').textContent)&&/Qualifications/.test(document.querySelector('.rule-card.is-active h3').textContent)),'first round shown, counter 1 / 3');
await sleep(600);await h.screenshot({path:path.join(OUT,'rules-carousel.png')});
await h.keyboard.press('ArrowRight');
check(await waitFor(()=>h.evaluate(()=>/carte/i.test(document.querySelector('.rule-card.is-active h3').textContent))),'→ key: next round');
await h.click('.rules-viewbar [data-rv-step="-1"]');
check(await waitFor(()=>h.evaluate(()=>/Qualifications/.test(document.querySelector('.rule-card.is-active h3').textContent))),'‹ button: previous round');
{const g=await h.locator('.rules-carousel').boundingBox();const side=await h.locator('.rules-carousel .rule-card >> nth=1').boundingBox();await h.mouse.click(g.x+g.width-50,side.y+side.height/2);}
check(await waitFor(()=>h.evaluate(()=>/2 \/ 3/.test(document.querySelector('.rv-count').textContent))),'clicking a side card brings it to the front');
check(await h.evaluate(()=>JSON.parse(localStorage.getItem('qpa_rules_view'))==='carousel'),'choice kept on this computer');
// Télécommande
const m=await mk('master',true);await m.goto(B+'/master.html');await m.fill('#code-input',code);await m.fill('#pin-input',pin);await m.click('text=Connecter');
check(await waitFor(()=>m.isVisible('#master-screen'),40000),'remote joined');
check(await waitFor(()=>m.isVisible('#rules-nav')),'remote: rules card');
check(await waitFor(()=>m.evaluate(()=>/2 \/ 3/.test(document.getElementById('rules-count').textContent)&&/carte/i.test(document.getElementById('rules-title').textContent))),'remote shows the round on screen');
await m.click('#rules-next');
check(await waitFor(()=>h.evaluate(()=>/3 \/ 3/.test(document.querySelector('.rv-count').textContent))),'remote › : next card on the screen');
check(await waitFor(()=>m.evaluate(()=>document.getElementById('rules-next').disabled)),'remote: last card, › disabled');
await m.screenshot({path:path.join(OUT,'remote-rules.png')});
await m.click('#rules-grid-btn');
check(await waitFor(()=>h.evaluate(()=>!document.querySelector('.rules-grid').classList.contains('rules-carousel'))),'remote switches back to all rules');
await m.click('#rules-car-btn');
check(await waitFor(()=>h.evaluate(()=>document.querySelector('.rules-grid').classList.contains('rules-carousel'))),'remote switches to one at a time');

// ---------- 2. Scores de la télécommande
await m.click('#tab-btn-teams');
check(await waitFor(()=>m.isVisible('#score-list .score-row')),'score sheet open');
check(await m.evaluate(()=>{const rows=[...document.querySelectorAll('#score-list .score-row')];return rows.length===3&&/Beta/.test(rows[0].textContent)&&rows[0].querySelector('.score-rank').textContent==='🥇'&&/en tête/.test(rows[0].textContent)&&/à 4 pts de la tête/.test(rows[1].textContent);}),'ranking with medals and gap to the leader');
check(await m.evaluate(()=>/3 équipes · \d connectée/.test(document.getElementById('score-summary').textContent)),'summary: teams and connected');
check(await m.evaluate(()=>[...document.querySelectorAll('.score-more')].every(x=>x.hidden)),'team management folded');
await m.click('#score-list .score-row:has-text("Gamma") .score-who');
check(await waitFor(()=>m.isVisible('#score-list .score-row:has-text("Gamma") .score-more')),'tap a team: its management unfolds');
await m.click('#score-list .score-row:has-text("Gamma") .btn-tiny.plus.wide >> text=+10');
check(await waitFor(()=>h.evaluate(()=>getTeam('Gamma').score===13)),'+10 from the remote');
check(await waitFor(()=>m.evaluate(()=>/Gamma/.test(document.querySelector('#score-list .score-row').textContent))),'list re-sorted, Gamma now first');
check(await m.isVisible('#score-list .score-row:has-text("Gamma") .score-more'),'unfolded team stays open after the update');
await m.click('#score-list .score-row:has-text("Beta") .btn-tiny.minus >> nth=0');
check(await waitFor(()=>h.evaluate(()=>getTeam('Beta').score===6)),'−1 straight from the row');
await m.screenshot({path:path.join(OUT,'remote-scores.png')});
await m.click('#score-overlay >> text=Fermer');

// ---------- 3. Téléphone : réactions repliées, jokers en cartes
check(await p.evaluate(()=>document.querySelector('.react-panel').hidden&&!!document.querySelector('.react-toggle')),'phone: reactions folded behind one button');
await p.click('.react-toggle');
check(await waitFor(()=>p.isVisible('.react-panel .react-quick')),'button unfolds the reactions');
await sleep(400);await p.screenshot({path:path.join(OUT,'phone-reactions.png')});
check(await p.evaluate(()=>{const r=document.querySelector('.react-quick .react-btn').getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2).closest('.react-panel')!==null;}),'reaction panel above the buzzer');
await p.click('.react-toggle');
check(await waitFor(()=>p.evaluate(()=>document.querySelector('.react-panel').hidden)),'and folds them again');
await h.evaluate(()=>{applySettings({jokerTime:1,jokerHint:2,jokerSteal:1,jokerShield:1,timer:30});startPhase1();if(readingPhase)endReadingPhase();});
check(await waitFor(()=>p.evaluate(()=>document.querySelectorAll('#joker-bar .joker-chip').length>=3)),'phone: joker cards');
check(await waitFor(()=>m.evaluate(()=>getComputedStyle(document.getElementById('rules-nav')).display==='none')),'remote: rules card gone once the rules are over');
check(await p.evaluate(()=>{const c=document.querySelector('#joker-bar [data-kind=hint]');return !c||(!!c.querySelector('.jk-ico')&&!!c.querySelector('.jk-txt b')&&c.querySelector('.jk-left').textContent==='×2');}),'card: icon, name, number left');
check(await p.evaluate(()=>{const j=document.getElementById('joker-bar').getBoundingClientRect(),t=document.querySelector('.react-toggle').getBoundingClientRect();return j.right<=t.left+1;}),'jokers do not overlap the reactions button');
await p.screenshot({path:path.join(OUT,'phone-jokers.png')});
{let dialogs=0;p.on('dialog',()=>dialogs++);
const used=()=>h.evaluate(()=>Object.values(teamJokers(getTeam('Alpha'))).reduce((a,b)=>a+b,0));const u0=await used();
await h.evaluate(()=>{buzzForTeam('Beta');});await waitFor(()=>h.evaluate(()=>currentBuzzedTeam==='Beta'));await h.evaluate(()=>resolveBuzz(false));
check(await waitFor(()=>p.evaluate(()=>/Vol possible/.test(document.body.textContent))),'after a miss: buzzers held, "Vol possible" on the phone');
check(await h.evaluate(()=>stealWaitActive()),'steal window running (default 2 s)');
await h.evaluate(()=>handleIncomingBuzz('Alpha',connections['Alpha']));
check(await h.evaluate(()=>!currentBuzzedTeam&&!buzzWindow),'a plain buzz is refused during the steal window');
await waitFor(()=>p.isEnabled('#joker-bar [data-kind=steal]'),8000);
await p.click('#joker-bar [data-kind=steal]');
check(await waitFor(async()=>(await used())>u0),'joker played in one tap');
check(dialogs===0&&!(await p.isVisible('.ui-dialog')),'no confirmation box for a joker');}
check(await waitFor(()=>h.evaluate(()=>currentBuzzedTeam==='Alpha'&&!stealWaitActive())),'steal: Alpha has the hand, window closed');
await h.evaluate(()=>resolveBuzz(false));
check(await waitFor(()=>p.evaluate(()=>!/Vol possible/.test(document.body.textContent)))&&await h.evaluate(()=>!stealWaitActive()),'nobody holds a steal joker any more: no waiting');
// ---------- 4. Faux départ « verrouillé » : bouton bloqué pendant la lecture, sans pénalité
await h.evaluate(()=>{applySettings({falseStart:3});goToNextQuestion();});
check(await waitFor(()=>h.evaluate(()=>!!readingPhase)),'locked mode: reading phase runs');
check(await waitFor(()=>p.evaluate(()=>/Écoutez la question/.test(document.body.textContent)&&document.getElementById('big-buzzer').className!=='buzzer-ready')),'phone button locked during reading');
await p.dispatchEvent('#big-buzzer','mousedown');await sleep(500);
check(await h.evaluate(()=>!getTeam('Alpha').falseStart&&!getTeam('Alpha').blocked&&!currentBuzzedTeam),'press during reading: ignored, no penalty');
await h.evaluate(()=>endReadingPhase());
check(await waitFor(()=>p.evaluate(()=>document.getElementById('big-buzzer').className==='buzzer-ready')),'reading over: button opens');
check(await h.evaluate(()=>{showRules();return /verrouillés jusqu'à la fin de la lecture/.test(document.querySelector('.rules-intro').textContent);}),'rules screen explains the locked mode');
// ---------- 5. Confirmations dans la page, pas dans une fenêtre du navigateur
{let dialogs=0;h.on('dialog',()=>dialogs++);const before=await h.evaluate(()=>currentScreen);
await h.evaluate(()=>{saveGameState();startGame();});
check(await waitFor(()=>h.evaluate(()=>/Commencer une nouvelle partie/.test((document.querySelector('.ui-dialog')||{}).textContent||''))),'new game: confirmation inside the page');
await sleep(500);await h.screenshot({path:path.join(OUT,'ui-dialog.png')});
await h.keyboard.press('Escape');
check(await waitFor(()=>h.evaluate(()=>!document.querySelector('.ui-dialog'))),'Escape closes it');
check(await h.evaluate(b=>currentScreen===b,before)&&dialogs===0,'cancelled: game untouched, no browser box');}
console.log('Page errors:',errs.length?errs:'none');check(!errs.length,'no page errors');
console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
