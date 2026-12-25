# Chronoblocks beta implementation

The upfront playtest is intentionally skipped at the user's request. Automated
checks continue during implementation; the user's full playtest comes after the
additions, before inviting the beta group.

## Agreed behavior

- Drag/drop and future AI propose placements; the resolver handles interacting
  spaces and their cascading collisions, not arbitrary scheduling commands.
- Recurring moves offer **this block** or **this and all future blocks**.
- Preview is temporary. Confirmed workspace edits are saved, but Google writes
  require explicit Sync. Account saving is separate from Google publishing.
- Stash retains a reusable tray block; delete does not; hiding is neither.
- **Sync authority** is Chronoblocks or Google. It never overrides permissions
  or grants silent authorization for destructive changes.
- The target beta includes mobile, accounts, selectable calendars, two-way Google
  sync, search, notifications, offline support, and optional onboarding.

## Ordered work

1. **Shared model and pending-change foundation — first slice implemented.**
   - Stable local IDs, calendar-scoped remote identities, timezone and recurrence
     references, and shared capability checks.
   - Version-4 local state, compatible with older files. Coalesced pending creates
     and updates, plus durable stash/delete removal records.
   - Preview isolation; undo, replacement, reload, partial-sync, and backup tests.
   - Sync authority saved in Settings and reflected as the preferred choice in
     existing conflict review. It does not yet automate authority-based merging.
   - Account binding and richer organizer permissions remain in steps 5–6.
2. [x] Local collision queues: isolated working board, whole-plan preview,
   previous-choice navigation, cancel, explicit Apply all, stale-board rejection,
   and a single Undo. Multi-placement callers use `ChronoAI.queueMoves` (always
   human-confirmed); group drag/arrow moves keep their shared-offset resolver.
   Existing visible overlaps have a manual Review spaces entry point.
3. [x] Local recurring moves: this occurrence / this and future occurrences,
   cross-day exceptions, deletion of one occurrence, per-occurrence pins, and
   adjustment review in Routines. Default review horizon is 90 days (30–365 in
   Settings), plus later stored event dates and explicit exceptions. Infinite
   recurring-only dates are not claimed safe; newly viewed overlaps can be reviewed.
   Google recurring-series writes remain part of step 7.
4. [x] Mobile implementation: horizontally scrollable week, compact toolbar,
   tap-select then drag, precise Edit forms, group arrow controls, tray drawer,
   tap preview + explicit Apply, and scrollable tier navigation. Physical-device
   gesture/layout playtesting remains in step 12, not claimed complete here.
5. [ ] Add Google account sign-in, beta access control, isolated account storage,
   cross-device saving, and safe local/file migration.
6. [ ] Add selectable calendar connections, default destinations, and richer
   organizer/calendar permission enforcement. Local independent visibility is
   implemented: hiding does not delete or release occupied time; affected hidden
   blockers are revealed during resolution. Search includes hidden calendars.
7. [ ] Complete sync reconciliation and both authority modes: compatible merges,
   competing-edit review, collision queues, two-way removal/stash, recurrence
   writes, safe retries, version checks, and partial-failure recovery.
8. [x] Offline app-shell reopening after one online installation, local outbox,
   offline status, in-app Finish session prompt, conditional browser close
   warning, and existing backup/crash recovery. Cache is limited to public app
   assets, not tokens or Google requests. Preview queues are intentionally transient.
9. [x] Event/tray search with title/notes, date range, calendar, type and source
   filters. Recurrences expand within a bounded one-year search range.
10. [x] Local app-open reminders: lead time, optional system notifications,
    persisted deduplication, cross-tab Web Lock where supported, and optional
    Google reminders (off by default to avoid duplicates). Closed-browser delivery,
    guaranteed background scheduling, and cross-device deduplication need external
    infrastructure and are deferred. Sleeping/suspended clients can miss reminders.
11. [x] Optional tutorial followed by independently optional setup/import.
    Existing workspaces are not interrupted. Both reopen from Settings.
12. [ ] Run the user's full desktop/mobile playtest, real-Google integration tests,
    account-isolation checks, and adversarial release tests.
13. [ ] Deploy access-controlled staging, configure HTTPS/domain/Google consent,
    backups, error reporting, rollback, and feedback; then invite beta testers.

## Local-additions verification and limits

Latest local release preparation and browser/security verification are recorded
in [LOCAL-RELEASE.md](LOCAL-RELEASE.md). Earlier counts below describe the initial
implementation pass, not the expanded suite. Account, real-Google and physical-
device milestones remain unchecked.

- `npm run check`: production build and 77 passing Node tests, including local
  transactions, recurrence, reminders, offline-worker isolation, and server-side
  component render checks. The existing randomized resolver check covers
  1,334 offered plans across 600 deterministic schedules.
- No live Google account, normal browser storage, deployment, commit, or push was
  used for verification. The September 13 isolated pass runs 23 headless browser
  scenarios on a separate build/server, including emulated mobile, actual cached
  offline reopening, file recovery, and competing tabs. Physical-device/user
  playtesting remains deferred. See `TEST-REVIEW.md` for coverage and limitations.
- Google-linked stash/delete controls remain protected. Removal intent is now
  durable (including Undo after a synced create), but remote removal delivery is
  intentionally deferred to the complete sync workflow. The toolbar shows Review
  instead of falsely claiming Synced when only removals remain.
- Imported pending Google operations are retained as inert recovery records;
  opening a file cannot execute them on the connected account.
- The implementation remains device-local. Hosting, account persistence, live
  calendar selection/permissions, and complete Google reconciliation are the
  remaining externally dependent milestones. The offline manifest/worker are
  ready for localhost or a future HTTPS host; no deployment was performed.
