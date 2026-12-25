const {test,expect}=require('@playwright/test');
const monday=()=>{const d=new Date();d.setDate(d.getDate()-(d.getDay()+6)%7);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
const iso=monday(),b=(id,start,end,extra={})=>({id,title:id,date:iso,start,end,typeId:'work',notes:'',...extra});
const fixture={events:[b('Deep Work',540,600),b('Earlier',480,540),b('Early',420,480)],tray:[{id:'t',title:'Incoming',duration:60,typeId:'work',locked:true}],types:[{id:'work',name:'Work',color:'#3388ee'}],rules:[],traySections:[],weekOffset:0};
const stored=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('chrono-state-v1')));
const ev=(page,id)=>page.locator('[data-evid='+JSON.stringify(id)+']');
async function boot(page,context,baseURL,data=fixture){
  await context.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
  await context.addInitScript(s=>{if(!localStorage.getItem('chrono-state-v1'))localStorage.setItem('chrono-state-v1',JSON.stringify(s));localStorage.setItem('cb-help','0');localStorage.setItem('cb-view','week');},data);
  page.on('dialog',d=>d.accept());page.on('pageerror',e=>test.info().annotations.push({type:'pageerror',description:e.message}));
  await page.goto('/Calendar.html');await expect(page.locator('.cal-grid')).toBeVisible();
  expect(await page.evaluate(()=>!document.pointerLockElement&&!document.body.inert)).toBe(true);
}
async function resolve(page){await page.locator('.tray-card').press('Enter');const d=page.getByRole('dialog');await d.locator('summary').click();await d.locator('input[type=date]').fill(iso);await d.locator('.tray-place select').selectOption('555');await d.getByRole('button',{name:'Place / resolve'}).click();await expect(page.locator('.resolver-dock')).toBeVisible();}
async function drag(page,handle=false){const el=handle?ev(page,'Deep Work').locator('.cal-ev-handle.bot'):ev(page,'Deep Work');await el.scrollIntoViewIfNeeded();const r=await el.boundingBox();await page.mouse.move(r.x+r.width/2,r.y+(handle?r.height/2:20));await page.mouse.down();await page.mouse.move(r.x+r.width/2,r.y+65,{steps:5});}
test.afterEach(async({page})=>{await page.mouse.up();expect(test.info().annotations.filter(x=>x.type==='pageerror')).toEqual([]);});

test('reload during a resolver forecast or staged queue never saves the draft',async({page,context,baseURL})=>{
  await boot(page,context,baseURL);const before=await stored(page);await resolve(page);await page.locator('.rz-opt').filter({hasText:/^Apart$/}).hover();await expect(page.locator('.pv-drop')).toBeVisible();await page.reload();await expect(page.locator('.resolver-dock')).toHaveCount(0);expect((await stored(page)).events).toEqual(before.events);
  expect(await page.evaluate(iso=>window.ChronoAI.queueMoves([{id:'Deep Work',date:iso,start:900,end:960}]),iso)).toMatchObject({ok:true});await expect(page.locator('.queue-bar')).toBeVisible();await page.reload();await expect(page.locator('.queue-bar')).toHaveCount(0);expect((await stored(page)).events).toEqual(before.events);
});
test('blur, pointer cancellation and resize during move/resize release transient state',async({page,context,baseURL})=>{
  await boot(page,context,baseURL);const before=await stored(page);
  for(const handle of [false,true])for(const reason of ['blur','pointercancel','lostpointercapture']){
    await drag(page,handle);await page.evaluate(reason=>window.dispatchEvent(reason==='blur'?new Event('blur'):new PointerEvent(reason,{pointerId:1})),reason);await page.mouse.up();
    await expect(page.locator('.cal-ghost,.cal-resize-tip')).toHaveCount(0);expect((await stored(page)).events).toEqual(before.events);
  }
  await drag(page);await page.setViewportSize({width:800,height:600});await expect(page.locator('.cal-ghost')).toHaveCount(0);await page.mouse.up();expect((await stored(page)).events).toEqual(before.events);
});
test('interrupted tray resize does not keep following later pointer movement',async({page,context,baseURL})=>{
  await boot(page,context,baseURL);const handle=await page.locator('.tray-resize').boundingBox(),x=handle.x+handle.width/2,y=handle.y+80;
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x-60,y,{steps:4});await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  const width=(await page.locator('.cal-tray').boundingBox()).width;await page.mouse.move(x-150,y);await expect.poll(async()=>(await page.locator('.cal-tray').boundingBox()).width).toBeCloseTo(width,0);
});
test('rapid Undo/Redo stays atomic through 20 edits and does not duplicate blocks',async({page,context,baseURL})=>{
  await boot(page,context,baseURL);const original=(await stored(page)).events;
  for(let i=0;i<20;i++)await page.evaluate(i=>window.ChronoAI.editBlock('Deep Work',{title:'Revision '+i}),i);
  for(let i=0;i<20;i++)await page.keyboard.press('Control+z');expect((await stored(page)).events).toEqual(original);
  for(let i=0;i<20;i++)await page.keyboard.press('Control+Shift+z');expect((await stored(page)).events.find(e=>e.id==='Deep Work').title).toBe('Revision 19');expect((await stored(page)).events.length).toBe(original.length);
});
test('keyboard dialog focus, resolver entry and cancellation remain navigable',async({page,context,baseURL})=>{
  await boot(page,context,baseURL);const block=ev(page,'Deep Work');await block.focus();await block.press('Enter');const d=page.getByRole('dialog');
  for(let i=0;i<35;i++){await page.keyboard.press(i<18?'Tab':'Shift+Tab');expect(await d.evaluate(e=>e.contains(document.activeElement))).toBe(true);}
  await page.keyboard.press('Escape');await expect(block).toBeFocused();
  await resolve(page);await expect.poll(()=>page.locator('.resolver-dock').evaluate(e=>({inside:e.contains(document.activeElement),active:document.activeElement?.outerHTML.slice(0,150)}))).toMatchObject({inside:true});
  await page.keyboard.press('Escape');await expect(page.locator('.resolver-dock')).toHaveCount(0);await expect(page.locator('.tray-card')).toBeFocused();
});
test('visible controls have names and audit records contrast/target-size limitations',async({page,context,baseURL},info)=>{
  await boot(page,context,baseURL);const audit=async()=>page.evaluate(()=>{
    const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none';};
    const name=e=>e.getAttribute('aria-label')||[...(e.labels||[])].map(x=>x.textContent).join(' ').trim()||e.getAttribute('title')||(['BUTTON','SUMMARY'].includes(e.tagName)||e.getAttribute('role')==='button'?e.textContent.trim():'')||e.getAttribute('aria-labelledby');
    const controls=[...document.querySelectorAll('button,[role=button],input:not([type=hidden]),select,textarea,summary')].filter(visible);
    return {unnamed:controls.filter(e=>!name(e)).map(e=>e.outerHTML.slice(0,220)),smallTargets:controls.filter(e=>{const r=e.getBoundingClientRect();return r.width<24||r.height<24;}).map(e=>({name:name(e),width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height})),textSamples:[...document.querySelectorAll('.cal-ev-title,.tc-title,.cal-hour-label,.cal-today-btn')].filter(visible).slice(0,15).map(e=>({text:e.textContent,color:getComputedStyle(e).color,background:getComputedStyle(e).backgroundColor,font:getComputedStyle(e).fontSize}))};
  });
  const week=await audit();await resolve(page);const resolver=await audit();await info.attach('accessibility-audit',{body:JSON.stringify({week,resolver},null,2),contentType:'application/json'});expect([...week.unnamed,...resolver.unnamed]).toEqual([]);
});
test('large calendar renders, searches and survives repeated modal/preview cycles without unbounded DOM growth',async({page,context,baseURL},info)=>{
  test.setTimeout(90000);const events=[];const d=new Date(iso+'T12:00:00');for(let day=0;day<365;day++){const date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');for(let i=0;i<12;i++)events.push(b('Load '+day+'-'+i,420+i*60,465+i*60,{date}));d.setDate(d.getDate()+1);}
  const start=Date.now();await boot(page,context,baseURL,{...fixture,events});const bootMs=Date.now()-start;
  const yr=Date.now();await page.getByTitle('Year view (12 months)').click();await expect(page.locator('.cal-year-grid .mm')).toHaveCount(12);const yearMs=Date.now()-yr;
  const timings=await page.evaluate(iso=>{const data=JSON.parse(localStorage.getItem('chrono-state-v1')),C=window.CHRONO,t=[];for(let i=0;i<10;i++){const s=performance.now();const rows=C.searchWorkspace(data.events,data.rules,data.tray,'Load',{from:iso,to:C.addDays(iso,364)});if(rows.length!==4380)throw Error('Search lost events');t.push(performance.now()-s);}return t.sort((a,b)=>a-b);},iso);
  await page.getByTitle('Year view (12 months)').click();const cdp=await context.newCDPSession(page);await cdp.send('HeapProfiler.collectGarbage');const before=await cdp.send('Memory.getDOMCounters');const heapBefore=await cdp.send('Runtime.getHeapUsage');
  for(let i=0;i<25;i++){await page.getByTitle('Search blocks').click();await expect(page.getByRole('dialog')).toBeVisible();await page.keyboard.press('Escape');await page.locator('.tray-card').hover();await page.locator('.cal-logo').hover();}
  await cdp.send('HeapProfiler.collectGarbage');const after=await cdp.send('Memory.getDOMCounters'),heapAfter=await cdp.send('Runtime.getHeapUsage');
  const metrics={browser:context.browser().version(),events:events.length,bootMs,yearMs,searchMedianMs:timings[5],searchMaxMs:timings[9],before,after,heapBefore:heapBefore.usedSize,heapAfter:heapAfter.usedSize};console.log('PERFORMANCE '+JSON.stringify(metrics));await info.attach('performance',{body:JSON.stringify(metrics,null,2),contentType:'application/json'});
  expect(bootMs).toBeLessThan(10000);expect(yearMs).toBeLessThan(5000);expect(timings[9]).toBeLessThan(1500);expect(after.nodes-before.nodes).toBeLessThan(1000);expect(after.jsEventListeners-before.jsEventListeners).toBeLessThan(60);expect(heapAfter.usedSize-heapBefore.usedSize).toBeLessThan(15*1024*1024);
});

test('search pages can reach every result and a new query returns to the first page',async({page,context,baseURL})=>{
  const events=Array.from({length:305},(_,i)=>b('Search row '+String(i).padStart(3,'0'),480,510,{date:new Date().toLocaleDateString('sv-SE')}));
  await boot(page,context,baseURL,{...fixture,events,tray:[]});
  await page.getByTitle('Search blocks').click();
  const dialog=page.getByRole('dialog');
  await expect(dialog.locator('.search-result')).toHaveCount(30);
  for(let i=0;i<10;i++)await dialog.getByRole('button',{name:'Next',exact:true}).click();
  await expect(dialog.locator('.search-result')).toHaveCount(5);
  await expect(dialog.locator('.search-result').last()).toContainText('Search row 304');
  await dialog.locator('input[type=search]').fill('row 001');
  await expect(dialog.locator('.search-result')).toHaveCount(1);
});
test('time labels and Today have readable contrast in both themes; mobile targets are measured',async({page,context,baseURL},info)=>{
  await boot(page,context,baseURL);const reports=[];
  for(const theme of ['dark','light']){
    if(theme==='light')await page.getByTitle('Switch to light').click();
    reports.push(await page.evaluate(theme=>{
      const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const ctx=canvas.getContext('2d',{willReadFrequently:true});
      const rgba=color=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].map((v,i)=>i===3?v/255:v);};
      const blend=(fg,bg)=>[0,1,2].map(i=>fg[i]*fg[3]+bg[i]*(1-fg[3])).concat(1);
      const lum=c=>c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
      const samples=['.cal-hour-label','.cal-today-btn'].map(selector=>{
        const el=document.querySelector(selector),layers=[];let node=el;while(node){const s=getComputedStyle(node);if(s.backgroundImage!=='none')throw Error('Contrast sample is not a flat background');layers.push(rgba(s.backgroundColor));if(layers.at(-1)[3]===1)break;node=node.parentElement;}
        let bg=[255,255,255,1];for(const layer of layers.reverse())bg=blend(layer,bg);const fg=blend(rgba(getComputedStyle(el).color),bg),a=lum(fg),b=lum(bg);return {selector,contrast:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
      });return {theme,samples};
    },theme));
  }
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Calendar actions'}).click();
  await page.getByTitle('Toggle tray',{exact:true}).click();
  await expect(page.locator('.cal-tray')).toHaveClass(/hidden/);
  await page.locator('.tray-shortcut').click();
  await expect(page.locator('.cal-tray')).toBeVisible();
  const targets=await page.locator('.tc-x,.tc-lock,.cal-pin').evaluateAll(es=>es.filter(e=>e.getClientRects().length).map(e=>({label:e.getAttribute('aria-label'),width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height})));
  await info.attach('contrast-and-targets',{body:JSON.stringify({reports,targets},null,2),contentType:'application/json'});console.log('CONTRAST '+JSON.stringify(reports));
  for(const r of reports)for(const s of r.samples)expect(s.contrast,`${r.theme} ${s.selector}`).toBeGreaterThanOrEqual(4.5);
});

test('long resolver docks remain bounded and backtracking never saves an intermediate tier',async({page,context,baseURL},info)=>{
  const events=Array.from({length:16},(_,i)=>b('Dense '+i,420+i*30,450+i*30));await boot(page,context,baseURL,{...fixture,events,tray:[{...fixture.tray[0],duration:15}]});
  const before=await stored(page);await page.locator('.tray-card').press('Enter');const d=page.getByRole('dialog');await d.locator('summary').click();await d.locator('input[type=date]').fill(iso);await d.locator('.tray-place select').selectOption('885');await d.getByRole('button',{name:'Place / resolve'}).click();
  const first=page.locator('.cal-resolve').first(),apart=first.locator('.rz-opt').filter({hasText:/^Apart$/}),scroll=await page.locator('.cal-scroll').evaluate(e=>e.scrollTop),position=await first.boundingBox();await apart.hover();await expect.poll(()=>page.locator('.cal-resolve').count()).toBeGreaterThan(10);expect(await page.locator('.cal-scroll').evaluate(e=>e.scrollTop)).toBe(scroll);const after=await first.boundingBox();expect(after.x).toBeCloseTo(position.x,0);expect(after.y).toBeCloseTo(position.y,0);await apart.click();
  for(let i=1;i<=3;i++)await page.locator('.cal-resolve').nth(i).getByRole('button',{name:/Continue moving neighbors/}).click();
  await page.locator('.cal-resolve').first().getByRole('button',{name:/1 · Place/}).click();await expect(page.locator('.cal-resolve').first()).not.toHaveClass(/tier-dim/);expect((await stored(page)).events).toEqual(before.events);
  await page.setViewportSize({width:420,height:600});await expect.poll(async()=>{const dock=await page.locator('.resolver-dock').boundingBox();return dock.x>=0&&dock.y>=0&&dock.x+dock.width<=420&&dock.y+dock.height<=600;}).toBe(true);await page.screenshot({path:info.outputPath('long-resolver-narrow.png')});
  await page.keyboard.press('Escape');expect((await stored(page)).events).toEqual(before.events);await expect(page.locator('.resolver-dock')).toHaveCount(0);
});

test('compact tray targets are at least 24px without overlap and precision labels identify their blocks',async({page,context,baseURL})=>{
  await boot(page,context,baseURL);const card=page.locator('.tray-card'),remove=await card.locator('.tc-x').boundingBox(),lock=await card.locator('.tc-lock').boundingBox();
  for(const r of [remove,lock]){expect(r.width).toBeGreaterThanOrEqual(24);expect(r.height).toBeGreaterThanOrEqual(24);}expect(remove.y+remove.height).toBeLessThanOrEqual(lock.y);expect((await card.boundingBox()).height).toBeLessThanOrEqual(52);
  const pin=await ev(page,'Deep Work').locator('.cal-pin').boundingBox();expect(pin.width).toBeGreaterThanOrEqual(24);expect(pin.height).toBeGreaterThanOrEqual(24);
  await resolve(page);await page.locator('.rz-precision summary').click();await expect(page.getByRole('checkbox',{name:'Keep Deep Work at its time',exact:true})).toBeVisible();await expect(page.getByRole('checkbox',{name:'Send Deep Work to tray',exact:true})).toBeVisible();
  const close=await page.getByRole('button',{name:'Cancel placement'}).boundingBox();expect(close.width).toBeGreaterThanOrEqual(24);expect(close.height).toBeGreaterThanOrEqual(24);await page.keyboard.press('Escape');
});
