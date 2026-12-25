# Local release preparation — September 14, 2026

## Verified local promotion

- 94/94 Node tests; 39/39 scenarios in Chrome and Edge; 5/5 portable scenarios
  in Firefox and WebKit. Final runs had no skipped or flaky scenarios.
- App version `0.2.0-alpha`, source build `76c5b98df110`, offline shell
  `f5ca93b4a82298b9`.
- Promoted `app.js` and `sw.js` are byte-identical to the tested artifacts.
  HTTP responses on `http://127.0.0.1:8753` were checked against those files.
- Pre-promotion public files are backed up under
  `.release-backups/2026-09-14T21-03-59-852Z/`.
- The local server was not running, so it was started in the background with no
  desktop focus change. The user's open browser tab was not reloaded, and saved
  browser calendar data was not accessed. No external deployment occurred.

## Scope

This pass expands fake-Google and security regression checks, installs isolated
Firefox/WebKit test runtimes, adds a visible build identity in Settings, and
provides a repeatable verification/promotion command. No live Google account,
saved user calendar, deployment, commit or push is involved.

## Checks and corrections

- Google list responses now reject malformed pages, invalid event timing,
  duplicate event IDs, repeated page tokens and excessive pagination. An empty
  `calendar#events` response remains valid. An error after a successful first
  page rejects the whole fetch rather than returning a partial success that could
  be mistaken for remote deletion of missing events.
- Error messages no longer echo Google response bodies, which could contain
  reflected private event data or credentials. HTTP status remains available.
- Low-level remote deletion requires a version/etag, sends `If-Match`, and
  rejects read-only or recovery copies. This does **not** enable the deferred
  Google deletion UI or complete two-way sync.
- Fake permission, precondition, expired-session, throttling and server failures
  are exercised without real requests. Both authority preferences retain
  competing edits for explicit review; neither preference silently bypasses
  conflict review or pending-removal protection.
- Security regressions check that tokens stay out of portable backups and
  persistent local storage, unsafe routine expressions remain rejected, prototype
  keys do not pollute objects, and HTML-looking titles/notes render as text in
  calendar, editor and search across browser engines.

## Browser coverage

The complete Chromium suite contains 39 scenarios, run in both Chrome and Edge.
Firefox and WebKit run a deliberately smaller **five-scenario portable suite**:
untrusted text, keyboard pin/edit/reload, month/year/narrow layout and build ID,
resolver preview isolation, and saved-file import/reload.

These tests use disposable headless contexts and synthetic data. They do not
control the desktop keyboard/mouse or open a normal browser profile. The new
engines live under ignored `.test-browsers/`. In the agent's restricted process
sandbox, Firefox could not complete its automation handshake; running the tests
with approved process access worked. The stuck test process was cleaned up.

WebKit on Windows is not a physical iPhone/Safari acceptance test. Firefox/WebKit
have not run the Chromium-specific CDP, heap, touch or offline-upgrade scenarios.

## Commands

```powershell
npm.cmd run verify:beta       # Node tests + primary Chrome browser suite
npm.cmd run verify:beta:all   # Node + Chrome/Edge + portable Firefox/WebKit
npm.cmd run promote:local    # same full gate, then backup and local build
```

Promotion checks that source files did not change during verification, copies
the pre-promotion public files into `.release-backups/<timestamp>/`, rebuilds the
normal bundles and compares them byte-for-byte with the isolated tested bundles.
These backups contain public app files only, not browser calendar data. They
preserve the pre-promotion directory state, not a newly certified older release.

The Settings panel displays the application version and a deterministic source
build ID. The service worker has its own complete app-shell hash. With an older
worker controlling a tab, close all Chronoblocks tabs and reopen the local URL to
adopt a waiting update. Do not clear site data; that would erase device-local work.

## Still not a hosted beta

- Full two-way Google reconciliation, organizer permissions, recurrence writes,
  account sign-in/storage/isolation and access-controlled hosting remain pending.
- Repeated DST-hour editing and real-device usability still need user decisions
  or playtesting; existing sync guards reject ambiguous/nonexistent endpoints.
- This is a targeted code/security regression review, not a penetration test or
  vulnerability certification. Dependency advisory scanning, production CSP and
  headers, deployment hardening and third-party-script policy remain release work.
- `serve.py` is a loopback development server, not an authenticated production
  host. Do not expose the repository directory as a public website. A hosted
  release should publish only the public app-shell assets with appropriate access
  control. No hosting changes were made here.
