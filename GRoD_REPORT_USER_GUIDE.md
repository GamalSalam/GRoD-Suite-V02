# GRoD 2.0 — Engineering Report User Guide

**A field-friendly companion to the GRoD 2.0 technical handbook.** Use this guide to read the printable output report, understand what each reported number means, and decide what to verify next. It describes the report produced by the current `grod/js/ui/report.js`; the worked example is the **ISIS-05** report in *GRoD 2.0 — Sucker Rod Pumping System Simulation Studio.pdf*. For derivations and solver assumptions, see [GRoD 2.0 Technical Handbook](grod/handbook.html) (especially chapters 5–7, 9 and 14) and *GRoD-2.0-Technical-Handbook.pdf*.

> **Scope:** GRoD predicts a design case; it does not certify an installation. Check the selected unit/rod/motor catalog ratings, current field card, fluid level, pressure, survey and actual runtime before making equipment or operating changes. The sample is one well, not a design target. Printed page breaks vary with rod-taper count and browser settings: the report has **nine logical sections**; the supplied ISIS-05 PDF spans **10 printed pages** because the performance section occupies pages 3–4.

## Quick navigation

1. [Before interpreting a report](#before-interpreting)
2. [Read the report in order](#read-in-order)
3. [Output parameter guide](#output-parameters)
4. [Worked example — ISIS-05](#worked-example)
5. [Troubleshooting and decisions](#troubleshooting)
6. [Calculation notes and references](#calculation-notes)

<a id="before-interpreting"></a>

## 1. Before interpreting a report

**Workflow.** Start or import a case in GRoD 2.0; check Well & Survey → Pump & Fluid → Rod String → Surface Unit & CBal → Drive & Speed; run the simulation. In Results, compare the scorecard with the detailed report, then use **Print / Export PDF** (the browser's print-to-PDF). **Quick What-If** reruns the case with changed SPM, crank hole/stroke or counterbalance. Save/export the case (`.inp6`) alongside the PDF to preserve its assumptions.

**Header & units.** Confirm well name, case, run date, well type, analyst and display-unit system. Internal calculations use US oilfield units; displayed lengths, loads, stresses, power, torque and flow can be converted. The example is **US Field**: depth ft; stroke in; force lbf; stress psi; pressure psi; power HP; speed strokes/min (SPM); liquid bbl/day (BPD); reducer torque **M in-lbf = 1,000 in-lbf**, not one million. Current is A, power demand kW, apparent power kVA, reactive power kVAR. A percentage of rating is a *utilization*, not an efficiency.

**Model & context.** A forward run predicts surface/downhole cards with a damped rod wave equation, then evaluates torque, fatigue, electrical and production performance. A measured-card diagnostic run uses an inverse solver and may show Gibbs/XDIAG advisory fields. API RP 11L values are a separate screening calculation in the Diagnostics Studio, **not** interchangeable with the main wave-equation report. The engineering notice on the final page applies throughout.

**Status badges.** In the executive design-check table, **OK < 90%**, **WATCH 90–100%**, **OVER > 100%** of the displayed rating (exactly 90% is WATCH; exactly 100% is WATCH). This is a generic display rule for rated checks, **not** an API acceptance criterion or proof of safety. Rod fatigue, minimum rod tension, buckling, power quality and economics also need their own review. The Expert Design Score is an advisory composite of six criteria, not a pass/fail certificate.

<a id="read-in-order"></a>

## 2. Read the report in order

| Section (ISIS-05 printed pages) | What to inspect first | Where to go if concerned |
| --- | --- | --- |
| Executive summary (1) | Worst rating utilization, alerts, reported net production | Read the corresponding detailed section; do not stop at the grade. |
| Wellbore & surface-unit schematic (2) | Pump, fluid level (FL), neutral point (NP), tapers, TAC, surface unit | Confirm depths, equipment and tubing anchor against the field. |
| Performance, reducer & rod loading (3–4) | PPRL/MPRL, EXISTING vs IN BALANCE, rod loading and downhole stroke | Check mechanical ratings, counterbalance feasibility and fatigue. |
| Rod loading at special depths (5) | Top and bottom stresses for **every** taper; service-factor matrix | Investigate bottom compression even if top fatigue loading is low. |
| Electric & power summary (6) | RMS current vs rating, peak current, average kW, non-detent/detent, efficiency | Check motor, cable and tariff assumptions. |
| Dynamometer & torque curves (7) | Surface and pump cards, permissible-load envelopes, torque peaks | Compare measured card; check structural and reducer limits over the full cycle. |
| Motor curves (8) | Up/down current, signed PF, kW versus position | Look for peaks and regeneration; don't infer thermal load from peak A. |
| Axial load & buckling (9) | True vs effective load, buckling depth/force, neutral point | Validate bottom compression/guide plan and survey. |
| Input data summary (10) | SPM, fillage, PIP, fluid, friction, geometry, motor, schedule | Correct bad inputs and rerun before acting on outputs. |

**Printed pagination note:** these page numbers describe the supplied example PDF, not fixed page numbers in every export. The performance section continues onto page 4 there; more tapers can add pages.

<a id="output-parameters"></a>

## 3. Output parameter guide

### 3.1 Executive summary, score and equipment ratings

| Report label | Meaning and reading rule |
| --- | --- |
| **Design Grade / Score** | Six equally weighted advisory criteria: gearbox loading, structure loading, max rod fatigue, bottom minimum stress, system efficiency and minimum polished-rod load. Inspect category messages and alerts; a high grade can coexist with a severe local issue. |
| **Peak Polished-Rod Load (PPRL)** | Maximum predicted surface load in the cycle (lbf). **Structure loading % = 100 × PPRL / structural rating**. Check against the actual installed unit rating. |
| **Minimum Polished-Rod Load (MPRL)** | Minimum predicted surface load (lbf). Low/negative values call for rod-float, compression or card review; the expert check uses **200 lbf** as a caution reference, not a universal limit. |
| **Reducer Loading — EXISTING** | **100 × maximum absolute net reducer torque / rated reducer torque** for the active counterbalance case. The label “existing” is the current/specified/selected balance configuration, even in a design simulation. |
| **Reducer Loading — IN BALANCE** | Same calculation with an optimized balance benchmark. This is a *comparison*, not evidence that the required physical counterweights, moves or air settings are installed or feasible. If existing exceeds in-balance, evaluate CBal first; check both against rating. |
| **Maximum Rod Loading** | Largest calculated fatigue utilization among the rod sections, using each section's selected grade/rule and service factor. The summary does **not** describe bottom compression; inspect special depths as well. |
| **Motor Load (% Rated Amps)** | **100 × thermal (RMS) current / rated motor current**. Distinct from **Motor Load (% of Rating)** on the performance page, which uses required HP / motor nameplate HP when known. Neither is the upstroke peak current. |
| **Net Production** | Reported *estimated* liquid displacement at assumed fillage, pump efficiency and daily runtime, not measured oil production. **Net BPD ≈ gross-capacity BPD × fillage fraction × runtime/24 × efficiency fraction** in the report. Water cut and gas/slippage can change actual saleable oil. |
| **Pumping Speed / Pump** | Modeled SPM and pump measured depth/plunger diameter; use the active operating speed, not just the motor nameplate or an earlier case's speed. |
| **Cyclic Load Factor (CLF)** | Mechanical reducer **RMS torque / absolute mean torque**; larger values indicate a more cyclic torque duty. This is not “% reducer loading” and is different from Electrical CLF (RMS A / mean A). A dash in the check table means no badge threshold is supplied. |
| **Key Findings & Alerts** | Coded solver/expert verifications and, in diagnostic mode, downhole-card advisories. Treat as prompts to investigate, not verified physical failures. |

### 3.2 Surface system & counterbalance (performance section)

| Report label | Interpretation |
| --- | --- |
| **Max/Min Speed (rpm), Speed Variation (%)** | Modeled motor speed extrema and cycle variation. With motor-slip coupling on, changing speed feeds back into the mechanical simulation; without it the mechanical speed stays constant while electrical draw is still evaluated. |
| **Power Required (HP)** | A cyclic-load-based prime-mover sizing estimate from reducer torque and assumed drivetrain factors. **Prime Mover Output (HP)** is estimated average mechanical power delivered by the motor; they are different quantities. **Peak Regenerative Power** is negative in the printed report: reverse power flow during part of a cycle, not a negative monthly energy bill. |
| **Sheave Ratio / Overall Speed Ratio** | Unit-sheave diameter / motor-sheave diameter, and total motor-to-stroke speed reduction. Verify sheaves/gearbox before trusting computed SPM. |
| **Computed Surface Stroke / Structural Rating** | Polished-rod travel from the selected unit geometry, and manufacturer's rated peak load. A crank-hole change affects stroke and torque; recheck both. |
| **Max Torque / Min Torque** | Max absolute net reducer torque vs most negative signed torque, in M in-lbf (or converted unit). A negative minimum indicates reverse torque/regeneration; rating utilization uses **absolute peak**, not only the positive peak. |
| **CounterBalance Moment / Air Cylinder Load / Weight Box Load** | Active balance setting and optimized comparison. Beam units report moment (M in-lbf); air-balanced and Rotaflex units can report force instead. Do **not** interpret every value in that row as torque. |
| **Counterbalance Effect Peak (X100 lbf)** | Equivalent counterbalance force at peak torque factor, printed both divided by 100 and in parentheses as full force: e.g. **192.95 (19295)** means 19,295 lbf. **CBE90** is evaluated at 90° crank, so it need not equal the peak-factor value. |
| **Percent of Reducer Rating** | Compare both EXISTING and IN BALANCE columns against the rated reducer; examine torque curves and balance feasibility before changing weights. |
| **Balance descriptor (Out of Balance, etc.)** | Assessment against optimized balance moment; not a measurement of an installed physical counterweight unless the inputs describe one. |

### 3.3 Rod loading & downhole performance (performance and special-depth sections)

| Report label | Interpretation / action |
| --- | --- |
| **Grade / Diameter / Length / Modulus** | Rod schedule by taper, top to bottom; modulus in Mpsi = million psi. Confirm grade, diameter, string length and any sinker bars. |
| **Max/Min Stress (surf.) / Allowable Stress** | At the **top taper**, true axial stress (psi) extrema and grade/service-factor allowable. Other sections can govern; allowable depends on the **minimum** stress and rod rule, so one number is not a fixed material yield limit. |
| **Rod Loading (%)** | Fatigue utilization for each *actual selected grade*. The **Class C,K / Class D / NORRIS 97** service-factor table is a **what-if reference comparison** at the same loads; it does not silently replace the actual rod grade. **SF 1.0–0.5** shows sensitivity to an assumed derating; lower SF can raise utilization. |
| **Depth (top–bottom), Max/Min Stress, Min Stress at Bottom** | Special-depth data for each taper, including its bottom. Negative bottom stress signals compression risk even when fatigue utilization is moderate. Validate with buckling plot, effective load and actual pump spacing. |
| **Gross / Net Stroke** | Gross plunger travel vs liquid-producing equivalent stroke. Forward solver: **net = max(0, gross − tubing stretch) × fillage fraction**. Surface stroke is different because the rod string stretches and oscillates. |
| **BPD at 100% eff. / at selected eff.** | Displacement after runtime adjustment, then multiplied by the entered pump-efficiency fraction. On the **Net** row, fillage is already reflected; don't multiply it again. The Gross row uses gross capacity; it is not necessarily deliverable liquid. |
| **Tubing Stretch / Lost Displacement** | Calculated unanchored tubing movement and its corresponding theoretical BPD loss. Confirm TAC/anchor status; an anchor near the pump changes the model. |
| **Loss Along Rod String / Pump Power / Polished Rod Power** | Card-area-derived HP; rod loss is **PRHP − pump HP** (subject to solver limits). These are not the motor's electrical input. |
| **Pump Spacing Guide** | Minimum suggested bottom clearance based on tubing stretch. A planning aid; verify installation clearance and tag risk on site. |
| **Pump Fillage** | Modeled liquid-filled fraction of barrel, not pump mechanical efficiency. Gas interference/incomplete fillage can depress net output. |
| **Fo/S/Kr (API), N/No′ (API)** | Dimensionless API RP 11L fluid-load/spring-load and speed ratios for screening. These are *not* percentages and are not substitutes for the wave-equation loads. |
| **Buoyant Rod Weight / Fluid Load on Pump** | Rod weight in fluid and modeled differential pump load (including applicable corrections). **SV / TV Load** are standing- and traveling-valve reference/check loads, not observed valve events. |

### 3.4 Electrical, power & cost (electric summary and motor curves)

| Report label | Interpretation / action |
| --- | --- |
| **Output of Motor / Input to Motor True (Non-Detent) / Detent** | Mechanical motor output versus electrical input with regenerative credit (non-detent) or without full credit (detent). Compare on the same basis; higher detent input is not an additional mechanical load. |
| **Demand kW (Avg / Peak)** | Mean and maximum modeled electrical input over a cycle; peak kW is not the monthly-billed kWh. |
| **Peak Upstroke / Downstroke Amps; Thermal Current** | Instantaneous modeled maxima per half-cycle and cycle RMS current. Use RMS current for nameplate thermal comparison, but investigate peak/current protection separately. |
| **Average / Max / Min Power Factor** | Ratio of real to apparent power; a negative instantaneous minimum can reflect regeneration. It does not imply negative total consumption. |
| **Electrical CLF / KVA** | RMS A / mean A, and modeled apparent demand. Distinguish electrical CLF from torque CLF; check supply and motor ratings. |
| **Motor Load (% Rated Amps) vs Motor Load (% of Rating)** | The first is RMS-current-based; the second is power-required/nameplate-HP-based (or a fallback if HP unknown). They can differ greatly without a calculation error. |
| **Monthly Non-Detent / Detent & $/bbl/1000ft** | Illustrative tariff table at fixed **$0.01–$0.10/kWh**, modeled runtime and a **30.4-day** month; lifting cost also uses modeled fillage-adjusted BPD and pump depth. It is not the exact tariff entered elsewhere, measured production, or a bill forecast. |
| **Fixed Capacitors for PF Correction** | Candidate kVAR and *resulting average PF* for four target **maximum** PF levels up to 0.95. A 0.95 desired max PF does **not** guarantee 0.95 average PF. Verify with a power study before installing capacitors. |
| **Losses / Efficiencies** | Chain: electrical input → motor output → PRHP → pump HP. **Rod efficiency = pump HP / PRHP**; **surface equipment efficiency = PRHP / electrical input HP**; **overall efficiency = pump HP / electrical input HP** (solver caps may apply). These HP ratios are not volumetric pump efficiency. |

### 3.5 Graphs, axial loads & final input summary

- **Dyno surface/pump cards:** X = polished-rod/plunger position in the plotted display unit; Y = load. Enclosed card area relates to work per cycle. The surface card and inferred/predicted downhole card are different; the two permissible-load traces are angle-dependent reducer/structure screening envelopes, not extra measured cards. The dashed downstroke trace and solid upstroke trace should be read against the same position axis; check the full cycle, not a single point.
- **Reducer torque vs position:** positive and negative torque by stroke, with a rated reducer line. Assess both absolute extremes. A narrow crossing at one position can still be important.
- **Motor current, PF, kW vs position:** separate up/down traces. Negative kW/PF indicates modeled regenerative intervals. Verify controller behavior before assuming a credit in billing.
- **Axial load vs measured depth:** solid = **true** max/min load; dashed = **effective** max/min load including hydrostatic pressure effect, used for buckling screening. True stress is used for rod fatigue. The table reports stress and effective loading for each section; don't equate true and effective columns.
- **Buckling tendency / Max Buckling / Buckling Starts:** modeled compressive tendency and depth. **Neutral Point (Buoyancy)** is a static buoyancy-based reference, not necessarily the first dynamically buckled point; “Below Pump (All Tension)” means no neutral point identified in the modeled string. Verify compression with field evidence and applicable buckling guidance.
- **Input Data Summary:** lists *assumptions* (PIP, fluid level, fillage, pump efficiency, damping, pump/stuffing-box friction, geometry, counterbalance option, sheaves, SF, unit, taper schedule and—if deviated—survey/side-load/guide recommendations). A missing perf interval is printed as **Not specified**. If any input is wrong, correct it and rerun; do not treat this page as measured output.

<a id="worked-example"></a>

## 4. Worked example — ISIS-05

All numbers in this section are **from the supplied sample report PDF (US Field)**, rounded as printed. They illustrate *how to read* a report, not recommended operating settings.

1. **Start with ratings:** PPRL **29,464 lbf / 36,500 lbf = 80.7%**, an OK badge; MPRL **9,248 lbf**. Existing reducer **880.1 / 912 M in-lbf = 96.5% (WATCH)**; optimized in-balance **791.2 / 912 = 86.8% (OK)**. The 92.4 M in-lbf balance-moment increase shown is a **model comparison**, not a field move instruction.
2. **Check fatigue *and* compression:** worst actual-rod loading **64.0%** (taper 2, Norris 97); yet its **minimum bottom stress −1,313 psi**, and taper 3 bottom stress **−2,991 psi**. The axial page reports **200 lbf** maximum buckling tendency near **6,203 ft**, starting near **6,123 ft**. Inspect sinker bars, spacing and real cards/survey before treating the string as healthy just because 64% is below 100%.
3. **Separate stroke, fillage and efficiency:** surface stroke **146.5 in**; gross plunger stroke **118.8 in**; tubing stretch **10.63 in**; net stroke **108.1 in** at **100% fillage**. At **6.73 SPM**, **24 h/day** and **80% pump efficiency**, the report estimates **377 BPD** (net row). This is displacement, not measured oil sales.
4. **Separate motor KPIs:** performance page **Motor Load (% of Rating) = 44.9%** (44.90 HP required / 100 HP rated); executive/electric page **Motor Load (% Rated Amps) = 59.6%** (**83.5 A RMS / 140 A**). **162.1 A** upstroke peak is not the RMS load. Review peak protection independently.
5. **Check the energy basis:** non-detent input **38.04 HP**, detent **42.26 HP**, motor mechanical output **27.10 HP**, polished-rod **24.39 HP**, pump **20.95 HP**. **Overall efficiency 55.1%** uses pump HP divided by non-detent electrical input HP, *not* the entered **80% volumetric pump efficiency**. The $0.10/kWh row shows **$2,071** non-detent and **$2,300** detent per modeled month; confirm local tariff and regenerative behavior before budgeting.

**Why adjacent load figures differ:** the report's 29,464 lbf PPRL includes surface stuffing-box friction, while page 9's **29,364 lbf true maximum** excludes the **100 lbf** stuffing-box friction assumption. These refer to different load conventions, not a 100-lbf rounding error. Page 9 also lists **29,464 lbf effective maximum** at the surface. If an imported/measured card is used, review its load calibration and offsets.

<a id="troubleshooting"></a>

## 5. Troubleshooting and decisions

| If you see… | Check next (do not change hardware from the report alone) |
| --- | --- |
| Reducer WATCH/OVER but in-balance OK | Confirm installed crank, rotation, balance moment/air load and feasible weight positions. Compare torque curves; rerun at the proposed balance setting. |
| Both reducer columns high | Check selected reducer rating, stroke/SPM, unit sizing and rod/pump loads; rebalancing alone may not remove the overload. |
| Rod loading OK but negative bottom stress/buckling | Inspect taper ends, sinker-bar weight, anchor/spacing, friction/deviation and measured downhole card; fatigue and compression are separate checks. |
| High motor peak A but modest RMS A | Check starting/instantaneous current protection and drive rating; don't use peak A as the thermal duty percentage. |
| Predicted BPD far above test production | Check runtime, fillage, pump efficiency, PIP, gas, slippage, tubing leaks/anchor and measured liquid rate; report BPD is not a production allocation. |
| Odd PF, negative kW or unexpectedly low energy bill | Verify regenerative capability, tariff and non-detent vs detent basis; inspect full cycle rather than interpreting a negative point as export revenue. |
| No deviation/guide table | Confirm well type and survey inputs. Vertical cases do not show the deviated-well summary; an absent table is not proof that doglegs are absent. |

<a id="calculation-notes"></a>

## 6. Calculation notes and references

- [Technical engineering handbook](grod/handbook.html): wave equation (ch. 5), reducer/CBal (6), rod fatigue (7), electrical (9), caveats (13), full output-key dictionary (14). This user guide maps **printed labels** to decisions; the technical handbook documents implementation details and non-report diagnostics (PVT/IPR, Gibbs and API unit search).
- Primary report template: `grod/js/ui/report.js` (`buildGRoDPdfReportHTML`). Calculation paths: `grod/js/engine/waveSolver.js`, `kinematics.js`, `rodAndApi.js`, `expertSystem.js`, and `units.js`. The print/PDF output can expand onto additional physical pages.
- Source documents in this repository: [example GRoD report PDF](GRoD%202.0%20%E2%80%94%20Sucker%20Rod%20Pumping%20System%20Simulation%20Studio.pdf) and [GRoD 2.0 Technical Handbook PDF](GRoD-2.0-Technical-Handbook.pdf). The PDF handbook predates this report-reading companion and sometimes calls the export “8-page”; use the actual section headings and print pagination instead.
- No generic threshold in this guide substitutes for the equipment manufacturer's rating, site operating procedures, measured dynamometer/electrical data or an engineering review. The model is for comparative evaluation; input uncertainty propagates to every result.
