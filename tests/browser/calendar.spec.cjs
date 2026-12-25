const {test,expect}=require('@playwright/test');
const monday=()=>{const d=new Date();d.setDate(d.getDate()-((d.getDay()+6)%7));return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
const iso=monday(),b=(id,start,end,extra={})=>({id,title:id,date:iso,start,end,typeId:'work',notes:'',...extra});
const fixture={events:[b('Deep Work',540,600),b('Email',480,540),b('Early',420,480),b('Pinned meeting',700,760,{pinned:true})],tray:[{id:'template',title:'Custom loop leak test',typeId:'work',duration:60,locked:true}],types:[{id:'work',name:'Work',color:'#3388ee'}],rules:[],traySections:[],weekOffset:0};
const errors=[];
test.beforeEach(async({page,context,baseURL})=>{
 errors.length=0;page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await context.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
 await page.addInitScript(s=>{if(!localStorage.getItem('chrono-state-v1'))localStorage.setItem('chrono-state-v1',JSON.stringify(s));localStorage.setItem('cb-help','0');localStorage.setItem('cb-view','week');},fixture);
 await page.goto('/Calendar.html');await expect(page.locator('.cal-grid')).toBeVisible();
});
test.afterEach(()=>expect(errors).toEqual([]));
test('empty grid double click creates through the planner, N cancels without edits',async({page})=>{
 const col=page.locator('.cal-col').first();
 const px=await page.evaluate(()=>window.CHRONO.PX_PER_MIN);
 await col.dblclick({position:{x:30,y:780*px}});
 const dialog=page.getByRole('dialog',{name:'New block'});
 await expect(dialog).toBeVisible();
 await expect(dialog.getByLabel('Start',{exact:true})).toHaveValue('780');
 await dialog.getByLabel('Title').fill('Sketch');
 await dialog.getByRole('button',{name:'Create block'}).click();
 await expect(page.getByRole('button',{name:/Sketch,/})).toHaveCount(1);
 await page.keyboard.press('n');await expect(dialog).toBeVisible();
 await page.keyboard.press('Escape');await expect(dialog).toHaveCount(0);
 await page.getByRole('button',{name:'New calendar block'}).click();
 await dialog.getByLabel('Day',{exact:true}).fill(iso);
 await dialog.getByLabel('Title').fill('Overlap');
 await dialog.getByRole('button',{name:'Create block'}).click();
 await expect(page.locator('.resolver-dock')).toBeVisible();
 await page.keyboard.press('Escape');
 expect(await page.evaluate(()=>window.ChronoAI.getBoard().events.some(e=>e.title==='Overlap'))).toBe(false);
});
async function openResolver(page){
 await page.locator('.tray-card').press('Enter');const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();await dialog.locator('summary').click();await dialog.locator('input[type=date]').fill(iso);await dialog.locator('.tray-place select').selectOption('555');await dialog.getByRole('button',{name:'Place / resolve'}).click();await expect(page.locator('.resolver-dock')).toBeVisible();
}
test('offline boot, pin/unpin persistence, and keyboard editing',async({page})=>{
 const event=page.locator('[data-evid="Deep Work"]');await event.getByRole('button',{name:'Pin Deep Work at this time',exact:true}).click();await expect(event).toHaveClass(/pinned/);await expect(event.locator('.cal-ev-handle')).toHaveCount(0);
 const moved=await page.evaluate(iso=>window.ChronoAI.moveBlock('Deep Work',iso,800),iso);expect(moved.ok).toBe(false);
 await page.reload();await expect(event).toHaveClass(/pinned/);
 await event.press('Enter');await expect(page.getByRole('dialog')).toBeVisible();await expect(page.getByRole('dialog').locator('input[type=date]')).toBeDisabled();await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);
 await event.getByRole('button',{name:'Unpin Deep Work',exact:true}).click();await expect(event).not.toHaveClass(/pinned/);await event.press('ArrowRight');await expect.poll(()=>page.evaluate(()=>window.ChronoAI.getBoard().events.find(e=>e.id==='Deep Work').date)).not.toBe(iso);
});
test('actual cross-day drag followed by a crowded drop previews all three blocks together',async({page})=>{
 async function move(id,di,start){
  const ev=page.locator('[data-evid="'+id+'"]');await ev.scrollIntoViewIfNeeded();const box=await ev.boundingBox();const target=await page.locator('.cal-col').nth(di).boundingBox();const px=await page.evaluate(()=>window.CHRONO.PX_PER_MIN);const x=box.x+box.width/2,y=box.y+20;
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(target.x+target.width/2,target.y+start*px+20,{steps:12});await page.mouse.up();
 }
 await move('Deep Work',1,780);await expect.poll(()=>page.evaluate(()=>window.ChronoAI.getBoard().events.find(e=>e.id==='Deep Work').date)).not.toBe(iso);
 const created=await page.evaluate(iso=>[window.ChronoAI.createBlock({title:'Upper',date:iso,start:540,end:600}),window.ChronoAI.createBlock({title:'Inbox + Dispatch',date:iso,start:630,end:690})],iso);expect(created.every(x=>x.ok)).toBe(true);
 await move('Deep Work',0,585);await expect(page.locator('.resolver-dock')).toBeVisible();const options=page.locator('.cal-resolve').first().locator('.rz-opt.scootch');expect(await options.count()).toBeGreaterThan(1);
 for(let i=0;i<await options.count();i++){
  await options.nth(i).hover();await expect(page.locator('.pv-phantom.pv-drop')).toContainText('Deep Work');await expect(page.locator('[data-evid="'+created[0].id+'"]')).toBeVisible();await expect(page.locator('[data-evid="'+created[1].id+'"]')).toBeVisible();
 }
 await page.screenshot({path:'test-results/resolver-desktop.png'});await page.setViewportSize({width:500,height:650});await page.screenshot({path:'test-results/resolver-narrow.png'});
});
test('all cascade tiers preview the incoming block, stay separate, and cancel without data changes',async({page})=>{
 await openResolver(page);const root=page.locator('.cal-resolve').first();const apart=root.locator('.rz-opt').filter({hasText:'Apart'});const scroll=await page.locator('.cal-scroll').evaluate(e=>e.scrollTop);
 await apart.focus();await expect(page.locator('.pv-phantom.pv-drop')).toContainText('Custom loop leak test');await expect.poll(()=>page.locator('.cal-resolve').count()).toBeGreaterThan(1);
 expect(await page.locator('.cal-scroll').evaluate(e=>e.scrollTop)).toBe(scroll);
 await apart.click();await expect(root).toHaveClass(/tier-dim/);const cards=page.locator('.cal-resolve');const first=await cards.nth(0).boundingBox(),second=await cards.nth(1).boundingBox();expect(second.x).toBeGreaterThanOrEqual(first.x+first.width);
 const shifted=page.locator('[data-evid="Deep Work"]');await expect(shifted.locator('.cal-ev-time')).not.toHaveText('9:00 AM – 10:00 AM');
 await root.locator('.rz-tier-title').click();await expect(root).not.toHaveClass(/tier-dim/);await cards.nth(1).locator('.rz-tier-title').click();await expect(root).toHaveClass(/tier-dim/);
 await page.setViewportSize({width:500,height:650});await expect.poll(async()=>{const a=await cards.nth(0).boundingBox(),b=await cards.nth(1).boundingBox();return b.y>=a.y+a.height;}).toBe(true);
 const dock=await page.locator('.resolver-dock').boundingBox();expect(dock.x).toBeGreaterThanOrEqual(0);expect(dock.y+dock.height).toBeLessThanOrEqual(650);
 await page.keyboard.press('Escape');await expect(page.locator('.resolver-dock')).toHaveCount(0);const board=await page.evaluate(()=>window.ChronoAI.getBoard().events);expect(board.find(e=>e.id==='Deep Work').start).toBe(540);expect(board.length).toBe(4);await expect(page.locator('.tray-card')).toHaveCount(1);
});
test('complete cascades keep locked templates; save/open retains pins',async({page})=>{
 await openResolver(page);await page.locator('.cal-resolve').first().locator('.rz-opt').filter({hasText:'Apart'}).click();
 for(let i=0;i<10&&await page.locator('.resolver-dock').count();i++){
  const active=page.locator('.cal-resolve:not(.tier-dim)');await active.locator('.rz-opt:not(:disabled)').first().click();
 }
 await expect(page.locator('.resolver-dock')).toHaveCount(0);await expect(page.locator('.tray-card')).toHaveCount(1);expect((await page.evaluate(()=>window.ChronoAI.getBoard().events)).length).toBe(5);
  const downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'Download backup',exact:true}).click();const download=await downloadPromise;const file=await download.path();const json=require('fs').readFileSync(file,'utf8');expect(JSON.parse(json).state.events.find(e=>e.id==='Pinned meeting').pinned).toBe(true);
 await page.locator('input[type=file]').setInputFiles({name:'calendar.json',mimeType:'application/json',buffer:Buffer.from(json)});await expect(page.locator('[data-evid="Pinned meeting"]')).toHaveClass(/pinned/);
});
test('dialogs trap focus; blank types cannot save; routines appear in mini-month',async({page})=>{
 await page.getByRole('button',{name:/Settings/}).click();const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();await dialog.getByLabel('Type name (required)').fill('');await expect(dialog.getByRole('button',{name:'Save types'})).toBeDisabled();
 const first=dialog.locator('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)').first(),last=dialog.locator('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)').last();await last.focus();await page.keyboard.press('Tab');await expect(first).toBeFocused();await page.keyboard.press('Escape');
 await page.evaluate(()=>window.ChronoAI.createRoutine({title:'Night',freq:'daily',segments:[{start:0,end:60}]}));await page.locator('.cal-mini-btn').click();expect(await page.locator('.cal-mini .mm-bar').count()).toBeGreaterThan(27);await page.locator('.mini-nav').last().click();expect(await page.locator('.cal-mini .mm-bar').count()).toBeGreaterThan(27);
});

// Added for the deferred browser/device playtest; pure and render counterparts
// are covered by npm run check. These use isolated profiles, never user storage.
test('search finds calendar and tray blocks without changing placements',async({page})=>{
 const before=await page.evaluate(()=>window.ChronoAI.getBoard().events);
 await page.getByTitle('Search blocks',{exact:true}).click();const dialog=page.getByRole('dialog');
 await dialog.getByLabel('Search from').fill(iso);await dialog.getByLabel('Search through').fill(iso);
 await dialog.locator('input[type=search]').fill('Deep Work');await expect(dialog.locator('.search-result')).toHaveCount(1);await dialog.locator('.search-result').click();
 await expect(page.locator('[data-evid="Deep Work"]')).toHaveClass(/selected/);expect(await page.evaluate(()=>window.ChronoAI.getBoard().events)).toEqual(before);
});

test('local recurring move uses an explicit scope and atomic Apply all',async({page})=>{
 const created=await page.evaluate(()=>window.ChronoAI.createRoutine({title:'Evening review',freq:'daily',segments:[{start:1260,end:1290}]}));expect(created.ok).toBe(true);
 const id=`rule:${created.id}:${iso}:0`;
 await page.evaluate(({id,iso})=>window.ChronoAI.queueMoves([{id:'Deep Work',date:iso,start:810,end:870}]),{id,iso});
 await expect(page.getByRole('region',{name:'Placement queue'})).toBeVisible();await page.getByRole('button',{name:'Cancel queue',exact:true}).click();
 await page.locator(`[data-evid="${id}"]`).press('Enter');const dialog=page.getByRole('dialog');
 await dialog.locator('input[type=date]').fill(iso);await dialog.locator('.cal-time-input').first().selectOption('555');await dialog.locator('.cal-time-input').last().selectOption('585');
 await dialog.getByRole('button',{name:'Move only this block',exact:true}).click();await expect(page.locator('.resolver-dock')).toBeVisible();
 await page.locator('.cal-resolve').first().locator('.rz-opt.scootch').filter({hasText:'Down'}).click();await expect(page.getByRole('button',{name:'Apply all 1',exact:true})).toBeVisible();
 expect((await page.evaluate(()=>JSON.parse(localStorage.getItem('chrono-state-v1')).rules)).find(r=>r.id===created.id).exceptions).toHaveLength(0);
 await page.getByRole('button',{name:'Apply all 1',exact:true}).click();await expect(page.locator('.queue-bar')).toHaveCount(0);
 expect((await page.evaluate(()=>JSON.parse(localStorage.getItem('chrono-state-v1')).rules)).find(r=>r.id===created.id).exceptions).toHaveLength(1);
});

test('installed shell reopens with the browser fully offline',async({page,context})=>{
 await page.evaluate(()=>navigator.serviceWorker.ready);await context.setOffline(true);
 // Network transport and navigator state are separate Chrome emulation controls.
 const cdp=await context.newCDPSession(page);await cdp.send('Network.overrideNetworkState',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
 await page.reload();await expect(page.locator('.cal-grid')).toBeVisible();
 await cdp.send('Network.overrideNetworkState',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
 expect(await page.evaluate(()=>fetch('/uncached-connectivity-check').then(()=>false,()=>true))).toBe(true);
 expect(await page.evaluate(()=>navigator.onLine)).toBe(false);
 await expect(page.locator('.local-status').filter({hasText:'Offline'})).toBeVisible();
 await expect(page.locator('[data-evid="Deep Work"]')).toBeVisible();await context.setOffline(false);
});

test('touch-style resolver selection previews before explicit Apply',async({page})=>{
 await openResolver(page);const before=await page.evaluate(()=>window.ChronoAI.getBoard().events),option=page.locator('.cal-resolve').first().locator('.rz-opt.scootch').filter({hasText:'Down'});
 await option.dispatchEvent('pointerdown',{pointerType:'touch',button:0,pointerId:21});await option.dispatchEvent('click');
 await expect(page.locator('.rz-confirm')).toBeVisible();expect(await page.evaluate(()=>window.ChronoAI.getBoard().events)).toEqual(before);
 await page.locator('.rz-confirm button').click();await expect(page.locator('.resolver-dock')).toHaveCount(0);
});
