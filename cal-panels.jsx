/* ============================================================
   Chrono panels — tray, context menu, advanced-edit modal,
   settings, collision popup, toasts.
   ============================================================ */
const { useState: usePState, useRef: usePRef, useEffect: usePEffect, useLayoutEffect: usePLayout } = React;

/* ---------- TRAY ---------- */
function Tray({ tray, traySections, typeMap, hidden, width, selectedTrayId, glowIds, unsortedCollapsed, dropSecId, onToggleUnsorted, onSelectTray, onTrayPointerDown, onRemove, onAdd, onToggleLock, onEditTray, onAddSection, onRenameSection, onDeleteSection, onToggleSection, onResizeStart, dropArmed, onHide, previewDisabled=false }) {
  const C = window.CHRONO;
  const glow = glowIds || [];
  const sections = traySections || [];
  const [editSec, setEditSec] = usePState(null);
  const glowRef = usePRef(null);
  const rootRef=usePRef(null),listRef=usePRef(null),hoverCardRef=usePRef(null);
  const [hoveredId,setHoveredId]=usePState(null),[sizePreview,setSizePreview]=usePState(null);
  const clearSize=()=>{hoverCardRef.current=null;setHoveredId(null);setSizePreview(null);};
  const showSize=(t,e)=>{
    if(hidden||previewDisabled||e.pointerType==='touch'||e.buttons>0||!window.matchMedia?.('(min-width: 901px) and (any-hover: hover)').matches)return;
    hoverCardRef.current=e.currentTarget;setHoveredId(t.id);
  };
  usePLayout(()=>{
    if(!hoveredId||hidden||previewDisabled){setSizePreview(null);return;}
    const item=tray.find(t=>t.id===hoveredId),el=hoverCardRef.current;
    if(!item||!el?.isConnected){clearSize();return;}
    const measure=()=>{
      const grid=rootRef.current?.closest('.cal-body')?.querySelector('.cal-scroll'),column=grid?.querySelector('.cal-col');
      if(!window.matchMedia?.('(min-width: 901px) and (any-hover: hover)').matches||!el.isConnected||!el.getClientRects().length||!column||!rootRef.current){clearSize();return;}
      const layout=C.trayPreviewLayout({duration:item.duration,pxPerMin:C.PX_PER_MIN,card:el.getBoundingClientRect(),tray:rootRef.current.getBoundingClientRect(),grid:grid.getBoundingClientRect(),columnWidth:column.clientWidth,viewportHeight:window.innerHeight});
      setSizePreview(layout?{...layout,item}:null);
    };
    const escape=e=>{if(e.key==='Escape')clearSize();};
    measure();const ro=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);ro?.observe(rootRef.current);ro?.observe(el);
    window.addEventListener('resize',measure);window.addEventListener('scroll',clearSize,true);window.addEventListener('blur',clearSize);window.addEventListener('keydown',escape);
    return()=>{ro?.disconnect();window.removeEventListener('resize',measure);window.removeEventListener('scroll',clearSize,true);window.removeEventListener('blur',clearSize);window.removeEventListener('keydown',escape);};
  },[hoveredId,hidden,previewDisabled,tray,width,traySections,unsortedCollapsed]);

  /* Reveal a freshly stashed block before its first paint. Smooth scrolling
     made long sections look like the drop had not finished. Only move the
     tray's scroll container, never the calendar or an outer page ancestor. */
  usePLayout(() => {
    const list=listRef.current,card=glowRef.current;
    if(hidden||!glow.length||!list||!card)return;
    const r=card.getBoundingClientRect(),bounds=list.getBoundingClientRect();
    const top=bounds.top+list.clientTop,bottom=top+list.clientHeight;
    const delta=r.top<top?r.top-top:r.bottom>bottom?r.bottom-bottom:0;
    if(delta)list.scrollTo({top:list.scrollTop+delta,behavior:"instant"});
  }, [glowIds,hidden]);

  const card = (t) => {
    const type = typeMap[t.typeId] || { color: "#888", name: "—" };
    const stop = (e) => e.target.classList.contains("tc-x") || e.target.closest(".tc-lock");
    return (
      <div key={t.id} data-trayid={t.id} role="button" tabIndex={0} aria-label={t.title+", "+C.fmtDurBig(t.duration)+". Enter to edit or place; Space to show availability."} onKeyDown={e=>{if(e.target!==e.currentTarget)return;if(e.key==="Enter"){e.preventDefault();onEditTray(t.id);}if(e.key===" "){e.preventDefault();onSelectTray(t.id);}}}
        ref={glow.length && glow[0] === t.id ? glowRef : null}
        className={`tray-card${selectedTrayId === t.id ? " selected" : ""}${glow.includes(t.id) ? " tray-highlight" : ""}${t.locked ? " locked" : ""}`}
        style={{ "--ev": type.color }}
        onPointerEnter={e=>showSize(t,e)} onPointerLeave={clearSize}
        onFocus={e=>showSize(t,e)} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))clearSize();}}
        onPointerDown={(e) => { clearSize();if (stop(e)||(e.pointerType==='touch'&&selectedTrayId!==t.id)) return; onTrayPointerDown(e, t); }}
        onClick={(e) => { if (stop(e)) return; onSelectTray(t.id); }}
        onDoubleClick={(e) => { if (stop(e)) return; onEditTray(t.id); }}
        title="Double-click to edit">
        <button className="tc-x" aria-label={"Remove "+t.title+" from tray"} onClick={(e) => { e.stopPropagation(); onRemove(t.id); }}>✕</button>
        <span className="tc-dur">{C.fmtDurBig(t.duration)}</span>
        <div className="tc-title">{t.title}</div>
        <div className="tc-meta">
          <span className="tc-type">{type.name}</span>
        </div>
        <button className={`tc-lock${t.locked ? " on" : ""}`} aria-label={(t.locked?'Unlock ':'Lock ')+t.title+' tray template'} onClick={(e) => { e.stopPropagation(); onToggleLock(t.id); }}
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
      <div className="tray-sec-head" role="button" tabIndex={0} aria-expanded={!sec.collapsed} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==="Enter"||e.key===" ")){e.preventDefault();fixed?onToggleUnsorted():onToggleSection(sec.id);}else if(e.target===e.currentTarget&&e.key==='F2'&&!fixed){e.preventDefault();setEditSec(sec.id);}}} onClick={() => (fixed ? onToggleUnsorted() : onToggleSection(sec.id))}
        onDoubleClick={e=>{if(fixed||e.target.closest('button,input'))return;e.stopPropagation();setEditSec(sec.id);}} title={fixed?'Click to expand or collapse':'Click to expand or collapse · Double-click to rename'}>
        <span className="ts-caret">{sec.collapsed ? "▸" : "▾"}</span>
        {fixed
          ? <span className="ts-name fixed">{sec.name}</span>
          : editSec === sec.id
            ? <input className="ts-name editing" autoFocus value={sec.name} onClick={(e) => e.stopPropagation()}
                onChange={(e) => onRenameSection(sec.id, e.target.value)}
                onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter" || e.key === "Escape") e.target.blur(); }}
                onBlur={() => setEditSec(null)} placeholder="Section" />
            : <span className="ts-name">{sec.name || "Section"}</span>}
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
    <aside ref={rootRef} className={`cal-tray${hidden ? " hidden" : ""}`} style={width ? { width } : null}>
      <div className="tray-resize" onPointerDown={e=>{clearSize();onResizeStart(e);}} title="Drag to resize"></div>
      <div className="tray-head">
        <button className="tray-close btn" aria-label="Close block tray" onClick={onHide}>✕</button>
        <div className="tray-title">Blocks <span className="ct">{tray.length} saved</span></div>
        <div className="tray-sub">Park a block here and its contents ride along. Only the duration is kept, never the time.</div>
      </div>
      <div className="tray-actions">
        <button className="tray-add" onClick={onAdd}>+ New block</button>
        <button className="tray-add ghost" onClick={onAddSection}>+ Section</button>
        <button className="tray-add tray-edit-selected" disabled={!selectedTrayId} onClick={()=>selectedTrayId&&onEditTray(selectedTrayId)}>Edit / place selected</button>
      </div>
      <div ref={listRef} className={`tray-list${dropArmed ? " drop-armed" : ""}`}>
        {tray.length === 0 && <div className="tray-empty">Empty.<br />Drag a block here to save it, or hit <b>+ New block</b>.</div>}
        {sections.map(sec => accordion(sec, inSection(sec.id), false))}
        {(unsorted.length > 0 || sections.length === 0) && accordion({ id: "__unsorted", name: "Unsorted", collapsed: unsortedCollapsed }, unsorted, true)}
      </div>
      <div className={`tray-hint${dropArmed ? " armed" : ""}`}>
        {dropArmed ? "Release to save to tray ↓" : "Double-click to edit · 🔒 keeps a copy on drag"}
      </div>
      {!hidden&&!previewDisabled&&sizePreview&&<TraySizePreview preview={sizePreview} type={typeMap[sizePreview.item.typeId]||{color:'#888'}}/>}
    </aside>
  );
}

function TraySizePreview({preview:p,type}) {
  const C=window.CHRONO;
  return <div className="tray-size-preview" aria-hidden="true" data-duration-minutes={p.item.duration} style={{left:p.left,top:p.top,width:p.width,'--ev':type.color}}>
    <div className="tray-size-caption">{C.fmtDurBig(p.item.duration)} · actual size</div>
    <div className={'tray-size-window'+(p.clipped?' clipped':'')} style={{height:p.visibleHeight}}>
      <div className={'cal-ev tray-size-block'+(p.height<34?' compact':'')} style={{height:p.height}}>
        <div className="cal-ev-title">{p.item.title}</div><div className="cal-ev-time">{C.fmtDurBig(p.item.duration)}</div>
      </div>
      {p.clipped&&<span className="tray-size-continues">Continues below ↓</span>}
    </div>
  </div>;
}

/* ---------- TRAY EDIT MODAL ---------- */
function TrayEditModal({ item, types, sections, onClose, onSave, onDelete, onPlace }) {
  const C = window.CHRONO;
  const [sectionId, setSectionId] = usePState(item.sectionId || "");
  const [title, setTitle] = usePState(item.title);
  const [typeId, setTypeId] = usePState(item.typeId);
  const [duration, setDuration] = usePState(item.duration);
  const [notes, setNotes] = usePState(item.notes || "");
  const type = types.find(t => t.id === typeId) || types[0];
  const [placeDate,setPlaceDate]=usePState(C.isoOf(new Date())),[placeStart,setPlaceStart]=usePState(540);
  const durs = []; for (let m = 15; m <= 1440; m += 15) durs.push(m);if(!durs.includes(duration))durs.push(duration);durs.sort((a,b)=>a-b);
  return (
    <Dialog onClose={onClose}>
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
        {onPlace&&<details className="tray-place"><summary>Place on calendar…</summary><div className="field"><label>Date</label><input type="date" value={placeDate} onChange={e=>setPlaceDate(e.target.value)}/></div><div className="field"><label>Start</label><TimeSelect value={placeStart} onChange={setPlaceStart} max={1440-duration}/></div><button className="btn btn-primary btn-sm" disabled={!C.validDate(placeDate)||placeStart+duration>1440} onClick={()=>onPlace({...item,title:title.trim()||'Untitled',typeId,duration,notes,sectionId:sectionId||null},placeDate,placeStart)}>Place / resolve</button></details>}
        <div className="modal-foot">
          <button className="btn btn-ghost btn-sm" onClick={() => onDelete(item.id)}>Delete</button>
          <button className="btn btn-primary btn-sm" onClick={() => onSave(item.id, { title: title.trim() || "Untitled", typeId, duration, notes, sectionId: sectionId || null })}>Save</button>
        </div>
      </div>
    </Dialog>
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
function TimeSelect({ value, onChange, min = 0, max = 1440, disabled=false, ...props }) {
  const C = window.CHRONO;
  const opts = [];
  for (let m = 0; m <= 1440; m += 15) opts.push(m);if(!opts.includes(value))opts.push(value);opts.sort((a,b)=>a-b);
  return (
    <select {...props} disabled={disabled} className="cal-time-input" value={value} onChange={(e) => onChange(parseInt(e.target.value, 10))}>
      {opts.map(m => <option key={m} value={m} disabled={m < min || m > max}>{m === 1440 ? "12:00 AM (+1d)" : C.fmtTime(m)}</option>)}
    </select>
  );
}

/* ---------- ADVANCED EDIT MODAL ---------- */
function EditModal({ ev, creating=false, types, typeMap, onClose, onSave, onDelete }) {
  const C = window.CHRONO;
  const [title, setTitle] = usePState(ev.title);
  const [date, setDate] = usePState(ev.date);
  const [start, setStart] = usePState(ev.start);
  const [end, setEnd] = usePState(ev.end);
  const [typeId, setTypeId] = usePState(ev.typeId);
  const [notes, setNotes] = usePState(ev.notes || "");

  const dur = end - start;
  const movable=C.canMove(ev,true);
  const valid = C.validDate(date)&&end>start&&start>=0&&end<=1440;
  const type = typeMap[typeId] || { color: "#888" };

  const setStartSafe = (s) => { setStart(s); if (s >= end) setEnd(Math.min(1440, s + 15)); };
  const setEndSafe = (e) => { setEnd(e); if (e <= start) setStart(Math.max(0, e - 15)); };

  return (
    <Dialog onClose={onClose}>
      <div className="cal-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3><span className="mh-dot" style={{ background: type.color }}></span> {creating?'New block':'Edit block'}</h3>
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
            <input type="date" value={date} disabled={!movable} onChange={e=>setDate(e.target.value)}/>{!movable&&<small>Time is fixed. Unpin on the calendar to move it.</small>}
          </div>
          <div className="field-row">
            <div className="field">
              <label>Start</label>
              <TimeSelect value={start} disabled={!movable} onChange={setStartSafe} />
            </div>
            <div className="field">
              <label>End</label>
              <TimeSelect value={end} disabled={!movable} onChange={setEndSafe} />
            </div>
          </div>
          <div className="dur-readout">Duration: {valid ? C.fmtDur(dur) : "— end must be after start"}</div>
          <div className="field">
            <label>Notes</label>
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything that should ride along with this block…" />
          </div>
        </div>
        <div className="modal-foot">
          {creating?<button className="btn btn-ghost btn-sm" onClick={onClose}>Cancel</button>:<button className="btn btn-ghost btn-sm" disabled={!C.canStash(ev)} onClick={() => onDelete(ev.id)}>Delete</button>}
          <button className="btn btn-primary btn-sm" disabled={!valid}
            onClick={() => onSave(ev.id, { title: title.trim() || "Untitled", date, start, end, typeId, notes })}>
            {creating?'Create block':'Save changes'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/* ---------- SETTINGS (event types) ---------- */
function SettingsModal({ types, aiAuto, onAiAuto, syncState, onSyncAuthority, localSettings, onClose, onSave, onReset }) {
  const [rows, setRows] = usePState(types.map(t => ({ ...t })));
  const set = (i, k, v) => setRows(rows.map((r, j) => j === i ? { ...r, [k]: v } : r));
  const add = () => setRows([...rows, { id: window.CHRONO.uid("ty"), name: "New type", color: "#22d3ee" }]);
  const del = (i) => setRows(rows.filter((_, j) => j !== i));

  return (
    <Dialog onClose={onClose}>
      <div className="cal-modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Settings</h3>
          <button className="modal-x" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div className="settings-note">These colors drive the right-click swatches and every block on the grid. Renaming a type updates it everywhere instantly.</div>
          <div className="type-rows">
            {rows.map((r, i) => (
              <div className="type-row" key={r.id}>
                <input aria-label={"Color for "+r.name} type="color" value={r.color} onChange={(e) => set(i, "color", e.target.value)} />
                <input aria-label="Type name (required)" required type="text" value={r.name} onChange={(e) => set(i, "name", e.target.value)} />
                <button className="tr-x" aria-label={'Remove type '+(r.name||'unnamed')} onClick={() => del(i)} disabled={rows.length <= 1} title="Remove">✕</button>
              </div>
            ))}
          </div>
          <button className="settings-add" onClick={add}>+ Add type</button>

          {localSettings}
          <div className="settings-ai">
            <label className="field">Sync authority
              <select value={syncState?.authority || 'chronoblocks'} onChange={e=>onSyncAuthority(e.target.value)}>
                <option value="chronoblocks">Chronoblocks</option>
                <option value="google">Google Calendar</option>
              </select>
            </label>
            <div className="settings-note">Your preferred version when reviewing competing edits. Changing this saves your preference only; it does not sync, move, or overwrite events.</div>
            <div className="settings-note">Build {window.CHRONO_BUILD?.version||'source'} · {window.CHRONO_BUILD?.id||'unbundled'}</div>
            <div className="settings-note" role="status">{syncState?.pending.length || 0} scheduled change{syncState?.pending.length===1?'':'s'} waiting for Google sync.</div>
            {!!syncState?.pending.some(p=>['stash','delete'].includes(p.kind)) && <div className="settings-note">Pending removals are saved for review. Sending removals will be enabled with the full two-way sync workflow.</div>}
            {!!syncState?.recovery.length && <div className="settings-note">{syncState.recovery.length} imported sync operation{syncState.recovery.length===1?'':'s'} kept for recovery only. These cannot send changes to Google.</div>}
          </div>

          <div className="settings-ai">
            <div className="settings-note" style={{ marginBottom: 6 }}>AI assistant permissions</div>
            <label className="ai-toggle">
              <input type="checkbox" checked={!!aiAuto} onChange={(e) => onAiAuto && onAiAuto(e.target.checked)} />
              <span><b>Let AI auto-resolve conflicts</b> — off by default. When off, an AI can add blocks and routines
                and edit details freely, but anything that would collide with your existing blocks becomes a
                <b> pending proposal</b>: you review and approve it in the conflict resolver. When on, the AI may
                shorten the incoming block to fit a gap itself; moving or stashing neighbors and step-by-step scootches always ask you.</span>
            </label>
          </div>
        </div>
        <div className="modal-foot" style={{ justifyContent: "space-between" }}>
          <button className="settings-danger" onClick={onReset}>Reset everything to sample week</button>
          <button className="btn btn-primary btn-sm" disabled={!rows.length||rows.some(r=>!r.name.trim())} onClick={() => onSave(rows)}>Save types</button>
        </div>
      </div>
    </Dialog>
  );
}

/* bold, unmistakable action icons for the compact icon-only resolver */
const IcUp = () => <svg className="rz-ico" viewBox="0 0 24 24"><path d="M12 20 V5.5" /><path d="M5.5 12 L12 5 L18.5 12" /></svg>;
const IcDown = () => <svg className="rz-ico" viewBox="0 0 24 24"><path d="M12 4 V18.5" /><path d="M5.5 12 L12 19 L18.5 12" /></svg>;
const IcSplit = () => <svg className="rz-ico" viewBox="0 0 24 24"><path d="M12 11 V3.5" /><path d="M7.5 7 L12 2.5 L16.5 7" /><path d="M12 13 V20.5" /><path d="M7.5 17 L12 21.5 L16.5 17" /></svg>;
const IcSwap = () => <svg className="rz-ico" viewBox="0 0 24 24"><path d="M8.5 4 V20" /><path d="M4.5 8 L8.5 4 L12.5 8" /><path d="M15.5 20 V4" /><path d="M11.5 16 L15.5 20 L19.5 16" /></svg>;
const IcScissors = () => <svg className="rz-ico sciss" viewBox="0 0 24 24"><circle cx="6" cy="7" r="2.5" /><circle cx="6" cy="17" r="2.5" /><path d="M8 8.4 L20 15" /><path d="M8 15.6 L20 9" /></svg>;
const IcStash = () => <svg className="rz-ico" viewBox="0 0 24 24"><path d="M12 3 V12" /><path d="M8 8.5 L12 12.5 L16 8.5" /><path d="M4 15 V20 H20 V15" /></svg>;
function optIcon(opt) {
  if (opt.kind === "squeeze") return <IcScissors />;
  if (opt.kind === "swap") return <IcSwap />;
  if (opt.kind === "stash") return <IcStash />;
  if (opt.kind === "shove") return <IcSplit />;
  if (opt.key === "up") return <IcUp />;
  if (opt.key === "down") return <IcDown />;
  return <IcSplit />;
}
function optLabel(opt) {
  if (opt.cap) return opt.cap;
  return opt.kind === "squeeze" ? "Squeeze" : opt.kind === "swap" ? "Swap"
    : opt.kind === "stash" ? (opt.key === "clear" ? "Clear" : "Stash")
    : opt.kind === "shove" ? "Apart"
    : opt.key === "up" ? "Up" : opt.key === "down" ? "Down" : "Both";
}
/* ---------- RULES MANAGER (repeating blocks) ---------- */
function RulesModal({ rules, types, onClose, onSave }) {
  const C = window.CHRONO;
  const [rows, setRows] = usePState(rules.map(r => ({ ...r, segments: (r.segments || [{ start: r.start || 0, end: r.end || 60 }]).map(s => ({ ...s })) })));
  const set = (i, k, v) => setRows(rows.map((r, j) => j === i ? { ...r, [k]: v } : r));
  const setSeg = (i, si, k, v) => setRows(rows.map((r, j) => j === i ? { ...r, segments: r.segments.map((s, k2) => k2 === si ? { ...s, [k]: v } : s) } : r));
  const addSeg = (i) => setRows(rows.map((r, j) => j === i ? { ...r, segments: [...r.segments, { start: 540, end: 600 }] } : r));
  const delSeg = (i, si) => {if(!window.confirm('Remove this time span and its occurrence adjustments? Other spans keep their adjustments.'))return;setRows(rows.map((r,j)=>j===i?C.removeRoutineSpan(r,si):r));};
  const addRule = () => setRows([...rows, { id: C.uid("rule"), title: "New routine", typeId: types[0].id, freq: "daily", enabled: true, byday: [0,1,2,3,4], bymonthday: 1, code: "", segments: [{ start: 1080, end: 1140 }], notes: "" }]);
  const delRule = (i) => setRows(rows.filter((_, j) => j !== i));
  const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const toggleDay = (i, d) => { const r = rows[i]; const cur = r.byday || []; set(i, "byday", cur.includes(d) ? cur.filter(x => x !== d) : [...cur, d].sort()); };

  return (
    <Dialog onClose={onClose}>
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
                  <input aria-label="Routine title" className="rule-title" type="text" value={r.title} onChange={(e) => set(i, "title", e.target.value)} />
                  <select aria-label="Routine type" className="cal-time-input rule-type" value={r.typeId} onChange={(e) => set(i, "typeId", e.target.value)}>
                    {types.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                  <button className="tr-x" aria-label={'Delete routine '+r.title} onClick={() => delRule(i)} title="Delete rule">✕</button>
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
                    <label className="mono-lab">Custom rule — <code>return</code> true to show. Safe expression only; no JavaScript execution. Vars: <code>dow</code> (0=Mon), <code>dom, month</code> (0=Jan), <code>iso</code></label>
                    <textarea spellCheck="false" value={r.code} onChange={(e) => set(i, "code", e.target.value)} placeholder="return dow < 5;"></textarea>
                    {codeErr ? <div className="code-err">⚠ {codeErr}</div> : <div className="code-ok">✓ valid</div>}
                  </div>
                )}

                <div className="rule-segs">
                  <label className="mono-lab">Time spans (each day)</label>
                  {r.segments.map((s, si) => (
                    <div className="seg-row" key={si}>
                      <TimeSelect aria-label={r.title+' span '+(si+1)+' start'} value={s.start} onChange={(v) => setSeg(i, si, "start", v)} />
                      <span className="seg-dash">→</span>
                      <TimeSelect aria-label={r.title+' span '+(si+1)+' end'} value={s.end} onChange={(v) => setSeg(i, si, "end", v)} />
                      <span className="seg-dur">{s.end > s.start ? C.fmtDur(s.end - s.start) : "—"}</span>
                      {r.segments.length > 1 && <button className="tr-x sm" aria-label={'Remove '+r.title+' span '+(si+1)} onClick={() => delSeg(i, si)}>✕</button>}
                    </div>
                  ))}
                  <button className="seg-add" onClick={() => addSeg(i)}>+ add span (e.g. wrap past midnight)</button>
                </div>
                {!!((r.exceptions||[]).length+(r.futureMoves||[]).length)&&<details className="routine-adjustments"><summary>Occurrence adjustments · {(r.exceptions||[]).length} exceptions · {(r.futureMoves||[]).length} future changes</summary>
                  <p className="local-note">These override the base times above. Pins retain their exact time. Changes below take effect when you save routines.</p>
                  {(r.exceptions||[]).map((ex,k)=><div className="routine-adjustment" key={'e'+k}><span>{ex.date} · span {ex.segment+1}{ex.cancelled?' · deleted':` → ${ex.targetDate||ex.date}${ex.start!=null?' '+C.fmtTime(ex.start):''}`}{ex.pinned?' · pinned':''}</span><button className="btn" disabled={ex.pinned} onClick={()=>set(i,'exceptions',r.exceptions.filter((_,n)=>n!==k))}>Restore default</button></div>)}
                  {(r.futureMoves||[]).map((m,k)=><div className="routine-adjustment" key={'f'+k}><span>From {m.from} · span {m.segment+1} · {C.fmtTime(m.start)}–{C.fmtTime(m.end)}{m.dayOffset?` · ${m.dayOffset>0?'+':''}${m.dayOffset} day(s)`:''}</span><button className="btn" onClick={()=>{if(window.confirm('Remove this future schedule change? Later explicit changes and exceptions stay in place.'))set(i,'futureMoves',r.futureMoves.filter((_,n)=>n!==k));}}>Remove change</button></div>)}
                </details>}
              </div>
            );
          })}
          <button className="settings-add" onClick={addRule}>+ Add repeating block</button>
        </div>
        <div className="modal-foot">
          <button className="btn btn-ghost btn-sm" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary btn-sm" disabled={rows.some(r=>!r.title.trim()||r.segments.some(s=>s.end<=s.start))} onClick={() => onSave(rows)}>Save routines</button>
        </div>
      </div>
    </Dialog>
  );
}

/* ---------- TOASTS ---------- */
function Toasts({ toasts }) {
  return (
    <div className="cal-toasts" role="status" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} className="cal-toast"><span className="tk">✓</span>{t.msg}</div>
      ))}
    </div>
  );
}

Object.assign(window, { Tray, TrayEditModal, ContextMenu, EditModal, SettingsModal, RulesModal, Toasts, TimeSelect });
