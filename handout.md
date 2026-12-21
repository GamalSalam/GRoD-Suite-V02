# Hardware Profiles — Handout

## What this feature does

Hardware Profiles let you narrow the **equipment dropdowns** in GRoD and GSDyno to the units, cranks, master weights, and auxiliary weights you actually use in a field or area.

Profiles are a **UI filter only**:

- Full master catalogs stay loaded at all times.
- Calculations, solvers, state hydration, and imports are never restricted.
- Unit, crank, and weight IDs are never rejected, stripped, or overwritten.
- A currently selected or imported item outside the active profile is kept selected and shown as `(Not in profile)`.

The default state is **All Equipment (No Filter)**.

---

## Where to find it

### Home page

- **Equipment Scope Manager** tile — opens the Hardware Profiles (Equipment Scopes) Manager directly from `index.html` without entering GRoD or GSDyno.

### GRoD

- **Step 4 — Unit & CBal:** profile bar above the equipment controls (`#grodHwProfileBar`).
- **CBal drawer:** compact profile bar above the counterbalance fields (`#cbalHwProfileBar`).

### GSDyno

- **Gearbox / main panel:** profile bar above the equipment controls (`#gbHwProfileBar`).
- **Quick CBE Estimator tab:** compact profile bar (`#qbHwProfileBar`).

Each bar contains:

- **Profile selector** — switch the active profile.
- **Show All** — temporarily browse the full global catalog without editing the profile.
- **Manage Profiles** — open the Profile Manager.

---

## Using the Profile Manager

Open **Equipment Scope Manager** on the home page or **Manage Profiles** from any profile bar.

You can:

- **Create** a new profile.
- **Edit** the active profile's allowed equipment.
- **Clone** an existing profile.
- **Delete** a profile.
- **Switch** the active profile.
- **Search** the catalog and tick individual items.
- Use **Selected only** to review current selections.
- Use **Select Filtered** / **Clear Tab** for bulk changes.
- **Export / Import** profiles as JSON.

Catalog rows are de-duplicated in the Manager:

- **Units** show `UnitID (type) — description — manufacture` so similar units can be told apart when picking allowed units.
- **Cranks, master weights, and auxiliary weights** that share the same ID/label are shown as one row (with a count and details of the underlying entries) instead of repeated rows. Ticking that row allows every underlying database record, and the saved profile JSON keeps each underlying ID (`MID`/`AID`/`CID`).
- **Crank rows list the units that use each crank**, derived from the pumping-unit data (`PumpingUnits.CrankID`) and filtered to the current catalog. For example, `GRC120` lists its 14 units, including `C912D-365-168` (`C912D-365-168 with Crank GRC120`, `LUFKIN LLS SLS SERIES`). Hovering the unit list shows the full unit labels/descriptions.
- Where the source CSV has duplicate `UnitID` rows with a `SHORES`/`LEGACY` placeholder and a `LUFKIN` row, both apps keep the LUFKIN record (e.g. `C1280D-427-192` → `LUFKIN LLS SLS SERIES`, description `C1280D-427-192 with Crank GRC120D`).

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

Profiles are stored in `localStorage` under:

```text
suite-hardware-profiles-v1
```

Profiles are shared across the suite pages on the same origin. Export JSON if you want a portable backup or want to move profiles to another machine/browser.

---

## Files

### New shared modules

- `js/hardware-profiles.js`
  - Profile CRUD, active profile, Show All state, JSON export/import.
  - `HardwareProfiles.filterItems()` — non-mutating catalog filter with out-of-profile injection.

- `js/hardware-profiles-ui.js`
  - Inline profile bars.
  - Profile Manager modal.
  - Shared styles and catalog-provider hooks.

### App wiring

- `grod/js/ui/app.js`
  - Unit dropdown filtering (`populateUnitDropdown`).
  - Crank filtering (`populateCbalCrankOptions`, `syncCrankCatalogUI`).
  - Master/aux weight filtering (`renderCbalSlots`).
  - Import/state hydration preservation (`writeStateToForm`).
  - Bar mounting and live refresh (`initGrodHardwareProfiles`).

- `gsdyno/js/ui.js`
  - Unit filtering (`populateUnitSelect`).
  - Crank filtering (`populateCbCrankSelect`, `setCbCrank`).
  - Master/aux filtering (`cbMasterOptionsHtml`, `cbAuxOptionsHtml`, `renderCbSlots`).
  - Bar mounting and live refresh (`initHardwareProfileUi`).

### HTML

- `grod/index.html`
- `gsdyno/index.html`

Both include the shared modules and the profile-bar mount points.

### Tests

- `tests/hardware_profiles.test.mjs`

Covers CRUD, cloning, Show All, JSON export/import, non-destructive filtering, out-of-profile injection, and an end-to-end GRoD `.inp6` import with an out-of-profile unit.

---

## Running the checks

```powershell
node tests/hardware_profiles.test.mjs
node tests/suite_db.test.mjs
node tests/apps_db.test.mjs
node tests/offline_parity.mjs
```

All of the above pass.

> `node tests/gsdyno_offline.mjs` currently fails with `QuickAccess module must be loaded`. `gsdyno/js/quick_access.js` exists but is not referenced by a `<script>` tag in `gsdyno/index.html`. This is a pre-existing issue unrelated to Hardware Profiles.

---

## Quick verification checklist

1. Open GRoD or GSDyno.
2. Create a profile that allows only one unit and one crank.
3. Activate it.
4. Confirm the unit/crank dropdowns show only the allowed items plus any current selection tagged `(Not in profile)`.
5. Toggle **Show All** and confirm the full catalog returns temporarily.
6. Import a file that uses a unit outside the profile.
7. Confirm the unit stays selected, is tagged `(Not in profile)`, and the calculation runs normally.
8. Export the profile JSON, clear profiles, then re-import and confirm everything is restored.
