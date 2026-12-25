const {test,expect}=require('@playwright/test'),http=require('node:http'),fs=require('node:fs'),path=require('node:path');
test('real waiting worker upgrades preserve pending edits; failed upgrade and offline reopen keep the active shell',async({page,context})=>{
  test.setTimeout(60000);let version=1,fail=false;const root=path.resolve(__dirname,'../..'),files=new Set(['Calendar.html','app.js','calendar.css','cec-base.css','manifest.webmanifest','calendar-icon.svg','sw.js']);
  const server=http.createServer((req,res)=>{
    const file=new URL(req.url,'http://localhost').pathname.slice(1);if(!files.has(file)||(fail&&file==='calendar.css')){res.writeHead(404);res.end();return;}
    res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':file.endsWith('.svg')?'image/svg+xml':'application/json');
    const body=file==='sw.js'?fs.readFileSync(path.join(root,'sw-template.js'),'utf8').replace('__BUILD__','upgrade-'+version):fs.readFileSync(path.join(root,'.test-site',file));res.end(file==='app.js'?'/* upgrade-'+version+' */\n'+body:body);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
  await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await context.addInitScript(()=>{if(!localStorage.getItem('chrono-state-v1'))localStorage.setItem('chrono-state-v1',JSON.stringify({events:[],rules:[],tray:[],types:[{id:'work',name:'Work',color:'#3388ee'}],traySections:[],weekOffset:0}));localStorage.setItem('cb-help','0');});
  const marker=p=>p.evaluate(()=>fetch('./app.js').then(r=>r.text()).then(s=>s.split('\n')[0]));let current=page;
  try{
    page.on('dialog',d=>d.accept());await page.goto(origin+'/Calendar.html');await expect(page.locator('.cal-grid')).toBeVisible();await page.evaluate(()=>navigator.serviceWorker.ready);await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);expect(await marker(page)).toBe('/* upgrade-1 */');
    await page.evaluate(()=>window.ChronoAI.createBlock({title:'Unsynced upgrade test',date:window.CHRONO.isoOf(new Date()),start:600,end:660}));
    const saved=await page.evaluate(()=>localStorage.getItem('chrono-state-v1'));expect(JSON.parse(saved).sync.pending.length).toBeGreaterThan(0);
    version=2;await page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();});await expect.poll(()=>page.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting)).toBe(true);
    expect(await marker(page)).toBe('/* upgrade-1 */');expect(await page.evaluate(()=>localStorage.getItem('chrono-state-v1'))).toBe(saved);
    await page.close();current=await context.newPage();current.on('dialog',d=>d.accept());await current.goto(origin+'/Calendar.html');await expect(current.locator('.cal-grid')).toBeVisible();await expect.poll(()=>marker(current)).toBe('/* upgrade-2 */');expect(await current.evaluate(()=>localStorage.getItem('chrono-state-v1'))).toBe(saved);
    version=3;fail=true;await current.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();await new Promise(resolve=>{const w=r.installing;if(!w)return resolve();w.addEventListener('statechange',()=>{if(['redundant','installed'].includes(w.state))resolve();});});});
    expect(await marker(current)).toBe('/* upgrade-2 */');expect(await current.evaluate(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting)).toBe(false);
    await context.setOffline(true);await current.reload();await expect(current.locator('.cal-grid')).toBeVisible();expect(await marker(current)).toBe('/* upgrade-2 */');expect(await current.evaluate(()=>localStorage.getItem('chrono-state-v1'))).toBe(saved);
  }finally{await current.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
