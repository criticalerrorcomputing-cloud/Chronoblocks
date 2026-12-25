/* Shared event identity and a durable, coalesced Google change queue.
   This module is pure: it never saves, performs network requests, or sees previews. */
(function () {
  const C = window.CHRONO;
  const copy = value => JSON.parse(JSON.stringify(value));
  const syncFields = ['date', 'start', 'end', 'title', 'notes'];
  const same = (a, b) => syncFields.every(k => (a?.[k] ?? '') === (b?.[k] ?? ''));
  const syncSnapshot = e => ({date:e.date,start:e.start,end:e.end,title:e.title,notes:e.notes||''});
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const googleCalendarKey = id => 'google:' + encodeURIComponent(id || 'primary');
  function normalizeEvent(e) {
    return { ...e, calendarId: e.gcal || e.gid ? googleCalendarKey(e.gcalId) : (e.calendarId || 'chronoblocks'), tz: e.tz || localZone };
  }
  // IDs are scoped to a provider AND calendar, not just the remote event ID.
  function remoteKey(e) {
    const id = e.gid || e.gInsertId;
    return id ? JSON.stringify(['google', e.gcalId || 'primary', id, e.readOnly ? e.date : null]) : null;
  }
  function eventCapabilities(e, direct = false) {
    const move = !!e && !e.pinned && !e.recurring && !e.readOnly && (direct || !e.locked);
    return { move, stash: move && !e.gcal && !e.gInsertId && !e.recovery, editDetails: !!e && !e.readOnly };
  }
  const emptySyncState = () => ({ authority: 'chronoblocks', pending: [], recovery: [] });
  function operation(kind, e, previous) {
    return {
      id: previous?.id || 'change:' + e.id,
      eventId: e.id, kind, event: copy(normalizeEvent(e)),
      status: e.gRemote || (kind !== 'create' && (!e.etag || e.readOnly)) ? 'review' : 'pending'
    };
  }
  function reconcilePending(sync, events, previousEvents = [], options = {}) {
    sync = sync || emptySyncState();
    const old = new Map((sync.pending || []).map(p => [p.eventId, p]));
    const current = new Map(events.map(e => [e.id, e]));
    const pending = new Map();
    // Tombstones stay until explicitly acknowledged, or Undo restores the event.
    for (const p of old.values()) {
      if (['delete', 'stash'].includes(p.kind) && !current.has(p.eventId)) pending.set(p.eventId, copy(p));
    }
    if (options.origin !== 'remote') {
      const stash = new Set(options.stashIds || []);
      for (const e of previousEvents) {
        if (!current.has(e.id) && !e.recovery && (e.gcal || e.gInsertId)) {
          pending.set(e.id, operation(stash.has(e.id) ? 'stash' : 'delete', e, old.get(e.id)));
        }
      }
    }
    for (const e of events) {
      if (e.recovery || e.readOnly || e.recurring || e.sample) continue;
      if (!e.gcal) pending.set(e.id, operation('create', e, old.get(e.id)));
      else if (e.gBase && !same(e, e.gBase)) pending.set(e.id, operation('update', e, old.get(e.id)));
    }
    return { authority: sync.authority || 'chronoblocks', pending: [...pending.values()], recovery: copy(sync.recovery || []) };
  }
  // A late/partial response may acknowledge only the exact version it sent.
  function acknowledgePending(sync, sent) {
    return { ...sync, pending: sync.pending.filter(p => !(p.id === sent.id && p.kind === sent.kind && JSON.stringify(p.event) === JSON.stringify(sent.event))) };
  }
  function validateSyncState(raw, validateEvent) {
    if (raw == null) return emptySyncState();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !['chronoblocks', 'google'].includes(raw.authority)) throw Error('Invalid sync authority');
    function rows(value, label) {
      if (!Array.isArray(value) || value.length > 50000) throw Error('Invalid ' + label + ' queue');
      const ids = new Set();
      return value.map(p => {
        if (!p || !['create', 'update', 'stash', 'delete'].includes(p.kind) || !['pending', 'review'].includes(p.status)) throw Error('Invalid pending operation');
        const e = validateEvent(p.event);
        if (p.eventId !== e.id || p.id !== 'change:' + e.id || ids.has(e.id)) throw Error('Duplicate or invalid pending event identity');
        if (['stash', 'delete'].includes(p.kind) && !remoteKey(e)) throw Error('Pending removal has no linked calendar event');
        ids.add(e.id);
        return { id: p.id, eventId: e.id, kind: p.kind, status: p.status, event: e };
      });
    }
    return { authority: raw.authority, pending: rows(raw.pending || [], 'pending'), recovery: rows(raw.recovery || [], 'recovery') };
  }
  Object.assign(C, { normalizeEvent, remoteKey, googleCalendarKey, eventCapabilities, syncSnapshot, sameSyncedEvent:same, emptySyncState, reconcilePending, acknowledgePending, validateSyncState });
})();
