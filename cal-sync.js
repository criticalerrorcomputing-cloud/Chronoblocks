/* Sync reconciliation never replaces a dirty local version with an unseen one. */
(function () {
  const C=window.CHRONO;
  const baseline=C.syncSnapshot;
  const differs=(a,b)=>!C.sameSyncedEvent(a,b);
  function mergeGoogle(previous,pulled,from,to,pending=[],calendarId='primary') {
    const byKey=new Map(previous.filter(e=>e.gcal||e.gInsertId).map(e=>[C.remoteKey(e),e]));
    const removed=new Set(pending.filter(p=>['delete','stash'].includes(p.kind)).map(p=>C.remoteKey(p.event)));
    const present=new Set();
    const usedIds=new Set(previous.map(e=>e.id));
    const merged=pulled.filter(raw=>!removed.has(C.remoteKey(raw))).map(raw=>{
      const key=C.remoteKey(raw);present.add(key);
      const old=byKey.get(key), p={...raw,gcal:true,locked:!!raw.meeting || !!raw.readOnly,gBase:baseline(raw),gRemote:undefined};
      if(!old){if(usedIds.has(p.id))p.id=C.uid('ev');usedIds.add(p.id);return C.normalizeEvent(p);}
      p.id=old.id;p.pinned=!!old.pinned;p.typeId=old.typeId || raw.typeId;
      const dirty=C.gDirty(old)||(!old.gcal&&old.gInsertId&&differs(old,old.gBase));
      const identity={gcal:true,gid:p.gid,gcalId:p.gcalId};
      if((dirty || old.pinned) && differs(raw,old.gBase))return {...old,...identity,etag:old.etag||p.etag,gRemote:p};
      if(dirty)return {...old,...identity,etag:p.etag,locked:p.locked,meeting:p.meeting,gRemote:undefined};
      return p;
    });
    const carried=previous.filter(e=>e.gcal && !present.has(C.remoteKey(e))).flatMap(e=>{
      if((e.gcalId||'primary')!==calendarId)return [e];
      if(e.date<from || e.date>to)return [e];
      if(C.gDirty(e) || e.pinned)return [{...e,gRemote:{deleted:true}}];
      return [];
    });
    return previous.filter(e=>!e.gcal&&!present.has(C.remoteKey(e))).concat(merged,carried);
  }
  // Replay a completed pull on both sides of the undo cursor. Keep absent
  // local creations absent and stop at the boundary of another workspace.
  function rebaseHistory(stack,previous,next) {
    const before=new Map(previous.map(e=>[e.id,e]));
    const after=new Map(next.map(e=>[e.id,e]));
    const added=next.filter(e=>e.gcal&&!before.has(e.id));
    for(let i=stack.length-1;i>=0;i--){
      const snapshot=stack[i];
      if(snapshot.wholeBoard)break;
      const ids=new Set(snapshot.events.map(e=>e.id));
      const events=snapshot.events.flatMap(e=>{
        const old=before.get(e.id),current=after.get(e.id);
        if(!old)return [e];
        if(!current)return old.gcal?[]:[e];
        if(!current.gcal)return [e];
        const restored={...current};
        for(const field of ['title','notes','pinned','typeId']){
          if(e[field]!==old[field])restored[field]=e[field];
        }
        if(C.geometry(e)!==C.geometry(old))Object.assign(restored,{date:e.date,start:e.start,end:e.end});
        return [restored];
      });
      events.push(...added.filter(e=>!ids.has(e.id)));
      stack[i]={...snapshot,events,sync:C.reconcilePending(snapshot.sync,events)};
    }
  }
  Object.assign(C,{googleBaseline:baseline,mergeGoogle,rebaseHistory});
})();
