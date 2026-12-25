const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness,block,state,date}=require('./helpers.cjs');
const plain=x=>JSON.parse(JSON.stringify(x));
function verify(C,base,opt,protectedIds=[]){
  const p=opt.plan;assert(p.valid);assert(C.validatePlan(base,p.result,p.incomingIds).valid);
  assert.equal(new Set(p.result.map(e=>e.id)).size,p.result.length);
  for(const id of p.incomingIds)assert(p.result.some(e=>e.id===id),'incoming remains visible');
  for(const e of base){const after=p.result.find(x=>x.id===e.id);
    if(protectedIds.includes(e.id)||!C.canMove(e)){assert(after);assert.equal(C.geometry(after),C.geometry(e));}
    if(!after)assert(p.stashIds.includes(e.id)&&C.canStash(e));
    if(after&&!p.incomingIds.includes(e.id)&&after.end-after.start!==e.end-e.start)
      assert(p.steps.some(s=>s.moverId===e.id&&s.choice==='shrink'),'duration change has an explicit shortening step');
  }
  const choices=Object.fromEntries(p.steps.map(s=>[s.key,s.choice]));
  const again=C.evaluatePlan(base,p.drops,opt,choices);assert(again.valid);assert.deepEqual(plain(again.result),plain(p.result));
  // Revisit every tier with the opposite decision. Invalid branches must remain non-committable.
  for(let i=0;i<p.steps.length;i++){
    const prefix=Object.fromEntries(p.steps.slice(0,i).map(s=>[s.key,s.choice])),s=p.steps[i];
    prefix[s.key]=s.choice==='push'?'shrink':'push';
    const alt=C.evaluatePlan(base,p.drops,opt,prefix);
    if(alt.valid){assert(C.validatePlan(base,alt.result,alt.incomingIds).valid);assert(alt.result.some(e=>e.id===p.incomingIds[0]));}
    else assert(alt.errors.length||alt.collisions.size);
  }
}
test('2400 dense mixed-wall schedules: precision, subset stash, cross-day drops and backtracking',()=>{
  const {C}=harness();let seed=39487,plans=0;const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
  for(let run=0;run<2400;run++){
    const base=[];let at=rand(5)*15;
    for(let i=0;i<36;i++){
      at+=rand(3)*5;const end=at+15+rand(9)*5;if(end>1440)break;
      const flags=[{}, {}, {}, {pinned:true},{locked:true},{readOnly:true},{recurring:true,locked:true},{gcal:true}];
      base.push(block('n'+i,at,end,flags[rand(flags.length)]));at=end;
    }
    const target=rand(1440),dur=15+rand(31)*15,config={cut:rand(base.length+1),protectedIds:[],stashIds:[]};
    for(const b of base)if(rand(19)===0)config.protectedIds.push(b.id);else if(C.canStash(b)&&rand(13)===0)config.stashIds.push(b.id);
    const move=run%3===0;if(move)base.push(block('incoming',800,800+dur,{date:'2026-06-16'}));
    const before=JSON.stringify(base),cfg=JSON.stringify(config),res=C.resolveDrop(base,date,target,dur,move?'incoming':null,config);
    for(const opt of res.options||[]){verify(C,base,opt,config.protectedIds);plans++;}
    assert.equal(JSON.stringify(base),before);assert.equal(JSON.stringify(config),cfg);
  }
  assert(plans>300);console.log(`Stress: ${plans} valid plans plus alternative tier branches across 2400 dense schedules`);
});
test('48-block cascade is deterministic, bounded and preserves mass until an explicit shortening',()=>{
  const {C}=harness(),base=Array.from({length:48},(_,i)=>block('chain'+i,300+i*15,315+i*15));
  const drop=block('incoming',300,315),action={pushes:[{moverId:'chain0',dir:'down',boundary:315}]};
  const plan=C.evaluatePlan(base,[drop],action);assert(plan.valid);assert(plan.steps.length>30);
  verify(C,base,{...action,plan});assert.equal(plan.result.reduce((sum,e)=>sum+e.end-e.start,0),735);
  const wall=block('wall',1020,1440,{pinned:true}),blocked=C.evaluatePlan([...base,wall],[drop],action);
  if(blocked.valid)assert(blocked.steps.some(s=>s.choice==='shrink'));else assert(blocked.errors.length);
});
test('multi-day selected groups exclude old slots and preserve offsets in every accepted plan',()=>{
  const {C}=harness();for(let offset=-1;offset<=1;offset+=2)for(let size=2;size<=7;size++){
    const selected=Array.from({length:size},(_,i)=>block('move'+i,540+i*5,570+i*5,{date:C.addDays(date,i)}));
    const others=Array.from({length:size+2},(_,i)=>block('neighbor'+i,600,645,{date:C.addDays(date,i-1),pinned:i%3===0}));
    const base=[...selected,...others],drops=selected.map(e=>({...e,date:C.addDays(e.date,offset),start:e.start+45,end:e.end+45}));
    for(const opt of C.resolveGroup(base,drops).options){verify(C,base,opt);for(const d of drops)assert.equal(C.geometry(opt.plan.result.find(e=>e.id===d.id)),C.geometry(d));}
  }
});
test('legacy v1-v4 files and missing references stabilize over 25 save/open cycles',()=>{
  const {C}=harness();for(const version of [1,2,3,4]){
    let s=C.parseImport(JSON.stringify({app:'chronoblocks',version,state:state([block('x',60,75,{typeId:'missing',pinned:true})],{tray:[{id:'t',title:'Saved',duration:17,typeId:'missing',sectionId:'deleted'}]})}));
    assert.equal(s.types.filter(t=>t.id==='missing').length,1);assert.equal(s.tray[0].sectionId,null);
    const expected=plain(s);for(let i=0;i<25;i++)s=C.parseImport(C.exportState(s));assert.deepEqual(plain(s),expected);
  }
});
test('failed storage writes and interrupted migration preserve recoverable data',()=>{
  for(const failAt of [1,2,3]){
    const {C,stored,sandbox}=harness(),old=JSON.stringify({...state([block('old',60,90)]),schemaVersion:1});
    stored.set('chrono-state-v1',old);C.load();let calls=0;const original=sandbox.localStorage.setItem;
    sandbox.localStorage.setItem=(k,v)=>{if(++calls===failAt)throw Error('Simulated interrupted write');original(k,v);};
    const saved=C.save(state([block('new',90,120)]));
    if(!saved.ok)assert.equal(stored.get('chrono-state-v1'),old);
    sandbox.localStorage.setItem=original;const loaded=C.load();assert.equal(loaded.events[0].id,saved.ok?'new':'old');
    assert(C.save(state([block('retry',120,150)])).ok);assert.equal(C.load().events[0].id,'retry');
  }
});
test('damaged IDs, recurrence references and oversized files fail without modifying storage',()=>{
  const {C,stored}=harness();C.load();assert(C.save(state([block('keep',60,90)])).ok);const before=JSON.stringify([...stored]);
  const bad=[state([block('__proto__',60,90)]),state([block('x',60,90,{recurrence:{seriesId:'s',originalDate:'2026-02-30'}})]),state([],{rules:[{id:'r',title:'r',typeId:'work',segments:[{start:60,end:90}],exceptions:[{date,segment:8,pinned:true}]}]})];
  for(const s of bad)assert.throws(()=>C.parseImport(JSON.stringify(s)));assert.throws(()=>C.parseImport(' '.repeat(20*1024*1024+1)),/too large/);
  assert.equal(JSON.stringify([...stored]),before);
});
