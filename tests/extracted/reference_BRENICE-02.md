# SROD reference data — BRENICE-02

| | |
|---|---|
| Source input | `BRENICE-02.inp6e` |
| Source report | `GS-BRENICE-02.docx` |
| Well | BRENICE-02 |
| Company | KALABSHA |
| Analyst |  |
| SROD version | 8.8.2 Beta 1 |
| Case | Base Case (Base Case) |
| Well type (report) | Deviated |

## Input data

### Well / pump / tubing

| Parameter | Value |
|---|---|
| Pump depth | 8300.0 ft |
| Pump diameter (bore) | 1.75 in |
| Pump intake pressure | 733.0 psi |
| Tubing head (flowline) pressure | 120.0 psi |
| Tubing anchor depth | 8285.0 ft |
| Tubing gradient | 0.411 psi/ft |
| Tubing size | 3.0 in |
| Water cut | 0.0 % |
| Separator pressure | 40.0 psi |
| Casing head pressure | 0.0 psi |
| Deviation survey points | 116  |

### Pumping unit

| Parameter | Value |
|---|---|
| Unit ID | LC1280-427-192 |
| Description | LUFKIN C1280-427-192 (106110C CRANKS) |
| Reducer rating | 1280 in-lbs |
| Structure rating | 42700 lbs |
| Reducer speed ratio | 28.05 |
| Crank hole | 1 - 193.4 (in) |
| Rotation | CCW / well to right |
| Existing structure unbalance | -995.0 lbs |

### Prime mover

| Parameter | Value |
|---|---|
| Motor ID / key | BA100HP / 140.0 |
| Description | BALDOR 100HP TEFC 50HZ 380V FR449T (140 A) |
| Rated power / voltage / frequency | 100 hp / 380 V / 60 Hz |

### Rod string (tapers top → bottom)

| # | Rod | Diam (in) | Length (ft) | Tensile (psi) | Modulus (MM psi) | Weight (lb/ft) | Guide |
|---|---|---|---|---|---|---|---|
| 1 | NORRIS 97 | 1.0 | 2300.0 | 140000.0 | 30.5 | 2.89 | N |
| 2 | NORRIS 97 | 1.0 | 250.0 | 140000.0 | 30.5 | 2.89 | M |
| 3 | NORRIS 97 | 0.875 | 2700.0 | 140000.0 | 30.5 | 2.19 | N |
| 4 | NORRIS 97 | 0.75 | 2350.0 | 140000.0 | 30.5 | 1.62 | M |
| 5 | API D | 1.0 | 700.0 | 115000.0 | 30.5 | 2.904 | M |
| | **Total** | | **8300.0** | | | | |

### Operating / model settings

| Parameter | Value |
|---|---|
| Pumping speed | 6.5 SPM |
| Speed variation option (varied) | 1.0  |
| Pump fillage option | 1.0  |
| Percent pump fillage | 0.0 % |
| Service factor | 0.9  |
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
| Prime mover | Max speed (rpm) | 1016 |
| Prime mover | Min speed (rpm) | 946 |
| Prime mover | Speed variation (%) | 6.9 |
| Prime mover | Cyclic load factor | 1.722 |
| Prime mover | Power required (hp) | 51.04 |
| Prime mover | Peak regenerative power (hp) | -36.33 |
| Prime mover | Motor load (% of rating) | 51.0 |
| Prime mover | Prime mover output (hp) | 28.68 |
| Prime mover | Sheave ratio (unit/prime mover) | 5.394 |
| Pumping unit | Actual max load (lbs) | 29276 |
| Pumping unit | Actual min load (lbs) | 12211 |
| Pumping unit | Average pumping speed (SPM) | 6.5 |
| Pumping unit | Max load (% of rating) | 68.6 |
| Pumping unit | Polished rod power (hp) | 25.81 |
| Pumping unit | Unit and drive train loss (hp) | 2.87 |
| Pumping unit | Computed surface stroke (in) | 193.4 |
| Reducer (in balance) | Max torque (M in-lbs) | 938.0 |
| Reducer (in balance) | Min torque (M in-lbs) | -324.2 |
| Reducer (in balance) | Counterbalance moment (M in-lbs) | 2064.1 |
| Reducer (in balance) | Counterbalance effect (x100 lbs) | 218.31 |
| Reducer (in balance) | Percent of reducer rating (%) | 73.3 |
| Downhole | Gross stroke (in) | 178.6 |
| Downhole | Net stroke (in) | 178.1 |
| Downhole | Gross BPD @100% eff. | 415 |
| Downhole | Gross BPD @80% eff. | 332 |
| Downhole | Net BPD @100% eff. | 414 |
| Downhole | Net BPD @80% eff. | 331 |
| Downhole | Tubing stretch (in) | 0.5 |
| Downhole | Lost displacement (bpd) | 1 |
| Downhole | Loss along rod string (hp) | 5.07 |
| Downhole | Pump power (hp) | 20.75 |
| Downhole | Pump fillage (%) | 100 |
| Non-dimensional | Fo/S/Kr | 0.19 |
| Non-dimensional | N/No' | 0.2 |
| Other basic data | Reducer rating (in-lbs) | 1280 |
| Other basic data | Overall speed ratio | 151.3 |
| Other basic data | Buoyant rod weight (lbs) | 16885 |
| Other basic data | Total load on pump Fo (lbs) | 6731 |
| Other basic data | SV load (lbs) | 16585 |
| Other basic data | TV load (lbs) | 23916 |
| Electric | Input to motor, true (hp) | 33.29 |
| Electric | Input to motor, detent (hp) | 37.42 |
| Electric | Peak upstroke / downstroke amps | 139.8 / 140.9 |
| Electric | Thermal current (amps) | 81.6 |
| Electric | Average / max / min power factor | 0.581 / 0.897 / -0.548 |
| Electric | Demand (kW) | 24.8 |
| Electric | Motor load (% of rated amps) | 58.3 |
| Electric | Electrical CLF | 1.0787 |
| Electric | KVA | 42.7 |
| Efficiencies | Overall surface equipment eff. (%) | 77.5 |
| Efficiencies | Motor efficiency (%) | 86.2 |
| Efficiencies | Rod efficiency (%) | 80.4 |
| Efficiencies | Overall system efficiency (%) | 62.3 |

### Rod loading at top of each taper

| Taper | Rod | Diam (in) | Max load (lbs) | Min load (lbs) | Max stress (psi) | Min stress (psi) | Rod loading @ SF=0.9 |
|---|---|---|---|---|---|---|---|
| 1 | NORRIS 97 | 1.0 | 29176 | 12311 | 37148 | 15675 | 62% |
| 2 | NORRIS 97 | 1.0 | 21053 | 7010 | 26806 | 8926 | 46% |
| 3 | NORRIS 97 | 0.875 | 20504 | 6606 | 34098 | 10987 | 61% |
| 4 | NORRIS 97 | 0.75 | 13547 | 2222 | 30665 | 5031 | 62% |
| 5 | API D | 1.0 | 6925 | -1373 | 8818 | -1748 | 40% |

### Buckling (axial/buckling report)

| Item | Value |
|---|---|
| Max buckling (lbs) | 200 |
| Location of max buckling (ft) | 8300 |
| Buckling starts at (ft) | 8217 |
| Neutral point MD (ft) | 7304 |
| Neutral point rod diameter (in) | 0.75 |
| Neutral point max/min load (lbs) | 8731 / -3 |

### Side / drag load

| Item | Value |
|---|---|
| Max side load (lbs/rod) | 0 |
| Max drag load (lbs/rod) | 0 |
| Rod length steel / fiberglass (ft) | 25 / 37.5 |

### Warnings

- Slimhole couplings have been added to the rod 'NORRIS 97' for taper diameter of 1 in.

> Full report text: `report_text/BRENICE-02.txt`
