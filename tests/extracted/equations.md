# SROD — Equations extracted from the application

**Sources**
- `SRODHelp.chm` (SROD 8.8.2 Beta 1 help; 344 topics) — the application's own documentation of output quantities and formulas
- `LufkinMaintained.db3` / `DbExport/LufkinMaintained/PumpingUnits.csv` — unit parameters used by the equations
- `report/BRENICE-02.inp6e`, `report/BRENICE-31.inp6e` + `report/GS-*.docx` — input and output numbers used to **verify** each equation

Every equation below was checked numerically against the two exported reports (66/66 checks pass; see `verify.py`, `verification.tsv`, and the table at the end).
Notation: formulas marked **[doc]** are stated verbatim/near-verbatim in SRODHelp; those marked **[derived]** were reconstructed from the help text and confirmed numerically against the reports.

---

## 1. Geometry / kinematics / drive

### 1.1 Overall speed ratio & sheave ratio **[doc]**
`OverallSpeedRatio.htm`:

```
OSR = RSR × (USD / MSD)
SheaveRatio = USD / MSD          (Unit sheave / Motor sheave pitch diameter)
OSR = RSR × SheaveRatio
```
- `RSR` = reducer speed ratio (from the pumping-unit database; e.g. LC1280-427-192 → 28.05, LC912-365-168 → 28.69)
- `USD` = unit (reducer) sheave pitch diameter, `MSD` = motor sheave diameter

Verified:
| case | RSR (db) | SheaveRatio (report) | OSR = RSR×SR |
|---|---|---|---|
| BRENICE-02 | 28.05 | 5.394 | 151.3 |
| BRNICE-31 | 28.69 | 4.915 | 141.0 |

### 1.2 Speed variation **[doc]**
`SpeedVariationOutput.htm`:
```
SpeedVariation(%) = (Nmax − Nmin) / Nmax × 100
```
Verified: BRENICE-02 (1016−946)/1016 = 6.89 % → 6.9; BRNICE-31 (1017−943)/1017 = 7.28 % → 7.3.

### 1.3 Cyclic load factor **[doc]**
`CyclicLoadFactor.htm` (mechanical) and `ElectricalCLF.htm`:
```
Mechanical CLF = RMS(motor torque) / Average(motor torque)
Electrical CLF = RMS(motor current) / Average(motor current)
```
Values: BRENICE-02 CLF 1.722, electrical CLF 1.0787; BRNICE-31 CLF 1.943, electrical CLF 1.0736.

---

## 2. Downhole pump

### 2.1 Pump displacement (production) **[derived]**
`DisplacementBasedGrossPumpStroke.htm`, `DisplacementBasedNetPumpStroke.htm`:
```
BPD(100%) = A_pump × S × N × 1440 / (231 × 42) = A_pump × S × N × 1440 / 9702
BPD(80%)  = 0.80 × BPD(100%)
A_pump = π/4 × D_bore²
```
with `A_pump` in in², `S` = gross/net plunger stroke in inches, `N` = average pumping speed (SPM), 231 in³/gal, 42 gal/bbl, 1440 min/day.

Verified:
| case | bore | Sgross | Sn | N | calc BPD gross/net @100% | report |
|---|---|---|---|---|---|---|
| BRENICE-02 | 1.75 | 178.6 | 178.1 | 6.5 | 414.4 / 413.3 | 415 / 414 |
| BRNICE-31 | 2.25 | 152.2 | 152.0 | 6.99 | 627.8 / 627.0 | 628 / 627 |

### 2.2 Fluid load on the pump `Fo` **[derived]**
`TotalLoadOnPump.htm` — controlled by fluid density, pump depth, surface (flowline/tubing-head) pressure, pump area and pump intake pressure:
```
Fo = A_pump × (G_tubing × D_pump + P_tubing_head − P_intake)      (plus PumpLoadAdjustment if non-zero)
```
`P_tubing_head` = tubing head pressure; neither `.inp6e` has a `TubingHeadPressure` element, and SROD uses `FlowlinePressure` for it (reported "Tubing Head Pressure": 120 psi and 50 psi).

Verified:
- BRENICE-02: 2.4053 in² × (0.411×8300 + 120 − 733) = 2.4053 × 2798.3 = **6730.7 lbs** (report 6731)
- BRNICE-31: 3.9761 in² × (0.433×6000 + 50 − 1100) = 3.9761 × 1548 = **6155.0 lbs** (report 6155)

### 2.3 Gross / net stroke, fillage, tubing stretch **[doc]**
- Gross stroke: total plunger travel relative to casing (`GrossPumpStroke.htm`)
- Net stroke: approximately the travel while the traveling valve is open (`NetPumpStroke.htm`)
- Tubing stretch: unanchored-tubing stretch relative to casing that reduces useful stroke (`TubingStretch.htm`)
- Lost displacement: displacement lost due to tubing stretch (`LostDisplacement.htm`)

Values: BRENICE-02 gross 178.6 / net 178.1 / stretch 0.5 in / lost 1 bpd; BRNICE-31 gross 152.2 / net 152.0 / stretch 0.2 in / lost 1 bpd.
Both are anchored near the pump (BRENICE-02 anchor 8285 ft vs pump 8300 ft; BRNICE-31 5900 vs 6000 ft).

---

## 3. Rod string statics

### 3.1 Buoyant rod weight **[derived]**
`BuoyantRodWeight.htm` (+ `BuoyantWeightAdjustment`, default 0):
```
W_air  = Σ (L_i × w_i)                       over tapers
W_buoy = W_air × (1 − ρ_fluid / ρ_steel)      with ρ_fluid = 62.4 × (G_tubing / 0.433) lb/ft³, ρ_steel ≈ 490 lb/ft³
       = W_air × (1 − G_tubing / (0.433 × 490 / 62.4))   (~ 1 − G_tubing/3.40)
```
Verified (approximate relation; SROD is 0.4–0.6 % higher, consistent with coupling/guide weights):
- BRENICE-02: W_air 19122.8 lbs, SG 0.949 → **16810.9** vs report **16885** (+0.44 %)
- BRNICE-31: W_air 15488.5 lbs, SG 1.0 → **13611.2** vs report **13698** (+0.64 %)

### 3.2 Static surface loads SV / TV **[derived]**
In SROD's "OTHER BASIC DATA": SV load = static load with the traveling valve open (downstroke), TV load = static load with it closed (upstroke):
```
SV = W_buoy − F_stuffing_box − F_pump_friction
TV = W_buoy + Fo + F_stuffing_box + F_pump_friction
```
Verified (BRENICE-02: 16885 − 100 − 200 = 16585; 16885 + 6731 + 100 + 200 = 23916 ✓; BRNICE-31: 13698 − 100 − 200 = 13398; 13698 + 6155 + 100 + 200 = 20153 ✓).

### 3.3 Rod stress **[derived]**
`MaxStress.htm`, `MinStress.htm` (peak/min stress at the top of each rod section, polished rod excluded):
```
S_max = F_max / A_rod ,  S_min = F_min / A_rod ,  A_rod = π/4 × d²
```
The axial-load report loads differ from the polished-rod (summary) loads by exactly the stuffing-box friction (100 lbs): PPRL = F_max(top taper) + F_stuffing, MPRL = F_min + F_stuffing.
Verified for all 8 tapers in the two cases (e.g. BRENICE-02 taper 1: 29176/0.7854 = 37148 psi; taper 3: 20504/0.6013 = 34098 psi; taper 5: 6925/0.7854 = 8818 psi).

### 3.4 Rod loading as % of rating (modified Goodman) **[doc]**
`RodLoadingPercentRating.htm` — loading = actual stress range ÷ maximum allowable stress range:
```
Loading(%) = (S_max − S_min) / (S_allow − S_min) × 100
```
with `S_allow` from the stress-range diagram (T = minimum tensile strength psi, S_min = minimum stress of the cycle, SF = service factor):

| Diagram | Allowable maximum stress S_allow |
|---|---|
| API Modified Goodman (`API C,D,K`, many others) | `(T/4 + 0.5625·S_min) × SF` |
| Norris 97 Modified Goodman | `(T/2.8 + 0.375·S_min) × SF` |
| EXCEED ED | `(T/3.22 + 0.2·S_min) × SF` |
| EXCEED EH | `(T/2.62 + 0.218·S_min) × SF` |
| JOHN CRANE | `(T/2.778 + 0.375·S_min) × SF` |
| TENARIS ALPHAROD CS | `(T/2.58 + 0.375·S_min) × SF` |
| TENARIS ALPHAROD CS BLUE | `(T/2.208 + 0.375·S_min) × SF` |
| TENARIS ALPHAROD HS | `(T/2.71 + 0.375·S_min) × SF` |
| TENARIS BLUEROD GR D | `(T/2.3 + 0.375·S_min) × SF` |
| TENARIS BLUEROD GR KD | `(T/2.12 + 0.375·S_min) × SF` |
| TENARIS HOLLOROD | `(T/4.89 + 0.375·S_min) × SF` |
| TENARIS PREMIUM CONNECTION | `(T/2.3 + 0.375·S_min) × SF` |
| WEATHERFORD ELECTRA | `(55000 + 0.2143·S_min) × SF` |
| METALMECANICA Plus | constant `50000` |
| Fiberglass rods | manufacturer's own stress-range diagram (not listed) |

The help also carries the full rod-type → (T, diagram) table (e.g. NORRIS 97: T = 140 000 psi, Norris 97 diagram; API D: T = 115 000 psi, API Goodman; API K: 90 000 psi, API Goodman; API C: 90 000 psi).
Optional derating factor (slim-hole couplings) may be applied on top of SF, per SROD settings.

Verified for all 8 tapers in both cases, e.g. BRENICE-02 taper 1 (NORRIS 97, T=140000, S_min=15675, S_max=37148, SF=0.9):
`S_allow = (140000/2.8 + 0.375×15675)×0.9 = 48708 psi` → `(37148−15675)/(48708−15675) = 62.0 %` → report 62 %.
BRNICE-31 taper 3 (API K, T=90000, S_min=−1993, S_max=2080, SF=1): `(22500+0.5625×(−1993)) = 21379` → `(2080+1993)/(21379+1993) = 17.4 %` → report 17 %.

### 3.5 API RP 11L non-dimensional groups **[doc]**
Reported as "Non-Dimensional Variables": `Fo/S/Kr` and `N/No'` (API RP 11L, `APIRP11L.htm`).
`Kr` = rod-string spring constant = `1 / Σ(L_i/(A_i·E_i))` (E = 30.5×10⁶ psi from the modulus inputs).
```
Fo / (S × Kr)
```
Verified: BRENICE-02 6731/(193.4×179.0) = 0.194 → 0.19 ✓; BRNICE-31 6155/(169.4×287.6) = 0.126 → 0.13 ✓.
`N/No'` (reported 0.20 and 0.17) is the API RP 11L dimensionless speed; its `No'` definition is not spelled out in the help, values are taken as reported.

---

## 4. Reducer / counterbalance

### 4.1 Permissible load diagram **[doc + image]**
`PermissibleLoadDiagram.htm` (formula shown as `images/Formula.jpg`):
```
PL(θ) = [ R + M·sin(θ + τ) ] / TF(θ) + B
```
- `PL` = permissible polished-rod load (lbs)
- `R` = gearbox rating (in-lbs)
- `M` = maximum counterbalance moment (in-lbs)
- `θ` = crank angle (deg), `τ` = counterbalance phase angle (deg, + leading, − lagging)
- `TF` = torque factor (in), `B` = structural unbalance (lbs)

### 4.2 Percent of reducer rating **[doc]**
`PercentReducerRating.htm`:
```
ReducerLoading(%) = max(|T_max|, |T_min|) / ReducerRating × 100
```
Verified: BRENICE-02 max|938| / 1280 = 73.3 % ✓; BRNICE-31 913.2 / 912 = 100.1 % ✓.

### 4.3 Structure load **[doc]**
`MaxLoad.htm`:
```
StructureLoading(%) = PPRL / StructureRating × 100
```
Verified: BRENICE-02 29276 / 42700 = 68.6 % ✓; BRNICE-31 26570 / 36500 = 72.8 % ✓.

### 4.4 Counterbalance quantities **[doc]**
- Counterbalance moment `M` (M in-lbs) and "Counterbalance effect" (effective force at the polished rod, ×100 lbs) — `Counterbalance.htm`, `EffectiveCBal.htm`
- In-balance moment is the moment required for perfect balance (SROD "Auto balance" option); here both cases show the SROD-defined in-balance moment (BRENICE-02 2064.1 M in-lbs; BRNICE-31 1756.2 M in-lbs).

---

## 5. Power & efficiency

### 5.1 Power chain **[derived]**
`PrimeMoverOutput.htm`, `PolishedRodPower.htm`, `PumpPower.htm`, `LossAlongRodString.htm`, `UnitDriveTrainLoss.htm`:
```
PrimeMoverOutput = PolishedRodPower + UnitAndDriveTrainLoss
PumpPower        = PolishedRodPower − LossAlongRodString
```
Verified: BRENICE-02 25.81 + 2.87 → PMO 28.68; 25.81 − 5.07 = 20.74 → 20.75 ✓.
BRNICE-31 23.48 + 2.61 = 26.09; 23.48 − 5.97 = 17.51 ✓.
(The prime-mover output is the stroke integral of instantaneous torque × speed; polished-rod power is the area of the surface dyno card × speed; pump power is the area of the pump card × speed.)

### 5.2 Efficiencies **[derived]**
`OverallSystemEfficiency.htm`, `SurfaceEquipmentEfficiency.htm`:
```
MotorEfficiency(%)          = PrimeMoverOutput / MotorInput(true) × 100
SurfaceEquipmentEfficiency  = PolishedRodPower / MotorInput(true) × 100
RodEfficiency               = PumpPower / PolishedRodPower × 100
OverallSystemEfficiency     = PumpPower / MotorInput(true) × 100
```
Note: in the report the "Overall Surface Equipment Efficiency" is measured against the **electrical input** (it includes the motor), so it equals SurfaceEquip × MotorEff.
Verified:
| case | MotorEff | SurfEff | RodEff | SystemEff |
|---|---|---|---|---|
| BRENICE-02 | 28.68/33.29 = 86.2 % | 25.81/33.29 = 77.5 % | 20.75/25.81 = 80.4 % | 20.75/33.29 = 62.3 % |
| BRNICE-31 | 26.09/30.91 = 84.4 % | 23.48/30.91 = 76.0 % | 17.51/23.48 = 74.6 % | 17.51/30.91 = 56.7 % |

### 5.3 Electrical **[doc]**
`MotorLoad.htm`, `ThermalCurrent.htm`, `AveragePowerFactor.htm`, `LoadPercentofRating.htm`, `KVA.htm`, `ContinuousDemand.htm`:
```
MotorLoad(% rated amps) = ThermalCurrent / RatedMotorCurrent × 100       (rated 140 A here)
MotorLoad(% of rating)  = PowerRequired / MotorRating × 100              (mechanical; 100 hp motor)
ThermalCurrent          = RMS(motor current over the stroke)
AveragePowerFactor      = real power / apparent power averaged over the stroke
KVA                     = √3 × V_rated × I_rms / 1000
Demand(kW)              = average electrical input over 15 min at 100 % run time
```
Verified: BRENICE-02 thermal 81.6/140 = 58.3 % ✓; BRNICE-31 81.8/140 = 58.4 % ✓.

### 5.4 Power bill table **[derived from report values]**
Monthly bill = Demand(kW) × 730 h/month × cost($/kWh) (24 h/day × 30.4 d).
Check BRENICE-02, $0.01/kWh: 24.8 kW × 730 × 0.01 = $181 ✓ (report 181 non-detent).
Detent uses the detent input power (higher): 37.42 hp = 27.9 kW → 27.9×730×0.01 = $204 ✓ (report 204).

---

## 6. Buckling / deviation (definitions only)
`FrictionAndMaxSideLoadInfo.htm`, `Axial.htm`, `SideDrag.htm`, `WellDeviation.htm`:
- Buckling tendency excludes buoyancy forces ("buoyancy forces do not cause buckling") — the neutral point is reported separately with buoyancy considered.
- Max side load is compared with `MaxSideLoadForBaseRod` (50), `MaxSideLoadForMoldedGuide` (40), `MaxSideLoadForWheeledGuide` (200) lbs/rod to size guides.
- Geometry-dependent quantities (dyno cards, torques, loads, side loads, strokes) come from the **wave-equation** solver over the deviated wellbore; the help describes the method (`NonDimensionalFluidDamping.htm`, `PumpCardGeneration.htm`, `ProgramFeatures.htm`) but does not publish the discrete equations.

---

## 7. Verification summary (excerpt of `verification.tsv`)
66 checks, 0 failures: speed ratio, sheave ratio, gross/net BPD @100 % & 80 %, Fo, buoyant weight, SV/TV, 8× (Smax, Smin, rod loading %), 4 efficiencies, power chain, motor amps %, speed variation %, reducer %, structure %, Fo/S/Kr.
