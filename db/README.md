# Shared equipment database (`db/`)

One database, used by both **GRoD** and **GSDyno**.

It is generated from the CSV export in `DbExport/`:

| Folder | Used for |
|---|---|
| `DbExport/LufkinMaintained/` | pumping units, motors, rods, tapers, tubing, molded guides, empirical tapers, fiberglass rods, rod-design map |
| `DbExport/CBal/` | cranks, master weights, auxiliary weights, and the crank↔weight geometry |
| `DbExport/UserMaintained/`, `DbExport/UserCBal/` | optional user overrides (same columns; a row with the same ID replaces the Lufkin row). Empty today. |

## Files

| File | What |
|---|---|
| `db/suite-db.js` | **runtime database** — load with `<script src="../db/suite-db.js"></script>`. Exposes `window.SuiteDB`. ~1.2 MB, columnar storage expanded once at load. |
| `db/suite-db.json` | the same data as a readable JSON object dump (~3.1 MB) for tooling / inspection. |
| `db/cbal-model.js` | shared counterbalance math (slots, moments, movement solve). Load after `suite-db.js`. Exposes `window.SuiteCBal`. |
| `tools/build-suite-db.mjs` | the converter. |

## Regenerate

Replace the CSVs in `DbExport/` (keep the folder names and headers), then:

```bash
node tools/build-suite-db.mjs
```

Node 18+, no dependencies. It rewrites `db/suite-db.js` and `db/suite-db.json`.

## `SuiteDB` API

```js
SuiteDB.meta                     // version, counts, warnings
SuiteDB.units                    // 2,484 pumping units (objects)
SuiteDB.unit(id)                 // by PumpingUnits.ID
SuiteDB.unitsByUnitId('C-912-365-168')

SuiteDB.cranks                   // 279 cranks
SuiteDB.crank('C-42')            // first crank with that CrankID (labels are not unique)
SuiteDB.cranksById('8495B')      // all cranks sharing a CrankID (21 labels have 2 entries)
SuiteDB.crankByCid(1)            // by CID (always unique)
SuiteDB.crankList()              // 279 crank objects, sorted by CrankID
SuiteDB.crankOptions()           // [{ value: CID, label: 'C-42 — AMERICAN (M 45900)' }]
SuiteDB.cbalFor('C-42')          // by CrankID label or CID: { crank, crankId, masters:[{ mid,id,weight,dcg,maxMove,aux:[...] }] }

SuiteDB.masterWeights            // 305
SuiteDB.auxWeights               // 184
SuiteDB.master(mid) / SuiteDB.aux(aid)

SuiteDB.rods                     // 130 rod grades
SuiteDB.rod(rodId)
SuiteDB.tapersForRod(rodId)
SuiteDB.tubingForRodDiameter(rodDiameterId)
SuiteDB.motors                   // 140
SuiteDB.motor('EPII1HT')
SuiteDB.empiricalTapersForRod(rodNumber)
SuiteDB.moldedGuides / guide(guideId) / guideDiameters(guideId)
SuiteDB.fiberglassRods
SuiteDB.mappedDesign(mappedId)
```

Unit fields are camel-cased versions of the CSV columns (`unitId`, `reducerRating`,
`structureRating`, `maxStroke`, `crankId`, `M`, `S`, `K`, `C`, `P`, `A`, `I`, …).

- `Official` in the CSV maps to `unit.official`; `desc` is the unit description.
- `crankHoles` — per-hole stroke table for conventional units: `[{ hole, R, stroke }]`
  (see below). Empty for non-conventional units and units with no geometry.

### Crank-hole stroke length

`unit.crankHoles` is computed at build time from the unit geometry using the
**"Conventional" sheet of `TorqueFactors-Kinematics.xls`** (yellow cells = inputs):

```
Phi   = ASIN(I / K)
Cb    = ACOS((C^2 + K^2 - (P + R)^2) / (2 C K))
F(th) = SQRT(R^2 + K^2 - 2 R K COS(th - Phi))
G(th) = ACOS((C^2 + F^2 - P^2) / (2 C F)) - ASIN(R SIN(th - Phi) / F)
J(th) = A (Cb - G(th))                    // polished-rod position, column J
stroke(R) = max J(th) over 0..360 deg
```

`R` is each crank-hole radius `dimR1..dimR5`; `A, P, C, I, K` are the unit geometry
fields of the same names. `SuiteDB.strokeFor(unitOrId, R)` evaluates the same formula
for any radius. The sheet sample (`A=129, P=132, C=111.07, I=111, K=175.5477, R=36`)
gives `max J = 85.51177 in`, matching the workbook to the last digit.

Only `unitType === 1` (Conventional) is computed this way; Mark II, Air Balanced, RM /
Beam Balanced have separate sheets with different kinematics and currently keep an
empty `crankHoles` (use `maxStroke` until those sheets are ported).

## CBal model (`SuiteCBal`)

One **slot** = one physical counterweight assembly = a master weight + an optional
auxiliary weight. The apps use **4 slots**. Geometry is taken from the export:

- `master.dcg` — CG distance from the crank centre (in)
- `master.maxMove` — how far the assembly can slide toward the shaft (in)
- `aux.dcg` — CG distance of the auxiliary weight (in)

At slide `move`:

```
masterArm = max(0, master.dcg - move)
auxArm    = max(0, aux.dcg    - move)      // aux moves with its master
moment    = master.weight * masterArm + aux.weight * auxArm      [in-lb]
total     = crank.moment + Σ slot moments
```

`move = 0` is the outermost position (maximum arm). `maxMove` comes from
`CranksMasterWeights.MaxPossibleMovingDistance` and is the physical slide travel
advertised to the UI.

The math does **not** clamp `move` in `slotMoment`/`solve`: a negative move means the
weight would sit outside the outermost position (`arm > DCG`), and a move larger than
`maxMove` means beyond full inward travel (the arm is still floored at 0). The apps
show those calculated values with a warning instead of silently clamping or disabling
them.

```js
const slots = [
  { masterId: 17, auxId: 1, move: null },   // null = solve it
  { masterId: 17, auxId: 2, move: 3 },      // pinned at 3 in
  { masterId: 0,  auxId: 0, move: null },   // empty slot
  { masterId: 0,  auxId: 0, move: null }
];

SuiteCBal.masterOptions('C-42');            // [None, ...masters]
SuiteCBal.auxOptions('C-42', 17);           // [None, ...aux of master 17]

const ev = SuiteCBal.evaluate('C-42', slots);
// ev.existingM, ev.minM, ev.maxM, ev.rows[]

const solved = SuiteCBal.solve('C-42', slots, 1540000);
// solved.feasible, solved.fraction, solved.rows[].move,
// solved.outOfRange, solved.negative
```

Pinned slots keep their numeric `move`; free slots (`move: null`) share one fraction of
their own `maxMove`. Pinning two slots therefore leaves the other two to be solved. If
the target is above the outermost achievable moment the free moves come back negative
(`solved.negative`); if beyond full travel they exceed `maxMove` (`solved.outOfRange`).
`feasible` still checks whether the total moment matched the target.

## Known data notes

- `PumpingUnits.CrankID` is **not** a reliable foreign key to `Cranks.CrankID`
  (only ~405 of 1,992 unique conventional units with geometry match after stripping
  the trailing `CRANKS`). When a label matches, the apps preselect that crank (by CID);
  otherwise the crank is chosen explicitly in the CBal UI.
- 10 master-weight links reference MIDs that are missing from `MasterWeights.csv`.
  They are kept with `weight: null` and `missingWeight: true` (see `meta.warnings`).
- 3 auxiliary links reference a crank+master row that is not in `CranksMasterWeights.csv`;
  they are counted in `meta.warnings.cmaOrphanLinks` and not attached.
- Duplicate `UnitID` values exist (2,146 unique IDs for 2,484 rows). Use
  `SuiteDB.unit(id)` for a specific row or `unitsByUnitId` for all variants.
- When an app builds its conventional-unit catalog from the DB (`grod/js/engine/catalog.js`,
  `gsdyno/js/gb_database.js`), duplicate normalized `UnitID` rows collapse to one entry.
  If a `SHORES…`/`LEGACY…` placeholder row appears before a `LUFKIN…` row for the same
  ID, the LUFKIN row wins (e.g. `C1280D-427-192` keeps `LUFKIN LLS SLS SERIES`).
- Master weights (305 rows, 231 IDs), aux weights (184 rows, 112 IDs), and crank labels
  (279 rows, 258 IDs) contain shared IDs; the Hardware Profiles Manager groups catalog
  rows by ID so each appears once while profiles keep all underlying `MID`/`AID`/`CID`s.
- 21 `CrankID` labels are shared by two rows with different CIDs. CBal data is keyed
  by **CID**; dropdowns should use `crankOptions()` so each entry stays distinct.
