# GRoD Suite

An offline-first Progressive Web App (PWA) for **sucker-rod pumping design, downhole diagnostics, and counterbalance optimization** — built for practical field and engineering work with no server, no license, and no internet required.

---

## Included Applications

### 1. GRoD 2.0 — Rod Pumping Design & Simulation
Full sucker-rod pumping design and simulation workspace:
- **Wave Equation Solver** — damped 1D rod-string dynamics with vertical and deviated wellbore support, hydrostatic effects, buckling/neutral-point analysis, and pump-card generation.
- **API RP 11L** — dimensionless design calculations, Fo/S/Kr, N/No′, and unit sizing.
- **Rod Loading & Fatigue** — steel, fiberglass, sinker-bar, and multi-grade fatigue loading (API Class C/K, Class D, Norris 97, and 26+ grade-specific rules) with multi-service-factor comparison tables.
- **Gearbox Torque & Counterbalance** — kinematic torque analysis, 4-slot counterweight modeling, crank-hole stroke tables, and motor/electrical power summaries.
- **Reporting & Imports** — multi-page printable engineering reports (English / Metric units) and dynamometer file parsing.

### 2. GSDyno — Diagnose & Balance
Field diagnostics and counterbalance optimization tool:
- **Dynamometer Card Analysis** — surface-to-downhole wave equation diagnostics for vertical and deviated wells.
- **Downhole Fault Diagnostics** — automated interpretation of pump cards and load conditions.
- **Gearbox Balance & Quick CBE** — interactive 4-slot counterweight solver, moment evaluation, and torque plots.
- **Database Manager** — view, import, and export custom equipment definitions (`database.json`).

### 3. Equipment Scope Manager (Asset Profiles)
Reusable UI-only equipment filters shared across both **GRoD** and **GSDyno**:
- Scope dropdowns to the pumping units, cranks, master weights, and auxiliary weights available in a specific field, asset, or yard.
- Non-destructive by design: full catalogs stay available for solvers, imports, and existing designs (out-of-profile selections remain intact and labeled `(Not in profile)`).
- Supports creating, cloning, editing, exporting, and importing profiles as JSON.

---

## Quick Start

### Option A — Local Node Server (PWA-ready)
Requires **Node.js 18+**:

```bash
npm install
npm start
```

Open `http://localhost:3000` in Chrome, Edge, or Safari. The service worker caches the entire suite for full offline use and desktop/mobile installation.

### Option B — Direct Offline File
Double-click `index.html` in Chrome or Edge (no server required), or copy the project folder to a static host or mobile device. All scripts run locally in the browser; custom units, equipment, and profiles persist in browser `localStorage`.

---

## Shared Equipment Database

Both applications load a unified runtime database generated from CSV exports (`LufkinMaintained` + `CBal` geometry):

| File | Role |
|---|---|
| `db/suite-db.js` | Runtime columnar database exposed as `window.SuiteDB` (units, cranks, master/aux weights, rods, tapers, tubing, motors, crank-hole strokes) |
| `db/cbal-model.js` | Shared 4-slot counterbalance math exposed as `window.SuiteCBal` |
| `db/suite-db.json` | Human-readable JSON dump for inspection and tooling |
| `tools/build-suite-db.mjs` | Regenerates `db/` from source CSV exports (`node tools/build-suite-db.mjs`) |

See [`db/README.md`](db/README.md) for the full `SuiteDB` and `SuiteCBal` API reference, crank-hole stroke formulas, and data notes.

---

## Project Structure

```text
.
├── index.html                  # Suite home launcher + Equipment Scope Manager
├── manifest.json               # PWA web app manifest
├── sw.js                       # Offline service worker & asset precache
├── server.js                   # Lightweight Express static server (port 3000)
├── css/suite-design.css        # Shared theme tokens, typography & mobile rules
├── js/                         # Shared branding, motion, PWA & Asset Profiles
├── db/                         # Shared equipment database & CBal model
├── newIcon/                    # Active app logos, favicons, avatars & PWA icons
├── grod/                       # GRoD 2.0 application
│   ├── index.html
│   ├── css/style.css
│   └── js/
│       ├── engine/             # Solvers, API RP 11L, rod loading, deviation, catalog
│       ├── offline/            # Local in-browser engine adapter
│       └── ui/                 # Screens, wizard, charts, reports & parsers
├── gsdyno/                     # GSDyno application
│   ├── index.html
│   ├── styles.css
│   └── js/                     # Wave/deviated solvers, diagnostics, GB DB & UI
├── tools/                      # Database build script (CSV -> db/)
└── tests/                      # Automated Node verification scripts
```

---

## Running Tests

Run the automated checks with **Node.js 18+**:

```bash
node tests/suite_db.test.mjs          # Shared DB & CBal solver checks
node tests/apps_db.test.mjs           # GRoD & GSDyno catalog integration
node tests/hardware_profiles.test.mjs # Equipment Scope Manager & non-destructive filtering
node tests/report_regression.test.mjs # GRoD report HTML & invariant checks
node tests/report_guide.test.mjs      # Report guide sections, links & example checks
node tests/offline_parity.mjs         # GRoD engine smoke & parity checks
```

> **Note:** `tests/gsdyno_offline.mjs` currently expects relative script paths in `gsdyno/index.html` and will fail on the root-relative `/js/suite-pwa.js` tag until updated.

---

## Documentation

- [`db/README.md`](db/README.md) — Shared database schema, `SuiteDB`/`SuiteCBal` API, and data notes
- [`GROD_HANDBOOK.md`](GROD_HANDBOOK.md) / [`grod/handbook.html`](grod/handbook.html) — Engineering equations and output-key reference
- [`GRoD_REPORT_USER_GUIDE.md`](GRoD_REPORT_USER_GUIDE.md) / [`grod/report-guide.html`](grod/report-guide.html) — Printable report-reading guide with label definitions and ISIS-05 worked example (`python tools/build-report-guide.py` regenerates HTML; requires Python-Markdown)
- [`handout.md`](handout.md) — Asset Profiles (Equipment Scope Manager) user guide

---

## Important Notes

- **Local storage:** Custom equipment, units, and asset profiles are stored in the browser's `localStorage` per origin/file location. Export JSON backups when moving between devices.
- **Readable source:** Engineering equations run client-side in readable JavaScript. Review before publishing to a public repository if your calculations are proprietary.
- **Maintenance:** To update GRoD equations, replace the relevant modules in `grod/js/engine/` (keeping `engine.js` and `expertSystem.js` last in load order). To update GSDyno equations, replace `gsdyno/js/wave_solver.js`, `deviated_solver.js`, `diagnostics.js`, and `gb_solver.js`.

---

## Author

**Gamal Salama** — Petroleum Engineer · Sucker-Rod Pumping  
Email: [Gamal.Salama86@gmail.com](mailto:Gamal.Salama86@gmail.com)  
WhatsApp: [+20 128 963 0938](https://wa.me/201289630938)
