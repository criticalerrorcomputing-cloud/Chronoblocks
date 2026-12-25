const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness,block,state}=require('./helpers.cjs');
test('custom routines cannot execute JavaScript; safe predicates still work',()=>{
 const {C,sandbox}=harness();for(const text of ['return fetch("https://example.com");','localStorage.clear(); return true','while(true){}','return globalThis','return iso.constructor','return (()=>true)()']){assert(C.ruleCodeError(text));assert.equal(C.ruleMatches({code:text},{dowIdx:1}),false);}
 assert.equal(C.ruleCodeError('return dow < 5; // weekdays'),'');assert(C.expression('dow < 5 && (dom % 2 == 0)')({dow:1,dom:2}));assert(C.expression('iso === "2026-06-15"')({iso:'2026-06-15'}));assert.equal(sandbox.pwned,undefined);
});
test('files round-trip pins and unsynced Google recovery without linking writes',()=>{
 const {C}=harness();const g=block('g',600,660,{gcal:true,gid:'remote',etag:'v1',gBase:{date:'2026-06-15',start:500,end:560,title:'g',notes:''}});
 const text=C.exportState(state([block('pin',400,450,{pinned:true}),g]));const opened=C.parseImport(text);
 assert(opened.events.find(e=>e.id==='pin').pinned);const recovered=opened.events.find(e=>e.id==='g');assert(recovered.recovery);assert.equal(recovered.start,600);assert(!recovered.gcal&&!recovered.gid);
});
test('malformed/future/versioned files fail atomically',()=>{
 const {C}=harness();for(const raw of [{app:'other',version:2,state:state()}, {app:'chronoblocks',version:99,state:state()},state([null]),state([block('x',60,30)]),state([block('x',60,90),block('x',100,120)]),state([],{types:[]}),state([block('x',60,90,{date:'2026-02-30'})])])assert.throws(()=>C.parseImport(JSON.stringify(raw)));
});
test('corrupt storage and multi-tab conflicts never overwrite silently',()=>{
 const {C,stored}=harness();stored.set('chrono-state-v1','{broken');C.load();assert(!C.save(state()).ok);assert.equal(stored.get('chrono-state-v1'),'{broken');
 assert(C.save(state(),true).ok);assert.equal(stored.get('chrono-unreadable-recovery'),'{broken');
 stored.set('chrono-state-v1',JSON.stringify(state([block('other',100,160)])));assert(!C.save(state()).ok);assert(stored.get('chrono-state-v1').includes('other'));
});
test('removed default types stay removed and quota errors are surfaced',()=>{
 const {C,sandbox}=harness();C.load();assert(C.save(state()).ok);assert.equal(C.load().types.length,1);sandbox.localStorage.setItem=()=>{throw Error('Quota exceeded');};assert.match(C.save(state([block('a',0,15)])).error,/Quota/);
});
