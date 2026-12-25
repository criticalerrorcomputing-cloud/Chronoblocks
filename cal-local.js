/* Local-only scheduling, recurrence, search, and reminder calculations. */
(function () {
  const C=window.CHRONO;
  const addDays=(iso,n)=>{const d=C.dateFromIso(iso);d.setDate(d.getDate()+n);return C.isoOf(d);};
  const dayDiff=(a,b)=>Math.round((Date.UTC(...a.split('-').map((v,i)=>i===1?+v-1:+v))-Date.UTC(...b.split('-').map((v,i)=>i===1?+v-1:+v)))/86400000);
  const day=iso=>{const date=C.dateFromIso(iso);return {iso,date,dowIdx:(date.getDay()+6)%7,dom:date.getDate(),monthIdx:date.getMonth()};};
  const dateRange=(from,count)=>Array.from({length:count},(_,i)=>addDays(from,i));
  const calendarBlockHeight=(start,end,pxPerMin)=>{const slot=(end-start)*pxPerMin;return slot>20?slot-3:slot;};
  function trayPreviewLayout({duration,pxPerMin,card,tray,grid,columnWidth,viewportHeight}) {
    if(!Number.isFinite(duration)||duration<=0||duration>1440||!Number.isFinite(pxPerMin)||pxPerMin<=0||!card||!tray||!grid||!Number.isFinite(columnWidth)||columnWidth<=10)return null;
    if(![card.top,card.height,tray.left,grid.top,grid.bottom,grid.left,viewportHeight].every(Number.isFinite))return null;
    const height=calendarBlockHeight(0,duration,pxPerMin),width=columnWidth-10;
    const lo=Math.max(32,grid.top+28),hi=Math.min(viewportHeight-12,grid.bottom-12),available=hi-lo;
    const left=tray.left-width-14;
    if(available<=0||left<grid.left+8)return null;
    const visibleHeight=Math.min(height,available),top=C.clamp(card.top+card.height/2-visibleHeight/2,lo,hi-visibleHeight);
    return {left,top,width,height,visibleHeight,clipped:height>visibleHeight};
  }
  function occurrence(rule,iso,segment) {
    if(!C.ruleMatches(rule,day(iso)))return null;
    const sg=rule.segments?.[segment];if(!sg)return null;
    const change=(rule.futureMoves||[]).filter(x=>x.segment===segment&&x.from<=iso).sort((a,b)=>a.from.localeCompare(b.from)).at(-1);
    const ex=(rule.exceptions||[]).find(x=>x.date===iso&&x.segment===segment);
    if(ex?.cancelled)return null;
    return {id:`rule:${rule.id}:${iso}:${segment}`,ruleId:rule.id,occurrenceDate:iso,segmentIndex:segment,
      date:ex?.targetDate||addDays(iso,change?.dayOffset||0),start:ex?.start??change?.start??sg.start,end:ex?.end??change?.end??sg.end,
      title:rule.title,typeId:rule.typeId,notes:rule.notes||'',pinned:!!ex?.pinned,locked:true,recurring:true,calendarId:'chronoblocks'};
  }
  function recurringFor(rules,days) {
    const wanted=new Set(days.map(d=>d.iso)),out=[],seen=new Set();
    for(const r of rules||[]) {
      const offsets=new Set([0,...(r.futureMoves||[]).map(x=>x.dayOffset||0)]),sources=new Set();
      for(const iso of wanted)for(const offset of offsets)sources.add(addDays(iso,-offset));
      for(const ex of r.exceptions||[])if(wanted.has(ex.targetDate||ex.date))sources.add(ex.date);
      for(const iso of sources)for(let si=0;si<(r.segments||[]).length;si++){
        const e=occurrence(r,iso,si);if(e&&wanted.has(e.date)&&!seen.has(e.id)){out.push(e);seen.add(e.id);}
      }
    }
    return out.sort((a,b)=>a.date.localeCompare(b.date)||a.start-b.start||a.id.localeCompare(b.id));
  }
  function findOccurrence(rules,id) {
    const match=/^rule:(.*):(\d{4}-\d{2}-\d{2}):(\d+)$/.exec(id||'');
    const r=match&&rules.find(r=>r.id===match[1]);return r?occurrence(r,match[2],+match[3]):null;
  }
  function setException(rules,event,patch) {
    if(patch.pinned===true)patch={targetDate:event.date,start:event.start,end:event.end,...patch};
    return rules.map(r=>r.id!==event.ruleId?r:{...r,exceptions:[...(r.exceptions||[]).filter(x=>x.date!==event.occurrenceDate||x.segment!==event.segmentIndex),
      {...(r.exceptions||[]).find(x=>x.date===event.occurrenceDate&&x.segment===event.segmentIndex),date:event.occurrenceDate,segment:event.segmentIndex,...patch}]});
  }
  function removeRoutineSpan(rule,index) {
    if(!Number.isInteger(index)||index<0||index>=rule.segments.length||rule.segments.length===1)throw Error('Keep at least one routine span');
    const reindex=rows=>(rows||[]).filter(x=>x.segment!==index).map(x=>({...x,segment:x.segment>index?x.segment-1:x.segment}));
    return {...rule,segments:rule.segments.filter((_,i)=>i!==index),exceptions:reindex(rule.exceptions),futureMoves:reindex(rule.futureMoves)};
  }
  function prepareRecurringMove(events,rules,event,target,scope,horizon=90) {
    if(!['one','future'].includes(scope)||!target||!C.validDate(target.date)||!Number.isInteger(target.start)||!Number.isInteger(target.end)||target.start<0||target.end>1440||target.end<=target.start||!Number.isInteger(horizon)||horizon<30||horizon>365)throw Error('Choose a valid recurring placement');
    if(!event?.ruleId||!C.validDate(event.occurrenceDate)||!Number.isInteger(event.segmentIndex))throw Error('This occurrence no longer exists');
    if(event.pinned)throw Error('Unpin this occurrence first');
    const r=rules.find(r=>r.id===event.ruleId);if(!r)throw Error('This routine no longer exists');
    let next=rules;
    if(scope==='one')next=setException(rules,event,{targetDate:target.date,start:target.start,end:target.end});
    else {
      const shift=dayDiff(target.date,event.occurrenceDate);if(Math.abs(shift)>366)throw Error('Move the recurring schedule by no more than one year');
      next=rules.map(x=>x.id!==r.id?x:{...x,futureMoves:[...(x.futureMoves||[]).filter(m=>m.segment!==event.segmentIndex||m.from<event.occurrenceDate),
        {from:event.occurrenceDate,segment:event.segmentIndex,start:target.start,end:target.end,dayOffset:shift}],
        exceptions:(x.exceptions||[]).filter(ex=>ex.date!==event.occurrenceDate||ex.segment!==event.segmentIndex)});
    }
    const updated=next.find(x=>x.id===r.id),sources=new Set(scope==='one'?[event.occurrenceDate]:dateRange(event.occurrenceDate,horizon+1));
    if(scope==='future'){
      const offsets=new Set([0,...(r.futureMoves||[]).map(x=>x.dayOffset),...(updated.futureMoves||[]).map(x=>x.dayOffset)]);
      for(const e of events)for(const offset of offsets){const iso=addDays(e.date,-offset);if(iso>=event.occurrenceDate)sources.add(iso);}
      for(const ex of r.exceptions||[])if(ex.date>=event.occurrenceDate)sources.add(ex.date);
    }
    const jobs=[];
    for(const iso of [...sources].sort()){
      const before=occurrence(r,iso,event.segmentIndex),after=occurrence(updated,iso,event.segmentIndex);
      if(before&&after&&C.geometry(before)!==C.geometry(after)){if(before.pinned)throw Error('A future occurrence is pinned; move only this block or unpin it first');jobs.push({source:before,target:after});}
    }
    if(jobs.length>2000)throw Error('This change affects too many stored dates; use a smaller series');
    return {rules:next,jobs,checkedThrough:addDays(event.occurrenceDate,horizon),scope};
  }
  function applyWorkspacePlan(events,rules,tray,plan) {
    let nextRules=rules;const byId=new Map(plan.result.map(e=>[e.id,e])),removed=new Set(plan.stashIds||[]),items=[];
    for(const e of events.filter(e=>removed.has(e.id))){
      if(!tray.some(t=>t.locked&&t.title===e.title&&t.duration===e.end-e.start&&t.typeId===e.typeId&&(t.notes||'')===(e.notes||'')))
        items.push({id:C.uid('t'),title:e.title,duration:e.end-e.start,sample:e.sample,typeId:e.typeId,notes:e.notes||''});
    }
    const next=events.filter(e=>!removed.has(e.id)).map(e=>byId.has(e.id)?{...e,...byId.get(e.id)}:e);
    for(const e of plan.result){
      if(e.ruleId){const current=findOccurrence(nextRules,e.id);if(current&&C.geometry(current)!==C.geometry(e))nextRules=setException(nextRules,current,{targetDate:e.date,start:e.start,end:e.end});}
      else if(!next.some(x=>x.id===e.id))next.push(e);
    }
    return {events:next,rules:nextRules,tray:tray.concat(items)};
  }
  function collisionGroups(board) {
    const edges=new Map(),byId=new Map(board.map(e=>[e.id,e])),dates=new Map();
    for(const e of board){if(!dates.has(e.date))dates.set(e.date,[]);dates.get(e.date).push(e);}
    for(const rows of dates.values()){
      rows.sort((a,b)=>a.start-b.start);
      for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length&&rows[j].start<rows[i].end;j++){
        const a=rows[i],b=rows[j];if(a.id===b.id)continue;
        if(!edges.has(a.id))edges.set(a.id,new Set());if(!edges.has(b.id))edges.set(b.id,new Set());edges.get(a.id).add(b.id);edges.get(b.id).add(a.id);
      }
    }
    const seen=new Set(),groups=[];for(const id of edges.keys()){if(seen.has(id))continue;const stack=[id],members=[];while(stack.length){const at=stack.pop();if(seen.has(at))continue;seen.add(at);members.push(byId.get(at));for(const n of edges.get(at)||[])stack.push(n);}groups.push(members.sort((a,b)=>a.start-b.start));}return groups;
  }
  function searchWorkspace(events,rules,tray,query,filters={}) {
    const from=filters.from||C.isoOf(new Date()),to=filters.to||addDays(from,90);
    if(!C.validDate(from)||!C.validDate(to)||from>to)throw Error('Choose a valid date range');
    const count=dayDiff(to,from)+1;if(count>366)throw Error('Search at most one year at a time');
    const tokens=(query||'').toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
    const match=e=>tokens.every(t=>(e.title+' '+(e.notes||'')).toLocaleLowerCase().includes(t))&&(!filters.typeId||e.typeId===filters.typeId)&&(!filters.calendarId||(e.calendarId||'chronoblocks')===filters.calendarId);
    const rows=filters.source==='tray'?[]:events.filter(e=>e.date>=from&&e.date<=to).concat(recurringFor(rules,dateRange(from,count).map(day))).filter(match).map(e=>({...e,source:'calendar'}));
    if(filters.source!=='calendar')rows.push(...tray.filter(match).map(e=>({...e,source:'tray'})));
    return rows.sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999')||(a.start||0)-(b.start||0)||a.title.localeCompare(b.title));
  }
  function dueReminders(board,settings,now,seen={}) {
    if(!settings.enabled)return [];
    const due=[];
    for(const e of board){
      if(e.gcal&&!settings.includeGoogle)continue;
      const date=C.dateFromIso(e.date);date.setHours(Math.floor(e.start/60),e.start%60,0,0);
      const at=+date-settings.minutes*60000,key=JSON.stringify([e.id,e.date,e.start,e.end,settings.minutes]);
      if(now>=at&&now-at<60000&&!seen[key])due.push({key,event:e,at});
    }
    return due;
  }
  Object.assign(C,{addDays,dayDiff,dayInfo:day,dateRange,calendarBlockHeight,trayPreviewLayout,occurrence,recurringFor,findOccurrence,setException,removeRoutineSpan,prepareRecurringMove,applyWorkspacePlan,collisionGroups,searchWorkspace,dueReminders});
})();
