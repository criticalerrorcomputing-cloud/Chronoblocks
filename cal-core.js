/* ============================================================
   Chrono — calendar core. Pure logic, zero React.
   Time math, snapping, overlap/gap/fit detection, and seed data.
   Planning is in cal-engine.js; persistence is in cal-state.js.
   Everything hangs off window.CHRONO.
   ============================================================ */
(function () {
  const DAY_MIN = 1440;
  const SNAP = 15;                 // minute grid
  const PX_PER_MIN = 0.92;         // vertical scale (15min ≈ 13.8px)
  const MIN_DUR = 15;              // minimum user-requested squeeze/resize (Google raw spans are preserved)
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
    if (!Number.isFinite(s) || !Number.isFinite(e) || s < 0 || e > DAY_MIN || e - s <= 0) return false;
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

  /* generate locked virtual events for the visible week */
  function recurringFor(rules, days) {
    const out = [];
    for (const d of days) {
      for (const r of (rules || [])) {
        if (!window.CHRONO.ruleMatches(r, d)) continue;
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

  const uid = (p) => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);

  window.CHRONO = {
    DAY_MIN, SNAP, PX_PER_MIN, MIN_DUR, DAY_NAMES, MONTHS, MONTHS_FULL,
    clamp, snap, fmtTime, fmtDur, fmtDurBig,
    isoOf, mondayOf, weekDates, addWeeks, addMonths, dateFromIso, monthMatrix,
    overlaps, dayEvents, isFree, gaps, fitBands, noFitBands, resizeBound,
    recurringFor,
    DEFAULT_TYPES, DEFAULT_RULES, DEFAULT_TRAY, seedEvents, uid
  };
})();
