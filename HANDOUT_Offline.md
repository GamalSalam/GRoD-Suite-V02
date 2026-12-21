# GRoD Suite — Offline Edition Handout (GRoD + GSDyno, no license, no server)

**Status:** both apps run fully in the browser. Engine/handler checks pass in Node and both pages load in a headless browser. Not tested on a real browser/phone (no access here) — do the smoke test in §6.

## 1. What it is
The online suite split into a public site (screens only) and two private Workers (equations + license). The offline edition puts the equations back next to the screens and removes everything about licensing:
- no key, no device limit, no expiry, no run counting, no Cloudflare, no internet;
- same screens, same equations, same numbers (arguments and results still pass through a JSON round trip, exactly like the Workers did).

## 2. Folders
| Path | Contains |
|---|---|
| `index.html`, `js/suite-brand.js`, `icons/` | Home with GRoD and GSDyno tiles, logos |
| `grod/index.html`, `grod/css/` | GRoD page + styles |
| `grod/js/engine/` | GRoD equations — 11 original files (apiTables, units, gsrodData, catalog, deviation, kinematics, fluidAndIpr, rodAndApi, waveSolver, engine, expertSystem) |
| `grod/js/ui/` | GRoD screens: app, wizard, charts, report, gsdiagParsers |
| `grod/js/offline/local-engine.js` | replaces the online client `gapi.js`; same function names, runs the engine locally |
| `gsdyno/index.html`, `gsdyno/styles.css` | GSDyno page + styles |
| `gsdyno/js/engine/` | wave_solver, deviated_solver, diagnostics, gb_database, gb_solver, `extra_database.js` (your private units) |
| `gsdyno/js/offline/` | `handlers.js` (the Worker's handlers, unchanged) + `api.js` (local `GSDyno.Remote`) |
| `gsdyno/js/ui/` | GSDyno screens: parsers, gb_catalog, gb_charts, ui |
| `tests/` | `offline_parity.mjs` (GRoD), `gsdyno_offline.mjs` (GSDyno) |

## 3. How to run
- **Windows 11:** unzip, double-click `index.html` (Chrome or Edge).
- **Android / iPhone:** copy the folder to the device and open `index.html` from a file manager; or put the folder on any static host (GitHub Pages, USB web server) and install it as usual.
- Only plain `<script>` tags are used, so `file://` works; no web server needed.

## 4. What changed vs the online suite
| Online | Offline |
|---|---|
| `suite-config.js`, `suite-license.js`, license dialog | removed |
| GRoD `gapi.js` (fetch to `grod-api`) | `local-engine.js` (calls the engine in-page; `GRoD.api.ensureRun/invalidateRun` kept as no-ops) |
| GSDyno `api.js` (tickets + fetch) | `api.js` (calls `handlers.js`; `Remote.start/openLicense/signOut` kept as no-ops) |
| GSDyno stripped `gb_database` + server catalog | engine `gb_database` is captured by `handlers.js`; the screen-side `gb_catalog.js` loads after it and keeps the `GSDyno.GBDatabase` name the screens use |
| GRoD stripped `catalog/gsrodData/survey_utils` | full engine versions |
| License button | small "Offline" badge |
Calculations, input screens and reports are untouched. **Load order matters** (see the `<script>` lists): GRoD engine → adapter → screens; GSDyno engine → handlers → api → screens.

## 5. Maintaining
- **Update GRoD equations:** replace files in `grod/js/engine/` (same file names). Keep `engine.js` last-but-one and `expertSystem.js` last.
- **Update GSDyno equations:** replace files in `gsdyno/js/engine/`; they must end with `})(typeof window !== 'undefined' ? window : globalThis)` (or `(globalThis)`), and `gb_database.js` must export `EMBEDDED_DB` (the Worker's `sync-engine.mjs` does both).
- **Private GSDyno units:** edit `gsdyno/js/engine/extra_database.js` (`units`, `strokes`, `counterweights`; same unitKey overrides built-in).
- **Screens:** edit `grod/js/ui/` or `gsdyno/js/ui/`; the online public site and this edition share the same screen files, so a screen fix can be copied both ways (do not copy `js/offline/` to the online site).
- **Tests:** `node tests/offline_parity.mjs`, `node tests/gsdyno_offline.mjs` (needs Node 18+; two GSDyno demos using XML are skipped outside a browser).

## 6. Smoke test (5 minutes, in a real browser)
1. Open `index.html`: both tiles open.
2. GRoD: load a preset → RUN → Results show; change SPM/crank in What-If; print a report. Repeat RUN several times (no limit message).
3. GRoD: Catalog Manager → add a custom unit, reload, it is still there.
4. GSDyno: load a demo → Diagnose & Balance → diagnostics, gearbox torque and counterweight move show; try Quick CBE; print a report.
5. Turn Wi-Fi off and repeat step 2 or 4.

## 7. Known limits
- **Equations are readable** by anyone who has the folder. Do not publish it; share only with people you trust.
- Custom equipment/units live in browser `localStorage`: per browser and per file location. Opening from a different folder/device starts empty (use the app's export/import if present).
- A calculation blocks the page briefly (GRoD ~0.3–0.6 s); heavy deviated cases may take longer on phones.
- GRoD and GSDyno are independent here; there is no shared key or shared state.
- Reports show the same branding as online; update `js/suite-brand.js` if you want it changed.
