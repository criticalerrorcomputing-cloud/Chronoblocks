/* Google Calendar mapping, session-scoped OAuth, conditional updates and
   idempotent inserts. Local edits never write remotely until explicit Sync. */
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
    // Date normalizes missing daylight-saving times (02:30 -> 03:30).
    // Reject that conversion rather than silently exporting different geometry.
    const expectedDay = new Date(y, mo - 1, da + dayAdd, 12);
    if (d.getFullYear() !== expectedDay.getFullYear() || d.getMonth() !== expectedDay.getMonth() ||
        d.getDate() !== expectedDay.getDate() || d.getHours() !== Math.floor(m / 60) || d.getMinutes() !== m % 60)
      throw new Error('This local clock time does not exist because of a daylight-saving change. Choose another time before syncing.');
    // The repeated fall-back hour has two possible instants. Until the editor
    // can select an occurrence, never silently select the earlier one on sync.
    const tomorrow = new Date(d); tomorrow.setDate(tomorrow.getDate() + 1);
    const repeatedMinutes = tomorrow.getTimezoneOffset() - d.getTimezoneOffset();
    if (repeatedMinutes > 0) {
      const later = new Date(+d + repeatedMinutes * 60000);
      if (later.getFullYear() === d.getFullYear() && later.getMonth() === d.getMonth() &&
          later.getDate() === d.getDate() && later.getHours() === d.getHours() && later.getMinutes() === d.getMinutes())
        throw new Error('This local clock time occurs twice during a daylight-saving change. Choose an unambiguous time before syncing.');
    }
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
        meeting: !!meeting,
        ...(ev.recurringEventId ? {recurrence:{seriesId:ev.recurringEventId,...(ev.originalStartTime?.date ? {originalDate:ev.originalStartTime.date} : {}),...(ev.originalStartTime?.dateTime ? {originalDateTime:ev.originalStartTime.dateTime} : {})}} : {})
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
  let CLIENT_ID = DEFAULT_CLIENT_ID, tokenClient = null, accessToken = null, tokenExp = 0, pending = [], authGeneration=0;

  function init(clientId) { if (clientId) CLIENT_ID = clientId; }
  function ready() { return !!(window.google && window.google.accounts && window.google.accounts.oauth2); }
  function connected() { return !!accessToken && Date.now() < tokenExp; }
  function saveTok() { try { sessionStorage.setItem(TKEY, JSON.stringify({ t: accessToken, e: tokenExp })); } catch (e) {} }
  function restoreTok() { try { localStorage.removeItem(TKEY);const s = JSON.parse(sessionStorage.getItem(TKEY) || "null"); if (s && s.t && Date.now() < s.e) { accessToken = s.t; tokenExp = s.e; } } catch (e) {} }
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
        const generation=authGeneration;
        tokenClient = window.google.accounts.oauth2.initTokenClient({
          client_id: CLIENT_ID, scope: SCOPE,
          /* pending is a QUEUE: overlapping connect() calls (e.g. the silent
             on-load re-grant racing a Connect click) all settle from whichever
             token response lands — no orphaned promise can hang the UI */
          callback: (resp) => {
            if(generation!==authGeneration)return;
            const ps = pending; pending = [];
            if(!ps.length)return; // A disconnected or cancelled request cannot reconnect the board.
            if (resp && resp.error) { ps.forEach(p => p.reject(new Error(resp.error_description || resp.error))); return; }
            accessToken = resp.access_token;
            tokenExp = Date.now() + ((resp.expires_in || 3600) * 1000) - 60000;
            saveTok();
            ps.forEach(p => p.resolve(accessToken));
          },
          error_callback: (err) => {if(generation!==authGeneration)return; const ps = pending; pending = []; ps.forEach(p => p.reject(new Error((err && err.type) || "auth cancelled"))); },
        });
      }
      pending.push({ resolve, reject });
      if (pending.length === 1) tokenClient.requestAccessToken({ prompt: opts.interactive ? "consent" : "" });
      else if (opts.interactive) tokenClient.requestAccessToken({ prompt: "consent" });   // a click outranks an in-flight silent attempt
    });
  }
  function disconnect() { authGeneration++;tokenClient=null;accessToken = null; tokenExp = 0;const ps=pending;pending=[];ps.forEach(p=>p.reject(new Error('Connection cancelled')));try { sessionStorage.removeItem(TKEY);localStorage.removeItem(TKEY); } catch (e) {} }

  async function api(path, opts) {
    if (!connected()) throw new Error("Not connected to Google");
    const res = await fetch("https://www.googleapis.com/calendar/v3" + path, Object.assign({}, opts, {
      headers: Object.assign({ Authorization: "Bearer " + accessToken, "Content-Type": "application/json" }, opts && opts.headers)
    }));
    if (res.status === 401) { disconnect(); throw new Error("Google session expired — reconnect"); }
    // Remote response bodies can contain reflected event data or credentials.
    // Keep user-visible failures useful without echoing those bodies into UI/logs.
    if (!res.ok) {const err=new Error('Google API '+res.status+(res.status===412?': Event changed remotely; refresh and review.':res.status===403?': Permission denied; review calendar access.':': Request failed; changes remain pending.'));err.status=res.status;throw err;}
    return res.status === 204 ? null : res.json();
  }

  /* Pull every timed event in [timeMinIso, timeMaxIso) from a calendar, mapped
     to blocks. Recurring events arrive pre-expanded (singleEvents). Returns the
     mappable blocks plus the {skip} notes for shapes we don't render yet. */
  async function listRange(timeMinIso, timeMaxIso, calendarId) {
    calendarId = calendarId || "primary";
    const blocks = [], skipped = [];
    let pageToken = null;const seenTokens=new Set(),seenIds=new Set();let pages=0;
    do {
      const params = new URLSearchParams({
        singleEvents: "true", orderBy: "startTime", maxResults: "250",
        timeMin: timeMinIso, timeMax: timeMaxIso
      });
      if (pageToken) params.set("pageToken", pageToken);
      const data = await api("/calendars/" + encodeURIComponent(calendarId) + "/events?" + params.toString());
      const items=data?.items===undefined&&data?.kind==='calendar#events'?[]:data?.items;
      if(!data||typeof data!=='object'||!Array.isArray(items)||++pages>1000)throw new Error('Invalid or incomplete Google response; the local calendar was not replaced.');
      for (const ev of items) {
        if(!ev||typeof ev.id!=='string'||!ev.id||ev.id.length>1000||seenIds.has(ev.id)||seenIds.size>=50000)throw new Error('Invalid or duplicate Google event; refresh again before merging.');
        seenIds.add(ev.id);
        const mapped=mapToBlocks(ev,{calendarId,from:timeMinIso,to:timeMaxIso});
        if(mapped.skip)throw new Error('Invalid Google event timing; refresh again before merging.');
        blocks.push(...mapped.blocks);if(mapped.skip)skipped.push(mapped);
      }
      pageToken = data.nextPageToken;
      if(pageToken!=null&&(typeof pageToken!=='string'||!pageToken||seenTokens.has(pageToken)))throw new Error('Invalid Google pagination; the local calendar was not replaced.');
      if(pageToken)seenTokens.add(pageToken);
    } while (pageToken);
    return { blocks, skipped };
  }

  /* Push a block's timing/title/notes to its Google event. If-Match on the etag
     so a concurrent change on Google fails loudly (412) instead of being
     clobbered — the app then tells the user to refresh. PATCH only touches the
     fields we send; attendees/reminders/colour/etc. stay intact. */
  async function patchEvent(block) {
    if(block.readOnly||block.recovery||!block.etag)throw new Error('Refresh and review this event before syncing');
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
    if(block.recovery||block.readOnly)throw new Error('Review the recovered copy before syncing');
    const id=block.gInsertId;
    if(!/^[a-v0-9]{5,1024}$/.test(id||''))throw new Error('Save a stable Google insertion ID before syncing');
    const path="/calendars/"+encodeURIComponent(calendarId||block.gcalId||'primary')+'/events';
    try{return await api(path,{method:'POST',body:JSON.stringify({...mapToGoogle(block),id,extendedProperties:{private:{chronoblocksId:block.id}}})});}
    catch(e){
      if(e.status!==409)throw e;
      const existing=await api(path+'/'+encodeURIComponent(id));
      if(existing.id!==id||existing.extendedProperties?.private?.chronoblocksId!==block.id)throw new Error('Google ID conflict — no event was overwritten');
      return {...existing,recoveredInsert:true};
    }
  }
  async function deleteEvent(block) {
    if (!block.gid) throw new Error("event has no Google id");
    if(block.readOnly||block.recovery||!block.etag)throw new Error('Refresh and review this event before deleting');
    return api("/calendars/" + encodeURIComponent(block.gcalId || "primary") + "/events/" + encodeURIComponent(block.gid), { method: "DELETE",headers:{'If-Match':block.etag} });
  }

  function mapToBlocks(ev,opts={}) {
    if(ev.status==='cancelled'||ev.transparency==='transparent')return {blocks:[]};
    const mapped=mapToBlock(ev,opts);
    if(mapped.block)return {blocks:[mapped.block]};
    if(!['all-day','multi-day'].includes(mapped.skip))return {blocks:[],skip:mapped.skip};
    const allDay=!!ev.start?.date;
    const start=allDay?C.dateFromIso(ev.start.date):new Date(ev.start.dateTime),end=allDay?C.dateFromIso(ev.end.date):new Date(ev.end.dateTime);
    if(!Number.isFinite(+start)||!Number.isFinite(+end)||end<=start)return {blocks:[],skip:'Invalid Google span'};
    const from=opts.from?new Date(opts.from):start,to=opts.to?new Date(opts.to):end;
    const cursor=new Date(Math.max(+start,+from));cursor.setHours(0,0,0,0);const blocks=[];
    for(let count=0;cursor<end&&cursor<to&&count<3700;count++){
      const next=new Date(cursor);next.setDate(next.getDate()+1);
      const date=C.isoOf(cursor),s=cursor<=start&&start<next?minsOf(start):0,e=end>=next?1440:minsOf(end);
      if(e>s&&next>from)blocks.push({id:ev.id+'@'+date,date,start:s,end:e,title:ev.summary||'(no title)',notes:ev.description||'',typeId:opts.typeId||null,gid:ev.id,gcalId:opts.calendarId||'primary',etag:ev.etag,readOnly:true,locked:true,meeting:true,gcal:true});
      cursor.setDate(cursor.getDate()+1);
    }
    return {blocks};
  }
  window.GCAL = { mapToBlock, mapToBlocks, mapToGoogle, localRFC3339, localTz, init, ready, whenReady, connect, connected, disconnect, listRange, patchEvent, insertEvent, deleteEvent, SCOPE };
})();
