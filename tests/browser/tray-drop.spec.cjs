const {test,expect}=require('@playwright/test');

test.beforeEach(async({page,context,baseURL})=>{
  await context.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
  await context.addInitScript(()=>{
    const d=new Date(),date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
    if(!localStorage.getItem('chrono-state-v1'))localStorage.setItem('chrono-state-v1',JSON.stringify({
      events:[{id:'source',title:'Calendar work',start:540,end:600,date,typeId:'work',notes:'Keep my notes'}],
      tray:[{id:'existing',title:'Already here',duration:30,typeId:'work',sectionId:'filled'},{id:'loose',title:'Loose block',duration:20,typeId:'work'}],
      traySections:[{id:'filled',name:'Projects',collapsed:false},{id:'empty',name:'Ideas',collapsed:false},{id:'closed',name:'Later',collapsed:true}],
      types:[{id:'work',name:'Work',color:'#3388ee'}],rules:[],weekOffset:0
    }));localStorage.setItem('cb-help','0');localStorage.setItem('cb-view','week');
  });
  await page.goto('/Calendar.html');await expect(page.locator('.cal-grid')).toBeVisible();
  expect(await page.evaluate(()=>document.pointerLockElement===null&&!document.body.inert)).toBe(true);
});
test.afterEach(async({page})=>{await page.mouse.up();});
const stored=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('chrono-state-v1')));
async function startDrag(page,locator=page.locator('[data-evid="source"]')){
  await locator.hover({position:{x:30,y:12}});await page.mouse.down();
}
async function over(page,locator){const r=await locator.boundingBox();await page.mouse.move(r.x+r.width/2,r.y+r.height/2,{steps:12});}

for(const [id,child] of [['filled','.tc-title'],['empty','.tray-sec-empty'],['closed','.tray-sec-head']]){
  test(`calendar drop saves into hovered ${id} section and Undo restores it`,async({page})=>{
    const before=await stored(page),section=page.locator(`[data-secid="${id}"]`);
    await startDrag(page);await over(page,section.locator(child));
    await expect(section).toHaveClass(/drop-target/);await expect(page.locator('.cal-ghost')).toHaveCount(0);
    expect((await stored(page)).events).toEqual(before.events);
    await page.mouse.up();await expect(page.locator('[data-evid="source"]')).toHaveCount(0);
    await expect(section.locator('.tray-card').filter({hasText:'Calendar work'})).toBeVisible();
    const after=await stored(page),item=after.tray.find(t=>t.title==='Calendar work');
    expect(item).toMatchObject({sectionId:id,duration:60,typeId:'work',notes:'Keep my notes'});
    expect(after.tray.find(t=>t.id==='existing')).toEqual(before.tray.find(t=>t.id==='existing'));
    await page.getByTitle(/Undo/).click();await expect(page.locator('[data-evid="source"]')).toBeVisible();
    expect((await stored(page)).tray).toEqual(before.tray);
    expect((await stored(page)).traySections).toEqual(before.traySections);
  });
}

test('calendar drag changes section highlight and drops into the last hovered section',async({page})=>{
  const first=page.locator('[data-secid="filled"]'),last=page.locator('[data-secid="empty"]');
  await startDrag(page);await over(page,first.locator('.tray-sec-head'));await expect(first).toHaveClass(/drop-target/);
  await over(page,last.locator('.tray-sec-empty'));await expect(first).not.toHaveClass(/drop-target/);await expect(last).toHaveClass(/drop-target/);
  await page.mouse.up();expect((await stored(page)).tray.find(t=>t.title==='Calendar work').sectionId).toBe('empty');
});

test('leaving a section for blank tray space uses Unsorted, not the old section',async({page})=>{
  await startDrag(page);const section=page.locator('[data-secid="filled"]');await over(page,section.locator('.tray-sec-head'));
  const r=await page.locator('.tray-list').boundingBox();await page.mouse.move(r.x+r.width/2,r.y+r.height-12,{steps:12});
  await expect(page.locator('.tray-sec.drop-target')).toHaveCount(0);await page.mouse.up();
  expect((await stored(page)).tray.find(t=>t.title==='Calendar work').sectionId).toBeNull();
  await expect(page.locator('[data-secid="__unsorted"] .tray-card').filter({hasText:'Calendar work'})).toBeVisible();
});

test('tray-to-section reassignment still moves the existing card without duplicating it',async({page})=>{
  const before=await stored(page),section=page.locator('[data-secid="empty"]');
  await startDrag(page,page.locator('[data-trayid="existing"]'));await over(page,section.locator('.tray-sec-empty'));await expect(section).toHaveClass(/drop-target/);await page.mouse.up();
  const after=await stored(page);expect(after.tray).toHaveLength(before.tray.length);expect(after.tray.find(t=>t.id==='existing').sectionId).toBe('empty');expect(after.events).toEqual(before.events);
});

test('Escape cancels a calendar-to-section drag without stashing anything',async({page})=>{
  const before=await stored(page);await startDrag(page);await over(page,page.locator('[data-secid="empty"] .tray-sec-empty'));
  await page.keyboard.press('Escape');await page.mouse.up();await expect(page.locator('.tray-sec.drop-target')).toHaveCount(0);expect(await stored(page)).toEqual(before);
});

test('a newly stashed card stays crisp and interactive during its highlight',async({page},info)=>{
  await startDrag(page);const section=page.locator('[data-secid="empty"]');await over(page,section.locator('.tray-sec-empty'));await page.mouse.up();
  const card=section.locator('.tray-card').filter({hasText:'Calendar work'});
  await expect(card).toHaveCount(1);
  const css=await card.evaluate(el=>{const s=getComputedStyle(el);return {filter:s.filter,opacity:s.opacity,pointerEvents:s.pointerEvents,animation:s.animationName};});
  console.log('FRESH TRAY CARD '+JSON.stringify(css));
  await section.screenshot({path:info.outputPath('freshly-stashed-section.png')});
  expect(css).toMatchObject({filter:'none',opacity:'1',pointerEvents:'auto',animation:'trayGlow'});
  await card.dblclick();await expect(page.getByRole('dialog')).toBeVisible();
});

test('a drop into a long section is visible on its first rendered frame',async({page},info)=>{
  await page.evaluate(()=>{
    const s=JSON.parse(localStorage.getItem('chrono-state-v1'));
    s.tray.push(...Array.from({length:35},(_,i)=>({id:'saved-'+i,title:'Saved work '+i,duration:30,typeId:'work',sectionId:'filled'})));
    localStorage.setItem('chrono-state-v1',JSON.stringify(s));
  });await page.reload();
  await startDrag(page);await over(page,page.locator('[data-secid="filled"] .tray-sec-head'));
  const gridScroll=await page.locator('.cal-scroll').evaluate(el=>el.scrollTop);
  await page.evaluate(()=>{
    window.dropFrames=[];
    document.addEventListener('pointerup',()=>{
      const start=performance.now();
      requestAnimationFrame(function sample(){
        const list=document.querySelector('.tray-list'),card=[...list.querySelectorAll('.tray-card')].find(el=>el.querySelector('.tc-title')?.textContent==='Calendar work');
        const bounds=list.getBoundingClientRect(),r=card?.getBoundingClientRect(),css=card?getComputedStyle(card):null;
        const visible=!!r&&r.top>=bounds.top&&r.bottom<=bounds.bottom;
        window.dropFrames.push({ms:performance.now()-start,mounted:!!card,visible,filter:css?.filter,pointerEvents:css?.pointerEvents,opacity:css?.opacity});
        if(!visible&&performance.now()-start<2000)requestAnimationFrame(sample);else window.dropMeasured=true;
      });
    },{once:true,capture:true});
  });
  await page.mouse.up();await expect.poll(()=>page.evaluate(()=>!!window.dropMeasured)).toBe(true);
  const frames=await page.evaluate(()=>window.dropFrames);
  await info.attach('drop-frame-timing',{body:JSON.stringify(frames,null,2),contentType:'application/json'});
  console.log('TRAY DROP '+JSON.stringify({firstMounted:frames.find(f=>f.mounted),firstVisible:frames.find(f=>f.visible)}));
  expect(frames.find(f=>f.mounted)?.visible).toBe(true);
  expect(frames.find(f=>f.mounted)).toMatchObject({filter:'none',opacity:'1',pointerEvents:'auto'});
  expect(await page.locator('.cal-scroll').evaluate(el=>el.scrollTop)).toBe(gridScroll);
  await expect(page.locator('[data-secid="filled"] .tray-card').filter({hasText:'Calendar work'})).toBeInViewport();
});
