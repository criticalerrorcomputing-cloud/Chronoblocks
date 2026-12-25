const {test}=require('node:test'),assert=require('node:assert/strict');const {appHarness}=require('./app-harness.cjs');const {block,state,date}=require('./helpers.cjs');
test('same-tick AI auto placements do not collide and never commit placeholder IDs',()=>{
 const h=appHarness({events:[block('a',510,540),block('b',570,600),block('c',630,660)]});h.a.setAiAuto(true);h.flush();
 const a=h.a.api.createBlock({title:'one',date,start:525,end:645}),b=h.a.api.createBlock({title:'two',date,start:525,end:645});h.flush();assert(a.ok&&b.ok);assert.equal(a.autoResolved,'squeeze');assert.equal(b.autoResolved,'squeeze');assert.equal(h.a.snapshot.events.length,5);assert(h.C.validatePlan([],h.a.snapshot.events).valid);assert(!h.a.snapshot.events.some(e=>e.id==='__drop'));
});
test('AI auto mode requests approval instead of jumping or parking conflicting blocks',()=>{
 for(const mode of ['create','move']){
  const h=appHarness({events:[block('obstacle',540,600),block('x',800,860)]});h.a.setAiAuto(true);h.flush();const before=JSON.stringify(h.a.snapshot.events);
  const result=mode==='create'?h.a.api.createBlock({title:'incoming',date,start:550,end:610}):h.a.api.moveBlock('x',date,550);h.flush();
  assert(result.pending);assert.equal(JSON.stringify(h.a.snapshot.events),before);assert.equal(h.a.snapshot.proposals.length,1);assert(result.options.length);assert(!result.options.some(o=>['jump','park'].includes(o.kind)));
 }
});
test('tier previews lift the next blocker without showing later destination ghosts',()=>{
 const h=appHarness({events:[block('a',540,600),block('b',480,540),block('c',420,480)]});
 const tray={id:'t',title:'incoming',duration:60,typeId:'work'};
 h.a.openResolverFor({mode:'tray',trayItem:tray},date,555,615);h.flush();const c=h.a.snapshot.collision;
 const opt=c.res.options.find(o=>o.plan.steps.length>1);assert(opt);
 const plan=h.a.evaluateOption(opt,c._d,date),before=JSON.stringify(h.a.snapshot.events);
 const first=h.a.buildPreview(plan,0).byDate[date];
 const deferred=plan.steps[0].blockerIds[0],original=plan.base.find(e=>e.id===deferred);
 assert.equal(first.pos[deferred].start,original.start);
 assert(first.liftIds.has(deferred));
 assert(!first.phantoms.some(e=>e.destination));
 assert.equal(first.liftIds.size,1);
 const last=h.a.buildPreview(plan,plan.steps.length).byDate[date];
 assert.equal(last.pos[deferred].start,plan.result.find(e=>e.id===deferred).start);
 assert(!last.phantoms.some(e=>e.destination));
 assert.equal(last.liftIds.size,0);
 assert.equal(JSON.stringify(h.a.snapshot.events),before);
});

test('every scootch previews only movements reached at the active tier',()=>{
 const h=appHarness({events:[block('a',540,600),block('b',480,540),block('c',420,480),block('d',600,660),block('e',660,720)]});
 h.a.openResolverFor({mode:'tray',trayItem:{id:'t',title:'incoming',duration:90,typeId:'work'}},date,555,645);h.flush();
 const c=h.a.snapshot.collision;
 for(const opt of c.res.options.filter(o=>o.kind==='scootch')){
  const plan=h.a.evaluateOption(opt,c._d,date);
  for(let tier=0;tier<=plan.steps.length;tier++){
   const pv=h.a.buildPreview(plan,tier).byDate[date];
   for(const original of plan.base){
    const expected=plan.previewMoves.filter(m=>m.id===original.id&&m.tier<=tier).at(-1)||original;
    assert.equal(pv.pos[original.id].start,expected.start,`${opt.key} tier ${tier} ${original.id}`);
   }
  }
 }
});

test('Down does not promote a bottom pack target out of its cascade tier',()=>{
 const h=appHarness({events:[block('top',480,540),block('deep',540,600),block('bottom',600,660),block('right',800,890)]});
 h.a.openResolverFor({mode:'move',id:'right'},date,510,600);h.flush();const c=h.a.snapshot.collision;
 const down=c.res.options.find(o=>o.key==='down');assert(down);
 const plan=h.a.evaluateOption(down,c._d,date);
 assert(plan.previewMoves.filter(m=>m.id==='bottom').every(m=>m.tier>0));
 h.a.previewCollision(down);h.flush();const first=h.a.snapshot.preview.byDate[date];
 assert.equal(first.pos.deep.start,630);assert.equal(first.pos.bottom.start,600);
 assert(first.liftIds.has('bottom'));assert(!first.phantoms.some(p=>p.destination));
 h.a.applyResolution(down,c._d,date);h.flush();assert.equal(h.a.snapshot.preview.byDate[date].pos.bottom.start,690);
 h.a.goToTier(0);h.flush();assert.equal(h.a.snapshot.preview.byDate[date].pos.bottom.start,600);
 assert.equal(h.a.snapshot.events.find(e=>e.id==='bottom').start,600);
});

test('locked tray templates survive all cascade decisions and all preview blocks are present',()=>{
 const tray={id:'t',title:'incoming',duration:60,typeId:'work',locked:true};const h=appHarness({events:[block('a',540,600),block('b',480,540),block('c',420,480)],tray:[tray]});
 h.a.openResolverFor({mode:'tray',trayItem:tray},date,555,615);h.flush();let c=h.a.snapshot.collision;assert(c);
 const opt=c.res.options.find(o=>o.plan.steps.length);assert(opt);h.a.previewCollision(opt);h.flush();let pv=h.a.snapshot.preview;assert(pv.byDate[date].phantoms.some(e=>e.title==='incoming'));assert(pv.byDate[date].pos.a);
 c=h.a.snapshot.collision;h.a.applyResolution(opt,c._d,date);h.flush();assert(h.a.snapshot.collision.plan.steps.length);
 for(let i=0;i<20&&h.a.snapshot.collision;i++){const c=h.a.snapshot.collision,index=c.active-1;h.a.chooseTier(index,c.plan.steps[index].choice);h.flush();}
 assert(!h.a.snapshot.collision);assert.equal(h.a.snapshot.tray.length,1);assert(h.a.snapshot.events.some(e=>e.title==='incoming'));
});
test('cross-day preview includes incoming phantom, hides source, and uses new labels',()=>{
 const h=appHarness({events:[block('a',540,600),block('b',630,690),block('x',700,790,{date:'2026-06-16'})]});
 h.a.openResolverFor({mode:'move',id:'x'},date,570,660);h.flush();const c=h.a.snapshot.collision;
 for(const opt of c.res.options.filter(o=>o.kind==='scootch')){const plan=h.a.evaluateOption(opt,c._d,date),pv=h.a.buildPreview(plan);assert(pv.byDate[date].phantoms.some(p=>p.id==='x'));assert(pv.byDate['2026-06-16'].removed.has('x'));assert(plan.result.find(e=>e.id==='x').date===date);}
});
test('pins block direct AI moves, drag, resize, and context geometry while keeping title edits',()=>{
 const h=appHarness({events:[block('p',540,600,{pinned:true})]});assert(!h.a.api.moveBlock('p',date,700).ok);assert(h.a.api.editBlock('p',{title:'Pinned work'}).ok);h.flush();
 const e=h.a.snapshot.events[0],pointer={button:0,pointerId:1,clientY:100,preventDefault(){}};h.a.beginMove(pointer,e);assert.equal(h.a.dragRef.current,null);h.a.beginResize(pointer,e,'top');assert.equal(h.a.dragRef.current,null);h.a.togglePin('p');h.flush();assert(h.a.api.moveBlock('p',date,700).ok);
});
test('stale resolver plans cannot overwrite a newly pinned neighbor',()=>{
 const h=appHarness({events:[block('a',540,600),block('b',630,690)],tray:[{id:'t',title:'x',duration:90,typeId:'work'}]});const tray=h.a.snapshot.tray[0];h.a.openResolverFor({mode:'tray',trayItem:tray},date,570,660);h.flush();const c=h.a.snapshot.collision,opt=c.res.options.find(o=>o.kind==='scootch');
 h.a.setEvents(es=>es.map(e=>({...e,pinned:true})));h.flush();h.a.applyResolution(opt,c._d,date);h.flush();assert.equal(h.a.snapshot.events.length,2);assert.equal(h.a.snapshot.events[0].start,540);
});
test('later tiers cannot silently adapt an already-approved first tier to a changed board',()=>{
 const h=appHarness({events:[block('a',540,600),block('b',480,540),block('c',420,480)]});h.a.openResolverFor({mode:'tray',trayItem:{id:'t',title:'x',typeId:'work'}},date,555,615);h.flush();let c=h.a.snapshot.collision,opt=c.res.options.find(o=>o.plan.steps.length);h.a.applyResolution(opt,c._d,date);h.flush();h.a.setEvents(es=>es.concat(block('late',330,360)));h.flush();c=h.a.snapshot.collision;h.a.chooseTier(0,c.plan.steps[0].choice);h.flush();assert(h.a.snapshot.collision);assert.equal(h.a.snapshot.collision.active,0);assert.equal(h.a.snapshot.events.length,4);assert.equal(h.a.snapshot.events[0].start,540);
});
test('committed shifted proposals retire by transaction identity; cancel retains them',()=>{
 const h=appHarness({events:[block('a',540,600),block('b',480,540),block('x',780,840)]});const requested=h.a.api.moveBlock('x',date,555);h.flush();assert(requested.pending);h.a.approveProposal(requested.proposalId);h.flush();let c=h.a.snapshot.collision;const opt=c.res.options.find(o=>o.key==='down');assert(opt);assert.notEqual(opt.start,555);h.a.applyResolution(opt,c._d,date);h.flush();assert.equal(h.a.snapshot.proposals.length,0);
});
test('routine API detects other routines and all actual dates; sanitizes monthly fields and copies board',()=>{
 const h=appHarness({rules:[{id:'r',title:'sleep',typeId:'work',enabled:true,freq:'daily',segments:[{start:500,end:600}]}],events:[block('far',900,960,{date:'2040-01-15'})]});
 const r=h.a.api.createRoutine({title:'conflict',freq:'weekly',byday:[0],segments:[{start:530,end:550}]});assert(r.pending);
 assert(h.a.api.createRoutine({title:'far conflict',freq:'daily',segments:[{start:930,end:990}]}).pending);
 const monthly=h.a.sanRule({title:'monthly',freq:'monthly',bymonthday:25,segments:[{start:800,end:850}]});assert.equal(monthly.bymonthday,25);
 const view=h.a.api.getBoard();view.routines[0].segments[0].start=0;view.types[0].name='evil';assert.equal(h.a.rulesRef.current[0].segments[0].start,500);assert.notEqual(h.a.api.getBoard().types[0].name,'evil');
});
test('Google identity survives Undo after first sync; repeat sync patches instead of inserts',async()=>{
 const h=appHarness({events:[block('a',540,600)]});let inserts=0,patches=0;
 h.window.GCAL={connected:()=>true,disconnect(){},insertEvent:async()=>{inserts++;return {id:'remote-a',etag:'v1'};},patchEvent:async()=>{patches++;return {etag:'v2'};}};
 h.a.setEvents(es=>es.map(e=>({...e,start:600,end:660})));h.flush();await h.a.syncGcal();h.flush();h.a.undo();h.flush();assert.equal(h.a.snapshot.events[0].gid,'remote-a');assert.equal(h.a.snapshot.events[0].start,540);await h.a.syncGcal();h.flush();assert.equal(inserts,1);assert.equal(patches,1);
});
test('late Google pull and insert responses cannot contaminate an opened/reset board',async()=>{
 for(const mode of ['pull','insert']){
  const h=appHarness({events:[block('old',540,600)]});let done;const promise=new Promise(r=>done=r);
  h.window.GCAL={connected:()=>true,disconnect(){},listRange:()=>promise,insertEvent:()=>promise};
  const task=mode==='pull'?h.a.refreshGcal():h.a.syncGcal();await Promise.resolve();h.a.replaceBoard(state([block('new',800,860)]));h.flush();done(mode==='pull'?{blocks:[block('remote',540,600,{gid:'remote'})],skipped:[]}:{id:'remote',etag:'v1'});await task;h.flush();assert.deepEqual(Array.from(h.a.snapshot.events,e=>e.id),['new']);
 }
});
test('cancelled drag has no commit and ignores other pointers',()=>{
 const h=appHarness({events:[block('a',540,600)]}),rect={left:100,right:200,top:0,bottom:2000};h.a.colRefs.current=[{getBoundingClientRect:()=>rect}];h.a.scrollRef.current={getBoundingClientRect:()=>({top:0,bottom:900})};
 h.a.beginMove({button:0,pointerId:1,clientY:600,preventDefault(){}},h.a.snapshot.events[0]);h.a.onDragMove({pointerId:2,clientX:150,clientY:700});assert(!h.a.dragRef.current.moved);h.a.cancelDrag();h.a.onDragUp({pointerId:1,clientX:150,clientY:700});h.flush();assert.equal(h.a.snapshot.events[0].start,540);
});

test('calendar stash uses the section at release, not a stale hovered section',()=>{
 for(const release of ['b',null]){
  const h=appHarness({events:[block('source',540,600)],traySections:[{id:'a',name:'A'},{id:'b',name:'B',collapsed:true}]});
  h.a.colRefs.current=[{getBoundingClientRect:()=>({left:100,right:200,top:0,bottom:2000})}];
  h.a.scrollRef.current={getBoundingClientRect:()=>({top:0,bottom:900})};
  h.document.querySelector=()=>({getBoundingClientRect:()=>({left:900,right:1200,top:100,bottom:900})});
  h.document.elementFromPoint=x=>{const sid=x<1000?'a':release;return {closest:()=>sid?{getAttribute:()=>sid}:null};};
  h.a.beginMove({button:0,pointerId:1,clientX:150,clientY:540,preventDefault(){}},h.a.snapshot.events[0]);
  h.a.onDragMove({pointerId:1,clientX:950,clientY:200});assert.equal(h.a.dragRef.current.overSection,'a');
  h.a.onDragUp({pointerId:1,clientX:1100,clientY:200});h.flush();
  assert.equal(h.a.snapshot.events.length,0);assert.equal(h.a.snapshot.tray.length,1);
  assert.equal(h.a.snapshot.tray[0].sectionId,release);assert.equal(h.a.snapshot.tray[0].duration,60);
  h.a.undo();h.flush();assert.equal(h.a.snapshot.events.length,1);assert.equal(h.a.snapshot.tray.length,0);
 }
});
