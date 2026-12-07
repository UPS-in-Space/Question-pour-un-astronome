// Barème : questions à 10/20/30 points, conversion des anciens quiz, pourcentage par manche, rafale au prorata, éditeur
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5635;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=15000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(150)}return false}
const OUT=path.join(__dirname,'output');fs.mkdirSync(OUT,{recursive:true});
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const mk=async(n)=>{const ctx=await br.newContext({viewport:{width:1440,height:900}});const page=await ctx.newPage();page.on('pageerror',e=>errs.push(n+': '+e.message));page.on('dialog',d=>d.accept());return page};

// ---------- 1. Calculs
const h=await mk('host');await h.goto(B+'/index.html');
const u=await h.evaluate(()=>{
    const QF=QuizFormat,out={};
    const q2=QF.newQuestion('buzzer');q2.difficulty=2;out.d2=QF.questionPoints(q2);
    // Ancien quiz (v1) : points libres ×10 ; quiz v2 : inchangé
    const raw=v=>({format:'qpa-quiz',version:v,meta:{title:'x'},rounds:[{type:'buzzer',questions:[{q:'a',a:'b',difficulty:1,points:10},{q:'c',a:'d',difficulty:3}]}]});
    const q1=QF.normalizeQuiz(raw(1)),qv2=QF.normalizeQuiz(raw(2));
    out.v1=[QF.questionPoints(q1.rounds[0].questions[0]),QF.questionPoints(q1.rounds[0].questions[1])];
    out.v2=QF.questionPoints(qv2.rounds[0].questions[0]);
    out.again=QF.questionPoints(QF.normalizeQuiz(JSON.parse(JSON.stringify(q1))).rounds[0].questions[0]);
    out.scoring=q1.scoring;
    // Barème en pourcentage : 50 % fixé, deux manches sans poids (25 % chacune)
    const quiz=QF.newQuiz();quiz.scoring.mode='percent';
    const r1=QF.newRound('buzzer');for(let i=0;i<10;i++){const q=QF.newQuestion('buzzer');q.q='q'+i;q.a='a';q.difficulty=1+(i%3);r1.questions.push(q);}r1.weight=50;
    const r2=QF.newRound('qcm');for(let i=0;i<4;i++){const q=QF.newQuestion('qcm');q.difficulty=1;r2.questions.push(q);}
    const r3=QF.newRound('rafale');const q3=QF.newQuestion('rafale');q3.difficulty=2;r3.questions.push(q3);
    quiz.rounds=[r1,r2,r3];
    const plan=QF.scoringPlan(quiz,6);
    out.shares=plan.rows.map(x=>Math.round(x.share));
    out.maxes=plan.rows.map(x=>x.max);
    out.reach=plan.rows.map(x=>Math.round(x.max*x.coef));
    out.normalized=plan.normalized;
    r2.weight=50;r3.weight=20;const p2=QF.scoringPlan(quiz,6);out.over=[p2.normalized,p2.setSum,p2.rows.map(x=>Math.round(x.share))];
    out.warn=QF.validateQuiz(quiz).some(i=>/ramenés à 100/.test(i.msg));
    // Tirage au sort : nombre tiré × valeur moyenne ; À la carte : dépend du nombre d'équipes
    r1.draw={mode:'random',count:5,order:'fixed'};out.drawMax=QF.roundMaxPoints(r1,6);
    const c=QF.newRound('carte');c.settings.perTheme=5;c.settings.maxTotal=30;
    for(let t=0;t<3;t++){const th=QF.newTheme('T'+t);for(let i=0;i<6;i++){const q=QF.newQuestion('carte');q.difficulty=2;th.questions.push(q);}c.themes.push(th);}
    out.carte=[QF.roundMaxPoints(c,3),QF.roundMaxPoints(c,10)];
    out.scaled=[QF.scaledPoints(10,0.04),QF.scaledPoints(10,2.5),QF.scaledPoints(10,0),QF.scaledPoints(0,3)];
    return out;});
check(u.d2===20,'medium question worth 20 points');
check(u.v1[0]===100&&u.v1[1]===30,'v1 quiz: free points ×10 (10 → 100), difficulty 3 = 30');
check(u.v2===10&&u.again===100,'v2 quiz unchanged, no double conversion');
check(u.scoring&&u.scoring.mode==='points'&&u.scoring.total===1000,'default scoring: points, total 1000');
check(JSON.stringify(u.shares)==='[50,25,25]','percent: 50 % set, the rest shared ('+u.shares+')');
check(u.maxes[0]===190&&u.maxes[1]===40&&u.maxes[2]===20,'round maxima in question points ('+u.maxes+')');
check(JSON.stringify(u.reach)==='[500,250,250]','a perfect team gets each round\'s share of 1000 ('+u.reach+')');
check(u.normalized===false,'weights add up to 100 %: no warning');
check(u.over[0]===true&&u.over[1]===120&&JSON.stringify(u.over[2])==='[42,42,17]','weights at 120 %: brought back to 100 %');
check(u.warn,'check: warning when weights do not add up');
check(u.drawMax===95,'random draw: count × average value');
check(u.carte[0]===100&&u.carte[1]===60,'à la carte: 5 questions per theme with 3 teams, 3 with 10 teams');
check(JSON.stringify(u.scaled)==='[1,25,0,0]','scaled points: at least 1, 0 when weight is 0');

// ---------- 2. Partie : coefficient, rafale, pénalité
const g=await h.evaluate(()=>{
    const QF=QuizFormat,out={};
    const quiz=QF.newQuiz();quiz.meta.title='Barème';quiz.scoring={mode:'percent',total:1000};
    const r1=QF.newRound('buzzer');for(let i=0;i<4;i++){const q=QF.newQuestion('buzzer');q.q='Q'+i;q.a='R';q.difficulty=1;r1.questions.push(q);}r1.weight=40;
    const r2=QF.newRound('rafale');const q=QF.newQuestion('rafale');q.difficulty=3;q.statements=[{text:'a',answer:true},{text:'b',answer:false},{text:'c',answer:true},{text:'d',answer:true}];r2.questions.push(q);r2.weight=60;
    quiz.rounds=[r1,r2];
    setCustomQuiz(QF.normalizeQuiz(quiz),new Map(),'file');
    addTeam('Alpha');addTeam('Beta');
    customGame.roundIndex=0;customGame.coefs=null;
    out.buzz=gamePoints(customGame.quiz.rounds[0].questions[0]);
    out.legacy=toLegacy(customGame.quiz.rounds[0].questions[0],customGame.quiz.rounds[0]).pts;
    out.fixed=gameFixedPoints(10);
    customGame.roundIndex=1;
    const rq=customGame.quiz.rounds[1].questions[0];
    sim={q:rq,round:customGame.quiz.rounds[1],type:'rafale',kind:'rafale',statements:rq.statements,answers:{Alpha:{value:[true,false,true,true],elapsed:1000},Beta:{value:[true,true,false,true],elapsed:1000}},durationMs:30000};
    const res=computeSimResults();
    out.rafale=[res.Alpha.points,res.Beta.points];
    sim=null;
    return out;});
check(g.buzz===100&&g.legacy===100,'buzzer round 40 % of 1000 over 4 easy questions: each worth 100 ('+g.buzz+')');
check(g.fixed===100,'fixed −10 penalty follows the round coefficient (×10 → 100)');
check(g.rafale[0]===600&&g.rafale[1]===300,'rafale: points × share of right answers (4/4 → 600, 2/4 → 300)');

// Règles : part de chaque manche et total
await h.evaluate(()=>{customGame.roundIndex=-1;showRules&&showRules();});
const rules=await h.evaluate(()=>document.getElementById('main-content')?document.getElementById('main-content').textContent:document.body.textContent);
check(/notée sur 1000 points/.test(rules)&&/40 % des points/.test(rules)&&/60 % des points/.test(rules),'rules screen: total and share of each round');

// Quiz de base : 10, 20 ou 30 points
const base=await h.evaluate(()=>{clearCustomQuiz();buildGameQuestions();return [...new Set(QUESTIONS.phase1.map(q=>q.pts))].sort();});
check(base.length&&base.every(p=>[10,20,30].includes(p)),'base quiz: questions worth 10, 20 or 30 ('+base+')');

// ---------- 3. Éditeur : tableau des poids
const e=await mk('editor');await e.goto(B+'/editor.html');
await e.evaluate(()=>{const quiz=QF.newQuiz();quiz.meta.title='Poids';
    const r1=QF.newRound('buzzer');for(let i=0;i<6;i++){const q=QF.newQuestion('buzzer');q.q='Q'+i;q.a='R';q.difficulty=2;r1.questions.push(q);}
    const r2=QF.newRound('qcm');for(let i=0;i<4;i++){const q=QF.newQuestion('qcm');q.q='C'+i;q.difficulty=1;r2.questions.push(q);}
    quiz.rounds=[r1,r2];loadQuiz(quiz,new Map());navigate('quiz');});
check(await waitFor(()=>e.isVisible('#scoring-panel .plan-table')),'editor: "Barème" panel with the rounds table');
check(await e.evaluate(()=>[...document.querySelectorAll('.plan-table [data-plan^="share-"]')].map(x=>x.textContent).join('|')==='75 %|25 %'),'points mode: share follows the maxima (120 vs 40)');
await e.click('#scoring-panel .seg-btn[data-value="percent"]');
check(await waitFor(()=>e.isVisible('.plan-weight')),'percent mode: weight inputs');
check(await e.evaluate(()=>[...document.querySelectorAll('.plan-table [data-plan^="share-"]')].map(x=>x.textContent).join('|')==='50 %|50 %'),'no weight: equal shares');
const w=(await e.$$('.plan-weight'))[0];await w.fill('70');
check(await waitFor(()=>e.evaluate(()=>state.quiz.rounds[0].weight===70&&[...document.querySelectorAll('.plan-table [data-plan^="share-"]')].map(x=>x.textContent).join('|')==='70 %|30 %')),'weight 70 %: table updated live, the other round takes 30 %');
check(await e.evaluate(()=>/≈ 117 pts/.test(document.querySelector('[data-plan^="q-"]').textContent)),'value of one question shown (700 / 6 ≈ 117)');
check(await e.evaluate(()=>[...document.querySelectorAll('.plan-bar i')].map(i=>Math.round(parseFloat(i.style.width))).join('|')==='70|30'),'share bars follow the weights');
await sleep(400);await e.screenshot({path:path.join(OUT,'bareme-editeur.png'),fullPage:false});
await e.evaluate(()=>navigate(state.quiz.rounds[1].id));
check(await waitFor(()=>e.evaluate(()=>/30 %/.test((document.querySelector('[data-plan^="share-"]')||{}).textContent||''))),'round view: weight field with its real share');

console.log('Page errors: '+(errs.join(' | ')||'none'));check(!errs.length,'no page errors');
await br.close();server.close();console.log(fail?fail+' FAILED':'ALL PASSED');process.exit(fail?1:0);})();
