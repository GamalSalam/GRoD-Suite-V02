# Asset Profiles (Equipment Scope Manager) — Handout

## What this feature does

**Asset Profiles** let you narrow the **equipment dropdowns** in GRoD and GSDyno to the pumping units, cranks, master weights, and auxiliary weights available in your field, asset, or yard.

Profiles are a **UI filter only**:

- Full master catalogs stay loaded at all times.
- Calculations, solvers, state hydration, and imports are never restricted.
- Unit, crank, and weight IDs are never rejected, stripped, or overwritten.
- A currently selected or imported item outside the active profile is kept selected and shown as `(Not in profile)`.

The default state is **All Equipment (No Filter)**.

---

## Where to find it

### Home page

- **Equipment Scope Manager** tile — opens the **Asset Profiles Manager** directly from `index.html` without entering GRoD or GSDyno.

### GRoD

- **Step 4 — Unit & CBal:** profile bar above the equipment controls (`#grodHwProfileBar`).
- **CBal drawer:** compact profile bar above the counterbalance fields (`#cbalHwProfileBar`).

### GSDyno

- **Gearbox / main panel:** profile bar above the equipment controls (`#gbHwProfileBar`).
- **Quick CBE Estimator tab:** compact profile bar (`#qbHwProfileBar`).

Each bar contains:

- **Asset Profile selector** — switch the active profile.
- **Show All** — temporarily browse the full global catalog without editing the profile.
- **Manage Assets** — open the Asset Profiles Manager.

---

## Using the Asset Profiles Manager

Open **Equipment Scope Manager** on the home page or **Manage Assets** from any profile bar.

You can:

- **Create** a new profile (e.g., *North Field*, *Main Yard*, *Asset A*).
- **Edit** the active profile's allowed equipment.
- **Clone** an existing profile.
- **Delete** a profile.
- **Switch** the active profile.
- **Search** the catalog and tick individual items.
- Use **Selected only** to review current selections.
- Use **Select Filtered** / **Clear Tab** for bulk changes.
- **Export / Import** profiles as JSON (`suite-asset-profiles.json`).

Catalog rows are de-duplicated in the Manager:

- **Units** show `UnitID (type) — description — manufacture` so similar units can be told apart when picking allowed units.
- **Cranks, master weights, and auxiliary weights** that share the same ID/label are shown as one row (with a count and details of the underlying entries) instead of repeated rows. Ticking that row allows every underlying database record, and the saved profile JSON keeps each underlying ID (`MID`/`AID`/`CID`).
- **Crank rows list the units that use each crank**, derived from the pumping-unit data (`PumpingUnits.CrankID`) and filtered to the current catalog. Hovering the unit list shows the full unit labels/descriptions.
- Where source CSV data has duplicate `UnitID` rows with a `SHORES`/`LEGACY` placeholder and a `LUFKIN` row, both apps keep the LUFKIN record (e.g. `C1280D-427-192` → `LUFKIN LLS SLS SERIES`).

A profile stores:

```json
{
  "id": "hp-...",
  "name": "North Field",
  "allowed": {
    "units": ["LC912-365-168"],
    "cranks": ["819"],
    "masterWeights": ["805"],
    "auxWeights": ["12"]
  }
}
```

The four categories are independent. Leaving a category empty means that category is not filtered by the profile.

---

## Behavior details

### Profile switching

Switching profiles **does not** force a new equipment selection. Whatever is currently selected stays selected. If it is outside the new profile, it is injected into the dropdown with a `(Not in profile)` label.

### Show All

**Show All** is transient. It temporarily displays the full catalog while the active profile remains selected. Turning it off restores filtering. It never edits the stored profile.

### Imports

Importing a well or dyno file that references an out-of-profile unit/crank/weight:

- loads normally,
- keeps the referenced ID,
- displays it as `(Not in profile)`,
- calculates exactly the same as with no profile active.

### Storage

Profiles are stored in `localStorage` under the existing key (kept unchanged for backwards compatibility with saved profiles):

```text
suite-hardware-profiles-v1
```

Profiles are shared across the suite pages on the same origin. Export JSON (`suite-asset-profiles.json`) for portable backups or moving profiles to another device/browser.

---

## Files

### Shared modules

- `js/hardware-profiles.js`
  - Profile CRUD, active profile, Show All state, JSON export/import.
  - `HardwareProfiles.filterItems()` — non-mutating catalog filter with out-of-profile injection.
- `js/hardware-profiles-ui.js`
  - Inline **Asset Profile** bars.
  - **Asset Profiles Manager** modal.
  - Shared styles and catalog-provider hooks.

*(Internal filenames, JS globals, and the `localStorage` key intentionally retain their original identifiers so existing saved profiles continue to load without migration.)*

### App wiring

- `grod/js/ui/app.js` — unit, crank, master/aux weight filtering, import preservation, bar mounting.
- `gsdyno/js/ui.js` — unit, crank, master/aux weight filtering, bar mounting.
- `index.html`, `grod/index.html`, `gsdyno/index.html` — script includes and mount points.

### Tests

- `tests/hardware_profiles.test.mjs` — CRUD, cloning, Show All, JSON export/import, non-destructive filtering, out-of-profile injection, home page entry, and end-to-end GRoD import preservation.

---

## Running the checks

```bash
node tests/hardware_profiles.test.mjs
node tests/suite_db.test.mjs
node tests/apps_db.test.mjs
node tests/report_regression.test.mjs
node tests/offline_parity.mjs
```

All 5 scripts above pass.

> **Known issue:** `node tests/gsdyno_offline.mjs` currently fails trying to read the root-relative `/js/suite-pwa.js` script tag from `gsdyno/index.html` via `fs.readFileSync`. This is unrelated to Asset Profiles.

---

## Quick verification checklist

1. Open GRoD, GSDyno, or the **Equipment Scope Manager** on the home page.
2. Create an Asset Profile that allows only one unit and one crank.
3. Activate it.
4. Confirm the unit/crank dropdowns show only the allowed items plus any current selection tagged `(Not in profile)`.
5. Toggle **Show All** and confirm the full catalog returns temporarily.
6. Import a file that uses a unit outside the profile.
7. Confirm the unit stays selected, is tagged `(Not in profile)`, and the calculation runs normally.
8. Export the profile JSON (`suite-asset-profiles.json`), clear profiles, then re-import and confirm everything is restored.
