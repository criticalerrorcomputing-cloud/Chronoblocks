/* Validated local storage, portable backups, and non-executable recurrence expressions. */
(function () {
  const C = window.CHRONO, KEY = 'chrono-state-v1', BACKUP = 'chrono-last-good-v2';
  const copy = x => JSON.parse(JSON.stringify(x));
  const validDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && C.isoOf(C.dateFromIso(s)) === s;
  function assert(ok, message) { if (!ok) throw new Error(message); }
  function str(v, name, max = 2000) { assert(typeof v === 'string' && v.length <= max, name + ' must be text (max ' + max + ')'); return v; }
  function time(v) { assert(Number.isInteger(v) && v >= 0 && v <= 1440, 'Times must be whole minutes from 0 to 1440'); return v; }
  function span(s) { assert(s && typeof s === 'object', 'Invalid time span'); const start = time(s.start), end = time(s.end); assert(end > start, 'End must be after start'); return { start, end }; }
  function list(v, name, fallback) { if (v == null && fallback != null) return copy(fallback); assert(Array.isArray(v) && v.length <= 50000, name + ' must be a bounded list'); return v; }
  function unique(rows, name) { const seen = new Set(); rows.forEach(r => { assert(r && typeof r === 'object', 'Invalid ' + name); str(r.id, name + ' ID', 200); assert(r.id && !seen.has(r.id) && !['__proto__','constructor','prototype','__drop'].includes(r.id), 'Duplicate or invalid ' + name + ' ID'); seen.add(r.id); }); }

  // A small expression grammar, not JavaScript. No property access, calls,
  // assignments, loops, global names, or dynamically generated functions.
  function expression(code) {
    const input = String(code || '').replace(/\/\/[^\n]*/g, '').trim().replace(/^return\s+/, '').replace(/;\s*$/, '');
    if (!input) return () => true;
    assert(input.length <= 4000, 'Expression is too long');
    const tokens = input.match(/(?:"[^"\\]*"|'[^'\\]*'|\d+(?:\.\d+)?|===|!==|==|!=|<=|>=|&&|\|\||[()!%+*\/<>=-]|[A-Za-z_][A-Za-z_0-9]*)/g) || [];
    assert(tokens.join('') === input.replace(/\s+(?=(?:[^"']*["'][^"']*["'])*[^"']*$)/g, ''), 'Use only date variables, numbers, comparisons and boolean operators');
    let pos = 0, count = 0;
    const precedence = { '||':1, '&&':2, '==':3, '===':3, '!=':3, '!==':3, '<':4, '>':4, '<=':4, '>=':4, '+':5, '-':5, '*':6, '/':6, '%':6 };
    function parse(min = 0) {
      assert(++count < 300, 'Expression is too complex');
      const t = tokens[pos++]; let left;
      if (t === '(') { left = parse(); assert(tokens[pos++] === ')', 'Missing closing parenthesis'); }
      else if (t === '!' || t === '-') left = { op:t === '!' ? 'not' : 'neg', a:parse(7) };
      else if (/^\d/.test(t || '')) left = { value:Number(t) };
      else if (/^["']/.test(t || '')) left = { value:t.slice(1,-1) };
      else if (t === 'true' || t === 'false') left = { value:t === 'true' };
      else { assert(['dow','dom','month','iso'].includes(t), 'Allowed variables: dow, dom, month, iso'); left = { variable:t }; }
      while (pos < tokens.length && precedence[tokens[pos]] >= min) {
        const op = tokens[pos++]; left = { op, a:left, b:parse(precedence[op] + 1) };
      }
      return left;
    }
    const tree = parse(); assert(pos === tokens.length, 'Unsupported expression syntax');
    function run(n, vars) {
      if ('value' in n) return n.value;
      if (n.variable) return vars[n.variable];
      const a = run(n.a, vars);
      if (n.op === 'not') return !a;
      if (n.op === 'neg') return -a;
      if (n.op === '&&') return a && run(n.b, vars);
      if (n.op === '||') return a || run(n.b, vars);
      const b = run(n.b, vars);
      switch (n.op) { case '==': case '===': return a === b; case '!=': case '!==': return a !== b; case '<': return a < b; case '>': return a > b; case '<=': return a <= b; case '>=': return a >= b; case '+': return a + b; case '-': return a - b; case '*': return a * b; case '/': return b ? a / b : 0; case '%': return b ? a % b : 0; default:return false; }
    }
    return vars => !!run(tree, vars);
  }
  const expressions = new Map();
  function expressionError(code) { try { expression(code); return ''; } catch (e) { return e.message; } }
  function ruleMatches(r, d) {
    if (r.enabled === false) return false;
    if (r.code?.trim()) {
      if (!expressions.has(r.code)) { if (expressions.size > 256) expressions.clear(); try { expressions.set(r.code, expression(r.code)); } catch (_) { expressions.set(r.code, () => false); } }
      return expressions.get(r.code)({ dow:d.dowIdx, dom:d.dom, month:d.monthIdx, iso:d.iso });
    }
    if (r.freq === 'weekly') return (r.byday || []).includes(d.dowIdx);
    if (r.freq === 'monthly') return d.dom === (r.bymonthday || 1);
    return r.freq === 'daily' || !r.freq;
  }
  function validateState(raw) {
    assert(raw && typeof raw === 'object', 'Missing calendar state');
    assert(raw.schemaVersion==null||[1,2,3,4].includes(raw.schemaVersion),'Unsupported stored calendar version');
    const types = list(raw.types, 'Types', C.DEFAULT_TYPES).map(t => { assert(t && typeof t === 'object','Invalid type'); return {id:str(t.id,'Type ID',200),name:str(t.name,'Type name',120).trim(),color:str(t.color,'Color',9)}; });
    assert(types.length && types.every(t => t.name && /^#[\da-f]{6}$/i.test(t.color)), 'Keep at least one named type with a valid color'); unique(types,'type');
    const typeIds = new Set(types.map(t => t.id));
    // Missing types from older files are retained as explicit recovered types,
    // not a resurrection of every previously deleted default category.
    function typeId(id) {
      id = typeof id === 'string' && id ? id : types[0].id;
      assert(id.length<=200&&!['__proto__','constructor','prototype','__drop'].includes(id),'Invalid type reference');
      if (!typeIds.has(id)) { const original = C.DEFAULT_TYPES.find(t => t.id === id); types.push(original ? {...original} : {id,name:'Recovered type',color:'#888888'}); typeIds.add(id); }
      return id;
    }
    const sections = list(raw.traySections,'Sections',[]).map(s => ({id:str(s.id,'Section ID',200),name:str(s.name,'Section name',120),collapsed:!!s.collapsed})); unique(sections,'section');
    const sectionIds = new Set(sections.map(s => s.id));
    const zones=new Set();
    const validateEvent = e => {
      assert(e && typeof e === 'object','Invalid event'); assert(validDate(e.date),'Invalid event date');
      const out = {id:str(e.id,'Event ID',200),date:e.date,...span(e),title:str(e.title,'Event title',1000),typeId:typeId(e.typeId),notes:str(e.notes || '','Notes',100000),pinned:!!e.pinned};
      for (const k of ['gcal','locked','meeting','readOnly','recovery']) if (e[k] != null) out[k] = !!e[k];
      if(e.sample===true&&!e.gcal&&!e.gid&&!e.gInsertId)out.sample=true;
      for (const k of ['gid','gcalId','etag','tz','gInsertId','calendarId']) if (e[k] != null) out[k] = str(e[k],k,1000);
      if (out.tz&&!zones.has(out.tz)) { try { new Intl.DateTimeFormat('en',{timeZone:out.tz});zones.add(out.tz); } catch (_) { throw Error('Invalid event timezone'); } }
      if (e.recurrence != null) {
        assert(e.recurrence && typeof e.recurrence === 'object' && !Array.isArray(e.recurrence),'Invalid recurrence reference');
        const r=e.recurrence;
        out.recurrence={seriesId:str(r.seriesId,'Recurring series ID',1000)};
        if(r.originalDate!=null){assert(validDate(r.originalDate),'Invalid original recurrence date');out.recurrence.originalDate=r.originalDate;}
        if(r.originalDateTime!=null){const dt=str(r.originalDateTime,'Original recurrence time',100);assert(/^\d{4}-\d\d-\d\dT/.test(dt)&&validDate(dt.slice(0,10))&&Number.isFinite(Date.parse(dt)),'Invalid original recurrence time');out.recurrence.originalDateTime=dt;}
      }
      for (const k of ['gBase','gRemote','originalGoogle']) if (e[k] != null) {
        assert(e[k] && typeof e[k] === 'object' && !Array.isArray(e[k]),'Invalid Google recovery data');
        out[k] = copy(e[k]);
      }
      assert(out.id && !['__proto__','constructor','prototype','__drop'].includes(out.id),'Invalid event ID');
      return C.normalizeEvent(out);
    };
    const events = list(raw.events,'Events').map(validateEvent); unique(events,'event');
    // Earlier versions had no sample flag. Only recognize a complete,
    // untouched set of seed events, even when it was created in a prior week.
    if(events.length>=16&&events.some(e=>e.id==='ev1'&&!e.sample)){
      const byId=new Map(events.map(e=>[e.id,e])),seed=C.seedEvents();
      const first=byId.get(seed[0].id);
      if(first&&C.dayInfo(first.date).dowIdx===0&&seed.every(s=>{
        const e=byId.get(s.id);
        return e&&!e.gcal&&!e.gid&&!e.gInsertId&&!e.recovery&&!e.pinned&&e.typeId===s.typeId&&
          C.sameSyncedEvent(e,{...s,date:C.addDays(first.date,C.dayDiff(s.date,seed[0].date))});
      }))for(const s of seed)byId.get(s.id).sample=true;
    }
    const tray = list(raw.tray,'Tray',[]).map(t => { assert(t && typeof t === 'object','Invalid tray block'); assert(Number.isInteger(t.duration) && t.duration > 0 && t.duration <= 1440,'Invalid tray duration'); return {id:str(t.id,'Tray ID',200),title:str(t.title,'Tray title',1000),duration:t.duration,typeId:typeId(t.typeId),notes:str(t.notes || '','Notes',100000),locked:!!t.locked,...(t.sample?{sample:true}:{}),sectionId:sectionIds.has(t.sectionId) ? t.sectionId : null}; }); unique(tray,'tray');
    const rules = list(raw.rules,'Routines',C.DEFAULT_RULES).map(r => {
      assert(r && typeof r === 'object','Invalid routine');
      const freq = r.freq || 'daily'; assert(['daily','weekly','monthly','custom'].includes(freq),'Invalid routine frequency');
      const byday = r.byday || r.days || []; assert(Array.isArray(byday) && byday.every(n => Number.isInteger(n) && n >= 0 && n <= 6),'Invalid routine weekdays');
      const dom = r.bymonthday == null ? 1 : r.bymonthday; assert(Number.isInteger(dom) && dom >= 1 && dom <= 31,'Invalid day of month');
      const segments = list(r.segments,'Routine spans',r.start != null ? [{start:r.start,end:r.end}] : []).map(span); assert(segments.length && segments.length <= 12,'Each routine needs 1–12 valid spans');
      const keys=new Set();
      const exceptions=list(r.exceptions,'Routine exceptions',[]).map(ex=>{assert(ex&&validDate(ex.date)&&Number.isInteger(ex.segment)&&ex.segment>=0&&ex.segment<segments.length,'Invalid routine exception');const key=ex.date+':'+ex.segment;assert(!keys.has(key),'Duplicate routine exception');keys.add(key);const out={date:ex.date,segment:ex.segment,cancelled:!!ex.cancelled,pinned:!!ex.pinned};if(ex.targetDate!=null){assert(validDate(ex.targetDate),'Invalid exception destination');out.targetDate=ex.targetDate;}if(ex.start!=null||ex.end!=null)Object.assign(out,span(ex));return out;});
      keys.clear();
      const futureMoves=list(r.futureMoves,'Future routine moves',[]).map(m=>{assert(m&&validDate(m.from)&&Number.isInteger(m.segment)&&m.segment>=0&&m.segment<segments.length&&Number.isInteger(m.dayOffset)&&Math.abs(m.dayOffset)<=366,'Invalid future routine move');const key=m.from+':'+m.segment;assert(!keys.has(key),'Duplicate future routine move');keys.add(key);return {from:m.from,segment:m.segment,dayOffset:m.dayOffset,...span(m)};});
      assert(exceptions.length<=5000&&futureMoves.length<=2000,'Too many routine adjustments');
      return {id:str(r.id,'Routine ID',200),title:str(r.title,'Routine title',1000),typeId:typeId(r.typeId),enabled:r.enabled !== false,freq,byday:[...new Set(byday)],bymonthday:dom,code:str(r.code || '','Expression',4000),segments,notes:str(r.notes || '','Notes',100000),exceptions,futureMoves};
    }); unique(rules,'routine');
    const offset = raw.weekOffset == null ? 0 : raw.weekOffset; assert(Number.isInteger(offset) && Math.abs(offset) <= 100000,'Invalid week offset');
    const sync=C.reconcilePending(C.validateSyncState(raw.sync,validateEvent),events);
    const p=raw.preferences||{},n=p.notifications||{};
    const horizonDays=p.horizonDays??90,minutes=n.minutes??10;
    assert(Number.isInteger(horizonDays)&&horizonDays>=30&&horizonDays<=365,'Recurring validation must be 30–365 days');
    assert(Number.isInteger(minutes)&&minutes>=0&&minutes<=120,'Reminders must be 0–120 minutes before');
    const onboarding=p.onboarding||'done';assert(['choose','tutorial','setup','done'].includes(onboarding),'Invalid onboarding stage');
    const hiddenCalendars=list(p.hiddenCalendars,'Hidden calendars',[]).map(id=>str(id,'Calendar ID',1000));
    const preferences={horizonDays,offlineEnabled:p.offlineEnabled!==false,onboarding,hiddenCalendars:[...new Set(hiddenCalendars)],notifications:{enabled:!!n.enabled,minutes,desktop:!!n.desktop,includeGoogle:!!n.includeGoogle}};
    return {events,types,tray,rules,traySections:sections,weekOffset:offset,sync,preferences};
  }
  let expected = null, blocked = false, loadWarning = '';
  function sample() { return validateState({events:C.seedEvents().map(e=>({...e,sample:true})),types:copy(C.DEFAULT_TYPES),tray:copy(C.DEFAULT_TRAY),rules:copy(C.DEFAULT_RULES),traySections:[],weekOffset:0,preferences:{onboarding:'choose'}}); }
  function load() {
    loadWarning = ''; blocked = false;
    try {
      expected = localStorage.getItem(KEY);
      if (!expected) return sample();
      const s = validateState(JSON.parse(expected));
      const invalid = s.rules.filter(r => expressionError(r.code));
      if (invalid.length) loadWarning = `${invalid.length} legacy routine expressions are inactive. Review them in Routines; their text is preserved.`;
      return s;
    } catch (e) {
      blocked = true; loadWarning = 'Stored data could not be opened. Autosave is paused; the original data is untouched. ' + e.message;
      try { const good = localStorage.getItem(BACKUP); if (good) return validateState(JSON.parse(good)); } catch (_) {}
      return sample();
    }
  }
  function save(state, force = false) {
    try {
      if (blocked && !force) return {ok:false, conflict:true,error:loadWarning || 'Autosave is paused'};
      const current = localStorage.getItem(KEY);
      if (!force && current !== expected) { blocked = true; return {ok:false,conflict:true,error:'Another tab changed this calendar. Choose which version to keep before saving.'}; }
      const next = JSON.stringify({...validateState(state),schemaVersion:4});
      if (current && current !== next) {
        try { validateState(JSON.parse(current)); localStorage.setItem(BACKUP,current); }
        catch (_) { localStorage.setItem('chrono-unreadable-recovery',current); }
      }
      localStorage.setItem(KEY,next); expected = next; blocked = false; loadWarning = '';
      return {ok:true};
    } catch (e) { return {ok:false,error:'Calendar is not saved in this browser: ' + e.message}; }
  }
  function exportState(s) {
    const state = validateState(s), googleEvents = state.events.filter(e => e.gcal || e.recovery);
    state.events = state.events.filter(e => !e.gcal && !e.recovery);
    const pendingChanges=state.sync.pending.filter(p=>p.event.gcal||p.event.gInsertId||['delete','stash'].includes(p.kind));
    state.sync.pending=[];
    return JSON.stringify({app:'chronoblocks',version:4,savedAt:new Date().toISOString(),state,recovery:{googleEvents,pendingChanges}},null,2);
  }
  function parseImport(text) {
    assert(typeof text === 'string' && text.length <= 20 * 1024 * 1024,'Calendar file is too large (20 MB maximum)');
    const raw = JSON.parse(text);
    if (raw?.state||raw?.app!=null||raw?.version!=null) assert(raw.app === 'chronoblocks' && [1,2,3,4].includes(raw.version)&&raw.state,'Unsupported calendar format or version');
    const s = validateState(raw?.state || raw);
    const recovery = raw?.recovery?.googleEvents || [];
    assert(Array.isArray(recovery),'Invalid recovery data');
    const recover = e => {
      const {gcal,gid,gcalId,etag,gBase,gRemote,gInsertId,locked,meeting,readOnly,calendarId,recurrence,...rest} = e;
      return {...rest,calendarId:'chronoblocks',recovery:true,originalGoogle:e.originalGoogle || {gid,gcalId,gBase,recurrence},pinned:!!e.pinned};
    };
    s.events = s.events.map(e => e.gcal || e.recovery || e.gid || e.gInsertId ? recover(e) : e).concat(recovery.map(e=>{assert(e&&typeof e==='object','Invalid recovery event');return recover(e);}));
    let importedPending=raw?.recovery?.pendingChanges||[];
    assert(Array.isArray(importedPending),'Invalid pending recovery data');
    importedPending=validateState({...s,events:[],sync:{authority:s.sync.authority,pending:[],recovery:importedPending}}).sync.recovery;
    // Restoring a file never authorizes writes or deletions on a linked account.
    const savedRecovery=new Map([...s.sync.recovery,...s.sync.pending.filter(p=>p.event.gcal||p.event.gInsertId),...importedPending].map(p=>[p?.eventId,p]));
    s.sync={authority:s.sync.authority,pending:[],recovery:[...savedRecovery.values()]};
    return validateState(s);
  }
  function resetSeed() { return sample(); }
  function gDirty(e) { return !!e.gcal && !!e.gBase && !C.sameSyncedEvent(e,e.gBase); }
  Object.assign(C,{validDate,validateState,expression,ruleMatches,ruleCodeError:expressionError,load,save,resetSeed,exportState,parseImport,gDirty,
    storageStatus:()=>({blocked,warning:loadWarning}),copy});
})();
