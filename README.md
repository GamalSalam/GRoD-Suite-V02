# GRoD Suite - Offline edition (GRoD + GSDyno)

No license, no server, no internet. Double-click `index.html` in Chrome / Edge, then pick GRoD or GSDyno.
Phone: copy the folder to the device and open `index.html` from a file manager, or host the folder on any static site.

## Folders
| Path | What |
|---|---|
| `index.html` | Home: GRoD + GSDyno tiles and **Equipment Scope Manager** (Hardware Profiles) |
| `js/suite-brand.js`, `icons/` | logos |
| `js/hardware-profiles.js`, `js/hardware-profiles-ui.js` | Scoped Hardware Profiles (UI-only dropdown filter + Profile Manager; see `handout.md`) |
| `css/suite-design.css`, `js/suite-motion.js` | Shared design layer for GRoD + GSDyno: soft-slate/teal-steel tokens for both themes, tabular numerals, calm motion (`prefers-reduced-motion` respected) and phone rules (44px targets, 16px fields, safe-area insets). Loaded after each app's own stylesheet; presentation only, no logic. First visit follows the OS colour scheme; the in-app toggle stores the user's choice |
| `grod/index.html`, `grod/css/` | GRoD page and styles |
| `grod/js/engine/` | GRoD equations + shared-DB catalog adapter (`catalog.js`) |
| `grod/js/ui/` | GRoD screens: app, wizard, charts, report, dynamometer parsers |
| `grod/js/offline/local-engine.js` | runs the GRoD engine locally (replaces the online client) |
| `gsdyno/index.html`, `gsdyno/styles.css` | GSDyno page and styles |
| `gsdyno/js/` | GSDyno app scripts loaded by `index.html`: parsers, solvers, diagnostics, DB adapter (`gb_database.js`), solver (`gb_solver.js`), charts, `ui.js` |
| `tests/` | `node tests/suite_db.test.mjs` (shared DB + CBal), `node tests/apps_db.test.mjs` (app catalogs + 4-slot), `node tests/offline_parity.mjs` (GRoD), `node tests/gsdyno_offline.mjs` (GSDyno) |
| `DbExport/` | source CSV export (LufkinMaintained, CBal + User* overlays) |
| `db/` | generated shared database (`suite-db.js`), readable dump (`suite-db.json`), `cbal-model.js`, `README.md` |
| `tools/build-suite-db.mjs` | CSV → `db/` converter (`node tools/build-suite-db.mjs`) |

## Notes
- Unlimited runs everywhere; nothing is counted or expires. Each app is independent (no shared key).
- Arguments/results go through a JSON round trip like the old Workers, so results are identical.
- Both apps load the shared database (`db/suite-db.js` + `db/cbal-model.js`) for equipment, crank-hole strokes and 4-slot CBal geometry; regenerate it with `node tools/build-suite-db.mjs`.
- A simulation blocks the page for a moment while it calculates (GRoD ~0.3-0.6 s).
- Custom equipment/units stay in browser localStorage (per browser, per file location) in GRoD; GSDyno's Database Manager can import/export `database.json`.
- To update equations: replace the solver files (`grod/js/engine/` except `catalog.js`; `gsdyno/js/wave_solver.js`, `deviated_solver.js`, `diagnostics.js`, `gb_solver.js`).
- Contains your equations in readable form - do not publish.
- Tested: engine/handler checks in Node and page load in a headless browser. Not tested on a real browser/phone: try one preset + one report in each app.
