/* ============================================================
   Chrono month + year views. MonthGrid is the full Google-style
   month; MonthMini is the compact month used by both the mini-
   month popover and the 12-up year grid. All reuse the core date
   math (monthMatrix) and the shared typeMap colours; events come
   from the same `events` array as the week grid.
   ============================================================ */
const { useState: useMState, useRef: useMRef, useEffect: useMEffect } = React;

/* group real events by ISO date, each list sorted by start */
function byDayMap(events) {
  const m = {};
  for (const e of (events || [])) (m[e.date] || (m[e.date] = [])).push(e);
  for (const k in m) m[k].sort((a, b) => a.start - b.start);
  return m;
}

/* ---- full month view ---- */
function MonthGrid({ weeks, todayIso, typeMap, events, onOpenDay, onOpenEvent, onContextEvent }) {
  const C = window.CHRONO;
  const MAX = 4;                       // chips per cell before "+N more"
  const byDay = byDayMap(events);

  return (
    <div className="cal-month">
      <div className="cm-dows">
        {C.DAY_NAMES.map((d, i) => <div key={d} className={`cm-dow${i >= 5 ? " weekend" : ""}`}>{d}</div>)}
      </div>
      <div className="cm-grid" style={{ gridTemplateRows: `repeat(${weeks.length}, minmax(0, 1fr))` }}>
        {weeks.map((wk) => wk.map((day, di) => {
          const evs = byDay[day.iso] || [];
          const shown = evs.slice(0, MAX), extra = evs.length - shown.length;
          return (
            <div key={day.iso} role="button" tabIndex={0} aria-label={'Open '+day.iso} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();onOpenDay(day.iso);}}}
              className={`cm-cell${day.inMonth ? "" : " out"}${day.iso === todayIso ? " today" : ""}${di >= 5 ? " weekend" : ""}`}
              onClick={(e) => { if (e.target.closest(".cm-chip,.cm-more")) return; onOpenDay(day.iso); }}
              title="Open this day in week view">
              <div className="cm-daynum">{day.dom === 1 ? day.month + " " : ""}{day.dom}</div>
              <div className="cm-chips">
                {shown.map(ev => {
                  const t = typeMap[ev.typeId] || { color: "#888" };
                  return (
                    <button key={ev.id} className="cm-chip" style={{ "--ev": t.color }}
                      onClick={(e) => { e.stopPropagation(); onOpenEvent(ev.id); }}
                      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onContextEvent(e, ev.id); }}
                      title={`${ev.title} · ${C.fmtTime(ev.start)}–${C.fmtTime(ev.end)}`}>
                      <span className="cm-chip-time">{C.fmtTime(ev.start)}</span>
                      <span className="cm-chip-title">{ev.title}</span>
                    </button>
                  );
                })}
                {extra > 0 && <button className="cm-more" onClick={(e) => { e.stopPropagation(); onOpenDay(day.iso); }}>+{extra} more</button>}
              </div>
            </div>
          );
        }))}
      </div>
    </div>
  );
}

/* ---- compact month (shared by the mini-month popover and year grid).
   Each day shows a thin vertical strip of colour-accurate segments —
   one per event that day — on the left, next to the number. ---- */
function MonthMini({ weeks, label, todayIso, events, typeMap, weekIsos, onPickDay, onPickMonth }) {
  const byDay = byDayMap(events);
  const inWeek = new Set(weekIsos || []);
  return (
    <div className={`mm${onPickMonth ? " clickable" : ""}`} onClick={onPickMonth} title={onPickMonth ? "Open this month" : undefined}>
      {label != null && <button className="mm-head" onClick={(e) => { e.stopPropagation(); onPickMonth && onPickMonth(); }}>{label}</button>}
      <div className="mm-dows">{["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i} className={i >= 5 ? "weekend" : ""}>{d}</span>)}</div>
      <div className="mm-grid">
        {weeks.flat().map(day => {
          const evs = byDay[day.iso] || [];
          return (
            <button key={day.iso} aria-label={day.iso+', '+evs.length+' blocks'}
              className={`mm-day${day.inMonth ? "" : " out"}${day.iso === todayIso ? " today" : ""}${inWeek.has(day.iso) ? " inweek" : ""}`}
              onClick={(e) => { e.stopPropagation(); onPickDay(day.date); }}
              title={evs.length ? `${day.dom}: ${evs.length} block${evs.length > 1 ? "s" : ""}` : ""}>
              {evs.length > 0 && (
                <span className="mm-bars">
                  {evs.map(e => <span key={e.id} className="mm-bar" style={{ background: (typeMap[e.typeId] || {}).color || "#888" }}></span>)}
                </span>
              )}
              <span className="mm-num">{day.dom}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---- mini-month date picker popover (opens from the top-left) ---- */
function MiniMonth({ anchor, todayIso, weekIsos, events, rules=[], typeMap, onPick, onClose }) {
  const C = window.CHRONO;
  const [cur, setCur] = useMState(anchor);
  const ref = useMRef(null);
  useMEffect(() => {
    /* ignore clicks on the calendar-tile trigger — let its own onClick
       toggle/close, otherwise the away-close + toggle cancel out and it reopens */
    const away = (e) => { if (ref.current && !ref.current.contains(e.target) && !(e.target.closest && e.target.closest(".cal-mini-btn"))) onClose(); };
    const esc = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, []);
  return (
    <div className="cal-mini" ref={ref}>
      <div className="mini-head">
        <button className="mini-nav" onClick={() => setCur(C.addMonths(cur, -1))} aria-label="Previous month">‹</button>
        <div className="mini-title">{C.MONTHS_FULL[cur.getMonth()]} {cur.getFullYear()}</div>
        <button className="mini-nav" onClick={() => setCur(C.addMonths(cur, 1))} aria-label="Next month">›</button>
      </div>
      <MonthMini weeks={C.monthMatrix(cur)} label={null} todayIso={todayIso} events={C.boardForDates(events.filter(e=>!e.recurring),rules,C.monthMatrix(cur).flat().map(d=>d.iso))} typeMap={typeMap} weekIsos={weekIsos} onPickDay={onPick} />
      <button className="mini-today" onClick={() => onPick(new Date())}>Jump to today</button>
    </div>
  );
}

/* ---- year view: 12 mini-months ---- */
function YearGrid({ year, todayIso, events, typeMap, weekIsos, onPickDay, onPickMonth }) {
  const C = window.CHRONO;
  const months = [];
  for (let m = 0; m < 12; m++) months.push(C.addMonths(new Date(year, 0, 1), m));
  return (
    <div className="cal-year">
      <div className="cal-year-grid">
        {months.map((mDate, mi) => (
          <MonthMini key={mi} weeks={C.monthMatrix(mDate)} label={C.MONTHS_FULL[mi]}
            todayIso={todayIso} events={events} typeMap={typeMap} weekIsos={weekIsos}
            onPickDay={onPickDay} onPickMonth={() => onPickMonth(mDate)} />
        ))}
      </div>
    </div>
  );
}

/* ---- year picker dropdown (off the year number) ---- */
function YearPicker({ year, onPick, onClose }) {
  const ref = useMRef(null);
  useMEffect(() => {
    const away = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    const esc = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, []);
  const start = year - 6, years = [];
  for (let i = 0; i < 12; i++) years.push(start + i);
  return (
    <div className="cal-yearpick" ref={ref}>
      {years.map(y => <button key={y} className={`yp-y${y === year ? " on" : ""}`} onClick={() => onPick(y)}>{y}</button>)}
    </div>
  );
}

Object.assign(window, { MonthGrid, MonthMini, MiniMonth, YearGrid, YearPicker });
