const {chromium}=require('playwright-core');
const BASE='https://ups-in-space.github.io/Question-pour-un-astronome/';
(async()=>{
 const b=await chromium.launch({channel:'msedge'});
 const hc=await b.newContext();const h=await hc.newPage();const logs=[];
 h.on('console',m=>{if(/error|warn/i.test(m.type()))logs.push('host '+m.text().slice(0,160));});
 await h.goto(BASE+'index.html');await h.waitForTimeout(1500);
 await h.evaluate(()=>{ if(typeof startGame==='function') startGame(); });
 await h.waitForFunction(()=>typeof roomCode!=='undefined'&&roomCode,{timeout:20000});
 const code=await h.evaluate(()=>roomCode);console.log('room',code);
 for(const name of ['T1','T2']){
  const c=await b.newContext({viewport:{width:412,height:915},isMobile:true,hasTouch:true});const p=await c.newPage();
  p.on('console',m=>{if(/error|warn/i.test(m.type()))logs.push(name+' '+m.text().slice(0,160));});
  await p.goto(BASE+'buzzer.html?room='+code);await p.waitForTimeout(500);
  const t0=Date.now();
  await p.fill('#team-name, input[name=team], #name-input',name).catch(()=>{});
  console.log(name,'pill',await p.evaluate(()=>document.querySelector('.conn-pill,#conn-status,.status-pill')?.textContent));
  await p.click('text=Rejoindre').catch(e=>console.log('no join btn'));
  const ok=await p.waitForFunction(()=>/Connecté/.test(document.body.innerText),{timeout:25000}).then(()=>true).catch(()=>false);
  console.log(name,'connected',ok,(Date.now()-t0)+'ms', ok?'':(await p.evaluate(()=>document.body.innerText.slice(0,200))));
 }
 console.log(await h.evaluate(()=>teams.map(t=>t.name)));
 console.log(logs.slice(0,15).join('\n'));
 await b.close();
})();
