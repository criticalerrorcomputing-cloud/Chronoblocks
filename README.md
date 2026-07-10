# Chronoblocks

A browser-based time-blocking **week calendar**. No build step — plain HTML + React (UMD) + in-browser Babel. All the scheduling logic is pure JS on `window.CHRONO`.

The centrepiece is the **drop resolver**: when you drag a block onto a spot that's already occupied, a popover offers concrete, previewed ways to make it fit (scootch/cascade, swap, squeeze, clear-to-tray, shove-apart, park, jump-to-nearest-slot). It's designed as a hard, deterministic approval gate — every change is shown before you commit it.

## Run

Requires Python 3:

```sh
python serve.py
```

Then open **http://localhost:8753/Calendar.html** (a no-cache static server on port 8753).

## Files

| File | Role |
|------|------|
| `Calendar.html` | Entry point — loads everything, cache-busted with `?v=N` |
| `cal-core.js` | Pure logic on `window.CHRONO`: time math, overlap/gap/fit detection, and the drop-resolution engine |
| `cal-app.jsx` | App state, the drag engine, and the resolver lifecycle (cascade + preview) |
| `cal-grid.jsx` | Week grid, event blocks, and hover previews |
| `cal-panels.jsx` | Modals, the resolver popover + icons, the context menu |
| `cal-month.jsx` | Month / mini-month / year views |
| `calendar.css`, `cec-base.css` | Styles |
| `serve.py` | Tiny no-cache static server (port 8753) |

## Notes

- No dependencies to install — the browser pulls React + Babel from a CDN.
- Bump the `?v=N` in `Calendar.html` when editing so browsers fetch fresh files.
