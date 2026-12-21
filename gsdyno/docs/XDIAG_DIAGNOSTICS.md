# Theta XDIAG — Diagnostic Algorithms, Solvers & Expert Rules Reference

> **Scope & Provenance:** Reverse-engineered directly from the Theta XDIAG managed binaries (`XDIAG.exe`, `CBFile.dll`, `Theta.Shared.dll`, `Theta.Shared.VB.dll`, `TLocalization.dll`) and bundled documentation/resources without modification to any original workspace file. All symbols, constants, bitmasks, thresholds, and equations reflect exact observed code behavior.

---

## 1. Inverse Wave Equation & Forward/Deviated Rod String Solver

### 1.1 Orchestration & Coordinate / Sign Conventions

* **Orchestrator:** `XDIAG.DiagMgr::DiagManager()` drives the diagnostic sequence:
  1. `DiagSetupSurfaceCard()` + `kinemat::MakeSurfaceDyno()` (or kinematic replacement/phase correction).
  2. `PumpCard::CalcPumpCard(0, 0)` (Everitt–Jennings / Gibbs damped wave inversion).
  3. `detect::DetectRodPart()`, `detect::DetectTubingMovement()`, `detect::DiagnosePumpCardDownstroke()`, `detect::DiagnosePumpCardUpstroke()`.
  4. Iterative rod-tubing friction calibration (`DetectRodTubingFriction`) and optional forward finite-difference verification (`MJPred::RunJPred` -> `TEImpred` / `MImpred` when deviated wellbores or XDIAG-D accuracy mode is active).
  5. `SetLines::SetTheLines()` -> `MakeDiag::MakeDiagnosis()` -> `DiagMgr::RunTorqueAnalysis()`.

* **Units & Sign Conventions:**
  * Surface position `SurfPos[i]` is stored in **inches** (`0` at bottom of stroke, upward-positive).
  * Internally inside `XDIAG.PumpCard::DownWave_Original` / `XDIAG.MWDown::DownWave`, surface displacement is converted to **downward-positive feet**:
    $$u(0, t_i) = -\frac{\text{SurfPos}[i]}{12.0} \quad (\text{ft})$$
  * Reconstructed pump position is converted back to **upward-positive inches** and zero-referenced to bottom dead center:
    $$\text{PumpPos}[i] = -12.0 \cdot u(L_{\text{total}}, t_i) - \min_k\left(-12.0 \cdot u(L_{\text{total}}, t_k)\right)$$
  * Loads `SurfLoad[i]` and `PumpLoad[i]` are in **lbf** (upward tension positive).
  * Cycle period and angular frequency:
    $$T = \frac{60}{\text{SPM}} \ (\text{s}), \qquad \omega = \frac{2\pi}{T} \ (\text{rad/s})$$
  * **Stuffing Box Friction (`StuffingBoxFriction`, lbf):** Applied in `PumpCard::CalcPumpCard` *before* downward wave propagation:
    $$F_{\text{surf,adj}}[i] = \begin{cases} \text{SurfLoad}[i] - F_{\text{SB}}, & i < \text{NtstepsUpstroke} \ (\text{upstroke}) \\ \text{SurfLoad}[i] + F_{\text{SB}}, & i \ge \text{NtstepsUpstroke} \ (\text{downstroke}) \end{cases}$$

---

### 1.2 Inverse Wave Equation (`XDIAG.PumpCard::DownWave_Original`, `Wstring`, `XDIAG.MWDown::DownWave`)

XDIAG solves the 1-D damped wave equation in the **frequency domain** using a **12-harmonic Fourier series** (`NFourCoeff = 12`).

1. **Fourier Decomposition of Surface Load & Displacement:**
   * Discrete time steps $t_i$ (for variable-speed hydraulic/VFD or uniform crank steps) use periodic trapezoidal time weights:
     $$\Delta t_i = \frac{t_{i+1} - t_{i-1}}{2}$$
     (with periodic wraparound at $i=0$ and $i=N_t-1$).
   * DC (0th-order) components $\sigma_0 = F_0$ (mean adjusted surface load) and $\nu_0 = u_0$ (mean downward-positive displacement in ft), plus harmonic coefficients $n = 1 \dots 12$:
     $$\text{Load}(0, t) = \frac{\sigma_0}{2} + \sum_{n=1}^{12} \left[\sigma_n \cos(n\omega t) + \tau_n \sin(n\omega t)\right]$$
     $$u(0, t) = \frac{\nu_0}{2} + \sum_{n=1}^{12} \left[\nu_n \cos(n\omega t) + \delta_n \sin(n\omega t)\right]$$

2. **Damping Handling (Inverse Solver vs. Directional Forward Solver):**
   * `PumpCard::DownWave_Original`: Uses a single effective scalar damping factor `DampCoeff = xdg.Friction / 10.0` (where `xdg.Friction` is calibrated iteratively via `DetectRodTubingFriction`).
   * `MWDown::DownWave`: Averages upstroke and downstroke friction:
     $$c_{\text{avg}} = \frac{\text{UpstrokeFriction} + \text{DownstrokeFriction}}{2}$$
     If the rod string contains fiberglass (`HasFG()`), each directional friction input is clamped to $\ge 0.5$ before averaging.
   * **Asymmetric upstroke vs. downstroke damping and deviated Coulomb friction** are modeled directly in the **time-domain implicit forward solver** (`XDIAG.TEImpred`), used when calibrating surface card matches and friction in deviated or accuracy runs (`SETUP_UseImpred`).

3. **Rod Taper Propagation (`PumpCard::Wstring`):**
   For each taper section $k = 1 \dots \text{NumRods}$ with length $L_k$ (ft), modulus $E_k$ (psi), density $\rho_k$ ($\text{lb/ft}^3$), diameter $d_k$ (in), and area $A_k$ ($\text{in}^2$):
   * **Special Rod Grade Rules:**
     * `Grade == 4161`: effective wave diameter forced to $1.322\text{ in}$ during wave propagation, restored to $1.9\text{ in}$ afterward.
     * `Grade == 16399`: effective area fixed to $A = 0.618\text{ in}^2$.
   * **Wave Velocity ($a_k$, ft/s):**
     $$a_k = \sqrt{\frac{144 \cdot g \cdot E_k}{\rho_k}} = \sqrt{4632.48 \cdot \frac{E_k}{\rho_k}}$$
   * **Harmonic Attenuation & Phase Constants ($n = 1 \dots 12$):**
     $$v_{15} = \frac{n \omega}{a_k \sqrt{2}} \quad (\sqrt{2} = 1.4142135), \qquad v_{16} = \sqrt{1 + \frac{\text{DampCoeff}}{n \cdot \omega^2}}$$
     $$\alpha_n = v_{15}\sqrt{v_{16} + 1}, \qquad \beta_n = v_{15}\sqrt{v_{16} - 1}$$
   * For section length $L_k$ and axial stiffness $EA_k = E_k A_k$, the top-of-section Fourier displacement $(\nu_n, \delta_n)$ and force $(\sigma_n, \tau_n)$ are transferred to the bottom of section $k$ using $\cos(\alpha_n L_k)$, $\sin(\alpha_n L_k)$, $\cosh(\beta_n L_k)$, and $\sinh(\beta_n L_k)$.
   * **DC Load & Static Stretch per Taper:**
     $$u_0 \leftarrow u_0 + \frac{L_k^2 \rho_k}{288 E_k} + \frac{F_0 L_k}{E_k A_k}, \qquad F_0 \leftarrow F_0 - L_k w_{\text{rod}, k} + F_{\text{buoy}, k}$$
     * **Taper Transition Buoyancy Force ($k < \text{NumRods}$):** Whenever $A_k > A_{k+1}$, XDIAG computes the hydrostatic shoulder force at cumulative taper depth $D_k = \sum_{j=1}^k L_j$:
       $$F_{\text{buoy}, k} = (A_k - A_{k+1}) \left( \frac{62.4 \cdot \gamma_f \cdot D_k}{144} + P_{\text{tbg}} \right)$$
     * **Bottom Force Adjustment (`PumpCard::CalcBotForce`):** If `Not xdg.gbIncludeBuoyancy`, XDIAG adds the full net buoyancy back onto `RLoad[NumRods, t]` at the pump so the downhole card reflects true plunger load rather than buoyant rod weight:
       $$F_{\text{bot}} = \sum_{k=1}^{\text{NumRods}-1} 0.433\,\gamma_f\,D_k\,(A_k - A_{k+1}) + 0.433\,\gamma_f\,D_{\text{pump}}\,A_{\text{NumRods}}$$

---

### 1.3 Forward Implicit / Deviated Solver & Friction (`XDIAG.TEImpred`, `XDIAG.MImpred`)

When deviated wellbore surveys, directional damping, or accuracy checks are active, XDIAG runs the implicit time-domain finite-difference solver (`TEImpred::calc_rod`, `TEImpred::calc_sim`) using a **tridiagonal Thomas algorithm**:

* **Directional Viscous Damping (`TEImpred::calc_rod`):**
  $$c_{\text{up},k} = \frac{\pi \cdot \text{dimless\_damp\_up}_k}{2 L_{\text{total}}} \sqrt{4633.0632 \cdot \frac{E_k}{\rho_k}}, \qquad c_{\text{dn},k} = \frac{\pi \cdot \text{dimless\_damp\_dn}_k}{2 L_{\text{total}}} \sqrt{4633.0632 \cdot \frac{E_k}{\rho_k}}$$
  Applied conditionally per element at each step based on `old_velocity > 0` vs `old_velocity <= 0`.
* **Deviated Wellbore Dogleg & Coulomb Side-Load Drag (`TEImpred::calc_sim`):**
  Triggered when `r_e[n].tan.z < 1` or `r_e[n].dog > 0`:
  $$F_{\text{dog},n} = \sin\left(\frac{\text{dog}_n}{2}\right)\left(F_{\text{old},n} + F_{\text{old},n-1}\right)$$
  $$\vec{F}_{\text{side},n} = F_{\text{dog},n}\,\vec{n}_n + \vec{s}_{fg,n}, \qquad |\vec{F}_{\text{side},n}| = \sqrt{F_{x,n}^2 + F_{y,n}^2 + F_{z,n}^2}$$
  $$F_{\text{fric},n} = \operatorname{sgn}(v_{\text{old},n}) \cdot |\vec{F}_{\text{side},n}| \cdot \mu_n$$
  capped by element momentum $\left|v_{\text{old},n} m_n / (32.17405\,\Delta t)\right|$ (and static force balance when $v_{\text{old},n} = 0$).

---

### 1.4 Tubing Stretch Calculation (`XDIAG.RODUTIL::TubingStretch`)

* If tubing is anchored (`bTubingAnchored != 0`) and either `TubingAnchorDepth > PumpDepth` or `PumpDepth - TubingAnchorDepth <= 50` ft, `TubingStretch = 0`.
* Otherwise free tubing length is $L_{\text{free}} = D_{\text{pump}} - D_{\text{anchor}}$ (if anchored) or $D_{\text{pump}}$ (if unanchored), and stretch in **inches** under fluid load $F_o$ (lbf) is:
  $$\Delta L_{\text{tbg}} = \frac{15.28 \cdot F_o \cdot L_{\text{free}}}{\left(D_o^2 - D_i^2\right) \cdot 30{,}500{,}000}$$
  where $15.28 \approx \frac{48}{\pi}$ converts feet to inches for $E_{\text{steel}} = 30.5 \times 10^6\text{ psi}$ and $A_{\text{tbg}} = \frac{\pi}{4}(D_o^2 - D_i^2)$.

---

## 2. Downhole Card Valve-Event Detection & Stroke/Fillage Metrics

### 2.1 Card Splitting & Normalized Shape Representation (`XDIAG.match`)

1. `match::SplitPumpCard` isolates **Upstroke** (minimum `PumpPos` index $\to$ maximum `PumpPos` index) and **Downstroke** (maximum `PumpPos` index $\to$ minimum `PumpPos` index).
2. Each half-stroke is resampled at uniform position increments to `PatternPointCount + 1` points and load-normalized onto `[0, 10000]` using $(F_{\max} - F_{\min})$.
3. `match::DiagnosePumpCardShape` compares the normalized half-strokes against stored reference templates in `xde.sdf` (`XDE_V` for upstroke, `XDE_E` for downstroke) using an $L_1$ similarity metric:
   $$\text{Score} = 1 - \frac{\sum_{i=0}^{N} |A_i - B_i|}{N \cdot 10{,}000}$$

### 2.2 Vertical & Horizontal Line Settings (`XDIAG.SetLines`)

XDIAG uses four diagnostic cursor lines `XDLineSettings[1..4]` on the downhole pump card (`PumpPos`, `PumpLoad`) corresponding geometrically to the Standing Valve / Traveling Valve event box:

* **Vertical Lines ($V_1 = \text{Line }1,\ V_2 = \text{Line }2$, inches — SV Open & TV Open / Effective Plunger Travel):**
  1. Defaults in `SetVLines`:
     $$V_1 = P_{\min} + 0.01\,(P_{\max} - P_{\min}), \qquad V_2 = P_{\min} + 0.98\,(P_{\max} - P_{\min})$$
  2. If the matched **downstroke** pattern (`gclsDownstroke[1]`) is NOT `ClsFullPump` (or has `0 < PumpFillage < 0.99` when full) and `(PumpFillage - 0.01) * GrossPumpStroke > V_1`:
     $$V_2 = \left(\text{PumpFillage}_{\text{pat,dn}} + \epsilon\right) \cdot S_p, \qquad \epsilon = \begin{cases} 0.01, & S_p < 100\text{ in} \\ 0.005, & S_p \ge 100\text{ in} \end{cases}$$
  3. **Incomplete Upstroke Fillage Adjustment:** If `PumpDepth > 4000` ft or `PlungerSize < 2.25` in, and `gclsUpstroke[1]` is `ClsIncompleteFillage` with `(PumpFillage_up - 0.01) * S_p < V_2`:
     $$V_1 = \left(\text{PumpFillage}_{\text{pat,up}} + \epsilon\right) \cdot S_p$$
  4. **Variable Slippage Pump (`VSP`):** If `xdg.VSP` and `ClsVSP(upstroke)` with `DropOffPoint != 0`, then $V_2 = S_p \cdot \text{DropOffPoint}$.

* **Horizontal Lines ($H_3 = \text{Line }3$ top [TV closed], $H_4 = \text{Line }4$ bottom [SV closed / TV open], lbf):**
  * Computed by `SetLines::SetHLines` using reference pattern `LineSetting` fractions (`UpstrokeFrictionRemoved`, `DownstrokeFrictionRemoved`), bounded against `[F_min, F_max]` and theoretical plunger fluid loads:
    $$H_4 = F_{\min} + f_{\text{dn}} (F_{\max} - F_{\min}), \qquad H_3 = F_{\min} + (1 - f_{\text{up}})(F_{\max} - F_{\min})$$
    Clamped in `SetTheLines` by `0.07 * (F_max - F_min)` inside extremes and constrained in `CalculateH` between `[mfminFluidLoad, mfMaxFluidLoad]`:
    $$P_{\text{above}} = 0.433\,\gamma_f\,D_{\text{pump}} + P_{\text{tbg}}$$
    $$F_{o,\max} = A_p\,(P_{\text{above}} - P_{\text{csg}}), \qquad F_{o,\min} = \max\left(0,\; A_p\left(P_{\text{above}} - P_{\text{csg}} - 0.433\,\gamma_{\text{oil}}\,D_{\text{pump}}\right)\right)$$
  * If `ExtraCheckForHittingDown` detects bottom hitting not flagged by the template, `SetLines::ResetBottomLine(v10)` shifts $H_4$ upward to the pre-drop load baseline `v10`.

### 2.3 Stroke, Fillage, Production, Fluid Load & PIP Metrics (`SetLines::CalculateV`, `CalculateH`, `DiagMgr::BPDsurf`)

$$\text{GrossPumpStroke } (S_p) = \max(\text{PumpPos}) - \min(\text{PumpPos}) \quad (\text{in})$$
$$\text{XDNetStroke} = V_2 - V_1 \quad (\text{in})$$
$$\text{XDPumpFillage} = \frac{\text{XDNetStroke}}{S_p}$$
$$\text{XDNetProduction} = 0.1166 \cdot D_p^2 \cdot \text{XDNetStroke} \cdot \text{SPM} \cdot \left(\frac{\text{Runtime}}{24}\right) \quad (\text{BPD})$$
$$\text{XDFluidLoad } (F_o) = \operatorname{clamp}\left(H_3 - H_4,\; F_{o,\min},\; F_{o,\max}\right) \quad (\text{lbf})$$
$$\text{XDPintakeFromLines (PIP)} = P_{\text{above}} - \frac{F_o}{A_p} + 14.7 \quad (\text{psia})$$
*(Note: `14.7` converts gauge pressure differential above/across the pump to absolute psia; `GetTVD` substitutes True Vertical Depth when a deviation survey is loaded).*

---

## 3. Rule-Based Expert Diagnostic Advisor

### 3.1 `PUMPDIAGNOSIS.Diagnosis` 32-Bit Flag Bitmask (`XDIAG.Classify`, `dlgClassifyDownstroke`)

| Bit / Mask | Constant Check | Condition Meaning |
|---|---|---|
| `bit 0` (`1`) | `(Diagnosis & 1) > 0` | **Full Pump** (`ClsFullPump`) |
| `bits 1..2 == 2` | `(Diagnosis & 7) == 2` | **Fluid Pound** (`ClsFluidPound`) |
| `bits 1..2 == 4` | `(Diagnosis & 7) == 4` | **Gas Interference** (`ClsGasInterference`) |
| `bits 1..2 == 0` | `(Diagnosis & 7) == 0` & not bit 0 | **Incomplete Fillage** (`ClsIncompleteFillage`) |
| `bit 10` (`1024`) | `(Diagnosis & 1024) > 0` | **Shallow Friction** (downstroke pattern flag: Stuffing Box Friction; `MakeDiag`: Shallow Friction on upstroke `ClsShallowFriction`) |
| `bit 11` (`2048`) | `(Diagnosis & 2048) > 0` | **Rod-Tubing Friction** (`ClsRodTubingFriction`) |
| `bit 12` (`4096`) | `(Diagnosis & 4096) > 0` | **Bent Pump Barrel / Sticking Plunger** (`ClsBentPumpBarrel`) |
| `bit 13` (`8192`) | `(Diagnosis & 8192) > 0` | **Malfunctioning Tubing Anchor** (`ClsMalfunctioningTubingAnchor`) |
| `bit 14` (`16384`) | `(Diagnosis & 16384) > 0` | **Worn Pump Barrel** (`ClsWornPumpBarrel`) |
| `bit 16` (`65536`) | `(Diagnosis & 65536) > 0` | **Adjust Phase / Top of Stroke** (`ClsAdjustPhase`) |
| `bit 24` (`16777216`) | `(Diagnosis & 16777216) > 0` | **Variable Slippage Pump (VSP)** (`ClsVSP`) |
| `bit 28` (`268435456`) | `(Diagnosis & 268435456) > 0` | **Gas Expansion** (Upstroke) / **Sinker Bar Wave Reflection** (Downstroke) |
| `bit 29` (`536870912`) | `(Diagnosis & 536870912) > 0` | **Hitting Up** (Upstroke) / **Hitting Down** (Downstroke) |
| `bits 30..31` (`& -1073741824` = `0xC0000000`) | `== -1073741824` | **Slight TV Leak** (Up) / **Slight SV Leak** (Down) |
| `bits 30..31` | `== -2147483648` (`0x80000000`) | **Moderate TV Leak** (Up) / **Moderate SV Leak** (Down) |
| `bits 30..31` | `== 1073741824` (`0x40000000`) | **Severe TV Leak** (Up) / **Severe SV Leak** (Down) |

---

### 3.2 Exact Diagnostic Decision Rules & Thresholds

#### A. Fluid Pound vs. Gas Interference vs. Gas Lock
* **Fluid Pound Classification & Correction (`SetLines::CalcLineSettings`):**
  * If `ClsFluidPound(dn)` AND fluid-over-pump `XDFeetOverPump >= fFP_FL_Diff` AND match score `Score < fFP_Score_Tol`, XDIAG **reclassifies Fluid Pound to Gas Interference** (`Diagnosis = (Diagnosis & -7) | 4`) and recomputes horizontal lines.
  * If `FluidSPGR < 0.75 * gfMaxFluidSPGR` with `PumpIntake > CasingPressure` by $\ge 50\text{ ft}$ oil head, runs `CheckFluidPound()`.
* **Fluid Pound Message Tiers (`MakeDiag::GetDiagDownhole` using fillage $f$):**
  * $f > 0.85$: *"There is slight fluid pound with {0} pump fillage."* (`T104023`)
  * $0.60 < f \le 0.85$: *"There is fluid pound with {0} pump fillage."* (`T103932`)
  * $0.40 < f \le 0.60$: *"There is severe fluid pound with only {0} pump fillage."* (`T104020`)
  * $f \le 0.40$: *"There is fluid pound with only {0} pump fillage."* (`T103933`)
  * Recommendation (`T103900`): *"To better match system production capacity with available fluid production, you can reduce pumping speed, use a smaller pump size, or shorten the stroke length."*
* **Gas Interference Tiers:**
  * $f \ge 0.80$: *"There is slight gas interference with {0} pump fillage."* (`T104026`)
  * $0.60 \le f < 0.80$: *"There is gas interference with {0} pump fillage."* (`T104024`)
  * $f < 0.60$: *"There is severe gas interference with only {0} pump fillage."* (`T104025`)
* **Gas Lock (`MakeDiag::MakeDiagnosis` lines 73–83):**
  * Triggered (`bGasLock = -1`) if `Not bStuckPump` AND `ClsGasExpansion(up)` AND `ClsGasInterference(dn)` AND `Downstroke.PumpFillage < 0.10`.
  * Message (`T103934`): *"The pump is gas locked. Lower the pump intake below the perforations, respace the pump closer to the bottom, or use a gas anchor."*

#### B. Traveling Valve (TV) Leak, Standing Valve (SV) Leak & Worn Pump / Barrel
* **TV / SV Leaks (`Classify::ClsTVLeak`, `ClsSVLeak`):**
  * Extracted directly from the high 2 bits (`& -1073741824`) of the matched upstroke (TV) and downstroke (SV) template records.
  * Severe TV (`1073741824`) or Moderate TV (`-2147483648`) disables `DetectTubingMovement` and marks `bSevereDownholeProblem = -1`. Severe or Moderate TV/SV leak also disables automatic line reporting (`DetectNoReportLineSettings`).
* **Combined Worn Pump (`Classify::ClsWornPump`):**
  * `iWornPump = 1` (Slightly Worn, `T104027`): `TV == Slight (-1073741824)` AND `SV == Slight (-1073741824)`.
  * `iWornPump = 2` (Worn Out, `T104058`): `(TV == Moderate && SV == Moderate)` OR `(TV == Moderate && SV == Severe)` OR `(TV == Severe && SV == Moderate)`.
  * `iWornPump = 3` (Severely Worn / Rod Part, `T104059`): `TV == Severe (1073741824)` AND `SV == Severe (1073741824)`.
  * **Suppression Rule:** Cleared (`iWornPump = 0`) if `xdg.VSP` and `PumpType` is `1` or `2`.
* **Worn Pump Barrel (`MakeDiag::MakeDiagnosis` lines 118–146):**
  * Uses `ClsWornPumpBarrel(up/dn)` gated by `Score >= 0.90`. Suppressed (`0`) if downstroke barrel wear co-occurs with `gbCalcFriction` and `Friction > 0.5`.
  * If both up/down show barrel wear AND `iWornPump == 0` AND `ClsFullPump(dn)`: `iWornPumpBarrel = 3` (*"The pump barrel is worn."* `T104063`).
  * Else checks volumetric ratio `r = GrossProduction / BPDsurface`: `r >= 0.85` -> `Some barrel wear` (`-1`, `T104060`, if both up & dn); `0.70 <= r < 0.85` -> `Slight` (`1`, `T104061`); `r < 0.70` -> `Significant` (`2`, `T104062`).
* **Valve Check Test Data (`MeasuredTVLoad`, `MeasuredSVLoad`, `VALVECHECK`):**
  * Dynamometer file importers (`.dyn`, `.dynx`, `.dns`) preserve standalone static valve check loads (`MeasuredTVLoad`, `MeasuredSVLoad` lbf; `.rdg`/`.xdg` zeroes `MeasuredSVLoad < 100 lbf`; `.dns` stores up to two `VALVECHECK` time-series traces `Interval`, `Position[]`, `Load[]`), though automated pattern-based TV/SV diagnosis operates on the reconstructed cycle loop.

#### C. Unanchored Tubing Movement & Malfunctioning Anchor
* **Apparent Tubing Stretch (`detect::DetectTubingMovement`, `match::CalcTubingMovementPct`):**
  * Skipped if `Not ClsFullPump(up)` or `TV == Moderate/Severe`.
  * Computes `TubingMovement = TubingMovementPct * GrossPumpStroke`, capped by theoretical unanchored stretch `RODUTIL::TubingStretch(-1, 0, 0)` evaluated at `XDFeetFromSurface`.
* **Tubing Stretch Removal (`detect::DiagnosePumpCardDownstroke`):**
  * If tubing anchor is malfunctioning, OR downstroke is not full pump (or `PumpFillage < 0.95`, not gas-locked with `GrossPumpStroke >= 0.5 * pGrossPumpStroke`), AND `TubingMovement > 1.0 in`:
    * Constructs `g_PumpPosNoTubing[]` by subtracting elastic tubing stretch $\Delta x_i = (F_i - F_{\text{base}}) / k_{\text{slope}}$ (bounded by `TubingMovement`) from `PumpPos[]` and re-runs `SplitPumpCard` + `DiagnosePumpCardShape` on the unstretched card.
* **Diagnosis Trigger (`GetDiagDownhole`):**
  * Malfunctioning Tubing Anchor (`bMalfunctioningTubingAnchor`): `TubingAnchored && (ClsMalfunctioningTubingAnchor(up) || ClsMalfunctioningTubingAnchor(dn))` -> *"The tubing anchor does not appear to be holding."* (`T104034`).
  * Unanchored movement tolerance check: requires `TubingMovement > GrossPumpStroke * TubingMovingTolerance` and `TubingMovement > 1.5 in`. Compares `TubingMovement` against `0.875 * TubingStretch(unanchored)` to `1.125 * TubingStretch(anchored-at-pump)`.

#### D. Pump Tagging (Hitting Up / Down)
* Pattern flags `ClsHittingUp` / `ClsHittingDown` (`bit 29 = 536870912`).
* **Geometric Verification (`detect::ExtraCheckForHittingUp`, `ExtraCheckForHittingDown`):**
  * `ExtraCheckForHittingUp`: Scans top `5%` of `PumpPos` (`>= MaxPumpPos - 0.05 * S_p`) near stroke reversal (`upstroke -> downstroke`). Flags hitting up if positive load jump `> 150 lbs` AND $\ge 6\%$ increase over previous load (`T103993`).
  * `ExtraCheckForHittingDown`: Scans bottom `5%` of `PumpPos` (`<= MinPumpPos + 0.05 * S_p`) around bottom reversal (`downstroke -> upstroke`). Flags hitting down if sharp load drop `> 150 lbs` AND $\ge 45\%$ drop relative to prior load (`T103992`).
* **Surface Card Cross-Check (`Theta.Shared.VB.XD.SurfaceCardAnalysisCalculator`):** Can independently detect hitting down directly from the surface card near bottom dead center (`T105770`).

#### E. Parted Rods, Stuck Plunger, Friction & Bent Barrel
* **Stuck Plunger / Severe Undertravel (`MakeDiag::MakeDiagnosis`):**
  $$b_{\text{StuckPump}} = \left(\text{GrossPumpStroke} < 0.5 \cdot \text{pGrossPumpStroke}\right) \implies \text{T104046}$$
* **Parted Rods (`detect::DetectRodPart`, `MakeDiag`):**
  * Shallow rod part (`iDiagRodPart = 1`, `T105732`) / Deep rod part (`iDiagRodPart = 2`, `T105733`).
  * Cleared (`iDiagRodPart = 0`) if downstroke is `FluidPound` with `Score >= 0.90` and `PumpFillage < 0.20` (unless `FluidPound && PumpFillage < 0.05 && Prhp / pPRHP < 0.70`).
* **Friction & Bent Barrel (`MakeDiag::MakeDiagnosis` lines 148–164):**
  * **Bent Barrel:** `ClsBentPumpBarrel(up) || ClsBentPumpBarrel(dn)` -> `T103899`.
  * **Extreme Rod-Tubing Friction:** `ClsShallowFriction(up) && ClsRodTubingFriction(up) && ClsRodTubingFriction(dn) && (Prhp > 1.2 * pPRHP)` -> `T103921`.
  * **Rod-Tubing + Pump Friction:** `((pGrossPumpStroke - GrossPumpStroke) / pGrossPumpStroke) >= 0.15` AND `(UpstrokeFriction / UpstrokeFrictionAverage >= 1.2 || DownstrokeFriction / DownstrokeFrictionAverage > 1.2)` -> `T104013`.
  * **No Report Line Settings (`DetectNoReportLineSettings`):** Suppresses H/V line outputs if `iDiagRodPart in {1,2}`, gas lock (`GasInterference && PumpFillage < 0.1`), extreme friction, Moderate/Severe TV or SV leak, or `GrossPumpStroke / pGrossPumpStroke <= 0.5`.

#### F. Data Quality & Automatic Card Correction (`detect`)
* **Load Shift (`CheckLoadShift`, `RepairLoadShift`):** Compares measured vs. predicted surface loads; requires `|SurfLoadShift| > (50 if Pprload < 10000 else 200)` lbs, `min(PumpLoad)` within `[-500, -50]` lbs, `|SurfLoadShiftPct| >= 5%` (or `>= 2.5%` in `bXDIAGD` mode, `>= 3%` with `SurfScore >= v1`, `>= 10%` with `SurfScore > v2`), and checks `ZeroPosition > 0.53` (buoyancy) or `0.29` (non-buoyancy). Marks >50% shifts unreliable (`T103958` / `T103909`).
* **Phase Shift (`DetectPhaseAdjustment`):** Checks `ClsAdjustPhase` pattern flag and peak alignment (`FindFirstPeak`), stepping phase offset in `50 ms` increments (up to `5000 ms`; `75 ms` for `SPM < 3` or `VSP`) or running `AutoAdjustPositions`.
* **Kinematic Card Check (`MakeSurfaceDynoKinematic`):** Compares measured surface card against API unit kinematics and substitutes kinematic positions (`bSurfPosKinematicCorrected`, `T104028`) if tolerances are exceeded.

---

## 4. Surface Card Kinematics, Torque, Permissible Load & Counterbalance Optimization

### 4.1 Mapping Measured `(SurfPos, SurfLoad)` to Crank Angle $\theta_c$ (`XDIAG.kinemat`)

Given pumping unit geometry (`A, C, I, K, P, R, CrankOffset, CrankRotation, UnitType`), `DiagMgr::RunTorqueAnalysis` iterates `i = 0 .. Ntsteps - 1` (`Upstroke = i < NtstepsUpstroke`):
1. `ThetaFromPrp(SurfPos[i], bUpstroke, &Theta)` inverts unit position to crank angle $\theta_c$ (rad):
   * **Conventional / Mark II / Air-Balanced / Torqmaster (`UnitType` 1–5, 6, 8, 11):**
     * Normalized position $u = \text{Prp} / \text{KinematicStroke}$, beam angle $\psi = \psi_t + u\,\Delta\psi$ (`UnitType in {5, 6}`) or $\psi_b - u\,\Delta\psi$ (Conventional, etc.), where:
       $$\alpha = \arcsin\!\left(\frac{I}{K}\right), \quad \psi_b = \arccos\!\left(\frac{C^2 + K^2 - (P+R)^2}{2CK}\right), \quad \psi_t = \arccos\!\left(\frac{C^2 + K^2 - (P-R)^2}{2CK}\right)$$
     * Crank-to-Sampson-post diagonal $v_{13} = \sqrt{C^2 + K^2 - 2CK\cos\psi}$, and law-of-cosines solves $\theta_c$ modulo $2\pi$ per `UnitType` and `CrankRotation` (`1` = CW, `-1` = CCW).
   * **Low-Profile / Reverse Mark (`UnitType == 9`):**
     $$v_{17} = K\sin(\arccos(I/K)), \quad v_6 = \arctan\!\left(\frac{v_{17} + C/2}{I}\right), \quad v_{23} = \arccos\!\left(\frac{K^2 + R^2 - (K-R+\text{Prp})^2}{2KR}\right)$$
   * **Rotaflex (`7`) & Hydraulic (`10`, `12`):** Piecewise circular sprocket + linear belt/chain travel (`ThA = \pi/2`, `ThB = \pi/2 + \theta_t`, `ThC = 3\pi/2 + \theta_t`, `ThD = 3\pi/2 + 2\theta_t`, where $\theta_t = \text{SprocketDistance}/\text{SprocketRadius}$, `Srad = 2*pi + 2*\theta_t`).
2. `Kinematics(Theta, &Prp, &Tf, &Prv, PU, iTime)` computes **Torque Factor** $T_f$ (in) and **Polished Rod Velocity** $v_{PR}$ (ft/s):
   $$T_f = \frac{-(\text{CrankRotation}) \cdot \frac{A R}{C} \cdot \sin(v_6 - v_5)}{\sin(v_6 - v_7)}, \qquad v_{PR} = \frac{T_f \cdot \omega_{\text{crank}}}{12}$$
   Values $|T_f| < 10^{-4}$ are zeroed; if `SurfPos == 0` then $T_f = 0$.

---

### 4.2 Gearbox Torque, Horsepower, Motor Power & Permissible Load (`XDIAG.Torquebal`)

1. **Polished Rod Horsepower (`CalcPRHP`, `Polhpsub`):**
   $$\text{PRHP} = \frac{1}{550\,T} \left|\sum_{i=0}^{N_t-1} \Delta t_i \cdot (-v_{PR,i} \cdot \text{SurfLoad}_i)\right|, \qquad \Delta t_i = \frac{T}{N_t}$$

2. **Net Gearbox Torque $T_{\text{net}}(\theta)$ (`Torquebal::Torque`, `CalculateNewTorque`, in-lbs):**
   Condition index `TCondition`: `2` = Existing CB, `1` = Balanced for Min Torque, `0` = Balanced for Min Energy.
   * **Conventional / Mark II / Standard Crank (`else` branch):**
     $$T_{\text{net}}[i] = T_f[i]\left(\text{SurfLoad}[i] - \text{Unbalance}\right) - M \sin(\theta_c[i] + \text{CrankOffset})$$
   * **Air-Balanced (`UnitType == 6`):** Adiabatic air-tank expansion with $\gamma = 1.33$, tank volume $V(\text{Prp}) = V_0 + \frac{M_{\text{cyl}} \cdot \text{SurfPos}[i]}{1728}$ ($\text{in}^3 \to \text{ft}^3$):
     $$P_{\text{cyl}}[i] = \frac{M_{\text{air}} + 14.696}{(V(\text{Prp})/V_0)^{1.33}} - 14.696, \qquad T_{\text{net}}[i] = T_f[i]\left(\text{SurfLoad}[i] - M_{\text{cyl}}\,(P_{\text{cyl}}[i] - S)\right)$$
   * **Rotaflex / Hydraulic (`UnitType in {7, 10, 12}`):**
     $$T_{\text{net}}[i] = T_f[i]\left(\text{SurfLoad}[i] \cdot \text{DrumDiamRatio} - M\right)$$
   * **Beam-Balanced (`UnitType == 8`):**
     $$T_{\text{net}}[i] = T_f[i]\left(\text{SurfLoad}[i] - M_{\text{unbal}}\right) - M_{\text{exist}}\sin(\theta_c[i] + \text{CrankOffset})$$
   * **Low-Profile (`UnitType == 9`):** Uses phase offset $(\theta_c + \text{CrankOffset} + \pi/2 - \tan((\sqrt{K^2-I^2}+C/2)/I))$.

3. **Cyclic Load Factor & Motor Energy (`CLFactor`, `CalculateEnergyConsumption`):**
   $$\text{CLF} = \frac{\sqrt{\frac{1}{N_t-1}\sum_{i=0}^{N_t-1} T_{\text{net}}[i]^2}}{\frac{1}{N_t-1}\sum_{i=0}^{N_t-1} T_{\text{net}}[i]}$$
   $$\text{Motor HP} = \frac{\text{CLF} \cdot \text{PRHP}}{0.9}$$
   Daily `MotorKWH` integrates $P_i = \frac{T_{\text{net}}[i]\,\omega_{\text{crank}}}{6600 \cdot 0.98 \cdot \eta_{\text{mot}}}$ over each time step (regenerative power subtracted when `Tnet < 0` and `PowerMeterType == 2`), scaled by `Runtime * SPM * dt / 80.43`. Monthly bill uses `30.5 * MotorKWH * ElectricityCost`.

4. **Permissible Load Envelope (`Torquebal::CalculatePL`):**
   At each step $i$, solves $T_{\text{net}}[i] = \text{GearboxRating} \cdot 1000$ for the maximum allowable polished rod load $\text{PL}[i]$, then clamps to $[0,\; 100 \cdot \text{StructRating}]$:
   * **Standard Crank (`else`):**
     $$\text{PL}[i] = \frac{\text{GearboxRating} \cdot 1000 + M \sin(\theta_c[i] + \text{CrankOffset})}{T_f[i]} + \text{Unbalance}$$
   * **Air-Balanced (`6`):** Uses adiabatic pressure $v_3(i)$ and $\frac{\text{GearboxRating}\cdot 1000}{T_f[i]} + M_{\text{cyl}}(v_3(i) - S)$.
   * **Rotaflex (`7`):** $\frac{1}{\text{DrumDiamRatio}}\left(\frac{\text{GearboxRating}\cdot 1000}{T_f[i]} + M\right)$.
   * **Hydraulic (`10, 12`):** Upstroke $= 100 \cdot \text{StructRating}$, Downstroke $= 0$.
   * *(When `T_f[i] == 0`, returns `100 * StructRating` on upstroke, `0` on downstroke).*

---

### 4.3 Counterbalance Optimization & Counterweight Position in Inches (`Torquebal::Balance`, `CBFile.dll`)

* **Optimization Solver (`Torquebal::Balance`):**
  Uses **Golden Section Search** ($\lambda = 0.381966 = 1 - \frac{\sqrt{5}-1}{2}$) until $|b - a| \le 10^{-5}(|x_1| + |x_2|)$:
  * Search bounds by `UnitType`: Air-Balanced (`6`): $[25, 1000]$ psig; Rotaflex/Hydraulic (`7, 10, 12`): $[500, 100{,}000]$; Beam (`8`): $[100, 50{,}000]$; Standard Crank: $[1000, 8{,}000{,}000]$ in-lbs.
  * `Balance(1)` minimizes peak torque $\max_i |T_{\text{net}}[i]|$; `Balance(0)` minimizes `MotorKWH`. If `ElectricBillperMonth(0) >= 0.99 * ElectricBillperMonth(v2)`, XDIAG overwrites Condition `0` with existing/min-torque (`RunTorqueAnalysis`).

* **Counterbalance Effect at $90^\circ$ (`CBE90`):**
  Computed at $\theta_{90} = \pi/2 - \text{CrankOffset}$ (or $3\pi/2 - \text{CrankOffset}$ for Conventional CCW; $\pi/2 - \text{CrankOffset}\cdot\pi/180$ for Low-Profile):
  $$\text{CBE}_{90} = \left|\frac{M}{T_f(\theta_{90})}\right| + \text{Unbalance}$$

* **Gearbox & Balance Diagnostic Thresholds (`MakeDiag::GetDiagSurface`):**
  Let $\delta_{\text{bal}} = \frac{|M_{\text{exist}} - M_{\text{minT}}|}{M_{\text{minT}}}$ (uses `RequiredUnbalance` for `UnitType == 8`):
  * Gearbox Loading $G = \frac{\text{PeakTorque}}{\text{GearboxRating}\cdot 1000}$: $G > 1.05 \to$ Overloaded (`T103940`); $1.00 < G \le 1.05 \to$ Slightly Overloaded (`T103941`); $G \le 1.00 \to$ Not Overloaded (`T103936`).
  * Imbalance $\delta_{\text{bal}}$: $\le 0.02 \to$ In good balance (`T103995`); $(0.02, 0.06] \to$ Slightly out of balance (`T103937`); $(0.06, 0.20] \to$ Out of balance (`T103938`); $> 0.20 \to$ Severely out of balance (`T103939`).
  * Structure Loading $S_L$: $\le 0.90 \to$ Not overloaded (`T103997`); $(0.90, 1.005) \to$ $S_L\%$ loaded (`T103996`); $\ge 1.005 \to$ $(S_L - 1)\%$ overloaded (`T103998`).

* **Counterweight Movement in Inches (`CBFile.dll -> CBFile.CBFile` & `XDIAG.TEImpred::calc_cwt`):**
  * `XDIAG.exe` directly solves for optimal crank moment $M_{\text{bal}}$ (and delta torque $\Delta M = \text{torq\_cwt\_del}$ in `TEImpred::calc_cwt`, plus $M(1), M(0)$ in `Torquebal::Balance`), while discrete counterweight inch-positioning is implemented in **`CBFile.dll`** (shared with the companion XBAL/CBALANCE utility).
  * In `CBFile::sngMCM(iSet)`:
    $$\text{MCM} = M_{\text{crank,bare}} + \sum_{k=0}^{3} \left[ W_k (D_{\text{cg},k} - x_{\text{end},k}) + \sum_{j=0}^{2} W_{\text{aux},k,j}\left(D_{\text{cg},k} + \mathbb{1}_{\text{IsLWeight}}\cdot D_{\text{cgAdd},k} - x_{\text{end},k}\right) \right]$$
  * Converting between counterweight crank-arm distance from end of crank/beam ($D_a$ = `sngDa` in inches, where `CBFile` displays positions up to `10` or arm length) and CG-to-shaft moment arm ($X = \text{sngX}$ in inches):
    * **Crank-balanced (`UnitType == 1`, `CBFile::CrankPos` / `CwtPos`):**
      $$X_{\text{lead}} = (10 - D_a)\cdot S_{c,\text{lead}} + C_{\text{lead}} \iff D_a = 10 - \frac{X - C_{\text{lead}}}{S_{c,\text{lead}}}$$
      $$X_{\text{lag}} = (10 - D_a)\cdot S_{c,\text{lag}} + C_{\text{lag}} \iff D_a = 10 - \frac{X - C_{\text{lag}}}{S_{c,\text{lag}}}$$
      where lead vs. lag depends on `iCwt in {1, 3}` (even/odd front/back weights) and crank rotation sign (`bIsLead`).
    * **Beam-balanced (`UnitType == 2` in CBFile):**
      $$X = D_{\text{cg},k} - D_a \iff D_a = D_{\text{cg},k} - X$$
    * Moving all $N$ equal plates of total weight $\sum W$ radially toward/away from the shaft to absorb $\Delta M = M_{\text{bal}} - M_{\text{exist}}$ requires:
      $$\Delta X\text{ (inches)} = \frac{M_{\text{bal}} - M_{\text{exist}}}{\sum W_{\text{total}}}$$
      (bounded by manufacturer min/max limits `0` to `Xmax` in `CBFile`).
