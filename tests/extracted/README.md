# SROD — extracted equations & reference data

Extracted from the SROD 8.8.2 Beta 1 application and the two exported report cases in this folder:

| Case | Input file | Exported report |
|---|---|---|
| BRENICE-02 | `../BRENICE-02.inp6e` | `../GS-BRENICE-02.docx` |
| BRNICE-31 | `../BRENICE-31.inp6e` | `../GS-BRNICE-31.docx` |

## What's here

| File | Contents |
|---|---|
| `equations.md` | Every formula the app uses that can be established from its own help + reports, each with source topic and a numeric check against the two cases |
| `solver_equations.md` | Side-by-side comparison of decompiled SROD solver internals (`Lufkin.SROD.SRODSolver.dll`) vs GRoD JS engine (`../GRoD_js/engine/*.js`) with method/line provenance and mismatch/gap register |
| `solver_check.py` | Numeric spot-checks executing the current GRoD JS engine (Node VM harness) against SROD formulas: wave speed, up/down damping, rod compliance, straight/crooked buoyant weight & static axial top/bottom, case tubing stretch, report outputs, tubing-stretch keys 0..9, and anchor edge cases (0, 0.5L, 0.9599L, 0.96L, 0.97L, ~L, L, >L) |
| `solver_check.tsv` | Output of `solver_check.py` (48 rows: 36 MATCH, 10 ROUNDED, 1 APPROX, 1 DIFF — side/drag reporting semantics documented in `solver_equations.md`) |
| `reference_BRENICE-02.md` | Inputs (from `.inp6e`) + outputs (from `.docx`) for BRENICE-02 |
| `reference_BRNICE-31.md` | Same for BRNICE-31 |
| `inputs.json` | Both `.inp6e` cases parsed to JSON (all 160 fields, rod tapers, 116/44 deviation points, equipment keys) |
| `report_text/BRENICE-02.txt`, `report_text/BRNICE-31.txt` | Full plain-text extraction of the Word reports (all sections incl. rod-guide design tables; graphs appear as `[IMAGE]`) |
| `verify.py` | Re-computes every equation from the `.inp6e` inputs + equipment DB and compares with the report values |
| `verification.tsv` | Output of `verify.py`: 66 checks, 0 failures |
| `generate.py` | Builds `inputs.json` and the two reference sheets from `verify.py` data |

## Regenerate
```
python verify.py        # writes verification.tsv
python generate.py      # writes inputs.json + reference_*.md
python solver_check.py  # writes solver_check.tsv
```

## Provenance of equations
- **Documented by SROD** (`SRODHelp.chm`): speed ratio / sheave ratio, speed variation, CLF / electrical CLF, pump displacement definitions, rod loading (Goodman) formulas and the full rod-type → tensile/diagram table, permissible-load diagram formula, percent reducer rating, structure load %, efficiencies, motor load %, thermal current, power factor, power-bill logic, API RP 11L groups.
- **Derived and numerically confirmed** from the reports (66/66 checks): `BPD = A·S·N·1440/9702`, `Fo = A(G·D + P_th − P_intake)`, `SV/TV` from buoyant weight ± friction, `σ = F/A`, `S_allow` and `loading% = (Smax−Smin)/(S_allow−Smin)`, power chain and efficiency definitions, `Fo/(S·Kr)`, monthly bill = demand × 730 h × $/kWh.
- **Decompiled from SROD solver DLLs** (`solver_equations.md`): wave equation (`YHWH`, `ConfigulateRodStringForSimulation`, `NewWaveEquationSolverForDeviatedWell`), pump boundary & gas interference (`PumpRoutine`, `GoSub5395`), flowline coupling (`WaveTubingFlowline`), deviation friction (`CalculateWellDeviationForSurvey`, `CalculateDeviatedFrictionFunction`, `GoSub5190`, `GoSub5580`, `GoSub5710`, crooked path selected by input `WellDeviationType`), surface kinematics/torque/motor (`CalculateSurfaceEqualCrankPosNDataInitialize`, `CalculateInstanousCrankbyMotorSlipAndAllDataOfSurf`, `GetSurfPosForBeamUnit`, `GetSurfPosForStrapJackUnit`, `GetSurfPosForRotaflex`), and rod design / API 11L helpers (`SRODRodDesign`, `NaturalRodFrequency`).


## Deferred items (no justified engine change)

- Buckling/neutral point: SROD (`CalculateBucklingForMD`, `CalculateMinMaxAxialForMD`) vs GRoD Lubinski `2*nu*P_hydro*A` formula and neutral-point derivation; formula change deferred (see solver_equations.md section 10).
- Unit geometry: `LC912-365-168` vs `LC-912D-365-168` (R 55.90 vs 47.0) not resolved against SROD source.
- PRHP/rod loss: BRNICE-31 GRoD 27.96/10.83 hp vs SROD 23.48/5.97 hp; deferred.
- Motor load semantics: report now labels prime-mover "Motor Load (% of Rating)" (power-based) and "Motor Load (% of Rated Amps)" (amps-based); C'BAL option 0 labeled "SROD Defined".
- Report hygiene: ASCII-only output, no `** ... **` headings, GRoD 2.0 branding, no stray taper `)`; perf placeholders show "Not specified".
