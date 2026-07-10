/* ============================================================
   Chrono — calendar core. Pure logic, zero React.
   Time math, snapping, overlap/gap/fit detection, and the
   drop-resolution engine that decides how a block can wedge
   between its neighbors. Plus seed data + localStorage.
   Everything hangs off window.CHRONO.
   ============================================================ */
(function () {
  const DAY_MIN = 1440;
  const SNAP = 15;                 // minute grid
  const PX_PER_MIN = 0.92;         // vertical scale (15min ≈ 13.8px)
  const MIN_DUR = 15;              // a block can never be shorter than this
  const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MONTHS_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  /* ---- time helpers ---- */
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const snap = (min, step = SNAP) => Math.round(min / step) * step;
  function fmtTime(min) {
    min = ((min % DAY_MIN) + DAY_MIN) % DAY_MIN;
    let h = Math.floor(min / 60), m = min % 60;
    const ap = h < 12 ? "AM" : "PM";
    let h12 = h % 12; if (h12 === 0) h12 = 12;
    return h12 + ":" + String(m).padStart(2, "0") + " " + ap;
  }
  function fmtDur(min) {
    const h = Math.floor(min / 60), m = min % 60;
    if (h && m) return h + "h " + m + "m";
    if (h) return h + "h";
    return m + "m";
  }
  /* big, glanceable duration for the tray ("30min", "1.5hr", "2hr") */
  function fmtDurBig(min) {
    if (min < 60) return min + "min";
    const h = min / 60;
    return (Number.isInteger(h) ? h : Math.round(h * 10) / 10) + "hr";
  }

  /* ---- date helpers (week is keyed by real ISO dates) ---- */
  function isoOf(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function mondayOf(d) {
    const x = new Date(d); x.setHours(0, 0, 0, 0);
    const wd = (x.getDay() + 6) % 7;   // 0 = Monday
    x.setDate(x.getDate() - wd);
    return x;
  }
  function weekDates(monday) {
    const out = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday); d.setDate(monday.getDate() + i);
      out.push({ iso: isoOf(d), dow: DAY_NAMES[i], dowIdx: i, dom: d.getDate(), month: MONTHS[d.getMonth()], monthIdx: d.getMonth(), date: d });
    }
    return out;
  }
  function addWeeks(monday, n) { const d = new Date(monday); d.setDate(d.getDate() + n * 7); return d; }
  function addMonths(d, n) { const x = new Date(d); x.setDate(1); x.setMonth(x.getMonth() + n); return x; }
  function dateFromIso(iso) { const p = iso.split("-").map(Number); return new Date(p[0], p[1] - 1, p[2]); }

  /* a Monday-first month grid: 4–6 weeks covering `anchor`'s month, each
     day tagged inMonth so the view can dim the spill-over days. Same iso/
     mondayOf conventions as the week grid so events line up identically. */
  function monthMatrix(anchor) {
    const y = anchor.getFullYear(), m = anchor.getMonth();
    const first = new Date(y, m, 1);
    const lead = (first.getDay() + 6) % 7;               // Mon = 0
    const dim = new Date(y, m + 1, 0).getDate();
    const rows = Math.ceil((lead + dim) / 7);
    const cur = mondayOf(first), weeks = [];
    for (let w = 0; w < rows; w++) {
      const row = [];
      for (let i = 0; i < 7; i++) {
        row.push({ iso: isoOf(cur), date: new Date(cur), dom: cur.getDate(), dowIdx: i,
          inMonth: cur.getMonth() === m, monthIdx: cur.getMonth(), month: MONTHS[cur.getMonth()] });
        cur.setDate(cur.getDate() + 1);
      }
      weeks.push(row);
    }
    return weeks;
  }

  /* ---- overlap / gaps / fit ---- */
  const overlaps = (aS, aE, bS, bE) => aS < bE && bS < aE;
  function dayEvents(events, iso, excludeId) {
    return events.filter(e => e.date === iso && e.id !== excludeId).sort((a, b) => a.start - b.start);
  }
  function isFree(events, iso, s, e, excludeId) {
    /* answers "is this span free" — NOT "is this a legal block size". Rejecting
       spans < MIN_DUR here made any sub-15-min block (e.g. a 10-min Google
       event) unmovable forever and starved the resolver of options on an
       otherwise-empty day. Minimum size is enforced where blocks are CREATED
       or RESIZED, not where they're placed. */
    if (s < 0 || e > DAY_MIN || e - s <= 0) return false;
    return !dayEvents(events, iso, excludeId).some(ev => overlaps(s, e, ev.start, ev.end));
  }
  function gaps(events, iso, excludeId) {
    const evs = dayEvents(events, iso, excludeId);
    const out = []; let cur = 0;
    for (const ev of evs) { if (ev.start > cur) out.push([cur, ev.start]); cur = Math.max(cur, ev.end); }
    if (cur < DAY_MIN) out.push([cur, DAY_MIN]);
    return out;
  }
  /* gaps big enough to hold `dur` — used for availability highlighting */
  function fitBands(events, iso, dur, excludeId) {
    return gaps(events, iso, excludeId).filter(g => g[1] - g[0] >= dur);
  }
  /* the complement of the fit bands across the day — where the block WON'T go
     (occupied time + gaps too small). Used for the red "no-fit" overlay. */
  function noFitBands(events, iso, dur, excludeId) {
    const fit = fitBands(events, iso, dur, excludeId).slice().sort((a, b) => a[0] - b[0]);
    const out = []; let cur = 0;
    for (const [s, e] of fit) { if (s > cur) out.push([cur, s]); cur = Math.max(cur, e); }
    if (cur < DAY_MIN) out.push([cur, DAY_MIN]);
    return out;
  }

  /* clamp a resize so it can't run through a neighbor */
  function resizeBound(events, iso, id, edge) {
    const evs = dayEvents(events, iso, id);
    if (edge === "top") {       // how far up can the top go? to the bottom of the nearest event above
      const self = events.find(e => e.id === id);
      let lo = 0;
      for (const ev of evs) if (ev.end <= self.start) lo = Math.max(lo, ev.end);
      return lo;
    } else {                    // bottom edge: top of nearest event below
      const self = events.find(e => e.id === id);
      let hi = DAY_MIN;
      for (const ev of evs) if (ev.start >= self.end) hi = Math.min(hi, ev.start);
      return hi;
    }
  }

  /* ---- the drop-resolution engine ----
     A block of `dur` wants to land around `targetStart` on `iso`.
     Clean drop → { ok:true, start, end }.
     Otherwise → { ok:false, start, end, nAbove, nBelow, options }.
     Each option is either SCOOTCH (keep block where dropped, push the
     neighbour(s) away — cascades through their neighbours too) or
     SQUEEZE (shrink the block to fill the gap between neighbours,
     needs at least a 5-minute gap). ---- */
  /* push a specific block to a boundary and cascade onto whatever it then
     hits (works even when the block is fully swallowed by the drop). */
  /* Feasibility gates for a cascading push, modeled as a STACK: the pushed
     block and everything displaced compresses toward the day edge, and every
     block whose span the growing stack swallows JOINS the stack — so sibling
     volumes are all accounted (40 min of blocks can't "fit" in 30 min of
     room) and a locked block anywhere in the stack's path fails the gate.
     This mirrors what the step engine + drain backstop will actually execute,
     so a gate-approved option can't dead-end on geometry the gate never saw. */
  function pushUpFrom(events, iso, excludeId, blockId, ceil) {
    const evs = dayEvents(events, iso, excludeId);
    const seed = evs.find(e => e.id === blockId);
    if (!seed || seed.locked) return { ok: false };
    const inStack = new Set([blockId]);
    let cur = ceil;                        // bottom edge of the descending stack
    let queue = [seed];
    const moved = {};
    while (queue.length) {
      queue.sort((a, b) => b.end - a.end); // place lowest-sitting first, preserving vertical order
      const ev = queue.shift();
      const d = ev.end - ev.start, ns = cur - d;
      if (ns < 0) return { ok: false };
      moved[ev.id] = { id: ev.id, start: ns, end: cur };
      cur = ns;
      for (const e of evs) {
        if (inStack.has(e.id)) continue;
        if (overlaps(cur, ceil, e.start, e.end)) {
          if (e.locked) return { ok: false };
          inStack.add(e.id); queue.push(e);
        }
      }
    }
    return { ok: true, muts: Object.values(moved) };
  }
  function pushDownFrom(events, iso, excludeId, blockId, floor) {
    const evs = dayEvents(events, iso, excludeId);
    const seed = evs.find(e => e.id === blockId);
    if (!seed || seed.locked) return { ok: false };
    const inStack = new Set([blockId]);
    let cur = floor;                       // top edge of the ascending stack
    let queue = [seed];
    const moved = {};
    while (queue.length) {
      queue.sort((a, b) => a.start - b.start);
      const ev = queue.shift();
      const d = ev.end - ev.start, ne = cur + d;
      if (ne > DAY_MIN) return { ok: false };
      moved[ev.id] = { id: ev.id, start: cur, end: ne };
      cur = ne;
      for (const e of evs) {
        if (inStack.has(e.id)) continue;
        if (overlaps(floor, cur, e.start, e.end)) {
          if (e.locked) return { ok: false };
          inStack.add(e.id); queue.push(e);
        }
      }
    }
    return { ok: true, muts: Object.values(moved) };
  }

  /* Try to split every overlapped block clear of the drop in ONE move: stack
     the ones above the drop's centre so their run ends at `start`, and the ones
     below so their run starts at `end`, preserving order. Returns the mutation
     list (+ how many went each way) or null if it won't fit — a block would run
     off the day, or a shoved block would land on something outside the set. */
  function shoveApart(ovr, evs, start, end, center) {
    const upG = ovr.filter(e => (e.start + e.end) / 2 < center).sort((a, b) => a.start - b.start);
    const dnG = ovr.filter(e => (e.start + e.end) / 2 >= center).sort((a, b) => a.start - b.start);
    const mut = [];
    let cursor = start;                          // up-group: stack upward, run ends at `start`
    for (let i = upG.length - 1; i >= 0; i--) {
      const b = upG[i], len = b.end - b.start;
      mut.unshift({ id: b.id, start: cursor - len, end: cursor });
      cursor -= len;
    }
    if (cursor < 0) return null;                  // ran off the top of the day
    cursor = end;                                 // down-group: stack downward, run starts at `end`
    for (let i = 0; i < dnG.length; i++) {
      const b = dnG[i], len = b.end - b.start;
      mut.push({ id: b.id, start: cursor, end: cursor + len });
      cursor += len;
    }
    if (cursor > DAY_MIN) return null;            // ran off the bottom of the day
    const movedIds = new Set(ovr.map(b => b.id));
    for (const m of mut)
      for (const o of evs)
        if (!movedIds.has(o.id) && overlaps(m.start, m.end, o.start, o.end)) return null;
    return { mut, up: upG.length, down: dnG.length };
  }

  /* Relocate the WHOLE dropped block to the nearest open slot that fits it — a
     "jump" that touches nothing else on the board. Always-available escape so
     the resolver is never empty. Returns an option carrying a signed delta
     caption, or null when the day has no gap big enough. */
  function jumpOption(events, iso, from, dur, excludeId) {
    const bands = fitBands(events, iso, dur, excludeId);
    if (!bands.length) return null;
    let best = null;
    for (const band of bands) {
      const cand = clamp(snap(from), band[0], band[1] - dur);
      const dist = Math.abs(cand - from);
      // nearest wins; on a tie prefer the LATER slot (a missed drop nudges forward)
      if (!best || dist < best.dist - 0.5 || (Math.abs(dist - best.dist) <= 0.5 && cand > best.start))
        best = { start: cand, dist };
    }
    if (!best || !isFree(events, iso, best.start, best.start + dur, excludeId)) return null;
    const s = best.start, delta = s - from;
    if (delta === 0) return null;                          // already where they aimed (shouldn't happen on a conflict)
    const mag = (delta > 0 ? "+" : "−") + fmtDur(Math.abs(delta));
    return { kind: "jump", key: "jump", label: "Jump", cap: mag,
      desc: `Move this to ${fmtTime(s)} — nearest open slot (${mag})`,
      start: s, end: s + dur, mut: [], toastMsg: `Jumped to ${fmtTime(s)}` };
  }

  /* Keep the dropped block where it is and relocate ONLY the block(s) it lands
     on to their nearest fitting gap — a single quiet hop, no cascade. Returns an
     option (one-shot mut), or null if any displaced block has nowhere to go.
     Scoped to 1–2 overlappers; the drop's slot must be free of locked blocks. */
  function parkOption(events, iso, start, end, ovr, excludeId) {
    const movedIds = new Set(ovr.map(b => b.id));
    // working board = the day minus the blocks we'll move, plus the drop in its slot
    let board = dayEvents(events, iso, excludeId).filter(e => !movedIds.has(e.id))
      .concat([{ id: "__drop__", date: iso, start, end }]);
    const mut = [];
    for (const b of ovr) {
      const len = b.end - b.start;
      const bands = fitBands(board, iso, len, null);
      if (!bands.length) return null;
      let best = null;
      for (const band of bands) {
        const cand = clamp(snap(b.start), band[0], band[1] - len);
        const dist = Math.abs(cand - b.start);
        if (!best || dist < best.dist) best = { start: cand, dist };
      }
      mut.push({ id: b.id, start: best.start, end: best.start + len });
      board = board.concat([{ id: b.id, date: iso, start: best.start, end: best.start + len }]);
    }
    const one = ovr.length === 1, dest = one ? fmtTime(mut[0].start) : null;
    return { kind: "park", key: "park", label: "Park",
      desc: one ? `Move "${ovr[0].title}" to ${dest}; this stays put`
                : `Move ${ovr.length} blocks to their nearest gaps; this stays put`,
      start, end, mut, toastMsg: one ? `Parked "${ovr[0].title}" at ${dest}` : `Parked ${ovr.length} blocks` };
  }

  function resolveDrop(events, iso, targetStart, dur, excludeId) {
    let start = clamp(snap(targetStart), 0, DAY_MIN - dur);
    let end = start + dur;
    if (isFree(events, iso, start, end, excludeId)) return { ok: true, start, end };

    const center = start + dur / 2;
    const evs = dayEvents(events, iso, excludeId);
    let nAbove = null, nBelow = null;
    for (const ev of evs) {
      if (ev.start < center) { if (!nAbove || ev.end > nAbove.end) nAbove = ev; }
      else { if (!nBelow || ev.start < nBelow.start) nBelow = ev; }
    }
    const overlapN = nAbove && nAbove.end > start;
    const overlapS = nBelow && nBelow.start < end;
    const gapTop = nAbove ? nAbove.end : 0;
    const gapBottom = nBelow ? nBelow.start : DAY_MIN;
    const gapSize = gapBottom - gapTop;

    const allOv = evs.filter(e => overlaps(start, end, e.start, e.end));
    const lockedOv = allOv.filter(e => e.locked);
    const freeOv = allOv.filter(e => !e.locked);

    const options = [];
    const sorted = freeOv.slice().sort((a, b) => a.start - b.start);
    /* "Clear & drop" — park every overlapped free block in the tray so the
       dropped block takes the slot outright. Offered wherever 2+ free blocks
       sit under the drop and nothing locked is in the way. */
    const clearDrop = () => ({ kind: "stash", key: "clear", label: "Clear & drop",
      desc: `Send ${sorted.length} block${sorted.length > 1 ? "s" : ""} to the tray; this takes the slot`,
      start, end, mut: [], stashIds: sorted.map(c => c.id) });
    /* nearest-open-slot relocate — offered in every conflict so there's always
       at least one valid escape (the resolver is never empty) */
    const jumpOpt = jumpOption(events, iso, start, dur, excludeId);

    /* MORE THAN TWO blocks under the drop → STASH first. Tuck the middle
       block(s) into the tray (glowing), reducing this to a two-block
       situation; the app re-resolves into scootch / shrink. */
    if (sorted.length > 2 && lockedOv.length === 0) {
      /* Too many blocks under the drop to scootch one at a time. Offer the two
         bulk answers — CLEAR & DROP (park them all in the tray, this block takes
         the slot) and SHOVE APART (push them out of the way in one move, when
         they all still fit) — plus squeeze as the leave-everything-put escape. */
      options.push(clearDrop());
      const shove = shoveApart(sorted, evs, start, end, center);
      if (shove) {
        const parts = [];
        if (shove.up) parts.push(`${shove.up} up`);
        if (shove.down) parts.push(`${shove.down} down`);
        options.push({ kind: "shove", key: "apart", label: "Shove apart",
          desc: `Push ${parts.join(" & ")}; drop in between`,
          start, end, mut: shove.mut, toastMsg: "Shoved apart" });
      }
      if (gapSize >= MIN_DUR && gapSize < dur)   // never mint a sub-MIN_DUR sliver
        options.push({ kind: "squeeze", key: "squeeze", label: "Squeeze to fit",
          desc: `Or shrink to ${fmtDur(gapSize)} and leave everything put`, start: gapTop, end: gapBottom, mut: [] });
      if (jumpOpt) options.push(jumpOpt);
      return { ok: false, start, end, nAbove, nBelow, options, gap: [gapTop, gapBottom], overlapperIds: freeOv.map(c => c.id) };
    }

    /* ONE or TWO blocks — scootch is always named (even if a block is fully
       swallowed; pushUp/DownFrom move it out regardless). */
    /* Scootch options carry a `pushes` seed (which neighbour to nudge,
       which way, to what boundary). The app resolves that chain one
       domino at a time, confirming whenever a push hits another block.
       pushUp/DownFrom here is only a feasibility gate — does a full
       push even fit — so we never offer an unresolvable scootch. */
    if (sorted.length === 2) {
      const A = sorted[0], B = sorted[1];
      if (pushUpFrom(events, iso, excludeId, A.id, start).ok && pushDownFrom(events, iso, excludeId, B.id, end).ok)
        options.push({ kind: "scootch", key: "both", label: `Scootch "${A.title}" up & "${B.title}" down`,
          desc: `Keep this at ${fmtTime(start)}; push both aside`, start, end, originStart: start, originEnd: end,
          pushes: [{ moverId: A.id, dir: "up", boundary: start }, { moverId: B.id, dir: "down", boundary: end }] });
      const us = B.start - dur;
      const upTasks = us >= 0 ? slidPushes(events, evs, iso, excludeId, us, B.start, "up", [B.id]) : null;
      if (upTasks)
        options.push({ kind: "scootch", key: "up", label: `Scootch "${A.title}" up`,
          desc: `Slide this below "${B.title}"; push "${A.title}" up`, start: us, end: B.start, originStart: us, originEnd: B.start,
          pushes: upTasks });
      const dn2 = A.end;
      const dnTasks = dn2 + dur <= DAY_MIN ? slidPushes(events, evs, iso, excludeId, dn2, dn2 + dur, "down", [A.id]) : null;
      if (dnTasks)
        options.push({ kind: "scootch", key: "down", label: `Scootch "${B.title}" down`,
          desc: `Sit this below "${A.title}"; push "${B.title}" down`, start: dn2, end: dn2 + dur, originStart: dn2, originEnd: dn2 + dur,
          pushes: dnTasks });
    } else if (sorted.length === 1) {
      /* The drop lands on a single block A. Always offer two options that
         keep the dropped block FLANKED between its neighbours:
          • push A out of the way in its natural direction (drop stays put), and
          • slide the drop to A's other side, nudging the next neighbour only
            if the slid spot actually hits it (otherwise it just drops in).
         (The old code pushed A in BOTH directions, so one option shoved A
         past the drop and left it stranded at the top/bottom.) */
      const A = sorted[0];
      const aUpper = (A.start + A.end) / 2 < center;
      if (aUpper) {
        if (pushUpFrom(events, iso, excludeId, A.id, start).ok)
          options.push({ kind: "scootch", key: "up", label: `Scootch "${A.title}" up`,
            desc: `Keep this at ${fmtTime(start)}; push "${A.title}" up`, start, end, originStart: start, originEnd: end,
            pushes: [{ moverId: A.id, dir: "up", boundary: start }] });
        const dn2 = A.end;       // slide the drop just below A; push EVERYTHING in the slid spot down
        const dnTasks = dn2 + dur <= DAY_MIN ? slidPushes(events, evs, iso, excludeId, dn2, dn2 + dur, "down", [A.id]) : null;
        if (dnTasks) {
          const first = dnTasks.length ? evs.find(e => e.id === dnTasks[0].moverId) : null;
          options.push({ kind: "scootch", key: "down", label: first ? `Scootch "${first.title}" down` : `Drop below "${A.title}"`,
            desc: first ? `Sit this below "${A.title}"; push ${dnTasks.length > 1 ? dnTasks.length + " blocks" : `"${first.title}"`} down` : `Sit this just below "${A.title}"`,
            start: dn2, end: dn2 + dur, originStart: dn2, originEnd: dn2 + dur,
            pushes: dnTasks });
        }
      } else {
        if (pushDownFrom(events, iso, excludeId, A.id, end).ok)
          options.push({ kind: "scootch", key: "down", label: `Scootch "${A.title}" down`,
            desc: `Keep this at ${fmtTime(start)}; push "${A.title}" down`, start, end, originStart: start, originEnd: end,
            pushes: [{ moverId: A.id, dir: "down", boundary: end }] });
        const us = A.start - dur;   // slide the drop just above A; push EVERYTHING in the slid spot up
        const upTasks = us >= 0 ? slidPushes(events, evs, iso, excludeId, us, us + dur, "up", [A.id]) : null;
        if (upTasks) {
          const first = upTasks.length ? evs.find(e => e.id === upTasks[0].moverId) : null;
          options.push({ kind: "scootch", key: "up", label: first ? `Scootch "${first.title}" up` : `Drop above "${A.title}"`,
            desc: first ? `Slide this above "${A.title}"; push ${upTasks.length > 1 ? upTasks.length + " blocks" : `"${first.title}"`} up` : `Sit this just above "${A.title}"`,
            start: us, end: us + dur, originStart: us, originEnd: us + dur,
            pushes: upTasks });
        }
      }
    }

    /* CLEAR & DROP for the two-block case too — one click parks both and the
       dropped block takes the slot (the 3+ case added it above and returned) */
    if (sorted.length === 2 && lockedOv.length === 0) options.push(clearDrop());

    /* SQUEEZE — shrink the block into the gap between neighbours (≥ MIN_DUR,
       so a squeeze can never mint an unmovable sub-grid sliver) */
    if (gapSize >= MIN_DUR && gapSize < dur) {
      const between = nAbove && nBelow ? `between "${nAbove.title}" & "${nBelow.title}"`
        : nAbove ? `after "${nAbove.title}"` : nBelow ? `before "${nBelow.title}"` : "here";
      options.push({ kind: "squeeze", key: "squeeze", label: "Squeeze to fit",
        desc: `Shrink to ${fmtDur(gapSize)} ${between}`,
        start: gapTop, end: gapBottom, mut: [] });
    }

    /* PARK — keep the drop put, send only the block(s) it lands on to their
       nearest gap (1–2 overlappers, slot clear of locked) */
    if (sorted.length >= 1 && sorted.length <= 2 && lockedOv.length === 0) {
      const parkOpt = parkOption(events, iso, start, end, sorted, excludeId);
      if (parkOpt) options.push(parkOpt);
    }

    /* always-available relocate — keeps the resolver from ever being empty
       (especially when locked blocks block every push) */
    if (jumpOpt) options.push(jumpOpt);

    /* a scootch only moves free blocks — never offer one whose final
       placement still sits on top of a locked/recurring block (squeeze
       targets the gap between neighbours, so it's already safe) */
    const lockedAll = evs.filter(e => e.locked);
    let safeOptions = lockedAll.length
      ? options.filter(o => o.kind !== "scootch" || !lockedAll.some(L => overlaps(o.start, o.end, L.start, L.end)))
      : options;

    /* NEVER-EMPTY guarantee (the resolver is the human approval gate — the AI
       must always have a valid choice): if nothing else can place the block but
       stashing the free overlappers would clear the slot, offer Clear as a last
       resort. Only a slot held by a locked block is a true dead-end. */
    if (!safeOptions.length && freeOv.length &&
        isFree(events.filter(e => !freeOv.some(f => f.id === e.id)), iso, start, end, excludeId))
      safeOptions = [clearDrop()];

    return { ok: false, start, end, nAbove, nBelow, options: safeOptions, gap: [gapTop, gapBottom],
      overlapperIds: freeOv.map(c => c.id) };
  }

  /* the next block a mover sitting at [ds,de] runs into, in the push
     direction — used by the step-wise cascade to find the next domino */
  /* Every free block overlapping the slid span [s,e), as feasibility-gated
     push tasks — or null if ANY of them is locked / won't fit. Gated
     CUMULATIVELY: each push is simulated onto a working copy before the next
     is gated (so siblings can't all claim the same landing), and boundaries
     are STACKED (each advanced past the previous block) so the dominoes keep
     their vertical order and don't pause on each other at execution. */
  function slidPushes(events, evs, iso, excludeId, s, e, dir, skipIds) {
    const ov = evs.filter(x => !skipIds.includes(x.id) && overlaps(s, e, x.start, x.end))
      .sort((a, b) => dir === "up" ? b.end - a.end : a.start - b.start);
    const tasks = [];
    let sim = events;
    let boundary = dir === "up" ? s : e;
    for (const x of ov) {
      if (x.locked) return null;
      const r = dir === "up" ? pushUpFrom(sim, iso, excludeId, x.id, boundary)
                             : pushDownFrom(sim, iso, excludeId, x.id, boundary);
      if (!r.ok) return null;
      tasks.push({ moverId: x.id, dir, boundary });
      const byId = {}; r.muts.forEach(m => { byId[m.id] = m; });
      sim = sim.map(ev2 => byId[ev2.id] ? { ...ev2, start: byId[ev2.id].start, end: byId[ev2.id].end } : ev2);
      const dx = x.end - x.start;
      boundary = dir === "up" ? boundary - dx : boundary + dx;
    }
    return tasks;
  }

  function scootchConflict(events, iso, moverId, ds, de, dir) {
    const ov = dayEvents(events, iso, moverId).filter(e => overlaps(ds, de, e.start, e.end));
    if (!ov.length) return null;
    return dir === "up"
      ? ov.reduce((a, b) => b.end > a.end ? b : a)
      : ov.reduce((a, b) => b.start < a.start ? b : a);
  }

  /* ---- event types (colors), seeded; user-editable in settings ---- */
  const DEFAULT_TYPES = [
    { id: "focus",   name: "Focus / Deep Work", color: "#c026d3" },
    { id: "meeting", name: "Meeting",           color: "#3b82f6" },
    { id: "build",   name: "Build / Bench",     color: "#22c55e" },
    { id: "personal",name: "Personal",          color: "#f59e0b" },
    { id: "break",   name: "Break",             color: "#8b5cf6" },
    { id: "errand",  name: "Errand",            color: "#ef4444" },
    { id: "sleep",   name: "Sleep / Off-hours", color: "#6366f1" }
  ];

  /* seed a believable week relative to today */
  function seedEvents() {
    const wk = weekDates(mondayOf(new Date()));
    const E = [];
    let n = 0;
    const mk = (di, s, e, title, typeId, notes) => E.push({ id: "ev" + (++n), date: wk[di].iso, start: s, end: e, title, typeId, notes: notes || "" });
    mk(0, 540, 600, "Standup", "meeting");
    mk(0, 615, 750, "5070 Ti bench run", "build", "Time Spy + Steel Nomad, then 3h soak.");
    mk(0, 780, 825, "Lunch", "break");
    mk(0, 840, 990, "Deep work: drop engine", "focus");
    mk(1, 600, 690, "Client call — Meridian", "meeting", "Walk through the rotating GPU mount.");
    mk(1, 720, 765, "Lunch", "break");
    mk(1, 810, 960, "Custom loop leak test", "build");
    mk(2, 540, 570, "Standup", "meeting");
    mk(2, 600, 780, "Focus block", "focus");
    mk(2, 900, 990, "Etching proofs", "personal");
    mk(3, 570, 630, "Inbox + dispatch", "personal");
    mk(3, 660, 810, "PCB design review", "build", "Probe daughterboard rev B.");
    mk(3, 840, 900, "Gym", "personal");
    mk(4, 600, 690, "Showroom shoot", "personal");
    mk(4, 750, 870, "Deep work", "focus");
    mk(5, 600, 720, "Workshop maintenance", "build");
    return E;
  }

  const DEFAULT_TRAY = [
    { id: "t1", title: "Deep work", duration: 90, typeId: "focus", notes: "" },
    { id: "t2", title: "1:1", duration: 30, typeId: "meeting", notes: "" },
    { id: "t3", title: "Bench soak", duration: 180, typeId: "build", notes: "3-hour thermal soak." }
  ];

  /* ---- recurring rule engine ----
     A rule paints locked blocks onto matching days. Frequency is
     daily / weekly (byday) / monthly (bymonthday), OR a custom code
     body that returns a boolean given (date, dow, dom, month, iso).
     `segments` lets one rule own multiple time spans per day (so a
     sleep chain can wrap across midnight as 11pm–12am + 12am–6am). */
  const DEFAULT_RULES = [
    { id: "sleep", title: "Sleep", typeId: "sleep", freq: "daily", enabled: true,
      byday: [0, 1, 2, 3, 4, 5, 6], bymonthday: 1, code: "",
      segments: [{ start: 0, end: 360 }, { start: 1380, end: 1440 }],
      notes: "Auto sleep/wake chain. Edit the rule to change the hours or cadence." }
  ];

  function ruleMatches(rule, day) {
    if (rule.enabled === false) return false;
    if (rule.code && rule.code.trim()) {
      try {
        const fn = new Function("date", "dow", "dom", "month", "iso", rule.code);
        return !!fn(day.date, day.dowIdx, day.dom, day.monthIdx, day.iso);
      } catch (e) { return false; }
    }
    switch (rule.freq) {
      case "weekly":  return (rule.byday || []).includes(day.dowIdx);
      case "monthly": return day.dom === (rule.bymonthday || 1);
      case "daily":
      default:        return true;
    }
  }
  /* validate a custom-code rule without throwing; returns error string or "" */
  function ruleCodeError(code) {
    if (!code || !code.trim()) return "";
    try {
      const fn = new Function("date", "dow", "dom", "month", "iso", code);
      fn(new Date(), 0, 1, 0, "2026-01-01");
      return "";
    } catch (e) { return e.message; }
  }
  /* generate locked virtual events for the visible week */
  function recurringFor(rules, days) {
    const out = [];
    for (const d of days) {
      for (const r of (rules || [])) {
        if (!ruleMatches(r, d)) continue;
        const segs = (r.segments && r.segments.length) ? r.segments : [{ start: r.start || 0, end: r.end || 0 }];
        segs.forEach((sg, si) => {
          if (sg.end <= sg.start) return;
          out.push({ id: `rule:${r.id}:${d.iso}:${si}`, ruleId: r.id, date: d.iso,
            start: sg.start, end: sg.end, title: r.title, typeId: r.typeId,
            notes: r.notes || "", locked: true, recurring: true });
        });
      }
    }
    return out;
  }

  /* ---- persistence ---- */
  const KEY = "chrono-state-v1";
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const s = JSON.parse(raw);
        if (s && s.events) {
          if (!s.rules) s.rules = DEFAULT_RULES.map(r => ({ ...r }));
          if (!s.traySections) s.traySections = [];
          /* migrate: backfill any default types added in later versions
             (e.g. "sleep") so rules referencing them keep their colour */
          s.types = s.types || [];
          for (const dt of DEFAULT_TYPES) {
            if (!s.types.some(t => t.id === dt.id)) s.types.push({ ...dt });
          }
          return s;
        }
      }
    } catch (e) {}
    return { events: seedEvents(), types: DEFAULT_TYPES, tray: DEFAULT_TRAY, rules: DEFAULT_RULES, traySections: [], weekOffset: 0 };
  }
  function save(state) {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        events: state.events, types: state.types, tray: state.tray, rules: state.rules, traySections: state.traySections, weekOffset: state.weekOffset
      }));
    } catch (e) {}
  }
  function resetSeed() { try { localStorage.removeItem(KEY); } catch (e) {} return load(); }

  /* ---- portable file save / open (a JSON the user keeps on disk) ---- */
  /* Google-linkage fields never travel through files: an imported gid/etag from
     another machine/account/point-in-time would make Sync PATCH the wrong (or a
     stale) real event. Files carry plain local blocks; the link re-establishes
     itself on the next live pull. */
  function stripGcal(ev) {
    if (!ev || !ev.gcal) return ev;
    const c = { ...ev };
    delete c.gcal; delete c.gid; delete c.gcalId; delete c.etag; delete c.gBase; delete c.locked; delete c.tz; delete c.meeting;
    return c;
  }
  /* one shared dirty predicate — the grid's amber paint and the Sync badge
     MUST agree, so this is the only copy (a duplicated one already drifted) */
  function gDirty(e) {
    return !!e.gcal && !!e.gBase && (e.date !== e.gBase.date || e.start !== e.gBase.start ||
      e.end !== e.gBase.end || e.title !== e.gBase.title || (e.notes || "") !== (e.gBase.notes || ""));
  }
  function exportState(state) {
    return JSON.stringify({
      app: "chronoblocks", version: 1, savedAt: new Date().toISOString(),
      state: {
        /* Google events are EXCLUDED from files entirely — a stripped copy
           would duplicate every meeting when the file is opened and the next
           pull re-adds the originals. The live connection re-populates them. */
        events: (state.events || []).filter(e => !e.gcal), types: state.types, tray: state.tray,
        rules: state.rules, traySections: state.traySections, weekOffset: state.weekOffset
      }
    }, null, 2);
  }
  /* accept a wrapped { state } file or a bare state object; backfill defaults
     the same way load() does. Throws if it isn't a Chronoblocks save. */
  function parseImport(text) {
    const raw = JSON.parse(text);
    const s = raw && raw.state ? raw.state : raw;
    if (!s || !Array.isArray(s.events)) throw new Error("not a Chronoblocks save");
    s.events = s.events.map(stripGcal);          // older files may still carry linkage — never import it
    s.types = Array.isArray(s.types) ? s.types : DEFAULT_TYPES.map(t => ({ ...t }));
    for (const dt of DEFAULT_TYPES) if (!s.types.some(t => t.id === dt.id)) s.types.push({ ...dt });
    s.tray = Array.isArray(s.tray) ? s.tray : [];
    s.rules = Array.isArray(s.rules) ? s.rules : DEFAULT_RULES.map(r => ({ ...r }));
    s.traySections = Array.isArray(s.traySections) ? s.traySections : [];
    s.weekOffset = s.weekOffset || 0;
    return s;
  }

  const uid = (p) => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);

  window.CHRONO = {
    DAY_MIN, SNAP, PX_PER_MIN, MIN_DUR, DAY_NAMES, MONTHS, MONTHS_FULL,
    clamp, snap, fmtTime, fmtDur, fmtDurBig,
    isoOf, mondayOf, weekDates, addWeeks, addMonths, dateFromIso, monthMatrix,
    overlaps, dayEvents, isFree, gaps, fitBands, noFitBands, resizeBound, resolveDrop, scootchConflict,
    ruleMatches, ruleCodeError, recurringFor,
    DEFAULT_TYPES, DEFAULT_RULES, seedEvents, load, save, resetSeed, exportState, parseImport, gDirty, uid
  };
})();
