/* ============================================================
   Chrono grid + event block. Presentational; all pointer logic
   is delegated up to the app via callbacks so the drag engine
   lives in one place.
   ============================================================ */
const { useState: useGState, useRef: useGRef, useEffect: useGEffect } = React;

/* ---- a single event block ---- */
function EventBlock({ ev, type, top, height, pvCls, onMoveStart, onResizeStart, onSelect, onOpen, onContext, onTitleCommit, selected, soloSelected, dimmed, editingTitle, setEditingTitle }) {
  const C = window.CHRONO;
  const compact = height < 34;
  const tiny = height < 50;
  const gdirty = C.gDirty(ev);   // the ONE shared predicate — must agree with the Sync badge
  const [draft, setDraft] = useGState(ev.title);
  const doneRef = useGRef(false);
  useGEffect(() => { setDraft(ev.title); doneRef.current = false; }, [ev.title, editingTitle]);

  /* save on Enter or blur (click-away), cancel on Escape. doneRef stops
     the trailing blur from committing a second time after Enter/Escape. */
  const commit = (save) => {
    if (doneRef.current) return;
    doneRef.current = true;
    setEditingTitle(false);
    const next = draft.trim();
    if (save && next && next !== ev.title) onTitleCommit(ev.id, next);
    else setDraft(ev.title);
  };

  return (
    <div
      data-evid={ev.id}
      className={`cal-ev${selected ? " selected" : ""}${compact ? " compact" : ""}${tiny ? " tiny" : ""}${dimmed ? " dragging" : ""}${ev.recurring ? " recurring" : ""}${ev.gcal ? " gcal" : ""}${ev.meeting ? " meeting" : ""}${gdirty ? " gdirty" : ""}${pvCls || ""}`}
      style={{ top, height, "--ev": type.color }}
      onPointerDown={(e) => { if (ev.recurring) return; if (e.target.classList.contains("cal-ev-handle")) return; if (editingTitle) return; onMoveStart(e, ev); }}
      onClick={(e) => { e.stopPropagation(); onSelect(ev.id, e); }}
      onDoubleClick={(e) => { e.stopPropagation(); onOpen(ev.id); }}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onContext(e, ev.id); }}
    >
      {!ev.recurring && <div className="cal-ev-handle top" onPointerDown={(e) => { e.stopPropagation(); onResizeStart(e, ev, "top"); }}></div>}
      {editingTitle ? (
        <input
          className="cal-ev-title-input" autoFocus value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") commit(true); if (e.key === "Escape") commit(false); }}
          onBlur={() => commit(true)}
        />
      ) : (
        <div className="cal-ev-title"
          title={ev.gcal ? (ev.meeting ? "Meeting with others — the resolver won't move it; drag it yourself, then Sync" : "Linked to Google Calendar — move/edit freely, then Sync to push") : ev.recurring ? "Repeating block — edit via Routines" : "Two slow clicks to rename"}>
          {ev.title}
        </div>
      )}
      <div className="cal-ev-time">{C.fmtTime(ev.start)} – {C.fmtTime(ev.end)}</div>
      {!ev.recurring && <div className="cal-ev-handle bot" onPointerDown={(e) => { e.stopPropagation(); onResizeStart(e, ev, "bottom"); }}></div>}
    </div>
  );
}

/* small vertical gap below normal blocks so adjacent tiles read as
   individual; very short blocks keep full height so their label fits */
function blockHeight(s, e, pxPerMin) {
  const slot = (e - s) * pxPerMin;
  return slot > 20 ? slot - 3 : slot;
}

/* ---- the week grid ---- */
function WeekGrid({
  days, events, typeMap, pxPerMin, gutter,
  scrollRef, colRefs,
  dragIds, ghosts, fitBands, nowPos, preview, resolving,
  selectedIds, editingTitleId, setEditingTitleId,
  onMoveStart, onResizeStart, onSelectEvent, onOpenEvent, onContextEvent, onTitleCommit,
  onColPointerDown,
  proposals, onProposalClick, onProposalReject
}) {
  const C = window.CHRONO;
  const totalH = C.DAY_MIN * pxPerMin;
  const dragSet = dragIds || [];
  const selSet = selectedIds || [];

  const hourLines = [];
  for (let h = 0; h <= 24; h++) {
    hourLines.push(<div key={"h" + h} className="cal-hour-label" style={{ top: h * 60 * pxPerMin }}>{h === 0 ? "12 AM" : h < 12 ? h + " AM" : h === 12 ? "12 PM" : (h - 12) + " PM"}</div>);
  }

  return (
    <div className="cal-scroll" ref={scrollRef}>
      <div className={`cal-grid${resolving ? " resolving" : ""}`} style={{ height: totalH }}>
        {/* time gutter */}
        <div className="cal-gutter" style={{ height: totalH }}>
          {hourLines}
        </div>
        {/* day columns */}
        {days.map((d, di) => {
          const evs = events.filter(e => e.date === d.iso);
          const isWeekend = di >= 5;
          const colGhosts = (ghosts || []).filter(g => g.di === di);
          const pv = preview && preview.iso === d.iso ? preview : null;
          const bands = fitBands && fitBands[di];
          return (
            <div
              key={d.iso}
              className={`cal-col${isWeekend ? " weekend" : ""}`}
              ref={(el) => (colRefs.current[di] = el)}
              style={{ height: totalH }}
              onPointerDown={(e) => onColPointerDown(e, di)}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <React.Fragment key={h}>
                  <div className="cal-hour-line" style={{ top: h * 60 * pxPerMin }}></div>
                  <div className="cal-half-line" style={{ top: (h * 60 + 30) * pxPerMin }}></div>
                </React.Fragment>
              ))}

              {/* availability bands — green where it sits, red ✕ where it won't fit */}
              {bands && bands.fit.map((g, gi) => (
                <div key={"fb" + gi} className="cal-fit-band"
                  style={{ top: g[0] * pxPerMin, height: (g[1] - g[0]) * pxPerMin }}>
                  {(g[1] - g[0]) * pxPerMin > 26 && <span className="fb-lab">sits</span>}
                </div>
              ))}
              {bands && bands.noFit.map((g, gi) => {
                const h = (g[1] - g[0]) * pxPerMin;
                const n = Math.max(1, Math.min(6, Math.floor(h / 46)));
                return (
                  <div key={"nf" + gi} className="cal-nofit-band" style={{ top: g[0] * pxPerMin, height: h }}>
                    {h > 18 && Array.from({ length: n }, (_, k) => <span key={k} className="nf-x">✕</span>)}
                  </div>
                );
              })}

              {/* now line */}
              {nowPos && nowPos.di === di && <div className="cal-now" style={{ top: nowPos.min * pxPerMin }}></div>}

              {/* events — when a resolver option is hovered, real blocks
                  slide to where they'd land (pos overrides), no commit */}
              {evs.map(ev => {
                const type = typeMap[ev.typeId] || { color: "#888" };
                const ov = pv && pv.pos[ev.id];
                const s = ov ? ov.start : ev.start, e = ov ? ov.end : ev.end;
                let pvCls = "";
                if (pv) {
                  if (ov) pvCls += " pv-move";
                  if (ev.id === pv.dropId) pvCls += " pv-drop";
                  if (pv.collide && pv.collide.has(ev.id)) pvCls += " pv-collide";
                  if (pv.removed && pv.removed.has(ev.id)) pvCls += pv.stashing ? " pv-stash" : " pv-out";
                }
                return (
                  <EventBlock
                    key={ev.id} ev={ev} type={type}
                    top={s * pxPerMin} height={blockHeight(s, e, pxPerMin)} pvCls={pvCls}
                    selected={selSet.includes(ev.id)}
                    soloSelected={selSet.length === 1 && selSet[0] === ev.id}
                    dimmed={dragSet.includes(ev.id) || (preview && preview.dropId === ev.id && preview.iso !== d.iso)}
                    editingTitle={editingTitleId === ev.id}
                    setEditingTitle={(v) => setEditingTitleId(v ? ev.id : null)}
                    onMoveStart={onMoveStart} onResizeStart={onResizeStart}
                    onSelect={onSelectEvent} onOpen={onOpenEvent} onContext={onContextEvent}
                    onTitleCommit={onTitleCommit}
                  />
                );
              })}

              {/* AI proposals — pending placements awaiting the client's approval.
                  Click to open the resolver; right-click to dismiss. */}
              {(proposals || []).filter(p => p.iso === d.iso).map(p => (
                <div key={"ai" + p.id} className="cal-ev ai-ghost"
                  style={{ top: p.start * pxPerMin, height: blockHeight(p.start, p.end, pxPerMin), "--ev": (typeMap[p.typeId] || {}).color || "#888" }}
                  title="AI proposal — click to review, right-click to dismiss"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); onProposalClick && onProposalClick(p.id); }}
                  onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onProposalReject && onProposalReject(p.id); }}>
                  <div className="cal-ev-title">⟡ {p.title}</div>
                  <div className="cal-ev-time">{C.fmtTime(p.start)} – {C.fmtTime(p.end)}</div>
                </div>
              ))}

              {/* phantom block(s) for a tray-drop preview (no real event yet) */}
              {pv && pv.phantoms.map(p => (
                <div key={"pv" + p.id} className={`cal-ev pv-phantom${p.drop ? " pv-drop" : ""}`}
                  style={{ top: p.start * pxPerMin, height: blockHeight(p.start, p.end, pxPerMin), "--ev": p.color }}>
                  <div className="cal-ev-title">{p.title}</div>
                  <div className="cal-ev-time">{C.fmtTime(p.start)} – {C.fmtTime(p.end)}</div>
                </div>
              ))}

              {/* engaged-edge guide lines — the exact top & bottom of every
                  block the hovered option moves, so you can read the times
                  straight off the grid */}
              {pv && (() => {
                const orig = {}; evs.forEach(ev => { orig[ev.id] = ev; });
                const seen = new Set(), lines = [];
                const mark = (min) => { const k = Math.round(min); if (!seen.has(k)) { seen.add(k); lines.push(k); } };
                for (const id in pv.pos) {
                  const o = orig[id];
                  if (o && o.start === pv.pos[id].start && o.end === pv.pos[id].end) continue;   // didn't actually move
                  mark(pv.pos[id].start); mark(pv.pos[id].end);
                }
                pv.phantoms.forEach(p => { mark(p.start); mark(p.end); });
                return lines.map((m, i) => (
                  <div key={"edge" + i} className="cal-edge-line" style={{ top: m * pxPerMin }}>
                    <span className="edge-t">{C.fmtTime(m)}</span>
                  </div>
                ));
              })()}

              {/* drag ghosts (real block shape, just translucent) */}
              {colGhosts.map((g, gi) => (
                <div key={"gh" + gi} className={`cal-ghost${g.valid ? "" : " bad"}`}
                  style={{ top: g.start * pxPerMin, height: blockHeight(g.start, g.end, pxPerMin), "--ev": g.color }}>
                  <div className="cal-ev-title">{g.title}</div>
                  {(g.end - g.start) * pxPerMin > 30 && <div className="cal-ev-time">{C.fmtTime(g.start)} – {C.fmtTime(g.end)}</div>}
                  {!g.valid && (g.end - g.start) * pxPerMin > 46 && <div className="gh-flag">⚠ won't fit — drop to resolve</div>}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

Object.assign(window, { EventBlock, WeekGrid });
