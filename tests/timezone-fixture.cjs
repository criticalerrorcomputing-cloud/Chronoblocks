const assert=require('node:assert/strict'),{harness,block,state}=require('./helpers.cjs');
const {C,G}=harness();
const dates=['2026-03-08','2026-03-29','2026-04-05','2026-10-04','2026-10-25','2026-11-01','2026-12-31','2028-02-29'];
for(const date of dates){
  assert.equal(C.isoOf(C.dateFromIso(date)),date);assert.equal(C.dayDiff(C.addDays(date,1),date),1);
  const day=C.dateFromIso(date),week=C.weekDates(C.mondayOf(day));assert.equal(new Set(week.map(d=>d.iso)).size,7);
  const rule={id:'r',title:'Daily',typeId:'work',freq:'daily',enabled:true,segments:[{start:540,end:600}]};
  const es=C.boardForDates([], [rule], C.dateRange(date,4));assert.equal(es.length,4);assert(es.every(e=>e.start===540&&e.end===600));
  const midnight=block('midnight',1380,1440,{date}),body=G.mapToGoogle(midnight),round=G.mapToBlock({id:'midnight',...body}).block;
  assert(round);assert.equal(round.date,date);assert.equal(round.start,1380);assert.equal(round.end,1440);assert.equal(body.end.dateTime.slice(0,10),C.addDays(date,1));
  const e=block('reminder',540,600,{date}),now=C.dateFromIso(date);now.setHours(8,50,10,0);assert.equal(C.dueReminders([e],{enabled:true,minutes:10},+now).length,1);
  const moved=C.prepareRecurringMove([], [rule],es[0],{date:C.addDays(date,1),start:600,end:660},'one');
  const restored=C.parseImport(C.exportState(state([],{rules:moved.rules})));assert.equal(C.findOccurrence(restored.rules,es[0].id).date,C.addDays(date,1));
}
const gaps={'America/Chicago':['2026-03-08',150],'America/New_York':['2026-03-08',150],'Europe/Berlin':['2026-03-29',150],'Australia/Lord_Howe':['2026-10-04',135]};
const spring=gaps[process.env.TZ];
if(spring){
  // Nonexistent local times must not silently become a different time on export.
  assert.throws(()=>G.mapToGoogle(block('gap',spring[1],spring[1]+60,{date:spring[0]})),/exist|daylight|clock/i);
}
const folds={'America/Chicago':['2026-11-01',90],'America/New_York':['2026-11-01',90],'Europe/Berlin':['2026-10-25',150],'Australia/Lord_Howe':['2026-04-05',105]};
const fall=folds[process.env.TZ];
if(fall)assert.throws(()=>G.mapToGoogle(block('fold',fall[1],fall[1]+15,{date:fall[0]})),/twice|ambiguous/i);
if(process.env.TZ==='America/Chicago'){
  const remote={id:'second-hour',start:{dateTime:'2026-11-01T01:30:00-06:00'},end:{dateTime:'2026-11-01T01:45:00-06:00'}};
  assert.throws(()=>G.mapToGoogle(G.mapToBlock(remote).block),/twice|ambiguous/i,'do not re-export the second 1:30 as the first 1:30');
}
console.log(process.env.TZ+': wall-clock recurrence, reminders, midnight and date-boundary round trips passed');
