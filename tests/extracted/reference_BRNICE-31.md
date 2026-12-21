# SROD reference data — BRNICE-31

| | |
|---|---|
| Source input | `BRENICE-31.inp6e` |
| Source report | `GS-BRNICE-31.docx` |
| Well | BRNICE-31 |
| Company | kpc |
| Analyst | GS |
| SROD version | 8.8.2 Beta 1 |
| Case | Base Case (Base Case) |
| Well type (report) | Deviated |

## Input data

### Well / pump / tubing

| Parameter | Value |
|---|---|
| Pump depth | 6000.0 ft |
| Pump diameter (bore) | 2.25 in |
| Pump intake pressure | 1100.0 psi |
| Tubing head (flowline) pressure | 50.0 psi |
| Tubing anchor depth | 5900.0 ft |
| Tubing gradient | 0.433 psi/ft |
| Tubing size | 4.0 in |
| Water cut | 0.0 % |
| Separator pressure | 40.0 psi |
| Casing head pressure | 0.0 psi |
| Deviation survey points | 44  |

### Pumping unit

| Parameter | Value |
|---|---|
| Unit ID | LC912-365-168 |
| Description | LUFKIN C912-365-168 WITH 94110B CRANKS |
| Reducer rating | 912 in-lbs |
| Structure rating | 36500 lbs |
| Reducer speed ratio | 28.69 |
| Crank hole | 1 - 169.4 (in) |
| Rotation | CW / well to left |
| Existing structure unbalance | -1500.0 lbs |

### Prime mover

| Parameter | Value |
|---|---|
| Motor ID / key | BA100HP / 140.0 |
| Description | BALDOR 100HP TEFC 50HZ 380V FR449T (140 A) |
| Rated power / voltage / frequency | 100 hp / 380 V / 60 Hz |

### Rod string (tapers top → bottom)

| # | Rod | Diam (in) | Length (ft) | Tensile (psi) | Modulus (MM psi) | Weight (lb/ft) | Guide |
|---|---|---|---|---|---|---|---|
| 1 | NORRIS 97 | 1.0 | 2150.0 | 140000.0 | 30.5 | 2.89 | N |
| 2 | NORRIS 97 | 0.875 | 3600.0 | 140000.0 | 30.5 | 2.19 | N |
| 3 | API K | 1.5 | 250.0 | 90000.0 | 30.5 | 6.0 | N |
| | **Total** | | **6000.0** | | | | |

### Operating / model settings

| Parameter | Value |
|---|---|
| Pumping speed | 6.98 SPM |
| Speed variation option (varied) | 1.0  |
| Pump fillage option | 1.0  |
| Percent pump fillage | 0.0 % |
| Service factor | 1.0  |
| Upstroke damping factor | 0.05  |
| Downstroke damping factor | 0.15  |
| Non-dimensional fluid damping | 1.5  |
| Pump friction | 200.0 lbs |
| Stuffing box friction | 100.0 lbs |
| Pump load adjustment | 0.0 lbs |
| Pump load coefficient | 5.0 lbs/ft/s |
| Buoyant weight adjustment | 0.0 lbs |
| Rod friction coefficient | 0.2  |
| Molded / wheeled / other guide friction ratio | 1.5 / 0.1 / 2.0  |
| Molded guide type | Norris PPS-Standard  |
| Max side load: base / molded / wheeled | 50.0 / 40.0 / 200.0 lbs/rod |
| Rod length: steel / fiberglass | 25.0 / 37.5 ft |
| Runtime | 24.0 h/d |
| Electric cost | 10.0 cents/kWh |
| Nominal belt slip | 1.0 % |
| C'bal option (0 = SROD defined) | 0.0  |
| Sheave option (0 = computed) | 0.0  |

_Notes: `PumpFillageOption = 1.0` means COMPLETE pump fillage (report shows 100% fillage); `SpeedVariationKey = 1.0` = VARIED speed; `PumpingSpeedOption = 1.0`._

## Output data (from the exported report)

### Summary

| Section | Parameter | Value |
|---|---|---|
| Prime mover | Max speed (rpm) | 1017 |
| Prime mover | Min speed (rpm) | 943 |
| Prime mover | Speed variation (%) | 7.3 |
| Prime mover | Cyclic load factor | 1.943 |
| Prime mover | Power required (hp) | 50.7 |
| Prime mover | Peak regenerative power (hp) | -39.04 |
| Prime mover | Motor load (% of rating) | 50.7 |
| Prime mover | Prime mover output (hp) | 26.09 |
| Prime mover | Sheave ratio (unit/prime mover) | 4.915 |
| Pumping unit | Actual max load (lbs) | 26570 |
| Pumping unit | Actual min load (lbs) | 8223 |
| Pumping unit | Average pumping speed (SPM) | 6.99 |
| Pumping unit | Max load (% of rating) | 72.8 |
| Pumping unit | Polished rod power (hp) | 23.48 |
| Pumping unit | Unit and drive train loss (hp) | 2.61 |
| Pumping unit | Computed surface stroke (in) | 169.4 |
| Reducer (in balance) | Max torque (M in-lbs) | 913.2 |
| Reducer (in balance) | Min torque (M in-lbs) | -303.9 |
| Reducer (in balance) | Counterbalance moment (M in-lbs) | 1756.2 |
| Reducer (in balance) | Counterbalance effect (x100 lbs) | 204.19 |
| Reducer (in balance) | Percent of reducer rating (%) | 100.1 |
| Downhole | Gross stroke (in) | 152.2 |
| Downhole | Net stroke (in) | 152.0 |
| Downhole | Gross BPD @100% eff. | 628 |
| Downhole | Gross BPD @80% eff. | 502 |
| Downhole | Net BPD @100% eff. | 627 |
| Downhole | Net BPD @80% eff. | 502 |
| Downhole | Tubing stretch (in) | 0.2 |
| Downhole | Lost displacement (bpd) | 1 |
| Downhole | Loss along rod string (hp) | 5.97 |
| Downhole | Pump power (hp) | 17.51 |
| Downhole | Pump fillage (%) | 100 |
| Non-dimensional | Fo/S/Kr | 0.13 |
| Non-dimensional | N/No' | 0.17 |
| Other basic data | Reducer rating (in-lbs) | 912 |
| Other basic data | Overall speed ratio | 141.0 |
| Other basic data | Buoyant rod weight (lbs) | 13698 |
| Other basic data | Total load on pump Fo (lbs) | 6155 |
| Other basic data | SV load (lbs) | 13398 |
| Other basic data | TV load (lbs) | 20153 |
| Electric | Input to motor, true (hp) | 30.91 |
| Electric | Input to motor, detent (hp) | 36.66 |
| Electric | Peak upstroke / downstroke amps | 143.6 / 147.5 |
| Electric | Thermal current (amps) | 81.8 |
| Electric | Average / max / min power factor | 0.553 / 0.899 / -0.564 |
| Electric | Demand (kW) | 23.1 |
| Electric | Motor load (% of rated amps) | 58.4 |
| Electric | Electrical CLF | 1.0736 |
| Electric | KVA | 41.7 |
| Efficiencies | Overall surface equipment eff. (%) | 76.0 |
| Efficiencies | Motor efficiency (%) | 84.4 |
| Efficiencies | Rod efficiency (%) | 74.6 |
| Efficiencies | Overall system efficiency (%) | 56.7 |

### Rod loading at top of each taper

| Taper | Rod | Diam (in) | Max load (lbs) | Min load (lbs) | Max stress (psi) | Min stress (psi) | Rod loading @ SF=1.0 |
|---|---|---|---|---|---|---|---|
| 1 | NORRIS 97 | 1.0 | 26470 | 8323 | 33703 | 10597 | 53% |
| 2 | NORRIS 97 | 0.875 | 18305 | 4068 | 30442 | 6766 | 52% |
| 3 | API K | 1.5 | 3676 | -3521 | 2080 | -1993 | 17% |

### Buckling (axial/buckling report)

| Item | Value |
|---|---|
| Max buckling (lbs) | 199 |
| Location of max buckling (ft) | 6000 |
| Buckling starts at (ft) | 5960 |
| Neutral point MD (ft) | 5260 |
| Neutral point rod diameter (in) | 0.875 |
| Neutral point max/min load (lbs) | 8212 / -8 |

### Side / drag load

| Item | Value |
|---|---|
| Max side load (lbs/rod) | 49 |
| Max drag load (lbs/rod) | 10 |
| Rod length steel / fiberglass (ft) | 25 / 37.5 |

### Warnings

- None.

> Full report text: `report_text/BRNICE-31.txt`
