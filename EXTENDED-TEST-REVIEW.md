# Extended autonomous review — September 14, 2026

This records the isolated passes before local release promotion. See
[LOCAL-RELEASE.md](LOCAL-RELEASE.md) for the later security/sync checks,
Firefox/WebKit coverage, updated counts and promotion workflow.

## Isolation and results

The suite now contains **90 Node tests and 34 browser scenarios**. The browser
suite is run separately in installed Chrome and Edge, using disposable headless
contexts and synthetic calendars. Tests build only `.test-site/` and serve it on
loopback port 8754, with external page requests blocked. No normal browser
profile, saved user calendar, Google account, desktop input or window focus is
used. The runner closes its server and browser contexts afterward.

Initial extended-pass verification: **89/89 Node tests; 32/32 Chrome scenarios; 32/32 Edge
scenarios**, with no skipped or flaky scenarios in those final runs. Browser
versions: Chrome 152.0.7977.83 and Edge 153.0.4234.32.

Source fixes are included in the test build. Root `app.js` and `sw.js` were not
rebuilt; their SHA256 hashes remained unchanged. Shared source CSS did change,
so this is not a claim that every file served by the everyday app is unchanged.
No commit, push, hosting change or live Google write was performed.

Reports and attachments are retained per browser in `test-results/chrome/` and
`test-results/msedge/`, including each `results.json`. New runs replace results
only for the selected browser.

## All seven requested test areas

| Area | Coverage |
| --- | --- |
| Resolver stress | 2,400 new dense mixed-wall schedules, 384 accepted plans and alternative tier decisions. The existing 600 schedules add 1,334 accepted plans. Pins, locked/read-only/recurring walls, precision split, protected neighbors, subset stash, cross-day drops, groups, input immutability and preview/confirmed-plan equality. |
| Long cascades | 48-block pure chain; 16-block browser chain with more than ten tiers; incoming block retained, stable first-tier anchor, backtracking uncommitted, narrow dock bounded. |
| Time boundaries | UTC, Chicago, New York, Berlin, Lord Howe and Kathmandu. DST dates, half-hour DST, quarter-hour offsets, midnight, year rollover, leap day, recurrence exceptions, reminders and export mapping. |
| Interruptions | Reload during forecasts/queues; blur, pointer cancellation, lost capture and viewport resize during move/resize; interrupted tray resizing; 20 rapid Undo/Redo operations. |
| Recovery | v1–v4 imports, 25 save/open cycles per version, orphan types/sections, invalid IDs/recurrence references, 20 MB guard, injected storage-write failures and retries. Existing quota, corruption, backup and competing-tab checks retained. |
| Performance | 4,380 events, year rendering, ten full-range searches, 25 modal/tray-preview cycles, collected heap/DOM/listener counters. |
| Accessibility and browsers | Keyboard traversal/focus return, resolver focus/Escape, control names, sampled text contrast, small-target inventory and touch emulation. All browser scenarios in Chrome and Edge; neither Firefox nor WebKit is installed. |

## Reproduced defects corrected

1. **Lost keyboard focus.** Dialogs captured the opener after autofocus had
   already moved into the dialog. Capture now happens before commit, and focus
   returns after unmount. The resolver focuses a visible control (not hidden
   mobile navigation), then returns to the originating block/template or a
   navigation fallback. Restoration uses `preventScroll`.
2. **Tray resize kept tracking after interruption.** Cleanup previously handled
   only pointer-up. It now handles blur, cancellation, capture loss, Escape,
   viewport resize, unmount and other drag cancellation, with pointer-ID checks.
3. **Lost capture could commit a block move.** Calendar drags now cancel on lost
   capture and viewport resize. Tests verify unchanged persisted geometry, not
   merely disappearance of the ghost.
4. **Silent daylight-saving sync shifts.** Spring-forward 02:30 normalized to
   03:30; the second fall-back 01:30 exported as the first, an hour earlier.
   Export now rejects nonexistent or ambiguous local endpoints with an explicit
   error. No live sync request was made.
5. **Faint hour labels.** Contrast was about 4.12:1 dark and 2.96:1 light. Using
   the existing stronger text token raises it to about 8.64:1 and 5.14:1 without
   changing page backgrounds or block colors. Today also passes the sampled
   4.5:1 threshold.
6. **Resolver hover/reposition loop.** Edge exposed long forecasts repeatedly
   moving the hovered button as the dock expanded/collapsed. The first tier now
   stays anchored, with room reserved for a pair where possible and bounded
   scrolling for later tiers. The regression uses a normal click, without
   forcing clicks or disabling animations.

## Performance observations

Representative local runs loaded 4,380 events in roughly 0.8–1.0 seconds and
opened year view in about 65–70 ms. Pure full-range searches had a median around
0.6–0.7 ms and maximum below 2 ms. These are observations on this machine with
external assets blocked, not device-independent guarantees.

After 25 search-dialog/tray-preview cycles, DOM nodes increased by four,
listeners stayed at 349, and collected heap grew about 1.2 MB. This bounded
sample found no runaway growth; it is not proof that there are no memory leaks.

## Remaining limits

- **Repeated-hour UI/data support is unfinished.** Dates plus wall-clock minutes
  cannot distinguish first/second 01:30. The export guard prevents silent shifts;
  it does not add occurrence selection, faithful backward-clock-span display,
  or reminder semantics for ambiguous times. Those need an explicit design.
- **Accessibility is not certified.** Automated names/focus and flat-background
  contrast checks are not a screen-reader audit. Category gradients, every
  custom color and disabled states were not certified. Normal pin controls,
  tray removal/lock and resolver cancellation now have at least 24 px targets;
  compact blocks still have smaller controls. Touch variants are larger, but dense-calendar hit targets still
  need hands-on usability review.
- Chrome and Edge are both Chromium-based. Firefox/WebKit were unavailable;
  these results are not Safari/iPhone coverage.
- Real mobile keyboards, browser chrome, installation, suspend/resume, memory
  pressure, screen-reader behavior, closed-browser notifications, real Google
  permissions/account isolation and full two-way sync remain unverified.
- The user's visual/interaction playtest is still required. This does not mark
  the physical-device acceptance milestone complete.

## Repeat the tests

```powershell
npm.cmd run test:isolated
$env:CHRONO_TEST_CHANNEL='msedge'
npm.cmd run test:browser
Remove-Item Env:CHRONO_TEST_CHANNEL
```

To deliberately promote the tested source into the everyday app later, use the
normal build workflow. These test commands do not rebuild its bundles.

The headless pages start with no pointer lock or inert body. Desktop tools do
not expose a global input-enable switch, so no claim is made about unrelated
system-wide input settings. No desktop input was captured or disabled here.

## Follow-up: accessibility and offline upgrades

Follow-up verification: **90/90 Node tests and 34/34 browser scenarios in each
of Chrome and Edge**, with no skipped or flaky scenarios in the final runs.

Implemented the first two proposed follow-ups, without promoting the normal
compiled app or touching saved user data:

- Tray lock/remove targets are 24×24 px and separated, while the card remains
  51 px tall. Space was redistributed inside the existing compact card rather
  than expanding it. Normal calendar pins and resolver cancellation also have
  a 24 px minimum target; tiny calendar blocks retain keyboard/Edit alternatives.
- Precision checkboxes now identify the affected block in their accessible
  names. Routine span start/end/remove controls identify the routine and span,
  and type/routine deletion buttons identify their target.
- The active offline worker now serves its cached app shell before the network.
  Previously, an open old workspace could fetch new scripts/styles while its
  replacement worker was still waiting. No skipWaiting or forced reload is used.
- A real browser-worker test serves synthetic builds from a dedicated ephemeral
  loopback server. It verifies that a waiting upgrade keeps the old shell and
  unsynced edits, closing/reopening adopts the new shell, a failed third build
  leaves the active shell intact, and offline reload preserves pending edits.
- An additional unit test checks shared-cache lifecycle behavior and failed
  replacement isolation. Missing/evicted cache assets still use a network
  fallback; this is not a guarantee of atomic deployment or recovery from every
  partial-cache corruption scenario.

Deeper sync simulations, security review, additional browser-engine installation
and release preparation were not started in this follow-up.
