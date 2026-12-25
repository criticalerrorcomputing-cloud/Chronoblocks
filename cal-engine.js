/* One pure planner for offers, previews, cascade choices, and commits. */
(function () {
  const C = window.CHRONO;
  const { DAY_MIN, MIN_DUR, overlaps, clamp, snap } = C;
  const geometry = e => [e.date, e.start, e.end].join('|');
  const canMove = (e, direct = false) => C.eventCapabilities(e, direct).move;
  const canStash = e => C.eventCapabilities(e).stash;
  const spanOK = e => C.validDate(e.date) && Number.isFinite(e.start) && Number.isFinite(e.end) && e.start >= 0 && e.end <= DAY_MIN && e.end > e.start;
  const intersection = (a, b) => a.date === b.date ? Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start)) : 0;
  function validatePlan(base, result, directIds = []) {
    const old = new Map(base.map(e => [e.id, e])), ids = new Set(), collisions = new Set(), errors = [];
    const direct = new Set(directIds);
    for (const e of result) {
      if (ids.has(e.id) || !spanOK(e)) errors.push('Invalid block: ' + e.title);
      ids.add(e.id);
      const before = old.get(e.id);
      if (before && geometry(before) !== geometry(e) && !canMove(before, direct.has(e.id))) errors.push('Unpin or unlock “' + e.title + '” first');
    }
    for (const e of base) if (!ids.has(e.id) && !canStash(e)) errors.push('“' + e.title + '” cannot be stashed');
    const byDate=new Map();for(const e of result){if(!byDate.has(e.date))byDate.set(e.date,[]);byDate.get(e.date).push(e);}
    for(const day of byDate.values())for (let i = 0; i < day.length; i++) for (let j = i + 1; j < day.length; j++) {
      const a = day[i], b = day[j], amount = intersection(a, b);
      if (!amount) continue;
      const oa = old.get(a.id), ob = old.get(b.id);
      // Existing conflicts are not silently repaired by an unrelated command.
      if (oa && ob && !direct.has(a.id) && !direct.has(b.id) && amount <= intersection(oa, ob)) continue;
      collisions.add(a.id); collisions.add(b.id);
    }
    return { valid: !errors.length && !collisions.size, errors, collisions };
  }
  function evaluatePlan(base, drops, action = {}, choices = {}) {
    const incoming = new Set(drops.map(e => e.id));
    const stash = new Set(action.stashIds || []), protectedIds = new Set(action.protectedIds || []);
    const original = new Map(base.map(e => [e.id, e]));
    let w = base.filter(e => !incoming.has(e.id) && !stash.has(e.id)).map(e => ({ ...e }));
    let steps = [], previewMoves = [], errors = [], budget = 2000;
    // Retired resolver actions must not fall through as ordinary placements.
    if (action.kind === 'jump' || action.kind === 'park') errors.push('This resolver option is no longer available');
    const fixed = e => incoming.has(e.id) || protectedIds.has(e.id) || !canMove(e);
    for (const id of stash) if (protectedIds.has(id)||!canStash(original.get(id))) errors.push('That block cannot be stashed');
    for (const d of drops) {
      const old = original.get(d.id);
      if (!spanOK(d) || (old && geometry(old) !== geometry(d) && !canMove(old, true))) errors.push('Unpin the incoming block before moving it');
      w.push({ ...d });
    }
    const update = (id, start, end, date, tier = 0) => { w = w.map(e => e.id === id ? { ...e, start, end, date: date || e.date } : e); previewMoves.push({id,start,end,date:w.find(e=>e.id===id)?.date,tier}); };
    function push(id, dir, boundary, path = new Set(), tier = 0) {
      if (--budget < 0) return false;
      const mover = w.find(e => e.id === id);
      if (!mover || fixed(mover) || path.has(id)) return false;
      const dur = mover.end - mover.start;
      const start = dir === 'up' ? boundary - dur : boundary, end = start + dur;
      const hits = w.filter(e => e.id !== id && e.date === mover.date && overlaps(start, end, e.start, e.end))
        .sort((a, b) => dir === 'up' ? b.end - a.end || a.id.localeCompare(b.id) : a.start - b.start || a.id.localeCompare(b.id));
      const offDay = start < 0 || end > DAY_MIN;
      if (!hits.length && !offDay) { update(id, start, end, undefined, tier); return true; }
      const ns = dir === 'up' ? Math.max(0, ...hits.map(e => e.end)) : Math.max(0, start);
      const ne = dir === 'up' ? Math.min(DAY_MIN, end) : Math.min(DAY_MIN, ...hits.map(e => e.start));
      const shrinkOK = ne - ns >= MIN_DUR && ne - ns <= dur && C.isFree(w, mover.date, ns, ne, id);
      const key = [id, dir, boundary, ...hits.map(e => e.id)].join(':');
      const step = { key, moverId: id, title: mover.title, iso: mover.date, dir, start, end,
        blockerIds: hits.map(e => e.id), blockers: hits.map(e => ({ id: e.id, title: e.title, start: e.start, end: e.end })),
        shrink: shrinkOK ? { start: ns, end: ne } : null };
      const saved = w, savedSteps = steps.slice(), savedMoves = previewMoves.slice();
      const candidates = choices[key] ? [choices[key]] : ['push', 'shrink'];
      for (const choice of candidates) {
        w = saved; steps = savedSteps.slice(); previewMoves = savedMoves.slice();
        steps.push({ ...step, choice });
        if (choice === 'shrink') {
          if (!shrinkOK) continue;
          update(id, ns, ne, undefined, tier); return true;
        }
        if (offDay || hits.some(e => fixed(e) || path.has(e.id))) continue;
        update(id, start, end, undefined, tier);
        const childTier = steps.length;
        let boundary2 = dir === 'up' ? start : end, ok = true;
        const nextPath = new Set([...path, id]);
        for (const hit of hits) {
          const live = w.find(e => e.id === hit.id);
          if (!overlaps(start, end, live.start, live.end)) continue;
          if (!push(hit.id, dir, boundary2, nextPath, childTier)) { ok = false; break; }
          const moved = w.find(e => e.id === hit.id);
          boundary2 = dir === 'up' ? moved.start : moved.end;
        }
        if (ok) return true;
      }
      w = saved; steps = savedSteps; previewMoves = savedMoves; return false;
    }
    if (!errors.length) {
      for (const m of action.mut || []) {
        const old = original.get(m.id);
        if (!old || fixed(old)) { errors.push('A pinned or locked block is in the way'); break; }
        update(m.id, m.start, m.end, m.date);
      }
      for (const task of action.pushes || []) {
        // A block can be both a pack target and a downstream cascade blocker.
        // Re-visiting it must not promote that later movement into tier zero.
        const tier = previewMoves.filter(m=>m.id===task.moverId).reduce((n,m)=>Math.max(n,m.tier),0);
        if (!push(task.moverId, task.dir, task.boundary, new Set(), tier)) { errors.push('Not enough room without moving a protected block'); break; }
      }
    }
    const checked = validatePlan(base, w, [...incoming]);
    errors.push(...checked.errors);
    const changedIds = w.filter(e => !original.has(e.id) || geometry(original.get(e.id)) !== geometry(e)).map(e => e.id);
    return { result: w, steps, errors, collisions: checked.collisions, valid: !errors.length && checked.valid,
      changedIds, previewMoves, stashIds: [...stash], incomingIds: [...incoming], drops, action, choices, base };
  }
  function resolveDrop(board, iso, targetStart, dur, excludeId, config = {}) {
    if (!C.validDate(iso) || !Number.isFinite(targetStart) || !Number.isFinite(dur) || dur <= 0 || dur > DAY_MIN)
      return { ok: false, start: 0, end: 0, options: [], overlapperIds: [], error: 'Invalid date or duration' };
    const start = clamp(snap(targetStart), 0, DAY_MIN - dur), end = start + dur;
    const original = board.find(e => e.id === excludeId);
    const drop = { ...(original || {}), id: excludeId || '__drop', date: iso, start, end, title: original?.title || 'Incoming block' };
    if (original && !canMove(original, true) && geometry(original) !== geometry(drop)) return { ok: false, start, end, options: [], overlapperIds: [], error: 'Unpin this block before moving it' };
    const evs = C.dayEvents(board, iso, excludeId);
    if (C.isFree(board, iso, start, end, excludeId)) return { ok: true, start, end };
    const hits = evs.filter(e => intersection(drop, e));
    const options = [], seen = new Set(), stashIds = config.stashIds || [], protectedIds = config.protectedIds || [];
    function add(key, kind, label, s, e, action = {}, desc = '') {
      const drops = [{ ...drop, start: s, end: e }];
      const act = { kind, ...action, protectedIds, stashIds: action.stashIds || stashIds };
      const plan = evaluatePlan(board, drops, act);
      if (!plan.valid) return;
      const signature = kind + JSON.stringify(plan.result.map(b => [b.id, b.date, b.start, b.end]).sort()) + plan.stashIds.slice().sort();
      if (seen.has(signature)) return;
      seen.add(signature);
      options.push({ key, kind, label, desc: desc || label, start: s, end: e, originStart: s, originEnd: e, ...act, plan });
    }
    function pack(key, s, e, cut) {
      const ov = evs.filter(b => !stashIds.includes(b.id) && overlaps(s, e, b.start, b.end));
      let up = s, down = e;
      const pushes = [];
      for (const b of ov.slice(0, cut).reverse()) { pushes.push({ moverId: b.id, dir: 'up', boundary: up }); up -= b.end - b.start; }
      for (const b of ov.slice(cut)) { pushes.push({ moverId: b.id, dir: 'down', boundary: down }); down += b.end - b.start; }
      add(key, 'scootch', key === 'both' ? 'Apart' : key === 'up' ? 'Up' : key === 'down' ? 'Down' : `${cut} ↑ · ${ov.length - cut} ↓`, s, e, { pushes }, `Place at ${C.fmtTime(s)} · ${cut} up, ${ov.length - cut} down${stashIds.length ? ` · ${stashIds.length} to tray` : ''}`);
    }
    const activeHits = hits.filter(e => !stashIds.includes(e.id));
    const cut = activeHits.filter(e => (e.start + e.end) / 2 < start + dur / 2).length;
    pack('both', start, end, cut);
    if (hits.length <= 2 && !stashIds.length) {
      const us = hits[hits.length - 1].start - dur, ds = hits[0].end;
      if (us >= 0) pack('up', us, us + dur, evs.filter(b => overlaps(us, us + dur, b.start, b.end)).length);
      if (ds + dur <= DAY_MIN) pack('down', ds, ds + dur, 0);
      // For a swallowed single neighbor, keep the drop fixed as the other direction.
      if (hits.length === 1) pack(cut ? 'up' : 'down', start, end, cut);
    } else { pack('up', start, end, activeHits.length); pack('down', start, end, 0); }
    if (config.cut != null) pack('custom', start, end, clamp(config.cut, 0, activeHits.length));
    const gap = C.gaps(board, iso, excludeId).filter(([s, e]) => e - s >= MIN_DUR && e - s < dur && overlaps(start, end, s, e))
      .sort((a, b) => Math.abs((a[0] + a[1]) / 2 - (start + end) / 2) - Math.abs((b[0] + b[1]) / 2 - (start + end) / 2))[0];
    if (gap && !stashIds.length) add('squeeze', 'squeeze', 'Squeeze', gap[0], gap[1], {}, `Shorten incoming block to ${C.fmtDur(gap[1] - gap[0])}`);
    if (hits.every(canStash)) add('clear', 'stash', 'Clear', start, end, { stashIds: hits.map(e => e.id) }, `Send ${hits.length} blocks to the tray and place this block`);
    if (original && hits.length === 1 && canMove(hits[0]) && !protectedIds.includes(hits[0].id)) {
      const other = hits[0];
      add('swap', 'swap', 'Swap', other.start, other.start + dur,
        { mut: [{ id: other.id, date: original.date, start: original.start, end: original.start + other.end - other.start }], targetId: other.id, stashIds: [] }, `Trade scheduled positions with “${other.title}”`);
    }
    return { ok: false, start, end, options, overlapperIds: hits.map(e => e.id), blockers: hits, gap, nAbove: hits[0], nBelow: hits[hits.length - 1] };
  }
  function boardForDates(events, rules, isos) {
    const dates = [...new Set(isos)].filter(C.validDate);
    const days = dates.map(iso => { const date = C.dateFromIso(iso); return { iso, date, dowIdx: (date.getDay() + 6) % 7, dom: date.getDate(), monthIdx: date.getMonth() }; });
    return events.concat(C.recurringFor(rules, days));
  }
  function resolveGroup(board, drops) {
    const incoming = new Set(drops.map(d => d.id));
    const hits = board.filter(e => !incoming.has(e.id) && drops.some(d => intersection(e, d)));
    const options = [];
    const add = (key, kind, ds, action, label) => { const plan = evaluatePlan(board, ds, {kind,...action}); if (plan.valid) options.push({key,kind,label,desc:label,drops:ds,...action,plan}); };
    for (const dir of ['up','down']) {
      const pushes = hits.map(e => {
        const adjacent = drops.filter(d => intersection(e,d));
        return {moverId:e.id,dir,boundary:dir === 'up' ? Math.min(...adjacent.map(d=>d.start)) : Math.max(...adjacent.map(d=>d.end))};
      }).sort((a,b)=>dir === 'up' ? b.boundary-a.boundary : a.boundary-b.boundary);
      add(dir,'scootch',drops,{pushes},dir === 'up' ? 'Up' : 'Down');
    }
    if (hits.every(canStash)) add('clear','stash',drops,{stashIds:hits.map(e=>e.id)},'Clear & move group');
    return {ok:false,options,blockers:hits,overlapperIds:hits.map(e=>e.id)};
  }
  Object.assign(C, { canMove, canStash, geometry, validatePlan, evaluatePlan, resolveDrop, resolveGroup, boardForDates });
})();
