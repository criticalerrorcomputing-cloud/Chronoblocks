const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness,block,date}=require('./helpers.cjs');
test('pins block every geometry mutation and eviction, but not details',()=>{
 const {C}=harness(),p=block('pin',500,560,{pinned:true}),base=[p];
 assert(!C.evaluatePlan(base,[{...p,start:600,end:660}],{}).valid);
 assert(!C.evaluatePlan(base,[],{stashIds:['pin']}).valid);
 assert(!C.evaluatePlan(base,[block('x',520,580)],{pushes:[{moverId:'pin',dir:'down',boundary:580}]}).valid);
 assert(C.evaluatePlan(base,[{...p,title:'new title'}],{}).valid);
 for(const opt of C.resolveDrop(base,date,520,60).options)assert.equal(C.geometry(opt.plan.result.find(e=>e.id==='pin')),C.geometry(p));
 assert(C.evaluatePlan([{...p,pinned:false}],[{...p,pinned:false,start:600,end:660}],{}).valid);
});
test('Google/recurring/read-only blocks cannot be cleared, solo Google can scootch',()=>{
 const {C}=harness();for(const extra of [{gcal:true},{recurring:true,locked:true},{readOnly:true}]){
  const e=block('g',500,560,extra);assert(!C.evaluatePlan([e],[],{stashIds:['g']}).valid);
  assert(!C.resolveDrop([e],date,520,60).options.some(o=>o.kind==='stash'));
 }
 assert(C.evaluatePlan([block('g',500,560,{gcal:true})],[block('x',500,560)],{pushes:[{moverId:'g',dir:'down',boundary:560}]}).valid);
});
test('cross-day incoming and source-day walls participate in the same plan',()=>{
 const {C}=harness(),source='2026-06-14',a=block('a',500,560),b=block('b',580,640),x=block('x',500,590,{date:source});
 const wall=block('wall',565,600,{date:source,recurring:true,locked:true});
 const result=C.resolveDrop([a,b,x,wall],date,540,90,'x');
 assert(result.options.length);for(const o of result.options){const drop=o.plan.result.find(e=>e.id==='x');assert.equal(drop.date,date);assert.equal(o.plan.incomingIds[0],'x');assert(C.validatePlan(o.plan.base,o.plan.result,['x']).valid);}
 const swapped=C.evaluatePlan([a,x,wall],[{...x,start:500,end:590,date}],{mut:[{id:'a',date:source,start:550,end:610}]});assert(!swapped.valid);
});
test('existing unrelated overlaps do not invalidate a new clear placement',()=>{
 const {C}=harness(),base=[block('a',100,200),block('b',150,230),block('c',600,630)];
 const p=C.evaluatePlan(base,[block('x',600,660)],{kind:'stash',stashIds:['c']});assert(p.valid);assert.equal(p.result.find(e=>e.id==='a').start,100);assert(!p.result.some(e=>e.id==='c'));
});
test('multi-block options include directional packing, clear, and precision',()=>{
 const {C}=harness(),board=[block('a',500,530),block('b',540,570),block('c',580,610),block('d',620,650)];
 const res=C.resolveDrop(board,date,510,150);
 for(const key of ['up','down','both','clear'])assert(res.options.some(o=>o.key===key),key);
 const subset=C.resolveDrop(board,date,510,150,null,{stashIds:['b'],cut:1});
 assert(subset.options.some(o=>o.plan.stashIds.includes('b')&&o.kind==='scootch'));
 const protectedPlan=C.resolveDrop(board,date,510,150,null,{protectedIds:['b']});for(const opt of protectedPlan.options){assert(!opt.plan.stashIds.includes('b'));assert.equal(C.geometry(opt.plan.result.find(e=>e.id==='b')),C.geometry(board[1]));}
});
test('single and group resolvers never offer Jump or Park',()=>{
 const {C}=harness(),next='2026-06-16',board=[block('a',540,600),block('b',630,690),block('x',800,890),block('c',540,600,{date:next}),block('y',800,890,{date:next})];
 const results=[C.resolveDrop(board,date,555,90,'x'),C.resolveGroup(board,[{...board[2],start:555,end:645},{...board[4],start:555,end:645}])];
 for(const res of results){assert(res.options.length);for(const opt of res.options){assert(!['jump','park'].includes(opt.kind));assert(!['jump','park'].includes(opt.key));assert(opt.plan.valid);}}
});
test('retired resolver actions cannot be accepted as plain placements',()=>{
 const {C}=harness(),base=[block('a',540,600)],drops=[block('x',800,860)],before=JSON.stringify(base);
 for(const kind of ['jump','park']){const p=C.evaluatePlan(base,drops,{kind});assert.equal(p.valid,false);assert(p.errors.some(e=>e.includes('no longer available')));}
 assert.equal(JSON.stringify(base),before);
});
test('cascade plans expose every decision and preserve incoming block',()=>{
 const {C}=harness(),base=[block('a',540,600),block('b',480,540),block('c',420,480)];
 const action={pushes:[{moverId:'a',dir:'up',boundary:555}]};const drops=[block('x',555,615)];
 const p=C.evaluatePlan(base,drops,action);assert(p.valid);assert(p.steps.length>=2);assert(p.result.some(e=>e.id==='x'));
 const choices=Object.fromEntries(p.steps.map(s=>[s.key,s.choice]));const confirmed=C.evaluatePlan(base,drops,action,choices);
 assert.equal(JSON.stringify(confirmed.result),JSON.stringify(p.result));
});
test('group plans preserve offsets, exclude all old selected slots, and keep pins',()=>{
 const {C}=harness(),a=block('a',480,540),b=block('b',480,540,{date:'2026-06-16'}),wall=block('pin',600,660,{date:'2026-06-17',pinned:true});
 const drops=[{...a,date:'2026-06-16'},{...b,date:'2026-06-17'}];assert(C.evaluatePlan([a,b,wall],drops,{}).valid);
 const conflicting=drops.map(d=>({...d,start:600,end:660}));for(const o of C.resolveGroup([a,b,wall],conflicting).options){assert.equal(o.plan.result.find(e=>e.id==='pin').start,600);assert.equal(o.drops[0].start,o.drops[1].start);}
});
test('raw-minute durations and off-screen routine walls remain exact',()=>{
 const {C}=harness(),date2='2038-02-02',a=block('g',502,519,{gcal:true}),x=block('x',901,923,{date:date2});
 const board=C.boardForDates([a,x],[{id:'sleep',title:'Sleep',enabled:true,freq:'daily',segments:[{start:0,end:400}]}],[date,date2]);
 for(const opt of C.resolveDrop(board,date,505,22,'x').options){assert(opt.plan.valid);const moved=opt.plan.result.find(e=>e.id==='g');assert.equal(moved.end-moved.start,17);assert(opt.plan.result.find(e=>e.id==='x').date===date);}
 const early=C.evaluatePlan(board,[{...x,date,start:0,end:22}],{});assert(!early.valid);
});
test('seeded adversarial schedules: every offered preview equals fully confirmed plan',()=>{
 const {C}=harness();let seed=92,count=0;const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
 for(let run=0;run<600;run++){
  const board=[];let at=60;for(let i=0;i<10;i++){at+=rand(4)*15;const end=at+(rand(5)+1)*15;if(end>=1440)break;board.push(block('e'+i,at,end,{pinned:rand(9)===0}));at=end;}
  const target=rand(70)*15,dur=(rand(15)+1)*15;const res=C.resolveDrop(board,date,target,dur);
  for(const opt of res.options||[]){count++;assert(opt.plan.valid);const choices=Object.fromEntries(opt.plan.steps.map(s=>[s.key,s.choice]));const commit=C.evaluatePlan(board,opt.plan.drops,opt,choices);assert(commit.valid);assert.equal(JSON.stringify(commit.result),JSON.stringify(opt.plan.result));for(const pin of board.filter(e=>e.pinned))assert.equal(C.geometry(commit.result.find(e=>e.id===pin.id)),C.geometry(pin));}
 }
 assert(count>500);console.log('Checked '+count+' offered plans across 600 adversarial schedules');
});
