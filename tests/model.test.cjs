const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness,block,state,date}=require('./helpers.cjs');
const {appHarness}=require('./app-harness.cjs');
const linked=(C,id='g',extra={})=>{const e=block(id,540,600,{gcal:true,gid:id,gcalId:'primary',etag:'v1',...extra});return {...e,gBase:C.googleBaseline(e)};};

test('refresh rebases Undo and Redo, persists history and writes the registry once',async()=>{
  const h=appHarness({events:[block('a',500,550)]}),day=h.a.snapshot.days[0].iso;
  h.a.setEvents(es=>es.map(e=>({...e,title:'edited'})));h.flush();
  const blocks=Array.from({length:100},(_,i)=>linked(h.C,'google'+i,{date:day}));
  let writes=0;const write=h.storage.setItem;
  h.storage.setItem=(k,v)=>{if(k==='cb-google-identities-v2')writes++;write(k,v);};
  h.window.GCAL={listRange:async()=>({blocks,skipped:[]})};
  await h.a.refreshGcal();h.flush();assert.equal(writes,1);
  assert.equal(JSON.parse(h.memory.get('cb-undo-v1')).at(-1).events.length,101);
  h.a.undo();h.flush();assert.equal(h.a.snapshot.events.length,101);
  assert.equal(h.a.snapshot.events[0].title,'a');
  assert(!h.a.syncRef.current.pending.some(p=>p.kind==='delete'));
  blocks[0]={...blocks[0],title:'rescheduled'};blocks.pop();
  await h.a.refreshGcal();h.flush();h.a.redo();h.flush();
  assert.equal(h.a.snapshot.events.length,100);
  assert.equal(h.a.snapshot.events[0].title,'edited');
  assert.equal(h.a.snapshot.events[1].title,'rescheduled');
  assert.equal(h.a.syncRef.current.pending.length,1);
});

test('Undo Open restores board settings across reload and Redo stays isolated',()=>{
  const h=appHarness({events:[block('old',20,40)],preferences:{horizonDays:180},weekOffset:1});
  h.a.replaceBoard(h.C.validateState(state([block('other',50,60)],{weekOffset:4,preferences:{horizonDays:30},sync:{authority:'google'}})));h.flush();
  const r=appHarness(JSON.parse(h.memory.get('chrono-state-v1')),Object.fromEntries(h.memory));
  r.a.undo();r.flush();assert.equal(r.a.snapshot.weekOffset,1);assert.equal(r.a.snapshot.preferences.horizonDays,180);
  assert.equal(r.a.syncRef.current.authority,'chronoblocks');
  r.a.redo();r.flush();assert.equal(r.a.snapshot.weekOffset,4);assert.equal(r.a.snapshot.preferences.horizonDays,30);
  assert.equal(r.a.syncRef.current.authority,'google');
});

test('retry after lost create and reload keeps edits pending and detects competing changes',async()=>{
  for(const competing of [false,true]){
    let remote,patches=0;
    const {G}=harness({google:{accounts:{oauth2:{initTokenClient:opts=>({requestAccessToken:()=>opts.callback({access_token:'stub',expires_in:3600})})}}},fetch:async(url,opts)=>{
      if(opts.method==='POST'){
        const payload=JSON.parse(opts.body);
        if(remote){assert.equal(payload.id,remote.id);return {ok:false,status:409};}
        remote={...payload,etag:'v1'};throw Error('lost reply');
      }
      if(opts.method==='PATCH'){patches++;remote={...remote,...JSON.parse(opts.body),etag:'v2'};}
      return {ok:true,status:200,json:async()=>remote};
    }});
    await G.connect();
    const h=appHarness({events:[block('a',540,600)]});h.window.GCAL=G;
    await h.a.syncGcal();h.flush();
    h.a.setEvents(es=>es.map(e=>({...e,title:'local edit'})));h.flush();
    if(competing)remote.summary='remote edit';
    const r=appHarness(JSON.parse(h.memory.get('chrono-state-v1')));r.window.GCAL=G;
    await r.a.syncGcal();r.flush();
    assert.equal(r.a.syncRef.current.pending[0].kind,'update');
    assert.equal(r.a.snapshot.events[0].gBase.title,'a');
    assert.equal(!!r.a.snapshot.events[0].gRemote,competing);
    await r.a.syncGcal();r.flush();assert.equal(patches,competing?0:1);
    assert.equal(remote.summary,competing?'remote edit':'local edit');
  }
});

test('sample events remain local after backup and restore',async()=>{
  const {C}=harness(),s=C.parseImport(C.exportState(C.resetSeed()));
  assert(s.events.length);assert.equal(s.sync.pending.length,0);
  const h=appHarness(s);let sent=0;
  h.window.GCAL={connected:()=>true,insertEvent:async()=>{sent++;}};
  await h.a.syncGcal();assert.equal(sent,0);
});

test('legacy sample detection requires the original complete week and excludes personal blocks',()=>{
  const {C}=harness();
  const events=C.seedEvents().map(e=>({...e,date:C.addDays(e.date,-21)}));
  const result=C.validateState({events:[...events,block('mine',700,710)]});
  assert.equal(result.sync.pending.length,1);assert.equal(result.sync.pending[0].eventId,'mine');
  events[0].notes='personal edit';
  assert.equal(C.validateState({events}).sync.pending.length,events.length);
});

test('legacy migration preserves identities, adds metadata, and coalesces edits',()=>{
  const {C}=harness(),old=state([block('local',540,600)]),migrated=C.validateState(old);
  assert.equal(migrated.events[0].id,'local');assert.equal(migrated.events[0].calendarId,'chronoblocks');assert(migrated.events[0].tz);
  assert.equal(migrated.sync.authority,'chronoblocks');assert.equal(migrated.sync.pending[0].kind,'create');
  const edited={...migrated.events[0],start:600,end:660};let sync=C.reconcilePending(migrated.sync,[edited],migrated.events);
  sync=C.reconcilePending(sync,[{...edited,title:'Updated'}],[edited]);
  assert.equal(sync.pending.length,1);assert.equal(sync.pending[0].id,migrated.sync.pending[0].id);assert.equal(sync.pending[0].event.title,'Updated');
  assert.equal(C.reconcilePending(sync,[],[edited]).pending.length,0,'an unsent create followed by removal requires no Google delete');
});

test('linked deletion and stash survive reload, while Undo removes the tombstone',()=>{
  const {C}=harness(),e=linked(C);let sync=C.reconcilePending(C.emptySyncState(),[],[e],{stashIds:[e.id]});
  assert.equal(sync.pending[0].kind,'stash');assert.equal(sync.pending[0].event.gid,'g');
  C.load();assert(C.save(state([],{sync})).ok);sync=C.load().sync;assert.equal(sync.pending[0].kind,'stash');
  assert.equal(C.reconcilePending(sync,[e]).pending.length,0);
  assert.equal(C.reconcilePending(sync,[],[e]).pending[0].kind,'delete');
});

test('remote refresh is not a local delete and cannot resurrect a pending removal',()=>{
  const {C}=harness(),e=linked(C);
  assert.equal(C.reconcilePending(C.emptySyncState(),[],[e],{origin:'remote'}).pending.length,0);
  const sync=C.reconcilePending(C.emptySyncState(),[],[e]);
  assert.equal(C.mergeGoogle([],[e],date,date,sync.pending).length,0);
});

test('acknowledging an old send cannot discard a newer edit',()=>{
  const {C}=harness(),e=linked(C);const sync=C.reconcilePending(null,[{...e,start:600,end:660}]),sent=sync.pending[0];
  const newer=C.reconcilePending(sync,[{...e,start:700,end:760}]);assert.equal(C.acknowledgePending(newer,sent).pending.length,1);
  assert.equal(C.acknowledgePending(sync,sent).pending.length,0);
  assert.equal(C.reconcilePending(newer,[e]).pending.length,0,'returning to the acknowledged baseline cancels an update');
});

test('calendar-scoped identities prevent collisions and cross-calendar deletion',()=>{
  const {C}=harness();const a=linked(C,'same',{gcalId:'primary'}),b=linked(C,'same',{gcalId:'work'});
  assert.notEqual(C.remoteKey(a),C.remoteKey(b));const merged=C.mergeGoogle([a],[b],date,date,[],'work');
  assert.equal(merged.length,2);assert.equal(new Set(merged.map(e=>e.id)).size,2);
  const twice=C.mergeGoogle(merged,[b],date,date,[],'work');assert.equal(twice.length,2);assert.equal(twice.find(e=>e.gcalId==='work').id,merged.find(e=>e.gcalId==='work').id);
  assert.equal(C.mergeGoogle(twice,[],date,date,[],'primary')[0].gcalId,'work');
});

test('backup keeps removal intent as inert recovery, not an executable Google deletion',()=>{
  const {C}=harness(),e=linked(C),sync=C.reconcilePending(null,[],[e]);sync.authority='google';
  const text=C.exportState(state([],{sync})),opened=C.parseImport(text);
  assert.equal(opened.sync.authority,'google');assert.equal(opened.sync.pending.length,0);assert.equal(opened.sync.recovery[0].kind,'delete');
  const twice=C.parseImport(C.exportState(opened));assert.equal(twice.sync.recovery.length,1);
});

test('bad pending identities, versions, timezones, and recurrence references fail validation',()=>{
  const {C}=harness(),e=linked(C),sync=C.reconcilePending(null,[],[e]);
  assert.throws(()=>C.validateState(state([],{sync:{...sync,authority:'anything'}})));
  assert.throws(()=>C.validateState(state([],{sync:{...sync,pending:[sync.pending[0],sync.pending[0]]}})));
  assert.throws(()=>C.validateState(state([],{sync:{...sync,pending:[{...sync.pending[0],eventId:'different'}]}})));
  assert.throws(()=>C.validateState(state([block('a',540,600,{tz:'not/a-zone'})])));
  assert.throws(()=>C.validateState(state([block('a',540,600,{recurrence:{seriesId:'s',originalDate:'2026-02-30'}})])));
  assert.throws(()=>C.validateState({...state(),schemaVersion:5}));
  const file=JSON.parse(C.exportState(state([],{sync})));file.recovery.pendingChanges.push(file.recovery.pendingChanges[0]);
  assert.throws(()=>C.parseImport(JSON.stringify(file)),'duplicate recovery operations must be rejected before combining sources');
});

test('recurrence identity survives save independently of pins and placement',()=>{
  const {C}=harness(),e=linked(C,'instance',{pinned:true,tz:'America/Chicago',recurrence:{seriesId:'series',originalDateTime:'2026-06-15T09:00:00-05:00'}});
  C.load();assert(C.save(state([e])).ok);const restored=C.load().events[0];assert(restored.pinned);assert.equal(restored.recurrence.seriesId,'series');assert.equal(restored.tz,'America/Chicago');
});

test('resolver previews never change the durable queue or start Google writes',()=>{
  const h=appHarness({events:[block('a',540,600),block('b',630,690)],tray:[{id:'t',title:'incoming',duration:90,typeId:'work'}]});
  let writes=0;h.window.GCAL={insertEvent(){writes++;},patchEvent(){writes++;}};
  const before=JSON.stringify(h.a.syncRef.current);h.a.openResolverFor({mode:'tray',trayItem:h.a.snapshot.tray[0]},date,570,660);h.flush();
  for(const opt of h.a.snapshot.collision.res.options){h.a.previewCollision(opt);h.flush();assert.equal(JSON.stringify(h.a.syncRef.current),before);}
  h.a.clearPreview();h.flush();assert.equal(writes,0);assert.equal(JSON.parse(h.memory.get('chrono-state-v1')).sync.pending.length,2);
});

test('authority preference persists without moving events or sending updates',()=>{
  const h=appHarness({events:[block('a',540,600)]});const before=JSON.stringify(h.a.snapshot.events);
  h.a.setSyncAuthority('google');h.flush();assert.equal(h.a.syncRef.current.authority,'google');
  assert.equal(JSON.parse(h.memory.get('chrono-state-v1')).sync.authority,'google');assert.equal(JSON.stringify(h.a.snapshot.events),before);
  h.a.setSyncAuthority('invalid');h.flush();assert.equal(h.a.syncRef.current.authority,'google');
});

test('successful sync retires queued creates; edits made during a send stay pending',async()=>{
  const h=appHarness({events:[block('a',540,600)]});let done;
  h.window.GCAL={connected:()=>true,insertEvent:()=>new Promise(r=>done=r)};
  const task=h.a.syncGcal();await Promise.resolve();h.a.setEvents(es=>es.map(e=>({...e,start:600,end:660})));h.flush();
  done({id:'remote',etag:'v1'});await task;h.flush();
  assert.equal(h.a.syncRef.current.pending.length,1);assert.equal(h.a.syncRef.current.pending[0].kind,'update');assert.equal(h.a.syncRef.current.pending[0].event.start,600);
  h.window.GCAL.patchEvent=async()=>({etag:'v2'});await h.a.syncGcal();h.flush();assert.equal(h.a.syncRef.current.pending.length,0);
});

test('undo after syncing a newly created event preserves a durable pending deletion',async()=>{
  const h=appHarness();h.window.GCAL={connected:()=>true,insertEvent:async()=>({id:'remote',etag:'v1'})};
  h.a.setEvents([block('a',540,600)]);h.flush();await h.a.syncGcal();h.flush();h.a.undo();h.flush();
  assert.equal(h.a.snapshot.events.length,0);assert.equal(h.a.syncRef.current.pending[0].kind,'delete');
  assert.equal(JSON.parse(h.memory.get('chrono-state-v1')).sync.pending[0].event.gid,'remote');
  h.a.redo();h.flush();assert.equal(h.a.syncRef.current.pending.length,0);
});

test('workspace replacement clears old pending work and Undo restores removal intent',()=>{
  const {C}=harness(),e=linked(C),sync=C.reconcilePending(null,[],[e]);
  const h=appHarness({sync});h.a.replaceBoard(state([block('replacement',700,760)]));h.flush();
  assert(!h.a.syncRef.current.pending.some(p=>p.kind==='delete'));h.a.undo();h.flush();
  assert.equal(h.a.snapshot.events.length,0);assert.equal(h.a.syncRef.current.pending[0].kind,'delete');
});

test('storage failure prevents Google writes rather than sending an unrecorded batch',async()=>{
  const h=appHarness({events:[block('a',540,600)]});let writes=0;
  h.window.GCAL={connected:()=>true,insertEvent:async()=>{writes++;return {id:'remote',etag:'v1'};}};
  h.storage.setItem=()=>{throw Error('Quota exceeded');};await h.a.syncGcal();h.flush();
  assert.equal(writes,0);assert.equal(h.a.syncRef.current.pending.length,1);
});

test('partial sync retires only successful operations and retries reuse insertion identity',async()=>{
  const h=appHarness({events:[block('a',540,600),block('b',660,720)]});const ids=[];
  h.window.GCAL={connected:()=>true,insertEvent:async e=>{ids.push(e.gInsertId);if(e.id==='b')throw Error('Network unavailable');return {id:'remote-a',etag:'v1'};}};
  await h.a.syncGcal();h.flush();assert.equal(h.a.syncRef.current.pending.length,1);assert.equal(h.a.syncRef.current.pending[0].eventId,'b');
  const firstId=h.a.syncRef.current.pending[0].event.gInsertId;
  h.window.GCAL.insertEvent=async e=>{assert.equal(e.gInsertId,firstId);return {id:'remote-b',etag:'v1'};};
  await h.a.syncGcal();h.flush();assert.equal(h.a.syncRef.current.pending.length,0);
});
