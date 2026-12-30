# GRoD 2.0 — Technical Engineering Handbook

A source-verified technical reference for **GRoD 2.0** (`grod/`), the offline sucker-rod pumping design, simulation, diagnostics, and counterbalance optimization studio inside **GRoD Suite**.

- **Interactive HTML Version:** Open `grod/handbook.html` (searchable, printable, dark/light theme, works 100% offline).
- **Reading the printed report:** [Engineering Report User Guide](GRoD_REPORT_USER_GUIDE.md) / [printable HTML](grod/report-guide.html) explains the report labels and walks through the ISIS-05 example.
- **Internal Calculation Units:** US Oilfield (`ft`, `in`, `lbf`, `psi`, `in-lbf`, `HP`, `BPD`, `deg F`).
- **Display Unit Systems:** US Oilfield (English), SI Metric, and Canadian (`units.js`).
- **Equipment Catalog:** 2,484 pumping units, 279 cranks, 305 master / 184 auxiliary counterweights, 174+ rod grades, 12 rod guides, 77 unit depth tables.
- **Runtime Mode:** 100% client-side offline PWA (cached by `sw.js`).

---

## Table of Contents

1. [How GRoD 2.0 Works — Application Overview](#1-how-grod-20-works--application-overview)
2. [End-to-End Calculation Pipeline & Architecture](#2-end-to-end-calculation-pipeline--architecture)
3. [Surface Pumping Unit Kinematics](#3-surface-pumping-unit-kinematics)
4. [3D Wellbore Deviation, Side Load, Drag & Rod Guides](#4-3d-wellbore-deviation-side-load-drag--rod-guides)
5. [1D Damped Rod-String Wave Equation Solver](#5-1d-damped-rod-string-wave-equation-solver)
6. [Gearbox Reducer Torque & Counterbalance](#6-gearbox-reducer-torque--counterbalance)
7. [Rod Fatigue Loading, Sinker Bars & Taper Design](#7-rod-fatigue-loading-sinker-bars--taper-design)
8. [API RP 11L Design Engine & Unit Optimizer](#8-api-rp-11l-design-engine--unit-optimizer)
9. [Prime Mover, Motor Slip & 3-Phase Electrical Analysis](#9-prime-mover-motor-slip--3-phase-electrical-analysis)
10. [Fluid PVT, Wellbore Pressures, Pump Capacity & IPR](#10-fluid-pvt-wellbore-pressures-pump-capacity--ipr)
11. [Inverse Gibbs Fourier Diagnostics & XDIAG Expert Rules](#11-inverse-gibbs-fourier-diagnostics--xdiag-expert-rules)
12. [Expert System Design Score & Guardrails](#12-expert-system-design-score--guardrails)
13. [Key Technical Points, Sign Conventions & Caveats](#13-key-technical-points-sign-conventions--caveats)
14. [Complete Output Parameter Dictionary](#14-complete-output-parameter-dictionary)

---

## 1. How GRoD 2.0 Works — Application Overview

*Source: `grod/index.html`, `grod/js/ui/wizard.js`, `grod/js/ui/app.js`*

**GRoD 2.0** is an offline-first browser engineering studio for designing, simulating, diagnosing, and optimizing sucker-rod pumping systems (beam pumps, Rotaflex, strap jacks, and hydraulic units). Every calculation executes locally in JavaScript with zero server dependency.

### 1.1 Two-Stage Workspace

- **Stage 1 — Guided Input Studio (Steps 0–5):** Step-by-step data entry with a live wellbore schematic, pre-check readiness badges, progressive disclosure, and mutual-exclusion locks (e.g., hydraulic mode disables beam-unit cranks and gearbox inputs).
- **Stage 2 — Results Command Center:** Executive KPI Scorecard, **Quick What-If Tweaker** (SPM, crank hole/stroke, CBal moment), **multi-section printable Engineering Report**, and **Interactive Diagnostics Studio** (8 tabs).

| Step | Screen | Key Inputs & Built-In Tools |
| :--- | :--- | :--- |
| `0` | **Start / Case Setup** | Blank case, 3 built-in presets (*Vertical Mark II 5,000 ft*, *Deviated Air-Bal 6,120 ft*, *Shallow + Flowline Hammer 1,285 ft*), or file import. |
| `1` | **Well & Survey** | Metadata, runtime (hr/day), Vertical vs. 3D Deviated mode, Shallow Big-Bore fluid inertia toggle, friction factors & side-load limits, poly-lined tubing (`mu/2`), synthetic build-and-hold generator, or pasted MD/Inc/Az survey. |
| `2` | **Pump & Fluid** | Pump depth (MD), plunger diameter, tubing size (API EUE 1.9"–5.5"), anchor depth, fillage mode (Complete / Incomplete / Gas Interference), gradients, pressures, plus **Auto-Calculate PIP** and **Auto-Calculate Tubing Gradient** drawers. |
| `3` | **Rod String** | Service factor, steel/FG joint lengths, guide settings, 6 design options (Specify, API Steel, Fiberflex, MMFG, Petro-Rod, GRoD Auto Balanced Steel), sinker-bar calculator, multi-taper editor (up to 10 tapers). |
| `4` | **Surface Unit & CBal** | Asset Profile filter bar, pumping unit catalog search (2,484 units), crank hole & stroke selector, CW/CCW rotation, 4-bar override (`A, C, I, P, K, R`), Air-Bal `Pmax/Pmin`, Auto Peak-Torque / Min-Energy / Actual CBal, and **4-Slot CBal Counterweight Drawer**. |
| `5` | **Drive & Speed** | Prime mover (NEMA D, NEMA B, Gas Engine, VFD, custom rated amps), 3 speed modes (*1: Input SPM*, *2: Desired BPD*, *3: By Sheaves/VFD*), motor-slip coupling toggle, electricity cost (cents/kWh), plus **Pump Capacity** and **Reservoir IPR** drawers. |

### 1.2 Two Operating Modes

1. **Forward Simulation (Design / Predictive):** Calls `runFullGRoDAnalysis(caseData)`. Solves the 1D damped wave equation from surface kinematics down to the pump to predict surface and downhole cards, loads, torque, power, rod fatigue, and production.
2. **Diagnostic Simulation (Measured-Card Mode):** Calls `runDiagnosticGRoDAnalysis(caseData, surfaceCardPts, measuredSpm)`. Ingests a real field surface dynamometer card, runs the **Inverse Gibbs Fourier solver** to reconstruct the downhole pump card, and maps the measured surface card directly into gearbox torque, rod loading, motor electrical, and scoring models.

### 1.3 Supported Import & Export Formats

| Category | Formats | Notes |
| :--- | :--- | :--- |
| **Well Cases (Import)** | `.inp6`, `.inp6e`, `.rsdx`, `.rsvx`, `.xddx`, `.rstx`, `.xdg`, `.rdg`, `.imp`, `.xml` | Native GRoD/SROD XML and Theta GSRoD/XDIAG XML/binary/INI files. |
| **Dynamometer Cards (Import)** | `.dyn`, `.dat`, `.tfr`, `.dns`, `.dynx`, `.xddx`, `.rstx`, `.xdg`, `.rdg`, `.csv`, `.txt` | Nabla/Lufkin, Delta-X, Dynostar binary, Theta ASCII/XML/binary, or 2-column CSV (`pos_in, load_lbf`). |
| **Counterbalance (Import)** | `.cbl`, `.cblx`, `.xblx`, `.xml` | 4-slot counterweight setup files inside the CBal drawer. |
| **Exports** | `.inp6 XML`, Cards CSV, XDIAG CSV, Print/PDF Report, Catalog JSON | Full round-trip case export, dyno curves, `xdiag-output1.csv`, and multi-section report. |

### 1.4 Shared Suite Database & Asset Profiles

Both GRoD 2.0 and GSDyno load the unified columnar catalog `db/suite-db.js` (`window.SuiteDB`) and `db/cbal-model.js` (`window.SuiteCBal`). **Equipment Scope Manager (Asset Profiles)** filters UI dropdowns non-destructively to a yard or field scope while keeping the full catalog available to solvers and imports. Out-of-profile selections remain active and display `(Not in profile)`. Custom catalog edits persist in `localStorage` under `grod_v02_custom_catalog`.

---

## 2. End-to-End Calculation Pipeline & Architecture

*Source: `grod/js/engine/engine.js`, `grod/js/offline/local-engine.js`*

UI values are normalized into internal US Oilfield units (`ft`, `in`, `lbf`, `psi`, `in-lbf`, `HP`, `BPD`, `deg F`). The orchestrator executes the following pipeline:

```text
FORWARD DESIGN / PREDICTION PIPELINE (runFullGRoDAnalysis)
  [0. Normalize Case] -> [1. Kinematics (180+720 pts)] -> [2. 3D Deviation (Min Curv + GoSub5190)]
                                                                   |
                                                                   v
  [5. Motor & Elec] <- [4. Torque & CBal (Golden-Sec)] <- [3. 1D Wave Solver (4+ cycles, CFL<=0.85)]
         |                                                         ^
         +--- (2nd Pass if Motor Slip ON: dt_i ~ 1/SPM_inst(i)) ---+
         |
         +--> [6. Rod Fatigue (26 StressMethod Rules + SF Matrix)]
         +--> [7. API RP 11L (Fc, F2-F7, FG/CF Poly, 2-14 SPM Sweep)]
         +--> [8. PVT, Pump Capacity & Reservoir IPR]
                        |
                        v
              [9. Expert Score (A+ to F) & multi-section report]

DIAGNOSTIC MODE (runDiagnosticGRoDAnalysis)
  [Measured Surface Card] -> [Inverse Gibbs Fourier (H<=12)] -> [XDIAG Cursor & 32-bit Rules]
                                                                          |
                                                                          v
                                              [Maps Measured Card into Steps 4-9]
```

### Engine Module Load Order

| Module | Responsibility |
| :--- | :--- |
| `grod/js/engine/apiTables.js` | Official API RP 11L dimensionless tables (`F2`, `f3`, `f4`, `f5`, `f6`, `f7`). |
| `grod/js/engine/units.js` | Unit conversions (English / Metric / Canadian), `.inp6/.inp6e` & `.rsdx/.rsvx` parsers, CSV dyno parser. |
| `grod/js/engine/gsrodData.js` | 174 Theta GSRoD rod grades, 12 rod guides, hardcoded composite weights, casing-tubing-plunger matrix, 77 unit depth tables. |
| `grod/js/engine/catalog.js` | Tubing, rod diameters, pumping unit/crank/counterweight catalogs, NEMA D/B & gas engine curves, SuiteDB merger, admin store. |
| `grod/js/engine/deviation.js` | Minimum Curvature 3D trajectory, DLS, `GoSub5190` tension/normal force, 3-pass friction linearization, rod guide recommender. |
| `grod/js/engine/kinematics.js` | 4-bar linkage (Conv / Mark II / Air Bal), Strap Jack, Rotaflex, Hydraulic kinematics, reducer torque, permissible load, golden-section CBal. |
| `grod/js/engine/fluidAndIpr.js` | Redlich-Kwong Z-factor, Vazquez-Beggs oil PVT, annulus gas-column PIP, plunger slippage, Vogel / Composite / Fetkovich IPR. |
| `grod/js/engine/rodAndApi.js` | 26 `StressMethod` fatigue laws, SF matrix, empirical equal-stress taper design, sinker-bar sizing, API RP 11L & unit optimizer. |
| `grod/js/engine/waveSolver.js` | 1D damped wave equation, stick-slip, gas Newton solver, fluid hammer, 1D fluid inertia, motor slip & electrical, Inverse Gibbs & XDIAG. |
| `grod/js/engine/engine.js` | Top-level orchestrator for `runFullGRoDAnalysis()` and `runDiagnosticGRoDAnalysis()`. |
| `grod/js/engine/expertSystem.js` | 6-category GSRoD design score, letter grade, `MaxRecSPM`, undertravel check, annular fluid velocity guardrail. |

---

## 3. Surface Pumping Unit Kinematics

*Source: `grod/js/engine/kinematics.js`, `db/README.md`*

GRoD 2.0 models six pumping unit types (`unitType`): `1` Conventional (Class I), `2` Mark II (Class III), `3` Air Balanced (Class III), `4` Rotaflex Long-Stroke Belt, `5` Strap Jack, and `6` Hydraulic / Pneumatic Constant-Velocity. Every cycle is sampled on **720 fine steps** (0.5 deg) for wave excitation and **180 report steps** (2 deg), aligned so index `0` is **Bottom Dead Center (BDC)**.

### 3.1 Beam Unit 4-Bar Linkage (`unitType = 1, 2, 3`)

Let `L1 = R` (crank radius), `L2 = K` (saddle-to-crankshaft diagonal), `L3 = C` (rear beam), `L4 = P` (pitman), `L5 = A` (front beam):

```text
beta    = theta * rotSign + (phase if Mark II / Air Bal, else 0)
V0      = sqrt(L1^2 + L2^2 +/- 2*L1*L2*cos(beta))      [+ Conv, - Front-Mounted]
V2      = arccos((V0^2 + L3^2 - L4^2) / (2*L3*V0))
V4      = atan2(L1*sin(beta)/V0, (L2 +/- L1*cos(beta))/V0)
psi_raw = V2 + V4 (Conv)  or  V2 - V4 (Mark II / Air Bal)
X(theta)= L5 * psi   [in]
WBF     = cos(psi_raw)                                 [+ curved-beam term if HG]
```

For units with an HG curved beam (`hgB > 0`, `hgD > 0`), `WBF` adds `sin(psi_raw) * hgB * sin(pi - psi_raw) / (hgB * cos(pi - psi_raw) + hgD)`.

### 3.2 Central-Difference Velocity, Acceleration & Torque Factor

With `dtheta = 2*pi/720` and `omega = 2*pi*SPM/60` rad/s:

```text
TF(theta)  = dX_in / dtheta = (X[k+1] - X[k-1]) / (2*dtheta)                [in/rad]
v(theta)   = (TF(theta) * omega) / 12                                       [ft/s]
a(theta)   = (omega^2 / 12) * (X[k+1] - 2*X[k] + X[k-1]) / dtheta^2        [ft/s^2]
alpha_beam = omega^2 * (psi[k+1] - 2*psi[k] + psi[k-1]) / dtheta^2         [rad/s^2]
```

### 3.3 Database Crank-Hole Stroke Formula (Conventional Units)

At build time (`tools/build-suite-db.mjs`), `unit.crankHoles` calculates exact conventional strokes for each crank pin radius `R` (`dimR1..dimR5`):

```text
Phi     = arcsin(I / K)
C_b     = arccos((C^2 + K^2 - (P + R)^2) / (2*C*K))
F(th)   = sqrt(R^2 + K^2 - 2*R*K*cos(th - Phi))
G(th)   = arccos((C^2 + F^2 - P^2) / (2*C*F)) - arcsin(R*sin(th - Phi) / F)
J(th)   = A * (C_b - G(th))
Stroke  = max over 0..360 deg of J(th)
```

### 3.4 Non-Beam Unit Geometries

- **Strap Jack (`unitType = 5`):** `R2 = sqrt(R^2 + K^2 - 2*R*K*cos(theta))`, `X = R + K - R2`, `lambda_u = atan2(R*sin(theta), K - R*cos(theta))`, `|TF| = K*sin(lambda_u)`.
- **Rotaflex Belt (`unitType = 4`):** `L_loop = 2*H_var + 2*pi*R_s`, `v_chain = L_loop / T`, semicircular sprocket reversals with centripetal acceleration `+/- v_chain^2 / R_s`, and drum torque factor `TF = (dx/ds) * (12*R_s)`.
- **Hydraulic / Pneumatic (`unitType = 6`):** Constant-velocity travel with asymmetric up/down split (`upFrac` clamped `0.2–0.8`), parabolic/cosine reversal ramps over the first and last **8%** of each half-stroke, effective `TF = (v_norm * S_in) / (2*pi)`, and `WBF = 1`.

---

## 4. 3D Wellbore Deviation, Side Load, Drag & Rod Guides

*Source: `grod/js/engine/deviation.js`*

When `wellDeviationType = 1` (Deviated mode), GRoD generates a 3D trajectory via the **Minimum Curvature Method**, inserts paired taper-boundary stations separated by `0.1 ft` to preserve hydrostatic shoulder jumps, and solves exact 3D curved-hole tension and normal side loads via `GoSub5190`.

### 4.1 Minimum Curvature Trajectory & Dogleg Severity

Using SROD parity constants `DEG2RAD = 0.0174532` and `3.142`:

```text
u_x = sin(I)*sin(A),   u_y = sin(I)*cos(A),   u_z = cos(I)
cos(psi) = u1 . u2,    psi = atan(sqrt(1 - cos^2(psi)) / cos(psi))
R   = dMD / psi        (straight segments use R = 1e6 ft)
DLS = 18000 / (3.142 * R)                                    [deg/100 ft]
d8  = (2*R*sin(psi/2)) / sqrt(2*(1 + cos(psi)))
dE  = d8*(u1x + u2x),  dN = d8*(u1y + u2y),  dTVD = d8*(u1z + u2z)
```

### 4.2 Hydrostatic Shoulder Forces & 3-Pass Friction Linearization

Deviated equilibrium uses **air weight** (`w_air`); buoyancy enters strictly through discrete hydrostatic shoulder/bottom forces:

```text
BF_k = (A_{k+1} - A_k) * (P_tbg + grad * TVD_k)              (A_{last+1} = 0 at pump)
FL   = 0.45 * MD_pump * A_p

Pass 0 (down, mu=0,    POM=-1): F_bot = BF_last          -> static true tension Loc_Force[j]
Pass 1 (up,   mu_eff,  POM=+1): F_bot = BF_last + FL     -> (T1, N1)
Pass 2 (up,   mu_eff,  POM=+1): F_bot = BF_last + 2*FL   -> (T2, N2)

c2 = (N2 - N1) / (T2 - T1),   c1 = N1 - c2*T1,   N(T) = c1 + c2*T
```

Effective friction is `mu_eff = mu_base * m_guide` (halved if poly-lined tubing is enabled), where guide ratio `m_guide` is `1.0` (bare), `1.5` (molded), `0.5` (wheeled), or `2.0` (other).

### 4.3 Curved-Hole Equilibrium (`GoSub5190`)

```text
Straight: N_tot = W*sin(I),   T_top = T_bot + POM*mu_eff*|N_tot| + W*cos(I)
Curved:   T_top = [T_bot*(1 + POM*mu_eff*q2) + POM*mu_eff*W*nz + W_dz/r] / (1 + POM*mu_eff*q1)
          N     = -T_top*q1 + T_bot*q2 + W*nz
          N_tot = sqrt(N^2 + N_comp^2)
          f_drag= mu_eff * |N_tot| / dMD
```

### 4.4 Rod Guide Selection Rules

- `SideLoad/Rod <= maxSideBase` (default `50 lbf/rod`) -> **Bare Rod** (0 guides).
- Else `n_m = ceil(SideLoad/Rod / guideSideLimit)` (default `40 lbf/guide`). If `n_m <= 6` -> **Molded Guide**.
- Else -> **Wheeled Guide**, `n_w = clamp(1..10, ceil(SideLoad/Rod / maxSideWheeled))` (default `200 lbf/guide`).

---

## 5. 1D Damped Rod-String Wave Equation Solver

*Source: `grod/js/engine/waveSolver.js`*

GRoD uses an explicit force-conserving 1D damped wave equation solver on `N_cells = clamp(40..90, round(L/80))` segments with **series-compliance averaging** across taper boundaries. It integrates at least **4 full pump cycles** to reach periodic steady state.

### 5.1 Acoustic Wave Speed, Buoyancy & CFL Stability

```text
WAVE_SPEED_CONST = 24.74,   WAVE_G = 24.74 / 0.7853982 = 31.50 ft/s^2
v_i    = 1000 * sqrt((24.74 * E_Mpsi * d_i^2) / w_i)         [ft/s]
k_cell = 1 / sum(ds / EA_s)                                  [lbf/ft per cell]
dt_CFL = (0.85 * dx) / (max(v_i) * max(dtRatio))             (substeps >= 240/cycle)
W_buoy = sum(w_i*L_i) - sum((A_i - A_{i+1})*(P_tbg + grad*TVD_i)) - A_bot*(P_tbg + grad*TVD_L) + W_adj
```

Carbon-fiber grades (VectorRod / Megalex) apply their catalog `waveSpeedOverride` (10,250 or 32,488 ft/s).

### 5.2 Interior Node Update & Deviated Coulomb Stick-Slip

```text
c     = (pi / 2) * (v_avg * D) / L                           (D = D_up or D_dn)
FFCTR = (WAVE_G * dt_n * dt_avg) / w_node,   r = dt_n / dt_{n-1}

u_i^trial = [(1 + r + c*dt_n)*u_i^n - r*u_i^{n-1} + (FFCTR/dx)*(k_i*(u_{i+1}^n - u_i^n) - k_{i-1}*(u_i^n - u_{i-1}^n))] / (1 + c*dt_n)
```

For deviated wells, Coulomb friction threshold is `F_fric = |mu_eff * (c1 + c2*T_tot)| * FFCTR / (1 + c*dt_n)`. If `|u_trial - u_n| <= F_fric`, the node **sticks** (`u_{n+1} = u_n`); otherwise it slips with friction opposing velocity.

### 5.3 Auto-Damping Calculator (`cJPred.CalcDamping`)

```text
V2 = (SPM * S_in) / 360
Fiberglass (SPM>=10, L>=6000): V4 = min(0.3447 + 0.12187*V2, 0.85)  [0.5 if V2 < 1.274]
Steel:                         V4 = max(0.05, 0.17789 * V2^-0.89166) [0.15 if V2 > 2.5]
c_damp = (pi * v_avg * V4) / (2 * L)
```

`c_damp` is reduced by `2.0 / 1.75 / 1.25 / 1.125` for depths `< 1500 / 2500 / 3500 / 4500 ft` and clamped to `0.5–2.0` (`1.35` CF). For hybrid FG + heavy steel bottom (`> 1,000 ft`, `> 1.62"` OD), dimensionless damping splits: `D_up *= 0.5`, `D_dn *= 1.5`.

### 5.4 Bottom Pump Boundary Conditions

- **Fluid Load:** `W_f = A_p * (P_tbg + grad*TVD_pump - PIP)`; `W_total = W_f + W_loadAdj`, plus quadratic drag `|G2| * v_up^2` on loaded upstroke (`pumpLoadCoeff`).
- **2nd-Order One-Sided Gradient:** Uses `k_eff = 1.5 * k_bot` and `u_ref = (4*u_{N-1} - u_{N-2})/3` only when the bottom two cells have matching `EA`; falls back to 1st-order across a sinker-bar jump to prevent checkerboard oscillation.
- **Unanchored Tubing Stretch:** `dL_tbg = 12 * W * L * |1 - L_anchor/L| / (EA)_tbg` (in). `TSADJ = 0.04` ensures an anchor between 96%–100% of pump depth retains a minimum 4% free fraction. Tubing stiffness is `k_tbg = W / (dL_tbg / 12)` (`1e9 lbf/ft` when anchored).
- **Full Pump:** Exact unilateral valve stick-slip using series stiffness `k_series = k_tbg * k_eff / (k_tbg + k_eff)` while `-F_pump <= F <= W_dyn`.
- **Incomplete Fillage / Fluid Pound:** Half-stroke travel gate (55% span) preserving inertial overtravel, cosine gas-expansion transition, and smooth cosine pound impact ramp.
- **Gas Interference (`GoSub5395`):** 12-iteration Newton-Raphson solver for polytropic gas + liquid compression in the barrel.
- **Flowline Fluid Hammer (`lengthFt > 10`) & 1D Fluid Inertia (`L < 4250 ft`, `d_p >= 2.0"`, full pump):** Couple tubing/flowline pressure waves into dynamic pump load.

### 5.5 Surface Load, Horsepower & Pump Displacement

```text
W1(t)    = W_buoy +/- F_sb + (EA_0 / dx)*(u1 - u0) * f_A     (f_A = 1.0 up, 0.87 dn, 0.70 w/ hammer)
PRHP     = |closed_integral(W1 dX_surf)| / (550 * T_cycle)
PumpHP   = |closed_integral(W_pump dX_pump)| / (550 * T_cycle)
PD_gross = 0.1166 * S_p,gross * SPM * d_p^2
PD_net   = 0.1166 * [(S_p,gross - dL_tbg) * fillFrac] * SPM * d_p^2
SV check = W_buoy - F_sb + W_buoyAdj - F_pump
TV check = W_buoy + W_f + F_sb + W_loadAdj + F_pump
```

---

## 6. Gearbox Reducer Torque & Counterbalance

*Source: `grod/js/engine/kinematics.js`, `db/cbal-model.js`*

### 6.1 Instantaneous Net Reducer Torque (in-lbf)

```text
T_rod(th) = (W1 - SU - W_beam * WBF) * TF(th)
T_art(th) = TF(th) * I_art * alpha_beam / (A / 12)^2         (I_art in slug-ft^2, beam units)
T_rot(th) = 12 * I_slow * (d_omega_crank / dt)               (when motor slip is coupled)
T_net(th) = T_rod + T_art + T_rot - T_cbal(th)
```

- **Beam / Strap:** `T_cbal(th) = M_cbal * sin(theta_crank + phase)`.
- **Air Balanced:** Adiabatic air compression with `gamma = 1.33`, `P_atm = 14.696 psia`.
- **Rotaflex:** Counterweight box inertia `TF * W_box * (1 - a / 32.174)`.

### 6.2 Counterbalance Optimizers (Golden-Section Search)

- **Auto Peak-Torque (`cbalOption = 0`):** 24 iterations of Golden-Section search (`lambda = 0.38196601125`) minimizing `max|T_net(theta)|`.
- **Minimum-Energy (`cbalOption = 2`):** 22 iterations minimizing cycle RMS normalized NEMA-D motor current (`effPu = 0.96`, `effDrive = 0.90`, inverted on regeneration):
  `I_norm = 0.53977238190458*T_m^2 + 0.023247167337514*T_m + 0.39841952575377`.
- **Actual / Existing (`cbalOption = 1`):** Uses supplied `actualCBal` (in-lbf) or air cylinder pressures alongside the optimal *IN BALANCE* benchmark.

### 6.3 Permissible Load, CLF & 4-Slot CBal Model

```text
W_perm(th) = min(W_struct, (T_GB,rated - T_cbe - T_art - T_rot)/TF(th) + SU + W_beam*WBF)  [|TF| > 3 in]
CLF        = sqrt(sum(T_net^2)/N) / (sum(T_net)/N)
P_motor    = (CLF * PRHP_tq) / (0.9 * 0.9)
CBE_90     = (M_cbal / |TF_90|) + SU                                                      [lbf]
M_total    = M_crank + sum_{k=1..4} [W_m,k * max(0, DCG_m - move_k) + W_a,k * max(0, DCG_a - move_k)]
```

In `db/cbal-model.js`, `move = 0` is the **outermost** position (maximum moment). Out-of-range moves (`< 0` or `> maxMove`) are returned and flagged rather than silently clamped.

---

## 7. Rod Fatigue Loading, Sinker Bars & Taper Design

*Source: `grod/js/engine/rodAndApi.js`, `grod/js/engine/catalog.js`*

GRoD tracks both **True Axial stress** (`F_true / A`, used for fatigue loading, excluding stuffing-box drag) and **Lubinski Effective stress** (`F_eff = F_true + P_hydro * A`, continuous across taper shoulders, used for buckling). Special cross-section overrides apply for **Sigma Lift** (`A_eff = 0.618 in^2`) and **Hollorod** (`d_eff = 1.322"`).

```text
% Loading = 100 * (s_max - s_min) / max(500, s_allow - s_min)   (or 100*s_max/s_allow for direct rules)
Optional Steel Derating (d > 1.0"): % Loading *= 1 + 0.04 * ((d - 1.0) / 0.125)
```

### 7.1 All 26 Theta GSRoD `StressMethod` Allowable Stress Equations

| ID | Method / Brand | Allowable Stress `s_allow` (psi) `[T = MTS, SF = Service Factor, s = s_min]` |
| :--- | :--- | :--- |
| `0` | API Standard (K, C, D) | `(0.25*T + 0.5625*s) * SF` |
| `1` | High Strength (Norris 96/97, Tenaris Plus/UHS) | `(T/2.8 + 0.375*s) * SF` |
| `2` | Corod Endura / SE | `(T/3.0 + 0.5625*s) * SF` |
| `3` | Weatherford Electra | `(55000 + 0.2143*s) * SF` |
| `4` | MGS Direct | `0.25*T*SF + 0.5625*s` (direct range/margin) |
| `5` | Fiberflex (FG, 7th-deg poly, `x=s/5000`) | `max(5000, 13756.4 + 9816.09x + 8892.61x^2 - 11380.1x^3 + 4828.34x^4 - 993.188x^5 + 100.304x^6 - 3.98389x^7)` |
| `6` | Norris FG (cubic poly, `x=s/5428.6`) | `19268 + 6152x - 964.2x^2 + 67.5x^3` |
| `7` | Durarod (FG, capped 30,000 psi) | `d<0.8125: 0.7s+17778 \| d<=1.125: 0.7s+20000 \| else: 0.625s+19400` |
| `8` | RibbonRod (direct) | `58,000` (`% = 100*s_max/58000`) |
| `9` | Fiberod (FG, 2-seg linear) | `s<=5000: s+22500 \| else: 0.25s+26250` |
| `10` | Tenaris / Metalmecanica (direct) | `50,000*SF` (`% = 100*s_max/(50000*SF)`) |
| `11` | Fiberod CCR | `12500 + 0.5*s` |
| `12` | Tenaris PC | `(T/2.3 + 0.375*s) * SF` |
| `13` | FlexRod (FG, 4-seg linear) | `<=5k: 2.2s+14k \| <=7k: 1.25s+18.75k \| <=12k: 0.5s+24k \| >12k: 0.21739s+27391.3` |
| `14` | FinalRod / Superod | `0.3125*s + 27500` |
| `15` | Fiberco (FG, 3-seg linear) | `<=5k: 2.1875s+14062.5 \| <10k: 0.9332s+20334 \| >=10k: 0.21336s+27532.4` |
| `16` | Tenaris BRKD | `(T/2.116 + 0.375*s) * SF` |
| `17` | VectorRod (CF, direct) | `144,962` (`% = 100*s_max/144962`) |
| `18` | Exceed (ED/EH) | `(T/2.61 + 0.218*s) * SF` |
| `19` | Megalex (CF) | `0.148*s + 119898` |
| `20` | JC FSR 200 (FG) | `0.35*s + 32500` |
| `21` | AlphaRod CS | `(T/2.576 + 0.375*s) * SF` |
| `22` | AlphaRod CS Blue | `(T/2.208 + 0.375*s) * SF` |
| `23` | AlphaRod HS | `(T/2.7095 + 0.375*s) * SF` |
| `24` | Tenaris Hollorod | `(T/4.89 + 0.375*s) * SF` (`d_eff = 1.322"`) |
| `25` | Sigma Lift (FG) | `(0.26*T + 0.35*s) * SF` (`A_eff = 0.618 in^2`) |
| `100` | Custom Straight Line | `(a_custom*T + b_custom*s) * SF` |

### 7.2 Equal-Stress Taper Design & Sinker Bar Sizing

Six design options: (1) Specify manually, (2) API Steel Code (e.g., 86, 76, 64), (3) Hybrid Fiberflex, (4) Hybrid MMFG Exrod, (5) Hybrid Petro-Rod/Durarod, and (6) Auto Balanced Steel. Auto sizing equalizes Goodman % loading across all tapers (up to 15 iterations; 25 ft steel joints, 37.5 ft FG joints) using acceleration factor `alpha = S_in * SPM^2 / 70500`.

```text
Required SB Weight:  W_sb = (0.433 * SG_eff * L * f_plunger) / 0.978   [lbf]
Iterative Length:    L_sb = (s_target*A_above + 0.5*F_pump - 0.5*2*nu*P_hydro*A_above) / [w_sb*(BF - alpha)]
```

Targets: **300–650 psi** (midpoint 475 psi, max 850 ft) above steel; **> 1,000 psi** (target 1,150 psi, max 1,225 ft) above fiberglass.

---

## 8. API RP 11L Design Engine & Unit Optimizer

*Source: `grod/js/engine/rodAndApi.js`, `grod/js/engine/apiTables.js`*

GRoD runs API RP 11L alongside the wave equation for side-by-side comparison, the **2–14 SPM sensitivity sweep**, and the automated unit/stroke/rod-string optimizer. Fiberglass and carbon-fiber strings replace the steel `F2` table with Theta GSRoD 2D quartic/quintic `Sp/S` polynomials.

```text
E_r   = sum(L_i * 12 / (E_i * A_i)) / L,      W_r = sum(L_i * w_i) / L
v_s   = sqrt(386.4 / (E_r * W_r))                                    [ft/s]
N/No  = (SPM * L) / (15 * v_s),               N/No' = (N/No) / F_c
Sk    = S_in / (E_r * L),                     F_o   = P_tbg*A_p + 0.34*SG*d_p^2*H_eff
S_p   = (Sp/S)*S_in - F_o*E_t*L,              PD    = 0.1166 * S_p * SPM * d_p^2
PPRL  = W_rf + F_o + c_u*(F1 - F_o),          MPRL  = W_rf - F2      (c_u = 1.0 Conv, 0.75 MkII, 0.9 Air)
PRHP  = 2.53e-6 * F3 * S_in * SPM,            BHP   = PRHP / eff_gb, NEMA-D HP = BHP / 0.65
```

- **Frequency Factor (`F_c`):** 25-iteration Newton-Raphson on the exact multi-taper tangent equation (up to 5 tapers).
- **Gearbox Efficiency (`eff_gb`):** API 5th-order polynomial in `%Load`, clamped to `45%–96%`.

---

## 9. Prime Mover, Motor Slip & 3-Phase Electrical Analysis

*Source: `grod/js/engine/waveSolver.js` (lines 1166–1406), `grod/js/engine/catalog.js` (lines 814–935)*

Models NEMA-D (high-slip), NEMA-B (normal-slip), and Gas Engine torque-speed curves at 50 Hz (380 V, 1,000 RPM synch) or 60 Hz (460 V, 1,200 RPM synch).

```text
OSR        = GR * (D_unitSheave / D_motorSheave)
I_total    = [J_crank + J_slow + GR^2*J_uSh + OSR^2*(J_mSh + J_rotor)] / 32.174
T_req,mtr  = T_net / (OSR * eff_step)        (eff_step = 0.90 motoring; 1/0.90 regenerating)
SPM_inst   = RPM_motor * (1 - beltSlip) / (OSR * drumRevsPerCycle)
kW         = +/- sqrt(3) * V * I * PF / 1000
kVAR       = sqrt(3) * V * I * sqrt(1 - PF^2) / 1000
```

- **Coupled Motor-Slip Pass:** When `considerMotorSlip` is ON, bisection solves instantaneous RPM at every crank angle, feeds `dt_i ~ 1/SPM_inst(i)` into a **second wave equation pass**, and adds `T_rot = 12 * I_slow * d_omega/dt`.
- **Detent vs. Non-Detent:** Non-detent integrates signed kW (credits regeneration); Detent clamps negative kW to zero (ratcheted meter).
- **Capacitor Sizing:** 4 stepped banks from `maxPF` up to target `0.95`: `kVAR_req = kW * [tan(acos(PF1)) - tan(acos(PF2))]`.
- **Efficiency Chain:** `eff_motor = P_PM,out / P_in`, `eff_surf = PRHP / P_in`, `eff_rod = PumpHP / PRHP`, `eff_sys = PumpHP / P_in`.
- **Cost Matrix:** Monthly bill = `avgKw * 729.6 hr/mo * rate * (runtime / 24)` and lifting cost (`$/bbl/1000 ft`) for `$0.01–$0.10/kWh`.

---

## 10. Fluid PVT, Wellbore Pressures, Pump Capacity & IPR

*Source: `grod/js/engine/fluidAndIpr.js`*

- **Redlich-Kwong Z-Factor:** Iterative cubic EOS (up to 30 damped steps, tol `1e-4`), `T_pc = 169.38 + 313.85*gamma_g - 460` (deg F), `P_pc = 756.8 - 131*gamma_g - 3.6*gamma_g^2` (psia).
- **Vazquez-Beggs Oil PVT:** Corrected gas gravity `gamma_gs`, bubble point `P_b` (or `R_sb`), `B_ob`, piecewise below-`P_b` oil shrinkage `B_o(PIP)`, `R_s(PIP)`, free gas `GOR - R_s`, and gas FVF `B_g`.

```text
grad_tbg   = [(1 - f_w)*gamma_o + f_w*gamma_w] * 62.4 / 144    [psi/ft],   gamma_o = 141.5/(API + 131.5)
PIP        = P_csg * [1 + 0.01*(FL/1000)^1.5] + (L_pump - FL) * grad_oil
q_slip     = (870 * C^1.52 * d_p * dP) / (mu * L_plunger)      [BPD]
q_freeGas  = (1 - eff_vent) * q_o * (GOR - R_s) * B_g / 5.61497 [BPD]
```

### Reservoir IPR Models

- **Vogel:** `q/AOF = 1 - 0.2*(Pwf/Pr) - 0.8*(Pwf/Pr)^2`; `PI = 1.8 * AOF / Pr`.
- **Composite (PI above `Pb` + Vogel below `Pb`):** Linear `q = PI*(Pr - Pwf)` for `Pwf >= Pb`, smoothly matched to Vogel below `Pb`.
- **Fetkovich Multipoint (OLS):** Fits `ln(1000*q) = ln(1000*C) + n*ln(Pr^2 - Pwf^2)` (`n` clamped `0.3–1.5`). Bisection solves operating `Pwf` and `PIP`.

---

## 11. Inverse Gibbs Fourier Diagnostics & XDIAG Expert Rules

*Source: `grod/js/engine/waveSolver.js` (lines 1436–2107)*

The measured surface dynamometer card is resampled onto **128 uniform points**, adjusted for stuffing-box friction (`-F_sb` upstroke, `+F_sb` downstroke), transformed via complex DFT up to **`H = 12` harmonics**, and propagated down every taper using hyperbolic transfer matrices:

```text
gamma_k = sqrt((-omega_k^2 + i*omega_k*c_eff) / v_s^2),   omega_k = k*omega,   c_eff = (pi*v_avg*D_avg)/(2*L)
U_bot,k = U_top,k * cosh(gamma_k*L_s) + (F_top,k / (EA*gamma_k)) * sinh(gamma_k*L_s)
F_bot,k = EA*gamma_k * U_top,k * sinh(gamma_k*L_s) + F_top,k * cosh(gamma_k*L_s)
```

Real arguments of `cosh`/`sinh` are clamped to `+/-15`. Damping is bounded to `0.03–0.55` (`0.25–0.55` for fiberglass). Special area overrides apply for Hollorod (`4161`) and Sigma Lift (`16399`). The reconstructed pump card defines the **cursor box** (`V1`, `V2`, `H3`, `H4`) and four valve events (`TVC`, `SVO`, `SVC`, `TVO`), with net stroke `V2 - V1` and fluid load `F_o = H3 - H4`.

### 11.1 XDIAG 32-Bit Diagnosis Mask

| Hex Bit | Decimal | Condition | Primary Trigger Logic |
| :--- | :--- | :--- | :--- |
| `0x00000001` | `1` | Full Pump | Apparent fillage >= 92% |
| `0x00000002` | `2` | Fluid Pound | Sharp downstroke drop (< 18% stroke width across 65%->25% `Fo`) |
| `0x00000004` | `4` | Gas Interference | Gradual downstroke drop (>= 18% stroke width & >= 12% slope) |
| `0x00000800` | `2048` | Rod-Tubing Friction | Card roughness index > 0.045 (or > 0.035 if deviated) |
| `0x00002000` | `8192` | Malfunctioning Anchor | Anchor flagged ON yet stretch slope > max(2.5", 4% `Sp`) |
| `0x00004000` | `16384` | Worn Barrel / Slippage | Measured production < 70% of downhole displacement |
| `0x10000000` | `268435456` | Gas Lock (with bit 4) | Apparent fillage < 10% with gas expansion curve |
| `0x20000000` | `536870912` | Hitting Up / Down | Sharp load spike in top 5% or sharp drop in bottom 5% of stroke |
| `0x40000000` | `1073741824` | Parted Rod / Zero Load | `Fo < 350 lbf` and total pump load span < 600 lbf |

---

## 12. Expert System Design Score & Guardrails

*Source: `grod/js/engine/expertSystem.js`*

Overall score is an equally weighted average of 6 categories (`totalScore = sum / 600`). Grades: **A+** (>=95%), **A** (>=92%), **A-** (>=90%), **B+** (>=85%), **B** (>=80%), **B-** (>=75%), **C** (>=65%), **D** (>=60%), **F** (<60%).

| Category | Optimal Range (97–100 pts) | Warning / Overload Cutoffs |
| :--- | :--- | :--- |
| **Gearbox Loading** | 70%–95% (peak 100 at 80–85%; Hydraulic = 100) | < 70% underloaded; > 100% overloaded (0 pts > 135%). |
| **Structure Loading** | 70%–95% of API structure rating | < 70% lightly loaded; > 100% overloaded (0 pts > 120%). |
| **Max Rod Fatigue** | 70%–95% of Goodman/brand limit | < 70% oversized; >= 95% warns; >= 120% = 0 pts. |
| **Bottom Min Stress** | Steel: 300–650 psi (<1,000 ft exempt); FG: > 1,000 psi | Compression (<= 0 psi) warns strongly; FG <= 50 psi = 0 pts. |
| **System Efficiency** | >= 45% (100 pts), 42%–45% (95 pts) | < 40% warns; < 25% = 20 pts. |
| **Min Polished Rod Load** | MPRL >= 200 lbf | < 200 lbf warns; < 0 lbf (rod float/compression) = 0 pts. |

### Automated Guardrails

- **Max Recommended SPM (`calcMaxRecSPM`):** `SPM_max = 39.04 - 0.347*S + 0.00171*S^2 - 3.15e-6*S^3`, scaled by unit factor (`0.90` beam, `0.75` strap jack; Rotaflex/Hydraulic = `4.5`), `x 1.25` for FG/CF rods, and `x 1.10` when fluid inertia is active.
- **Excessive Undertravel:** Warns if `Fo/Sk >= 0.675`, `N/No' >= 0.98`, or paired bands (`0.60/0.70`, `0.55/0.50`, `0.50/0.45`, `0.40/0.375`).
- **Annular Fluid Velocity:** Warns if `v_ann > 6.5 ft/s` (pin-equivalent coupling OD vs tubing ID).
- **Safety Floors:** MPRL floor (`50 lbf` < 2,000 ft; `100 lbf` deeper); Lubinski triaxial buckling warning above `100 lbf`.

---

## 13. Key Technical Points, Sign Conventions & Caveats

1. **Downward-Positive Displacement & Tension-Positive Force:** `u = 0` is static buoyant equilibrium and **+u points downward**. At surface, `u[0] = strokeFt - posFt(t)`. Dynamic force `F_dyn = EA*(du/dx)` is positive in **tension**.
2. **True Axial vs. Lubinski Effective Axial Force:** Taper shoulders produce a step jump in `F_true` equal to `(A_upper - A_lower)*P_hydro`, whereas `F_eff = F_true + P_hydro*A` is continuous. GRoD interpolates `F_eff` across taper boundaries, converts back to `F_true` for fatigue, and flags Lubinski buckling where `F_eff < -1 lbf`.
3. **Taper-Length Reconciliation:** Minor mismatches between the sum of taper lengths and pump depth are absorbed into the **top taper** rather than rescaling lower tapers.
4. **Sinker-Bar Checkerboard Guard:** The 2nd-order one-sided bottom gradient turns off automatically when the bottom two cells have mismatched `EA` (e.g., short sinker bar above pump).
5. **Legacy SROD Numerical Parity:** Deviation calculations intentionally retain `DEG2RAD = 0.0174532` and `3.142` in DLS (`18000 / (3.142 * R)`).
6. **Constant-Speed vs. Coupled Motor Slip:** Disabling motor slip fixes mechanical speed at `avgRPM` while still evaluating electrical draw along the torque-speed curve. Enabling it triggers a full second wave pass.
7. **Unclamped Counterweight Moves:** In `SuiteCBal`, `move = 0` is the **outermost** position (max moment). Moves `< 0` or `> maxMove` are returned with warnings rather than silently clipped.
8. **Wave Equation vs. API RP 11L:** API RP 11L assumes beam/sinusoidal motion, full pumpage, vertical wells, and steel tables; it omits fluid pound, gas interference, deviation drag, and motor-slip coupling.
9. **Exact Display Unit Conversion Factors (`units.js`):** `1 ft = 0.3048 m`, `1 in = 25.4 mm`, `1 psi = 6.894757 kPa`, `1 lbf = 4.448222 N = 0.4448222 daN`, `1 M in-lbf = 0.1129848 kN-m`, `1 HP = 0.746 kW`, `1 bbl = 0.1589873 m^3`, `1 lb-ft^2 = 0.04214011 kg-m^2`.

---

## 14. Complete Output Parameter Dictionary

| Parameter / Key | Category | Units (EN / SI) | Engineering Meaning & Target |
| :--- | :--- | :--- | :--- |
| `pprl` | Wave & Stroke | lbf / kN | Peak Polished Rod Load. Target: 70%–95% of structure rating. |
| `mprl` | Wave & Stroke | lbf / kN | Minimum Polished Rod Load. Keep >= 200 lbf to avoid rod float. |
| `buoyantRodWeight` | Wave & Stroke | lbf / kN | Static hanging rod weight in fluid (`Axial[1]` when deviated). |
| `airRodWeight` | Wave & Stroke | lbf / kN | Dry weight of full rod string (including guides if enabled). |
| `fluidLoadWf` / `fluidLoadW` | Wave & Stroke | lbf / kN | Net differential fluid load (`Wf`) and adjusted total fluid load (`W`). |
| `svLoad` / `tvLoad` | Wave & Stroke | lbf / kN | Expected Standing-Valve and Traveling-Valve check loads. |
| `surfaceStrokeIn` | Wave & Stroke | in / mm | Total polished rod stroke (`S`) from BDC to TDC. |
| `grossPumpStrokeIn` | Wave & Stroke | in / mm | Total downhole plunger stroke (`max u - min u`). |
| `netPumpStrokeIn` | Wave & Stroke | in / mm | Liquid-producing stroke: `(grossPumpStroke - tubingStretch) * fillFrac`. |
| `plungerOvertravelIn` | Wave & Stroke | in / mm | `Sp_gross - S_surf`. Positive = overtravel; negative = undertravel. |
| `tubingStretchIn` | Wave & Stroke | in / mm | Unanchored cyclic tubing stretch (`0` when anchored at pump). |
| `lostDisplacementBPD` | Wave & Stroke | BPD / m3/d | Production lost to unanchored tubing breathing. |
| `spacingGuideIn` | Wave & Stroke | in / mm | Minimum suggested bottom clearance: `round(tubingStretch + 0.5)`. |
| `staticRodStretchIn` | Wave & Stroke | in / mm | Elastic rod elongation from static fluid load `Wf`. |
| `prhp` / `pumpHP` | Wave & Stroke | HP / kW | Polished Rod HP and Downhole Pump HP from closed card area integrals. |
| `lossAlongRodStringHP` | Wave & Stroke | HP / kW | Dissipated power along rod string (`PRHP - PumpHP`). |
| `rodEfficiencyPct` | Wave & Stroke | % | Rod mechanical efficiency: `100 * PumpHP / PRHP`. |
| `grossCapacityBPD` | Wave & Stroke | BPD / m3/d | Full theoretical displacement at 100% fillage. |
| `totalLiquidBPD` / `bopd` / `bwpd` | Wave & Stroke | BPD / m3/d | Net liquid, oil, and water displacement. |
| `fillagePct` | Wave & Stroke | % | Pump barrel liquid fillage fraction (`x100`). |
| `pumpMaxLoad` / `pumpMinLoad` | Wave & Stroke | lbf / kN | Peak and minimum downhole plunger loads. |
| `peakTorqueMInLbf` | Torque & CBal | M in-lbf / kN-m | Peak absolute net reducer torque (thousands of in-lbf). |
| `minTorqueM` | Torque & CBal | M in-lbf / kN-m | Most negative (regenerative) gearbox torque. |
| `peakUpstrokeM` / `peakDownstrokeM` | Torque & CBal | M in-lbf / kN-m | Peak positive upstroke (`TF >= 0`) and downstroke (`TF < 0`) torques. |
| `reducerLoadingPct` | Torque & CBal | % | Peak torque / API gearbox rating (`x100`). Target: 70%–95%. |
| `effectiveCBalK` / `optimizedCBalM` | Torque & CBal | M in-lbf / kN-m | Active CBal moment vs. peak-torque Golden-Section optimum. |
| `minEnergyCBalK` | Torque & CBal | M in-lbf / kN-m | Optimal CBal moment minimizing RMS NEMA-D motor current. |
| `cbeLbs` / `cbe90ExistLb` / `cbe90BalLb` | Torque & CBal | lbf / kN | Counterbalance effect at peak TF and 90 deg crank angle. |
| `rmsTorqueM` / `clf` | Torque & CBal | M in-lbf / — | RMS torque and Cyclic Load Factor (`T_RMS / T_avg`). |
| `xdiagBalanceTier` | Torque & CBal | text | Good (<=2%), Slightly Out (<=6%), Out (<=20%), Severely Out (>20%). |
| `xdiagGearboxTier` / `xdiagStructureTier` | Torque & CBal | text | Tiered overload classification for gearbox and structure. |
| `smax` / `smin` | Rods & Buckling | psi / MPa | Max and min True Axial stress at top of each taper. |
| `sAllow` | Rods & Buckling | psi / MPa | Allowable stress from the taper's `StressMethod` rule. |
| `loadingPct` / `maxLoadingPct` | Rods & Buckling | % | Fatigue utilization percentage. Target: 70%–95%. |
| `effSmax` / `effSmin` / `effLoadingPct` | Rods & Buckling | psi, % | Effective-stress equivalents including hydrostatic `P_hydro*A`. |
| `minStressBottomPsi` | Rods & Buckling | psi / MPa | Min true stress at bottom of taper (target 300–650 steel, >1,000 FG). |
| `sfMatrix` | Rods & Buckling | % table | Loading % across SF 1.0–0.5 for API C/K, API D, and Norris 97. |
| `maxBucklingLb` / `maxBucklingMD` | Rods & Buckling | lbf, ft | Peak Lubinski compressive buckling force (`F_eff < -1`) and depth. |
| `bucklingStartMD` / `neutralPoint` | Rods & Buckling | ft / m | Shallowest dynamic buckling depth and static neutral point. |
| `maxDLS` / `maxInc` | Deviation | deg/100ft, deg | Maximum wellbore dogleg severity and inclination to pump depth. |
| `maxSideLoadPerRod` | Deviation | lbf / daN | Peak normal contact force per rod joint. |
| `maxDragLb` | Deviation | lbf / kN | Cumulative Coulomb friction drag from surface to pump. |
| `moldedCount` / `wheeledCount` | Deviation | count | Recommended molded and wheeled rod guide counts. |
| `buckledFootage` | Deviation | ft / m | Total MD footage where static effective axial force is compressive. |
| `osr` / `sheaveRatio` | Motor & Elec | ratio | Overall Speed Ratio and belt sheave ratio. |
| `avgKw` / `avgKwDetent` | Motor & Elec | kW | Non-detent (regenerative credit) vs. Detent (ratcheted) input kW. |
| `peakKw` / `peakRegenKw` | Motor & Elec | kW | Peak motoring input power and peak regenerating power. |
| `rmsAmps` / `peakAmps` | Motor & Elec | A | RMS line current (thermal sizing) and peak instantaneous current. |
| `avgPF` / `maxPF` / `minPF` | Motor & Elec | — | Average, maximum, and minimum cycle power factor. |
| `kva` / `kvarRequired` | Motor & Elec | kVA / kVAR | Apparent power and fixed capacitor size required for 0.95 PF. |
| `elecCLF` | Motor & Elec | — | Electrical Cyclic Load Factor (`I_RMS / I_avg`). |
| `kwhPerDay` / `dailyCostUSD` / `monthlyBillUSD` | Motor & Elec | kWh, $ | Daily energy and electricity cost scaled by runtime and tariff. |
| `speedVariationPct` | Motor & Elec | % | Crank speed droop: `100*(SPM_max - SPM_min)/SPM_max`. |
| `motorLoadPct` | Motor & Elec | % | Motor thermal loading: `100*I_RMS/I_rated`. |
| `motorEffPct` / `surfaceEquipEffPct` / `overallSystemEffPct` | Motor & Elec | % | Motor, surface (`PRHP/Pin`), and wire-to-liquid efficiency (`PumpHP/Pin`). |
| `bubblePointPsi` / `boAtPip` / `rsAtPip` / `zPip` / `bg` | PVT / IPR | psi, RB/STB, SCF/STB | Vazquez-Beggs oil PVT and Redlich-Kwong gas properties at PIP. |
| `slippageBPD` / `freeGasBPD` | PVT / IPR | BPD / m3/d | Plunger leakage and unvented free gas entering the barrel. |
| `requiredPumpCapacityBPD` / `apparentEffPct` | PVT / IPR | BPD, % | Required total downhole displacement and apparent volumetric efficiency. |
| `aof` / `pi` / `operatingPwf` / `operatingPip` | PVT / IPR | BPD, BPD/psi, psi | Absolute Open Flow, Productivity Index, and nodal operating pressures. |
| `fetkovichC` / `fetkovichN` | PVT / IPR | coeff, exp | Multipoint OLS Fetkovich coefficient and exponent. |
| `Fc` / `N_No` / `N_Nop` / `Fo_Sk` / `Sk` | API RP 11L | — / lbf | Dimensionless frequency factor, speed ratios, fluid ratio, spring load. |
| `sp` / `pd` / `pprl` / `mprl` / `ptMInLbf` / `cbe` | API RP 11L | in, BPD, lbf, M in-lbf | API RP 11L predicted stroke, displacement, loads, torque, and CBE. |
| `prhp` / `bhp` / `nemaD_HP` / `effGb` | API RP 11L | HP, % | API PRHP, brake HP, NEMA-D HP (`BHP/0.65`), and gearbox efficiency. |
| `V1` / `V2` / `H3` / `H4` | Gibbs & Score | in / lbf | Pump card cursor-box lines defining net stroke and fluid load. |
| `valveEvents` (`tvc`, `svo`, `svc`, `tvo`) | Gibbs & Score | `{posIn, load}` | Detected Traveling/Standing Valve close and open coordinates. |
| `xdNetProductionBPD` / `xdPipFromLinesPsia` | Gibbs & Score | BPD, psia | Downhole inferred production rate and intake pressure from `Fo`. |
| `cardRoughness` / `hittingUp` / `hittingDown` | Gibbs & Score | — / bool | Surface oscillation roughness index and plunger tagging flags. |
| `diagnosisMask` / `expertMessages` | Gibbs & Score | 32-bit int / list | XDIAG fault bitmask (Ch. 11.1) and tiered engineering advisories. |
| `totalScorePct` / `grade` | Gibbs & Score | % / A+–F | Overall Expert System design score across 6 equal categories. |
| `maxRecSpm` / `fluidVelocityFtS` | Gibbs & Score | SPM / ft/s | Max recommended speed and annular velocity (limit: `6.5 ft/s`). |

---

*GRoD Suite — Petroleum Engineering Toolkit by Gamal Salama*
