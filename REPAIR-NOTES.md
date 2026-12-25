# Adversarial review repair pass — 2026-09-05

Implemented against the reviewed `d55f3f0` checkout. No live Google writes, existing browser-calendar changes, commits, or pushes were performed by this repair pass.

## Coverage

| Review findings | Repair |
|---|---|
| R1: preview/commit disagreement | Replaced three geometry implementations with `evaluatePlan`. Root and later-tier previews evaluate the full remaining plan, with stable incoming IDs and pending collision markers. |
| R2: cross-day drops/swaps | Explicit target dates and both origin/target routine boards; the same final validator covers both sides of swaps. |
| R3–R4: template consumption and Google stashing | Centralized commit/consumption; locked tray templates remain; fixed/Google/uncertain-sync/recovery blocks cannot be evicted. |
| R5–R6: stale and pre-existing conflicts | Live release-coordinate calculation, pin/capability checks, original-board signatures at every tier, and final validation. Existing pairwise overlaps are allowed only when not worsened. |
| R7: lingering proposals | Successful transactions retire their proposal ID regardless of final geometry; cancelled transactions leave proposals pending. |
| R8: incomplete tier history/layout | Numbered decision cards for all cascade steps, revisitable choices, dim forecasts, a shared responsive dock, and resize observation. |
| Multi-block/group capability gaps | Directional packing, split-point control, protected neighbors, subset stashing, and group conflict options. Group offsets clamp as a unit. |
| D1: executable routine code | Bounded expression parser with no function generation, property access, calls, globals, or loops. Legacy text remains visible but unsupported code is inactive. |
| D2–D3: unsafe/incomplete files | Full validation before replacement; version checks; saved pins; complete Google recovery copies including unsynced edits, without active sync linkage. |
| D4: autosave/data recovery | Errors surfaced, compare-before-save multi-tab conflict detection, last-good/raw recovery copies, and durable type removal with reference reassignment. |
| G1: Undo loses Google identity | Durable identity registry outside content history, stable insert IDs, and reconciliation of uncertain creates. |
| G2: stale network responses | Board/session generation checks after awaits, range sequence checks, resolver/drag deferral, cancellation-aware authentication. |
| G3: refresh grants silent overwrite | Local/base/remote state retained until explicit conflict review; unchanged remote versions can safely refresh metadata. |
| G4: incomplete range/shapes and retries | Visible week/month/year range pulls; all-day/multi-day read-only occupancy; retry-safe inserts with ownership checks. |
| A1–A3: AI timing/cadence/mutation | Eager prospective state, shared plan commit, routine-to-routine checks, stored-date coverage, correct cadence schema, copied API snapshots, bounded proposal queues. |
| U1–U3: forms, keyboard, time labels | Required categories, focusable calendar/tray controls, keyboard placement/movement, focus-preview parity, dialog semantics/focus containment/labels, live preview timestamps. |
| U4–U5: drag cleanup and overview gaps | Pointer-ID filtering, stable listener cleanup, Escape/cancel/blur handling, out-of-grid rejection; recurring occupancy in all overview views, including navigated mini-months. |
| U6: engineering follow-up | Lazy initial load, offline-capable local runtime bundle, removed dead diagram code/CSS and obsolete cascade implementation, bounded panels, correct midnight label, regression suite and CI configuration. |
| New feature: calendar pins | Bottom-right toggle, persisted through backup/history, enforced in direct/indirect movement, resize, swap, squeeze, stash, delete, and AI paths. |

## Verification

- `npm run check`: production bundle plus 29 automated logic/app-state/Google-stub tests.
- Generated test: 600 deterministic schedules, 1,334 offered plans. Every offered preview equaled reevaluation with its explicit cascade choices; pins remained fixed and plans passed final validation.
- `npm run test:browser`: 5 isolated Chrome tests, including the real cross-day pointer-drag sequence, incoming-block visibility, updated labels, pin/reload behavior, cascade completion, cancellation, locked templates, save/open, dialog focus, and mini-month routines.
- Desktop/narrow screenshots were inspected. At 500px, tier cards stack in one bounded scrolling dock rather than overlap; the desktop layout places them side by side.
- Requests outside the local test server were blocked during browser verification, exercising an offline boot. Google tests use stubs, including remote conflicts, response loss, delayed responses, and retry identities.

## Intentional boundaries

- Live OAuth and a real Google account still require a manual integration smoke test. No claim of live-provider verification is made.
- Automated tests are regression coverage, not a proof of every possible schedule or browser behavior. CI configuration is added locally; it has not been run on GitHub.
- Restricted routine expressions replace arbitrary JavaScript intentionally. Unsupported legacy expressions need conversion in the Routines editor.
- An eight-year routine scan is not an infinite-horizon proof. Custom predicates always await human review; reported routine overlaps require deliberate approval when applying AI proposals.
- Large tier chains scroll inside the dock; the calendar itself does not automatically pan during preview. Narrow calendar columns remain a dense desktop-style view; this pass does not redesign the entire app as a mobile calendar.
