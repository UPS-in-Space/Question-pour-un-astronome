// Ciel : date et lieu (planètes, vue horizon), oculaire, « Quel astre ? », « Tracer la constellation »
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5634;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(150)}return false}
const OUT=path.join(__dirname,'output');fs.mkdirSync(OUT,{recursive:true});
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n,mobile)=>{const ctx=await br.newContext(mobile?{viewport:{width:360,height:740}}:{viewport:{width:1440,height:900}});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return page};

// ---------- 1. Calculs (positions des astres)
const h=await mk('host');await h.goto(B+'/index.html');
const eclipse=await h.evaluate(()=>{const b=SkyAstro.bodies('2024-04-08T18:18:00Z');const s=b[0],m=b[1];return QuizFormat.skyDistance(s,m);});
check(eclipse<0.6,'eclipse of 8 April 2024: Sun and Moon within 0.6° ('+eclipse.toFixed(2)+'°)');
check(await h.evaluate(()=>SkyAstro.moonPhaseName('2024-04-23T23:49:00Z')==='Pleine lune'),'full moon of 23 April 2024');
check(await h.evaluate(()=>{const o=SkyAstro.observer('2026-06-21T12:00:00Z',43.6,1.44);const s=SkyAstro.body('sun','2026-06-21T12:00:00Z');const hz=o.toHor(s.ra,s.dec);return hz.alt>65&&hz.alt<71&&Math.abs(hz.az-180)<15;}),'Toulouse, summer solstice noon: Sun high in the south');

// ---------- 2. Éditeur
const e=await mk('editor');await e.goto(B+'/editor.html');await e.evaluate(()=>localStorage.setItem('qpa_ed_alltypes','1'));
await e.fill('[data-path="meta.title"]','Quiz ciel');
await e.click('.ed-sidebar >> text=Ajouter une manche');
check(await waitFor(()=>e.isVisible('.type-card[data-type="skyid"]')),'type picker: "Quel astre ?" in the sky family');
check(await e.evaluate(()=>[...document.querySelectorAll('.tp-group')].some(g=>/Le ciel/.test(g.textContent)&&g.querySelector('[data-type="trace"]')&&g.querySelector('[data-type="sky"]'))),'"Le ciel" family: map, which star, trace');
await e.click('.type-card[data-type="skyid"]');await e.waitForSelector('.title-input');
await e.evaluate(()=>{const r=state.quiz.rounds[0];if(!r.questions.length)r.questions.push(QF.newQuestion('skyid'));renderMain();});
await e.evaluate(()=>{const c=document.querySelector('.q-card:not(.open) .q-head');if(c)c.click();});
check(await waitFor(()=>e.isVisible('[data-sky-search]')),'skyid: catalogue search');
await e.fill('[data-sky-search]','Bételg');
await e.waitForSelector('.sky-results button');await e.click('.sky-results button');
check(await waitFor(()=>e.evaluate(()=>{const q=state.quiz.rounds[0].questions[0];return /Bételgeuse/.test(q.target.name)&&q.view.ra===q.target.ra;})),'skyid: star chosen, view centred on it');
await e.click('[data-act="skyid-auto"]');
check(await waitFor(()=>e.evaluate(()=>{const q=state.quiz.rounds[0].questions[0];return q.choices.length===4&&q.choices[0].correct&&/Bételgeuse/.test(q.choices[0].text)&&q.choices.every(c=>c.text);})),'skyid: choices filled (the star + 3 others)');
check(await e.evaluate(()=>QF.validateQuestion(state.quiz.rounds[0].questions[0],'skyid').filter(x=>x.level==='error').length===0),'skyid: no error');
await e.click('.seg-btn[data-path="view.mode"][data-value="eyepiece"]');
check(await waitFor(()=>e.evaluate(()=>{const q=state.quiz.rounds[0].questions[0];return q.view.mode==='eyepiece'&&q.view.fov<=30;})),'eyepiece: field brought down to a telescope field');
// Date et lieu
await e.check('[data-path="site.on"]');
check(await waitFor(()=>e.isVisible('[data-sky-date]')),'date and place block');
await e.fill('[data-sky-date]','2026-12-07T22:00');await e.dispatchEvent('[data-sky-date]','change');
check(await waitFor(()=>e.evaluate(()=>/Lune/.test(document.querySelector('.sky-site .hint').textContent)&&state.quiz.rounds[0].questions[0].site.date.startsWith('2026-12-07'))),'date stored, summary of the evening (Moon, planets)');
await e.selectOption('[data-sky-place]',{label:'Paris'});
check(await waitFor(()=>e.evaluate(()=>{const s=state.quiz.rounds[0].questions[0].site;return s.place==='Paris'&&Math.abs(s.lat-48.86)<0.01;})),'place chosen from the list');
await e.fill('[data-sky-search]','Jupi');await e.waitForSelector('.sky-results button[data-body="jupiter"]');await e.click('.sky-results button[data-body="jupiter"]');
check(await waitFor(()=>e.evaluate(()=>{const q=state.quiz.rounds[0].questions[0];const j=SkyAstro.body('jupiter',q.site.date);return q.target.body==='jupiter'&&QF.skyDistance(q.target,j)<0.05;})),'planet as target: position computed at the date');
await sleep(500);await e.screenshot({path:path.join(OUT,'editor-skyid.png'),fullPage:false});
// Tracer la constellation
await e.click('.ed-sidebar >> text=Ajouter une manche');await e.click('.type-card[data-type="trace"]');
await waitFor(()=>e.evaluate(()=>state.quiz.rounds.length===2));
await e.evaluate(()=>{const r=state.quiz.rounds[1];if(!r.questions.length)r.questions.push(QF.newQuestion('trace'));renderMain();});
await e.evaluate(()=>{const c=document.querySelector('.q-card:not(.open) .q-head');if(c)c.click();});
check(await waitFor(()=>e.evaluate(()=>{const s=document.querySelector('[data-trace-con]');return s&&!s.disabled&&s.options.length>50;})),'trace: constellation list');
await e.selectOption('[data-trace-con]','Ori');
const ori=await e.evaluate(()=>{const q=state.quiz.rounds[1].questions[0];return {n:q.lines.length,name:q.conName,q:q.q,fov:q.view.fov,lines:q.lines};});
check(ori.n>=8&&ori.name==='Orion'&&/Orion/.test(ori.q),'trace: Orion chosen, '+ori.n+' lines to find, question written');
check(await e.evaluate(()=>{const D=SKY_DATA;return state.quiz.rounds[1].questions[0].lines.every(l=>{let ok=0;for(let i=0;i<D.stars.length;i+=3){if(D.stars[i]===l[0]&&D.stars[i+1]===l[1])ok++;if(D.stars[i]===l[2]&&D.stars[i+1]===l[3])ok++;}return ok===2;});}),'trace: every line ends on catalogue stars (the phone can tap them)');
await sleep(500);await e.screenshot({path:path.join(OUT,'editor-trace.png')});
// Le ciel de ce soir : manche générée
await e.click('.ed-sidebar >> text=Ajouter une manche');
check(await waitFor(()=>e.isVisible('.tc-tonight')),'type picker: "Le ciel de ce soir" card');
await e.click('.tc-tonight');
check(await waitFor(()=>e.isVisible('#tonight-date')),'generator: date and place');
await e.fill('#tonight-date','2026-12-07T22:00');await e.dispatchEvent('#tonight-date','change');
check(await waitFor(()=>e.evaluate(()=>/de nuit · Lune/.test(document.getElementById('tonight-summary').textContent))),'generator: summary of the evening');
await sleep(400);await e.screenshot({path:path.join(OUT,'tonight-modal.png')});
await e.click('[data-act="sky-tonight-create"]');
check(await waitFor(()=>e.evaluate(()=>state.quiz.rounds.length===3&&state.quiz.rounds[2].type==='mixed')),'generator: mixed round created');
const gen=await e.evaluate(()=>{const r=state.quiz.rounds[2];return {types:r.questions.map(q=>q.type),errors:r.questions.map(q=>QF.validateQuestion(q,q.type).filter(x=>x.level==='error').map(x=>x.msg)).flat(),warns:r.questions.map(q=>QF.validateQuestion(q,q.type).filter(x=>x.level!=='error').map(x=>x.msg)).flat(),qs:r.questions.map(q=>q.q)};});
console.log('   ',gen.types.join(', '));gen.qs.forEach(x=>console.log('    -',x));if(gen.warns.length)console.log('    warnings:',gen.warns);
check(gen.types.length>=5&&gen.types.includes('qcm')&&gen.types.includes('truefalse')&&gen.types.includes('skyid')&&gen.types.includes('trace'),'generator: moon phase, true/false, star, constellation…');
check(!gen.errors.length,'generator: every question valid'+(gen.errors.length?' '+gen.errors.join(' | '):''));
check(await e.evaluate(()=>state.quiz.rounds[2].questions.filter(q=>q.site&&q.site.on).every(q=>q.site.horizon&&q.site.date.startsWith('2026-12-07'))),'generator: sky questions use the horizon view at that date');

// ---------- 3. Partie : quel astre ? (QCM), tracer, oculaire, ciel d'une date en vue horizon
const quiz=await h.evaluate(lines=>{
    const QF=QuizFormat;const quiz=QF.newQuiz();quiz.meta.title='Quiz ciel';
    const r=QF.newRound('mixed');
    const a=QF.newQuestion('skyid',true);a.q='Quelle est cette étoile ?';a.target={ra:88.79,dec:7.41,name:'Bételgeuse'};a.view={mode:'fixed',ra:88.79,dec:7.41,fov:40};
    a.choices=[{text:'Rigel',correct:false},{text:'Bételgeuse',correct:true},{text:'Sirius',correct:false},{text:'Véga',correct:false}];
    const b=QF.newQuestion('trace',true);b.q='Reliez les étoiles d\'Orion.';b.con='Ori';b.conName='Orion';b.lines=lines;b.view={mode:'fixed',ra:83,dec:3,fov:45};b.show.mag=5;
    const c=QF.newQuestion('sky',true);c.q='Pointez la nébuleuse d\'Orion (M42).';c.target={ra:83.82,dec:-5.39,name:'M42'};c.view={mode:'eyepiece',ra:88.79,dec:7.41,fov:4};c.show.messier=true;c.scoring={mode:'zone',radius:1,outer:5};
    const d=QF.newQuestion('sky',true);d.q='Placez Jupiter.';d.site={on:true,date:'2026-12-07T21:00Z',lat:43.6,lon:1.44,place:'Toulouse',horizon:true,az:90,alt:25};
    const j=SkyAstro.body('jupiter','2026-12-07T21:00Z');d.target={ra:Math.round(j.ra*100)/100,dec:Math.round(j.dec*100)/100,name:'Jupiter',body:'jupiter'};d.show.planets=false;
    r.questions=[a,b,c,d];r.settings.speedBonus=false;quiz.rounds=[r];
    setCustomQuiz(QF.normalizeQuiz(quiz),new Map(),'file');showHome();return QF.normalizeQuiz(quiz);
},ori.lines);
check(quiz.rounds[0].questions.length===4&&quiz.rounds[0].questions[2].view.fov===4,'quiz normalised (eyepiece field kept)');
await h.click('text=Démarrer');await waitFor(()=>h.evaluate(()=>peer&&peer.open),40000);const code=await h.evaluate(()=>roomCode);
const p=await mk('phone',true);await p.goto(`${B}/buzzer.html?code=${code}`);await p.fill('#team-input','Alpha');await p.click('#btn-connect');
await waitFor(()=>h.evaluate(()=>teams.some(t=>t.name==='Alpha')));
await h.evaluate(()=>{applySettings({timer:0});goToRules();startPhase1();});await waitFor(()=>h.evaluate(()=>currentScreen==='c_intro'));await h.evaluate(()=>beginCustomRound());
// Quel astre ?
check(await waitFor(()=>h.evaluate(()=>currentScreen==='sim_q'&&sim.kind==='skyid'&&sim.type==='qcm'&&!!document.getElementById('sim-skyid'))),'skyid: screen shows the sky map above the choices');
check(await waitFor(()=>h.evaluate(()=>!!simSky&&!!window.SKY_DATA)),'skyid: map drawn');
check(await waitFor(()=>p.evaluate(()=>document.querySelectorAll('#ask-body button').length>=4&&/Quel astre/.test(document.getElementById('ask-kind').textContent))),'skyid: phone gets the QCM, labelled "Quel astre ?"');
await sleep(600);await h.screenshot({path:path.join(OUT,'skyid-screen.png')});
await p.evaluate(()=>sendAskAnswer(1));
await waitFor(()=>h.evaluate(()=>!!sim.answers['Alpha']));
await h.evaluate(()=>revealSim());
check(await waitFor(()=>h.evaluate(()=>sim.results.Alpha.correct&&/Bételgeuse/.test(document.getElementById('answer').textContent))),'skyid: right answer scored, star named');
// Tracer
await h.evaluate(()=>goToNextQuestion());
check(await waitFor(()=>h.evaluate(()=>currentScreen==='sim_q'&&sim.type==='trace')),'trace question on screen');
check(await waitFor(()=>p.evaluate(()=>!!document.querySelector('.ask-sky-map canvas')&&/Constellation/.test(document.getElementById('ask-kind').textContent))),'trace: phone shows the star map');
await waitFor(()=>p.evaluate(()=>!!window.SKY_DATA));await sleep(500);
// Deux touches sur deux étoiles d'un bon trait = un trait
const seg=ori.lines[0];
const pts=await p.evaluate(s=>{const a=askSky.project(s[0],s[1]),b=askSky.project(s[2],s[3]);const r=document.querySelector('.ask-sky-map canvas').getBoundingClientRect();return a&&b?[[r.left+a.x,r.top+a.y],[r.left+b.x,r.top+b.y]]:null;},seg);
check(!!pts,'both ends of a line visible on the phone');
if(pts){await p.mouse.click(pts[0][0],pts[0][1]);await sleep(150);await p.mouse.click(pts[1][0],pts[1][1]);}
check(await waitFor(()=>p.evaluate(s=>Array.isArray(askState.value)&&askState.value.length===1,seg)),'two taps on two stars draw one line');
check(await p.evaluate(s=>{const v=askState.value[0];const d=(a,b,c,e)=>Math.hypot(a-c,b-e);return (d(v[0],v[1],s[0],s[1])<0.05&&d(v[2],v[3],s[2],s[3])<0.05)||(d(v[0],v[1],s[2],s[3])<0.05&&d(v[2],v[3],s[0],s[1])<0.05);},seg),'the line snaps to the right stars');
await sleep(300);await p.screenshot({path:path.join(OUT,'trace-phone.png')});
const half=ori.lines.slice(0,Math.ceil(ori.lines.length/2));
await p.evaluate(v=>sendAskAnswer(v),half);
await waitFor(()=>h.evaluate(()=>!!sim.answers['Alpha']));
await h.evaluate(()=>revealSim());
const tr=await h.evaluate(()=>({r:sim.results.Alpha,P:QuizFormat.questionPoints(sim.q)}));
check(tr.r.points>0&&!tr.r.correct&&tr.r.ratio>0.6&&tr.r.ratio<0.75,'trace: half the lines = partial points (F1 '+tr.r.ratio.toFixed(2)+')');
await sleep(600);await h.screenshot({path:path.join(OUT,'trace-reveal.png')});
// Oculaire
await h.evaluate(()=>goToNextQuestion());
check(await waitFor(()=>h.evaluate(()=>currentScreen==='sim_q'&&sim.type==='sky'&&sim.q.view.mode==='eyepiece')),'eyepiece question on screen');
check(await waitFor(()=>p.evaluate(()=>!!document.querySelector('.ask-eyepiece')&&!!document.querySelector('.ask-finder'))),'phone: eyepiece with a finder button');
await waitFor(()=>p.evaluate(()=>!!window.SKY_DATA));
check(await p.evaluate(()=>askSky.getView().fov===4),'eyepiece field 4°');
await p.click('.ask-finder');
check(await waitFor(()=>p.evaluate(()=>askSky.getView().fov===24)),'finder: wider field (24°)');
// Glisser pour pointer
const cb=await p.evaluate(()=>{const r=document.querySelector('.ask-eyepiece canvas').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};});
const v0=await p.evaluate(()=>askSky.getView());
await p.mouse.move(cb.x,cb.y);await p.mouse.down();await p.mouse.move(cb.x+30,cb.y-40,{steps:6});await p.mouse.up();
check(await p.evaluate(v=>{const v1=askSky.getView();return Math.abs(v1.dec-v.dec)>0.5;},v0),'drag points the telescope');
await p.click('.ask-finder');
await p.evaluate(()=>askSky.setView({ra:83.9,dec:-5.2}));
await sleep(300);await p.screenshot({path:path.join(OUT,'eyepiece-phone.png')});
await p.click('#ask-body >> text=Valider');await p.click('#ask-body >> text=Confirmer');
await waitFor(()=>h.evaluate(()=>!!sim.answers['Alpha']));
await h.evaluate(()=>revealSim());
check(await waitFor(()=>h.evaluate(()=>sim.results.Alpha.points>0)),'eyepiece: centre of the field on M42 = points');
// Ciel d'une date, vue horizon
await h.evaluate(()=>goToNextQuestion());
check(await waitFor(()=>h.evaluate(()=>currentScreen==='sim_q'&&sim.q.site&&sim.q.site.horizon)),'horizon question on screen');
check(await waitFor(()=>h.evaluate(()=>simSky&&simSky.isHorizon()&&simSky.bodies().length===9)),'screen: horizon view, Sun, Moon and 7 planets computed');
check(await waitFor(()=>p.evaluate(()=>askSky&&askSky.isHorizon()&&Math.abs(askSky.getView().az-90)<1)),'phone: horizon view looking east, as set by the author');
await sleep(600);await p.screenshot({path:path.join(OUT,'horizon-phone.png')});
const tgt=await h.evaluate(()=>sim.q.target);
await p.evaluate(t=>sendAskAnswer({ra:t.ra+0.5,dec:t.dec}),tgt);
await waitFor(()=>h.evaluate(()=>!!sim.answers['Alpha']));
await h.evaluate(()=>revealSim());
check(await waitFor(()=>h.evaluate(()=>sim.results.Alpha.points>0)),'horizon: placing Jupiter scores');
await sleep(700);await h.screenshot({path:path.join(OUT,'horizon-reveal.png')});

// ---------- 4. Sons de l'espace : le quiz se charge et ses sons se lisent sur l'écran
const s=await mk('sons');await s.goto(B+'/index.html');
await s.setInputFiles('#quiz-file-input',path.join(ROOT,'quizzes','sons-espace.quiz.zip'));
check(await waitFor(()=>s.evaluate(()=>!!customGame&&customGame.quiz.meta.title==="Sons de l'espace")),'"Sons de l\'espace" quiz loaded');
const durations=await s.evaluate(async()=>{const out=[];for(const r of customGame.quiz.rounds)for(const q of r.questions){const a=new Audio(resolveImg(q.media));out.push(await new Promise(res=>{a.onloadedmetadata=()=>res(Math.round(a.duration));a.onerror=()=>res(-1);setTimeout(()=>res(0),8000);}));}return out;});
console.log('    durations (s):',durations.join(', '));
check(durations.length===6&&durations.every(d=>d>2),'all 6 sounds play on the game screen (mp3, ogg, oga)');

console.log('Page errors:',errs.length?errs:'none');check(!errs.length,'no page errors');
console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
