/* ============================================================
   Chrono panels — tray, context menu, advanced-edit modal,
   settings, collision popup, toasts.
   ============================================================ */
const { useState: usePState, useRef: usePRef, useEffect: usePEffect, useLayoutEffect: usePLayout } = React;

/* ---------- TRAY ---------- */
function Tray({ tray, traySections, typeMap, hidden, width, selectedTrayId, glowIds, unsortedCollapsed, dropSecId, onToggleUnsorted, onSelectTray, onTrayPointerDown, onRemove, onAdd, onToggleLock, onEditTray, onAddSection, onRenameSection, onDeleteSection, onToggleSection, onResizeStart, dropArmed }) {
  const C = window.CHRONO;
  const glow = glowIds || [];
  const sections = traySections || [];
  const [editSec, setEditSec] = usePState(null);
  const secClickRef = usePRef({ id: null, t: 0 });
  const glowRef = usePRef(null);

  /* when a block is freshly stashed, scroll it into view so it never
     lands silently below the fold */
  usePEffect(() => {
    if (glow.length && glowRef.current && glowRef.current.scrollIntoView)
      glowRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [glowIds]);

  const card = (t) => {
    const type = typeMap[t.typeId] || { color: "#888", name: "—" };
    const stop = (e) => e.target.classList.contains("tc-x") || e.target.closest(".tc-lock");
    return (
      <div key={t.id}
        ref={glow.length && glow[0] === t.id ? glowRef : null}
        className={`tray-card${selectedTrayId === t.id ? " selected" : ""}${glow.includes(t.id) ? " glow" : ""}${t.locked ? " locked" : ""}`}
        style={{ "--ev": type.color }}
        onPointerDown={(e) => { if (stop(e)) return; onTrayPointerDown(e, t); }}
        onClick={(e) => { if (stop(e)) return; onSelectTray(t.id); }}
        onDoubleClick={(e) => { if (stop(e)) return; onEditTray(t.id); }}
        title="Double-click to edit">
        <span className="tc-x" onClick={(e) => { e.stopPropagation(); onRemove(t.id); }}>✕</span>
        <span className="tc-dur">{C.fmtDurBig(t.duration)}</span>
        <div className="tc-title">{t.title}</div>
        <div className="tc-meta">
          <span className="tc-type">{type.name}</span>
        </div>
        <button className={`tc-lock${t.locked ? " on" : ""}`} onClick={(e) => { e.stopPropagation(); onToggleLock(t.id); }}
          title={t.locked ? "Locked — dragging makes a copy" : "Lock to tray (drag makes copies)"}>
          {t.locked ? "🔒" : "🔓"}
        </button>
      </div>
    );
  };

  const validIds = new Set(sections.map(s => s.id));
  const inSection = (sid) => tray.filter(t => (t.sectionId || null) === sid);
  const unsorted = tray.filter(t => !t.sectionId || !validIds.has(t.sectionId));

  const accordion = (sec, items, fixed) => (
    <div className={`tray-sec${sec.collapsed ? " collapsed" : ""}${dropSecId === sec.id ? " drop-target" : ""}`} key={sec.id} data-secid={sec.id}>
      <div className="tray-sec-head" onClick={() => (fixed ? onToggleUnsorted() : onToggleSection(sec.id))}>
        <span className="ts-caret">{sec.collapsed ? "▸" : "▾"}</span>
        {fixed
          ? <span className="ts-name fixed">{sec.name}</span>
          : editSec === sec.id
            ? <input className="ts-name editing" autoFocus value={sec.name} onClick={(e) => e.stopPropagation()}
                onChange={(e) => onRenameSection(sec.id, e.target.value)}
                onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter" || e.key === "Escape") e.target.blur(); }}
                onBlur={() => setEditSec(null)} placeholder="Section" />
            : <span className="ts-name"
                onClick={(e) => { e.stopPropagation(); const now = Date.now(), r = secClickRef.current; if (r.id === sec.id && now - r.t >= 350 && now - r.t <= 900) { secClickRef.current = { id: null, t: 0 }; setEditSec(sec.id); } else { secClickRef.current = { id: sec.id, t: now }; } }}
                onDoubleClick={(e) => { e.stopPropagation(); setEditSec(sec.id); }} title="Two slow clicks or double-click to rename">{sec.name || "Section"}</span>}
        <span className="ts-count">{items.length}</span>
        {!fixed && <button className="ts-del" onClick={(e) => { e.stopPropagation(); onDeleteSection(sec.id); }} title="Delete section (blocks move to Unsorted)">✕</button>}
      </div>
      {!sec.collapsed && (
        <div className="tray-sec-body">
          {items.length === 0 ? <div className="tray-sec-empty">Empty — drag blocks here.</div> : items.map(card)}
        </div>
      )}
    </div>
  );

  return (
    <aside className={`cal-tray${hidden ? " hidden" : ""}`} style={width ? { width } : null}>
      <div className="tray-resize" onPointerDown={onResizeStart} title="Drag to resize"></div>
      <div className="tray-head">
        <div className="tray-title">Blocks <span className="ct">{tray.length} saved</span></div>
        <div className="tray-sub">Park a block here and its contents ride along. Only the duration is kept, never the time.</div>
      </div>
      <div className="tray-actions">
        <button className="tray-add" onClick={onAdd}>+ New block</button>
        <button className="tray-add ghost" onClick={onAddSection}>+ Section</button>
      </div>
      <div className={`tray-list${dropArmed ? " drop-armed" : ""}`}>
        {tray.length === 0 && <div className="tray-empty">Empty.<br />Drag a block here to save it, or hit <b>+ New block</b>.</div>}
        {sections.map(sec => accordion(sec, inSection(sec.id), false))}
        {(unsorted.length > 0 || sections.length === 0) && accordion({ id: "__unsorted", name: "Unsorted", collapsed: unsortedCollapsed }, unsorted, true)}
      </div>
      <div className={`tray-hint${dropArmed ? " armed" : ""}`}>
        {dropArmed ? "Release to save to tray ↓" : "Double-click to edit · 🔒 keeps a copy on drag"}
      </div>
    </aside>
  );
}

/* ---------- TRAY EDIT MODAL ---------- */
function TrayEditModal({ item, types, sections, onClose, onSave, onDelete }) {
  const C = window.CHRONO;
  const [sectionId, setSectionId] = usePState(item.sectionId || "");
  const [title, setTitle] = usePState(item.title);
  const [typeId, setTypeId] = usePState(item.typeId);
  const [duration, setDuration] = usePState(item.duration);
  const [notes, setNotes] = usePState(item.notes || "");
  const type = types.find(t => t.id === typeId) || types[0];
  const durs = []; for (let m = 15; m <= 600; m += 15) durs.push(m);
  return (
    <div className="cal-overlay" onClick={onClose}>
      <div className="cal-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3><span className="mh-dot" style={{ background: type.color }}></span> Edit tray block</h3>
          <button className="modal-x" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div className="field"><label>Title</label>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus /></div>
          <div className="field"><label>Type</label>
            <div className="type-pills">{types.map(t => (
              <button key={t.id} className={`type-pill${typeId === t.id ? " on" : ""}`} style={typeId === t.id ? { color: t.color } : null} onClick={() => setTypeId(t.id)}>
                <span className="pd" style={{ background: t.color }}></span>{t.name}
              </button>))}</div></div>
          <div className="field"><label>Duration</label>
            <select className="cal-time-input" value={duration} onChange={(e) => setDuration(parseInt(e.target.value, 10))}>
              {durs.map(m => <option key={m} value={m}>{C.fmtDur(m)}</option>)}</select></div>
          <div className="field"><label>Section</label>
            <select className="cal-time-input" value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
              <option value="">Unsorted</option>
              {(sections || []).map(s => <option key={s.id} value={s.id}>{s.name || "Section"}</option>)}</select></div>
          <div className="field"><label>Notes</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Rides along when you drop it onto the calendar…" /></div>
        </div>
        <div className="modal-foot">
          <button className="btn btn-ghost btn-sm" onClick={() => onDelete(item.id)}>Delete</button>
          <button className="btn btn-primary btn-sm" onClick={() => onSave(item.id, { title: title.trim() || "Untitled", typeId, duration, notes, sectionId: sectionId || null })}>Save</button>
        </div>
      </div>
    </div>
  );
}

/* ---------- CONTEXT MENU ---------- */
function ContextMenu({ ctx, types, typeMap, onClose, onAction }) {
  const ref = usePRef(null);
  usePEffect(() => {
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    const esc = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", esc); };
  }, []);
  if (!ctx) return null;
  const ev = ctx.ev;
  // keep menu on-screen
  const x = Math.min(ctx.x, window.innerWidth - 210);
  const y = Math.min(ctx.y, window.innerHeight - 320);
  return (
    <div className="cal-ctx" ref={ref} style={{ left: x, top: y }}>
      <div className="ctx-label">Event type · color</div>
      <div className="ctx-swatches">
        {types.map(t => (
          <button key={t.id} className={`ctx-sw${ev.typeId === t.id ? " on" : ""}`}
            style={{ background: t.color }} onClick={() => onAction("type", t.id)}>
            <span className="tip">{t.name}</span>
          </button>
        ))}
      </div>
      <div className="ctx-sep"></div>
      <button className="ctx-item" onClick={() => onAction("rename")}><span className="ic">✎</span> Rename</button>
      <button className="ctx-item" onClick={() => onAction("edit")}><span className="ic">⚙</span> Advanced edit…</button>
      <button className="ctx-item" onClick={() => onAction("stretch")}><span className="ic">⤢</span> Stretch to fill</button>
      <button className="ctx-item" onClick={() => onAction("split")}><span className="ic">⊟</span> Split in two</button>
      <button className="ctx-item" onClick={() => onAction("duplicate")}><span className="ic">⧉</span> Duplicate</button>
      <button className="ctx-item" onClick={() => onAction("tray")}><span className="ic">⬓</span> Stash to tray</button>
      <div className="ctx-sep"></div>
      <button className="ctx-item" onClick={() => onAction("sweep")}><span className="ic">⧫</span> Sweep the day</button>
      <button className="ctx-item danger" onClick={() => onAction("delete")}><span className="ic">🗑</span> Delete</button>
    </div>
  );
}

/* ---------- TIME SELECT (15-min granularity) ---------- */
function TimeSelect({ value, onChange, min = 0, max = 1440 }) {
  const C = window.CHRONO;
  const opts = [];
  for (let m = 0; m <= 1440; m += 15) opts.push(m);
  return (
    <select className="cal-time-input" value={value} onChange={(e) => onChange(parseInt(e.target.value, 10))}>
      {opts.map(m => <option key={m} value={m} disabled={m < min || m > max}>{m === 1440 ? "12:00 AM (+1d)" : C.fmtTime(m)}</option>)}
    </select>
  );
}

/* ---------- ADVANCED EDIT MODAL ---------- */
function EditModal({ ev, days, types, typeMap, onClose, onSave, onDelete }) {
  const C = window.CHRONO;
  const [title, setTitle] = usePState(ev.title);
  const [date, setDate] = usePState(ev.date);
  const [start, setStart] = usePState(ev.start);
  const [end, setEnd] = usePState(ev.end);
  const [typeId, setTypeId] = usePState(ev.typeId);
  const [notes, setNotes] = usePState(ev.notes || "");

  const dur = end - start;
  const valid = end > start;
  const type = typeMap[typeId] || { color: "#888" };

  const setStartSafe = (s) => { setStart(s); if (s >= end) setEnd(Math.min(1440, s + 15)); };
  const setEndSafe = (e) => { setEnd(e); if (e <= start) setStart(Math.max(0, e - 15)); };

  return (
    <div className="cal-overlay" onClick={onClose}>
      <div className="cal-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3><span className="mh-dot" style={{ background: type.color }}></span> Edit block</h3>
          <button className="modal-x" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div className="field">
            <label>Title</label>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
          </div>
          <div className="field">
            <label>Type</label>
            <div className="type-pills">
              {types.map(t => (
                <button key={t.id} className={`type-pill${typeId === t.id ? " on" : ""}`}
                  style={typeId === t.id ? { color: t.color } : null}
                  onClick={() => setTypeId(t.id)}>
                  <span className="pd" style={{ background: t.color }}></span>{t.name}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label>Day</label>
            <select value={date} onChange={(e) => setDate(e.target.value)}>
              {days.map(d => <option key={d.iso} value={d.iso}>{d.dow} · {d.month} {d.dom}</option>)}
            </select>
          </div>
          <div className="field-row">
            <div className="field">
              <label>Start</label>
              <TimeSelect value={start} onChange={setStartSafe} />
            </div>
            <div className="field">
              <label>End</label>
              <TimeSelect value={end} onChange={setEndSafe} />
            </div>
          </div>
          <div className="dur-readout">Duration: {valid ? C.fmtDur(dur) : "— end must be after start"}</div>
          <div className="field">
            <label>Notes</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything that should ride along with this block…" />
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn btn-ghost btn-sm" onClick={() => onDelete(ev.id)}>Delete</button>
          <button className="btn btn-primary btn-sm" disabled={!valid}
            onClick={() => onSave(ev.id, { title: title.trim() || "Untitled", date, start, end, typeId, notes })}>
            Save changes
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- SETTINGS (event types) ---------- */
function SettingsModal({ types, aiAuto, onAiAuto, onClose, onSave, onReset }) {
  const [rows, setRows] = usePState(types.map(t => ({ ...t })));
  const set = (i, k, v) => setRows(rows.map((r, j) => j === i ? { ...r, [k]: v } : r));
  const add = () => setRows([...rows, { id: window.CHRONO.uid("ty"), name: "New type", color: "#22d3ee" }]);
  const del = (i) => setRows(rows.filter((_, j) => j !== i));

  return (
    <div className="cal-overlay" onClick={onClose}>
      <div className="cal-modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Event types &amp; colors</h3>
          <button className="modal-x" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div className="settings-note">These colors drive the right-click swatches and every block on the grid. Renaming a type updates it everywhere instantly.</div>
          <div className="type-rows">
            {rows.map((r, i) => (
              <div className="type-row" key={r.id}>
                <input type="color" value={r.color} onChange={(e) => set(i, "color", e.target.value)} />
                <input type="text" value={r.name} onChange={(e) => set(i, "name", e.target.value)} />
                <button className="tr-x" onClick={() => del(i)} disabled={rows.length <= 1} title="Remove">✕</button>
              </div>
            ))}
          </div>
          <button className="settings-add" onClick={add}>+ Add type</button>

          <div className="settings-ai">
            <div className="settings-note" style={{ marginBottom: 6 }}>AI assistant permissions</div>
            <label className="ai-toggle">
              <input type="checkbox" checked={!!aiAuto} onChange={(e) => onAiAuto && onAiAuto(e.target.checked)} />
              <span><b>Let AI auto-resolve conflicts</b> — off by default. When off, an AI can add blocks and routines
                and edit details freely, but anything that would collide with your existing blocks becomes a
                <b> pending proposal</b>: you review and approve it in the conflict resolver. When on, the AI may
                apply simple one-shot fixes (jump / squeeze / park) itself; step-by-step scootches always ask you.</span>
            </label>
          </div>
        </div>
        <div className="modal-foot" style={{ justifyContent: "space-between" }}>
          <button className="settings-danger" onClick={onReset}>Reset everything to sample week</button>
          <button className="btn btn-primary btn-sm" onClick={() => onSave(rows.filter(r => r.name.trim()))}>Save types</button>
        </div>
      </div>
    </div>
  );
}

/* ---------- RESOLVE POPOVER (shared visual language) ----------
   A small popover anchored beside where you dropped, instead of a
   screen-covering modal — so the blocks stay visible. Each choice is
   a "play by play": one coloured bar per block (title + time), an
   arrow showing who moves which way, scissors for a squeeze. */
/* Position the popover beside the day column you dropped on (flipping
   to the other side if there's no room), fully clamped to the viewport
   so it never overlaps the work area or runs off the bottom. Measured
   from the real element size in a layout effect (no flash). */
const RZ_W = 276;                    // .cal-resolve width (mirrors the CSS)
const TIER_GAP = RZ_W + 10;          // tier two's left offset from tier one → 10px visual gap
const PAIR_EXTENT = TIER_GAP + RZ_W; // full width of the two-tier pair, tier-one-left → tier-two-right
function placeResolve(el, at) {
  const M = 10, vw = window.innerWidth, vh = window.innerHeight;
  const w = el.offsetWidth;
  /* hard cap on height so the popover can never exceed the viewport — mirrors
     the CSS max-height (min(74vh,540)) and shrinks further on very short
     windows so the bottom is always inside the screen */
  const cap = Math.min(0.74 * vh, 540, vh - 2 * M);
  const h = Math.min(el.offsetHeight, cap);
  const a = at || {}, col = a.col;
  /* Two-tier resolver: tier two sits `tierOffset` px right of tier one. We
     place the PAIR as a unit — `pairExtent` is its full width (tier-one-left →
     tier-two-right). The pair's left origin (`base`) is clamped so the whole
     pair stays on screen; when it would run off the right edge we slide the
     pair left, keeping the two tiers glued side by side at any window width.
     A solo popover (no cascade) passes no pairExtent → it falls back to its
     own width and positions beside the column as before. */
  const off = a.tierOffset || 0;
  const extent = a.pairExtent || w;
  let base = col ? col.right + 14 : (a.x != null ? a.x : vw / 2) + 18;
  if (base + extent > vw - M) base = vw - M - extent;        // pair overflows right → pull it left
  base = Math.max(M, base);
  const left = Math.max(M, Math.min(base + off, vw - w - M));
  let top = (a.y != null ? a.y : 120) - Math.min(44, h / 4);
  top = Math.max(M, Math.min(top, vh - h - M));              // never below the bottom
  return { left, top, maxHeight: Math.round(cap) + "px" };
}
function useResolvePos(ref, at) {
  const [pos, setPos] = usePState({ left: -9999, top: -9999, visibility: "hidden" });
  usePLayout(() => { if (ref.current) setPos(placeResolve(ref.current, at)); }, [at]);
  return pos;
}

/* clean inline glyphs (stroked via CSS) */
const ArcUp = () => <svg className="rz-glyph arc" viewBox="0 0 24 40"><path d="M17 33 Q5 21 12 9" /><path d="M7 14 L12 8 L17 14" /></svg>;
const ArcDown = () => <svg className="rz-glyph arc" viewBox="0 0 24 40"><path d="M17 7 Q5 19 12 31" /><path d="M7 26 L12 32 L17 26" /></svg>;
const Scissors = () => <svg className="rz-glyph sciss" viewBox="0 0 24 24"><circle cx="6" cy="7" r="2.4" /><circle cx="6" cy="17" r="2.4" /><path d="M8 8.4 L20 15" /><path d="M8 15.6 L20 9" /></svg>;
/* arrow dropping into a tray/box — "this one goes to the tray" */
const StashIn = () => <svg className="rz-glyph stashin" viewBox="0 0 24 24"><path d="M12 3 L12 12" /><path d="M8 8.5 L12 12.5 L16 8.5" /><path d="M4 15 L4 20 L20 20 L20 15" /></svg>;
/* arrow landing on a baseline — "your block drops in right here" */
const DropIn = () => <svg className="rz-glyph drop" viewBox="0 0 24 32"><path d="M12 5 L12 19" /><path d="M6 13 L12 20 L18 13" /><path d="M5 26 H19" /></svg>;

/* bold, unmistakable action icons for the compact icon-only resolver */
const IcUp = () => <svg className="rz-ico" viewBox="0 0 24 24"><path d="M12 20 V5.5" /><path d="M5.5 12 L12 5 L18.5 12" /></svg>;
const IcDown = () => <svg className="rz-ico" viewBox="0 0 24 24"><path d="M12 4 V18.5" /><path d="M5.5 12 L12 19 L18.5 12" /></svg>;
const IcSplit = () => <svg className="rz-ico" viewBox="0 0 24 24"><path d="M12 11 V3.5" /><path d="M7.5 7 L12 2.5 L16.5 7" /><path d="M12 13 V20.5" /><path d="M7.5 17 L12 21.5 L16.5 17" /></svg>;
const IcSwap = () => <svg className="rz-ico" viewBox="0 0 24 24"><path d="M8.5 4 V20" /><path d="M4.5 8 L8.5 4 L12.5 8" /><path d="M15.5 20 V4" /><path d="M11.5 16 L15.5 20 L19.5 16" /></svg>;
const IcScissors = () => <svg className="rz-ico sciss" viewBox="0 0 24 24"><circle cx="6" cy="7" r="2.5" /><circle cx="6" cy="17" r="2.5" /><path d="M8 8.4 L20 15" /><path d="M8 15.6 L20 9" /></svg>;
const IcStash = () => <svg className="rz-ico" viewBox="0 0 24 24"><path d="M12 3 V12" /><path d="M8 8.5 L12 12.5 L16 8.5" /><path d="M4 15 V20 H20 V15" /></svg>;
/* horseshoe magnet — "jump to the nearest open slot" */
const IcJump = () => <svg className="rz-ico" viewBox="0 0 24 24"><path d="M6 3 V11 a6 6 0 0 0 12 0 V3" /><path d="M3 3.5 H9 M15 3.5 H21" /></svg>;
/* arrow dropping into a slot between two edges — "send the neighbour to its gap" */
const IcPark = () => <svg className="rz-ico" viewBox="0 0 24 24"><path d="M4 5 H20 M4 19 H20" /><path d="M12 9 V15" /><path d="M9 12 L12 15.5 L15 12" /></svg>;
function optIcon(opt) {
  if (opt.kind === "squeeze") return <IcScissors />;
  if (opt.kind === "swap") return <IcSwap />;
  if (opt.kind === "stash") return <IcStash />;
  if (opt.kind === "shove") return <IcSplit />;
  if (opt.kind === "jump") return <IcJump />;
  if (opt.kind === "park") return <IcPark />;
  if (opt.key === "up") return <IcUp />;
  if (opt.key === "down") return <IcDown />;
  return <IcSplit />;
}
function optLabel(opt) {
  if (opt.cap) return opt.cap;          // dynamic caption (e.g. Jump's signed delta "+25m")
  return opt.kind === "squeeze" ? "Squeeze" : opt.kind === "swap" ? "Swap"
    : opt.kind === "stash" ? (opt.key === "clear" ? "Clear" : "Stash")
    : opt.kind === "shove" ? "Apart" : opt.kind === "park" ? "Park" : opt.kind === "jump" ? "Jump"
    : opt.key === "up" ? "Up" : opt.key === "down" ? "Down" : "Both";
}
function blockGlyph(r) {
  if (r.move === "up") return <ArcUp />;
  if (r.move === "down") return <ArcDown />;
  if (r.move === "swap") return <span className="rz-swap">⇅</span>;
  if (r.stash) return <StashIn />;
  return null;
}
/* `label` (the action word) rides on the inserting block's colour line,
   which sits between the moving blocks instead of a full pill. */
function PlanStack({ rows }) {
  return (
    <div className="rz-diagram">
      {rows.map((r, i) => (
        (r.drop || r.active) ? (
          /* the block being placed — a real, solid block so you can see it
             sitting where it lands, between its neighbours */
          <div key={i} className={`rz-block rz-place${r.shrink ? " shrink" : ""}`} style={{ "--ev": r.color }}>
            <span className="rz-arc">{r.shrink ? <Scissors /> : <DropIn />}</span>
            <span className="rz-pill">
              <span className="rz-dot"></span>
              <span className="rz-ptext">
                <span className="rz-name">{r.title}</span>
                <span className="rz-time">{r.time}</span>
              </span>
            </span>
          </div>
        ) : (
          <div key={i} className={`rz-block${r.move ? " move-" + r.move : ""}${r.stash ? " stash" : ""}`} style={{ "--ev": r.color }}>
            <span className="rz-arc">{blockGlyph(r)}</span>
            <span className="rz-pill">
              <span className="rz-dot"></span>
              <span className="rz-ptext">
                <span className="rz-name">{r.title}</span>
                <span className="rz-time">{r.time}</span>
              </span>
            </span>
          </div>
        )
      ))}
    </div>
  );
}
/* ---------- COLLISION POPOVER ---------- */
function CollisionModal({ collision, at, active, dim, onActivate, onClose, onChoose, onPreview, onPreviewEnd }) {
  const ref = usePRef(null);
  const pos = useResolvePos(ref, at || (collision && collision.at));
  const lockedRef = usePRef(false);
  lockedRef.current = !!(collision && collision.locked);
  usePEffect(() => {
    /* while a cascade is running, tier one stays put — clicks on it (or on tier
       two) shouldn't dismiss it; only a click out on the grid cancels */
    const away = (e) => { if (lockedRef.current) return; if (ref.current && !ref.current.contains(e.target)) onClose(); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, []);
  if (!collision) return null;
  const { res } = collision;
  const locked = !!collision.locked;          // a cascade is running → tier one is a breadcrumb
  const interactive = active !== false;       // only the live tier responds to clicks/hover

  return (
    <div className={`cal-resolve${locked ? " tier-step" : ""}${dim ? " tier-dim" : ""}`} ref={ref} style={pos}
      onClick={() => { if (dim && onActivate) onActivate(); }}>
      <div className="rz-head">
        <span className="rz-title">{locked ? "1 · your pick" : "Doesn't fit — pick one"}</span>
        {!locked && <button className="rz-x" onClick={onClose}>✕</button>}
      </div>
      <div className="rz-opts">
        {!res.options.length && <div className="rz-empty">Nowhere to push and the gap is under 15 min. Try another spot, or resize a neighbour first.</div>}
        {res.options.map(opt => {
          const chosen = collision.chosenKey === opt.key;
          return (
            <button key={opt.key} className={`rz-opt ${opt.kind}${chosen ? " chosen" : ""}`} title={opt.desc || opt.label}
              onClick={(e) => { if (!interactive) return; e.stopPropagation(); onChoose(opt); }}
              onMouseEnter={() => { if (interactive) onPreview && onPreview(opt); }} onMouseLeave={() => onPreviewEnd && onPreviewEnd()}>
              <span className="rz-ic">{optIcon(opt)}</span>
              <span className="rz-cap">{optLabel(opt)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- RULES MANAGER (repeating blocks) ---------- */
function RulesModal({ rules, types, onClose, onSave }) {
  const C = window.CHRONO;
  const [rows, setRows] = usePState(rules.map(r => ({ ...r, segments: (r.segments || [{ start: r.start || 0, end: r.end || 60 }]).map(s => ({ ...s })) })));
  const set = (i, k, v) => setRows(rows.map((r, j) => j === i ? { ...r, [k]: v } : r));
  const setSeg = (i, si, k, v) => setRows(rows.map((r, j) => j === i ? { ...r, segments: r.segments.map((s, k2) => k2 === si ? { ...s, [k]: v } : s) } : r));
  const addSeg = (i) => setRows(rows.map((r, j) => j === i ? { ...r, segments: [...r.segments, { start: 540, end: 600 }] } : r));
  const delSeg = (i, si) => setRows(rows.map((r, j) => j === i ? { ...r, segments: r.segments.filter((_, k) => k !== si) } : r));
  const addRule = () => setRows([...rows, { id: C.uid("rule"), title: "New routine", typeId: types[0].id, freq: "daily", enabled: true, byday: [0,1,2,3,4], bymonthday: 1, code: "", segments: [{ start: 1080, end: 1140 }], notes: "" }]);
  const delRule = (i) => setRows(rows.filter((_, j) => j !== i));
  const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const toggleDay = (i, d) => { const r = rows[i]; const cur = r.byday || []; set(i, "byday", cur.includes(d) ? cur.filter(x => x !== d) : [...cur, d].sort()); };

  return (
    <div className="cal-overlay" onClick={onClose}>
      <div className="cal-modal wide" onClick={(e) => e.stopPropagation()} style={{ width: "min(680px,95vw)" }}>
        <div className="modal-head">
          <h3>Repeating blocks &amp; routines</h3>
          <button className="modal-x" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div className="settings-note">Each rule paints locked blocks onto matching days — sleep/wake, gym, standups, whatever repeats. They reserve time so dragged blocks route around them. Cadence is per day / week / month, or write a custom rule.</div>
          {rows.map((r, i) => {
            const codeErr = C.ruleCodeError(r.code);
            const type = types.find(t => t.id === r.typeId) || types[0];
            return (
              <div className="rule-card" key={r.id} style={{ "--ev": type.color }}>
                <div className="rule-top">
                  <button className={`rule-toggle${r.enabled !== false ? " on" : ""}`} onClick={() => set(i, "enabled", r.enabled === false)} title="Enable / disable">{r.enabled !== false ? "On" : "Off"}</button>
                  <input className="rule-title" type="text" value={r.title} onChange={(e) => set(i, "title", e.target.value)} />
                  <select className="cal-time-input rule-type" value={r.typeId} onChange={(e) => set(i, "typeId", e.target.value)}>
                    {types.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                  <button className="tr-x" onClick={() => delRule(i)} title="Delete rule">✕</button>
                </div>

                <div className="rule-freq">
                  {["daily", "weekly", "monthly", "custom"].map(f => {
                    const active = (f === "custom") ? !!(r.code && r.code.trim()) : (!(r.code && r.code.trim()) && r.freq === f);
                    return <button key={f} className={`freq-pill${active ? " on" : ""}`}
                      onClick={() => { if (f === "custom") { set(i, "code", r.code && r.code.trim() ? r.code : "return dow < 5; // Mon–Fri"); } else { setRows(rows.map((rr, j) => j === i ? { ...rr, freq: f, code: "" } : rr)); } }}>{f}</button>;
                  })}
                </div>

                {!(r.code && r.code.trim()) && r.freq === "weekly" && (
                  <div className="rule-days">{DOW.map((d, di) => <button key={di} className={`day-pill${(r.byday || []).includes(di) ? " on" : ""}`} onClick={() => toggleDay(i, di)}>{d}</button>)}</div>
                )}
                {!(r.code && r.code.trim()) && r.freq === "monthly" && (
                  <div className="rule-days"><label className="mono-lab">Day of month</label><input className="cal-time-input" style={{ width: 80 }} type="number" min="1" max="31" value={r.bymonthday || 1} onChange={(e) => set(i, "bymonthday", C.clamp(parseInt(e.target.value || "1", 10), 1, 31))} /></div>
                )}
                {(r.code && r.code.trim()) && (
                  <div className="rule-code">
                    <label className="mono-lab">Custom rule — <code>return</code> true to show. Vars: <code>date, dow</code> (0=Mon), <code>dom, month</code> (0=Jan), <code>iso</code></label>
                    <textarea spellCheck="false" value={r.code} onChange={(e) => set(i, "code", e.target.value)} placeholder="return dow < 5;"></textarea>
                    {codeErr ? <div className="code-err">⚠ {codeErr}</div> : <div className="code-ok">✓ valid</div>}
                  </div>
                )}

                <div className="rule-segs">
                  <label className="mono-lab">Time spans (each day)</label>
                  {r.segments.map((s, si) => (
                    <div className="seg-row" key={si}>
                      <TimeSelect value={s.start} onChange={(v) => setSeg(i, si, "start", v)} />
                      <span className="seg-dash">→</span>
                      <TimeSelect value={s.end} onChange={(v) => setSeg(i, si, "end", v)} />
                      <span className="seg-dur">{s.end > s.start ? C.fmtDur(s.end - s.start) : "—"}</span>
                      {r.segments.length > 1 && <button className="tr-x sm" onClick={() => delSeg(i, si)}>✕</button>}
                    </div>
                  ))}
                  <button className="seg-add" onClick={() => addSeg(i)}>+ add span (e.g. wrap past midnight)</button>
                </div>
              </div>
            );
          })}
          <button className="settings-add" onClick={addRule}>+ Add repeating block</button>
        </div>
        <div className="modal-foot">
          <button className="btn btn-ghost btn-sm" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary btn-sm" onClick={() => onSave(rows.filter(r => r.title.trim() && r.segments.some(s => s.end > s.start)))}>Save routines</button>
        </div>
      </div>
    </div>
  );
}

/* ---------- SCOOTCH STEP (resolve the cascade one domino at a time) ---------- */
function ScootchStepModal({ cascade, active, dim, onActivate, at, onPushNext, onShrink, onCancel, onPreview, onPreviewEnd }) {
  const C = window.CHRONO;
  const ref = usePRef(null);
  const pos = useResolvePos(ref, at);
  usePEffect(() => {
    /* clicking tier one (the breadcrumb) or tier two itself shouldn't cancel;
       only a click out on the grid does */
    const away = (e) => { if (ref.current && !ref.current.contains(e.target) && !(e.target.closest && e.target.closest(".cal-resolve"))) onCancel(); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, []);
  if (!cascade) return null;
  const { task, P, ds, de } = cascade;
  const dir = task.dir;
  const ns = dir === "up" ? (P ? P.end : 0) : ds;
  const ne = dir === "up" ? de : (P ? P.start : C.DAY_MIN);
  const shrinkDur = ne - ns, shrinkOk = shrinkDur >= C.MIN_DUR;
  const canPush = P && !P.locked && !cascade.offDay;   // off-day: pushing would apply an off-grid position — shrink/cancel only
  const interactive = active !== false;

  return (
    <div className={`cal-resolve tier-step${dim ? " tier-dim" : ""}`} ref={ref} style={pos}
      onClick={() => { if (dim && onActivate) onActivate(); }}>
      <div className="rz-head">
        <span className="rz-title">{P ? <>2 · bumps “{P.title}”{P.locked ? " · locked" : ""}</> : "runs off the day"}</span>
        {interactive && <button className="rz-x" onClick={onCancel}>✕</button>}
      </div>
      <div className="rz-opts">
        {canPush && (
          <button className="rz-opt scootch" onClick={(e) => { if (!interactive) return; e.stopPropagation(); onPushNext(); }} title={`Push "${P.title}" ${dir}`}
            onMouseEnter={() => { if (interactive) onPreview && onPreview("push"); }} onMouseLeave={() => onPreviewEnd && onPreviewEnd()}>
            <span className="rz-ic">{dir === "up" ? <IcUp /> : <IcDown />}</span>
            <span className="rz-cap">Push</span>
          </button>
        )}
        {shrinkOk && (
          <button className="rz-opt squeeze" onClick={(e) => { if (!interactive) return; e.stopPropagation(); onShrink(ns, ne); }} title="Shrink the block to fit"
            onMouseEnter={() => { if (interactive) onPreview && onPreview("shrink"); }} onMouseLeave={() => onPreviewEnd && onPreviewEnd()}>
            <span className="rz-ic"><IcScissors /></span>
            <span className="rz-cap">Shrink</span>
          </button>
        )}
        {!canPush && !shrinkOk && <div className="rz-empty">Nowhere to go and no room to shrink. Cancel and try another spot.</div>}
      </div>
    </div>
  );
}

/* ---------- TOASTS ---------- */
function Toasts({ toasts }) {
  return (
    <div className="cal-toasts">
      {toasts.map(t => (
        <div key={t.id} className="cal-toast"><span className="tk">✓</span>{t.msg}</div>
      ))}
    </div>
  );
}

Object.assign(window, { Tray, TrayEditModal, ContextMenu, EditModal, SettingsModal, CollisionModal, RulesModal, ScootchStepModal, Toasts, TimeSelect });
