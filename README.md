# Chronoblocks

A local-first time-blocking calendar with week, month, year, and miniature month views.

## Run locally

Requires Python 3. From this folder:

```sh
python serve.py
```

Open [Chronoblocks](http://127.0.0.1:8753/Calendar.html). Keep using the same address: `localhost` and `127.0.0.1` have separate browser storage.

The included `app.js` contains React and the compiled application. No Node installation or internet connection is required to run the core calendar. Google integration and optional web fonts require internet; fallback fonts work offline. This is a local server application, not a double-clickable standalone HTML file.

## Save, reopen, and recovery

- Confirmed edits save in this browser. **Backup** downloads a versioned JSON file. **Open** validates the file before replacing the board. Undo restores the original events, tray, settings, sync authority and week. Reconnect Google explicitly after replacing a board.
- Sample calendar events stay local, including edited, copied and stashed samples. **Clear samples** keeps pinned examples. Older calendars get this protection when the complete original sample week still matches. Review partial or modified older examples before authorizing Google creates.
- Backups include calendar pins, tray templates, categories, routines, and Google-linked content—including unsynced edits—in a recovery section.
- Google copies opened from a file are deliberately **not automatically publishable**. Review each recovered copy before choosing **Keep as local**. Syncing it afterward can create a second Google event if the original still exists.
- Browser autosave errors and conflicting writes from another tab are shown in a banner. Download a backup before choosing which tab's version to keep. Corrupt stored data is not silently overwritten.

## Creating a block

Double-click an empty time on desktop or tap one on a phone. **+** in the time gutter and **N** also open a new block. Choose the date, time and type, then select **Create block**. Conflicts go through the same resolver as a drag. Cancel leaves the board unchanged. On a wide screen, **?** shows the shortcuts.

## Pins and the resolver

The small **pin at the bottom-right of a calendar block** fixes its date, start, and end. Pinned blocks cannot be dragged, resized, scootched, swapped, squeezed, stashed, or deleted until unpinned. Titles and notes remain editable. A pin is different from the tray's reusable-template lock. Local recurring blocks can be moved directly through an occurrence-choice dialog, but remain fixed boundaries for indirect scootches. Pinning an occurrence records its exact geometry independently of the base routine times.

The resolver uses one pure planner for its offers, previews, cascade decisions, and final validation. Hover or focus an icon to see all affected blocks in their prospective positions. Nothing is committed until all required choices are confirmed. Escape or clicking outside cancels. Previewing does not pan the calendar.

Available choices depend on the actual free space and fixed blocks: apart/up/down, shorten, swap, and clear to tray. The resolver keeps the consequences visible around the placement being resolved; it does not offer automatic relocation to unrelated gaps. **Precision** adds a split point, per-neighbor protection, and selective stashing. Conflicting group moves have their own options and preserve group spacing. Later tier cards stay alongside earlier ones; narrow windows stack them in a scrollable dock. Click a tier heading to revisit it.

Recurring changes and multi-placement requests use a **staged queue**. Resolve each interacting space, revisit the previous choice, then **Apply all**. Until then, no confirmed calendar/tray data, board history, or pending sync operations change. Cancel discards the preview; one Undo restores the entire applied sequence. A workspace edit during review invalidates the queue instead of overwriting newer work. **Review spaces** explicitly starts a queue for overlapping editable blocks already in the visible dates; all-fixed overlaps require editing/unpinning their source.

Local automation can propose a sequence with `window.ChronoAI.queueMoves([{id, date, start, end}, ...])`. These are existing native/Google-instance blocks with explicit destinations, not free-form scheduling instructions. Recurring occurrences use their scope dialog. The queue never auto-commits, even with AI auto-resolution enabled.

## Recurring moves

Drag or edit a local routine occurrence to choose **Move only this block** or **Move this + all future blocks**. Future changes affect the selected time span, not other spans of the routine. Earlier occurrences and later explicit exceptions remain intact. A single occurrence can also be deleted without deleting its routine or creating a tray copy.

The default conflict-review horizon is 90 days; Settings offers 30–365 days. Later dates containing stored events or explicit exceptions are also checked. This is not a proof that an infinite series will never conflict. Opening a later date reveals any remaining overlap for manual review. Google recurring-series publishing still requires the full external sync workflow.

**Routines → Occurrence adjustments** lists exceptions and future schedule changes. Restore an unpinned exception to its default or remove a future change, then save the routine. Deleting a time span removes its own adjustments and preserves/reindexes the others.

## Search, mobile, and local preferences

- **Search** matches titles and notes across events, recurring occurrences, and the tray. Filter by dates (up to one year), calendar, type, and location. Use Previous and Next to browse results in groups of 30. Selecting a result opens its day or reveals its tray section.
- **Settings → Visible calendars** hides calendars without deleting anything or freeing their occupied times. Resolver previews reveal affected hidden blocks.
- On a phone, choose **Day**, **3 days** or **Week**. Swipe between days or use **Today** to bring the current day back into view. **Blocks** opens the tray. Tap a block to select, then drag; use **Edit** for exact date/time changes. **Select multiple** and arrow controls preserve group offsets. The tray opens as a drawer with an **Edit / place selected** button.
- Touch resolver icons preview first. Use **Apply** to choose the preview. Mobile tier buttons let you revisit steps while all tier cards remain in the scrollable dock.
- Desktop tray cards show duration and title side by side. Hover or keyboard-focus a card to see a semitransparent, calendar-sized block just left of the tray. It never places anything or scrolls the calendar; long previews stay at true scale and indicate continuation below the visible area. Pickup, scrolling, Escape, and leaving the card dismiss the preview.
- Existing workspaces skip onboarding. New workspaces offer a tutorial, then an independently optional setup/import step. Both can be reopened in Settings.

## Offline and reminders

After one successful online load, Settings reports when the offline app shell is ready. You can then reopen the same address even if the local server or network is unavailable. The browser may evict offline storage, so continue downloading backups. React and app code are bundled; Google connections and optional fonts are not cached. Offline updates do not force-reload an open workspace.

**Settings → Reminders** supports 0–120 minutes before a block, in-app reminders, and optional system notifications with your permission. Google reminders are opt-in to avoid duplicates. Reminders require the app to remain open; suspended tabs, sleeping devices, and closed browsers are not reliable delivery targets. System notifications depend on browser/platform support. No background push service has been connected.

**Settings → Finish session** offers Sync now (when connected and available), leave without syncing, or keep working. Confirmed local work remains saved if you leave unsynced. A browser tab-close warning is also installed when work is pending, but browsers only allow generic wording and may omit it on mobile. Unconfirmed resolver queues are previews and are not restored after closing.

## Keyboard access

- Calendar block: **Enter** edits, **Space** selects, **P** toggles its pin, **arrow keys** move by a day or 15 minutes through the same resolver.
- Tray card: **Enter** opens editing and a date/time placement form; **Space** shows availability.
- Resolver: tab through options to preview; Enter chooses; Escape cancels.
- Dialogs contain keyboard focus and restore it on close. Ctrl/Cmd+C/V, Delete, and Undo/Redo remain available outside dialogs/resolution.

## Routine expressions

Custom routines use a restricted date-expression grammar, not executable JavaScript. Variables: `dow` (0=Monday), `dom`, `month` (0=January), and `iso`. Comparisons, arithmetic, parentheses, `&&`, `||`, and `!` are supported; `return` and a trailing semicolon are optional.

```js
dow < 5 && dom <= 21
month === 11 && dom === 25
iso === "2026-12-31"
```

Older unsupported JavaScript expressions are preserved but inactive and flagged in Routines. AI routine checks include existing routines, every stored event date, and an eight-year recurrence window. Custom predicates always require human approval because a finite scan cannot prove all future dates safe. Routine overlaps accepted manually are intentional existing conflicts; unrelated resolver operations will not silently repair them.

## Google safeguards

Sync is explicit. Remote conflicts retain local/base/remote versions until reviewed. Conditional updates use etags; stable insert IDs and a durable identity registry prevent retries or Undo from creating duplicate logical events. In-flight responses are invalidated when opening/resetting/disconnecting a board. All-day and multi-day spans occupy their dates as read-only boundaries. Tokens use tab-scoped session storage, not persistent local storage.

An uncertain insertion is protected from stashing/deletion until reconciled: Google may already have created it. Reconnect/refresh or retry Sync to reconcile it. Automated tests use stubs only—no live Google account is modified by the test suite.

## Development and tests

Requires Node 20+ and Python 3:

```sh
npm ci
npm run check
npm run test:browser
```

Local browser tests use installed Google Chrome headlessly in disposable profiles. CI installs Playwright Chromium. Tests never reuse your normal Chrome profile or its calendar storage, and they never take desktop input focus.

For the complete isolated check, run `npm run test:isolated`. It runs 103 Node tests and 59 Chrome scenarios. Browser tests build into `.test-site/`, start their own loopback-only server on port **8754**, and stop it afterward. They refuse to reuse an occupied port, block external page requests, and use only synthetic calendars. The everyday server on 8753 and root `app.js`/`sw.js` are not rebuilt by this command. Results go into `test-results/<browser>/`. Firefox and WebKit each run 13 portable scenarios. `LOCAL-RELEASE.md` records the earlier release and its coverage.

After editing source, run `npm run build`; include the regenerated `app.js` and `sw.js` along with the source when you choose to commit. The worker version is derived from the app-shell content. Python-only users can run the latest application without a build step. The development server disables HTTP caching; the service worker keeps a separate offline fallback.

| File | Responsibility |
|---|---|
| `cal-core.js` | Date/time helpers, occupied gaps, seed data |
| `cal-model.js` | Shared event metadata/capabilities and durable pending sync changes |
| `cal-engine.js` | Pure plans, pins/capabilities, cascade decisions and validation |
| `cal-state.js` | Schemas, safe expressions, storage and portable backups |
| `cal-local.js` | Recurrence adjustments, search, reminders, local transaction helpers |
| `cal-sync.js`, `gcal.js` | Three-way Google reconciliation, mapping, OAuth and network operations |
| `cal-app.jsx` | State transactions, drag lifecycle, history and integrations |
| `cal-grid.jsx`, `cal-month.jsx` | Calendar views and real-block previews |
| `cal-panels.jsx`, `cal-ui.jsx` | Tray/editing controls, accessible dialogs and tier dock |
| `cal-features.jsx` | Search, local settings, onboarding, recurrence and exit dialogs |
| `sw-template.js`, `sw.js`, `manifest.webmanifest` | Versioned public app-shell cache and install metadata |
| `tests/` | Pure, app-state, integration-stub, and isolated browser regressions |

See `REPAIR-NOTES.md` for the audit-to-repair mapping and verification limits.

## Beta additions in progress

For the new verification/promotion commands and current browser/security scope,
see [LOCAL-RELEASE.md](LOCAL-RELEASE.md). `npm run promote:local` runs the full
gate, backs up public files, and only then rebuilds the everyday local app.
Settings shows the version and source build ID.

The Settings button now includes **Sync authority** (Chronoblocks or Google) and
a pending-change count. The preference marks the preferred version in conflict
review; changing it does not send changes or automatically resolve conflicts.

Version-4 saves retain timezone/recurrence references, occurrence adjustments,
local preferences, and pending sync work. Versions 1–3 remain readable.
Pending removals survive reload and Undo, but sending Google deletions/stashes
remains gated until the full sync workflow is built. Portable backups retain
Google operations as recovery data only, never as automatically executable writes.
Account saving, live calendar connections, complete two-way Google sync, reliable
closed-browser notification delivery, hosting, and the full desktop/mobile beta
playtest remain in `IMPLEMENTATION-PLAN.md`. The suite includes emulated touch gestures and portable checks that also run in Firefox and WebKit.
Physical-device playtesting and live Google verification remain outstanding.
