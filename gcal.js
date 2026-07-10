/* ============================================================
   Chronoblocks ⇄ Google Calendar bridge.

   This file is the integration seam for two-way sync. It has two
   halves:

   1) MAPPING (this commit) — pure, testable functions that convert a
      Google Calendar API event <-> a Chronoblocks block. No network,
      no auth, no DOM. Everything the rest of the sync builds on.

   2) AUTH + SYNC (next commit, once an OAuth client ID exists) —
      Google Identity Services token flow + fetch() to the Calendar
      v3 REST API (events.list / insert / patch / delete), sync tokens
      for incremental pulls, and write-back routed through the resolver
      so every change is previewed + approved before it hits Google.

   Chronoblocks models a block as { date: "YYYY-MM-DD", start/end:
   minutes-into-the-local-day }. Google models start/end as RFC3339
   datetimes (timed) or bare dates (all-day). The mapping reconciles
   the two and, for write-back, carries the Google identity fields
   (gid / calendarId / etag) on the block so a later edit patches the
   right event without clobbering fields Chronoblocks doesn't model.
   ============================================================ */
(function () {
  const C = window.CHRONO;
  const DAY_MIN = 1440;
  const localTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return undefined; } };
  const p2 = n => String(n).padStart(2, "0");

  /* minutes-into-the-day for a Date, in the browser's local zone */
  const minsOf = d => d.getHours() * 60 + d.getMinutes();

  /* Build an RFC3339 local datetime ("2026-06-15T09:00:00-07:00") from a
     Chronoblocks date + minute offset. Built from WALL-CLOCK components — a
     9:00 AM block is 9:00 AM even on a DST-transition day (adding elapsed ms
     would shift it an hour). 1440 rolls to next-day 00:00 via day arithmetic. */
  function localRFC3339(dateIso, minutes) {
    const [y, mo, da] = dateIso.split("-").map(Number);
    const dayAdd = Math.floor(minutes / 1440), m = minutes % 1440;
    const d = new Date(y, mo - 1, da + dayAdd, Math.floor(m / 60), m % 60, 0);
    const off = -d.getTimezoneOffset(), sign = off >= 0 ? "+" : "-", oa = Math.abs(off);
    return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate())
      + "T" + p2(d.getHours()) + ":" + p2(d.getMinutes()) + ":00"
      + sign + p2(Math.floor(oa / 60)) + ":" + p2(oa % 60);
  }

  /* Google event -> Chronoblocks block, or a {skip} note for shapes the board
     can't yet render (all-day, multi-day / cross-midnight, cancelled). Nothing
     is silently dropped — skips are surfaced so the UI can show/park them. */
  function mapToBlock(ev, opts) {
    opts = opts || {};
    const title = ev.summary || "(no title)";
    if (ev.status === "cancelled") return { skip: "cancelled", id: ev.id, title };
    const st = ev.start || {}, en = ev.end || {};
    if (!st.dateTime || !en.dateTime) return { skip: "all-day", id: ev.id, title, start: st.date, end: en.date };
    const s = new Date(st.dateTime), e = new Date(en.dateTime);
    if (isNaN(s) || isNaN(e)) return { skip: "unparseable", id: ev.id, title };
    const date = C ? C.isoOf(s) : (s.getFullYear() + "-" + p2(s.getMonth() + 1) + "-" + p2(s.getDate()));
    let startMin = minsOf(s), endMin = minsOf(e);
    // same calendar day? (compare local Y-M-D of start vs end)
    const sameDay = s.getFullYear() === e.getFullYear() && s.getMonth() === e.getMonth() && s.getDate() === e.getDate();
    if (!sameDay) {
      // ends the next midnight is fine as an end-of-day block; anything longer is
      // multi-day. Compare CALENDAR dates (not elapsed ms — DST days aren't 24h).
      const nextDay = new Date(s.getFullYear(), s.getMonth(), s.getDate() + 1);
      const endsAtMidnight = endMin === 0 &&
        e.getFullYear() === nextDay.getFullYear() && e.getMonth() === nextDay.getMonth() && e.getDate() === nextDay.getDate();
      if (endsAtMidnight) endMin = DAY_MIN;
      else return { skip: "multi-day", id: ev.id, title, start: st.dateTime, end: en.dateTime };
    }
    if (endMin <= startMin) endMin = Math.min(DAY_MIN, startMin + (C ? C.MIN_DUR : 15));
    /* a MEETING = other humans are involved (attendees besides you, or someone
       else's event you were invited to). Meetings become resolver WALLS — no
       side-effect rescheduling; only a deliberate direct drag can move them.
       Your own solo events stay fully scootchable (the Sync click is the gate
       before anything reaches Google). */
    const meeting = (Array.isArray(ev.attendees) && ev.attendees.some(a => a && !a.self)) ||
      (ev.organizer && ev.organizer.self === false);
    return {
      block: {
        id: ev.id, date, start: startMin, end: endMin,
        title, typeId: opts.typeId || null, notes: ev.description || "",
        gid: ev.id, gcalId: opts.calendarId || "primary", etag: ev.etag, tz: st.timeZone || localTz(),
        meeting: !!meeting
      }
    };
  }

  /* Chronoblocks block -> Google event body for insert/patch. Only the fields
     Chronoblocks owns are set; a patch leaves everything else on the event
     (attendees, reminders, colour, …) untouched. */
  function mapToGoogle(block) {
    const tz = block.tz || localTz();
    return {
      summary: block.title || "(no title)",
      description: block.notes || "",
      start: { dateTime: localRFC3339(block.date, block.start), timeZone: tz },
      end: { dateTime: localRFC3339(block.date, block.end), timeZone: tz }
    };
  }

  /* ---- AUTH (Google Identity Services token flow) + READ ---- */
  const DEFAULT_CLIENT_ID = "511353725934-ffpj551sb0bq4cb4i3mbngijck5m4cdd.apps.googleusercontent.com";
  const SCOPE = "https://www.googleapis.com/auth/calendar.events";  // read + write of events
  const TKEY = "gcal-token-v1";
  let CLIENT_ID = DEFAULT_CLIENT_ID, tokenClient = null, accessToken = null, tokenExp = 0, pending = [];

  function init(clientId) { if (clientId) CLIENT_ID = clientId; }
  function ready() { return !!(window.google && window.google.accounts && window.google.accounts.oauth2); }
  function connected() { return !!accessToken && Date.now() < tokenExp; }
  function saveTok() { try { localStorage.setItem(TKEY, JSON.stringify({ t: accessToken, e: tokenExp })); } catch (e) {} }
  function restoreTok() { try { const s = JSON.parse(localStorage.getItem(TKEY) || "null"); if (s && s.t && Date.now() < s.e) { accessToken = s.t; tokenExp = s.e; } } catch (e) {} }
  restoreTok();                              // reuse a still-valid token across reloads → no re-auth within the hour

  /* run cb once the GIS library has loaded (its <script> is async) */
  function whenReady(cb, tries) {
    tries = tries == null ? 30 : tries;
    if (ready()) return cb();
    if (tries <= 0) return;
    setTimeout(() => whenReady(cb, tries - 1), 200);   // up to ~6s
  }

  /* Get an access token. interactive=false requests SILENTLY (no popup) — reuses
     a prior consent + the live Google session, so reloads don't re-prompt.
     interactive=true forces the consent popup (first connect / re-grant). Must be
     triggered from a user gesture when interactive. */
  function connect(opts) {
    opts = opts || {};
    if (connected() && !opts.force) return Promise.resolve(accessToken);
    return new Promise((resolve, reject) => {
      if (!ready()) return reject(new Error("Google auth library hasn't loaded yet — retry in a moment"));
      if (!CLIENT_ID) return reject(new Error("No OAuth client ID set"));
      if (!tokenClient) {
        tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: CLIENT_ID, scope: SCOPE,
          /* pending is a QUEUE: overlapping connect() calls (e.g. the silent
             on-load re-grant racing a Connect click) all settle from whichever
             token response lands — no orphaned promise can hang the UI */
          callback: (resp) => {
            const ps = pending; pending = [];
            if (resp && resp.error) { ps.forEach(p => p.reject(new Error(resp.error_description || resp.error))); return; }
            accessToken = resp.access_token;
            tokenExp = Date.now() + ((resp.expires_in || 3600) * 1000) - 60000;
            saveTok();
            ps.forEach(p => p.resolve(accessToken));
          },
          error_callback: (err) => { const ps = pending; pending = []; ps.forEach(p => p.reject(new Error((err && err.type) || "auth cancelled"))); },
        });
      }
      pending.push({ resolve, reject });
      if (pending.length === 1) tokenClient.requestAccessToken({ prompt: opts.interactive ? "consent" : "" });
      else if (opts.interactive) tokenClient.requestAccessToken({ prompt: "consent" });   // a click outranks an in-flight silent attempt
    });
  }
  function disconnect() { accessToken = null; tokenExp = 0; try { localStorage.removeItem(TKEY); } catch (e) {} }

  async function api(path, opts) {
    if (!connected()) throw new Error("Not connected to Google");
    const res = await fetch("https://www.googleapis.com/calendar/v3" + path, Object.assign({}, opts, {
      headers: Object.assign({ Authorization: "Bearer " + accessToken, "Content-Type": "application/json" }, opts && opts.headers)
    }));
    if (res.status === 401) { disconnect(); throw new Error("Google session expired — reconnect"); }
    if (!res.ok) throw new Error("Google API " + res.status + ": " + (await res.text()).slice(0, 300));
    return res.status === 204 ? null : res.json();
  }

  /* Pull every timed event in [timeMinIso, timeMaxIso) from a calendar, mapped
     to blocks. Recurring events arrive pre-expanded (singleEvents). Returns the
     mappable blocks plus the {skip} notes for shapes we don't render yet. */
  async function listRange(timeMinIso, timeMaxIso, calendarId) {
    calendarId = calendarId || "primary";
    const blocks = [], skipped = [];
    let pageToken = null;
    do {
      const params = new URLSearchParams({
        singleEvents: "true", orderBy: "startTime", maxResults: "250",
        timeMin: timeMinIso, timeMax: timeMaxIso
      });
      if (pageToken) params.set("pageToken", pageToken);
      const data = await api("/calendars/" + encodeURIComponent(calendarId) + "/events?" + params.toString());
      for (const ev of (data.items || [])) {
        const m = mapToBlock(ev, { calendarId });
        if (m.block) blocks.push(m.block); else skipped.push(m);
      }
      pageToken = data.nextPageToken;
    } while (pageToken);
    return { blocks, skipped };
  }

  /* Push a block's timing/title/notes to its Google event. If-Match on the etag
     so a concurrent change on Google fails loudly (412) instead of being
     clobbered — the app then tells the user to refresh. PATCH only touches the
     fields we send; attendees/reminders/colour/etc. stay intact. */
  async function patchEvent(block) {
    if (!block.gid) throw new Error("event has no Google id");
    return api("/calendars/" + encodeURIComponent(block.gcalId || "primary") + "/events/" + encodeURIComponent(block.gid), {
      method: "PATCH",
      headers: block.etag ? { "If-Match": block.etag } : {},
      body: JSON.stringify(mapToGoogle(block))
    });
  }
  /* create a brand-new Google event from a local block — the returned object
     carries the id/etag the caller must adopt as gid/etag/gBase */
  async function insertEvent(block, calendarId) {
    return api("/calendars/" + encodeURIComponent(calendarId || block.gcalId || "primary") + "/events", {
      method: "POST", body: JSON.stringify(mapToGoogle(block))
    });
  }
  async function deleteEvent(block) {
    if (!block.gid) throw new Error("event has no Google id");
    return api("/calendars/" + encodeURIComponent(block.gcalId || "primary") + "/events/" + encodeURIComponent(block.gid), { method: "DELETE" });
  }

  window.GCAL = { mapToBlock, mapToGoogle, localRFC3339, localTz, init, ready, whenReady, connect, connected, disconnect, listRange, patchEvent, insertEvent, deleteEvent, SCOPE };
})();
