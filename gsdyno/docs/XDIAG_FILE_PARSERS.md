# Theta XDIAG — Field Dynamometer & Project File Parsers Reference

> **Scope & Provenance:** Reverse-engineered directly from `XDIAG.exe`, `CBFile.dll`, `Theta.Shared.VB.dll`, `TLocalization.dll`, bundled help (`xdwinv2.chm`), and verified against sample files (`demo_fluid_pound.xdg`, `demo_fluid_pound.rdg`, `Demo_Fluid_Pound.xddx`, `thetaclp_master.xml`, `CUSTOM32.PUD`) without modifying any workspace files. Designed so each parser can be implemented directly in JavaScript (`ArrayBuffer` / `DataView`, `TextDecoder`, `DOMParser`).

---

## 1. Dispatcher & Post-Load Surface Card Normalization (`XDIAG.DynoUtil`, `XDIAG.WellInfo`)

### 1.1 Source Extension & Format Dispatch
From `XDIAG.WellInfo::ReadDynaFile` and `XDIAG.DynoUtil::LoadDynamometerFile`:
* **`.DYN` / `.TFR` (Theta ASCII):** Dispatches to `LoadThetaDynaFile_New` (or fallback `LoadThetaDynaFile_Old` when locale decimal separator is not `"."` / parse fails); note `.TFR` in `ReadDynaFile` routes to `LoadDeltaXDynaFile`.
* **`.DAT` (Nabla / Lufkin Automation):** Dispatches to `LoadNablaDynaFile`.
* **`.DNS` (Dynostar Binary):** Checks 11-byte magic `"DYNOSTAR\r\n "` and opens interactive session/card selector via `clsDynostar_Manage`.
* **`.DYNX` (Theta XML Dynamometer Card):** Dispatches to `MRodstarXML::LoadThetaDYNxFile`.
* **`.XDG` / `.RDG` (Theta Legacy Binary Project Files):** Magic `"XDIAG\r\n\x1a"` (8 bytes); routed via `LoadXDG` / `LOADRDG` / `Theta.Shared.VB.IO.XD`.
* **`.XDDX` / `.RSDX` / `.RSTX` (Theta Deviated / XML Project Files):** Parsed by `MRodstarXML` under namespace `urn:schemas-gotheta-com:rodstar`.
* **`.CBL` / `.CBLX` / `.XBLX` (Counterbalance Data):** Parsed by `CBFile.dll` / `LOADCBL`.
* **`.IMP` (INI Data Import) & `xdiag-output1.csv` (CSV Export):** Handled by `XDIAG::ImportFile` / `Results::OutputToCSVFile`.

*(Note on Echometer / Lufkin SAM / DYNO-MITE: Per `DATfilesRDG.htm`, Nabla DYNO-MITE files are `.DAT` when raw and are often pre-converted by RODDIAG into `.DYN`; XDIAG has no native Echometer binary parser—external hardware software exports `.DYN`, `.DYNX`, `.DAT`, or Excel/CSV columns).*

### 1.2 Universal Post-Load Normalization (`DynoUtil::CheckSurfaceCard`, `WellInfo::ReadDynaFile`)
Implement these exact rules in JS after reading raw points:
1. **Validation:** Reject card if `max(Load) == min(Load)` or `max(Position) == min(Position)`.
2. **Position Datum Zeroing:** Find `P_min = min(Position)`. In `.DYN` / Delta-X / `.DYNX` / `.DNS` readers, if `P_min > 0.25`, subtract `P_min` from all positions; `CheckSurfaceCard` further ensures `min(Position) == 0` by subtracting any nonzero `min(Position)`.
3. **Runtime Fraction Normalization (`0..1`):**
   * If `MeasuredRuntime < 0` $\to 0$; if `MeasuredRuntime > 100` $\to 1$; if `MeasuredRuntime > 1` $\to \text{MeasuredRuntime} / 100$.
   * Converted to hours/day in `WellInfo`: `xdg.Runtime = 24 * MeasuredRuntime`.
4. **Decimal Separator Sanitization (`CheckDecimalSeparator` / `CommaToDecimal`):** European `,` decimals (e.g., `"12,34"`) or leading `.` (`".5"`) must be normalized to `"0.5"` / `"."` before `parseFloat`.
5. **Counterbalance Side Sign (`MeasuredCBEupstroke`):** Raw file flag `1` maps to `Upstroke = true` (`-1` in VB), `2` / other nonzero maps to `Downstroke = false` (`0`), and `0` indicates no CBE on disk (`bCBEFromDisk = false`).

---

## 2. Theta Dynamometer ASCII Format (`.DYN` / `.TFR`)

Parsed by `DynoUtil::LoadThetaDynaFile_New` and `LoadThetaDynaFile_Old`. Encoding is ASCII/ANSI text, line-based (`\r\n` or `\n`).

### Line-by-Line Structure
| Line(s) | Field | Type / Format | Units / Notes |
|---|---|---|---|
| `0` | `N` (`dNtsteps`) | `int` | Number of `(Position, Load)` samples |
| `1 .. N` | `Pos[i], Load[i]` | 2 floats separated by comma `,` OR whitespace (`TwoValuesFound`) | **Inches** (`Pos`), **lbf** (`Load`). Read `Pos` then `Load`. |
| `N+1` | `CBEFlag` | `int` (`0`, `1`, or `2`) | `0` = no CBE follows (skip next 2 lines!); `1` = Upstroke CBE; `2` = Downstroke CBE |
| `N+2` *(only if `CBEFlag != 0`)* | `MeasuredCBEffect` | `float` | **lbf** (or unit-system force) |
| `N+3` *(only if `CBEFlag != 0`)* | `MeasuredCBEpos` | `float` | Dimensionless stroke fraction (`0..1`) or inches depending on collector |
| Next | `MeasuredSPM` | `float` | Strokes per minute (`SPM`) |
| Next | `MeasuredStroke` | `float` | Surface stroke length (`in`) |
| Next | `MeasuredTVLoad` | `float` | Traveling valve check load (`lbf`, `0` if unused) |
| Next | `MeasuredSVLoad` | `float` | Standing valve check load (`lbf`, `0` if unused) |
| Next | `DatePresentFlag` | `int` (`> 0` if next line is date) | If `<= 0`, falls back to file modification timestamp |
| Next *(only if `DatePresentFlag > 0`)* | `DynoDate` | `string` | Measurement date/time string |
| Optional last line | `MeasuredRuntime` | `float` or `"Null"` / EOF | `%` runtime (`> 1` divided by `100`) or `0..1` fraction |

---

## 3. Nabla / Lufkin Automation Text Format (`.DAT`)

Parsed by `DynoUtil::LoadNablaDynaFile`. Fixed header lines followed by **separate** raw A/D or scaled `Load` block and `Position` block.

### Exact Line Order & Scaling Formulas
| Line(s) | Variable | Raw Format & Scaling |
|---|---|---|
| `0..2` | Header lines `1..3` | Ignored metadata text lines |
| `3` | Date string `v3` | Trimmed date text |
| `4` | Time string `v4` | Appended to date (`"{v3} {v4}"`); fallback to file mtime if empty |
| `5` | `MeasuredStroke` (`in`) | Float (comma decimals replaced via `CommaToDecimal`) |
| `6` | `LoadMult` (`v5`) | Float scale factor for load |
| `7` | `LoadZero` (`v6`) | Float zero offset subtracted from raw load |
| `8` | `dNtsteps` *(or `CyclePeriod` in Lufkin Automation)* | Classic Nabla: integer point count $N$. Lufkin Automation / Nolen: `CyclePeriod` (seconds per stroke, e.g., `10.75` $\to$ `SPM = 60 / 10.75 = 5.58`). |
| `9` | `CyclePeriod` *(or `N` in Lufkin Automation)* | Classic Nabla: `CyclePeriod` (`SPM = 60 / val`). Lufkin Automation / Nolen: integer $N$ (`>= 16`). |
| `10 .. 10+N-1` | `RawLoad[0..N-1]` | $N$ lines, one value per line |
| `10+N .. 10+2N-1` | `RawPos[0..N-1]` | $N$ lines, one value per line |
| Optional Trailer (skip blank line after `RawLoad`/`RawPos` check) | `v20` (`CBEStrokeFlag`), `v21` (`PosMax`), `v22` (`PosMin`), `v23` (`CBEPosRaw`), `v24` (`MeasuredCBEffect`), `v25`, `v26` | `v20..v26`: numeric lines up to EOF. If `v21 == 0` or `""`, `PosMax = max(RawPos)`, `PosMin = min(RawPos)`. |

*(Field Variants Observed in Real `.DAT` Exports: **Lufkin Automation** `.DAT` uses a 10-line header with `[Stroke, 1, 0, CyclePeriod_sec, N]` on lines `5..9`, where `SPM = 60 / CyclePeriod_sec`. **Nolen Well Analyzer** `.DAT` prepends two header lines (`XXXX`, `C`) shifting the `HH:MM:SS AM/PM` anchor to line `6`, `[Stroke, 1, 0, CyclePeriod_sec, N]` to lines `7..11`, starts positions mid-downstroke requiring rotation to Bottom Dead Center, and appends pumping unit / rod taper / tubing OD-ID telemetry after line `422`.)*

### Scaling Transformation (`LoadNablaDynaFile` lines 252–275)
Let `P_max = max(RawPos)`, `P_min = min(RawPos)`:
$$\text{SurfLoad}[i] = (\text{RawLoad}[i] - \text{LoadZero}) \cdot \text{LoadMult} \quad (\text{lbf})$$
$$\text{SurfPos}[i] = \left|\frac{P_{\min} - \text{RawPos}[i]}{|P_{\min} - P_{\max}|} \cdot \text{MeasuredStroke}\right| \quad (\text{in})$$
*(Note: `RawPos` in Nabla `.DAT` increases downward/inverted; subtracting from `P_min` and normalizing by `|P_min - P_max|` maps the card cleanly onto `[0, MeasuredStroke]`).*
* **CBE from `.DAT`:** Active (`bCBEFromDisk = true`) if `v20 != 0 && v23 != 0 && MeasuredCBEffect != 0`:
  $$\text{MeasuredCBEupstroke} = (\text{v20} == 1), \qquad \text{MeasuredCBEpos} = \left|\frac{P_{\min} - v_{23}}{|P_{\min} - P_{\max}|}\right|$$

---

## 4. Delta-X Text Format (`.TFR` / Delta-X Export)

Parsed by `DynoUtil::LoadDeltaXDynaFile` using sequential token-based `Input()` (comma/newline-delimited values):

| Field Index | Variable | Formula / Notes |
|---|---|---|
| `0` | Header / unused (`v3`) | Ignored scalar/string |
| `1` | `MeasuredSPM` | Float (SPM) |
| `2` | `N` (`dNtsteps`) | Integer count |
| `3` | `LoadScale` (`v4`) | Multiplier |
| `4` | `LoadOffset` (`v5`) | Subtracted before multiply |
| `5` | `CBEAbsentFlag` (`v6`) | `1` $\to$ no CBE (`bCBEFromDisk = false`); any other value $\to$ read next 3 fields |
| *(if `v6 != 1`)* `6..8` | `CBEUpstroke`, `CBEPosRaw`, `CBEffect` | `CBEUpstroke = (val == 1)` |
| Next `2*N` values | `(Pos[i], Load[i])` pairs | `N` pairs |

* **Scaling:**
  * `Stroke = max(Pos) - min(Pos)` (`P_min = min(Pos)`)
  * `SurfLoad[i] = (Load[i] - LoadOffset) * LoadScale`
  * If `P_min > 0.25`: `SurfPos[i] = Pos[i] - P_min`
  * If `bCBEFromDisk`: `MeasuredCBEpos = |CBEPosRaw - P_min| / Stroke`

---

## 5. Dynostar Binary Session Format (`.DNS`)

Parsed by `XDIAG.clsDynostar_Manage` (`ReadDNSFile`, `LoadDNSFile`, little-endian).

### Header & VB6 String Helper
* **Magic (Bytes `0..10`, 11 bytes):** `"DYNOSTAR\r\n "` (`44 59 4E 4F 53 54 41 52 0D 0A 20`)
* **File Version:** `Int16` (`v1`) right at offset `11` (`13` bytes cumulative, or wait: `GetString` reads `Int16 len` + `len` ASCII bytes).
* **`GetString`:** Reads signed `Int16 byteLen`, then `byteLen` ANSI/ASCII bytes.
* **Unit Conversion (`ConvertMeasurement`):** `.DNS` file internals are stored in US/Imperial (`sgFromSystem = 1`): length `in` (`* 2.54` for cm), load `lbf` (`* 4.448222` for N).

### Binary Record Layout (following 11-byte magic)
1. `Int16 Version` (`v1`)
2. `GetString()` (header field 1, discarded) + `GetString()` (header field 2, discarded)
3. `CurrCBE` (`CBECHECK`):
   * `Int64 MeasDate` (.NET `DateTime.ToBinary()` 8-byte tick bitfield or OLE date `Int64`)
   * `Float32 Position`, `Float32 Load`, `Int16 Upstroke`
4. `Int16 mnSessions`: Followed by `mnSessions` session blocks:
   * `Int16 Sentinel` (must equal `-1` = `0xFFFF`, else `"Invalid file format."`)
   * `Int64 StartDate`, `GetString() Description`, `GetString() Notes`
   * `CBE` (`CBECHECK`: `Int64 MeasDate`, `Float32 Position`, `Float32 Load`, `Int16 Upstroke`)
   * `VCheck1` & `VCheck2` (each `VALVECHECK`): `Int64 MeasDate`; **if `MeasDate.ToLongTimeString() != MinValue`**: `Float32 Interval`, `Int16 count`, `Float32[count] Position`, `Float32[count] Load`
   * `AmpPlot` (`AMPCARD`): `Int64 MeasDate`; **if not MinValue**: `Int16 count`, `Float32[count] Position`, `Float32[count] Current`
   * `DynoTrace` (`DYNOCARD`): `Int64 MeasDate`; **if not MinValue**: `Float32 CalcSPM`, `Float32 CalcStroke`, `Int16 count`, `Float32[count] Position`, `Float32[count] Load`
   * `Int16 nCards`: Array of `nCards` `DYNOCARD` entries: `Int64 MeasDate`, `Float32 CalcSPM`, `Float32 CalcStroke`, *(if `Version >= 2`: `Int16 ClamponLoadCell`)*, `Int16 nPts`; *(if `nPts > 0`)* `Float32[nPts] Position`, `Float32[nPts] Load`.

---

## 6. Theta XML Formats (`.DYNX`, `.XDDX`, `.RSTX`)

Verified directly against `MRodstarXML` and workspace sample `Demo_Fluid_Pound.xddx` + `rodstar-schema.xsd`.
* **XML Namespace:** `xmlns:r="urn:schemas-gotheta-com:rodstar"`

### A. `.DYNX` Standalone Dynamometer XML (`LoadThetaDYNxFile` / `StoreDYNXFile`)
Root element `<r:dyn lang="en-US">`. Elements under `<r:dyn>`:
* `<r:dynamometer-card>`: Contains `<r:dynamometer-card-point Order="0">` children, each containing `<r:surface-load>` (lbf) and `<r:surface-position>` (in; auto-zeroed if `min > 0.25`).
* Optional metadata scalars: `<r:cbe-stroke>` (`1` upstroke / `-1` or other), `<r:cbe-effect>`, `<r:cbe-pos>`, `<r:measured-spm>`, `<r:spm>`, `<r:measured-stroke>`, `<r:tv-load>`, `<r:sv-load>`, `<r:date-entered>`, `<r:dyno-date>`.

### B. `.XDDX` / `.RSTX` Well & Deviated Card XML (`Demo_Fluid_Pound.xddx`)
Root `<r:xdiag>` (or `<r:rodstar>`) containing `<r:input>` (82 child elements in `Demo_Fluid_Pound.xddx`) and optional `<r:output>`:
* `<r:input>` key card elements:
  * `<r:company-name>`, `<r:well-name>`, `<r:user-name>`, `<r:date>`
  * `<r:pump-depth>` (ft), `<r:fluid-level>` (ft), `<r:pump-intake-pressure>`, `<r:pumping-speed>` (SPM), `<r:runtime>` (hr/day), `<r:gross-production>` (BPD)
  * `<r:dyno-source>` (`3`), `<r:dyno-file>`
  * `<r:measured-dynamometer-card>` $\to$ `<r:measured-dynamometer-card-point>` (`<r:surface-load>`, `<r:surface-position>`)
  * `<r:xdiag-dynamometer-card>` $\to$ `<r:xdiag-dynamometer-card-point>` (`<r:surface-load>`, `<r:surface-position>`) — corrected card points used by solver.

---

## 7. Theta Binary Project Files (`.XDG` & `.RDG`)

Verified byte-for-byte against `XDIAG.LoadXDG::LoadInputData` / `LOADRDG::LoadInputData` and sample `demo_fluid_pound.xdg` (3,971 bytes, `ThisVersion = 19`) and `demo_fluid_pound.rdg` (`ThisVersion = 19`). All numbers are **little-endian IEEE-754**. Strings come in two forms:
* `FixedStr(N)`: $N$ ASCII bytes, space-padded on right (trim trailing spaces).
* `VarStr` (`FILEIO::GetString`): `Int16 byteLen` followed by `byteLen` ASCII bytes.

### Verified Header & Input Layout (`.XDG`, up to `ThisVersion <= 27`)
| Offset | Type | Field | Verified Value (`demo_fluid_pound.xdg`) |
|---|---|---|---|
| `0..8` | `8 bytes` | Magic | `"XDIAG\r\n\x1a"` (`58 44 49 41 47 0D 0A 1A`) |
| `8..10` | `Int16` | `ThisVersion` | `19` (`0x0013`) |
| `10..50` | `FixedStr(40)` | `ACompanyName` | `"Major One"` |
| `50..90` | `FixedStr(40)` | `WellName` | `"ABC100"` |
| `90..130` | `FixedStr(40)` | `UserName` | `"Demo User"` |
| `130..170` | `FixedStr(40)` | `UserDate` | `"25-Nov-06"` |
| `170..190` | `5 × Float32` | `PumpDepth`, `FluidLevel`, `SPM`, `Runtime`, `GrossProduction` *(note: `.RDG` omits `Runtime` & `GrossProduction`!)* | `3254.0, 3254.0, 8.22, 13.4, 121.0` |
| `190..192` | `Int16` | `DynaSource` | `3` |
| `192..320` | `FixedStr(128)` | `DynaFile` | `"1230ER.DAT"` |
| `320..` | `VarStr` | `DynoDate` | `"11-25-1997"` |
| Next | `Int16`, `VarStr`, `Int16`, `Float32`, `Float32` | `LeutertDynamometer`, `LeutertModel`, `LeutertSpring`, `LeutertScale`, `MeasuredStroke` | `0, "", 0, 0.0, 73.742` |
| Next | `Int16`, `8 × Float32`, `Int16`, `3 × Float32` | `PumpType`, `PlungerSize`, `WaterCut`, `WaterSPGR`, `OilAPI`, `FluidSPGR`, `Friction`, `TubingOD`, `TubingID`, `TubingAnchored`, `TubingAnchorDepth`, `TubingPressure`, `CasingPressure` | `Plunger=2.0`, etc. |
| Next | `Int16 numRods` + `numRods × Section` | Per `RodSection` (**54 bytes** if `ver < 26`; **56 bytes** if `ver >= 26` where `Grade` is `Int32` instead of `Int16`): `Grade`, `Diameter`, `length`, `SuckerRodLength`, `RodDensity`, `RodWeight`, `Elasticity`, `Area`, `FixedStr(20) RodType`, `TensileStrength` | `numRods=3`: ends at byte `558` |
| Next | `Float32`, `FixedStr(10)`, `Int16` | `ServiceFactor`, `UnitID`, `IDEntered` | `0.9`, `"CL57"`, `-1` |
| Next | `3 × FixedStr(40)`, `5 × Int16`, `5 × Float32`, `5 × Float32`, `19 × Float32`, `VarStr` | `PUDataRec`: `Manuf`, `UnitName`, `APIDesignation`, `UnitType`, `RequiredRotation`, `CrankRotation`, `CrankHole`, `CrankHoles`, `CrankRadii[0..4]`, `Strokes[0..4]`, `KinematicStroke`, `R`, `A`, `C`, `I`, `K`, `P`, `M`, `S`, `V0`, `DrumDiamRatio`, `SprocketRadius`, `SprocketDistance`, `Unbalance`, `CrankOffset`, `StructRating`, `GearboxRating`, `MaxStroke`, `ArtInertia`, `OtherInfo` | `Lufkin Conventional`, `C-228D-173-100`, `R=27, A=129...` |
| Next | `Float32`, `2 × Int16` | `ElectricityCost`, `PowerMeterType`, `CalcMotorSize` *(if `ver < 8`, 3 legacy fields + `VarStr` follow here)* | |
| Next | `Int16`, `3 × Float32`, `VarStr` | `CBDataType`, `CBEffect`, `CBAngle`, `M(2)` (in-lbs), `CBDataFile` | `1, 0, 0, 354070.2, ""` |
| Next | `Int16 dNtsteps` + `dNtsteps × 2 Float32` | Measured surface card pairs `(dSurfPos[i], dSurfLoad[i])` in `(in, lbf)` | `50` pairs ending at byte `1288` |
| Next | `2 × Int16`, `13 × Float32` *(if `ver>=18`; `14` if `ver<18`; `16` if `13<=ver<18`)*, then *(if `ver>=18`)* `2 × Int16 n1, n2` + `n2 × 2 Float32` | Legacy scalar placeholders + corrected `SurfPos[i], SurfLoad[i]` pairs | `n2=50` pairs at byte `1348` |
| Next *(if `ver >= 3`)* | `Int16 giFluidLevelSource`, `Float32 UPumpIntakePressure`, `Int16 gbUseIPR`, `Int16 giIPRMethod`, `3 × Float32 (MidPerf, StaticBHP, BubblePt)`, `Int16 gnTestPoints` + `gnTestPoints × (Int16, 3 × Float32)` | IPR / intake block | |
| Version Extensions | `ver >= 4`: `Int16 gbProducingBelowBPP`; `ver >= 5`: `VarStr FileComment`; `ver >= 6`: `Int16 gbCalcFetkovichN`, `Float32 FetkovichN`; `ver >= 7`: `Float32 MeasuredTVLoad`, `MeasuredSVLoad`; `ver >= 8/9+`: `Motor::ReadMotorData` (`Int16 ver=1`, `Int16 MotorKind`, `VarStr Size`, `VarStr Setting`); `ver >= 9`: `gbIncludeBuoyancy`; `ver >= 10`: `gbCalcFriction`; `ver >= 11/14`: `gbCalcFluidSPGR`; `ver >= 12`: `gbClampOn`; `ver >= 16`: `giDynoCorrectKinematic`, `giDynoCorrectPhase`, `gfDynoPhaseAdjustment`, `gfDynoTOSAdjustment`; `ver >= 19`: `giDynoDetectKinematic`, `giDynoDetectPhase`; `ver >= 17`: `gfDynoLoadAdjustment`; `ver >= 20 && UnitType==8`: `bUnknownUnbalance`; `ver >= 21`: `StuffingBoxFriction`; `ver > 21 && UnitType==10`: `AdjustedStrokeLength`; `ver > 22`: `PR_Diameter`; `ver >= 24`: `VSP`; `ver >= 25`: `VFD`; `ver >= 27`: `UseCustomizedPULists` | Followed by calculated output block and final 4-byte EOF trailer (`Int16 OutVer` in `{25, 33}`, `Int16 OutputSavedFlag`). |

---

## 8. Counterbalance, INI Import & CSV Output Formats

* **Counterbalance Files (`CBFile.dll`, `LOADCBL`):**
  * Binary `.cbl`: `11-byte` magic (`CBMagic`), `Int16 version (<= 5)`, crank/beam metadata, `4` crank/beam counterweight slots × `3` auxiliary weights, position matrix, `BalancedMCM`, `ExistingMCM` (`ver >= 2`), `CrankType` (`ver >= 3`), `CrankRotation` (`ver >= 4`).
  * XML `.cblx` / `.xblx`: `<input>` root with `<CBVersion>`, `<DemoFlags>`, `<m_sCompanyName>`, `<m_sWellName>`, `<m_sUserName>`, `<m_sUnitTypeKey>`, `<m_dMoment>`, counterweight & aux-weight lists (`LoadXML_CwtList`, `LoadXML_AuxwtList`).
  * Clipboard XML (`thetaclp_master.xml` via `CLIPXML`): `<THETA_CLIPXML><THETA_CBALANCE><clipboardM>...</clipboardM><m_sngE>...</m_sngE></THETA_CBALANCE></THETA_CLIPXML>`.
* **Theta INI Import (`.IMP` via `XDIAG::ImportFile`):** Standard Windows INI file with `[XDW Data]` (or `[RDW Data]`) key-value pairs loaded via `GetPrivateProfileString`.
* **CSV Output (`xdiag-output1.csv` via `Results::OutputToCSVFile`):**
  * Line 1: `number of upstroke points: <NtstepsUpstroke>`
  * Line 2: `index, surface Loads, crank angles, surface positions, permissible loads, torque factors, existing net torques, bal.min.torque net torques`
  * Rows `0 .. Ntsteps-1`: comma-separated floats `(i, SurfLoad[i], Thetac[i], SurfPos[i], PermLoad[i], Tf[i], Tnet[2][i], Tnet[1][i])`.

---

## 9. JavaScript Implementation Skeleton (Unified Parser Dispatcher)

```javascript
export function normalizeSurfaceCard(points, runtime = 0) {
  let minPos = Infinity, maxPos = -Infinity, minLoad = Infinity, maxLoad = -Infinity;
  for (const p of points) {
    if (p.pos < minPos) minPos = p.pos;
    if (p.pos > maxPos) maxPos = p.pos;
    if (p.load < minLoad) minLoad = p.load;
    if (p.load > maxLoad) maxLoad = p.load;
  }
  if (maxPos === minPos || maxLoad === minLoad) throw new Error("Degenerate surface card");
  const shifted = minPos !== 0 ? points.map(p => ({ pos: p.pos - minPos, load: p.load })) : points;
  const rtFrac = runtime < 0 ? 0 : runtime > 100 ? 1 : runtime > 1 ? runtime / 100 : runtime;
  return { points: shifted, stroke: maxPos - minPos, runtimeFraction: rtFrac };
}

export function parseThetaDyn(text) {
  const num = s => parseFloat(String(s).trim().replace(",", "."));
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter((_, i, a) => i < a.length - 1 || _ !== "");
  const n = parseInt(lines[0], 10);
  let idx = 1;
  const raw = [];
  for (let i = 0; i < n; i++, idx++) {
    const parts = lines[idx].includes(",") ? lines[idx].split(",") : lines[idx].split(/\s+/);
    raw.push({ pos: num(parts[0]), load: num(parts[1]) });
  }
  const cbeFlag = parseInt(lines[idx++], 10);
  let cbEffect = 0, cbePos = 0;
  if (cbeFlag !== 0) { cbEffect = num(lines[idx++]); cbePos = num(lines[idx++]); }
  const spm = num(lines[idx++]), stroke = num(lines[idx++]);
  const tvLoad = num(lines[idx++]), svLoad = num(lines[idx++]);
  const hasDate = parseInt(lines[idx++], 10) > 0;
  const dynoDate = hasDate ? lines[idx++] : null;
  const rtRaw = idx < lines.length && lines[idx] !== "Null" ? num(lines[idx]) : 0;
  return { ...normalizeSurfaceCard(raw, rtRaw), spm, stroke, cbeFlag, cbEffect, cbePos, tvLoad, svLoad, dynoDate };
}
```
