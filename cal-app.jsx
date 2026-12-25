/* ============================================================
   Chrono — app root. Owns all state and the single pointer-drag
   engine that powers move / resize / tray-drag / group-move /
   marquee-select. Components stay dumb; everything routes here.
   ============================================================ */
const { useState, useEffect, useRef, useMemo } = React;
const C = window.CHRONO;

let toastSeq = 0;

function CalendarApp() {
  const [init] = useState(() => C.load());
  const [events, rawSetEvents] = useState(init.events);
  const [types, rawSetTypes] = useState(init.types);
  const [tray, rawSetTray] = useState(init.tray);
  const [rules, rawSetRules] = useState(init.rules || C.DEFAULT_RULES);
  const [traySections, setTraySections] = useState(init.traySections || []);
  const [trayWidth, setTrayWidth] = useState(() => { try { return parseInt(localStorage.getItem("cb-tray-w"), 10) || 268; } catch (e) { return 268; } });
  const eventsRef=useRef(events), trayRef=useRef(tray), typesRef=useRef(types), rulesRef=useRef(rules);
  const [identitySeed]=useState(()=>{try{return JSON.parse(localStorage.getItem('cb-google-identities-v2')||'{}');}catch(_){return {};}});
  const identitiesRef=useRef(identitySeed),networkEpoch=useRef(0),pullSequence=useRef(0),refreshPending=useRef(false),syncRunning=useRef(false);
  const [syncState,rawSetSyncState]=useState(()=>C.reconcilePending(init.sync,init.events));
  const syncRef=useRef(syncState);
  const [preferences,rawSetPreferences]=useState(init.preferences),preferencesRef=useRef(preferences);
  const [queueState,setQueueState]=useState(null),queueRef=useRef(null);
  const [recurrenceMove,setRecurrenceMove]=useState(null),[searchOpen,setSearchOpen]=useState(false),[departureOpen,setDepartureOpen]=useState(false),[multiSelect,setMultiSelect]=useState(false);
  const [offlineStatus,setOfflineStatus]=useState('Checking offline availability…'),[isOnline,setIsOnline]=useState(typeof navigator==='undefined'||navigator.onLine!==false);
  const leaveAllowedRef=useRef(false);
  function setPreferences(patch){const next=C.validateState({...snapOf(),preferences:{...preferencesRef.current,...patch}}).preferences;preferencesRef.current=next;rawSetPreferences(next);}
  function setSyncState(next){if(JSON.stringify(next)!==JSON.stringify(syncRef.current)){syncRef.current=next;rawSetSyncState(next);}}
  function setSyncAuthority(authority){if(!['chronoblocks','google'].includes(authority))return;setSyncState({...syncRef.current,authority});}
  function setEvents(update,options={}){
    const before=eventsRef.current,next=typeof update==='function'?update(before):update;
    eventsRef.current=next.map(e=>C.normalizeEvent(identitiesRef.current[e.id]&&!e.recovery?{...e,...identitiesRef.current[e.id]}:e));
    setSyncState(C.reconcilePending(syncRef.current,eventsRef.current,before,options));
    rawSetEvents(eventsRef.current);
  }
  function setTray(update){trayRef.current=typeof update==='function'?update(trayRef.current):update;rawSetTray(trayRef.current);}
  function setTypes(update){typesRef.current=typeof update==='function'?update(typesRef.current):update;rawSetTypes(typesRef.current);}
  function setRules(update){rulesRef.current=typeof update==='function'?update(rulesRef.current):update;rawSetRules(rulesRef.current);}
  const [storageError,setStorageError]=useState(C.storageStatus().warning);
  const [unsortedCollapsed, setUnsortedCollapsed] = useState(false);
  const [weekOffset, setWeekOffset] = useState(init.weekOffset || 0);
  const [viewMode, setViewMode] = useState(() => { try { const v = localStorage.getItem("cb-view"); return (v === "month" || v === "year") ? v : "week"; } catch (e) { return "week"; } });
  const [monthOffset, setMonthOffset] = useState(0);
  const [yearOffset, setYearOffset] = useState(0);
  const [miniOpen, setMiniOpen] = useState(false);
  const toolbarMenuRef = useRef(null);
  const [toolbarOpen, setToolbarOpen] = useState(false);
  useEffect(() => {
    const menu = toolbarMenuRef.current, bar = menu?.closest('.cal-bar');
    if (!bar) return;
    let frame;
    const measure = () => {
      menu.classList.add('measuring');
      menu.classList.remove('is-icons');
      const style = getComputedStyle(bar);
      const siblings = [...bar.children].filter(el => el !== menu);
      const fixed = siblings.reduce((sum, el) => sum + el.getBoundingClientRect().width, 0)
        + parseFloat(style.columnGap) * siblings.length;
      const actions = menu.querySelector('.cal-bar-right');
      const fullWidth = actions.getBoundingClientRect().width;
      menu.classList.add('is-icons');
      const iconWidth = actions.getBoundingClientRect().width;
      const available = bar.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      menu.classList.remove('measuring');
      const collapsed = fixed + iconWidth > available;
      menu.classList.toggle('is-icons', !collapsed && fixed + fullWidth > available);
      menu.classList.toggle('is-collapsed', collapsed);
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    const resize = new ResizeObserver(schedule);
    resize.observe(bar);
    [...bar.children].filter(el => el !== menu).forEach(el => resize.observe(el));
    const changes = new MutationObserver(schedule);
    changes.observe(bar, {childList:true,subtree:true,characterData:true});
    document.fonts?.addEventListener('loadingdone', schedule);
    schedule();
    return () => { cancelAnimationFrame(frame); resize.disconnect(); changes.disconnect(); document.fonts?.removeEventListener('loadingdone', schedule); };
  }, []);
  useEffect(() => {
    const close = e => {
      const menu = toolbarMenuRef.current;
      if (!menu || !toolbarOpen) return;
      if (e.type === 'keydown') {
        if (e.key !== 'Escape') return;
        setToolbarOpen(false);
        menu.querySelector('.cal-actions-toggle')?.focus();
      } else if (!menu.contains(e.target)) setToolbarOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
  }, [toolbarOpen]);
  const [yearPickerOpen, setYearPickerOpen] = useState(false);
  const lastBinaryRef = useRef("week");
  useEffect(() => { try { localStorage.setItem("cb-view", viewMode); } catch (e) {} if (viewMode !== "year") lastBinaryRef.current = viewMode; }, [viewMode]);

  const [selectedIds, setSelectedIds] = useState([]);
  const [editingTitleId, setEditingTitleId] = useState(null);
  const [selectedTrayId, setSelectedTrayId] = useState(null);
  const [ctx, setCtx] = useState(null);
  const [editId, setEditId] = useState(null);
  const [newBlock,setNewBlock]=useState(null);
  const [mobileDays,setMobileDays]=useState(3);
  const [destination,setDestination]=useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [collision, setCollision] = useState(null);
  const [preview, setPreview] = useState(null);   // Pure plan rendered as real-position overrides; never persisted.
  const [toasts, setToasts] = useState([]);
  const [trayHidden, setTrayHidden] = useState(()=>window.innerWidth<900);
  const [gcalOn, setGcalOn] = useState(false);
  const [gcalBusy, setGcalBusy] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const [drag, setDrag] = useState(null);       // meta of thing(s) being dragged (for dimming/tray-arm)
  const [ghosts, setGhosts] = useState(null);    // array of live ghost rects
  const [marquee, setMarquee] = useState(null);  // {x0,y0,x1,y1} client coords
  const [resizeTip, setResizeTip] = useState(null);
  const [glowTrayIds, setGlowTrayIds] = useState([]);
  const [editTrayId, setEditTrayId] = useState(null);
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem("cb-theme") || "dark"; } catch (e) { return "dark"; } });
  useEffect(() => { document.documentElement.dataset.theme = theme; try { localStorage.setItem("cb-theme", theme); } catch (e) {} }, [theme]);

  const scrollRef = useRef(null);
  const colRefs = useRef([]);
  const dragRef = useRef(null);
  const dragListenersRef=useRef(null),marqueeListenersRef=useRef(null);
  const clipboardRef = useRef([]);
  const pastePointerRef = useRef(null);
  useEffect(() => {
    const track = e => { pastePointerRef.current = {x:e.clientX,y:e.clientY}; };
    const clear = () => { pastePointerRef.current = null; };
    window.addEventListener('pointermove',track);
    window.addEventListener('blur',clear);
    document.addEventListener('pointerleave',clear);
    return () => { window.removeEventListener('pointermove',track);window.removeEventListener('blur',clear);document.removeEventListener('pointerleave',clear); };
  }, []);
  const selRef = useRef([]);
  const clickTrackRef = useRef({ id: null, t: 0 });
  const resolveAtRef = useRef(null);   // where to anchor the resolve popover (last drop point)
  const fileInputRef = useRef(null);   // hidden <input type=file> for "Open a saved calendar"
  function glowTray(ids) { setGlowTrayIds(ids); setTimeout(() => setGlowTrayIds(g => g.filter(x => !ids.includes(x))), 3500); }
  useEffect(() => { selRef.current = selectedIds; }, [selectedIds]);

  const typeMap = useMemo(() => Object.fromEntries(types.map(t => [t.id, t])), [types]);
  const monday = useMemo(() => C.addWeeks(C.mondayOf(new Date()), weekOffset), [weekOffset]);
  const days = useMemo(() => C.weekDates(monday), [monday]);
  const todayIso = C.isoOf(new Date());

  /* ---------- month / year views ---------- */
  const monthAnchor = useMemo(() => { const n = new Date(); return C.addMonths(new Date(n.getFullYear(), n.getMonth(), 1), monthOffset); }, [monthOffset]);
  const monthWeeks = useMemo(() => C.monthMatrix(monthAnchor), [monthAnchor]);
  const weekIsos = useMemo(() => days.map(d => d.iso), [days]);
  const yearShown = viewMode === "year" ? new Date().getFullYear() + yearOffset
    : viewMode === "month" ? monthAnchor.getFullYear()
    : days[0].date.getFullYear();
  const miniAnchor = useMemo(() => {
    const ref = viewMode === "month" ? monthAnchor : days[3].date;
    return new Date(ref.getFullYear(), ref.getMonth(), 1);
  }, [viewMode, monthAnchor, days]);

  const weekOffsetFor = (date) => Math.round((C.mondayOf(date).getTime() - C.mondayOf(new Date()).getTime()) / (7 * 86400000));
  const goPrev = () => viewMode === "year" ? setYearOffset(y => y - 1) : viewMode === "month" ? setMonthOffset(m => m - 1) : setWeekOffset(w => w - 1);
  const goNext = () => viewMode === "year" ? setYearOffset(y => y + 1) : viewMode === "month" ? setMonthOffset(m => m + 1) : setWeekOffset(w => w + 1);
  const goToday = () => viewMode === "year" ? setYearOffset(0) : viewMode === "month" ? setMonthOffset(0) : openDay(todayIso);
  function toggleView() {
    const cur = viewMode === "year" ? lastBinaryRef.current : viewMode;
    if (cur === "week") {
      const d = days[3].date, t = new Date();           // align month to the visible week
      setMonthOffset((d.getFullYear() - t.getFullYear()) * 12 + (d.getMonth() - t.getMonth()));
      setViewMode("month");
    } else { setViewMode("week"); }
    setMiniOpen(false); setCtx(null);
  }
  function toggleYear() { setViewMode(v => v === "year" ? lastBinaryRef.current : "year"); setMiniOpen(false); setCtx(null); setYearPickerOpen(false); }
  function openDay(iso) {
    setWeekOffset(weekOffsetFor(C.dateFromIso(iso)));setViewMode("week");setMiniOpen(false);
    setDestination({iso}); // A second Today click must also bring the day back into view.
  }
  function pickDate(date) { openDay(C.isoOf(date)); }
  function visibleDay(){
    const main=scrollRef.current?.parentElement;
    if(!main||main.scrollWidth<=main.clientWidth)return weekIsos.includes(todayIso)?todayIso:weekIsos[0];
    const middle=main.getBoundingClientRect().left+(main.clientWidth+64)/2;
    return colRefs.current.find(col=>{const r=col?.getBoundingClientRect();return r&&r.left<=middle&&r.right>middle;})?.dataset.date||weekIsos[0];
  }
  useEffect(()=>{
    if(viewMode!=='week')return;
    const main=scrollRef.current?.parentElement;
    if(!main)return;
    const iso=destination?.iso||todayIso;
    const reveal=()=>{
      const col=colRefs.current[weekIsos.indexOf(iso)];
      if(!col||main.scrollWidth<=main.clientWidth)return;
      const box=col.getBoundingClientRect(),viewport=main.getBoundingClientRect();
      main.scrollLeft+=box.left-viewport.left+box.width/2-(main.clientWidth+64)/2;
    };
    reveal();
    window.addEventListener('resize',reveal);
    return ()=>window.removeEventListener('resize',reveal);
  },[destination,viewMode,mobileDays,weekIsos,todayIso]);
  function openMonth(date) { const t = new Date(); setMonthOffset((date.getFullYear() - t.getFullYear()) * 12 + (date.getMonth() - t.getMonth())); setViewMode("month"); }
  function jumpToYear(Y) {
    const t = new Date();
    if (viewMode === "year") setYearOffset(Y - t.getFullYear());
    else if (viewMode === "month") setMonthOffset((Y - t.getFullYear()) * 12 + (monthAnchor.getMonth() - t.getMonth()));
    else { const ref = days[0].date; setWeekOffset(weekOffsetFor(new Date(Y, ref.getMonth(), ref.getDate()))); }
    setYearPickerOpen(false);
  }

  const visibleDays=useMemo(()=>viewMode==='month'?monthWeeks.flat():viewMode==='year'?Array.from({length:12},(_,m)=>C.monthMatrix(new Date(yearShown,m,1)).flat()).flat():days,[viewMode,monthWeeks,yearShown,days]);
  const isVisible=e=>!preferences.hiddenCalendars.includes(e.calendarId||'chronoblocks');
  const overviewEvents=useMemo(()=>C.boardForDates(events,rules,visibleDays.map(d=>d.iso)).filter(isVisible),[events,rules,visibleDays,preferences.hiddenCalendars]);
  const miniEvents=useMemo(()=>C.boardForDates(events,rules,C.monthMatrix(miniAnchor).flat().map(d=>d.iso)).filter(isVisible),[events,rules,miniAnchor,preferences.hiddenCalendars]);
  /* recurring (locked) blocks for the visible week, merged with real events */
  const recurring = useMemo(() => C.recurringFor(rules, days), [rules, days]);
  const allEvents = useMemo(() => events.concat(recurring), [events, recurring]);
  const calendars=useMemo(()=>[{id:'chronoblocks',name:'Chronoblocks'},...[...new Set(events.map(e=>e.calendarId).filter(id=>id&&id!=='chronoblocks'))].map(id=>({id,name:id.startsWith('google:')?'Google · '+decodeURIComponent(id.slice(7)):id}))],[events]);
  const visibleClashes=useMemo(()=>C.collisionGroups(C.boardForDates(events,rules,visibleDays.map(d=>d.iso))),[events,rules,visibleDays]);

  /* ---------- undo / redo ----------
     Snapshots ALL persisted board slices — events, tray, types, rules,
     traySections — so stash/cascade, Open-a-file, Reset, and type/routine
     edits each undo as a single unit. (weekOffset is deliberately excluded:
     navigation isn't a board change.) The `applying` guard stops replays and
     bookkeeping writes (sync etags, Google pulls) from re-recording. A short
     tail is persisted so undo survives a reload. */
  const histRef = useRef({ past: [], future: [], applying: false });
  const snapOf = () => ({ events: eventsRef.current, tray: trayRef.current, types: typesRef.current, rules: rulesRef.current, traySections: traySectionsRef.current, sync: syncRef.current, preferences:preferencesRef.current });
  const prevSnapRef = useRef({ events: init.events, tray: init.tray, types: init.types, rules: init.rules || C.DEFAULT_RULES, traySections: init.traySections || [], sync:init.sync });
  const [histState, setHistState] = useState({ canUndo: false, canRedo: false });
  const traySectionsRef = useRef(traySections); useEffect(() => { traySectionsRef.current = traySections; }, [traySections]);
  const syncHist = () => {
    const h = histRef.current;
    setHistState({ canUndo: h.past.length > 0, canRedo: h.future.length > 0 });
    try { localStorage.setItem("cb-undo-v1", JSON.stringify(h.past.slice(-3))); } catch (e) {}   // undo survives a reload (short tail)
  };
  useEffect(() => {   // restore the persisted tail once on mount
    try {
      const t = JSON.parse(localStorage.getItem("cb-undo-v1") || "[]");
      if (Array.isArray(t) && t.length && t.every(s => s && Array.isArray(s.events))) {
        histRef.current.past = t.slice(-3).map(s=>({...C.validateState({...s,rules:s.rules||rulesRef.current,tray:s.tray||[],types:s.types||typesRef.current}),wholeBoard:s.wholeBoard===true}));
        setHistState(hs => ({ ...hs, canUndo: true }));
      }
    } catch (e) {}
  }, []);
  useEffect(() => {
    const h = histRef.current;
    const cur = { events, tray, types, rules, traySections, sync: syncRef.current,preferences:preferencesRef.current };
    if (h.applying) { h.applying = false; prevSnapRef.current = cur; return; }
    const prev = prevSnapRef.current;
    if (events !== prev.events || tray !== prev.tray || types !== prev.types || rules !== prev.rules || traySections !== prev.traySections) {
      h.past.push(prev);
      if (h.past.length > 80) h.past.shift();
      h.future = [];
      prevSnapRef.current = cur;
      syncHist();
    }
  }, [events, tray, types, rules, traySections]);
  function applySnap(s) {
    if(s.wholeBoard){replaceBoard(s,true,false);return;}
    const removals=(s.sync?.pending||[]).filter(p=>['delete','stash'].includes(p.kind));
    setSyncState({...syncRef.current,pending:[...new Map([...removals,...syncRef.current.pending].map(p=>[p.eventId,p])).values()],recovery:s.sync?.recovery||syncRef.current.recovery});
    setEvents(s.events,{stashIds:(s.sync?.pending||[]).filter(p=>p.kind==='stash').map(p=>p.eventId)}); setTray(s.tray);
    if (s.types) setTypes(s.types);
    if (s.rules) setRules(s.rules);
    if (s.traySections) setTraySections(s.traySections);
  }
  function undo() {
    const h = histRef.current;
    if (!h.past.length) return;
    h.applying = true;
    const prev = h.past.pop();
    h.future.push(prev.wholeBoard?boardSnapshot():snapOf());
    prevSnapRef.current = prev;
    cancelDrag();closeResolver();applySnap(prev); setSelectedIds([]);
    syncHist(); toast("Undid last change");
  }
  function redo() {
    const h = histRef.current;
    if (!h.future.length) return;
    h.applying = true;
    const next = h.future.pop();
    h.past.push(next.wholeBoard?boardSnapshot():snapOf());
    prevSnapRef.current = next;
    cancelDrag();closeResolver();applySnap(next); setSelectedIds([]);
    syncHist(); toast("Redid change");
  }

  useEffect(() => { const r=C.save({events,types,tray,rules,traySections,weekOffset,sync:syncState,preferences});if(!r.ok)setStorageError(r.error); }, [events,types,tray,rules,traySections,weekOffset,syncState,preferences]);
  useEffect(()=>{const changed=e=>{if(e.key==='chrono-state-v1')setStorageError('Another tab changed this calendar. Autosave is paused until you choose a version.');};window.addEventListener('storage',changed);return()=>window.removeEventListener('storage',changed);},[]);
  function boardSnapshot(){return {...snapOf(),weekOffset,wholeBoard:true};}
  function replaceBoard(state,detach=true,record=true){
    cancelDrag();closeResolver();invalidateNetwork();setNewBlock(null);
    const h=histRef.current;
    if(record){
      h.past.push(boardSnapshot());
      if(h.past.length>80)h.past.shift();
      h.future=[];syncHist();
    }
    h.applying=true;
    if(detach){
      identitiesRef.current={};
      try{localStorage.removeItem('cb-google-identities-v2');}catch(_){}
    }
    // The selected board owns its linked identities, including a previous
    // board restored by Undo. Never overlay stale links from another board.
    const linked=[...state.events,...(state.sync?.pending||[]).map(p=>p.event)].filter(e=>e.gcal||e.gInsertId);
    try{rememberIdentities(linked,true);}catch(err){identitiesRef.current={};setStorageError(err.message);}
    setSyncState(C.reconcilePending(state.sync,state.events));setProposals([]);
    setEvents(state.events,{origin:'remote'});setTypes(state.types);setTray(state.tray);setRules(state.rules);
    setTraySections(state.traySections);setPreferences(state.preferences||{});setWeekOffset(state.weekOffset||0);
    setSelectedIds([]);setSelectedTrayId(null);setEditId(null);setEditTrayId(null);setRecurrenceMove(null);setCtx(null);
  }
  function resolveStorage(which){if(which==='load'){if(!window.confirm('Load the stored version? Save a file first if you need this tab’s unsaved work.'))return;replaceBoard(C.load(),false);setStorageError(C.storageStatus().warning);}else{if(!window.confirm('Keep this tab’s calendar in browser storage? The previous stored version will be kept as a recovery copy.'))return;const r=C.save({...snapOf(),weekOffset},true);setStorageError(r.ok?'':r.error);}}
  useEffect(() => { try { localStorage.setItem("cb-tray-w", String(trayWidth)); } catch (e) {} }, [trayWidth]);

  /* ---- portable save/open: download the whole calendar as a JSON file and
     load it back later. Opening replaces the board; Undo restores it (the
     history effect records events+tray on the swap). ---- */
  function saveToFile(){try{const text=C.exportState({...snapOf(),weekOffset}),url=URL.createObjectURL(new Blob([text],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='chronoblocks-'+C.isoOf(new Date())+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Backup downloaded · includes unsynced Google recovery copies');}catch(e){toast('Could not save: '+e.message);}}
  function openFromFile(e){const file=e.target.files?.[0];e.target.value='';if(!file)return;if(file.size>20*1024*1024){toast('File is larger than 20 MB');return;}const reader=new FileReader();reader.onload=()=>{try{const state=C.parseImport(String(reader.result));if(!window.confirm('Open “'+file.name+'” and replace this calendar? Undo restores the previous board. Google recovery copies will not sync until reviewed.'))return;replaceBoard(state);const warning=state.rules.some(r=>C.ruleCodeError(r.code));toast('Opened '+file.name+(warning?' · review inactive legacy expressions in Routines':''));}catch(err){toast('Could not open: '+err.message);}};reader.onerror=()=>toast('Could not read that file');reader.readAsText(file);}

  const GCAL_ID = '511353725934-ffpj551sb0bq4cb4i3mbngijck5m4cdd.apps.googleusercontent.com';
  const gDirty=C.gDirty;
  const delink=e=>{const {gcal,gid,gcalId,etag,gBase,gRemote,gInsertId,locked,pinned,tz,meeting,recovery,originalGoogle,readOnly,calendarId,recurrence,...rest}=e;return rest;};
  function rememberIdentities(rows,replace=false) {
    const next=replace?{}:{...identitiesRef.current};
    for(const data of rows){
      const fields={};
      for(const k of ['gcal','gid','gcalId','etag','gBase','gRemote','gInsertId','locked','meeting','readOnly'])if(k in data)fields[k]=data[k];
      next[data.id]={...next[data.id],...fields};
    }
    // A durable insert key is required before making a remote CREATE request.
    localStorage.setItem('cb-google-identities-v2',JSON.stringify(next));identitiesRef.current=next;
  }
  function rememberIdentity(id,data){rememberIdentities([{...data,id}]);}
  function invalidateNetwork() {networkEpoch.current++;pullSequence.current++;window.GCAL?.disconnect();setGcalOn(false);try{localStorage.removeItem('gcal-connected');}catch(_){} }
  async function refreshGcal() {
    const G=window.GCAL;if(!G)return {};
    if(resolvingRef.current || dragRef.current){refreshPending.current=true;return {deferred:true};}
    const epoch=networkEpoch.current,seq=++pullSequence.current;
    const range=visibleDays.map(d=>d.iso).sort(),from=range[0],to=range[range.length-1];
    const finish=C.dateFromIso(to);finish.setDate(finish.getDate()+1);
    const {blocks,skipped}=await G.listRange(C.dateFromIso(from).toISOString(),finish.toISOString());
    if(epoch!==networkEpoch.current || seq!==pullSequence.current)return {discarded:true};
    if(resolvingRef.current || dragRef.current){refreshPending.current=true;return {deferred:true};}
    const next=C.mergeGoogle(eventsRef.current,blocks.map(e=>({...e,typeId:e.typeId||typesRef.current[0].id})),from,to,syncRef.current.pending);
    rememberIdentities(next.filter(e=>e.gcal));
    C.rebaseHistory(histRef.current.past,eventsRef.current,next);
    C.rebaseHistory(histRef.current.future,eventsRef.current,next);
    syncHist();
    histRef.current.applying=true;setEvents(next,{origin:'remote'});
    return {count:blocks.length,skipped:skipped.length,range:from+' → '+to};
  }
  async function connectGcal() {
    if(syncRunning.current)return;
    const G=window.GCAL;if(!G){toast('Google library is unavailable');return;}
    syncRunning.current=true;setGcalBusy(true);const epoch=networkEpoch.current;
    try {
      if(!G.connected())await G.connect({interactive:true});
      if(epoch!==networkEpoch.current)return;
      setGcalOn(true);localStorage.setItem('gcal-connected','1');
      const r=await refreshGcal();if(epoch!==networkEpoch.current)return;
      toast(r.deferred?'Refresh waits until this move is finished':`Google · ${r.count || 0} blocks loaded${r.skipped?` · ${r.skipped} unsupported items`:''}`);
    } catch(e){toast('Google: '+e.message);}finally{syncRunning.current=false;setGcalBusy(false);}
  }
  function disconnectGcal() {invalidateNetwork();toast('Disconnected. Local Google copies and unsynced edits are retained.');}
  async function syncGcal() {
    if(syncRunning.current || resolvingRef.current || dragRef.current){toast('Finish the current move first');return;}
    const G=window.GCAL;if(!G)return;
    const saved=C.save({...snapOf(),weekOffset});
    if(!saved.ok){setStorageError(saved.error);toast('Save or recover this workspace before syncing');return;}
    const conflicts=eventsRef.current.filter(e=>e.gRemote);
    if(conflicts.length){toast('Review the Google conflicts before syncing');return;}
    let dirty=eventsRef.current.filter(e=>gDirty(e) && !e.readOnly),creates=eventsRef.current.filter(canPublishNew);
    if(!dirty.length&&!creates.length){toast(syncRef.current.pending.length?'Pending removals are saved for review in Settings':'Nothing to sync');return;}
    if(creates.length && !window.confirm(`Create ${creates.length} new Google events?\n\n${creates.slice(0,12).map(e=>e.title+' · '+e.date+' '+C.fmtTime(e.start)).join('\n')}${creates.length>12?'\n…':''}\n\nUpdates to ${dirty.length} linked events will also be sent.`))return;
    syncRunning.current=true;setGcalBusy(true);const epoch=networkEpoch.current;
    let updated=0,created=0,failed=0;
    try {
      if(!G.connected())await G.connect({interactive:true});
      if(epoch!==networkEpoch.current)return;setGcalOn(true);
      for(const e of dirty) {
        if(epoch!==networkEpoch.current || resolvingRef.current || dragRef.current)break;
        if(!eventsRef.current.some(x=>x.id===e.id&&JSON.stringify(C.googleBaseline(x))===JSON.stringify(C.googleBaseline(e)))){failed++;continue;}
        try {
          const response=await G.patchEvent(e);
          if(epoch!==networkEpoch.current)break;
          rememberIdentity(e.id,{...e,etag:response?.etag || e.etag,gBase:C.googleBaseline(e),gRemote:undefined});
          histRef.current.applying=true;setEvents(es=>es.slice());updated++;
        } catch(err){failed++;if(/412/.test(err.message)){refreshPending.current=true;}if(/expired|Not connected/i.test(err.message))break;}
      }
      for(const e of creates) {
        if(epoch!==networkEpoch.current || resolvingRef.current || dragRef.current)break;
        if(!eventsRef.current.some(x=>x.id===e.id&&JSON.stringify(C.googleBaseline(x))===JSON.stringify(C.googleBaseline(e)))){failed++;continue;}
        // The stable UUID survives failures and undo; retrying does not mint a second remote event.
        const insertId=e.gInsertId || identitiesRef.current[e.id]?.gInsertId || 'cb'+crypto.randomUUID().replace(/-/g,'');
        const attempted=e.gInsertId&&e.gBase?e.gBase:C.googleBaseline(e);
        rememberIdentity(e.id,{gInsertId:insertId,gBase:attempted});
        histRef.current.applying=true;setEvents(es=>es.slice());
        const saved=C.save({...snapOf(),weekOffset});if(!saved.ok)throw new Error(saved.error);
        try {
          const response=await G.insertEvent({...e,gInsertId:insertId});
          if(epoch!==networkEpoch.current)break;
          const identity={gcal:true,gid:response.id,gcalId:'primary',etag:response.etag,gBase:C.googleBaseline(e),gRemote:undefined,gInsertId:insertId,locked:false,meeting:false};
          if(response.recoveredInsert){
            const remote=G.mapToBlock(response,{typeId:e.typeId}).block;
            if(!remote||!remote.etag)throw Error('Refresh to reconcile this Google event');
            const local=eventsRef.current.find(x=>x.id===e.id);
            if(!local)continue;
            if(!C.sameSyncedEvent(remote,attempted)&&!C.sameSyncedEvent(remote,local)){
              identity.gBase=attempted;
              identity.gRemote={...remote,gcal:true,locked:remote.meeting,gBase:C.googleBaseline(remote)};
            }else identity.gBase=C.googleBaseline(remote);
            if(!C.sameSyncedEvent(remote,local))failed++;
          }
          rememberIdentity(e.id,identity);
          histRef.current.applying=true;setEvents(es=>es.slice());created++;
        } catch(err){failed++;if(/expired|Not connected/i.test(err.message))break;}
      }
      if(epoch===networkEpoch.current){toast(`Google · ${updated} updated · ${created} created${failed?` · ${failed} need review/retry`:''}`);if(refreshPending.current){refreshPending.current=false;await refreshGcal();}}
    } catch(e){toast('Sync stopped: '+e.message);}finally{syncRunning.current=false;setGcalBusy(false);}
  }
  function resolveRemote(id,choice) {
    const e=eventsRef.current.find(x=>x.id===id),remote=e?.gRemote;if(!remote)return;
    if(choice==='local') {
      if(remote.deleted){toast('The Google event was deleted. Recover this as a local block instead.');return;}
      if(!window.confirm('Keep your local version of “'+e.title+'”? The next Sync will overwrite the conflicting Google time/title/notes.'))return;
      rememberIdentity(id,{...e,etag:remote.etag,gBase:C.googleBaseline(remote),gRemote:undefined});setEvents(es=>es.slice());
    } else {
      if(!window.confirm('Use the Google version of “'+e.title+'”? This discards its unsynced local edits'+(e.pinned?' and unpins it':'')+'.'))return;
      if(remote.deleted){delete identitiesRef.current[id];localStorage.setItem('cb-google-identities-v2',JSON.stringify(identitiesRef.current));setEvents(es=>es.filter(x=>x.id!==id),{origin:'remote'});}
      else {rememberIdentity(id,{...remote,gRemote:undefined});setEvents(es=>es.map(x=>x.id===id?{...x,...remote,id,pinned:false,gRemote:undefined}:x));}
    }
  }
  function recoverAsLocal(id) {
    const e=eventsRef.current.find(x=>x.id===id);if(!e)return;
    if(!window.confirm('Make “'+e.title+'” an independent local block? Syncing it later may create a second event if the original still exists on Google.'))return;
    delete identitiesRef.current[id];localStorage.setItem('cb-google-identities-v2',JSON.stringify(identitiesRef.current));
    setEvents(es=>es.map(x=>x.id===id?{...delink(x),id:C.uid('ev'),pinned:!!x.pinned}:x));
  }
  useEffect(()=>{if(gcalOn)refreshGcal().catch(e=>toast('Google refresh: '+e.message));},[weekOffset,monthOffset,yearOffset,viewMode]);
  useEffect(()=>{if(!collision&&!drag&&refreshPending.current&&gcalOn){refreshPending.current=false;refreshGcal().catch(e=>toast('Google refresh: '+e.message));}},[collision,drag]);
  useEffect(()=>{
    const G=window.GCAL;if(!G)return;G.init(GCAL_ID);
    // A reload never silently opens an OAuth popup. A still-valid tab token can be reused.
    if(G.connected()){setGcalOn(true);refreshGcal().catch(()=>{});}
    return ()=>{networkEpoch.current++;};
  },[]);

  useEffect(() => {
    const go = () => { if (scrollRef.current) scrollRef.current.scrollTop = 7 * 60 * C.PX_PER_MIN - 40; };
    go(); requestAnimationFrame(go); const t = setTimeout(go, 80);
    return () => clearTimeout(t);
  }, []);

  const toast = (msg) => {
    const id = ++toastSeq;
    setToasts(t => [...t, { id, msg }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 2600);
  };

  /* ---------- pointer → time/day ---------- */
  function pointerToTime(clientY, di) {
    const col = colRefs.current[di] || colRefs.current[0];
    if (!col) return 0;
    const r = col.getBoundingClientRect();
    return C.clamp((clientY - r.top) / C.PX_PER_MIN, 0, C.DAY_MIN);
  }
  function pointerToDay(clientX) {
    for (let i = 0; i < 7; i++) {
      const col = colRefs.current[i]; if (!col) continue;
      const r = col.getBoundingClientRect();
      if (clientX >= r.left && clientX < r.right) return i;
    }
    return -1;
  }
  const dayIndexOf = (iso) => days.findIndex(d => d.iso === iso);

  /* ============================================================
     AI INTERFACE (window.ChronoAI)
     The permission model: an AI may CREATE blocks, PLACE them, CREATE/EDIT
     routines, and EDIT any field — but it may NEVER resolve a conflict
     itself unless the user has flipped the "auto-resolve" toggle in
     Settings (default OFF). Anything that would land on another block
     becomes a PENDING PROPOSAL: a ghost on the grid + a chip in the
     proposals panel; clicking it opens the standard human resolver with
     the same engine-validated options a drag would get. Consent is the
     product — the AI can suggest, only the client can collide.
     ============================================================ */
  const [aiAuto, setAiAuto] = useState(() => { try { return localStorage.getItem("cb-ai-auto") === "1"; } catch (e) { return false; } });
  useEffect(() => { try { localStorage.setItem("cb-ai-auto", aiAuto ? "1" : "0"); } catch (e) {} }, [aiAuto]);
  const aiAutoRef = useRef(aiAuto); useEffect(() => { aiAutoRef.current = aiAuto; }, [aiAuto]);
  const [proposals, rawSetProposals] = useState(() => { try { const p = JSON.parse(localStorage.getItem("cb-proposals-v1") || "[]"); return Array.isArray(p) ? p.filter(p=>p&&typeof p.id==='string'&&typeof p.title==='string'&&['move','place','routine'].includes(p.kind)).slice(-100) : []; } catch (e) { return []; } });
  useEffect(() => { try { localStorage.setItem("cb-proposals-v1", JSON.stringify(proposals)); } catch (e) {} }, [proposals]);
  const proposalsRef = useRef(proposals);
  function setProposals(update){proposalsRef.current=(typeof update==='function'?update(proposalsRef.current):update).slice(-100);rawSetProposals(proposalsRef.current);}

  const sanTime = (v, lo, hi) => C.clamp(C.snap(Number(v) || 0), lo, hi);
  const sanBlock = (b) => {
    if (!b || typeof b !== "object") return null;
    const date = String(b.date || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    if (C.isoOf(C.dateFromIso(date)) !== date) return null;   // reject non-existent dates ("2026-02-31")
    const start = sanTime(b.start, 0, C.DAY_MIN - C.MIN_DUR);
    const end = Math.max(start + C.MIN_DUR, sanTime(b.end != null ? b.end : start + (Number(b.dur) || 60), start + C.MIN_DUR, C.DAY_MIN));
    const typeId = typesRef.current.some(t => t.id === b.typeId) ? b.typeId : typesRef.current[0].id;
    return { date, start, end, typeId, title: String(b.title || "Untitled").slice(0, 120), notes: String(b.notes || "").slice(0, 2000) };
  };
  /* a routine from the outside world: everything sanitized, id/typeId assigned
     LAST so a caller can never override them or smuggle arbitrary keys */
  const sanRule=(input,base)=>{try{const src={...(base||{}),...(input||{})};if(src.days && !src.byday)src.byday=src.days;const r={...src,id:base?.id || C.uid('rule'),typeId:typesRef.current.some(t=>t.id===src.typeId)?src.typeId:typesRef.current[0].id};if(C.ruleCodeError(r.code))return null;return C.validateState({events:[],types:typesRef.current,tray:[],traySections:[],rules:[r]}).rules[0];}catch(_){return null;}};
  const boardFor=iso=>C.boardForDates(eventsRef.current,rulesRef.current,[iso,...eventsRef.current.map(e=>e.date)]);
  const optSummary = (o) => ({ key: o.key, kind: o.kind, label: o.label, desc: o.desc || "", start: o.start, end: o.end });
  /* With the toggle ON, AI may only shorten the incoming block to fit a gap.
     Moving or stashing neighbors and step-wise scootches always ask. */
  const AI_AUTO_ORDER = ["squeeze"];

  function addProposal(p) {
    setProposals(ps => [...ps.filter(x => x.id !== p.id), p]);
    toast(`AI proposed "${p.title}" — click the ghost to review`);
  }
  function rejectProposal(id) { setProposals(ps => ps.filter(x => x.id !== id)); toast("Proposal dismissed"); }
  /* Reviewing a proposal does NOT consume it — an Escape/cancel leaves the
     ghost in place, indistinguishable from before the click. The proposal is
     removed only when its placement actually COMMITS (consumeTray for tray-
     kind; the position-match prune effect for move-kind), or on explicit ✕. */
  function approveProposal(id) {
    const p = proposalsRef.current.find(x => x.id === id); if (!p) return;
    if (resolvingRef.current) { toast("Finish this resolver first"); return; }
    if (p.kind === "routine") {
      const conflicts=routineConflicts(p.rule);if(conflicts.length && !window.confirm("This routine overlaps existing blocks or routines on "+conflicts.length+" checked occurrences. Apply these overlaps intentionally?"))return;
      setProposals(ps => ps.filter(x => x.id !== id));
      setRules(rs => p.replaceId ? rs.map(x => x.id === p.replaceId ? p.rule : x) : [...rs, p.rule]);
      toast(`Routine "${p.rule.title}" ${p.replaceId ? "updated" : "added"}`);
      return;
    }
    const api = apiRef.current;
    if (p.kind === "move") {
      if (!eventsRef.current.some(x => x.id === p.blockId)) {   // block was deleted/undone since the AI asked
        setProposals(ps => ps.filter(x => x.id !== id));
        toast("That block no longer exists — proposal dropped");
        return;
      }
      api.openResolverFor({ mode: "move", id: p.blockId, title: p.title, color: (typeMap[p.typeId] || {}).color, proposalId:p.id }, p.iso, p.start, p.end);
    } else {
      api.openResolverFor({ mode: "tray", trayItem: { id: p.id, title: p.title, typeId: p.typeId, notes: p.notes || "" }, proposalId:p.id }, p.iso, p.start, p.end);
    }
  }
  /* prune proposals that resolved or lost their subject: a move whose block is
     gone, or whose block already sits at the proposed slot (= committed) */
  useEffect(() => {
    setProposals(ps => {
      const next = ps.filter(p => {
        if (p.kind !== "move") return true;
        const b = events.find(x => x.id === p.blockId);
        if (!b) return false;
        if (b.date === p.iso && b.start === p.start && b.end === p.end) return false;
        return true;
      });
      return next.length === ps.length ? ps : next;
    });
  }, [events]);

  /* try to auto-resolve a conflicting placement (toggle ON): apply the best
     ONE-SHOT option; scootch-only conflicts still go to the human. */
  function aiAutoPlace(spec, iso, start, end) {
    const excl = spec.mode === "move" ? spec.id : null;
    const res = C.resolveDrop(boardFor(iso), iso, start, end - start, excl);
    if (res.ok) { apiRef.current.openResolverFor(spec, iso, start, end); return { ok: true, placed: { iso, start: res.start, end: res.end } }; }
    for (const kind of AI_AUTO_ORDER) {
      const opt = (res.options || []).find(o => o.kind === kind);
      if (!opt) continue;
      const d = spec.mode === "move"
        ? { mode: "move", id: spec.id, dur: end - start, title: spec.title, color: spec.color }
        : { mode: "tray", trayItem: spec.trayItem, dur: end - start, title: spec.trayItem.title };
      d.dropId=C.uid('ev');
      if(!apiRef.current.applyResolution(opt, d, iso))continue;
      toast(`AI auto-resolved with ${opt.kind} (${opt.desc || opt.label})`);
      return { ok: true, autoResolved: opt.kind, placed: { iso, start: opt.start, end: opt.end } };
    }
    return null;   // no permitted automatic fix — defer to the human
  }

  /* Complete stored event dates plus an eight-year recurrence horizon. Custom
     predicates always require a proposal because a finite scan cannot prove them. */
  function routineConflicts(rule){
    const dates=new Set(eventsRef.current.map(e=>e.date));const start=C.mondayOf(new Date());
    // Two full leap-year cycles cover weekly/monthly overlaps; include every real-event date, even in the past.
    for(let i=0;i<2922;i++){const d=new Date(start);d.setDate(d.getDate()+i);dates.add(C.isoOf(d));}
    const ds=[...dates].map(iso=>{const date=C.dateFromIso(iso);return {iso,date,dowIdx:(date.getDay()+6)%7,dom:date.getDate(),monthIdx:date.getMonth()};});
    const prior=rulesRef.current.filter(r=>r.id!==rule.id),board=C.boardForDates(eventsRef.current,prior,[...dates]);
    const byDate=new Map();board.forEach(e=>{if(!byDate.has(e.date))byDate.set(e.date,[]);byDate.get(e.date).push(e);});
    const out=[];for(const r of C.recurringFor([rule],ds))for(const e of byDate.get(r.date)||[])if(C.overlaps(r.start,r.end,e.start,e.end)){out.push({date:e.date,block:e.title,at:C.fmtTime(e.start)});if(out.length>=100)return out;}return out;
  }

  /* fresh-closure implementations, re-bound every render so the stable
     window.ChronoAI façade below always sees current state */
  const apiRef = useRef({});
  apiRef.current = {
    openResolverFor: (...a) => openResolverFor(...a),
    applyResolution: (...a) => applyResolution(...a),
    createBlock(input) {
      if (resolvingRef.current) return { ok: false, busy: true, reason: "the client is resolving a conflict — retry when the resolver closes" };
      const b = sanBlock(input); if (!b) return { ok: false, error: "invalid block — need {title, date:'YYYY-MM-DD', start, end|dur (minutes)}" };
      const board = boardFor(b.date);
      if (C.isFree(board, b.date, b.start, b.end, null)) {
        const id = C.uid("ev");
        /* eager ref update: a second same-tick call must see this block, or
           two AI calls both pass isFree and stack (React refs update post-render) */
        eventsRef.current = [...eventsRef.current, { id, ...b }];
        setEvents(evs => evs.some(x => x.id === id) ? evs : [...evs, { id, ...b }]);
        toast(`AI added "${b.title}" · ${C.fmtTime(b.start)}`);
        return { ok: true, id, placed: { date: b.date, start: b.start, end: b.end } };
      }
      const res = C.resolveDrop(board, b.date, b.start, b.end - b.start, null);
      if (aiAutoRef.current) {
        const auto = aiAutoPlace({ mode: "tray", trayItem: { id: C.uid("p"), title: b.title, typeId: b.typeId, notes: b.notes } }, b.date, b.start, b.end);
        if (auto) return auto;
      }
      const pid = C.uid("p");
      addProposal({ id: pid, kind: "place", title: b.title, typeId: b.typeId, notes: b.notes, iso: b.date, start: b.start, end: b.end });
      return { ok: false, pending: true, proposalId: pid, reason: "conflicts — needs the client's approval", options: (res.options || []).map(optSummary) };
    },
    editBlock(id, patch) {
      if (resolvingRef.current) return { ok: false, busy: true, reason: "the client is resolving a conflict — retry when the resolver closes" };
      const cur = eventsRef.current.find(x => x.id === id);
      if (!cur) return { ok: false, error: "no block with id " + id };
      if(cur.readOnly)return {ok:false,error:"This Google span is read-only"};
      const p = patch || {};
      /* sanitize ONLY the fields the patch actually carries — a title-only edit
         must never re-snap a Google event's raw times (that would silently
         PATCH the user's real calendar to times nobody chose) */
      const timePatch = ("date" in p) || ("start" in p) || ("end" in p) || ("dur" in p);
      let next;
      if (timePatch) { next = sanBlock({ ...cur, ...p }); if (!next) return { ok: false, error: "invalid patch" }; }
      else next = {
        date: cur.date, start: cur.start, end: cur.end,
        title: "title" in p ? String(p.title || cur.title).slice(0, 120) : cur.title,
        typeId: ("typeId" in p && typesRef.current.some(t => t.id === p.typeId)) ? p.typeId : cur.typeId,
        notes: "notes" in p ? String(p.notes || "").slice(0, 2000) : cur.notes,
      };
      const timeChanged = timePatch && (next.date !== cur.date || next.start !== cur.start || next.end !== cur.end);
      if(timeChanged && !C.canMove(cur,true))return {ok:false,error:"Unpin this block before moving it"};
      if (!timeChanged || C.isFree(boardFor(next.date), next.date, next.start, next.end, id)) {
        eventsRef.current = eventsRef.current.map(x => x.id === id ? { ...x, ...next } : x);   // eager, for same-tick callers
        setEvents(evs => evs.map(x => x.id === id ? { ...x, ...next } : x));
        toast(`AI updated "${next.title}"`);
        return { ok: true };
      }
      // the new slot collides — apply the harmless fields, gate the move
      eventsRef.current = eventsRef.current.map(x => x.id === id ? { ...x, title: next.title, typeId: next.typeId, notes: next.notes } : x);
      setEvents(evs => evs.map(x => x.id === id ? { ...x, title: next.title, typeId: next.typeId, notes: next.notes } : x));
      if (aiAutoRef.current) {
        const auto = aiAutoPlace({ mode: "move", id, title: next.title, color: (typeMap[next.typeId] || {}).color }, next.date, next.start, next.end);
        if (auto) return auto;
      }
      const res = C.resolveDrop(boardFor(next.date), next.date, next.start, next.end - next.start, id);
      const pid = C.uid("p");
      addProposal({ id: pid, kind: "move", blockId: id, title: next.title, typeId: next.typeId, iso: next.date, start: next.start, end: next.end });
      return { ok: false, pending: true, proposalId: pid, reason: "that slot conflicts — needs the client's approval", options: (res.options || []).map(optSummary) };
    },
    moveBlock(id, date, start) {
      const cur = eventsRef.current.find(x => x.id === id);
      if (!cur) return { ok: false, error: "no block with id " + id };
      return apiRef.current.editBlock(id, { date, start, end: (Number(start) || 0) + (cur.end - cur.start) });
    },
    createRoutine(rule) {
      if (resolvingRef.current) return { ok: false, busy: true, reason: "the client is resolving a conflict — retry when the resolver closes" };
      const r = sanRule(rule, null);
      if (!r) return { ok: false, error: "invalid routine — need {title, segments:[{start,end}], freq?} with sane times" };
      const conflicts = routineConflicts(r);
      /* routines have no one-shot resolver equivalent — a conflicting routine
         ALWAYS waits for the client, even in auto mode */
      if (conflicts.length || r.code || rulesRef.current.some(x=>x.code)) {
        const pid = C.uid("p");
        setProposals(ps => [...ps, { id: pid, kind: "routine", title: r.title, rule: r }]);
        toast(`AI proposed routine "${r.title}" — ${conflicts.length} conflict${conflicts.length === 1 ? "" : "s"}, approve in the panel`);
        return { ok: false, pending: true, proposalId: pid, conflicts };
      }
      setRules(rs => [...rs, r]);
      toast(`AI added routine "${r.title}"`);
      return { ok: true, id: r.id, conflicts };
    },
    editRoutine(id, patch) {
      if (resolvingRef.current) return { ok: false, busy: true, reason: "the client is resolving a conflict — retry when the resolver closes" };
      const cur = rulesRef.current.find(r => r.id === id);
      if (!cur) return { ok: false, error: "no routine with id " + id };
      const r = sanRule(patch, cur);
      if (!r) return { ok: false, error: "invalid patch — routine times/segments failed validation" };
      const conflicts = routineConflicts(r);
      if (conflicts.length || r.code || rulesRef.current.some(x=>x.code)) {
        const pid = C.uid("p");
        setProposals(ps => [...ps, { id: pid, kind: "routine", title: r.title, rule: r, replaceId: id }]);
        return { ok: false, pending: true, proposalId: pid, conflicts };
      }
      setRules(rs => rs.map(x => x.id === id ? r : x));
      toast(`AI updated routine "${r.title}"`);
      return { ok: true, conflicts };
    },
    getBoard(fromIso, toIso) {
      const inRange = e => (!fromIso || e.date >= fromIso) && (!toIso || e.date <= toIso);
      return {
        events: eventsRef.current.filter(inRange).map(e => ({ id: e.id, date: e.date, start: e.start, end: e.end, title: e.title, typeId: e.typeId, gcal: !!e.gcal, locked: !!e.locked, pinned: !!e.pinned, unsynced: gDirty(e) })),
        routines: C.copy(rulesRef.current), types: C.copy(typesRef.current),
        proposals: proposalsRef.current.map(p => ({ id: p.id, kind: p.kind, title: p.title, iso: p.iso, start: p.start, end: p.end })),
        autoResolve: aiAutoRef.current
      };
    },
    listProposals() { return C.copy(proposalsRef.current); },
    queueMoves: moves=>queueMoves(moves),
    rejectProposal(id) { rejectProposal(id); return { ok: true }; },
  };
  useEffect(() => {   // stable façade — delegates to the freshest closures
    window.ChronoAI = {
      createBlock: (b) => apiRef.current.createBlock(b),
      editBlock: (id, p) => apiRef.current.editBlock(id, p),
      moveBlock: (id, d, s) => apiRef.current.moveBlock(id, d, s),
      createRoutine: (r) => apiRef.current.createRoutine(r),
      editRoutine: (id, p) => apiRef.current.editRoutine(id, p),
      getBoard: (f, t) => apiRef.current.getBoard(f, t),
      listProposals: () => apiRef.current.listProposals(),
      rejectProposal: (id) => apiRef.current.rejectProposal(id),
      queueMoves: moves=>apiRef.current.queueMoves(moves),
    };
    return () => { delete window.ChronoAI; };
  }, []);

  /* ============================================================
     DRAG ENGINE
     ============================================================ */
  function beginMove(e, ev) {
    if(resolvingRef.current)return;
    if (!C.canMove(ev,true)&&!(ev.ruleId&&!ev.pinned)) { toast("Unpin this block before moving it"); return; }
    if (e.button !== 0) return;           // right/middle click must never start a drag
    e.preventDefault();
    setEditingTitleId(null); setCtx(null);
    const di = dayIndexOf(ev.date);
    const grabTime = pointerToTime(e.clientY, di < 0 ? 0 : di);

    const isGroup = selRef.current.length > 1 && selRef.current.includes(ev.id);
    // Modifier-click selection is finalized by selectEvent on click. Replacing
    // it on pointerdown first would make Ctrl/Shift-click deselect the new block.
    if (!isGroup && !e.ctrlKey && !e.metaKey && !e.shiftKey && !multiSelect) setSelectedIds([ev.id]);

    if (isGroup) {
      if(selRef.current.some(id=>!C.canMove(eventsRef.current.find(x=>x.id===id),true))){toast('Group moves need unpinned, editable blocks. Move recurring occurrences individually to choose their scope.');return;}
      const members = selRef.current
        .map(id => events.find(x => x.id === id)).filter(x=>x && C.canMove(x,true))
        .map(m => ({ id: m.id, di: dayIndexOf(m.date), start: m.start, end: m.end, dur: m.end - m.start, color: typeMap[m.typeId]?.color, title: m.title }));
      dragRef.current = { mode: "group", anchorDi: di, anchorStart: ev.start, grabOffset: grabTime - ev.start, members, ids: members.map(m => m.id), moved: false, pointerId: e.pointerId };
      setDrag({ ids: members.map(m => m.id), moving: false });
    } else {
      dragRef.current = { mode: "move", id: ev.id, recurrenceEvent:ev.ruleId?ev:null, dur: ev.end - ev.start, grabOffset: grabTime - ev.start, color: typeMap[ev.typeId]?.color, title: ev.title, moved: false, pointerId: e.pointerId };
      setDrag({ ids: [ev.id], moving: false });
    }
    dragRef.current.originPoint={x:e.clientX,y:e.clientY};addDragListeners();
  }

  function beginResize(e, ev, edge) {
    if(resolvingRef.current)return;
    if (!C.canMove(ev,true)) { toast("Unpin this block before resizing it"); return; }
    if (e.button !== 0) return;
    e.preventDefault();
    setSelectedIds([ev.id]); setEditingTitleId(null); setCtx(null);
    dragRef.current = { mode: "resize", edge, id: ev.id, date: ev.date, fixedStart: ev.start, fixedEnd: ev.end, color: typeMap[ev.typeId]?.color, title: ev.title, pointerId: e.pointerId };
    setDrag({ ids: [ev.id] });
    addDragListeners();
  }

  function beginTrayDrag(e, t) {
    if(resolvingRef.current)return;
    if (e.button !== 0) return;
    e.preventDefault();
    dragRef.current = { mode: "tray", trayItem: t, dur: t.duration, color: typeMap[t.typeId]?.color, title: t.title, moved: false, overTray: false, pointerId: e.pointerId };
    dragRef.current.originPoint={x:e.clientX,y:e.clientY};setDrag({ ids: [] });
    if(e.pointerType==='touch'&&window.innerWidth<720)setTrayHidden(true);
    addDragListeners();
  }

  function addDragListeners() {
    removeDragListeners();
    const cancel=e=>{if(e.type==='blur'||e.type==='resize'||e.pointerId===dragRef.current?.pointerId)cancelDrag();};
    dragListenersRef.current={move:onDragMove,up:onDragUp,cancel};
    window.addEventListener("pointermove", onDragMove);
    window.addEventListener("pointerup", onDragUp);
    window.addEventListener('pointercancel',cancel);window.addEventListener('lostpointercapture',cancel);
    window.addEventListener('blur',cancel);window.addEventListener('resize',cancel);
  }
  function removeDragListeners() {
    const h=dragListenersRef.current;if(!h)return;
    window.removeEventListener("pointermove", h.move);
    window.removeEventListener("pointerup", h.up);
    window.removeEventListener('pointercancel',h.cancel);window.removeEventListener('lostpointercapture',h.cancel);
    window.removeEventListener('blur',h.cancel);window.removeEventListener('resize',h.cancel);dragListenersRef.current=null;
  }

  function removeMarqueeListeners(){const h=marqueeListenersRef.current;if(!h)return;window.removeEventListener('pointermove',h.move);window.removeEventListener('pointerup',h.up);window.removeEventListener('pointercancel',h.cancel);window.removeEventListener('blur',h.cancel);marqueeListenersRef.current=null;}
  function cancelDrag(){dragRef.current=null;removeDragListeners();removeMarqueeListeners();trayResizeCleanupRef.current?.();setDrag(null);setGhosts(null);setResizeTip(null);setMarquee(null);}
  useEffect(()=>()=>cancelDrag(),[]);
  function onDragMove(e) {
    const d = dragRef.current; if (!d || (e.pointerId!=null && d.pointerId!=null && e.pointerId!==d.pointerId)) return;
    if(!d.moved&&d.originPoint&&Math.hypot(e.clientX-d.originPoint.x,e.clientY-d.originPoint.y)<6)return;
    d.moved = true;
    if (!d._mv) { d._mv = true; setDrag(dd => dd ? { ...dd, moving: true } : dd); }
    const di = pointerToDay(e.clientX);
    if(di<0 && (d.mode==='resize'||d.mode==='group')){d.live=null;setGhosts(null);setResizeTip(null);return;}
    const viewport=scrollRef.current?.getBoundingClientRect();
    if(viewport&&(d.mode==='resize'||d.mode==='group')&&(e.clientY<viewport.top||e.clientY>viewport.bottom)){d.live=null;setGhosts(null);setResizeTip(null);return;}
    const all = C.boardForDates(eventsRef.current,rulesRef.current,days.map(d=>d.iso));

    /* RESIZE */
    if (d.mode === "resize") {
      const t = C.snap(pointerToTime(e.clientY, di));
      let start = d.fixedStart, end = d.fixedEnd;
      if (d.edge === "top") {
        const lo = 0;
        start = C.clamp(t, lo, d.fixedEnd - C.MIN_DUR);
      } else {
        const hi = C.DAY_MIN;
        end = C.clamp(t, d.fixedStart + C.MIN_DUR, hi);
      }
      const dgi = dayIndexOf(d.date);
      setGhosts([{ di: dgi, start, end, valid: C.isFree(all,d.date,start,end,d.id), color: d.color, title: d.title }]);
      d.live = { start, end };
      const edgeTime = d.edge === "top" ? start : end;
      setResizeTip({ x: e.clientX, y: e.clientY, time: C.fmtTime(edgeTime), dur: C.fmtDur(end - start), edge: d.edge });
      return;
    }

    /* GROUP MOVE */
    if (d.mode === "group") {
      const pTime = pointerToTime(e.clientY, di);
      const newAnchorStart = C.snap(pTime - d.grabOffset);
      const deltaMin = C.clamp(newAnchorStart-d.anchorStart,-Math.min(...d.members.map(m=>m.start)),C.DAY_MIN-Math.max(...d.members.map(m=>m.end)));
      const deltaDay = C.clamp(di-d.anchorDi,-Math.min(...d.members.map(m=>m.di)),6-Math.max(...d.members.map(m=>m.di)));
      /* the whole group is in flight, so none of its members should block each
         other at their OLD spots — check fit against everything EXCEPT the
         moving group, then guard overlaps among the group's NEW positions */
      const allMinusGroup = all.filter(e => !d.ids.includes(e.id));
      const gh = []; let valid = true; const live = [];
      for (const m of d.members) {
        const ndi = C.clamp(m.di + deltaDay, 0, 6);
        const nStart = C.clamp(m.start + deltaMin, 0, C.DAY_MIN - m.dur);
        const nEnd = nStart + m.dur;
        const iso = days[ndi].iso;
        const fits = C.isFree(allMinusGroup, iso, nStart, nEnd, null) && !d.ids.some(other => other !== m.id && live.some(L => L.iso === iso && C.overlaps(nStart, nEnd, L.start, L.end)));
        if (!fits) valid = false;
        gh.push({ di: ndi, start: nStart, end: nEnd, valid: true, color: m.color, title: m.title });
        live.push({ id: m.id, iso, di: ndi, start: nStart, end: nEnd });
      }
      gh.forEach(g => g.valid = valid);
      setGhosts(gh);
      setResizeTip({ x: e.clientX, y: e.clientY, time: C.fmtTime(C.clamp(newAnchorStart, 0, C.DAY_MIN)), dur: d.members.length + " blocks", edge: "move" });
      d.live = { members: live, valid };
      return;
    }

    /* Calendar and tray blocks share the same section drop targets. */
    if (d.mode === "move" || d.mode === "tray") {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const secEl = el && el.closest(".cal-tray:not(.hidden) .tray-sec");
      if (secEl) {
        d.overSection = secEl.getAttribute("data-secid") || "__unsorted";
        d.overTray = d.mode === "move";
        d.live = null;
        setGhosts(null); setResizeTip(null);
        setDrag(dd => ({ ...dd, overSecId: d.overSection, armTray: d.overTray }));
        return;
      }
      d.overSection = null;
      setDrag(dd => (dd && dd.overSecId) ? { ...dd, overSecId: null } : dd);
    }

    /* MOVE / TRAY — tray hover? */
    const trayEl = document.querySelector(".cal-tray:not(.hidden) .tray-list");
    let overTray = false;
    if (trayEl) {
      const r = trayEl.getBoundingClientRect();
      overTray = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    }
    d.overTray = overTray && (d.mode === "move" || d.mode === "tray");
    if (d.overTray) { setGhosts(null); setResizeTip(null); setDrag(dd => ({ ...dd, armTray: true })); return; }
    setDrag(dd => dd && dd.armTray ? { ...dd, armTray: false } : dd);

    const cr=colRefs.current[di]?.getBoundingClientRect();
    if(!cr || e.clientY<Math.max(cr.top,scrollRef.current?.getBoundingClientRect().top||0) || e.clientY>Math.min(cr.bottom,scrollRef.current?.getBoundingClientRect().bottom||window.innerHeight)){d.live=null;setGhosts(null);setResizeTip(null);return;}
    const rawTime = pointerToTime(e.clientY, di);
    const startUnsnapped = d.mode === "move" ? rawTime - d.grabOffset : rawTime;
    let start = C.clamp(C.snap(startUnsnapped), 0, C.DAY_MIN - d.dur);
    let end = start + d.dur;
    const excl = d.mode === "move" ? d.id : null;
    const valid = C.isFree(all, days[di].iso, start, end, excl);
    setGhosts([{ di, start, end, valid, color: d.color, title: d.title }]);
    setResizeTip({ x: e.clientX, y: e.clientY, time: C.fmtTime(start), dur: valid ? C.fmtDur(end - start) : "no fit", edge: "move" });
    d.live = { di, start, end, valid };
  }

  function onDragUp(e) {
    if(e?.pointerId!=null && dragRef.current?.pointerId!=null && e.pointerId!==dragRef.current.pointerId)return;
    // Recompute from the release coordinates and live board, not the last move event.
    if(dragRef.current?.moved)onDragMove(e);
    removeDragListeners();
    const d = dragRef.current; dragRef.current = null;
    setDrag(null); setGhosts(null); setResizeTip(null);
    if (!d) return;
    if (d.moved) { clickTrackRef.current = { id: null, t: 0 }; }   // a real drag never counts as a rename click

    if(d.mode==='resize'){
      if(d.live)openResolverFor({mode:'move',id:d.id,title:d.title},d.date,d.live.start,d.live.end);return;
    }
    if(d.mode==='group'){
      if(!d.moved||!d.live)return;const intent={...d,members:d.live.members};
      const board=resolverBoard(intent,intent.members[0].iso),drops=intent.members.map(m=>({...eventsRef.current.find(x=>x.id===m.id),date:m.iso,start:m.start,end:m.end}));
      const plan=C.evaluatePlan(board,drops,{});if(plan.valid)commitPlan(plan,intent,intent.members[0].iso);else openGroupResolver(intent);return;
    }

    /* dropped on tray → park */
    if (d.overTray) {
      if(d.recurrenceEvent){toast('Recurring blocks stay in their routine; choose an occurrence move instead');return;}
      if (d.mode === "move") {
        const ev = eventsRef.current.find(x => x.id === d.id);
        if(ev && !C.canStash(ev)){toast("Pinned, read-only and Google blocks cannot be stashed");return;}
        if (ev) {
          const dur = ev.end - ev.start;
          /* if it's an unaltered copy of a locked tray block that's still
             there, don't duplicate it — just let it vanish back home */
          const twin = trayRef.current.find(t => t.locked && t.title === ev.title && t.duration === dur && t.typeId === ev.typeId && (t.notes || "") === (ev.notes || ""));
          setEvents(evs => evs.filter(x => x.id !== d.id),{stashIds:[d.id]});   // only the copy leaves; the locked tray block stays put, untouched
          if (twin) { toast('Already saved · "' + ev.title + '" is in the tray'); }
          else {
            const section = traySectionsRef.current.find(s => s.id === d.overSection);
            const item = { id: C.uid("t"), title: ev.title, duration: dur, typeId: ev.typeId, notes: ev.notes, sample:ev.sample, sectionId: section?.id || null };
            setTray(tr => [...tr, item]);
            if (section) setTraySections(ss => ss.map(s => s.id === section.id ? { ...s, collapsed: false } : s));
            else setUnsortedCollapsed(false);
            glowTray([item.id]);
            toast('"' + ev.title + '" saved to ' + (section?.name || "Unsorted"));
          }
        }
      } else { toast('"' + d.trayItem.title + '" is already in the tray'); }
      return;
    }

    if (d.mode === "tray" && d.moved && d.overSection != null) {
      const sid = d.overSection === "__unsorted" ? null : d.overSection;
      setTray(tr => tr.map(x => x.id === d.trayItem.id ? { ...x, sectionId: sid } : x));
      toast(sid ? "Moved to section" : "Moved to Unsorted");
      return;
    }
    if (d.mode === "tray" && !d.moved) return;
    if (!d.live || d.live.di == null) return;
    const iso = days[d.live.di].iso;
    if(d.recurrenceEvent){setRecurrenceMove({event:d.recurrenceEvent,target:{date:iso,start:d.live.start,end:d.live.end}});return;}

    const liveBoard=boardFor(iso);
    if(C.isFree(liveBoard,iso,d.live.start,d.live.end,d.mode==='move'?d.id:null)){commitPlace(d,iso,d.live.start,d.live.end);return;}

    /* invalid → resolver: stash-first when >2, else named two-block
       scootch / squeeze / swap */
    const res = C.resolveDrop(liveBoard, iso, d.live.start, d.dur, d.mode === "move" ? d.id : null);
    if (res.ok) return;
    const colEl = colRefs.current[d.live.di];                // anchor the popover beside the drop column
    const cr = colEl && colEl.getBoundingClientRect();
    resolveAtRef.current = { x: e.clientX, y: e.clientY, col: cr ? { left: cr.left, right: cr.right, top: cr.top, bottom: cr.bottom } : null };
    openCollision(res, d, iso);
  }

  function boardSignature(board) {
    return JSON.stringify(board.map(e => [e.id,e.date,e.start,e.end,e.title,e.typeId,e.notes,!!e.pinned,!!e.locked,!!e.recurring,!!e.gcal,!!e.readOnly]).sort((a,b)=>a[0].localeCompare(b[0])));
  }
  function resolverBoard(d, iso) {
    if(d.queue&&queueRef.current){const q=queueRef.current,job=q.jobs[q.cursor];let board=C.boardForDates(q.events,q.rules,[iso,job.source.date]);if(!job.source.ruleId&&!board.some(e=>e.id===job.source.id))board.push(job.source);return board.map(e=>e.id===job.source.id&&e.ruleId?{...e,recurring:false,locked:false}:e);}
    const originals = (d.mode === 'group' ? d.ids : [d.id]).map(id => eventsRef.current.find(e=>e.id===id)).filter(Boolean);
    return C.boardForDates(eventsRef.current,rulesRef.current,[iso,...originals.map(e=>e.date),...(d.members || []).map(e=>e.iso || e.date)]);
  }
  function evaluateOption(opt,d,iso,choices={}) {
    let drops;
    if (opt.drops) drops=opt.drops;
    else if(d.mode==='move') {
      const ev=d.queue?queueRef.current?.jobs[queueRef.current.cursor]?.target:eventsRef.current.find(e=>e.id===d.id);
      if(!ev)return {valid:false,errors:['The incoming block no longer exists'],result:[],steps:[],collisions:new Set()};
      drops=[{...ev,...d.patch,...(d.queue&&ev.ruleId?{recurring:false,locked:false}:{}),date:iso,start:opt.start,end:opt.end}];
    } else drops=[{id:d.dropId || (d.dropId=C.uid('ev')),date:iso,start:opt.start,end:opt.end,title:d.trayItem.title,typeId:d.trayItem.typeId,sample:d.trayItem.sample,notes:d.trayItem.notes || ''}];
    return C.evaluatePlan(resolverBoard(d,iso),drops,opt,choices);
  }
  function buildPreview(plan, activeTier = 0) {
    if(queueRef.current)plan=queuePreviewPlan(plan);
    const base=plan.previewBase||plan.base||eventsRef.current, incoming=new Set(plan.incomingIds || []), byDate={},revealedIds=new Set(plan.incomingIds||[]);
    const waiting=new Set();
    const staged=new Map();
    for(const move of plan.previewMoves||[])if(move.tier<=activeTier)staged.set(move.id,move);
    const day=iso=>byDate[iso] ||= {iso,pos:{},phantoms:[],removed:new Set(),collide:new Set(),liftIds:new Set(),incomingIds:incoming,stashIds:new Set(plan.stashIds||[])};
    for(const e of plan.result || []) {
      const p=day(e.date),original=base.find(b=>b.id===e.id && b.date===e.date);
      const shown=original&&!incoming.has(e.id)&&plan.previewMoves?.some(m=>m.id===e.id)?(staged.get(e.id)||original):e;
      if(original && C.geometry(shown)!==C.geometry(e))waiting.add(e.id);
      if(!original||C.geometry(original)!==C.geometry(shown))revealedIds.add(e.id);
      if(original)p.pos[e.id]={start:shown.start,end:shown.end};
      else p.phantoms.push({...e,color:typeMap[e.typeId]?.color || '#888',drop:incoming.has(e.id)});
    }
    for(const e of base)if(!plan.result.some(r=>r.id===e.id && r.date===e.date))day(e.date).removed.add(e.id);
    // Lift only the next obstruction in the visible, staged board. Future
    // destinations are not rendered: they would imply an unchosen whole-chain move.
    for(const p of Object.values(byDate)){
      const visible=base.filter(e=>e.date===p.iso&&!p.removed.has(e.id)).map(e=>({...e,...p.pos[e.id]})).concat(p.phantoms);
      for(const blocker of visible){
        if(!waiting.has(blocker.id))continue;
        const movers=visible.filter(e=>e.id!==blocker.id&&!waiting.has(e.id)&&revealedIds.has(e.id)&&C.overlaps(e.start,e.end,blocker.start,blocker.end));
        if(!movers.length)continue;
        p.liftIds.add(blocker.id);p.collide.add(blocker.id);revealedIds.add(blocker.id);
        movers.forEach(e=>p.collide.add(e.id));
      }
    }
    return {byDate,incomingIds:incoming,revealedIds,iso:plan.drops?.[0]?.date,dropId:plan.incomingIds?.[0],plan};
  }
  function closeResolver() {setCollision(null);setPreview(null);queueRef.current=null;setQueueState(null);resolvingRef.current=false;}
  function commitPlan(plan,d,iso) {
    const board=resolverBoard(d,iso);
    if(!plan.valid || boardSignature(board)!==boardSignature(plan.base)) {
      toast('The board changed — review the refreshed plan');
      if(d.mode==='group')openGroupResolver(d);else openResolverFor(d,iso,d.live?.start ?? plan.drops?.[0]?.start,d.live?.end ?? plan.drops?.[0]?.end);
      return false;
    }
    const check=C.validatePlan(board,plan.result,plan.incomingIds);
    if(!check.valid){toast(check.errors[0] || 'That plan no longer fits');return false;}
    if(d.queue){stageQueuePlan(plan,true);return true;}
    const stash=eventsRef.current.filter(e=>plan.stashIds.includes(e.id));
    const items=stash.filter(e=>!trayRef.current.some(t=>t.locked && t.title===e.title && t.duration===e.end-e.start && t.typeId===e.typeId && (t.notes||'')===(e.notes||'')))
      .map(e=>({id:C.uid('t'),title:e.title,duration:e.end-e.start,sample:e.sample,typeId:e.typeId,notes:e.notes||''}));
    const changed=new Set(plan.changedIds), result=new Map(plan.result.map(e=>[e.id,e]));
    let next=eventsRef.current.filter(e=>!plan.stashIds.includes(e.id)).map(e=>changed.has(e.id) || (d.patch&&e.id===d.id) ? {...e,...(e.id===d.id?d.patch:{}),date:result.get(e.id).date,start:result.get(e.id).start,end:result.get(e.id).end} : e);
    for(const e of plan.result)if(!e.recurring && !next.some(b=>b.id===e.id))next.push(e);
    setEvents(next,{stashIds:plan.stashIds});
    if(items.length){setTray(tr=>[...tr,...items]);setTrayHidden(false);setUnsortedCollapsed(false);glowTray(items.map(t=>t.id));}
    consumeTray(d);
    if(d.proposalId)setProposals(ps=>ps.filter(p=>p.id!==d.proposalId));
    closeResolver();toast('Placed · '+plan.changedIds.length+' block'+(plan.changedIds.length===1?'':'s')+' updated');
    return true;
  }
  function commitPlace(d,iso,start,end) {
    d={...d,dropId:d.dropId || C.uid('ev'),live:{...(d.live||{}),start,end}};
    const plan=evaluateOption({kind:'place',start,end},d,iso);
    if(plan.valid)return commitPlan(plan,d,iso);
    return openResolverFor(d,iso,start,end);
  }
  function openCollision(res,d,iso) {
    d={...d,dropId:d.dropId || C.uid('ev')};
    const board=resolverBoard(d,iso);
    const fresh=d.mode==='group' ? C.resolveGroup(board,d.members.map(m=>({...eventsRef.current.find(e=>e.id===m.id),date:m.iso,start:m.start,end:m.end}))) : C.resolveDrop(board,iso,d.live?.start ?? res.start,d.dur,d.mode==='move'?d.id:null);
    setCollision({res:fresh,iso,_d:d,at:resolveAtRef.current,signature:boardSignature(board),selected:null,choices:{},active:0,plan:null,forecast:null,config:{}});
    resolvingRef.current=true;setPreview(d.queue?buildPreview(queuePreviewPlan(null)):null);
  }
  function openResolverFor(spec,iso,start,end) {
    if(!spec.queue){const recurring=spec.mode==='move'&&C.findOccurrence(rulesRef.current,spec.id);if(recurring){setRecurrenceMove({event:recurring,target:{date:iso,start,end}});return false;}}
    const d={...spec,dur:end-start,dropId:spec.dropId || C.uid('ev'),title:spec.title || spec.trayItem?.title,live:{di:dayIndexOf(iso),start,end}};
    const board=resolverBoard(d,iso),res=C.resolveDrop(board,iso,start,end-start,spec.mode==='move'?spec.id:null);
    if(res.ok)return commitPlace(d,iso,res.start,res.end);
    if(spec.mode==='move' && !spec.queue && !C.canMove(eventsRef.current.find(e=>e.id===spec.id),true)){toast('Unpin this block before moving it');return false;}
    if(!days.some(day=>day.iso===iso)){setWeekOffset(weekOffsetFor(C.dateFromIso(iso)));setViewMode('week');}
    const col=colRefs.current[dayIndexOf(iso)],r=col?.getBoundingClientRect();
    resolveAtRef.current={x:r?.right ?? 100,y:r ? Math.max(80,Math.min(r.top+start*C.PX_PER_MIN,window.innerHeight-240)) : 130};
    openCollision(res,d,iso);return false;
  }
  function openGroupResolver(d) {
    const iso=d.members[0].iso;
    const board=resolverBoard(d,iso),drops=d.members.map(m=>({...eventsRef.current.find(e=>e.id===m.id),date:m.iso,start:m.start,end:m.end}));
    openCollision(C.resolveGroup(board,drops),d,iso);
  }
  function applyResolution(opt,d,iso) {
    const plan=evaluateOption(opt,d,iso);
    if(!plan.valid){toast(plan.errors[0] || 'This plan cannot fit');return false;}
    if(collision && collision.signature!==boardSignature(resolverBoard(d,iso))){d.mode==='group'?openGroupResolver(d):openResolverFor(d,iso,d.live.start,d.live.end);toast('The board changed — choose again');return false;}
    if(!plan.steps.length)return commitPlan(plan,d,iso);
    setCollision(c=>({...c,selected:opt,plan,forecast:null,choices:{},active:1}));setPreview(buildPreview(plan,1));
    return true;
  }
  function chooseTier(index,choice) {
    const c=collision;if(!c?.selected)return;
    if(c.signature!==boardSignature(resolverBoard(c._d,c.iso))){c._d.mode==='group'?openGroupResolver(c._d):openResolverFor(c._d,c.iso,c._d.live.start,c._d.live.end);toast('The board changed — review the new plan');return;}
    const step=c.plan.steps[index],choices={};
    c.plan.steps.slice(0,index).forEach(s=>{if(c.choices[s.key])choices[s.key]=c.choices[s.key];});
    choices[step.key]=choice;
    const plan=evaluateOption(c.selected,c._d,c.iso,choices);
    if(!plan.valid){toast(plan.errors[0] || 'That direction is blocked');return;}
    if(plan.steps.every(s=>choices[s.key])){commitPlan(plan,c._d,c.iso);return;}
    const next=plan.steps.findIndex(s=>!choices[s.key])+1;
    setCollision({...c,choices,plan,active:next});setPreview(buildPreview(plan,next));
  }
  function previewCollision(opt) {
    if(!collision)return;const plan=evaluateOption(opt,collision._d,collision.iso);
    if(!plan.valid){setPreview(null);return;}
    setPreview(buildPreview(plan));setCollision(c=>({...c,forecast:plan}));
  }
  function previewTier(index,choice) {
    const c=collision;if(!c?.selected)return;const choices={};
    c.plan.steps.slice(0,index).forEach(s=>{if(c.choices[s.key])choices[s.key]=c.choices[s.key];});
    choices[c.plan.steps[index].key]=choice;
    const plan=evaluateOption(c.selected,c._d,c.iso,choices);
    if(plan.valid)setPreview(buildPreview(plan,index+1));
  }
  function clearPreview() {setPreview(collision?.plan ? buildPreview(collision.plan,collision.active) : queueRef.current?buildPreview(queuePreviewPlan(null)):null);setCollision(c=>c ? {...c,forecast:null} : c);}
  function goToTier(t) {if(!collision)return;setCollision({...collision,active:t});setPreview(collision.plan ? buildPreview(collision.plan,t) : queueRef.current?buildPreview(queuePreviewPlan(null)):null);}
  function refineResolution(config) {
    const c=collision;if(!c || c._d.mode==='group')return;
    const board=resolverBoard(c._d,c.iso),res=C.resolveDrop(board,c.iso,c._d.live.start,c._d.dur,c._d.mode==='move'?c._d.id:null,config);
    setCollision({...c,res,config,selected:null,choices:{},plan:null,forecast:null,active:0});setPreview(queueRef.current?buildPreview(queuePreviewPlan(null)):null);
  }

  /* A local transaction: each accepted resolver plan stages into a private board.
     The public board, undo history, autosave and sync outbox change only at Apply all. */
  const workspaceSignature=()=>JSON.stringify([eventsRef.current,rulesRef.current,trayRef.current,typesRef.current]);
  function queuePreviewPlan(plan) {
    const q=queueRef.current;if(!q)return plan;
    const dates=[...new Set([...days.map(d=>d.iso),...q.jobs.flatMap(j=>[j.source.date,j.target.date])])];
    const staged=plan?C.applyWorkspacePlan(q.events,q.rules,q.tray,plan):q;
    const result=C.boardForDates(staged.events,staged.rules,dates);
    // Later native placements are not part of this decision yet. Keep their
    // real source blocks visible rather than making the whole queue disappear.
    for(const job of q.jobs.slice(q.cursor))if(!job.source.ruleId&&!result.some(e=>e.id===job.source.id))result.push(job.source);
    const collisions=new Set([...(plan?.collisions||[]),...C.collisionGroups(result).flatMap(group=>group.map(e=>e.id))]);
    return {...(plan||{}),result,previewBase:C.boardForDates(eventsRef.current,rulesRef.current,dates),incomingIds:q.jobs.map(j=>j.source.id),stashIds:[...new Set([...(q.stashIds||[]),...(plan?.stashIds||[])])],steps:plan?.steps||[],collisions};
  }
  function queueSnapshot(q){return {events:q.events,rules:q.rules,tray:q.tray,cursor:q.cursor,stashIds:q.stashIds.slice()};}
  function stageQueuePlan(plan,manual=false) {
    const q=queueRef.current;if(!q)return;
    if(manual)q.history.push(queueSnapshot(q));
    Object.assign(q,C.applyWorkspacePlan(q.events,q.rules,q.tray,plan));q.stashIds=[...new Set([...q.stashIds,...plan.stashIds])];q.cursor++;
    if(manual)advanceQueue();
  }
  function advanceQueue() {
    const q=queueRef.current;if(!q)return;
    setCollision(null);setPreview(null);resolvingRef.current=true;
    while(q.cursor<q.jobs.length){
      const job=q.jobs[q.cursor],d={mode:'move',id:job.source.id,title:job.target.title,queue:true,dur:job.target.end-job.target.start,live:{start:job.target.start,end:job.target.end}},iso=job.target.date;
      const plan=evaluateOption({kind:'place',start:job.target.start,end:job.target.end},d,iso);
      if(plan.valid){stageQueuePlan(plan);continue;}
      setQueueState({...q,done:false});openResolverFor(d,iso,job.target.start,job.target.end);return;
    }
    q.done=true;setQueueState({...q});setPreview(buildPreview(queuePreviewPlan(null)));setCollision(null);
  }
  function startQueue(jobs,proposedRules=rulesRef.current,details={}) {
    if(resolvingRef.current||dragRef.current){toast('Finish the current placement first');return false;}
    if(!jobs.length){toast('Nothing changed');return false;}
    const ids=new Set(jobs.map(j=>j.source.id));
    if(ids.size!==jobs.length||jobs.length>2000){toast('A queue needs unique blocks and at most 2,000 placements');return false;}
    if(jobs.some(j=>(!C.canMove(j.source,true)&&!(j.source.ruleId&&!j.source.pinned))||!C.validDate(j.target.date)||!Number.isInteger(j.target.start)||!Number.isInteger(j.target.end)||j.target.start<0||j.target.end>1440||j.target.end<=j.target.start)){toast('A queued placement is fixed or has an invalid time');return false;}
    queueRef.current={events:eventsRef.current.filter(e=>!ids.has(e.id)),rules:proposedRules,tray:trayRef.current,jobs,cursor:0,history:[],stashIds:[],baseline:workspaceSignature(),...details};
    advanceQueue();return true;
  }
  function queueMoves(moves) {
    if(!Array.isArray(moves)||!moves.length||moves.length>2000)return {ok:false,reason:'Supply 1–2,000 block placements'};
    const jobs=moves.map(m=>{const source=eventsRef.current.find(e=>e.id===m.id);return {source,target:source?{...source,date:m.date,start:m.start,end:m.end??m.start+source.end-source.start}:null};});
    if(jobs.some(j=>!j.source))return {ok:false,reason:'A block no longer exists'};
    return {ok:startQueue(jobs),staged:true};
  }
  function chooseRecurringMove(target,scope) {
    const req=recurrenceMove;if(!req)return;
    try{const plan=C.prepareRecurringMove(eventsRef.current,rulesRef.current,req.event,target,scope,preferencesRef.current.horizonDays);setRecurrenceMove(null);startQueue(plan.jobs,plan.rules,{scope,checkedThrough:plan.checkedThrough});}catch(e){toast(e.message);}
  }
  function backQueue() {
    const q=queueRef.current,previous=q?.history.pop();if(!previous)return;
    Object.assign(q,previous,{done:false});advanceQueue();
  }
  function commitQueue() {
    const q=queueRef.current;if(!q?.done)return false;
    if(q.baseline!==workspaceSignature()){closeResolver();toast('The workspace changed. Nothing in the queue was applied; review it again.');return false;}
    try{const valid=C.validateState({...snapOf(),events:q.events,rules:q.rules,tray:q.tray});setEvents(valid.events,{stashIds:q.stashIds});setRules(valid.rules);setTray(valid.tray);if(q.stashIds.length)setTrayHidden(false);closeResolver();toast('Applied '+q.jobs.length+' placement(s) · one Undo restores the whole queue');return true;}catch(e){toast(e.message);return false;}
  }
  function reviewClashes() {
    const candidates=[...new Map(visibleClashes.flatMap(group=>group.filter(e=>C.canMove(e,true))).map(e=>[e.id,e])).values()];
    if(!candidates.length){toast('These overlaps contain only fixed blocks. Unpin a block, edit the routine, or change the read-only event at its source.');return;}
    startQueue(candidates.map(e=>({source:e,target:{...e}})),rulesRef.current,{review:true});
  }

  /* ============================================================
     MARQUEE (rubber-band) SELECT — starts on empty grid
     ============================================================ */
  function startBlock(date=visibleDay(),minute=540){
    if(resolvingRef.current||dragRef.current||document.querySelector('[role="dialog"]'))return;
    const start=C.clamp(C.snap(minute),0,1425);
    setCtx(null);setSelectedIds([]);setSelectedTrayId(null);
    setNewBlock({date,start,end:Math.min(1440,start+60),title:'',notes:'',typeId:typesRef.current[0].id});
  }
  function createAt(e,di){
    if(e.target!==e.currentTarget||e.shiftKey||e.ctrlKey||e.metaKey)return;
    startBlock(days[di].iso,(e.clientY-e.currentTarget.getBoundingClientRect().top)/C.PX_PER_MIN);
  }
  function onColPointerDown(e, di) {
    if(e.pointerType==='touch'||resolvingRef.current)return;
    if (e.button !== 0) return;
    if (e.target.closest(".cal-ev")) return;   // a real block — not empty space
    setEditingTitleId(null); setCtx(null);
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    const baseSel = additive ? selRef.current.slice() : [];
    const m = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, base: baseSel, moved: false };
    removeMarqueeListeners();
    dragRef.current = { mode: "marquee", m, pointerId:e.pointerId };
    marqueeListenersRef.current={move:onMarqueeMove,up:onMarqueeUp,cancel:cancelDrag};
    setMarquee({ x0: m.x0, y0: m.y0, x1: m.x1, y1: m.y1 });
    window.addEventListener("pointermove", onMarqueeMove);
    window.addEventListener("pointerup", onMarqueeUp);
    window.addEventListener('pointercancel',cancelDrag);window.addEventListener('blur',cancelDrag);
  }
  function onMarqueeMove(e) {
    const d = dragRef.current; if (!d || d.mode !== "marquee" || e.pointerId!==d.pointerId) return;
    const m = d.m; m.x1 = e.clientX; m.y1 = e.clientY; m.moved = true;
    setMarquee({ x0: m.x0, y0: m.y0, x1: m.x1, y1: m.y1 });
    const L = Math.min(m.x0, m.x1), R = Math.max(m.x0, m.x1), T = Math.min(m.y0, m.y1), B = Math.max(m.y0, m.y1);
    const hits = [];
    document.querySelectorAll(".cal-ev[data-evid]").forEach(el => {
      const id = el.getAttribute("data-evid");
      if (id.startsWith("rule:")) return;               // can't select locked blocks
      const b = el.getBoundingClientRect();
      if (b.left < R && b.right > L && b.top < B && b.bottom > T) hits.push(id);
    });
    const merged = m.base.slice();
    hits.forEach(id => { if (!merged.includes(id)) merged.push(id); });
    setSelectedIds(merged);
  }
  function onMarqueeUp(e) {
    if(e?.pointerId!==dragRef.current?.pointerId)return;
    removeMarqueeListeners();
    const d = dragRef.current; dragRef.current = null;
    if (d && d.mode === "marquee" && !d.m.moved) { setSelectedIds([]); setSelectedTrayId(null); }   // bare click clears selection + sits
    setMarquee(null);
  }

  /* ============================================================
     KEYBOARD — copy / paste / delete / escape
     ============================================================ */
  useEffect(() => {
    const onKey = (e) => {
      const tag = (document.activeElement && document.activeElement.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      /* while a resolver is deciding, the keyboard must not mutate the board —
         a cascade pause holds a working snapshot, and a delete/paste landing
         mid-decision would be silently fought over on commit */
      if (resolvingRef.current && e.key !== "Escape") return;
      if(document.querySelector('[role="dialog"]') && e.key!=="Escape")return;
      const meta = e.metaKey || e.ctrlKey;
      if(!meta&&!e.altKey&&e.key?.toLowerCase()==='n'&&viewMode==='week'){e.preventDefault();startBlock();return;}
      const sel = selRef.current;
      if (e.key === "Escape") { cancelDrag(); closeResolver(); setSelectedIds([]); setSelectedTrayId(null); setCtx(null); setMarquee(null); return; }
      if (meta && (e.key === "z" || e.key === "Z")) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (meta && (e.key === "y" || e.key === "Y")) { e.preventDefault(); redo(); return; }
      if (meta && (e.key === "c" || e.key === "C")) {
        if (!sel.length) return;
        clipboardRef.current = sel.map(id => eventsRef.current.find(x => x.id === id)).filter(Boolean)
          .map(ev => ({ di: dayIndexOf(ev.date), start: ev.start, end: ev.end, title: ev.title, typeId: ev.typeId, sample:ev.sample, notes: ev.notes }));
        toast(clipboardRef.current.length + " copied");
        e.preventDefault(); return;
      }
      if (meta && (e.key === "v" || e.key === "V")) {
        const clip = clipboardRef.current; if (!clip.length) return;
        e.preventDefault();
        const pointer=pastePointerRef.current,di=pointer?pointerToDay(pointer.x):-1;
        const hit=pointer&&document.elementFromPoint(pointer.x,pointer.y);
        if(di<0 || !hit?.closest('.cal-col')){toast('Point at a time on the week grid to paste');return;}
        const anchor=clip.slice().sort((a,b)=>a.di-b.di||a.start-b.start)[0];
        const time=C.snap(pointerToTime(pointer.y,di));
        const copies=clip.map(c=>{
          const day=di+c.di-anchor.di,start=time+c.start-anchor.start;
          return {id:C.uid('ev'),date:days[day]?.iso,start,end:start+c.end-c.start,title:c.title,typeId:c.typeId,sample:c.sample,notes:c.notes||''};
        });
        if(copies.some(c=>!c.date||c.start<0||c.end>C.DAY_MIN)){toast('The copied group will not fit within these days and hours');return;}
        const working=eventsRef.current.concat(recurring);let conflict=false;
        for(const copy of copies){if(!C.isFree(working,copy.date,copy.start,copy.end,null))conflict=true;working.push(copy);}
        if(conflict)startQueue(copies.map(copy=>({source:copy,target:{...copy}})));
        else {setEvents(evs=>[...evs,...copies]);setSelectedIds(copies.map(c=>c.id));toast(`${copies.length} pasted`);}
        e.preventDefault(); return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (!sel.length) return;
        const kill = sel.filter(id => { const g = eventsRef.current.find(x => x.id === id); return g && C.canStash(g); });
        const skippedG = sel.length - kill.length;
        if (kill.length) setEvents(evs => evs.filter(x => !kill.includes(x.id)));
        setSelectedIds([]);
        toast((kill.length ? kill.length + (kill.length === 1 ? " block deleted" : " blocks deleted") : "") + (skippedG ? `${kill.length ? " · " : ""}Pinned and Google events cannot be deleted here` : ""));
        e.preventDefault(); return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [days, recurring,viewMode]);

  /* Esc closes whichever modal is open (the context menu handles its own) */
  const resolvingRef = useRef(false);
  useEffect(() => { resolvingRef.current = !!(collision||queueState); }, [collision,queueState]);
  useEffect(() => {
    if (!(editId || settingsOpen || rulesOpen || editTrayId || collision || queueState)) return;
    const onEsc = (e) => {
      if (e.key !== "Escape") return;
      setEditId(null); setSettingsOpen(false); setRulesOpen(false); setEditTrayId(null); closeResolver();
      setPreview(null);   // a hovered option's ghost preview must not outlive the popover
    };
    document.addEventListener("keydown", onEsc);
    return () => document.removeEventListener("keydown", onEsc);
  }, [editId, settingsOpen, rulesOpen, editTrayId, collision,queueState]);

  /* nearest workable slot at-or-after `start`, else anywhere in the day —
     or NULL when the day truly has no room. Never returns an overlapping
     position; callers route the no-fit case to the tray instead. */
  function freeSlot(evList, iso, start, dur) {
    const gs = C.gaps(evList, iso, null);
    for (const g of gs) { const s = C.snap(Math.max(g[0], start)); if (s >= g[0] && g[1] - s >= dur) return s; }
    for (const g of gs) { const s = C.snap(g[0]) >= g[0] ? C.snap(g[0]) : g[0]; if (g[1] - s >= dur) return s; }
    return null;
  }

  /* ---------- selection ---------- */
  function selectEvent(id, e) {
    if(resolvingRef.current)return;
    const additive = multiSelect || (e && (e.shiftKey || e.metaKey || e.ctrlKey));
    if (additive) { clickTrackRef.current = { id: null, t: 0 }; setSelectedIds(cur => cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]); return; }
    const now = Date.now(); const ct = clickTrackRef.current;
    const soloNow = selRef.current.length === 1 && selRef.current[0] === id;
    /* deliberate second slow click on the same, already-selected block → rename */
    if (!id.startsWith('rule:')&&e?.pointerType!=='touch'&&ct.id === id && soloNow && now - ct.t >= 350 && now - ct.t <= 900) {
      clickTrackRef.current = { id: null, t: 0 };
      setEditingTitleId(id);
      return;
    }
    clickTrackRef.current = { id, t: now };
    setEditingTitleId(null);
    setSelectedIds([id]);
  }
  function openEvent(id) {if(resolvingRef.current){toast('Finish this placement before editing');return;}const recurring=C.findOccurrence(rulesRef.current,id);if(recurring){setRecurrenceMove({event:recurring});return;}if(eventsRef.current.find(e=>e.id===id)?.readOnly){toast('This Google span is read-only · edit it in Google Calendar');return;} setEditId(id); }
  const clearSel = () => { setSelectedIds([]); setEditingTitleId(null); };

  /* ---------- event ops ---------- */
  function togglePin(id){if(resolvingRef.current){toast('Finish this resolver before changing pins');return;}const occurrence=C.findOccurrence(rulesRef.current,id);if(occurrence){setRules(C.setException(rulesRef.current,occurrence,{pinned:!occurrence.pinned}));return;}setEvents(es=>es.map(e=>e.id===id&&!e.recurring&&!e.readOnly?{...e,pinned:!e.pinned}:e));}
  function keyboardMove(id,key){
    if(resolvingRef.current)return;
    const ids=selRef.current.length>1&&selRef.current.includes(id)?selRef.current:[id];
    const originals=ids.map(id=>eventsRef.current.find(e=>e.id===id)||C.findOccurrence(rulesRef.current,id));
    if(originals.some(e=>!C.canMove(e,true)&&!(e?.ruleId&&!e.pinned))){toast('Unpin the selected blocks first');return;}
    const shift=key==='ArrowLeft'?-1:key==='ArrowRight'?1:0,delta=key==='ArrowUp'?-C.SNAP:key==='ArrowDown'?C.SNAP:0;
    const targets=originals.map(e=>({...e,date:C.addDays(e.date,shift),start:e.start+delta,end:e.end+delta}));
    if(targets.some(e=>e.start<0||e.end>1440)){toast('Keep the group inside the day');return;}
    if(targets.length===1){const e=targets[0];openResolverFor({mode:'move',id:e.id,title:e.title},e.date,e.start,e.end);return;}
    if(originals.some(e=>e.ruleId)){toast('Move recurring occurrences individually to choose their scope');return;}
    const d={mode:'group',ids:ids.slice(),members:targets.map(e=>({id:e.id,iso:e.date,start:e.start,end:e.end}))},board=resolverBoard(d,targets[0].date),plan=C.evaluatePlan(board,targets,{});
    if(plan.valid)commitPlan(plan,d,targets[0].date);else openGroupResolver(d);
  }
  const commitTitle = (id, title) => { setEvents(evs => evs.map(x => x.id === id&&!x.readOnly ? { ...x, title } : x)); toast("Renamed"); };
  function onContextEvent(e, id) {
    if (id.startsWith("rule:")) { setRulesOpen(true); return; }
    if(eventsRef.current.find(e=>e.id===id)?.readOnly){toast('This Google span is read-only · edit it in Google Calendar');return;}
    if (!selRef.current.includes(id)) setSelectedIds([id]);
    setCtx({ x: e.clientX, y: e.clientY, id });
  }

  function ctxAction(action, arg) {
    const id = ctx.id; const ev = events.find(x => x.id === id);
    const group = selRef.current.length > 1 && selRef.current.includes(id) ? selRef.current : [id];
    if (action === "type") { setEvents(evs => evs.map(x => group.includes(x.id) ? { ...x, typeId: arg } : x)); setCtx(null); toast("Colour set · " + (typeMap[arg]?.name || "")); return; }
    if (action === "rename") { setCtx(null); setSelectedIds([id]); setEditingTitleId(id); return; }
    if (action === "edit") { setCtx(null); setEditId(id); return; }
    if (action === "duplicate") {
      const working = events.slice(); const newIds = []; const trayed = [];
      group.forEach(gid => {
        const g = events.find(x => x.id === gid); if (!g) return;
        const dur = g.end - g.start;
        const slot = freeSlot(C.boardForDates(working,rulesRef.current,[g.date]), g.date, g.end, dur);
        if (slot == null) { trayed.push({ id: C.uid("t"), title: g.title, duration: dur, typeId: g.typeId, sample:g.sample, notes: g.notes || "" }); return; }
        const ne = { ...delink(g), id: C.uid("ev"), start: slot, end: slot + dur };
        working.push(ne); newIds.push(ne.id);
      });
      if (newIds.length) { setEvents(working); setSelectedIds(newIds); }
      if (trayed.length) { setTray(tr => [...tr, ...trayed]); setTrayHidden(false); glowTray(trayed.map(t => t.id)); }
      setCtx(null); toast(`Duplicated${trayed.length ? ` · ${trayed.length} to tray (no room)` : ""}`);
      return;
    }
    if (action === "tray") {
      /* Google-linked blocks can't be stashed — the real event lives on at
         Google and would re-appear on the next refresh as a duplicate */
      const gEvs = group.map(gid => events.find(x => x.id === gid)).filter(Boolean);
      const stashable = gEvs.filter(C.canStash), skippedG = gEvs.length - stashable.length;
      const stashIds = stashable.map(g => g.id);
      const items = stashable.map(g => ({ id: C.uid("t"), title: g.title, duration: g.end - g.start, typeId: g.typeId, sample:g.sample, notes: g.notes }));
      if (items.length) {
        setTray(tr => [...tr, ...items]); setEvents(evs => evs.filter(x => !stashIds.includes(x.id)),{stashIds});
        setTrayHidden(false); setUnsortedCollapsed(false); glowTray(items.map(i => i.id));
      }
      setSelectedIds([]); setCtx(null);
      toast((items.length ? (items.length === 1 ? '"' + items[0].title + '" parked' : items.length + " parked in tray") : "") + (skippedG ? `${items.length ? " · " : ""}${skippedG} Google event${skippedG === 1 ? "" : "s"} stay${skippedG === 1 ? "s" : ""} (unstash-able)` : ""));
      return;
    }
    if (action === "delete") {
      const kill = group.filter(gid => { const g = events.find(x => x.id === gid); return g && C.canStash(g); });
      const skippedG = group.length - kill.length;
      if (kill.length) setEvents(evs => evs.filter(x => !kill.includes(x.id)));
      setSelectedIds([]); setCtx(null);
      toast((kill.length ? (kill.length === 1 ? "Deleted" : kill.length + " deleted") : "") + (skippedG ? `${kill.length ? " · " : ""}Pinned and Google events cannot be deleted here` : ""));
      return;
    }
    if(["split","stretch"].includes(action) && !C.canMove(ev,true)){setCtx(null);toast("Unpin this block first");return;}
    if (action === "split") {
      const g = events.find(x => x.id === id);
      const mid = C.snap(g.start + (g.end - g.start) / 2);
      if (mid - g.start < C.MIN_DUR || g.end - mid < C.MIN_DUR) { toast("Too short to split"); setCtx(null); return; }
      /* first half keeps the Google link (a sync SHRINKS the real event — the
         honest mapping); the second half becomes a NEW local block. Sharing one
         gid would make both halves fight over the same real event. */
      setEvents(evs => evs.flatMap(x => x.id === id
        ? [{ ...x, end: mid }, { ...delink(x), id: C.uid("ev"), start: mid }]
        : [x]));
      setCtx(null); toast("Split in two");
      return;
    }
    if (action === "stretch") {
      const after = boardFor(ev.date).filter(e => e.date === ev.date && e.id !== id && e.start >= ev.end).sort((a, b) => a.start - b.start);
      const limit = after.length ? after[0].start : C.DAY_MIN;
      if (limit > ev.end) { setEvents(evs => evs.map(x => x.id === id ? { ...x, end: limit } : x)); toast("Stretched to " + C.fmtTime(limit)); }
      else toast("No room to stretch");
      setCtx(null); return;
    }
    if (action === "sweep") {
      /* sweep STASHES (recoverable), never deletes — Google events stay put */
      const swept = events.filter(e => e.date === ev.date && C.canStash(e));
      const items = swept.map(g => ({ id: C.uid("t"), title: g.title, duration: g.end - g.start, typeId: g.typeId, sample:g.sample, notes: g.notes || "" }));
      if (items.length) {
        setTray(tr => [...tr, ...items]); setTrayHidden(false); setUnsortedCollapsed(false); glowTray(items.map(i => i.id));
        setEvents(evs => evs.filter(e => !swept.some(s=>s.id===e.id)));
      }
      setSelectedIds([]); setCtx(null);
      toast("Swept " + items.length + (items.length === 1 ? " block" : " blocks") + " into the tray");
      return;
    }
  }

  /* ---------- tray ops ---------- */
  const addTrayBlock = () => {
    const t = { id: C.uid("t"), title: "New block", duration: 60, typeId: types[0].id, notes: "" };
    setTray(tr => [...tr, t]); setSelectedTrayId(t.id);
    toast("Block added · green bands show where it sits");
  };
  const selectTray = (id) => setSelectedTrayId(cur => cur === id ? null : id);
  const removeTray = (id) => { setTray(tr => tr.filter(x => x.id !== id)); if (selectedTrayId === id) setSelectedTrayId(null); };
  const toggleTrayLock = (id) => setTray(tr => tr.map(x => x.id === id ? { ...x, locked: !x.locked } : x));
  function consumeTray(d) {
    if (d.mode !== "tray") return;
    if (!d.trayItem.locked) { setTray(tr => tr.filter(x => x.id !== d.trayItem.id)); setSelectedTrayId(null); }
    /* an AI place-proposal rides the tray path with trayItem.id === proposal id —
       the moment its placement commits, the ghost has done its job */
    setProposals(ps => ps.some(p => p.id === d.trayItem.id) ? ps.filter(p => p.id !== d.trayItem.id) : ps);
  }

  /* ---------- tray sections ---------- */
  const addSection = () => setTraySections(s => [...s, { id: C.uid("sec"), name: "New section", collapsed: false }]);
  const renameSection = (id, name) => setTraySections(s => s.map(x => x.id === id ? { ...x, name } : x));
  const toggleSection = (id) => setTraySections(s => s.map(x => x.id === id ? { ...x, collapsed: !x.collapsed } : x));
  const deleteSection = (id) => { setTray(tr => tr.map(t => t.sectionId === id ? { ...t, sectionId: null } : t)); setTraySections(s => s.filter(x => x.id !== id)); toast("Section removed · blocks moved to Unsorted"); };

  /* ---------- tray resize (drag left edge) ---------- */
  const trayResizeCleanupRef=useRef(null);
  function trayResizeStart(e) {
    if(e.button!==0)return;
    trayResizeCleanupRef.current?.();
    e.preventDefault();
    const startX = e.clientX, startW = trayWidth, pointerId=e.pointerId;
    const move = ev => {if(ev.pointerId===pointerId)setTrayWidth(C.clamp(startW + (startX - ev.clientX), 220, 560));};
    const stop = () => {
      window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);
      window.removeEventListener('pointercancel',up);window.removeEventListener('lostpointercapture',up);window.removeEventListener('blur',stop);window.removeEventListener('resize',stop);
      window.removeEventListener('keydown',escape);trayResizeCleanupRef.current=null;
    };
    const up=ev=>{if(ev.pointerId===pointerId)stop();},escape=ev=>{if(ev.key==='Escape')stop();};
    trayResizeCleanupRef.current=stop;
    window.addEventListener('pointermove',move);window.addEventListener('pointerup',up);
    window.addEventListener('pointercancel',up);window.addEventListener('lostpointercapture',up);window.addEventListener('blur',stop);window.addEventListener('resize',stop);window.addEventListener('keydown',escape);
  }

  /* ---------- fit bands ---------- */
  const fitBands = useMemo(() => {
    let dur = null;
    if (selectedTrayId) { const t = tray.find(x => x.id === selectedTrayId); if (t) dur = t.duration; }
    if (!dur && drag && dragRef.current && dragRef.current.mode === "tray") dur = dragRef.current.dur;
    if (!dur) return null;
    return days.map(d => ({ fit: C.fitBands(allEvents, d.iso, dur, null), noFit: C.noFitBands(allEvents, d.iso, dur, null) }));
  }, [selectedTrayId, tray, allEvents, days, drag]);

  /* keep the current-time line live — re-read the clock every 30s */
  const [nowMin, setNowMin] = useState(() => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); });
  useEffect(() => {
    const id = setInterval(() => { const n = new Date(); setNowMin(n.getHours() * 60 + n.getMinutes()); }, 30000);
    return () => clearInterval(id);
  }, []);
  const nowPos = useMemo(() => {
    const di = days.findIndex(d => d.iso === todayIso);
    if (di < 0) return null;
    return { di, min: nowMin };
  }, [days, todayIso, nowMin]);

  const dragIds = drag && drag.moving ? drag.ids : [];

  /* Local lifecycle: offline shell, app-open reminders, and a truthful exit guard. */
  useEffect(()=>{
    const changed=()=>setIsOnline(navigator.onLine!==false);
    window.addEventListener('online',changed);window.addEventListener('offline',changed);
    return()=>{window.removeEventListener('online',changed);window.removeEventListener('offline',changed);};
  },[]);
  useEffect(()=>{
    if(typeof navigator==='undefined'||!navigator.serviceWorker){setOfflineStatus('Offline installation is unavailable in this browser. Use localhost or HTTPS.');return;}
    let alive=true;const status=t=>{if(alive)setOfflineStatus(t);};
    (async()=>{try{
      if(!preferences.offlineEnabled){
        const expected=new URL('sw.js',window.location.href).href;
        for(const r of await navigator.serviceWorker.getRegistrations())if([r.active,r.waiting,r.installing].some(w=>w?.scriptURL===expected))await r.unregister();
        const prefix='chronoblocks-shell-'+encodeURIComponent(new URL('./',window.location.href).pathname)+'-';
        if(typeof caches!=='undefined')for(const key of await caches.keys())if(key.startsWith(prefix))await caches.delete(key);
        status('Offline app storage is off. Calendar data is untouched.');return;
      }
      const registration=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});
      const ready=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('installation timed out; reconnect and reload to retry')),20000))]);
      status(ready.active?'Ready to reopen offline on this device.':'Preparing offline files…');
      if(registration.waiting)status('Offline update ready. Close all Chronoblocks tabs and reopen to use it.');
    }catch(e){status('Offline files could not be prepared: '+e.message);}})();
    return()=>{alive=false;};
  },[preferences.offlineEnabled]);
  useEffect(()=>{leaveAllowedRef.current=false;},[events,rules,tray]);
  useEffect(()=>{
    if(!syncState.pending.length&&!queueState&&!storageError)return;
    const warn=e=>{if(leaveAllowedRef.current)return;e.preventDefault();e.returnValue='';};
    window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);
  },[syncState,queueState,storageError]);
  useEffect(()=>{
    const save=()=>{if(document.visibilityState==='hidden'){const r=C.save({...snapOf(),weekOffset});if(!r.ok)setStorageError(r.error);}};
    document.addEventListener('visibilitychange',save);return()=>document.removeEventListener('visibilitychange',save);
  },[weekOffset]);
  async function requestNotificationPermission(){
    if(!window.Notification){toast('System notifications are not supported here; in-app reminders still work');return;}
    try{const permission=await window.Notification.requestPermission();toast(permission==='granted'?'System notifications allowed':'System notifications not enabled · in-app reminders still work');}catch(e){toast(e.message);}
  }
  useEffect(()=>{
    if(!preferences.notifications.enabled)return;
    let alive=true,running=false;
    const check=async()=>{
      if(running||!alive)return;running=true;
      const deliver=async()=>{
        if(!alive)return;const now=Date.now();let seen={};try{seen=JSON.parse(localStorage.getItem('cb-reminders-v1')||'{}');if(!seen||Array.isArray(seen)||typeof seen!=='object')seen={};}catch(_){}
        seen=Object.fromEntries(Object.entries(seen).filter(([,at])=>Number.isFinite(at)&&now-at<172800000));
        const today=C.isoOf(new Date(now)),settings=preferencesRef.current.notifications;
        const due=C.dueReminders(C.boardForDates(eventsRef.current,rulesRef.current,[today,C.addDays(today,1)]),settings,now,seen);
        if(!due.length)return;
        for(const item of due)seen[item.key]=now;
        try{localStorage.setItem('cb-reminders-v1',JSON.stringify(seen));}catch(_){}
        for(const {event:e,key} of due){
          if(!alive)return;toast('Reminder · '+e.title+' · '+C.fmtTime(e.start));
          if(settings.desktop&&window.Notification?.permission==='granted'){
            const options={body:C.fmtTime(e.start)+'–'+C.fmtTime(e.end),tag:key,data:{date:e.date,id:e.id}};
            try{const r=typeof navigator!=='undefined'&&navigator.serviceWorker?await navigator.serviceWorker.getRegistration():null;if(r?.active)await r.showNotification(e.title,options);else new window.Notification(e.title,options);}catch(_){}
          }
        }
      };
      try{if(typeof navigator!=='undefined'&&navigator.locks)await navigator.locks.request('chronoblocks-reminders',deliver);else await deliver();}catch(_){/* A failed lock/storage API must not break the calendar. The next tick retries. */}finally{running=false;}
    };
    check();const timer=setInterval(check,15000);return()=>{alive=false;clearInterval(timer);};
  },[preferences.notifications]);
  function pickSearchResult(e){
    setSearchOpen(false);if(e.source==='tray'){setViewMode('week');setTrayHidden(false);setSelectedTrayId(e.id);setUnsortedCollapsed(false);setTraySections(ss=>ss.map(s=>s.id===e.sectionId?{...s,collapsed:false}:s));glowTray([e.id]);return;}
    if(preferencesRef.current.hiddenCalendars.includes(e.calendarId))setPreferences({hiddenCalendars:preferencesRef.current.hiddenCalendars.filter(id=>id!==e.calendarId)});
    openDay(e.date);setSelectedIds([e.id]);requestAnimationFrame(()=>{if(scrollRef.current)scrollRef.current.scrollTop=Math.max(0,e.start*C.PX_PER_MIN-100);});
  }
  function onboarding(stage){setSettingsOpen(false);setPreferences({onboarding:stage});}
  function finishLocally(){const saved=C.save({...snapOf(),weekOffset});if(!saved.ok){setStorageError(saved.error);toast('Download a backup before leaving — browser storage could not save');return;}closeResolver();setDepartureOpen(false);leaveAllowedRef.current=true;toast('You can close this tab. Confirmed changes are saved locally, still unsynced.');}

  function canPublishNew(e){return !e.gcal&&!e.recovery&&!e.readOnly&&!e.sample;}
  /* ---------- render ---------- */
  const rangeLabel = viewMode === "year" ? ""
    : viewMode === "month" ? C.MONTHS_FULL[monthAnchor.getMonth()]
    : (days[0].month === days[6].month
        ? `${days[0].month} ${days[0].dom} – ${days[6].dom}`
        : `${days[0].month} ${days[0].dom} – ${days[6].month} ${days[6].dom}`);

  /* unsynced work = edited Google events (one PATCH each — three tweaks to the
     same meeting count once) + local blocks that don't exist on Google yet
     (INSERTed on Sync, after a confirm). Creates only count while connected. */
  const gcalDirtyList = events.filter(e=>gDirty(e)&&!e.readOnly);
  const gcalCreatesList = gcalOn ? events.filter(canPublishNew) : [];
  const gcalRemovals = syncState.pending.filter(p=>['delete','stash'].includes(p.kind));
  const gcalReadyCount = gcalDirtyList.length + gcalCreatesList.length;
  const gcalDirty = gcalReadyCount + gcalRemovals.length;
  const gcalDirtyNames = [
    gcalDirtyList.length ? `update ${gcalDirtyList.slice(0, 5).map(e => `"${e.title}"`).join(", ")}${gcalDirtyList.length > 5 ? ` +${gcalDirtyList.length - 5}` : ""}` : "",
    gcalCreatesList.length ? `create ${gcalCreatesList.slice(0, 5).map(e => `"${e.title}"`).join(", ")}${gcalCreatesList.length > 5 ? ` +${gcalCreatesList.length - 5}` : ""}` : "",
  ].filter(Boolean).join(" · ");

  return (
    <div className="cal-app" style={{ "--gutter": "64px" }}>
      <header className="cal-bar">
        <div className="cal-brand">
          <span className="cal-logo">Chronoblocks<b>·</b></span>
          <button className={`cal-viewtoggle${viewMode === "month" ? " month" : ""}${viewMode === "year" ? " dim" : ""}`} onClick={toggleView}
            title={`Switch to ${(viewMode === "month" ? "week" : "month")} view`}>
            <span className="vt-ic">{viewMode === "month" ? "▤" : "▦"}</span>
            <span className="vt-cur">{viewMode === "month" ? "Month" : "Week"}</span>
            <span className="vt-swap">⇄</span>
          </button>
          <div className="cal-mini-wrap">
            <button className={`cal-mini-btn${miniOpen ? " on" : ""}`} onClick={() => setMiniOpen(o => !o)} title="Jump to a date" aria-label="Jump to a date">
              <svg className="cal-mini-ic" viewBox="0 0 24 24" aria-hidden="true">
                <rect x="3.75" y="5.25" width="16.5" height="14.5" rx="2.5" />
                <path d="M3.75 9.75 H20.25" />
                <path d="M8 3.5 V6.5 M16 3.5 V6.5" />
                <rect className="cal-mini-pip" x="10.6" y="12.4" width="2.8" height="2.8" rx=".7" />
              </svg>
            </button>
            {miniOpen && <MiniMonth anchor={miniAnchor} todayIso={todayIso} weekIsos={weekIsos} events={miniEvents} rules={rules} typeMap={typeMap} onPick={pickDate} onClose={() => setMiniOpen(false)} />}
          </div>
          <button className={`cal-yr-toggle${viewMode === "year" ? " on" : ""}`} onClick={toggleYear} title="Year view (12 months)">YR</button>
        </div>
        <div className="cal-weeknav">
          <button className="cal-nav-btn" onClick={goPrev} aria-label="Previous">‹</button>
          <button className="cal-today-btn" onClick={goToday}>Today</button>
          <button className="cal-nav-btn" onClick={goNext} aria-label="Next">›</button>
        </div>
        <div className="cal-range">
          {rangeLabel && <span className="cr-label">{rangeLabel}</span>}
          <button className="yr-btn" onClick={() => setYearPickerOpen(o => !o)} title="Pick a year">{yearShown}</button>
          {yearPickerOpen && <YearPicker year={yearShown} onPick={jumpToYear} onClose={() => setYearPickerOpen(false)} />}
        </div>
        {viewMode==='week'&&<button className="week-help" aria-pressed={helpOpen} title="Calendar shortcuts" aria-label="Calendar shortcuts" onClick={()=>setHelpOpen(v=>!v)}>?</button>}
        <div className="save-indicator" role="status" data-error={!!storageError}>{storageError?'Check storage':'Saved locally'}</div>
        <div className="cal-actions-menu" ref={toolbarMenuRef} open={toolbarOpen || undefined}>
        <button className="cal-actions-toggle" aria-label="Calendar actions" title="Calendar actions" aria-expanded={toolbarOpen} aria-controls="calendar-actions" onClick={()=>setToolbarOpen(v=>!v)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
        </button>
        <div className="cal-bar-right" id="calendar-actions" onClick={e=>{
          if(e.target.closest('button:not(:disabled)') && toolbarOpen) {
            setToolbarOpen(false);
            toolbarMenuRef.current.querySelector('.cal-actions-toggle')?.focus();
          }
        }}>
          <button className="cal-icon-btn collapsible" aria-label="Search blocks" onClick={()=>setSearchOpen(true)} title="Search blocks"><span className="ib-ic" aria-hidden="true">⌕</span><span className="ib-label">Search</span></button>
          <button className="cal-icon-btn" aria-label="Undo" onClick={undo} disabled={!histState.canUndo} title="Undo (⌘/Ctrl Z)">↶</button>
          <button className="cal-icon-btn" aria-label="Redo" onClick={redo} disabled={!histState.canRedo} title="Redo (⌘/Ctrl ⇧ Z)">↷</button>
          <button className="cal-icon-btn collapsible" aria-label="Download backup" onClick={saveToFile} title="Save calendar to a file"><span className="ib-ic" aria-hidden="true">⤓</span><span className="ib-label">Backup</span></button>
          <button className="cal-icon-btn collapsible" aria-label="Open backup" onClick={() => fileInputRef.current && fileInputRef.current.click()} title="Open a saved calendar file"><span className="ib-ic" aria-hidden="true">⤒</span><span className="ib-label">Open</span></button>
          <input ref={fileInputRef} type="file" accept="application/json,.json" style={{ display: "none" }} onChange={openFromFile} />
          <button className={`cal-icon-btn collapsible${gcalOn ? " on" : ""}`} aria-label={gcalOn?"Refresh Google Calendar":"Connect Google Calendar"} onClick={connectGcal} disabled={gcalBusy||!isOnline}
            onContextMenu={(e) => { if (gcalOn) { e.preventDefault(); disconnectGcal(); } }}
            title={gcalOn ? "Refresh from Google Calendar · right-click to disconnect" : "Connect Google Calendar"}>
            <span className="ib-ic" aria-hidden="true">{gcalBusy ? "…" : "G"}</span><span className="ib-label">{gcalOn ? "Google ✓" : "Google"}</span>
          </button>
          {(gcalOn || gcalDirty > 0) && <button className={`cal-icon-btn collapsible${gcalDirty ? " on" : ""}`} aria-label={gcalReadyCount?"Sync "+gcalReadyCount:gcalRemovals.length?"Review removals":"Synced"} onClick={gcalReadyCount?syncGcal:()=>setSettingsOpen(true)} disabled={gcalBusy || !gcalDirty||!isOnline}
            title={gcalRemovals.length ? `${gcalRemovals.length} removal(s) saved for review in Settings.${gcalReadyCount?' Other confirmed changes can still sync.':''}` : gcalDirty ? `Sync will ${gcalDirtyNames}. New events are confirmed before anything is created on your real calendar.` : "Everything matches Google"}>
            <span className="ib-ic" aria-hidden="true">⇧</span><span className="ib-label">{gcalReadyCount ? `Sync ${gcalReadyCount}` : gcalRemovals.length ? `Review ${gcalRemovals.length}` : "Synced"}</span>
          </button>}
          <button className="cal-icon-btn collapsible" aria-label={theme==="dark"?"Switch to light":"Switch to dark"} onClick={() => setTheme(t => t === "dark" ? "light" : "dark")} title={theme === "dark" ? "Switch to light" : "Switch to dark"}><span className="ib-ic" aria-hidden="true">{theme === "dark" ? "☀" : "☽"}</span><span className="ib-label">{theme === "dark" ? "Light" : "Dark"}</span></button>
          <button className="cal-icon-btn collapsible" aria-label="Routines" onClick={() => setRulesOpen(true)} title="Routines"><span className="ib-ic" aria-hidden="true">↻</span><span className="ib-label">Routines</span></button>
          <button className="cal-icon-btn collapsible" aria-label="Settings" onClick={() => setSettingsOpen(true)} title="Settings · event types and sync authority"><span className="ib-ic" aria-hidden="true">⚙</span><span className="ib-label">Settings</span></button>
          <button className={`cal-icon-btn collapsible${!trayHidden && viewMode === "week" ? " on" : ""}`} aria-label="Toggle tray" onClick={() => setTrayHidden(h => !h)} disabled={viewMode === "month"} title={viewMode === "month" ? "Tray is available in week view" : "Toggle tray"}><span className="ib-ic" aria-hidden="true">⬓</span><span className="ib-label">Tray</span></button>
        </div>
        </div>
      </header>

      {storageError && <div className="cal-storage-warning" role="alert"><span>{storageError}</span><button onClick={saveToFile}>Download backup</button><button onClick={()=>resolveStorage('load')}>Load stored version</button><button onClick={()=>resolveStorage('keep')}>Keep this tab</button></div>}
      {!isOnline&&<div className="local-status" role="status">Offline · confirmed changes save on this device. Sync is unavailable.</div>}
      {!!visibleClashes.length&&!queueState&&!collision&&<div className="local-status"><span>{visibleClashes.length} overlapping group{visibleClashes.length===1?'':'s'} in this view · nothing has been rearranged</span><button className="btn" onClick={reviewClashes}>Review spaces</button></div>}
      {queueState&&<div className="queue-bar" role="region" aria-label="Placement queue"><span><b>{queueState.done?'Ready to apply':`Placement ${queueState.cursor+1} of ${queueState.jobs.length}`}</b><small>{queueState.checkedThrough?`Recurring review through ${queueState.checkedThrough}, plus later stored dates`:'Changes are staged, not saved or synced'}</small></span><button className="btn" disabled={!queueState.history.length} onClick={backQueue}>← Previous choice</button><button className="btn" onClick={closeResolver}>Cancel queue</button>{queueState.done&&<button className="btn primary" onClick={commitQueue}>Apply all {queueState.jobs.length}</button>}</div>}
      {viewMode==='week'&&<div className="mobile-tools">
        {!selectedIds.length&&<div className="day-density" role="group" aria-label="Days in view">
          {[1,3,7].map(count=><button key={count} className="btn" aria-pressed={mobileDays===count}
            onClick={()=>{setDestination({iso:visibleDay()});setMobileDays(count);}}>{count===1?'Day':count===3?'3 days':'Week'}</button>)}
        </div>}
        <button className={'btn'+(multiSelect?' primary':'')} aria-pressed={multiSelect} onClick={()=>setMultiSelect(v=>!v)}>Select multiple</button>{!!selectedIds.length&&<><span>{selectedIds.length} selected</span><button className="btn" disabled={selectedIds.length!==1} onClick={()=>openEvent(selectedIds[0])}>Edit</button>{[['ArrowLeft','←'],['ArrowUp','↑'],['ArrowDown','↓'],['ArrowRight','→']].map(([key,label])=><button className="btn" key={key} aria-label={'Move selected '+key.slice(5).toLowerCase()} onClick={()=>keyboardMove(selectedIds[0],key)}>{label}</button>)}<button className="btn" onClick={clearSel}>Clear selection</button></>}
        {!selectedIds.length&&<button className="btn tray-shortcut" aria-pressed={!trayHidden} onClick={()=>setTrayHidden(v=>!v)}>Blocks</button>}
      </div>}
      {(events.some(e=>e.sample)||tray.some(t=>t.sample))&&<div className="example-strip">
        <span>Sample blocks stay on this device</span>
        <button onClick={()=>{if(window.confirm('Clear unpinned sample blocks from the calendar and tray, including edited examples? You can undo this.')){setEvents(es=>es.filter(e=>!e.sample||e.pinned));setTray(ts=>ts.filter(t=>!t.sample));}}}>Clear samples</button>
      </div>}
      <div className="cal-body">
        <div className={'cal-main '+(viewMode==='week'?'week-main':'')} data-days={mobileDays}
          onScroll={e=>e.currentTarget.style.setProperty('--week-pan',e.currentTarget.scrollLeft+'px')}>
          {viewMode === "year" ? (
            <YearGrid year={yearShown} todayIso={todayIso} events={overviewEvents} typeMap={typeMap} weekIsos={weekIsos}
              onPickDay={pickDate} onPickMonth={openMonth} />
          ) : viewMode === "month" ? (
            <MonthGrid weeks={monthWeeks} todayIso={todayIso} typeMap={typeMap} events={overviewEvents}
              onOpenDay={openDay} onOpenEvent={openEvent} onContextEvent={onContextEvent} />
          ) : (
            <React.Fragment>
              <div className="cal-head" style={{ "--gutter": "64px" }}>
                <div className="corner"><button className="week-add" aria-label="New calendar block" title="New calendar block (N)" onClick={()=>startBlock()}>+</button></div>
                {days.map(d => (
                  <div key={d.iso} className={`cal-dayhead${d.iso === todayIso ? " is-today" : ""}`}>
                    <span className="dow">{d.dow}</span>
                    <span className="dom">{d.dom}</span>
                  </div>
                ))}
              </div>
              <WeekGrid onCreateAt={createAt}
                days={days} events={allEvents.filter(e=>isVisible(e)||preview?.revealedIds.has(e.id)||preview?.byDate?.[e.date]?.removed.has(e.id)||collision?.res.blockers?.some(b=>b.id===e.id))} typeMap={typeMap}
                pxPerMin={C.PX_PER_MIN} gutter="64px"
                scrollRef={scrollRef} colRefs={colRefs}
                dragIds={dragIds} ghosts={ghosts} fitBands={fitBands} nowPos={nowPos} preview={preview} resolving={!!(collision||queueState)}
                selectedIds={selectedIds} editingTitleId={editingTitleId} setEditingTitleId={setEditingTitleId}
                onMoveStart={beginMove} onResizeStart={beginResize}
                onSelectEvent={selectEvent} onOpenEvent={openEvent} onContextEvent={onContextEvent}
                onTitleCommit={commitTitle} onTogglePin={togglePin} onKeyboardMove={keyboardMove}
                onColPointerDown={onColPointerDown}
                proposals={proposals.filter(p => p.kind !== "routine")} onProposalClick={approveProposal} onProposalReject={rejectProposal}
              />
            </React.Fragment>
          )}
        </div>

        {viewMode === "week" && (
          <Tray
            tray={tray} traySections={traySections} typeMap={typeMap} hidden={trayHidden} width={trayWidth}
            selectedTrayId={selectedTrayId} onSelectTray={selectTray}
            onHide={()=>setTrayHidden(true)}
            previewDisabled={!!(drag||collision||queueState)}
            glowIds={glowTrayIds}
            onTrayPointerDown={beginTrayDrag} onRemove={removeTray} onAdd={addTrayBlock}
            onToggleLock={toggleTrayLock} onEditTray={(id) => setEditTrayId(id)}
            onAddSection={addSection} onRenameSection={renameSection} onDeleteSection={deleteSection} onToggleSection={toggleSection}
            unsortedCollapsed={unsortedCollapsed} onToggleUnsorted={() => setUnsortedCollapsed(v => !v)}
            dropSecId={drag && drag.overSecId}
            onResizeStart={trayResizeStart}
            dropArmed={drag && drag.armTray}
          />
        )}
      </div>

      {marquee && (
        <div className="cal-marquee" style={{
          left: Math.min(marquee.x0, marquee.x1), top: Math.min(marquee.y0, marquee.y1),
          width: Math.abs(marquee.x1 - marquee.x0), height: Math.abs(marquee.y1 - marquee.y0)
        }}></div>
      )}

      {resizeTip && (
        <div className="cal-resize-tip" style={{ left: resizeTip.x + 16, top: resizeTip.y }}>
          <b>{resizeTip.time}</b><span>{resizeTip.dur}</span>
        </div>
      )}

      {ctx && <ContextMenu ctx={{ ...ctx, ev: events.find(x => x.id === ctx.id) }} types={types} typeMap={typeMap}
        groupCount={selRef.current.length > 1 && selRef.current.includes(ctx.id) ? selRef.current.length : 1}
        onClose={() => setCtx(null)} onAction={ctxAction} />}
      {newBlock&&<EditModal creating ev={newBlock} types={types} typeMap={typeMap}
        onClose={()=>setNewBlock(null)} onSave={(_,patch)=>{
          setNewBlock(null);openDay(patch.date);
          openResolverFor({mode:'new',trayItem:patch},patch.date,patch.start,patch.end);
        }}/>}
      {editId && <EditModal ev={events.find(x => x.id === editId)} days={C.weekDates(C.mondayOf(C.dateFromIso(events.find(e=>e.id===editId)?.date || todayIso)))} types={types} typeMap={typeMap}
        onClose={() => setEditId(null)}
        onSave={(id, patch) => {
          /* the modal is a placement path like any other — a save that lands on
             other blocks goes through the resolver, never silently overlaps */
          const cur = events.find(x => x.id === id);
          setEditId(null);
          if (!cur) return;
          const next = { ...cur, ...patch };
          if(!C.canMove(cur,true) && C.geometry(next)!==C.geometry(cur)){toast("Unpin this block before changing its time");return;}
          const timeChanged = next.date !== cur.date || next.start !== cur.start || next.end !== cur.end;
          if (timeChanged && !C.isFree(boardFor(next.date), next.date, next.start, next.end, id)) {
            openResolverFor({ mode: "move", id, patch:{title:next.title,typeId:next.typeId,notes:next.notes}, title: next.title, color: typeMap[next.typeId]?.color }, next.date, next.start, next.end);
            toast("That slot conflicts — pick how to resolve");
            return;
          }
          setEvents(evs => evs.map(x => x.id === id ? next : x));
          toast("Saved");
        }}
        onDelete={(id) => {
          const g = events.find(x => x.id === id);
          if (g && !C.canStash(g)) { toast("Pinned and Google events cannot be deleted here — remove it in Google Calendar"); setEditId(null); return; }
          setEvents(evs => evs.filter(x => x.id !== id)); setEditId(null); toast("Deleted");
        }} />}
      {settingsOpen && <SettingsModal types={types} aiAuto={aiAuto} onAiAuto={setAiAuto} syncState={syncState} onSyncAuthority={setSyncAuthority}
        localSettings={<LocalSettings preferences={preferences} onChange={setPreferences} calendars={calendars} offlineStatus={offlineStatus} onPermission={requestNotificationPermission} onOnboarding={onboarding} onDeparture={()=>{setSettingsOpen(false);setDepartureOpen(true);}}/>}
        onClose={() => setSettingsOpen(false)}
        onSave={(rows) => { if(!rows.length||rows.some(r=>!r.name.trim())){toast("Keep at least one named type");return;}const ids=new Set(rows.map(r=>r.id)),reassign=e=>ids.has(e.typeId)?e:{...e,typeId:rows[0].id};setEvents(es=>es.map(reassign));setTray(ts=>ts.map(reassign));setRules(rs=>rs.map(reassign));setTypes(rows); setSettingsOpen(false); toast("Types saved · removed categories reassigned"); }}
        onReset={() => {if(window.confirm('Reset this calendar to sample data? Undo restores the previous board.')){replaceBoard(C.resetSeed());setSettingsOpen(false);toast('Reset to sample week');}}} />}
      {rulesOpen && <RulesModal rules={rules} types={types}
        onClose={() => setRulesOpen(false)}
        onSave={(rows) => { try{const valid=C.validateState({...snapOf(),rules:rows});setRules(valid.rules);setRulesOpen(false);toast("Routines saved");}catch(e){toast(e.message);} }} />}
      {editTrayId && <TrayEditModal item={tray.find(x => x.id === editTrayId)} types={types} sections={traySections}
        onClose={() => setEditTrayId(null)}
        onSave={(id, patch) => { setTray(tr => tr.map(x => x.id === id ? { ...x, ...patch } : x)); setEditTrayId(null); toast("Tray block saved"); }}
        onDelete={(id) => { removeTray(id); setEditTrayId(null); toast("Removed from tray"); }} onPlace={(t,date,start)=>{setEditTrayId(null);if(window.innerWidth<=900){setTrayHidden(true);openDay(date);}openResolverFor({mode:"tray",trayItem:t},date,start,start+t.duration);}} />}
      {collision && <ResolverDock session={collision} onClose={closeResolver} onChoose={opt=>applyResolution(opt,collision._d,collision.iso)} onPreview={previewCollision} onPreviewEnd={clearPreview} onActivate={goToTier} onStep={chooseTier} onStepPreview={previewTier} onRefine={refineResolution} evaluate={(choices)=>evaluateOption(collision.selected,collision._d,collision.iso,choices)} />}
      {searchOpen&&<SearchModal events={events} rules={rules} tray={tray} types={types} calendars={calendars} onPick={pickSearchResult} onClose={()=>setSearchOpen(false)}/>}
      {recurrenceMove&&<RecurrenceMoveDialog request={recurrenceMove} horizon={preferences.horizonDays} onChoose={chooseRecurringMove} onRoutine={()=>{setRecurrenceMove(null);setRulesOpen(true);}} onDelete={()=>{const e=C.findOccurrence(rulesRef.current,recurrenceMove.event.id);if(e&&!e.pinned&&window.confirm('Delete only this occurrence of “'+e.title+'”? The routine and future blocks remain.')){setRules(C.setException(rulesRef.current,e,{cancelled:true}));setRecurrenceMove(null);toast('Occurrence deleted · Undo restores it');}}} onClose={()=>setRecurrenceMove(null)}/>}
      {preferences.onboarding!=='done'&&<Onboarding stage={preferences.onboarding} onStage={stage=>setPreferences({onboarding:stage})} onClose={()=>setPreferences({onboarding:'done'})} onImport={()=>{setPreferences({onboarding:'done'});fileInputRef.current?.click();}} onEmpty={()=>{if(window.confirm('Start with an empty calendar and tray? Save a backup first. Undo restores the current board.')){replaceBoard(C.validateState({...snapOf(),events:[],tray:[],rules:[],preferences:{...preferences,onboarding:'done'}}));}}}/>}
      {departureOpen&&<DepartureDialog pending={syncState.pending.length} queued={!!queueState} busy={gcalBusy} connected={gcalOn&&isOnline} onSync={async()=>{await syncGcal();if(!syncRef.current.pending.length)finishLocally();}} onLeave={finishLocally} onClose={()=>setDepartureOpen(false)}/>}

      {proposals.length > 0 && (
        <div className="cal-proposals">
          <div className="cp-head">⟡ AI proposals</div>
          {proposals.map(p => (
            <div key={p.id} className="cp-row">
              <span className="cp-title">{p.kind === "routine" ? "↻ " : ""}{p.title}{p.iso ? ` · ${p.iso.slice(5)} ${C.fmtTime(p.start)}` : " (routine)"}</span>
              <button className="cp-ok" onClick={() => approveProposal(p.id)}>{p.kind === "routine" ? "Apply" : "Review"}</button>
              <button className="cp-x" onClick={() => rejectProposal(p.id)} title="Dismiss">✕</button>
            </div>
          ))}
        </div>
      )}

      <div className="cal-recovery-panel">
        {events.filter(e=>e.gRemote).map(e=><div key={e.id}><b>Google conflict: {e.title}</b><small>Local: {e.date} {C.fmtTime(e.start)} · Google: {e.gRemote.deleted?'deleted':e.gRemote.date+' '+C.fmtTime(e.gRemote.start)}</small><button onClick={()=>resolveRemote(e.id,'local')} disabled={!!e.gRemote.deleted}>Keep Chronoblocks{syncState.authority==='chronoblocks'&&!e.gRemote.deleted?' (preferred)':''}</button><button onClick={()=>resolveRemote(e.id,'remote')}>Use Google{syncState.authority==='google'&&!e.gRemote.deleted?' (preferred)':''}</button>{e.gRemote.deleted&&<button onClick={()=>recoverAsLocal(e.id)}>Recover as local</button>}</div>)}
        {events.filter(e=>e.recovery).map(e=><div key={e.id}><b>Recovered: {e.title}</b><small>Preserved from your file. Not sent to Google.</small><button onClick={()=>recoverAsLocal(e.id)}>Keep as local</button><button onClick={()=>{if(window.confirm('Remove this recovered copy?'))setEvents(es=>es.filter(x=>x.id!==e.id));}}>Remove copy</button></div>)}
      </div>
      <Toasts toasts={toasts} />

      {helpOpen && viewMode === "week" && (
        <div className="cal-help">
          <button className="ch-x" aria-label="Dismiss help" onClick={() => setHelpOpen(false)}>✕</button>
          <h4>How it moves</h4>
          <b>Double-click empty space</b> or press <b>N</b> to create<br />
          <b>Drag middle</b> to move · snaps to 15m<br />
          <b>Drag edges</b> to resize (time shown)<br />
          <b>Drag empty space</b> to box-select · <b>move/copy</b> as a group<br />
          <b>⌘/Ctrl C / V</b> copy &amp; paste · <b>Del</b> removes<br />
          <b>⌘/Ctrl Z</b> undo · <b>⇧Z</b> redo<br />
          <b>Double-click</b> edit · <b>Right-click</b> colours &amp; actions<br />
          <b>Drag to tray</b> to park · select a tray block to see where it sits
        </div>
      )}
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<CalendarApp />);
