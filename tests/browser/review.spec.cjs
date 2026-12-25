const {test,expect}=require('@playwright/test');
const fs=require('node:fs');
const monday=()=>{const d=new Date();d.setDate(d.getDate()-(d.getDay()+6)%7);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
const iso=monday(),nextDay=s=>{const d=new Date(s+'T12:00:00');d.setDate(d.getDate()+1);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
const block=(id,start,end,extra={})=>({id,title:id,date:iso,start,end,typeId:'work',notes:'',...extra});
const template={id:'t',title:'Custom loop leak test',typeId:'work',duration:90,locked:true,notes:'Keep this template'};
const seed=(extra={})=>({events:[block('Deep Work',540,600),block('Inbox',630,690)],tray:[template],types:[{id:'work',name:'Work',color:'#3388ee'}],rules:[],traySections:[],weekOffset:0,...extra});
const event=(page,id)=>page.locator('[data-evid='+JSON.stringify(id)+']');
const stored=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('chrono-state-v1')));
const board=page=>page.evaluate(()=>window.ChronoAI.getBoard().events);
const normalize=rows=>rows.map(e=>[e.title,e.date,e.start,e.end]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
async function boot(page,context,baseURL,data=seed()){
  await context.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
  await context.addInitScript(s=>{if(!localStorage.getItem('chrono-state-v1'))localStorage.setItem('chrono-state-v1',JSON.stringify(s));localStorage.setItem('cb-help','0');localStorage.setItem('cb-view','week');},data);
  page.on('dialog',d=>d.accept());
  await page.goto('/Calendar.html');await expect(page.locator('.cal-grid')).toBeVisible();
  expect(await page.evaluate(()=>document.pointerLockElement===null&&!document.body.inert)).toBe(true);
}
async function placeTray(page,start){
  await page.locator('.tray-card').first().press('Enter');const d=page.getByRole('dialog');await d.locator('summary').click();await d.locator('input[type=date]').fill(iso);await d.locator('.tray-place select').selectOption(String(start));await d.getByRole('button',{name:'Place / resolve'}).click();await expect(page.locator('.resolver-dock')).toBeVisible();
}
async function backup(page){const download=page.waitForEvent('download');await page.getByTitle('Save calendar to a file',{exact:true}).click();const f=await download;return fs.readFileSync(await f.path(),'utf8');}
async function assertBounded(locator,page){const r=await locator.boundingBox(),v=page.viewportSize();expect(r.x).toBeGreaterThanOrEqual(0);expect(r.y).toBeGreaterThanOrEqual(0);expect(r.x+r.width).toBeLessThanOrEqual(v.width+1);expect(r.y+r.height).toBeLessThanOrEqual(v.height+1);}
test.beforeEach(async({page})=>{page.on('pageerror',e=>test.info().annotations.push({type:'pageerror',description:e.message}));});
test.afterEach(async({page})=>{await page.mouse.up();expect(test.info().annotations.filter(x=>x.type==='pageerror')).toEqual([]);});

test('desktop tray preview is true-scale, transparent, dismissible, and never saved',async({page,context,baseURL})=>{
  await boot(page,context,baseURL);const before=await stored(page),card=page.locator('.tray-card').first();await card.hover();const preview=page.locator('.tray-size-preview');await expect(preview).toBeVisible();
  const measured=await page.evaluate(()=>{const p=document.querySelector('.tray-size-preview'),b=p.querySelector('.tray-size-block'),tray=document.querySelector('.cal-tray'),col=document.querySelector('.cal-col');return {right:p.getBoundingClientRect().right,trayLeft:tray.getBoundingClientRect().left,width:p.getBoundingClientRect().width,expectedWidth:col.clientWidth-10,height:b.getBoundingClientRect().height,expectedHeight:window.CHRONO.calendarBlockHeight(0,90,window.CHRONO.PX_PER_MIN),opacity:+getComputedStyle(b).opacity,pointer:getComputedStyle(b).pointerEvents};});
  expect(measured.height).toBeCloseTo(measured.expectedHeight,1);expect(measured.width).toBeCloseTo(measured.expectedWidth,0);expect(measured.right).toBeLessThan(measured.trayLeft);expect(measured.opacity).toBeGreaterThan(0);expect(measured.opacity).toBeLessThan(1);expect(measured.pointer).toBe('none');expect(await stored(page)).toEqual(before);
  await page.keyboard.press('Escape');await expect(preview).toHaveCount(0);await card.focus();await expect(preview).toBeVisible();await page.locator('.cal-scroll').evaluate(e=>e.scrollTop+=30);await expect(preview).toHaveCount(0);
});

test('pickup stays transparent and Escape releases a drag without changing data',async({page,context,baseURL})=>{
  await boot(page,context,baseURL);const before=await stored(page),ev=event(page,'Deep Work');await ev.scrollIntoViewIfNeeded();const r=await ev.boundingBox();await page.mouse.move(r.x+r.width/2,r.y+20);await page.mouse.down();await page.mouse.move(r.x+r.width/2,r.y+65,{steps:6});await expect(ev).toHaveClass(/dragging/);await expect.poll(()=>ev.evaluate(e=>+getComputedStyle(e).opacity)).toBeLessThan(.5);
  await page.keyboard.press('Escape');await page.mouse.up();await expect(page.locator('.cal-ghost')).toHaveCount(0);await expect(ev).not.toHaveClass(/dragging/);expect(await stored(page)).toEqual(before);await ev.press('Enter');await expect(page.getByRole('dialog')).toBeVisible();await page.keyboard.press('Escape');
});

test('stash slides right without stretching; commit is immediate and Undo restores both sides',async({page,context,baseURL})=>{
  await boot(page,context,baseURL);const before=await stored(page),ev=event(page,'Deep Work'),r=await ev.boundingBox();await placeTray(page,570);const opt=page.locator('.cal-resolve').first().locator('.rz-opt.stash');const scroll=await page.locator('.cal-scroll').evaluate(e=>e.scrollTop);await opt.hover();await expect(ev).toHaveClass(/pv-stash/);
  await expect.poll(()=>ev.evaluate(e=>+getComputedStyle(e).opacity)).toBeLessThan(.5);const p=await ev.boundingBox();expect(p.x).toBeGreaterThan(r.x+20);expect(p.height).toBeCloseTo(r.height,1);expect(p.width).toBeCloseTo(r.width,1);await expect(page.locator('.pv-drop')).toContainText(template.title);expect(await stored(page)).toEqual(before);expect(await page.locator('.cal-scroll').evaluate(e=>e.scrollTop)).toBe(scroll);
  await opt.click();await expect(page.locator('.resolver-dock')).toHaveCount(0);await expect(page.locator('.tray-card').filter({hasText:'Deep Work'})).toBeVisible();expect((await stored(page)).tray.find(t=>t.id==='t')).toEqual(before.tray[0]);await page.getByTitle(/Undo/).click();expect((await stored(page)).events).toEqual(before.events);expect((await stored(page)).tray).toEqual(before.tray);
});

test('large drops preview all six neighbors and commit exactly the chosen plan',async({page,context,baseURL})=>{
  const data=seed({events:Array.from({length:6},(_,i)=>block('Neighbor '+i,540+i*50,570+i*50)),tray:[{...template,duration:300}]});await boot(page,context,baseURL,data);await placeTray(page,540);const before=await stored(page),scroll=await page.locator('.cal-scroll').evaluate(e=>e.scrollTop);
  const options=await page.evaluate(iso=>window.CHRONO.resolveDrop(window.ChronoAI.getBoard().events,iso,540,300).options.map(o=>({label:o.label,kind:o.kind,result:o.plan.result,stashIds:o.plan.stashIds})),iso);expect(options.filter(o=>o.kind==='scootch').length).toBeGreaterThanOrEqual(3);
  for(const opt of options){const button=page.locator('.cal-resolve').first().locator('.rz-opt').filter({hasText:new RegExp('^'+opt.label+'$')});await button.hover();await expect(page.locator('.pv-drop')).toContainText(template.title);for(const e of opt.result.filter(e=>e.id!=='__drop')){const el=event(page,e.id);await expect(el).toBeVisible();const actual=await el.evaluate(x=>({top:parseFloat(x.style.top),height:parseFloat(x.style.height)}));const expected=await page.evaluate(e=>({top:e.start*window.CHRONO.PX_PER_MIN,height:window.CHRONO.calendarBlockHeight(e.start,e.end,window.CHRONO.PX_PER_MIN)}),e);expect(actual.top).toBeCloseTo(expected.top,6);expect(actual.height).toBeCloseTo(expected.height,6);}for(const id of opt.stashIds)await expect(event(page,id)).toHaveClass(/pv-stash/);expect(await stored(page)).toEqual(before);expect(await page.locator('.cal-scroll').evaluate(e=>e.scrollTop)).toBe(scroll);}
  const down=options.find(o=>o.label==='Down');await page.locator('.cal-resolve').first().locator('.rz-opt').filter({hasText:/^Down$/}).click();for(let i=0;i<20&&await page.locator('.resolver-dock').count();i++)await page.locator('.cal-resolve:not(.tier-dim) .rz-opt:not(:disabled)').first().click();await expect(page.locator('.resolver-dock')).toHaveCount(0);
  expect(normalize(await board(page))).toEqual(normalize(down.result.map(e=>e.id==='__drop'?{...e,title:template.title}:e)));await page.getByTitle(/Undo/).click();expect((await stored(page)).events).toEqual(before.events);
});

test('multi-day group drag excludes every selected source before release',async({page,context,baseURL})=>{
  const tomorrow=nextDay(iso);await boot(page,context,baseURL,seed({events:[block('A',540,600),block('B',540,600,{date:tomorrow})]}));const before=await board(page),a=event(page,'A'),b=event(page,'B');await a.click();await b.click({modifiers:['Control']});await expect(page.locator('.cal-ev.selected')).toHaveCount(2);
  const from=await a.boundingBox(),to=await page.locator('.cal-col').nth(1).boundingBox();await page.mouse.move(from.x+from.width/2,from.y+20);await page.mouse.down();await page.mouse.move(to.x+to.width/2,from.y+20,{steps:10});await expect(page.locator('.cal-ghost')).toHaveCount(2);expect(await board(page)).toEqual(before);await page.mouse.up();await expect(page.locator('.resolver-dock')).toHaveCount(0);expect((await board(page)).map(e=>e.date)).toEqual([tomorrow,nextDay(tomorrow)]);await page.getByTitle(/Undo/).click();expect(await board(page)).toEqual(before);
});

test('bottom-of-day resolver stays inside a short window',async({page,context,baseURL})=>{
  await page.setViewportSize({width:1024,height:460});await boot(page,context,baseURL,seed({events:[block('Late',1350,1410)],tray:[{...template,duration:60}]}));await page.locator('.cal-scroll').evaluate(e=>e.scrollTop=e.scrollHeight);await placeTray(page,1380);await assertBounded(page.locator('.resolver-dock'),page);await page.keyboard.press('Escape');await expect(page.locator('.resolver-dock')).toHaveCount(0);
});

test('returning an unchanged locked-template copy never removes or duplicates the template',async({page,context,baseURL})=>{
  await boot(page,context,baseURL,seed({events:[block('copy',780,870,{title:template.title,notes:template.notes})]}));const before=await stored(page),ev=event(page,'copy');await ev.scrollIntoViewIfNeeded();
  await page.evaluate(()=>{window.templateLost=false;const watch=()=>{if(![...document.querySelectorAll('.tray-card')].some(e=>e.textContent.includes('Custom loop leak test')))window.templateLost=true;};window.templateWatch=new MutationObserver(watch);window.templateWatch.observe(document.querySelector('.cal-tray'),{childList:true,subtree:true});});
  const r=await ev.boundingBox(),tray=await page.locator('.tray-list').boundingBox();await page.mouse.move(r.x+r.width/2,r.y+20);await page.mouse.down();await page.mouse.move(tray.x+tray.width/2,tray.y+40,{steps:12});await page.mouse.up();await expect(ev).toHaveCount(0);await expect(page.locator('.tray-card')).toHaveCount(1);expect((await stored(page)).tray).toEqual(before.tray);expect(await page.evaluate(()=>window.templateLost)).toBe(false);await page.evaluate(()=>window.templateWatch.disconnect());
});

test('pinned blockers stay fixed in every available preview and on cancel',async({page,context,baseURL})=>{
  await boot(page,context,baseURL,seed({events:[block('Fixed meeting',600,660,{pinned:true}),block('Work',540,585)]}));const before=await stored(page),fixed=event(page,'Fixed meeting'),position=await fixed.getAttribute('style');await placeTray(page,570);
  const opts=page.locator('.cal-resolve').first().locator('.rz-opt');expect(await opts.count()).toBeGreaterThan(0);for(let i=0;i<await opts.count();i++){await opts.nth(i).hover();expect(await fixed.getAttribute('style')).toBe(position);expect(await stored(page)).toEqual(before);}await page.keyboard.press('Escape');expect(await stored(page)).toEqual(before);await expect(fixed).toHaveClass(/pinned/);
});

test('save/open/Undo/reload preserve routines, pins, tray, categories and preferences',async({page,context,baseURL})=>{
  const data=seed({events:[block('Pinned',540,600,{pinned:true})],rules:[{id:'r',title:'Routine',typeId:'work',freq:'daily',enabled:true,segments:[{start:1260,end:1290}],exceptions:[],futureMoves:[]}],traySections:[{id:'s',name:'Saved work',collapsed:false}],tray:[{...template,sectionId:'s'}],preferences:{horizonDays:180}});await boot(page,context,baseURL,data);const before=await stored(page),json=await backup(page);
  expect(await page.evaluate(iso=>window.ChronoAI.createBlock({title:'Temporary',date:iso,start:800,end:830}),iso)).toMatchObject({ok:true});const changed=await stored(page);await page.locator('input[type=file]').setInputFiles({name:'review.json',mimeType:'application/json',buffer:Buffer.from(json)});await expect(event(page,'Pinned')).toHaveClass(/pinned/);await expect.poll(()=>stored(page)).toMatchObject({events:before.events,rules:before.rules,tray:before.tray,types:before.types,preferences:before.preferences,traySections:before.traySections});
  await page.getByTitle(/Undo/).click();expect((await stored(page)).events).toEqual(changed.events);await page.reload();expect((await stored(page)).events).toEqual(changed.events);
});

test('malformed imports and storage quota failures do not erase the last saved calendar',async({page,context,baseURL})=>{
  await boot(page,context,baseURL);const before=await stored(page);await page.locator('input[type=file]').setInputFiles({name:'broken.json',mimeType:'application/json',buffer:Buffer.from('{broken')});await expect(page.getByText(/Could not open:/)).toBeVisible();expect(await stored(page)).toEqual(before);
  await page.evaluate(()=>{const old=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='chrono-state-v1')throw new DOMException('Test quota exhausted','QuotaExceededError');return old.call(this,k,v);};});await page.evaluate(iso=>window.ChronoAI.createBlock({title:'Not yet saved',date:iso,start:800,end:830}),iso);await expect(page.locator('.cal-storage-warning')).toBeVisible();expect(await stored(page)).toEqual(before);const json=await backup(page);expect(JSON.parse(json).state.events.some(e=>e.title==='Not yet saved')).toBe(true);await page.reload();expect((await stored(page)).events).toEqual(before.events);
});

test('competing tabs pause autosave and allow explicit recovery of the stored version',async({page,context,baseURL})=>{
  await boot(page,context,baseURL);const second=await context.newPage();second.on('dialog',d=>d.accept());await second.goto('/Calendar.html');await expect(second.locator('.cal-grid')).toBeVisible();await page.evaluate(()=>window.ChronoAI.editBlock('Deep Work',{title:'Other tab edit'}));await expect(second.locator('.cal-storage-warning')).toContainText('Another tab');
  await second.evaluate(()=>window.ChronoAI.editBlock('Inbox',{title:'Unsaved tab edit'}));expect((await stored(second)).events.find(e=>e.id==='Inbox').title).toBe('Inbox');await second.getByRole('button',{name:'Load stored version',exact:true}).click();await expect(event(second,'Deep Work')).toContainText('Other tab edit');await expect(event(second,'Inbox')).toContainText('Inbox');await expect(second.locator('.cal-storage-warning')).toHaveCount(0);await second.close();
});

test.describe('emulated mobile',()=>{
  test.use({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
  test('Today reveals the date in all phone layouts and tapping a gap opens creation',async({page,context,baseURL})=>{
    await boot(page,context,baseURL);
    for(const label of ['Week','Day','3 days']){
      await page.locator('.day-density').getByRole('button',{name:label,exact:true}).tap();
      await page.locator('.week-main').evaluate(el=>el.scrollLeft=0);
      await page.getByRole('button',{name:'Today',exact:true}).tap();
      await expect.poll(async()=>{const r=await page.locator('.cal-dayhead.is-today').boundingBox();return r.x>=63&&r.x+r.width<=391;}).toBe(true);
    }
    const r=await page.locator('.cal-dayhead.is-today').boundingBox();
    await page.touchscreen.tap(r.x+r.width/2,r.y+r.height+50);
    await expect(page.getByRole('dialog',{name:'New block'})).toBeVisible();
    await page.getByRole('button',{name:'Cancel',exact:true}).tap();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
  test('tray drawer, selection, precise editing and rotation stay reachable',async({page,context,baseURL},info)=>{
    await boot(page,context,baseURL);const header=await page.locator('.cal-bar').boundingBox(),tools=await page.locator('.mobile-tools').boundingBox();expect(tools.y).toBeGreaterThanOrEqual(header.y+header.height);await page.getByRole('button',{name:'Calendar actions'}).tap();await page.getByTitle('Toggle tray',{exact:true}).tap();await assertBounded(page.locator('.cal-tray'),page);await page.locator('.tray-card').tap();await expect(page.locator('.tray-size-preview')).toHaveCount(0);await page.getByRole('button',{name:'Edit / place selected',exact:true}).tap();await expect(page.getByRole('dialog')).toBeVisible();await assertBounded(page.locator('.cal-modal'),page);await page.keyboard.press('Escape');await page.getByRole('button',{name:'Close block tray'}).tap();
    await event(page,'Deep Work').tap();await expect(event(page,'Deep Work')).toHaveClass(/selected/);await page.locator('.mobile-tools').getByRole('button',{name:'Edit',exact:true}).tap();await expect(page.getByRole('dialog')).toBeVisible();await page.setViewportSize({width:844,height:390});await assertBounded(page.locator('.cal-modal'),page);await page.screenshot({path:info.outputPath('mobile-edit-landscape.png')});
  });
  test('touch resolver previews before Apply and preserves the incoming block at every tier',async({page,context,baseURL},info)=>{
    await boot(page,context,baseURL,seed({events:[block('Deep Work',540,600),block('Earlier',480,540),block('Early',420,480)],tray:[{...template,duration:60}]}));
    const trayToggle=page.getByTitle('Toggle tray',{exact:true});
    await page.getByRole('button',{name:'Calendar actions',exact:true}).tap();
    await trayToggle.tap();await placeTray(page,555);await expect(page.locator('.cal-tray')).toHaveClass(/hidden/);const before=await stored(page),apart=page.locator('.cal-resolve').first().locator('.rz-opt').filter({hasText:/^Apart$/});await apart.tap();await expect(page.locator('.pv-drop')).toContainText(template.title);await expect(page.locator('.rz-confirm')).toBeVisible();expect(await stored(page)).toEqual(before);await assertBounded(page.locator('.resolver-dock'),page);await page.locator('.rz-confirm button').tap();await expect(page.locator('.cal-resolve').first()).toHaveClass(/tier-dim/);await page.screenshot({path:info.outputPath('mobile-tiers.png')});await page.getByRole('button',{name:'Tier 1',exact:true}).tap();await expect(page.locator('.cal-resolve').first()).not.toHaveClass(/tier-dim/);await page.getByRole('button',{name:'Cancel placement'}).tap();expect(await stored(page)).toEqual(before);
  });
  test('touch scroll on unselected blocks and drag on selected blocks do not conflict',async({page,context,baseURL})=>{
    await boot(page,context,baseURL);const ev=event(page,'Deep Work'),before=await board(page);await expect(ev).toHaveCSS('touch-action','pan-x pan-y');await ev.tap();await expect(ev).toHaveCSS('touch-action','none');const r=await ev.boundingBox(),cdp=await context.newCDPSession(page),x=r.x+r.width/2,y=r.y+20;
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});for(let i=1;i<=8;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+10*i}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});await expect(page.locator('.cal-ghost')).toHaveCount(0);expect(await board(page)).toEqual(before);
    await page.locator('.mobile-tools').getByRole('button',{name:'Clear selection',exact:true}).tap();const scroll=await page.locator('.cal-scroll').evaluate(e=>e.scrollTop),box=await ev.boundingBox();await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+30,y:box.y+25}]});for(let i=1;i<=8;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:box.x+30,y:box.y+25-i*15}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await expect.poll(()=>page.locator('.cal-scroll').evaluate(e=>e.scrollTop)).toBeGreaterThan(scroll);expect(await board(page)).toEqual(before);
  });
});
