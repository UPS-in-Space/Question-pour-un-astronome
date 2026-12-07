// v1.3 : plusieurs onglets / fenêtres privées du même navigateur = plusieurs téléphones (test seul sur un ordinateur)
const http=require('http'),fs=require('fs'),path=require('path');const {chromium}=require('playwright-core');
const ROOT=process.argv[2]||path.join(__dirname,'..'),PORT=5625;const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.json':'application/json'};
const server=http.createServer((q,r)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(ROOT,p);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);return r.end()}r.writeHead(200,{'Content-Type':types[path.extname(f)]||'application/octet-stream'});r.end(d)})}).listen(PORT);
const B=`http://localhost:${PORT}`,sleep=ms=>new Promise(r=>setTimeout(r,ms));let fail=0;const check=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fail++};
async function waitFor(fn,t=20000){const t0=Date.now();while(Date.now()-t0<t){try{if(await fn())return true}catch(e){}await sleep(200)}return false}
(async()=>{const br=await chromium.launch({channel:process.env.QPA_BROWSER||'msedge',headless:true});const errs=[];
const hctx=await br.newContext();const h=await hctx.newPage();h.on('pageerror',e=>errs.push('host: '+e.message));
await h.goto(B+'/index.html');await h.click('text=Démarrer');
await waitFor(()=>h.evaluate(()=>peer&&peer.open),40000);const code=await h.evaluate(()=>roomCode);
// Un seul contexte = un seul stockage partagé, comme plusieurs fenêtres privées d'Edge ou de Chrome
const shared=await br.newContext({viewport:{width:390,height:800}});
const open=async(n)=>{const p=await shared.newPage();p.on('pageerror',e=>errs.push(n+': '+e.message));await p.goto(`${B}/buzzer.html?code=${code}`);return p};
const join=async(p,name)=>{await p.waitForSelector('#team-input',{state:'visible'});await p.fill('#team-input',name);await p.click('#btn-connect');return waitFor(()=>p.isVisible('#buzzer-screen'),30000)};
const a=await open('A');check(await join(a,'Alpha'),'first tab joins');
const b=await open('B');check(await b.isVisible('#login-screen, #team-input'),'second tab does not take over the first team');
check(await join(b,'Bravo'),'second tab joins as another team');
const c=await open('C');check(await join(c,'Charlie'),'third tab joins as another team');
check(await waitFor(()=>h.evaluate(()=>teams.length===3&&teams.every(t=>isTeamOnline(t.name)))),'three teams online');
const ids=await Promise.all([a,b,c].map(p=>p.evaluate(()=>getPlayerId())));
check(new Set(ids).size===3,'one identity per tab');
await sleep(10000);
check(await h.evaluate(()=>teams.length===3&&teams.every(t=>isTeamOnline(t.name))),'still all online after 10 s (no reconnect loop)');
check(await Promise.all([a,b,c].map(p=>p.evaluate(()=>joined))).then(x=>x.every(Boolean)),'every tab still joined');
await b.reload();
check(await waitFor(()=>b.isVisible('#buzzer-screen'),30000),'reloaded tab rejoins by itself');
check(await waitFor(async()=>(await b.textContent('#my-team-name')).includes('Bravo')),'reloaded tab keeps its own team');
check(await h.evaluate(()=>teams.length===3),'no extra team after reload');
// Le téléphone réel : onglet fermé puis rouvert (seul onglet) → il retrouve son équipe
await Promise.all([b.close(),c.close()]);await a.close();await sleep(300);
const again=await open('again');
check(await waitFor(()=>again.isVisible('#buzzer-screen'),30000),'device reopened alone: rejoins automatically');
check(await waitFor(async()=>(await again.textContent('#my-team-name')).includes('Alpha')),'device reopened: back on its own team');
console.log('Page errors:',errs.length?errs:'none');check(!errs.length,'no page errors');
console.log(fail?fail+' FAILURE(S)':'ALL PASSED');await br.close();server.close();process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(2)});
