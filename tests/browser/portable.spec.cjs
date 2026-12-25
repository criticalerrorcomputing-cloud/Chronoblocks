const {test,expect}=require('@playwright/test');
const payload='<img src=x onerror="window.injected=true">';
test.beforeEach(async({page,context,baseURL})=>{
  await context.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
  await context.addInitScript(title=>{if(!localStorage.getItem('chrono-state-v1')){const d=new Date(),date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');localStorage.setItem('chrono-state-v1',JSON.stringify({events:[{id:'x',title,date,start:600,end:660,typeId:'w',notes:'<script>window.injected=true</script>'}],types:[{id:'w',name:'Work',color:'#3388ee'}],rules:[],tray:[],traySections:[],weekOffset:0}));}localStorage.setItem('cb-help','0');},payload);
  page.on('dialog',d=>d.accept());await page.goto('/Calendar.html');await expect(page.locator('.cal-grid')).toBeVisible();
});
test('untrusted event text stays text in grid, editor and search',async({page})=>{
  await page.setViewportSize({width:900,height:900});
  await page.locator('.cal-actions-toggle').click();
  const e=page.locator('[data-evid="x"]');await expect(e).toContainText(payload);await expect(e.locator('img,script')).toHaveCount(0);await e.press('Enter');await expect(page.getByRole('dialog')).toBeVisible();await page.keyboard.press('Escape');await page.getByTitle('Search blocks').click();await expect(page.getByRole('dialog')).toContainText(payload);expect(await page.evaluate(()=>window.injected)).toBeUndefined();
});
test('keyboard edit, pin and reload preserve data across browser engines',async({page})=>{
  const e=page.locator('[data-evid="x"]');await e.press('p');await expect(e).toHaveClass(/pinned/);await page.reload();await expect(e).toHaveClass(/pinned/);await e.press('Enter');await expect(page.getByRole('dialog')).toBeVisible();await page.keyboard.press('Escape');await expect(e).toBeFocused();
});
test('month/year/narrow layouts and build identity are available',async({page})=>{
  await page.locator('.cal-viewtoggle').click();await expect(page.locator('.cal-month')).toBeVisible();await page.getByTitle('Year view (12 months)').click();await expect(page.locator('.cal-year-grid .mm')).toHaveCount(12);await page.setViewportSize({width:390,height:844});await expect(page.locator('.cal-bar')).toBeVisible();expect(await page.evaluate(()=>window.CHRONO_BUILD.id)).toMatch(/^[a-f0-9]{12}$/);
});

test('date header stays on one line without overlapping controls when squeezed',async({page})=>{
  for(const width of [1440,1280,1121,1024,901,900,768,600,390,320]){
    await page.setViewportSize({width,height:900});
    // Exercise a cross-month range, the widest week label.
    await page.locator('.cr-label').evaluate(el=>{el.textContent='September 28 – October 4';});
    const layout=await page.evaluate(()=>{
      const header=document.querySelector('.cal-bar'),label=document.querySelector('.cr-label');
      const r=document.createRange();r.selectNodeContents(label);
      const boxes=[...header.children].map(e=>e.getBoundingClientRect());
      return {lines:r.getClientRects().length,overflow:header.scrollWidth>header.clientWidth,
        overlap:boxes.some((a,i)=>boxes.slice(i+1).some(b=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1))};
    });
    expect(layout,`header at ${width}px`).toEqual({lines:1,overflow:false,overlap:false});
  }
});

test('narrow toolbar actions use a dismissible hamburger without growing the header',async({page})=>{
  for(const width of [901,600,390,320]){
    await page.setViewportSize({width,height:900});
    const toggle=page.locator('.cal-actions-toggle'),actions=page.locator('.cal-bar-right');
    await expect(toggle).toBeVisible();await expect(actions).toBeHidden();
    const before=await page.locator('.cal-bar').boundingBox();
    await toggle.click();await expect(page.getByTitle('Search blocks')).toBeVisible();
    const after=await page.locator('.cal-bar').boundingBox();expect(after.height).toBe(before.height);
    const bounds=await actions.boundingBox();expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(width);
    await page.keyboard.press('Escape');await expect(actions).toBeHidden();await expect(toggle).toBeFocused();
  }
  await page.locator('.cal-actions-toggle').click();await page.getByTitle('Search blocks').click();
  await expect(page.getByRole('dialog')).toBeVisible();await expect(page.locator('.cal-bar-right')).toBeHidden();
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:1920,height:900});await expect(page.locator('.cal-actions-toggle')).toBeHidden();await expect(page.getByTitle('Search blocks')).toBeVisible();
});

test('toolbar measures available space rather than a fixed viewport breakpoint',async({page})=>{
  await page.setViewportSize({width:900,height:900});
  const toggle=page.locator('.cal-actions-toggle');await expect(toggle).toBeVisible();
  await page.locator('.cal-bar-right').evaluate(el=>{
    window.savedToolbarButtons=[...el.querySelectorAll('button')].slice(2);
    window.savedToolbarButtons.forEach(button=>button.remove());
  });
  await expect(toggle).toBeHidden();
  await page.locator('.cal-bar-right').evaluate(el=>window.savedToolbarButtons.forEach(button=>el.append(button)));
  await expect(toggle).toBeVisible();
  await page.setViewportSize({width:2200,height:900});await expect(toggle).toBeHidden();
  await page.setViewportSize({width:900,height:900});await expect(toggle).toBeVisible();
});

test('toolbar contracts and expands through labels, icons and menu',async({page})=>{
  const menu=page.locator('.cal-actions-menu'),toggle=page.locator('.cal-actions-toggle');
  for(const [width,stage] of [[2200,'full'],[1400,'icons'],[900,'menu'],[1400,'icons'],[2200,'full']]){
    await page.setViewportSize({width,height:900});
    if(stage==='menu'){await expect(menu).toHaveClass(/is-collapsed/);await expect(toggle).toBeVisible();}
    else {
      await expect(toggle).toBeHidden();await expect(menu).not.toHaveClass(/is-collapsed/);
      if(stage==='icons'){
        await expect(menu).toHaveClass(/is-icons/);
        const search=page.getByTitle('Search blocks'),label=search.locator('.ib-label');
        await expect(label).toBeHidden();const before=await menu.boundingBox();
        await search.hover();await expect(label).toBeVisible();expect((await menu.boundingBox()).width).toBe(before.width);
        await page.mouse.move(0,0);
      } else {await expect(menu).not.toHaveClass(/is-icons/);await expect(page.getByTitle('Search blocks').locator('.ib-label')).toBeVisible();}
    }
  }
});

test('conflicting placement previews the incoming block without saving until confirmation',async({page})=>{
  const date=await page.evaluate(()=>window.CHRONO.isoOf(new Date()));
  await page.evaluate(date=>window.ChronoAI.createBlock({title:'Incoming',date,start:900,end:960}),date);
  const incoming=page.locator('.cal-ev').filter({hasText:'Incoming'});await incoming.press('Enter');const dialog=page.getByRole('dialog');
  const selects=dialog.locator('select.cal-time-input');await selects.first().selectOption('615');await selects.nth(1).selectOption('675');
  await dialog.getByRole('button',{name:/Save/}).click();await expect(page.locator('.resolver-dock')).toBeVisible();const before=await page.evaluate(()=>localStorage.getItem('chrono-state-v1'));
  const apart=page.locator('.rz-opt').filter({hasText:/^Apart$/});await apart.hover();await expect(page.locator('.pv-drop')).toContainText('Incoming');expect(await page.evaluate(()=>localStorage.getItem('chrono-state-v1'))).toBe(before);await page.keyboard.press('Escape');expect(await page.evaluate(()=>localStorage.getItem('chrono-state-v1'))).toBe(before);
});
test('portable file import and reload retain text and pins',async({page})=>{
  const before=await page.evaluate(()=>{const s=JSON.parse(localStorage.getItem('chrono-state-v1'));s.events[0].pinned=true;return JSON.stringify(s);});
  await page.locator('input[type=file]').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(before)});await expect(page.locator('[data-evid="x"]')).toHaveClass(/pinned/);await page.reload();await expect(page.locator('[data-evid="x"]')).toHaveClass(/pinned/);await expect(page.locator('[data-evid="x"]')).toContainText(payload);
});

test('copy pastes at the cursor and resolves occupied destinations without saving',async({page})=>{
  // Finish the startup scroll timers before setting an explicit paste viewport.
  await page.clock.install();await page.reload();await page.clock.runFor(120);
  const source=page.locator('[data-evid="x"]');await source.scrollIntoViewIfNeeded();await source.press('Space');await expect(source).toHaveClass(/selected/);await page.keyboard.press('Control+c');
  await page.evaluate(()=>{
    document.activeElement.blur();
    document.querySelector('.cal-scroll').style.scrollBehavior='auto';
    document.querySelector('.cal-scroll').scrollTop=540*window.CHRONO.PX_PER_MIN;
  });
  await expect.poll(()=>page.evaluate(()=>Math.abs(document.querySelector('.cal-scroll').scrollTop-540*window.CHRONO.PX_PER_MIN))).toBeLessThan(1);
  const target=await page.evaluate(()=>{
    const source=document.querySelector('[data-evid="x"]'),cols=[...document.querySelectorAll('.cal-col')];
    const index=cols.indexOf(source.closest('.cal-col')),col=cols[(index+1)%7],r=col.getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+630*window.CHRONO.PX_PER_MIN};
  });
  await page.mouse.move(target.x,target.y);await page.keyboard.press('Control+v');
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('chrono-state-v1')).events.length)).toBe(2);
  const events=await page.evaluate(()=>JSON.parse(localStorage.getItem('chrono-state-v1')).events);
  const copy=events.find(e=>e.id!=='x');expect(copy.start).toBe(630);expect(copy.end).toBe(690);expect(copy.date).not.toBe(events.find(e=>e.id==='x').date);
  await page.keyboard.press('Control+v');await expect(page.locator('.resolver-dock')).toBeVisible();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('chrono-state-v1')).events.length)).toBe(2);
  await page.keyboard.press('Escape');expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('chrono-state-v1')).events.length)).toBe(2);
});

test('section clicks toggle, double clicks rename, and blocks double click to edit',async({page})=>{
  await page.evaluate(()=>{
    const s=JSON.parse(localStorage.getItem('chrono-state-v1'));
    s.traySections=[{id:'section-test',name:'Projects',collapsed:false}];
    s.tray=[{id:'tray-test',title:'Tray block',duration:60,typeId:'w',sectionId:'section-test'}];
    localStorage.setItem('chrono-state-v1',JSON.stringify(s));
  });
  await page.reload();
  const header=page.locator('[data-secid="section-test"] .tray-sec-head'),name=header.locator('.ts-name');
  await name.click();await expect(header).toHaveAttribute('aria-expanded','false');
  await name.click();await expect(header).toHaveAttribute('aria-expanded','true');
  await name.dblclick();const input=header.locator('input');await expect(input).toBeFocused();
  await input.fill('Renamed');await input.press('Enter');await expect(name).toHaveText('Renamed');
  await expect(header).toHaveAttribute('aria-expanded','true');
  await page.locator('[data-trayid="tray-test"]').dblclick();await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');await page.locator('[data-evid="x"]').dblclick();await expect(page.getByRole('dialog')).toBeVisible();
});

test('Down lifts a full-size next blocker without changing its time until tier two',async({page},info)=>{
  await page.evaluate(()=>{
    const s=JSON.parse(localStorage.getItem('chrono-state-v1')),date=s.events[0].date;
    s.events=[['top','Top bench soak',480,540],['deep','Deep Work',540,600],['bottom','Bottom bench soak',600,660],['right','Right bench soak',800,890]].map(([id,title,start,end])=>({id,title,start,end,date,typeId:'w'}));
    localStorage.setItem('chrono-state-v1',JSON.stringify(s));
  });await page.reload();
  await page.locator('[data-evid="right"]').press('Enter');
  const dialog=page.getByRole('dialog'),times=dialog.locator('select.cal-time-input');
  await times.first().selectOption('510');await times.nth(1).selectOption('600');await dialog.getByRole('button',{name:/Save/}).click();
  const before=await page.evaluate(()=>localStorage.getItem('chrono-state-v1'));
  const down=page.locator('.rz-opt').filter({hasText:/^Down$/});await down.hover();
  const top=async id=>page.locator(`[data-evid="${id}"]`).evaluate(el=>parseFloat(el.style.top)/window.CHRONO.PX_PER_MIN);
  expect(await top('deep')).toBeCloseTo(630);expect(await top('bottom')).toBeCloseTo(600);
  await expect.poll(async()=>{const a=await page.locator('[data-evid="deep"]').boundingBox(),b=await page.locator('[data-evid="bottom"]').boundingBox();return a.x+a.width<=b.x||b.x+b.width<=a.x;}).toBe(true);
  const deepBox=await page.locator('[data-evid="deep"]').boundingBox(),bottomBox=await page.locator('[data-evid="bottom"]').boundingBox();
  expect(deepBox.x+deepBox.width<=bottomBox.x||bottomBox.x+bottomBox.width<=deepBox.x).toBe(true);
  expect(deepBox.height).toBeCloseTo(60*.92-3,0);expect(bottomBox.height).toBeCloseTo(60*.92-3,0);
  await expect(page.locator('[data-evid="bottom"]')).toHaveClass(/pv-lift/);
  await expect(page.locator('[data-evid="bottom"] .pv-lift-label')).toHaveText('Next · same time');
  expect(bottomBox.width).toBeCloseTo(deepBox.width,0);
  expect(deepBox.width).toBeCloseTo(await page.locator('[data-evid="deep"]').evaluate(el=>el.closest('.cal-col').clientWidth-10),0);
  await expect(page.locator('.pv-destination')).toHaveCount(0);
  expect(await page.locator('.resolver-dock').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('lift-tier-one.png')});
  await down.click();expect(await top('bottom')).toBeCloseTo(690);
  await expect(page.locator('[data-evid="bottom"]')).not.toHaveClass(/pv-lift/);
  await page.locator('.rz-tier-title').first().click();expect(await top('bottom')).toBeCloseTo(600);
  await page.keyboard.press('Escape');expect(await top('deep')).toBeCloseTo(540);expect(await top('bottom')).toBeCloseTo(600);
  expect(await page.evaluate(()=>localStorage.getItem('chrono-state-v1'))).toBe(before);
});

test('crowded chain lifts only the next blocker and restores it on back/cancel',async({page},info)=>{
  await page.evaluate(()=>{
    const s=JSON.parse(localStorage.getItem('chrono-state-v1')),d=window.CHRONO.dateFromIso(s.events[0].date);
    d.setDate(d.getDate()-((d.getDay()+6)%7));const date=window.CHRONO.isoOf(d);
    s.events=[['deep','Deep Work',600,660,'purple'],['bench','Bench soak',660,720,'green'],['inbox','Inbox',720,750,'pink'],['moo','moo',840,870,'w']].map(([id,title,start,end,typeId])=>({id,title,start,end,date,typeId}));
    s.types.push({id:'purple',name:'Focus',color:'#9364db'},{id:'green',name:'Bench',color:'#22c55e'},{id:'pink',name:'Admin',color:'#da36a3'});
    localStorage.setItem('chrono-state-v1',JSON.stringify(s));
  });await page.reload();
  // WebKit can resolve reload before React has rebuilt the fixture's pending
  // operations. Compare the preview against the saved, initialized board.
  await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('chrono-state-v1')).sync?.pending.map(p=>p.eventId)))
    .toEqual(['deep','bench','inbox','moo']);
  const original=await page.evaluate(()=>localStorage.getItem('chrono-state-v1'));
  // Exercise the actual drag path, not just the editor or pure planner.
  const source=page.locator('[data-evid="moo"]');await source.hover({position:{x:30,y:10}});
  const target=await page.locator('.cal-col').first().evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+625*window.CHRONO.PX_PER_MIN};});
  await page.mouse.down();await page.mouse.move(target.x,target.y,{steps:12});await page.mouse.up();
  const down=page.locator('.rz-opt').filter({hasText:/^Down$/});await expect(down).toBeVisible();
  // Apart at the original target offers the successive chain; Down may select
  // the clean other side of a single neighbor, so use the fixed-slot option.
  const apart=page.locator('.rz-opt').filter({hasText:/^Apart$/});await apart.hover();
  await expect(page.locator('[data-evid="bench"]')).toHaveClass(/pv-lift/);
  await expect(page.locator('[data-evid="inbox"]')).not.toHaveClass(/pv-lift/);
  const moved=page.locator('[data-evid="deep"]'),lifted=page.locator('[data-evid="bench"]');
  await expect.poll(async()=>{const a=await moved.boundingBox(),b=await lifted.boundingBox();return b.x>=a.x+a.width;}).toBe(true);
  const a=await moved.boundingBox(),b=await lifted.boundingBox();expect(b.width).toBeCloseTo(a.width,0);
  const dock=await page.locator('.resolver-dock').boundingBox();expect(dock.x).toBeGreaterThan(b.x+b.width);
  await page.screenshot({path:info.outputPath('crowded-chain-tier1.png')});
  await apart.click();await expect(lifted).not.toHaveClass(/pv-lift/);await expect(page.locator('[data-evid="inbox"]')).toHaveClass(/pv-lift/);
  await expect.poll(async()=>{const b=await lifted.boundingBox(),c=await page.locator('[data-evid="inbox"]').boundingBox();return Math.abs(b.x-a.x)<1&&c.x>=b.x+b.width;}).toBe(true);
  await page.screenshot({path:info.outputPath('crowded-chain-tier2.png')});
  await page.locator('.rz-tier-title').first().click();await expect(lifted).toHaveClass(/pv-lift/);await expect(page.locator('[data-evid="inbox"]')).not.toHaveClass(/pv-lift/);
  await page.keyboard.press('Escape');await expect(page.locator('.pv-lift')).toHaveCount(0);
  expect(await page.evaluate(()=>localStorage.getItem('chrono-state-v1'))).toBe(original);
});
