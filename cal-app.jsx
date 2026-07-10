/* ============================================================
   Chrono — app root. Owns all state and the single pointer-drag
   engine that powers move / resize / tray-drag / group-move /
   marquee-select. Components stay dumb; everything routes here.
   ============================================================ */
const { useState, useEffect, useRef, useMemo } = React;
const C = window.CHRONO;

let toastSeq = 0;

function CalendarApp() {
  const init = useRef(C.load()).current;
  const [events, setEvents] = useState(init.events);
  const [types, setTypes] = useState(init.types);
  const [tray, setTray] = useState(init.tray);
  const [rules, setRules] = useState(init.rules || C.DEFAULT_RULES);
  const [traySections, setTraySections] = useState(init.traySections || []);
  const [trayWidth, setTrayWidth] = useState(() => { try { return parseInt(localStorage.getItem("cb-tray-w"), 10) || 268; } catch (e) { return 268; } });
  const [unsortedCollapsed, setUnsortedCollapsed] = useState(false);
  const [weekOffset, setWeekOffset] = useState(init.weekOffset || 0);
  const [viewMode, setViewMode] = useState(() => { try { const v = localStorage.getItem("cb-view"); return (v === "month" || v === "year") ? v : "week"; } catch (e) { return "week"; } });
  const [monthOffset, setMonthOffset] = useState(0);
  const [yearOffset, setYearOffset] = useState(0);
  const [miniOpen, setMiniOpen] = useState(false);
  const [yearPickerOpen, setYearPickerOpen] = useState(false);
  const lastBinaryRef = useRef("week");
  useEffect(() => { try { localStorage.setItem("cb-view", viewMode); } catch (e) {} if (viewMode !== "year") lastBinaryRef.current = viewMode; }, [viewMode]);

  const [selectedIds, setSelectedIds] = useState([]);
  const [editingTitleId, setEditingTitleId] = useState(null);
  const [selectedTrayId, setSelectedTrayId] = useState(null);
  const [ctx, setCtx] = useState(null);
  const [editId, setEditId] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [collision, setCollision] = useState(null);
  const [cascade, setCascade] = useState(null);
  const [activeTier, setActiveTier] = useState(0);   // which resolver tier is live: 0 = tier one (collision), 1 = tier two (cascade step)
  const [preview, setPreview] = useState(null);   // { iso, moves } shadow preview for the hovered resolver option
  const [toasts, setToasts] = useState([]);
  const [trayHidden, setTrayHidden] = useState(false);
  const [gcalOn, setGcalOn] = useState(false);
  const [gcalBusy, setGcalBusy] = useState(false);
  const [helpOpen, setHelpOpen] = useState(() => { try { return localStorage.getItem("cb-help") !== "0"; } catch (e) { return true; } });
  useEffect(() => { try { localStorage.setItem("cb-help", helpOpen ? "1" : "0"); } catch (e) {} }, [helpOpen]);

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
  const clipboardRef = useRef([]);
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
  const goToday = () => viewMode === "year" ? setYearOffset(0) : viewMode === "month" ? setMonthOffset(0) : setWeekOffset(0);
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
  function openDay(iso) { setWeekOffset(weekOffsetFor(C.dateFromIso(iso))); setViewMode("week"); setMiniOpen(false); }
  function pickDate(date) { setWeekOffset(weekOffsetFor(date)); setViewMode("week"); setMiniOpen(false); }
  function openMonth(date) { const t = new Date(); setMonthOffset((date.getFullYear() - t.getFullYear()) * 12 + (date.getMonth() - t.getMonth())); setViewMode("month"); }
  function jumpToYear(Y) {
    const t = new Date();
    if (viewMode === "year") setYearOffset(Y - t.getFullYear());
    else if (viewMode === "month") setMonthOffset((Y - t.getFullYear()) * 12 + (monthAnchor.getMonth() - t.getMonth()));
    else { const ref = days[0].date; setWeekOffset(weekOffsetFor(new Date(Y, ref.getMonth(), ref.getDate()))); }
    setYearPickerOpen(false);
  }

  /* recurring (locked) blocks for the visible week, merged with real events */
  const recurring = useMemo(() => C.recurringFor(rules, days), [rules, days]);
  const allEvents = useMemo(() => events.concat(recurring), [events, recurring]);
  const allRef = useRef(allEvents);
  useEffect(() => { allRef.current = allEvents; }, [allEvents]);
  const eventsRef = useRef(events);
  useEffect(() => { eventsRef.current = events; }, [events]);
  const trayRef = useRef(tray);
  useEffect(() => { trayRef.current = tray; }, [tray]);

  /* ---------- undo / redo ----------
     Snapshots ALL persisted board slices — events, tray, types, rules,
     traySections — so stash/cascade, Open-a-file, Reset, and type/routine
     edits each undo as a single unit. (weekOffset is deliberately excluded:
     navigation isn't a board change.) The `applying` guard stops replays and
     bookkeeping writes (sync etags, Google pulls) from re-recording. A short
     tail is persisted so undo survives a reload. */
  const histRef = useRef({ past: [], future: [], applying: false });
  const snapOf = () => ({ events: eventsRef.current, tray: trayRef.current, types: typesRef.current, rules: rulesRef.current, traySections: traySectionsRef.current });
  const prevSnapRef = useRef({ events: init.events, tray: init.tray, types: init.types, rules: init.rules || C.DEFAULT_RULES, traySections: init.traySections || [] });
  const [histState, setHistState] = useState({ canUndo: false, canRedo: false });
  const typesRef = useRef(types); useEffect(() => { typesRef.current = types; }, [types]);
  const rulesRef = useRef(rules); useEffect(() => { rulesRef.current = rules; }, [rules]);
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
        histRef.current.past = t;
        setHistState(hs => ({ ...hs, canUndo: true }));
      }
    } catch (e) {}
  }, []);
  useEffect(() => {
    const h = histRef.current;
    const cur = { events, tray, types, rules, traySections };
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
    setEvents(s.events); setTray(s.tray);
    if (s.types) setTypes(s.types);
    if (s.rules) setRules(s.rules);
    if (s.traySections) setTraySections(s.traySections);
  }
  function undo() {
    const h = histRef.current;
    if (!h.past.length) return;
    h.applying = true;
    h.future.push(snapOf());
    const prev = h.past.pop();
    prevSnapRef.current = prev;
    applySnap(prev); setSelectedIds([]); setCollision(null); setCascade(null); setActiveTier(0); setPreview(null);
    syncHist(); toast("Undid last change");
  }
  function redo() {
    const h = histRef.current;
    if (!h.future.length) return;
    h.applying = true;
    h.past.push(snapOf());
    const next = h.future.pop();
    prevSnapRef.current = next;
    applySnap(next); setSelectedIds([]);
    syncHist(); toast("Redid change");
  }

  useEffect(() => { C.save({ events, types, tray, rules, traySections, weekOffset }); }, [events, types, tray, rules, traySections, weekOffset]);
  useEffect(() => { try { localStorage.setItem("cb-tray-w", String(trayWidth)); } catch (e) {} }, [trayWidth]);

  /* ---- portable save/open: download the whole calendar as a JSON file and
     load it back later. Opening replaces the board; Undo restores it (the
     history effect records events+tray on the swap). ---- */
  function saveToFile() {
    const text = C.exportState({ events, types, tray, rules, traySections, weekOffset });
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    const d = new Date(), p = n => String(n).padStart(2, "0");
    a.href = url;
    a.download = `chronoblocks-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    toast("Saved calendar to file");
  }
  function openFromFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";                              // allow re-picking the same file later
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let s;
      try { s = C.parseImport(String(reader.result)); }
      catch (err) { toast("Couldn't open — not a Chronoblocks save file"); return; }
      /* an opened file is a different board — drop the Google link so the
         next pull can't merge a foreign snapshot onto the live calendar */
      if (window.GCAL) window.GCAL.disconnect();
      try { localStorage.removeItem("gcal-connected"); } catch (e2) {}
      setGcalOn(false);
      setProposals([]);            // proposals reference the OLD board's blocks
      setEvents(s.events); setTray(s.tray); setTypes(s.types);
      setRules(s.rules); setTraySections(s.traySections); setWeekOffset(s.weekOffset);
      setSelectedIds([]); setCollision(null); setCascade(null); setActiveTier(0); setPreview(null);
      toast(`Opened "${file.name}" — Undo restores your previous blocks`);
    };
    reader.onerror = () => toast("Couldn't read that file");
    reader.readAsText(file);
  }

  /* ---- Google Calendar (two-way: pull + explicit Sync push) ----
     Pulled events live in the normal editable `events` state, tagged
     {gcal, gid, gcalId, etag, gBase, locked}. `locked` makes the RESOLVER
     treat them as immovable walls — placing a local block can never
     reschedule someone's real meeting as a side effect. Direct drags of
     the Google block itself still work (only `recurring` blocks refuse to
     drag); an edit marks it dirty (amber) until the user clicks Sync. */
  const GCAL_ID = "511353725934-ffpj551sb0bq4cb4i3mbngijck5m4cdd.apps.googleusercontent.com";
  /* a Google-linked block is "dirty" (needs pushing) when it's moved/edited away
     from gBase — ONE shared predicate (C.gDirty) so the grid's amber paint and
     the Sync badge can never disagree */
  const gDirty = C.gDirty;
  /* strip Google linkage from a block that's becoming a NEW local block (clones,
     splits) — a copy carrying the original's gid would make Sync PATCH the REAL
     Google event with the copy's data */
  const delink = (e) => { const { gcal, gid, gcalId, etag, gBase, locked, tz, meeting, ...rest } = e; return rest; };

  async function refreshGcal() {
    const G = window.GCAL; if (!G) return { count: 0, skipped: 0, range: "" };
    /* never mutate the board under an open resolver/cascade — the options on
       screen were computed against the board the user is looking at */
    if (resolvingRef.current) return { count: 0, skipped: 0, range: "", deferred: true };
    const first = new Date(days[0].iso + "T00:00:00");
    const last = new Date(days[days.length - 1].iso + "T00:00:00"); last.setDate(last.getDate() + 1);
    const { blocks, skipped } = await G.listRange(first.toISOString(), last.toISOString());
    const range = days[0].iso + " → " + days[days.length - 1].iso;
    console.log("[gcal] pulled for " + range, {
      timeMin: first.toISOString(), timeMax: last.toISOString(),
      shown: blocks.map(b => b.date + " " + b.title), skipped: skipped.map(s => s.skip + ": " + (s.title || ""))
    });
    /* WALLS are only real MEETINGS (other attendees / someone else's event) —
       those the resolver must never reschedule as a side effect. Your own solo
       Google events stay fully scootchable; the Sync click is the approval
       gate before any change reaches Google. */
    const pulled = blocks.map(b => ({ ...b, gcal: true, locked: !!b.meeting, gBase: { date: b.date, start: b.start, end: b.end, title: b.title, notes: b.notes || "" } }));
    /* merge rules:
       - clean local copy → take the fresh Google copy
       - DIRTY local copy → keep the user's unsynced edit, but adopt Google's
         CURRENT etag so a 412'd push can succeed after this refresh (keeping
         the old etag would deadlock Sync forever)
       - gcal events NOT in this pull (other weeks, or moved out of range) →
         carry them forward untouched; dropping them would silently destroy
         unsynced edits made on other weeks */
    /* a pull is BOOKKEEPING, not a user action — it must not become an undo
       step (Ctrl+Z would revive stale etags) or wipe pending redos */
    histRef.current.applying = true;
    setEvents(prev => {
      const local = {}; prev.forEach(e => { if (e.gcal) local[e.gid] = e; });
      const nonGcal = prev.filter(e => !e.gcal);
      const merged = pulled.map(p => { const l = local[p.gid]; return (l && gDirty(l)) ? { ...l, locked: !!p.locked, meeting: !!p.meeting, etag: p.etag } : p; });
      const pulledIds = new Set(pulled.map(p => p.gid));
      /* absent from the pull but dated INSIDE the pulled week = deleted on
         Google → let it go (unless the user has unsynced edits on it) */
      const inRange = (e) => e.date >= days[0].iso && e.date <= days[days.length - 1].iso;
      const carried = prev.filter(e => e.gcal && !pulledIds.has(e.gid) && (!inRange(e) || gDirty(e)));
      return nonGcal.concat(merged).concat(carried);
    });
    return { count: blocks.length, skipped: skipped.length, range };
  }
  async function connectGcal() {
    const G = window.GCAL;
    if (!G) { toast("Google library not loaded — check your connection"); return; }
    if (gcalOn) {                                   // already connected → this is a refresh
      try { const r = await refreshGcal(); toast(`${r.range}: ${r.count} shown${r.skipped ? `, ${r.skipped} skipped` : ""}`); }
      catch (e) { toast("Google: " + (e.message || e)); }
      return;
    }
    setGcalBusy(true);
    try {
      await G.connect({ interactive: true });
      try { localStorage.setItem("gcal-connected", "1"); } catch (e) {}
      const r = await refreshGcal();
      setGcalOn(true);
      toast(`Connected · ${r.range}: ${r.count} shown${r.skipped ? `, ${r.skipped} skipped (all-day/multi-day)` : ""}`);
    } catch (e) {
      toast("Google connect failed: " + (e.message || e));
    } finally { setGcalBusy(false); }
  }
  function disconnectGcal() {
    if (window.GCAL) window.GCAL.disconnect();
    try { localStorage.removeItem("gcal-connected"); } catch (e) {}
    setEvents(prev => prev.filter(e => !e.gcal));   // drop the local Google copies
    setGcalOn(false); toast("Disconnected from Google (local copies removed)");
  }
  /* push every unsynced local change to Google: PATCHes for edited Google
     events, INSERTs for blocks that don't exist on Google yet — the full
     "everything on the board lives on your calendar" model. Creates are
     confirmed first (they're new events on the user's REAL calendar);
     etag guards every update. Deletes still happen Google-side. */
  async function syncGcal() {
    const G = window.GCAL; if (!G) return;
    const dirty = eventsRef.current.filter(gDirty);
    let creates = eventsRef.current.filter(e => !e.gcal);
    if (!dirty.length && !creates.length) { toast("Nothing to sync — everything matches Google"); return; }
    /* creating events on the real calendar needs explicit consent — name them */
    if (creates.length) {
      const names = creates.slice(0, 8).map(e => `  • ${e.title} (${e.date} ${C.fmtTime(e.start)})`).join("\n");
      const yes = window.confirm(`Sync will CREATE ${creates.length} new event${creates.length === 1 ? "" : "s"} on your Google Calendar:\n\n${names}${creates.length > 8 ? `\n  …and ${creates.length - 8} more` : ""}\n\n${dirty.length ? `(plus ${dirty.length} update${dirty.length === 1 ? "" : "s"} to existing events)\n\n` : ""}Create them?`);
      if (!yes) {
        creates = [];
        if (!dirty.length) { toast("Sync cancelled"); return; }
        toast("Skipping new events — pushing updates only");
      }
    }
    setGcalBusy(true);
    try {
      /* token may have lapsed while the tab sat idle — reconnect first (silent
         when possible; this runs inside the click gesture so a popup is OK) */
      if (!G.connected()) {
        try { await G.connect({ interactive: false }); }
        catch (e1) { await G.connect({ interactive: true }); }
        setGcalOn(true);
      }
      let ok = 0, made = 0, fail = 0, conflict = 0, authLost = false;
      for (const e of dirty) {
        try {
          const updated = await G.patchEvent(e);
          /* bookkeeping-only write (etag/gBase) — mark it `applying` so the
             undo history does NOT record it; undoing a sync would revive a
             stale etag and deadlock every later push with 412s */
          histRef.current.applying = true;
          // baseline = what we PUSHED, so an edit made mid-sync stays flagged unsynced
          setEvents(prev => prev.map(x => x.id === e.id ? { ...x, etag: (updated && updated.etag) || x.etag, gBase: { date: e.date, start: e.start, end: e.end, title: e.title, notes: e.notes || "" } } : x));
          ok++;
        } catch (err) {
          const msg = String(err && err.message);
          if (/expired|Not connected/i.test(msg)) { authLost = true; break; }   // token died mid-batch — stop, don't cascade failures
          if (/(^|\D)412(\D|$)/.test(msg)) conflict++; else fail++;
        }
      }
      for (const e of (authLost ? [] : creates)) {
        try {
          const created = await G.insertEvent(e);
          if (!created || !created.id) { fail++; continue; }
          /* adopt the Google identity — the block is now a first-class linked
             event (solo, so NOT a wall) and future edits PATCH it */
          histRef.current.applying = true;
          const adopt = { gcal: true, gid: created.id, gcalId: "primary", etag: created.etag, meeting: false, locked: false,
            gBase: { date: e.date, start: e.start, end: e.end, title: e.title, notes: e.notes || "" } };
          eventsRef.current = eventsRef.current.map(x => x.id === e.id ? { ...x, ...adopt } : x);
          setEvents(prev => prev.map(x => x.id === e.id ? { ...x, ...adopt } : x));
          made++;
        } catch (err) {
          const msg = String(err && err.message);
          if (/expired|Not connected/i.test(msg)) { authLost = true; break; }
          fail++;
        }
      }
      if (authLost) { setGcalOn(false); toast(`Synced ${ok + made} — then the Google session expired. Reconnect and Sync again.`); return; }
      const bits = [];
      if (ok) bits.push(`${ok} updated`);
      if (made) bits.push(`${made} created`);
      toast(`Google: ${bits.length ? bits.join(" · ") : "nothing pushed"}${conflict ? ` · ${conflict} changed remotely — refresh, then re-sync` : ""}${fail ? ` · ${fail} failed` : ""}`);
    } catch (e) {
      toast("Google connect failed: " + (e.message || e));
    } finally { setGcalBusy(false); }
  }
  /* re-pull when the visible week changes while connected */
  useEffect(() => { if (gcalOn) refreshGcal().catch(() => {}); /* eslint-disable-next-line */ }, [weekOffset]);
  /* on load: reuse a stored token, or SILENTLY re-grant (no popup) if we were
     connected before — so refreshes don't re-auth */
  useEffect(() => {
    const G = window.GCAL; if (!G) return;
    G.init(GCAL_ID);
    let cancelled = false;
    const go = async () => {
      try {
        if (G.connected()) { if (!cancelled) { setGcalOn(true); await refreshGcal(); } return; }
        if (localStorage.getItem("gcal-connected") === "1") {
          await G.connect({ interactive: false });          // silent — no popup
          if (!cancelled) { setGcalOn(true); await refreshGcal(); }
        }
      } catch (e) { /* stay disconnected; the Connect button still works */ }
    };
    G.whenReady(go);
    return () => { cancelled = true; };
    /* eslint-disable-next-line */
  }, []);

  useEffect(() => {
    const go = () => { if (scrollRef.current) scrollRef.current.scrollTop = 7 * 60 * C.PX_PER_MIN - 40; };
    go(); requestAnimationFrame(go); const t = setTimeout(go, 80);
    return () => clearTimeout(t);
  }, []);

  /* While a resolver option is previewed, anchor on the BLOCK BEING PLACED and
     hold the view steady — only nudge the scroll if the drop itself is off-screen.
     (We used to frame the whole moved range, but a long shove/cascade then yanked
     the viewport to the top of the action — disorienting. Keeping the drop as a
     stable focal point lets the rest of the line slide around it.) */
  useEffect(() => {
    const sc = scrollRef.current;
    if (!preview || !sc) return;
    const pxmin = C.PX_PER_MIN;
    let ds = null, de = null;
    const dropId = preview.dropId;
    if (dropId && preview.pos && preview.pos[dropId]) { ds = preview.pos[dropId].start; de = preview.pos[dropId].end; }
    if (ds == null) {
      const ph = (preview.phantoms || []).find(p => p.drop) || (preview.phantoms || [])[0];
      if (ph) { ds = ph.start; de = ph.end; }
    }
    if (ds == null) return;                                       // no identifiable drop → leave the view put
    const M = 28, topPx = ds * pxmin - M, botPx = de * pxmin + M;
    const viewTop = sc.scrollTop, viewH = sc.clientHeight;
    let target = viewTop;
    if (topPx < viewTop) target = topPx;                          // drop sits above the fold → bring it down (minimum)
    else if (botPx > viewTop + viewH) target = botPx - viewH;     // drop sits below the fold → bring it up (minimum)
    target = Math.max(0, Math.min(target, sc.scrollHeight - viewH));
    if (Math.abs(target - viewTop) > 2) sc.scrollTo({ top: target, behavior: "smooth" });
  }, [preview]);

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
    const first = colRefs.current[0] && colRefs.current[0].getBoundingClientRect();
    if (first && clientX < first.left) return 0;
    return 6;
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
  const [proposals, setProposals] = useState(() => { try { const p = JSON.parse(localStorage.getItem("cb-proposals-v1") || "[]"); return Array.isArray(p) ? p : []; } catch (e) { return []; } });
  useEffect(() => { try { localStorage.setItem("cb-proposals-v1", JSON.stringify(proposals)); } catch (e) {} }, [proposals]);
  const proposalsRef = useRef(proposals); useEffect(() => { proposalsRef.current = proposals; }, [proposals]);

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
  const sanRule = (input, base) => {
    const src = { ...(base || {}), ...(input || {}) };
    if (!src.title || !Array.isArray(src.segments) || !src.segments.length) return null;
    const segments = [];
    for (const s of src.segments.slice(0, 12)) {
      const st = sanTime(s && s.start, 0, C.DAY_MIN - C.MIN_DUR);
      const en = sanTime(s && s.end, st + C.MIN_DUR, C.DAY_MIN);
      if (!(en > st)) return null;
      segments.push({ start: st, end: en });
    }
    const r = { title: String(src.title).slice(0, 120), segments };
    if (src.freq != null) r.freq = String(src.freq).slice(0, 40);
    if (src.days != null && Array.isArray(src.days)) r.days = src.days.map(Number).filter(n => n >= 0 && n <= 6);
    if (typeof src.enabled === "boolean") r.enabled = src.enabled;
    if (src.code != null) {
      const code = String(src.code).slice(0, 4000);
      if (C.ruleCodeError && C.ruleCodeError(code)) return null;
      r.code = code;
    }
    r.typeId = typesRef.current.some(t => t.id === src.typeId) ? src.typeId : (base ? base.typeId : typesRef.current[0].id);
    r.id = base ? base.id : C.uid("rule");
    return r;
  };
  /* the REAL board for a target date: all events (any week) + that week's
     routine walls — never validate against the visible week only, or an AI
     placement one week out sails through a locked Sleep routine */
  const boardFor = (iso) => {
    try { return eventsRef.current.concat(C.recurringFor(rulesRef.current, C.weekDates(C.mondayOf(C.dateFromIso(iso))))); }
    catch (e) { return eventsRef.current; }
  };
  const optSummary = (o) => ({ key: o.key, kind: o.kind, label: o.label, desc: o.desc || "", start: o.start, end: o.end });
  /* one-shot option kinds an AI may auto-apply when the toggle is ON — exactly
     the set the Settings copy promises. Shove/stash move or remove the CLIENT'S
     blocks, and scootch needs step-wise confirmation: those always ask. */
  const AI_AUTO_ORDER = ["jump", "squeeze", "park"];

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
    if (p.kind === "routine") {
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
      api.openResolverFor({ mode: "move", id: p.blockId, title: p.title, color: (typeMap[p.typeId] || {}).color }, p.iso, p.start, p.end);
    } else {
      api.openResolverFor({ mode: "tray", trayItem: { id: p.id, title: p.title, typeId: p.typeId, notes: p.notes || "" } }, p.iso, p.start, p.end);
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
      apiRef.current.applyResolution(opt, d, iso);
      toast(`AI auto-resolved with ${opt.kind} (${opt.desc || opt.label})`);
      return { ok: true, autoResolved: opt.kind, placed: { iso, start: opt.start, end: opt.end } };
    }
    return null;   // only step-wise options exist — even auto mode defers to the human
  }

  /* routine conflict scan — generated instances vs real events, out to the
     LAST scheduled event (min 4 weeks, capped at a year) so a conflict weeks
     away can't slip past a fixed 28-day horizon */
  function routineConflicts(rule) {
    const out = [];
    let maxIso = null;
    eventsRef.current.forEach(e => { if (!maxIso || e.date > maxIso) maxIso = e.date; });
    const mon = C.mondayOf(new Date());
    const weeks = Math.min(52, Math.max(4,
      maxIso ? Math.ceil((C.dateFromIso(maxIso).getTime() - mon.getTime()) / (7 * 86400000)) + 1 : 4));
    for (let w = 0; w < weeks; w++) {
      const ds = C.weekDates(C.addWeeks(mon, w));
      const inst = C.recurringFor([rule], ds);
      for (const r of inst)
        for (const e of eventsRef.current)
          if (e.date === r.date && C.overlaps(r.start, r.end, e.start, e.end))
            out.push({ date: e.date, block: e.title, at: C.fmtTime(e.start) });
    }
    return out;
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
      if (conflicts.length) {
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
      if (conflicts.length) {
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
        events: eventsRef.current.filter(inRange).map(e => ({ id: e.id, date: e.date, start: e.start, end: e.end, title: e.title, typeId: e.typeId, gcal: !!e.gcal, locked: !!e.locked, unsynced: gDirty(e) })),
        routines: rulesRef.current, types: typesRef.current,
        proposals: proposalsRef.current.map(p => ({ id: p.id, kind: p.kind, title: p.title, iso: p.iso, start: p.start, end: p.end })),
        autoResolve: aiAutoRef.current
      };
    },
    listProposals() { return proposalsRef.current.slice(); },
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
    };
    return () => { delete window.ChronoAI; };
  }, []);

  /* ============================================================
     DRAG ENGINE
     ============================================================ */
  function beginMove(e, ev) {
    if (ev.recurring) return;             // locked blocks don't move
    if (e.button !== 0) return;           // right/middle click must never start a drag
    e.preventDefault();
    setEditingTitleId(null); setCtx(null);
    const di = dayIndexOf(ev.date);
    const grabTime = pointerToTime(e.clientY, di < 0 ? 0 : di);

    const isGroup = selRef.current.length > 1 && selRef.current.includes(ev.id);
    if (!isGroup) setSelectedIds([ev.id]);

    if (isGroup) {
      const members = selRef.current
        .map(id => events.find(x => x.id === id)).filter(Boolean)
        .map(m => ({ id: m.id, di: dayIndexOf(m.date), start: m.start, end: m.end, dur: m.end - m.start, color: typeMap[m.typeId]?.color, title: m.title }));
      dragRef.current = { mode: "group", anchorDi: di, anchorStart: ev.start, grabOffset: grabTime - ev.start, members, ids: members.map(m => m.id), moved: false, pointerId: e.pointerId };
      setDrag({ ids: members.map(m => m.id), moving: false });
    } else {
      dragRef.current = { mode: "move", id: ev.id, dur: ev.end - ev.start, grabOffset: grabTime - ev.start, color: typeMap[ev.typeId]?.color, title: ev.title, moved: false, pointerId: e.pointerId };
      setDrag({ ids: [ev.id], moving: false });
    }
    addDragListeners();
  }

  function beginResize(e, ev, edge) {
    if (ev.recurring) return;
    if (e.button !== 0) return;
    e.preventDefault();
    setSelectedIds([ev.id]); setEditingTitleId(null); setCtx(null);
    dragRef.current = { mode: "resize", edge, id: ev.id, date: ev.date, fixedStart: ev.start, fixedEnd: ev.end, color: typeMap[ev.typeId]?.color, title: ev.title, pointerId: e.pointerId };
    setDrag({ ids: [ev.id] });
    addDragListeners();
  }

  function beginTrayDrag(e, t) {
    if (e.button !== 0) return;
    e.preventDefault();
    dragRef.current = { mode: "tray", trayItem: t, dur: t.duration, color: typeMap[t.typeId]?.color, title: t.title, moved: false, overTray: false, pointerId: e.pointerId };
    setDrag({ ids: [] });
    addDragListeners();
  }

  function addDragListeners() {
    window.addEventListener("pointermove", onDragMove);
    window.addEventListener("pointerup", onDragUp);
  }
  function removeDragListeners() {
    window.removeEventListener("pointermove", onDragMove);
    window.removeEventListener("pointerup", onDragUp);
  }

  function onDragMove(e) {
    const d = dragRef.current; if (!d) return;
    d.moved = true;
    if (!d._mv) { d._mv = true; setDrag(dd => dd ? { ...dd, moving: true } : dd); }
    const di = pointerToDay(e.clientX);
    const all = allRef.current;

    /* RESIZE */
    if (d.mode === "resize") {
      const t = C.snap(pointerToTime(e.clientY, di));
      let start = d.fixedStart, end = d.fixedEnd;
      if (d.edge === "top") {
        const lo = C.resizeBound(all, d.date, d.id, "top");
        start = C.clamp(t, lo, d.fixedEnd - C.MIN_DUR);
      } else {
        const hi = C.resizeBound(all, d.date, d.id, "bottom");
        end = C.clamp(t, d.fixedStart + C.MIN_DUR, hi);
      }
      const dgi = dayIndexOf(d.date);
      setGhosts([{ di: dgi, start, end, valid: true, color: d.color, title: d.title }]);
      d.live = { start, end };
      const edgeTime = d.edge === "top" ? start : end;
      setResizeTip({ x: e.clientX, y: e.clientY, time: C.fmtTime(edgeTime), dur: C.fmtDur(end - start), edge: d.edge });
      return;
    }

    /* GROUP MOVE */
    if (d.mode === "group") {
      const pTime = pointerToTime(e.clientY, di);
      const newAnchorStart = C.snap(pTime - d.grabOffset);
      const deltaMin = newAnchorStart - d.anchorStart;
      const deltaDay = di - d.anchorDi;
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

    /* tray-mode: dragging within the tray reassigns the block's section */
    if (d.mode === "tray") {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const secEl = el && el.closest(".tray-sec");
      if (secEl) {
        d.overSection = secEl.getAttribute("data-secid") || "__unsorted";
        d.overTray = false;
        setGhosts(null); setResizeTip(null);
        setDrag(dd => ({ ...dd, overSecId: d.overSection, armTray: false }));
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
    removeDragListeners();
    const d = dragRef.current; dragRef.current = null;
    setDrag(null); setGhosts(null); setResizeTip(null);
    if (!d) return;
    if (d.moved) { clickTrackRef.current = { id: null, t: 0 }; }   // a real drag never counts as a rename click
    const all = allRef.current;

    /* RESIZE commit */
    if (d.mode === "resize") {
      if (d.live && (d.live.start !== d.fixedStart || d.live.end !== d.fixedEnd)) {
        setEvents(evs => evs.map(x => x.id === d.id ? { ...x, start: d.live.start, end: d.live.end } : x));
        toast("Duration changed to " + C.fmtDur(d.live.end - d.live.start));
      }
      return;
    }

    /* GROUP MOVE commit */
    if (d.mode === "group") {
      if (!d.moved || !d.live) return;
      if (d.live.valid) {
        const byId = Object.fromEntries(d.live.members.map(m => [m.id, m]));
        setEvents(evs => evs.map(x => byId[x.id] ? { ...x, date: byId[x.id].iso, start: byId[x.id].start, end: byId[x.id].end } : x));
        toast(d.live.members.length + " blocks moved");
      } else {
        toast("Group won't fit there");
      }
      return;
    }

    /* dropped on tray → park */
    if (d.overTray) {
      if (d.mode === "move") {
        const ev = events.find(x => x.id === d.id);
        if (ev && ev.gcal) { toast("Google events can't be stashed — they'd re-appear on the next refresh"); return; }
        if (ev) {
          const dur = ev.end - ev.start;
          /* if it's an unaltered copy of a locked tray block that's still
             there, don't duplicate it — just let it vanish back home */
          const twin = tray.find(t => t.locked && t.title === ev.title && t.duration === dur && t.typeId === ev.typeId && (t.notes || "") === (ev.notes || ""));
          setEvents(evs => evs.filter(x => x.id !== d.id));   // only the copy leaves; the locked tray block stays put, untouched
          if (twin) { toast('Already saved · "' + ev.title + '" is in the tray'); }
          else { setTray(tr => [...tr, { id: C.uid("t"), title: ev.title, duration: dur, typeId: ev.typeId, notes: ev.notes }]); toast('"' + ev.title + '" parked in tray'); }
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

    /* clean drop */
    if (d.live.valid) {
      if (d.mode === "move") {
        setEvents(evs => evs.map(x => x.id === d.id ? { ...x, date: iso, start: d.live.start, end: d.live.end } : x));
      } else {
        const t = d.trayItem, id = C.uid("ev");
        setEvents(evs => [...evs, { id, date: iso, start: d.live.start, end: d.live.end, title: t.title, typeId: t.typeId, notes: t.notes || "" }]);
        consumeTray(d);
        toast('"' + t.title + '" placed · ' + C.fmtTime(d.live.start));
      }
      return;
    }

    /* invalid → resolver: stash-first when >2, else named two-block
       scootch / squeeze / swap */
    const res = C.resolveDrop(all, iso, d.live.start, d.dur, d.mode === "move" ? d.id : null);
    if (res.ok) return;
    const colEl = colRefs.current[d.live.di];                // anchor the popover beside the drop column
    const cr = colEl && colEl.getBoundingClientRect();
    resolveAtRef.current = { x: e.clientX, y: e.clientY, col: cr ? { left: cr.left, right: cr.right, top: cr.top, bottom: cr.bottom } : null };
    addSwapOption(res, d, iso);
    openCollision(res, d, iso);
  }

  function addSwapOption(res, d, iso) {
    if (!(d.mode === "move" && res.overlapperIds && res.overlapperIds.length === 1)) return;
    const Y = eventsRef.current.find(x => x.id === res.overlapperIds[0]);
    const orig = eventsRef.current.find(x => x.id === d.id);
    if (!Y || !orig) return;
    /* X takes Y's start (keeping X's duration); Y takes X's old start.
       Durations differ, so verify the trade doesn't just create a new
       overlap (or run off the day) before offering it. */
    const xDur = orig.end - orig.start, yDur = Y.end - Y.start;
    const xs = Y.start, xe = Y.start + xDur;
    const ys = orig.start, ye = orig.start + yDur;
    const others = allRef.current.filter(e => e.id !== d.id && e.id !== Y.id);
    const xFits = C.isFree(others.concat([{ id: Y.id, date: orig.date, start: ys, end: ye }]), iso, xs, xe, null);
    const yFits = C.isFree(others.concat([{ id: d.id, date: iso, start: xs, end: xe }]), orig.date, ys, ye, null);
    if (!xFits || !yFits) return;
    res.options.unshift({ kind: "swap", key: "swap", label: `Swap with "${Y.title}"`,
      desc: `Trade places — this takes ${C.fmtTime(Y.start)}, "${Y.title}" takes ${C.fmtTime(orig.start)}`, targetId: Y.id });
  }
  function commitPlace(d, iso, s, e) {
    setEvents(evs => {
      if (d.mode === "move") return evs.map(x => x.id === d.id ? { ...x, date: iso, start: s, end: e } : x);
      return [...evs, { id: C.uid("ev"), date: iso, start: s, end: e, title: d.trayItem.title, typeId: d.trayItem.typeId, notes: d.trayItem.notes || "" }];
    });
    consumeTray(d);
  }
  function openCollision(res, d, iso) {
    setCollision({ res, iso, dur: d.dur, label: d.title, color: d.color, at: resolveAtRef.current, _d: d, apply: (opt) => applyResolution(opt, d, iso) });
  }

  /* Open the conflict resolver WITHOUT a live pointer drag — the shared entry
     for EditModal saves and AI proposals. `spec` is either
       { mode:"move", id, title, color }          — re-place an existing block
       { mode:"tray", trayItem }                  — place a not-yet-real block
     Free slot → places immediately and returns true. Conflict → anchors the
     standard resolver beside the target column and returns false; the human
     picks from the same engine-validated options a drag would get. */
  function openResolverFor(spec, iso, start, end) {
    const dur = end - start;
    const excl = spec.mode === "move" ? spec.id : null;
    const res = C.resolveDrop(boardFor(iso), iso, start, dur, excl);   // boardFor: routine walls exist on EVERY week, not just the visible one
    const d = spec.mode === "move"
      ? { mode: "move", id: spec.id, dur, title: spec.title, color: spec.color, live: { di: dayIndexOf(iso), start, end } }
      : { mode: "tray", trayItem: spec.trayItem, dur, title: spec.trayItem.title, color: typeMap[spec.trayItem.typeId]?.color, live: { di: dayIndexOf(iso), start, end } };
    if (res.ok) { commitPlace(d, iso, res.start, res.end); return true; }
    const di = dayIndexOf(iso);
    const colEl = di >= 0 ? colRefs.current[di] : null;
    const cr = colEl && colEl.getBoundingClientRect();
    resolveAtRef.current = cr
      ? { x: cr.left + 40, y: Math.max(90, Math.min(cr.top + start * C.PX_PER_MIN, window.innerHeight - 280)), col: { left: cr.left, right: cr.right, top: cr.top, bottom: cr.bottom } }
      : { x: window.innerWidth / 2 - 140, y: 150, col: null };
    addSwapOption(res, d, iso);
    openCollision(res, d, iso);
    return false;
  }
  /* APPLY-TIME REVALIDATION — options carry geometry computed at drop time; if
     the board changed underneath (a Google pull, an async writer), committing
     them would stack blocks. Simulate the option's final day on the CURRENT
     board; any overlap → the option is stale. (Scootch validates itself at the
     cascade's drain backstop, so it's exempt here.) */
  function resolutionStale(opt, d, iso) {
    if (opt.kind === "scootch") return false;
    const { result } = collisionResult(opt, d, iso);
    const solid = result.filter(x => x && x.date === iso);
    const walls = boardFor(iso).filter(x => x.recurring && x.date === iso);
    const all2 = solid.concat(walls.filter(w2 => !solid.some(s2 => s2.id === w2.id)));
    for (let i = 0; i < all2.length; i++) for (let j = i + 1; j < all2.length; j++) {
      const a = all2[i], b = all2[j];
      if (a.recurring && b.recurring) continue;                      // pre-existing wall geometry isn't ours
      if (opt.kind === "stash" && (opt.stashIds || []).some(sid => sid === a.id || sid === b.id)) continue;
      if (C.overlaps(a.start, a.end, b.start, b.end)) return true;
    }
    return false;
  }
  function applyResolution(opt, d, iso) {
    setPreview(null);
    if (resolutionStale(opt, d, iso)) {
      /* the world moved between offer and click — refresh the options rather
         than committing a collision the user never saw */
      setCollision(null); setCascade(null); setActiveTier(0);
      toast("The board changed — here are fresh options");
      const spec = d.mode === "move" ? { mode: "move", id: d.id, title: d.title, color: d.color } : { mode: "tray", trayItem: d.trayItem };
      openResolverFor(spec, iso, opt.originStart != null ? opt.originStart : opt.start, opt.originEnd != null ? opt.originEnd : opt.end);
      return;
    }
    /* scootch opens the step-by-step cascade (tier two) — keep tier one on
       screen, locked to the chosen option, so the two tiers read left→right */
    if (opt.kind === "scootch") {
      setCollision(c => c ? { ...c, chosenKey: opt.key, locked: true } : c);
      setActiveTier(1);                 // tier two (the live step) takes focus; tier one dims to a breadcrumb
      beginCascade(opt, d, iso);
      return;
    }
    setCollision(null); setCascade(null); setActiveTier(0);
    if (opt.kind === "swap") {
      const orig = eventsRef.current.find(x => x.id === d.id);
      const Y = eventsRef.current.find(x => x.id === opt.targetId);
      if (orig && Y) setEvents(evs => evs.map(x => {
        if (x.id === d.id) return { ...x, date: iso, start: Y.start, end: Y.start + (orig.end - orig.start) };
        if (x.id === Y.id) return { ...x, date: orig.date, start: orig.start, end: orig.start + (Y.end - Y.start) };
        return x;
      }));
      toast(`Swapped with "${Y.title}"`);
      return;
    }
    if (opt.kind === "stash") {
      const ov = eventsRef.current.filter(e => opt.stashIds.includes(e.id));
      const items = ov.map(e => ({ id: C.uid("t"), title: e.title, duration: e.end - e.start, typeId: e.typeId, notes: e.notes || "" }));
      setTray(tr => [...tr, ...items]); setTrayHidden(false); setUnsortedCollapsed(false); glowTray(items.map(i => i.id));
      setEvents(evs => evs.filter(e => !opt.stashIds.includes(e.id)));
      /* re-resolve the now-smaller situation: clean drop, or 2-block scootch */
      const remaining = allRef.current.filter(e => !opt.stashIds.includes(e.id));
      const res2 = C.resolveDrop(remaining, iso, opt.start, d.dur, d.mode === "move" ? d.id : null);
      if (res2.ok) { commitPlace(d, iso, res2.start, res2.end); toast(`Stashed ${items.length} · dropped in`); }
      else { addSwapOption(res2, d, iso); openCollision(res2, d, iso); toast(`Stashed ${items.length} · now the rest`); }
      return;
    }
    /* squeeze (and any other mut-based option): shrink/place in one shot */
    setEvents(evs => {
      let next = evs.map(x => { const m = (opt.mut || []).find(mm => mm.id === x.id); return m ? { ...x, start: m.start, end: m.end } : x; });
      if (d.mode === "move") next = next.map(x => x.id === d.id ? { ...x, date: iso, start: opt.start, end: opt.end } : x);
      else next = [...next, { id: C.uid("ev"), date: iso, start: opt.start, end: opt.end, title: d.trayItem.title, typeId: d.trayItem.typeId, notes: d.trayItem.notes || "" }];
      return next;
    });
    consumeTray(d);
    toast(opt.toastMsg || "Squeezed to fit");
  }

  /* ============================================================
     STEP-WISE SCOOTCH CASCADE
     Place the dropped block, then work a queue of pushes. Each clean
     push applies silently; whenever a push would displace ANOTHER
     block we pause for a confirmation (push it along too / shrink to
     stop here / cancel). Nothing commits until the chain resolves.
     ============================================================ */
  /* Commit as a DELTA of only the blocks the cascade actually touched — never
     a whole-board replace from the snapshot, so anything the user (or a Google
     pull) changed elsewhere while a step was paused survives the commit.
     The merged result is validated against the LIVE board first: the drain
     backstop verified the cascade's snapshot, but a block created while a step
     was paused isn't in that snapshot — if the merge would overlap, we re-enter
     the cascade on the merged board (which pauses for approval) instead. */
  function commitCascade(working, trayId, depth, touched, iso) {
    const tset = touched instanceof Set ? touched : new Set(touched || []);
    const byId = {};
    working.forEach(x => { if (!x.recurring && tset.has(x.id)) byId[x.id] = x; });
    /* the cascade owns GEOMETRY only — a title/notes edit made while a step
       was paused belongs to the user and survives the commit */
    const merged = eventsRef.current.map(x => byId[x.id] ? { ...x, date: byId[x.id].date, start: byId[x.id].start, end: byId[x.id].end } : x);
    Object.keys(byId).forEach(id => { if (!merged.some(e => e.id === id)) merged.push(byId[id]); });
    if (iso) {
      const day = merged.concat(boardFor(iso).filter(x => x.recurring)).filter(e => e.date === iso);
      for (let i = 0; i < day.length; i++) for (let j = i + 1; j < day.length; j++) {
        const a = day[i], b = day[j];
        if (!(tset.has(a.id) || tset.has(b.id))) continue;
        if (C.overlaps(a.start, a.end, b.start, b.end)) {
          toast("Something moved while you decided — one more step");
          advanceCascade(merged.concat(boardFor(iso).filter(x => x.recurring)), [], iso, trayId, depth, [...tset]);
          return;
        }
      }
    }
    eventsRef.current = merged;                          // eager, so same-tick readers see the commit
    setEvents(merged);
    if (trayId) { setTray(tr => tr.filter(x => x.id !== trayId)); setSelectedTrayId(null); }
    setCascade(null); setCollision(null); setActiveTier(0); setPreview(null);
    toast(depth > 1 ? `Scootched ${depth} blocks into place` : "Scootched into place");
  }
  function advanceCascade(working, queue, iso, trayId, depth, touched) {
    let w = working, q = queue.slice(), moved = depth;
    const tset = new Set(touched || []);
    let synth = 0;
    for (;;) {
      while (q.length) {
        const task = q[0];
        const mover = w.find(x => x.id === task.moverId);
        if (!mover) { q.shift(); continue; }
        const dur = mover.end - mover.start;
        const ds = task.dir === "up" ? task.boundary - dur : task.boundary;
        const de = ds + dur;
        const offDay = ds < 0 || de > C.DAY_MIN;
        /* even off-day, find the real blocker on the CLAMPED span so the pause
           shows what the shrink would abut (never applies a blind shrink) */
        const P = C.scootchConflict(w, iso, task.moverId,
          C.clamp(ds, 0, C.DAY_MIN), C.clamp(de, 0, C.DAY_MIN), task.dir);
        if (!offDay && !P) {                       // clear landing — apply and move on
          w = w.map(x => x.id === task.moverId ? { ...x, start: ds, end: de } : x);
          tset.add(task.moverId);
          q.shift(); moved++;
          continue;
        }
        setCascade({ working: w, queue: q, iso, trayId, depth: moved, task, ds, de, P, offDay, moverId: task.moverId, touched: [...tset] });
        setPreview(null);
        return;
      }
      /* DRAIN-TIME BACKSTOP — the option gates are optimistic; before anything
         commits, verify the day is actually clean. Any overlap involving a
         block this cascade moved becomes another domino (which pauses for
         approval if it hits something) instead of a silently-committed overlap. */
      const day = w.filter(e => e.date === iso);
      let pushee = null, other = null;
      outer: for (let i = 0; i < day.length; i++) for (let j = i + 1; j < day.length; j++) {
        const a = day[i], b = day[j];
        if (!C.overlaps(a.start, a.end, b.start, b.end)) continue;
        if (!tset.has(a.id) && !tset.has(b.id)) continue;   // pre-existing overlap — not this cascade's doing
        const aFree = !a.locked && !a.recurring, bFree = !b.locked && !b.recurring;
        if (aFree && (!tset.has(a.id) || !bFree)) { pushee = a; other = b; }
        else if (bFree) { pushee = b; other = a; }
        if (pushee) break outer;
      }
      if (!pushee) break;
      /* pick a direction that stays on the day — if the natural (center-based)
         direction runs off-grid but the opposite fits, flip it rather than
         dead-ending the whole approved chain in an un-pushable pause */
      const mkTask = (dir2) => {
        const boundary = dir2 === "down" ? other.end : other.start;
        const dur2 = pushee.end - pushee.start;
        const ds2 = dir2 === "up" ? boundary - dur2 : boundary;
        return { task: { moverId: pushee.id, dir: dir2, boundary }, off: ds2 < 0 || ds2 + dur2 > C.DAY_MIN };
      };
      const natural = (pushee.start + pushee.end) / 2 >= (other.start + other.end) / 2 ? "down" : "up";
      const prim = mkTask(natural), alt = mkTask(natural === "down" ? "up" : "down");
      const chosen = (prim.off && !alt.off) ? alt.task : prim.task;
      if (++synth > 40) {
        /* runaway guard: NEVER fall through to a commit with a known overlap —
           pause on the synthesized task and let the human decide */
        const mover2 = w.find(x => x.id === chosen.moverId);
        const dur2 = mover2.end - mover2.start;
        const ds2 = chosen.dir === "up" ? chosen.boundary - dur2 : chosen.boundary;
        const de2 = ds2 + dur2;
        const P2 = C.scootchConflict(w, iso, chosen.moverId, C.clamp(ds2, 0, C.DAY_MIN), C.clamp(de2, 0, C.DAY_MIN), chosen.dir);
        setCascade({ working: w, queue: [], iso, trayId, depth: moved, task: chosen, ds: ds2, de: de2, P: P2, offDay: ds2 < 0 || de2 > C.DAY_MIN, moverId: chosen.moverId, touched: [...tset] });
        setPreview(null);
        return;
      }
      q.push(chosen);
    }
    commitCascade(w, trayId, moved, tset, iso);
  }
  function beginCascade(opt, d, iso) {
    let working = allRef.current.slice(), trayId = null, dropId;
    if (d.mode === "move") { working = working.map(x => x.id === d.id ? { ...x, date: iso, start: opt.originStart, end: opt.originEnd } : x); dropId = d.id; }
    else { dropId = C.uid("ev"); working = [...working, { id: dropId, date: iso, start: opt.originStart, end: opt.originEnd, title: d.trayItem.title, typeId: d.trayItem.typeId, notes: d.trayItem.notes || "" }]; trayId = d.trayItem.id; }
    advanceCascade(working, opt.pushes, iso, trayId, 0, [dropId]);
  }
  function cascadePushNext() {
    const c = cascade; if (!c || !c.P) return;
    const w = c.working.map(x => x.id === c.task.moverId ? { ...x, start: c.ds, end: c.de } : x);
    const nextBoundary = c.task.dir === "up" ? c.ds : c.de;
    advanceCascade(w, [{ moverId: c.P.id, dir: c.task.dir, boundary: nextBoundary }, ...c.queue.slice(1)], c.iso, c.trayId, c.depth + 1, [...(c.touched || []), c.task.moverId]);
  }
  function cascadeShrink(ns, ne) {
    const c = cascade; if (!c) return;
    /* a shrink must land clean too — if the shrunk span still hits something
       (off-day multi-overlap), re-pause on the real blocker instead of applying */
    if (!C.isFree(c.working, c.iso, ns, ne, c.task.moverId)) {
      const P2 = C.scootchConflict(c.working, c.iso, c.task.moverId, ns, ne, c.task.dir);
      setCascade({ ...c, ds: ns, de: ne, P: P2, offDay: false });
      toast(P2 ? `Still overlaps "${P2.title}" — push it or cancel` : "Still doesn't fit");
      return;
    }
    const w = c.working.map(x => x.id === c.task.moverId ? { ...x, start: ns, end: ne } : x);
    advanceCascade(w, c.queue.slice(1), c.iso, c.trayId, c.depth + 1, [...(c.touched || []), c.task.moverId]);
  }

  /* ============================================================
     SHADOW PREVIEW — hover a resolver option, ghost the result on
     the grid with movement arrows. Pure computation; no commits.
     ============================================================ */
  /* push the whole chain (the "scootch" default). Unlike the resolver it
     never bails — blocks that run off the day or jam against a locked
     block are placed as far as they go and flagged as collisions, so the
     preview can show EVERY block's resting place + what still won't fit. */
  function scootchChain(working, pushes, iso) {
    const w = working.map(e => ({ ...e })), collisions = new Set();
    let q = pushes.slice(), g = 0;
    while (q.length && g++ < 80) {
      const task = q.shift();
      const mi = w.findIndex(x => x.id === task.moverId);
      if (mi < 0) continue;
      const mover = w[mi], dur = mover.end - mover.start;
      let ds = task.dir === "up" ? task.boundary - dur : task.boundary, de = ds + dur;
      if (ds < 0) { ds = 0; de = dur; collisions.add(mover.id); }
      if (de > C.DAY_MIN) { de = C.DAY_MIN; ds = de - dur; collisions.add(mover.id); }
      const P = C.scootchConflict(w, iso, task.moverId, ds, de, task.dir);
      w[mi] = { ...mover, start: ds, end: de };
      if (P) { if (P.locked) collisions.add(mover.id); else q.unshift({ moverId: P.id, dir: task.dir, boundary: task.dir === "up" ? ds : de }); }
    }
    return { result: w, collisions };
  }
  /* Turn a computed result into position OVERRIDES for the real blocks on
     the day, so the actual events slide to where they'd land (and back on
     mouse-out). `pos` overrides existing events; `phantoms` are result
     blocks with no real event yet (a tray drop); `removed` are stashed. */
  function buildPreview(iso, base, result, collisions, dropId) {
    const baseIds = new Set(base.filter(e => !e.recurring).map(e => e.id));
    const pos = {}, phantoms = [], seen = new Set();
    for (const r of result) {
      if (r.recurring) continue;
      seen.add(r.id);
      if (baseIds.has(r.id)) pos[r.id] = { start: r.start, end: r.end };
      else phantoms.push({ id: r.id, start: r.start, end: r.end, title: r.title, color: (typeMap[r.typeId] || {}).color || "#888", drop: r.id === dropId });
    }
    const removed = new Set();
    base.forEach(b => { if (!b.recurring && !seen.has(b.id)) removed.add(b.id); });
    return { iso, pos, phantoms, removed, collide: collisions || new Set(), dropId };
  }
  function collisionResult(opt, d, iso) {
    const base = allRef.current.filter(e => e.date === iso);
    const ev = d.mode === "move" ? eventsRef.current.find(x => x.id === d.id) : null;
    const mkDrop = (s, e) => d.mode === "move" ? { ...ev, start: s, end: e } : { id: "__drop", date: iso, start: s, end: e, title: d.trayItem.title, typeId: d.trayItem.typeId };
    const none = new Set();
    if (opt.kind === "squeeze" || opt.kind === "jump")   // both just reposition/resize the drop; nothing else moves
      return { result: base.filter(x => !(d.mode === "move" && x.id === d.id)).concat([mkDrop(opt.start, opt.end)]), collisions: none };
    if (opt.kind === "shove" || opt.kind === "park") {   // both: drop lands at start/end, named blocks move per mut
      const mp = {}; (opt.mut || []).forEach(m => { mp[m.id] = m; });
      return { result: base.filter(x => !(d.mode === "move" && x.id === d.id))
        .map(x => mp[x.id] ? { ...x, start: mp[x.id].start, end: mp[x.id].end } : x)
        .concat([mkDrop(opt.start, opt.end)]), collisions: none };
    }
    if (opt.kind === "swap") {
      const Y = eventsRef.current.find(x => x.id === opt.targetId);
      if (!Y) return { result: base, collisions: none };
      /* tray swaps have no original block to displace — just show the
         dropped block landing in the target's slot */
      if (d.mode !== "move" || !ev)
        return { result: base.concat([mkDrop(Y.start, Y.end)]), collisions: none };
      /* cross-day swap: the drop lands in Y's slot HERE; Y leaves this day
         (commit sends it to the drop's origin day) — so the preview shows the
         drop arriving and Y fading out, exactly what the commit will do */
      if (ev.date !== iso)
        return { result: base.filter(x => x.id !== Y.id).concat([mkDrop(Y.start, Y.start + (ev.end - ev.start))]), collisions: none };
      return { result: base.map(x => {
        if (x.id === d.id) return { ...x, start: Y.start, end: Y.start + (ev.end - ev.start) };
        if (x.id === Y.id) return { ...x, start: ev.start, end: ev.start + (Y.end - Y.start) };
        return x;
      }), collisions: none };
    }
    if (opt.kind === "stash") {
      const ss = new Set(opt.stashIds || []);
      return { result: base.filter(x => !ss.has(x.id) && !(d.mode === "move" && x.id === d.id)).concat([mkDrop(opt.start, opt.end)]), collisions: none };
    }
    /* the moved block is only in `base` when it started on THIS day; if it's a
       tray drop or a move coming from another day, add it explicitly so it
       shows landing between the scootching blocks (squeeze already did this) */
    const inBase = d.mode === "move" && base.some(x => x.id === d.id);
    let working = base.map(x => d.mode === "move" && x.id === d.id ? { ...x, start: opt.originStart, end: opt.originEnd } : x);
    if (!inBase) working = working.concat([mkDrop(opt.originStart, opt.originEnd)]);
    return scootchChain(working, opt.pushes, iso);
  }
  function previewCollision(opt) {
    const c = collision; if (!c) return;
    const d = c._d, iso = c.iso;
    const { result, collisions } = collisionResult(opt, d, iso);
    const pv = buildPreview(iso, allRef.current.filter(e => e.date === iso), result, collisions, d.mode === "move" ? d.id : "__drop");
    /* "Clear & drop" parks the overlapped blocks — show them gliding toward the
       tray (not just fading) while the dropped block lands in the cleared slot */
    if (opt.kind === "stash") pv.stashing = true;
    setPreview(pv);
  }
  function previewCascade(which) {
    const c = cascade; if (!c) return;
    const base = allRef.current.filter(e => e.date === c.iso);
    let result;
    if (which === "shrink") {
      const ns = c.task.dir === "up" ? (c.P ? c.P.end : 0) : c.ds;
      const ne = c.task.dir === "up" ? c.de : (c.P ? c.P.start : C.DAY_MIN);
      result = c.working.map(x => x.id === c.task.moverId ? { ...x, start: ns, end: ne } : x);
    } else {
      let w = c.working.map(x => x.id === c.task.moverId ? { ...x, start: c.ds, end: c.de } : x);
      if (c.P) { const nb = c.task.dir === "up" ? c.ds : c.de, pd = c.P.end - c.P.start, ps = c.task.dir === "up" ? nb - pd : nb; w = w.map(x => x.id === c.P.id ? { ...x, start: ps, end: ps + pd } : x); }
      result = w;
    }
    setPreview(buildPreview(c.iso, base, result.filter(e => e.date === c.iso), new Set(), c.moverId));
  }
  const clearPreview = () => setPreview(null);
  /* navigate between the two live tiers (click a dimmed tier to make it active,
     like a back/forward button). Each tier re-shows its own grid state. */
  function goToTier(t) {
    setActiveTier(t);
    if (t === 1 && cascade) {
      const base = allRef.current.filter(e => e.date === cascade.iso);
      setPreview(buildPreview(cascade.iso, base, cascade.working.filter(e => e.date === cascade.iso && !e.recurring), new Set(), cascade.moverId));
    } else { setPreview(null); }
  }

  /* ============================================================
     MARQUEE (rubber-band) SELECT — starts on empty grid
     ============================================================ */
  function onColPointerDown(e, di) {
    if (e.button !== 0) return;
    if (e.target.closest(".cal-ev")) return;   // a real block — not empty space
    setEditingTitleId(null); setCtx(null);
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    const baseSel = additive ? selRef.current.slice() : [];
    const m = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, base: baseSel, moved: false };
    dragRef.current = { mode: "marquee", m };
    setMarquee({ x0: m.x0, y0: m.y0, x1: m.x1, y1: m.y1 });
    window.addEventListener("pointermove", onMarqueeMove);
    window.addEventListener("pointerup", onMarqueeUp);
  }
  function onMarqueeMove(e) {
    const d = dragRef.current; if (!d || d.mode !== "marquee") return;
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
  function onMarqueeUp() {
    window.removeEventListener("pointermove", onMarqueeMove);
    window.removeEventListener("pointerup", onMarqueeUp);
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
      const meta = e.metaKey || e.ctrlKey;
      const sel = selRef.current;
      if (e.key === "Escape") { setSelectedIds([]); setSelectedTrayId(null); setCtx(null); setMarquee(null); return; }
      if (meta && (e.key === "z" || e.key === "Z")) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (meta && (e.key === "y" || e.key === "Y")) { e.preventDefault(); redo(); return; }
      if (meta && (e.key === "c" || e.key === "C")) {
        if (!sel.length) return;
        clipboardRef.current = sel.map(id => eventsRef.current.find(x => x.id === id)).filter(Boolean)
          .map(ev => ({ di: dayIndexOf(ev.date), start: ev.start, end: ev.end, title: ev.title, typeId: ev.typeId, notes: ev.notes }));
        toast(clipboardRef.current.length + " copied");
        e.preventDefault(); return;
      }
      if (meta && (e.key === "v" || e.key === "V")) {
        const clip = clipboardRef.current; if (!clip.length) return;
        const working = eventsRef.current.slice();
        const newIds = [], trayed = [], movedNote = [];
        clip.forEach(c => {
          const di = C.clamp(c.di, 0, 6), iso = days[di].iso, dur = c.end - c.start;
          const slot = freeSlot(working.concat(recurring), iso, c.start, dur);
          if (slot == null) {   // day is full — never plant an overlap; park it in the tray instead
            trayed.push({ id: C.uid("t"), title: c.title, duration: dur, typeId: c.typeId, notes: c.notes || "" });
            return;
          }
          if (slot !== c.start) movedNote.push(`"${c.title}" → ${C.fmtTime(slot)}`);
          const ne = { id: C.uid("ev"), date: iso, start: slot, end: slot + dur, title: c.title, typeId: c.typeId, notes: c.notes || "" };
          working.push(ne); newIds.push(ne.id);
        });
        if (newIds.length) { setEvents(working); setSelectedIds(newIds); }
        if (trayed.length) { setTray(tr => [...tr, ...trayed]); setTrayHidden(false); glowTray(trayed.map(t => t.id)); }
        toast(`${newIds.length} pasted${movedNote.length ? ` (${movedNote.slice(0, 2).join(", ")}${movedNote.length > 2 ? "…" : ""})` : ""}${trayed.length ? ` · ${trayed.length} to tray (no room)` : ""}`);
        e.preventDefault(); return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (!sel.length) return;
        const kill = sel.filter(id => { const g = eventsRef.current.find(x => x.id === id); return g && !g.gcal; });
        const skippedG = sel.length - kill.length;
        if (kill.length) setEvents(evs => evs.filter(x => !kill.includes(x.id)));
        setSelectedIds([]);
        toast((kill.length ? kill.length + (kill.length === 1 ? " block deleted" : " blocks deleted") : "") + (skippedG ? `${kill.length ? " · " : ""}Google events can't be deleted here yet` : ""));
        e.preventDefault(); return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [days, recurring]);

  /* Esc closes whichever modal is open (the context menu handles its own) */
  const resolvingRef = useRef(false);
  useEffect(() => { resolvingRef.current = !!(collision || cascade); }, [collision, cascade]);
  useEffect(() => {
    if (!(editId || settingsOpen || rulesOpen || editTrayId || collision || cascade)) return;
    const onEsc = (e) => {
      if (e.key !== "Escape") return;
      setEditId(null); setSettingsOpen(false); setRulesOpen(false); setEditTrayId(null); setCollision(null); setCascade(null); setActiveTier(0);
      setPreview(null);   // a hovered option's ghost preview must not outlive the popover
    };
    document.addEventListener("keydown", onEsc);
    return () => document.removeEventListener("keydown", onEsc);
  }, [editId, settingsOpen, rulesOpen, editTrayId, collision, cascade]);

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
    if (id.startsWith("rule:")) { setRulesOpen(true); return; }   // tap sleep → edit routines
    const additive = e && (e.shiftKey || e.metaKey || e.ctrlKey);
    if (additive) { clickTrackRef.current = { id: null, t: 0 }; setSelectedIds(cur => cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]); return; }
    const now = Date.now(); const ct = clickTrackRef.current;
    const soloNow = selRef.current.length === 1 && selRef.current[0] === id;
    /* deliberate second slow click on the same, already-selected block → rename */
    if (ct.id === id && soloNow && now - ct.t >= 350 && now - ct.t <= 900) {
      clickTrackRef.current = { id: null, t: 0 };
      setEditingTitleId(id);
      return;
    }
    clickTrackRef.current = { id, t: now };
    setEditingTitleId(null);
    setSelectedIds([id]);
  }
  function openEvent(id) { if (id.startsWith("rule:")) { setRulesOpen(true); return; } setEditId(id); }
  const clearSel = () => { setSelectedIds([]); setEditingTitleId(null); };

  /* ---------- event ops ---------- */
  const commitTitle = (id, title) => { setEvents(evs => evs.map(x => x.id === id ? { ...x, title } : x)); toast("Renamed"); };
  function onContextEvent(e, id) {
    if (id.startsWith("rule:")) { setRulesOpen(true); return; }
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
        const slot = freeSlot(working.concat(recurring), g.date, g.end, dur);
        if (slot == null) { trayed.push({ id: C.uid("t"), title: g.title, duration: dur, typeId: g.typeId, notes: g.notes || "" }); return; }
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
      const stashable = gEvs.filter(g => !g.gcal), skippedG = gEvs.length - stashable.length;
      const stashIds = stashable.map(g => g.id);
      const items = stashable.map(g => ({ id: C.uid("t"), title: g.title, duration: g.end - g.start, typeId: g.typeId, notes: g.notes }));
      if (items.length) {
        setTray(tr => [...tr, ...items]); setEvents(evs => evs.filter(x => !stashIds.includes(x.id)));
        setTrayHidden(false); setUnsortedCollapsed(false); glowTray(items.map(i => i.id));
      }
      setSelectedIds([]); setCtx(null);
      toast((items.length ? (items.length === 1 ? '"' + items[0].title + '" parked' : items.length + " parked in tray") : "") + (skippedG ? `${items.length ? " · " : ""}${skippedG} Google event${skippedG === 1 ? "" : "s"} stay${skippedG === 1 ? "s" : ""} (unstash-able)` : ""));
      return;
    }
    if (action === "delete") {
      const kill = group.filter(gid => { const g = events.find(x => x.id === gid); return g && !g.gcal; });
      const skippedG = group.length - kill.length;
      if (kill.length) setEvents(evs => evs.filter(x => !kill.includes(x.id)));
      setSelectedIds([]); setCtx(null);
      toast((kill.length ? (kill.length === 1 ? "Deleted" : kill.length + " deleted") : "") + (skippedG ? `${kill.length ? " · " : ""}Google events can't be deleted here yet` : ""));
      return;
    }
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
      const after = events.concat(recurring).filter(e => e.date === ev.date && e.id !== id && e.start >= ev.end).sort((a, b) => a.start - b.start);
      const limit = after.length ? after[0].start : C.DAY_MIN;
      if (limit > ev.end) { setEvents(evs => evs.map(x => x.id === id ? { ...x, end: limit } : x)); toast("Stretched to " + C.fmtTime(limit)); }
      else toast("No room to stretch");
      setCtx(null); return;
    }
    if (action === "sweep") {
      /* sweep STASHES (recoverable), never deletes — Google events stay put */
      const swept = events.filter(e => e.date === ev.date && !e.gcal);
      const items = swept.map(g => ({ id: C.uid("t"), title: g.title, duration: g.end - g.start, typeId: g.typeId, notes: g.notes || "" }));
      if (items.length) {
        setTray(tr => [...tr, ...items]); setTrayHidden(false); setUnsortedCollapsed(false); glowTray(items.map(i => i.id));
        setEvents(evs => evs.filter(e => e.date !== ev.date || e.gcal));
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
  function trayResizeStart(e) {
    e.preventDefault();
    const startX = e.clientX, startW = trayWidth;
    const move = (ev) => setTrayWidth(C.clamp(startW + (startX - ev.clientX), 220, 560));
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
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

  /* ---------- render ---------- */
  const rangeLabel = viewMode === "year" ? ""
    : viewMode === "month" ? C.MONTHS_FULL[monthAnchor.getMonth()]
    : (days[0].month === days[6].month
        ? `${days[0].month} ${days[0].dom} – ${days[6].dom}`
        : `${days[0].month} ${days[0].dom} – ${days[6].month} ${days[6].dom}`);

  /* unsynced work = edited Google events (one PATCH each — three tweaks to the
     same meeting count once) + local blocks that don't exist on Google yet
     (INSERTed on Sync, after a confirm). Creates only count while connected. */
  const gcalDirtyList = events.filter(gDirty);
  const gcalCreatesList = gcalOn ? events.filter(e => !e.gcal) : [];
  const gcalDirty = gcalDirtyList.length + gcalCreatesList.length;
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
            {miniOpen && <MiniMonth anchor={miniAnchor} todayIso={todayIso} weekIsos={weekIsos} events={events} typeMap={typeMap} onPick={pickDate} onClose={() => setMiniOpen(false)} />}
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
        <div className="cal-bar-right">
          <button className="cal-icon-btn" onClick={undo} disabled={!histState.canUndo} title="Undo (⌘/Ctrl Z)">↶</button>
          <button className="cal-icon-btn" onClick={redo} disabled={!histState.canRedo} title="Redo (⌘/Ctrl ⇧ Z)">↷</button>
          <button className="cal-icon-btn collapsible" onClick={saveToFile} title="Save calendar to a file"><span className="ib-ic">⤓</span><span className="ib-label">Save</span></button>
          <button className="cal-icon-btn collapsible" onClick={() => fileInputRef.current && fileInputRef.current.click()} title="Open a saved calendar file"><span className="ib-ic">⤒</span><span className="ib-label">Open</span></button>
          <input ref={fileInputRef} type="file" accept="application/json,.json" style={{ display: "none" }} onChange={openFromFile} />
          <button className={`cal-icon-btn collapsible${gcalOn ? " on" : ""}`} onClick={connectGcal} disabled={gcalBusy}
            onContextMenu={(e) => { if (gcalOn) { e.preventDefault(); disconnectGcal(); } }}
            title={gcalOn ? "Refresh from Google Calendar · right-click to disconnect" : "Connect Google Calendar"}>
            <span className="ib-ic">{gcalBusy ? "…" : "G"}</span><span className="ib-label">{gcalOn ? "Google ✓" : "Google"}</span>
          </button>
          {(gcalOn || gcalDirty > 0) && <button className={`cal-icon-btn collapsible${gcalDirty ? " on" : ""}`} onClick={syncGcal} disabled={gcalBusy || !gcalDirty}
            title={gcalDirty ? `Sync will ${gcalDirtyNames}. New events are confirmed before anything is created on your real calendar.` : "Everything matches Google"}>
            <span className="ib-ic">⇧</span><span className="ib-label">{gcalDirty ? `Sync ${gcalDirty}` : "Synced"}</span>
          </button>}
          <button className="cal-icon-btn collapsible" onClick={() => setTheme(t => t === "dark" ? "light" : "dark")} title={theme === "dark" ? "Switch to light" : "Switch to dark"}><span className="ib-ic">{theme === "dark" ? "☀" : "☽"}</span><span className="ib-label">{theme === "dark" ? "Light" : "Dark"}</span></button>
          <button className="cal-icon-btn collapsible" onClick={() => setRulesOpen(true)} title="Routines"><span className="ib-ic">↻</span><span className="ib-label">Routines</span></button>
          <button className="cal-icon-btn collapsible" onClick={() => setSettingsOpen(true)} title="Types"><span className="ib-ic">⚙</span><span className="ib-label">Types</span></button>
          <button className={`cal-icon-btn collapsible${!trayHidden && viewMode === "week" ? " on" : ""}`} onClick={() => setTrayHidden(h => !h)} disabled={viewMode === "month"} title={viewMode === "month" ? "Tray is available in week view" : "Toggle tray"}><span className="ib-ic">⬓</span><span className="ib-label">Tray</span></button>
        </div>
      </header>

      <div className="cal-body">
        <div className="cal-main">
          {viewMode === "year" ? (
            <YearGrid year={yearShown} todayIso={todayIso} events={events} typeMap={typeMap} weekIsos={weekIsos}
              onPickDay={pickDate} onPickMonth={openMonth} />
          ) : viewMode === "month" ? (
            <MonthGrid weeks={monthWeeks} todayIso={todayIso} typeMap={typeMap} events={events}
              onOpenDay={openDay} onOpenEvent={openEvent} onContextEvent={onContextEvent} />
          ) : (
            <React.Fragment>
              <div className="cal-head" style={{ "--gutter": "64px" }}>
                <div className="corner"></div>
                {days.map(d => (
                  <div key={d.iso} className={`cal-dayhead${d.iso === todayIso ? " is-today" : ""}`}>
                    <span className="dow">{d.dow}</span>
                    <span className="dom">{d.dom}</span>
                  </div>
                ))}
              </div>
              <WeekGrid
                days={days} events={allEvents} typeMap={typeMap}
                pxPerMin={C.PX_PER_MIN} gutter="64px"
                scrollRef={scrollRef} colRefs={colRefs}
                dragIds={dragIds} ghosts={ghosts} fitBands={fitBands} nowPos={nowPos} preview={preview} resolving={!!(collision || cascade)}
                selectedIds={selectedIds} editingTitleId={editingTitleId} setEditingTitleId={setEditingTitleId}
                onMoveStart={beginMove} onResizeStart={beginResize}
                onSelectEvent={selectEvent} onOpenEvent={openEvent} onContextEvent={onContextEvent}
                onTitleCommit={commitTitle}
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
      {editId && <EditModal ev={events.find(x => x.id === editId)} days={days} types={types} typeMap={typeMap}
        onClose={() => setEditId(null)}
        onSave={(id, patch) => {
          /* the modal is a placement path like any other — a save that lands on
             other blocks goes through the resolver, never silently overlaps */
          const cur = events.find(x => x.id === id);
          setEditId(null);
          if (!cur) return;
          const next = { ...cur, ...patch };
          const timeChanged = next.date !== cur.date || next.start !== cur.start || next.end !== cur.end;
          if (timeChanged && !C.isFree(allRef.current, next.date, next.start, next.end, id)) {
            setEvents(evs => evs.map(x => x.id === id ? { ...x, title: next.title, typeId: next.typeId, notes: next.notes } : x));
            openResolverFor({ mode: "move", id, title: next.title, color: typeMap[next.typeId]?.color }, next.date, next.start, next.end);
            toast("That slot conflicts — pick how to resolve");
            return;
          }
          setEvents(evs => evs.map(x => x.id === id ? next : x));
          toast("Saved");
        }}
        onDelete={(id) => {
          const g = events.find(x => x.id === id);
          if (g && g.gcal) { toast("Google events can't be deleted here yet — remove it in Google Calendar"); setEditId(null); return; }
          setEvents(evs => evs.filter(x => x.id !== id)); setEditId(null); toast("Deleted");
        }} />}
      {settingsOpen && <SettingsModal types={types} aiAuto={aiAuto} onAiAuto={setAiAuto}
        onClose={() => setSettingsOpen(false)}
        onSave={(rows) => { setTypes(rows); setSettingsOpen(false); toast("Types saved"); }}
        onReset={() => { const s = C.resetSeed(); if (window.GCAL) window.GCAL.disconnect(); try { localStorage.removeItem("gcal-connected"); } catch (e) {} setGcalOn(false); setProposals([]); setEvents(s.events); setTypes(s.types); setTray(s.tray); setRules(s.rules || C.DEFAULT_RULES); setTraySections(s.traySections || []); setWeekOffset(0); setSettingsOpen(false); toast("Reset to sample week"); }} />}
      {rulesOpen && <RulesModal rules={rules} types={types}
        onClose={() => setRulesOpen(false)}
        onSave={(rows) => { setRules(rows); setRulesOpen(false); toast("Routines saved"); }} />}
      {editTrayId && <TrayEditModal item={tray.find(x => x.id === editTrayId)} types={types} sections={traySections}
        onClose={() => setEditTrayId(null)}
        onSave={(id, patch) => { setTray(tr => tr.map(x => x.id === id ? { ...x, ...patch } : x)); setEditTrayId(null); toast("Tray block saved"); }}
        onDelete={(id) => { removeTray(id); setEditTrayId(null); toast("Removed from tray"); }} />}
      {collision && <CollisionModal collision={collision} at={collision.at ? { ...collision.at, tierOffset: 0, pairExtent: cascade ? 562 : undefined } : null} active={activeTier === 0} dim={!!cascade && activeTier !== 0} onActivate={() => goToTier(0)} onClose={() => { setCollision(null); setCascade(null); setActiveTier(0); setPreview(null); }} onChoose={collision.apply} onPreview={previewCollision} onPreviewEnd={clearPreview} />}
      {cascade && <ScootchStepModal key={"casc" + cascade.depth + "-" + cascade.task.moverId} cascade={cascade} active={activeTier === 1} dim={activeTier !== 1} onActivate={() => goToTier(1)} at={resolveAtRef.current ? { ...resolveAtRef.current, tierOffset: 286, pairExtent: 562 } : null} onPushNext={cascadePushNext} onShrink={cascadeShrink} onCancel={() => { setCascade(null); setCollision(null); setActiveTier(0); setPreview(null); }} onPreview={previewCascade} onPreviewEnd={clearPreview} />}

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

      <Toasts toasts={toasts} />

      {helpOpen && viewMode === "week" && (
        <div className="cal-help">
          <span className="ch-x" onClick={() => setHelpOpen(false)}>✕</span>
          <h4>How it moves</h4>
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
