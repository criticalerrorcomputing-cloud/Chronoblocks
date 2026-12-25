const test=require('node:test'),assert=require('node:assert/strict');
const {harness,block,state,date}=require('./helpers.cjs');
const {appHarness}=require('./app-harness.cjs');
const routine=(extra={})=>({id:'daily',title:'Daily focus',typeId:'work',enabled:true,freq:'daily',byday:[],segments:[{start:540,end:600}],...extra});
const json=v=>JSON.parse(JSON.stringify(v));
function pickSimple(h){const c=h.a.snapshot.collision;assert.ok(c,'resolver is open');const opt=c.res.options.find(o=>h.a.evaluateOption(o,c._d,c.iso).valid&&!h.a.evaluateOption(o,c._d,c.iso).steps.length);assert.ok(opt,'safe one-shot option');h.a.applyResolution(opt,c._d,c.iso);h.flush();}

test('single recurrence exception keeps its original identity after crossing days and reload',()=>{
  const {C}=harness(),r=routine(),e=C.occurrence(r,date,0);
  const p=C.prepareRecurringMove([], [r],e,{date:'2026-06-17',start:720,end:780},'one');
  const saved=C.validateState(state([],{rules:p.rules}));
  const old=C.boardForDates([],saved.rules,[date]),target=C.boardForDates([],saved.rules,['2026-06-17']);
  assert.ok(!old.some(x=>x.id===e.id));assert.equal(target.filter(x=>x.id===e.id).length,1);
  const found=target.find(x=>x.id===e.id);assert.equal(found.start,720);assert.equal(found.occurrenceDate,date);
  const restored=C.parseImport(C.exportState(saved));assert.equal(C.findOccurrence(restored.rules,e.id).date,'2026-06-17');
});
test('future recurrence moves preserve earlier slots, other segments, and later explicit exceptions',()=>{
  const {C}=harness(),r=routine({segments:[{start:540,end:600},{start:900,end:930}],exceptions:[{date:'2026-06-20',segment:0,start:650,end:710}]}),e=C.occurrence(r,date,0);
  const p=C.prepareRecurringMove([], [r],e,{date,start:660,end:720},'future',30),n=p.rules[0];
  assert.equal(C.occurrence(n,'2026-06-14',0).start,540);assert.equal(C.occurrence(n,'2026-06-16',0).start,660);
  assert.equal(C.occurrence(n,'2026-06-20',0).start,650);assert.equal(C.occurrence(n,'2026-06-16',1).start,900);
  assert.equal(p.checkedThrough,'2026-07-15');
});
test('future recurrence review includes distant stored dates and refuses a pinned occurrence',()=>{
  const {C}=harness(),r=routine(),e=C.occurrence(r,date,0),far=block('far',700,800,{date:'2028-01-01'});
  const p=C.prepareRecurringMove([far],[r],e,{date,start:660,end:720},'future',30);
  assert.ok(p.jobs.some(j=>j.target.date===far.date));
  const pinned=routine({exceptions:[{date:'2026-06-20',segment:0,pinned:true}]});
  assert.throws(()=>C.prepareRecurringMove([],[pinned],e,{date,start:660,end:720},'future'),/pinned/);
});
test('recurrence cancellation, date shifts and leap days do not duplicate occurrences',()=>{
  const {C}=harness(),r=routine({exceptions:[{date:'2028-02-28',segment:0,cancelled:true}],futureMoves:[{from:'2028-02-29',segment:0,start:600,end:660,dayOffset:1}]});
  const es=C.recurringFor([r],C.dateRange('2028-02-28',4).map(C.dayInfo));
  assert.equal(es.length,2);assert.equal(new Set(es.map(e=>e.id)).size,2);assert.equal(es[0].occurrenceDate,'2028-02-29');assert.equal(es[0].date,'2028-03-01');
  assert.equal(C.addDays('2026-03-08',1),'2026-03-09');assert.equal(C.dayDiff('2026-03-09','2026-03-08'),1);
});
test('invalid local recurrence adjustments and preference values fail atomically',()=>{
  const {C}=harness();
  for(const bad of [{exceptions:[{date,segment:2,start:0,end:60}]},{futureMoves:[{from:date,segment:0,start:0,end:60,dayOffset:367}]},{exceptions:[{date,segment:0,start:600,end:500}]}])assert.throws(()=>C.validateState(state([],{rules:[routine(bad)]})));
  assert.throws(()=>C.validateState(state([],{preferences:{notifications:{minutes:121}}})),/Reminders/);
  assert.throws(()=>C.validateState(state([],{preferences:{horizonDays:10000}})),/validation/);
});
test('search combines notes, dates, types, calendar sources, tray and bounded recurring expansion',()=>{
  const {C}=harness(),es=[block('a',60,90,{title:'Deep work',notes:'Research alpha'}),block('b',90,120,{title:'Meeting',calendarId:'google:team'})],tr=[{id:'t',title:'Deep work',notes:'alpha',typeId:'work',duration:30}],rs=[routine()];
  assert.equal(C.searchWorkspace(es,rs,tr,'work alpha',{from:date,to:date}).length,2);
  assert.equal(C.searchWorkspace(es,rs,tr,'',{from:date,to:date,calendarId:'google:team'}).length,1);
  assert.equal(C.searchWorkspace(es,rs,tr,'',{from:date,to:date,source:'calendar'}).length,3);
  assert.equal(C.searchWorkspace(es,rs,tr,'',{from:date,to:date,source:'tray'}).length,1);
  assert.throws(()=>C.searchWorkspace(es,rs,tr,'',{from:date,to:'2030-01-01'}),/one year/);
});
test('reminders use committed geometry, deduplicate, handle midnight lead and skip Google by default',()=>{
  const {C}=harness(),e=block('a',5,35,{date:'2026-06-16'}),g={...e,id:'g',gcal:true};
  const now=+new Date(2026,5,15,23,55,10),s={enabled:true,minutes:10};
  const due=C.dueReminders([e,g],s,now);assert.equal(due.length,1);
  assert.equal(C.dueReminders([e],s,now,{[due[0].key]:now}).length,0);
  assert.equal(C.dueReminders([{...e,start:65,end:95}],s,now).length,0);
  assert.equal(C.dueReminders([e],s,now+120000).length,0);
  assert.equal(C.dueReminders([e,g],{...s,includeGoogle:true},now).length,2);
});
test('overlap review finds connected groups, not adjacent blocks',()=>{
  const {C}=harness();const groups=C.collisionGroups([block('a',0,60),block('b',30,90),block('c',80,120),block('d',120,140),block('e',0,60,{date:'2026-06-16'})]);
  assert.equal(groups.length,1);assert.equal(groups[0].length,3);
});
test('multi-placement queue is private until Apply all, supports back and one-step Undo',()=>{
  const initial=[block('a',540,600),block('b',660,720),block('x',780,825),block('y',840,870)],h=appHarness({events:initial});
  const before=JSON.stringify(h.a.snapshot.events),pending=JSON.stringify(h.a.syncRef.current),history=h.a.histRef.current.past.length;
  assert.equal(h.a.queueMoves([{id:'x',date,start:550,end:595},{id:'y',date,start:670,end:700}]).ok,true);h.flush();
  assert.equal(JSON.stringify(h.a.snapshot.events),before);assert.equal(JSON.stringify(h.a.syncRef.current),pending);
  assert.equal(h.a.snapshot.preview.byDate[date].removed.has('y'),false,'later incoming block remains visible');
  pickSimple(h);assert.ok(h.a.snapshot.collision);pickSimple(h);assert.equal(h.a.snapshot.queueState.done,true);
  assert.equal(JSON.stringify(h.a.snapshot.events),before);assert.equal(h.a.histRef.current.past.length,history);
  h.a.backQueue();h.flush();assert.equal(h.a.snapshot.queueState.done,false);assert.ok(h.a.snapshot.collision);pickSimple(h);
  assert.equal(h.a.commitQueue(),true);h.flush();assert.equal(h.a.snapshot.queueState,null);assert.notEqual(JSON.stringify(h.a.snapshot.events),before);
  assert.equal(h.a.histRef.current.past.length,history+1);h.a.undo();h.flush();assert.equal(JSON.stringify(h.a.snapshot.events),before);
});
test('queue cancel and stale-board rejection never apply staged geometry',()=>{
  const h=appHarness({events:[block('x',780,840)]});const before=JSON.stringify(h.a.snapshot.events);
  h.a.queueMoves([{id:'x',date,start:500,end:560}]);h.flush();assert.equal(h.a.snapshot.queueState.done,true);h.a.closeResolver();h.flush();assert.equal(JSON.stringify(h.a.snapshot.events),before);
  h.a.queueMoves([{id:'x',date,start:500,end:560}]);h.flush();h.a.setEvents(es=>es.map(e=>({...e,title:'Changed elsewhere'})));h.flush();assert.equal(h.a.commitQueue(),false);h.flush();assert.equal(h.a.snapshot.events[0].start,780);assert.equal(h.a.snapshot.events[0].title,'Changed elsewhere');
});
test('recurring moves enter the same resolver queue without materializing duplicate events',()=>{
  const r=routine(),h=appHarness({events:[block('wall',660,720)],rules:[r]});const e=h.C.occurrence(r,date,0);
  h.a.openResolverFor({mode:'move',id:e.id,title:e.title},date,660,720);h.flush();assert.ok(h.a.snapshot.recurrenceMove);
  h.a.chooseRecurringMove({date,start:660,end:720},'one');h.flush();assert.ok(h.a.snapshot.collision);assert.equal(h.a.snapshot.rules[0].exceptions.length,0);
  const c=h.a.snapshot.collision,opt=c.res.options.find(o=>o.key==='down');assert.ok(opt);h.a.previewCollision(opt);h.flush();
  const pv=h.a.snapshot.preview;assert.ok(Object.values(pv.byDate).some(d=>d.pos[e.id]||d.phantoms.some(p=>p.id===e.id)));
  h.a.applyResolution(opt,c._d,c.iso);h.flush();assert.equal(h.a.snapshot.queueState.done,true);h.a.commitQueue();h.flush();
  assert.equal(h.a.snapshot.events.filter(e=>e.ruleId).length,0);assert.equal(h.a.snapshot.rules[0].exceptions.length,1);assert.equal(h.C.boardForDates(h.a.snapshot.events,h.a.snapshot.rules,[date]).filter(x=>x.id===e.id).length,1);
});
test('pinning an occurrence reserves direct movement without changing its entire routine',()=>{
  const h=appHarness({rules:[routine()]}),e=h.C.occurrence(h.a.snapshot.rules[0],date,0);h.a.togglePin(e.id);h.flush();
  assert.equal(h.C.findOccurrence(h.a.snapshot.rules,e.id).pinned,true);assert.equal(h.C.occurrence(h.a.snapshot.rules[0],'2026-06-16',0).pinned,false);
  h.a.openResolverFor({mode:'move',id:e.id},date,600,660);h.flush();h.a.chooseRecurringMove({date,start:600,end:660},'one');h.flush();assert.equal(h.a.snapshot.queueState,null);
});
test('local preferences round-trip, hiding does not release occupancy, and exit warnings are conditional',()=>{
  const h=appHarness({events:[block('a',540,600)]});h.a.setPreferences({hiddenCalendars:['chronoblocks'],notifications:{enabled:false,minutes:15,desktop:false,includeGoogle:false}});h.flush();
  assert.equal(h.a.snapshot.events.length,1);assert.equal(h.C.isFree(h.a.boardFor(date),date,550,580,null),false);
  const saved=JSON.parse(h.memory.get('chrono-state-v1'));assert.equal(saved.preferences.hiddenCalendars[0],'chronoblocks');
  let warned=false;for(const f of h.winListeners.beforeunload||[])f({preventDefault(){warned=true;}});assert.equal(warned,true);
  h.a.finishLocally();h.flush();warned=false;for(const f of h.winListeners.beforeunload||[])f({preventDefault(){warned=true;}});assert.equal(warned,false);
  h.a.setEvents(es=>es.map(e=>({...e,title:'new'})));h.flush();for(const f of h.winListeners.beforeunload||[])f({preventDefault(){warned=true;}});assert.equal(warned,true);
});
test('group arrow movement preserves all offsets and excludes old selected positions',()=>{
  const h=appHarness({events:[block('a',540,600),block('b',540,600,{date:'2026-06-16'})]});h.a.selRef.current=['a','b'];h.a.keyboardMove('a','ArrowRight');h.flush();
  assert.equal(h.a.snapshot.collision,null);assert.equal(h.a.snapshot.events.find(e=>e.id==='a').date,'2026-06-16');assert.equal(h.a.snapshot.events.find(e=>e.id==='b').date,'2026-06-17');
});
test('routine span removal reindexes remaining exceptions, and pins freeze geometry against base edits',()=>{
  const {C}=harness(),r=routine({segments:[{start:300,end:360},{start:540,end:600}],exceptions:[{date,segment:1,start:570,end:630}],futureMoves:[{from:date,segment:1,start:600,end:660,dayOffset:0}]});
  const removed=C.removeRoutineSpan(r,0);assert.equal(removed.exceptions[0].segment,0);assert.equal(removed.futureMoves[0].segment,0);assert.equal(C.occurrence(removed,date,0).start,570);
  const e=C.occurrence(r,date,1),pinned=C.setException([r],e,{pinned:true})[0];pinned.segments[1]={start:800,end:860};pinned.futureMoves=[];
  assert.equal(C.occurrence(pinned,date,1).start,570);assert.equal(C.occurrence(pinned,date,1).end,630);
});
test('renaming as part of a conflicting placement remains staged until accepted',()=>{
  const h=appHarness({events:[block('a',540,600),block('x',720,780)]});h.a.openResolverFor({mode:'move',id:'x',title:'New name',patch:{title:'New name',notes:'Draft notes'}},date,560,620);h.flush();
  assert.equal(h.a.snapshot.events.find(e=>e.id==='x').title,'x');const c=h.a.snapshot.collision,opt=c.res.options.find(o=>o.key==='down');assert.ok(opt);h.a.applyResolution(opt,c._d,c.iso);h.flush();assert.equal(h.a.snapshot.events.find(e=>e.id==='x').title,'New name');assert.equal(h.a.snapshot.events.find(e=>e.id==='x').notes,'Draft notes');
});
test('cross-day clear preview sends only stashed neighbors toward the tray, not the moving source',()=>{
  const h=appHarness({events:[block('a',540,600),block('x',540,600,{date:'2026-06-16'})]});h.a.openResolverFor({mode:'move',id:'x',title:'x'},date,540,600);h.flush();const c=h.a.snapshot.collision,opt=c.res.options.find(o=>o.kind==='stash');assert.ok(opt);h.a.previewCollision(opt);h.flush();
  const preview=h.a.snapshot.preview;assert.equal(preview.byDate[date].stashIds.has('a'),true);assert.equal(preview.byDate['2026-06-16'].removed.has('x'),true);assert.equal(preview.byDate['2026-06-16'].stashIds.has('x'),false);assert.ok(preview.byDate[date].phantoms.some(e=>e.id==='x'));
});
