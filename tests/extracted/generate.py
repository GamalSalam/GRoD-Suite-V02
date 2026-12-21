"""Generate structured input JSON and reference sheets from the .inp6e + report values."""
import json, math, os
import xml.etree.ElementTree as ET
from verify import OUT, AXIAL, load_case, arr, num, UNITS, INP_FILE

HERE = os.path.dirname(os.path.abspath(__file__))
REPORT_DIR = r"C:\myGit\GSuite\SROD\report"
REPORT_DOC = {"BRENICE-02": "GS-BRENICE-02.docx", "BRNICE-31": "GS-BRNICE-31.docx"}
CASES = ["BRENICE-02", "BRNICE-31"]

def to_num(txt):
    if txt is None or txt == "":
        return None
    try:
        return float(txt)
    except ValueError:
        return txt

def parse_full(name):
    root = ET.parse(os.path.join(REPORT_DIR, INP_FILE[name])).getroot()
    case = root.find("Case")
    d = {}
    for el in case:
        txt = (el.text or "").strip()
        if txt == "":
            d[el.tag] = None
        elif el.tag.endswith("Array"):
            vals = [x for x in txt.split(":")]
            d[el.tag] = [to_num(v) for v in vals]
        else:
            d[el.tag] = to_num(txt)
        attrs = {k: v for k, v in el.attrib.items()}
        if attrs:
            d[el.tag + "__attrs"] = attrs
    return d

def deviation(d):
    md = d.get("MeasuredDepthArray") or []
    inc = d.get("InclinationFromVerticalArray") or []
    az = d.get("AzimuthFromNorthArray") or []
    n = int(d.get("DeviationDataCount") or 0)
    # arrays may be shorter than DeviationDataCount with trailing scalar replication
    out = []
    for i in range(min(n, max(len(md), len(inc), len(az)))):
        out.append(dict(md=md[i] if i < len(md) else None,
                        inc=inc[i] if i < len(inc) else None,
                        az=az[i] if i < len(az) else None))
    return out

# ---------------- inputs.json ----------------
allin = {}
for case in CASES:
    d = parse_full(case)
    rec = dict(case=case, source_input=os.path.join(REPORT_DIR, INP_FILE[case]),
               source_report=os.path.join(REPORT_DIR, REPORT_DOC[case]),
               pumping_unit=dict(id=d.get("PumpingUnitID"),
                                 key=d.get("PumpingUnitKey"),
                                 description=UNITS[d["PumpingUnitID"]]["UnitDescription"],
                                 reducer_rating=d.get("PumpingUnitKey") and float(UNITS[d["PumpingUnitID"]]["ReducerRating"]),
                                 structure_rating=float(UNITS[d["PumpingUnitID"]]["StructureRating"]),
                                 reducer_speed_ratio=float(UNITS[d["PumpingUnitID"]]["ReducerSpeedRatio"]),
                                 crank_hole=d.get("CrankHole"),
                                 rotation_sense="CCW / well to right" if d.get("RotationKey") == -1 else "CW / well to left",
                                 existing_structure_unbalance=d.get("ExistingStructureUnbalance")),
               motor=dict(id=d.get("MotorID"), key=d.get("MotorKey")),
               well=dict(
                   name=d.get("WellName"), type="Deviated" if int(d.get("WellDeviationType") or 0) else "Vertical",
                   pump_depth_ft=d.get("PumpDepth"), pump_diameter_in=d.get("PumpDiameter"),
                   pump_intake_pressure_psi=d.get("PumpIntakePressure"),
                   tubing_anchor_depth_ft=d.get("TubingAnchorLocation"),
                   tubing_gradient_psi_ft=d.get("TubingGradient"), tubing_size_in=d.get("TubingSize"),
                   tubing_head_pressure_psi=d.get("TubingHeadPressure") if d.get("TubingHeadPressure") is not None else d.get("FlowlinePressure"),
                   fluid_level_oil_gravity=d.get("FluidLevelOilGravity"),
                   water_cut=d.get("WaterCut"), water_specific_gravity=d.get("WaterSpecGravity"),
                   separator_pressure_psi=d.get("SeparatorPressure"), casing_head_pressure_psi=d.get("CasingHeadPressure"),
                   deviation_points=int(d.get("DeviationDataCount") or 0)),
               operation=dict(pumping_speed_spm=d.get("PumpingSpeed"), pumping_speed_option=d.get("PumpingSpeedOption"),
                              percent_pump_fillage=d.get("PercentPumpFillage"), pump_fillage_option=d.get("PumpFillageOption"),
                              incomplete_fillage_option=d.get("IncompleteFillageOption"),
                              runtime_h_per_d=d.get("Runtime"), power_line_frequency_hz=d.get("PowerLineFrequency"),
                              service_factor=d.get("ServiceFactor"),
                              upstroke_damping=d.get("UpStrokeDampingFactor"), downstroke_damping=d.get("DownStrokeDampingFactor"),
                              non_dimensional_fluid_damping=d.get("NonDimensionalFluidDamping"),
                              stuffing_box_friction_lbs=d.get("StuffingBoxFriction"),
                              pump_friction_lbs=d.get("PumpFriction"),
                              pump_load_adjustment_lbs=d.get("PumpLoadAdjustment"),
                              pump_load_coefficient=d.get("PumpLoadCoefficient"),
                              buoyant_weight_adjustment_lbs=d.get("BuoyantWeightAdjustment"),
                              cbal_option=d.get("CBalOption"), sheave_option=d.get("SheaveOption"),
                              nominal_belt_slip_pct=d.get("NominalBeltSlip"), speed_variation_key=d.get("SpeedVariationKey"),
                              electric_cost_cents_per_kwh=d.get("ElectricCost"),
                              max_side_load_base=d.get("MaxSideLoadForBaseRod"),
                              max_side_load_molded=d.get("MaxSideLoadForMoldedGuide"),
                              max_side_load_wheeled=d.get("MaxSideLoadForWheeledGuide"),
                              rod_friction_coefficient=d.get("RodFrictionCoefficient"),
                              molded_guide_friction_ratio=d.get("MoldedGuideFrictionRatio"),
                              wheeled_guide_friction_ratio=d.get("WheeledGuideFrictionRatio"),
                              other_guide_friction_ratio=d.get("OtherGuideFrictionRatio"),
                              molded_guide_type=d.get("MoldedGuideType"),
                              rod_length_steel_ft=d.get("RodLengthForSteel"),
                              rod_length_fiberglass_ft=d.get("RodLengthForFiberglass")),
               rod_string=[],
               deviation=deviation(d),
               raw_fields=d)
    n = int(d.get("TaperCount") or 0)
    for i in range(n):
        rec["rod_string"].append(dict(
            index=i + 1,
            rod_type_raw_id=d["RodTypeArray"][i] if d.get("RodTypeArray") and i < len(d["RodTypeArray"]) else None,
            diameter_in=d["TaperDiameterArray"][i],
            length_ft=d["TaperLengthArray"][i],
            tensile_psi=d["TaperMTSArray"][i],
            modulus_mpsi=d["TaperModulusArray"][i],
            weight_lb_ft=d["TaperWeightArray"][i],
            guide_type=d["RodGuideTypeArray"][i] if d.get("RodGuideTypeArray") and i < len(d["RodGuideTypeArray"]) else None,
            guide_weight=(d.get("RodGuideWeightArray") or [])[i] if d.get("RodGuideWeightArray") else 0))
    rec["rod_string_total_ft"] = sum(r["length_ft"] for r in rec["rod_string"])
    allin[case] = rec

with open(os.path.join(HERE, "inputs.json"), "w", encoding="utf-8") as fh:
    json.dump(allin, fh, indent=2, default=str)

# ---------------- reference sheets ----------------
FLOWLINE = {"BRENICE-02": 120, "BRNICE-31": 50}
for case in CASES:
    o = OUT[case]
    d = allin[case]
    rs = d["rod_string"]
    L = []
    A = L.append
    A("# SROD reference data — %s" % case)
    A("")
    A("| | |")
    A("|---|---|")
    A("| Source input | `%s` |" % os.path.basename(d["source_input"]))
    A("| Source report | `%s` |" % os.path.basename(d["source_report"]))
    A("| Well | %s |" % d["well"]["name"])
    A("| Company | %s |" % d["raw_fields"].get("Company"))
    A("| Analyst | %s |" % (d["raw_fields"].get("Analyst") or ""))
    A("| SROD version | %s |" % d["raw_fields"].get("Version"))
    A("| Case | %s (Base Case) |" % (d["raw_fields"].get("CaseName") or "Base Case"))
    A("| Well type (report) | Deviated |")
    A("")
    A("## Input data")
    A("")
    A("### Well / pump / tubing")
    A("")
    A("| Parameter | Value |")
    A("|---|---|")
    w = d["well"]
    for label, key, unit in [
        ("Pump depth", "pump_depth_ft", "ft"), ("Pump diameter (bore)", "pump_diameter_in", "in"),
        ("Pump intake pressure", "pump_intake_pressure_psi", "psi"),
        ("Tubing head (flowline) pressure", "tubing_head_pressure_psi", "psi"),
        ("Tubing anchor depth", "tubing_anchor_depth_ft", "ft"),
        ("Tubing gradient", "tubing_gradient_psi_ft", "psi/ft"),
        ("Tubing size", "tubing_size_in", "in"),
        ("Water cut", "water_cut", "%"), ("Separator pressure", "separator_pressure_psi", "psi"),
        ("Casing head pressure", "casing_head_pressure_psi", "psi"),
        ("Deviation survey points", "deviation_points", "")]:
        A("| %s | %s %s |" % (label, w[key], unit))
    A("")
    A("### Pumping unit")
    A("")
    A("| Parameter | Value |")
    A("|---|---|")
    u = d["pumping_unit"]
    A("| Unit ID | %s |" % u["id"])
    A("| Description | %s |" % u["description"])
    A("| Reducer rating | %s in-lbs |" % int(u["reducer_rating"]))
    A("| Structure rating | %s lbs |" % int(u["structure_rating"]))
    A("| Reducer speed ratio | %s |" % u["reducer_speed_ratio"])
    A("| Crank hole | %s |" % u["crank_hole"])
    A("| Rotation | %s |" % u["rotation_sense"])
    A("| Existing structure unbalance | %s lbs |" % d["raw_fields"].get("ExistingStructureUnbalance"))
    A("")
    A("### Prime mover")
    A("")
    A("| Parameter | Value |")
    A("|---|---|")
    A("| Motor ID / key | %s / %s |" % (d["motor"]["id"], d["motor"]["key"]))
    A("| Description | BALDOR 100HP TEFC 50HZ 380V FR449T (140 A) |")
    A("| Rated power / voltage / frequency | 100 hp / 380 V / 60 Hz |")
    A("")
    A("### Rod string (tapers top → bottom)")
    A("")
    A("| # | Rod | Diam (in) | Length (ft) | Tensile (psi) | Modulus (MM psi) | Weight (lb/ft) | Guide |")
    A("|---|---|---|---|---|---|---|---|")
    rods = ["NORRIS 97", "NORRIS 97", "NORRIS 97", "NORRIS 97", "API D"] if case == "BRENICE-02" else ["NORRIS 97", "NORRIS 97", "API K"]
    for r, nm in zip(rs, rods):
        A("| %d | %s | %s | %s | %s | %s | %s | %s |" % (r["index"], nm, r["diameter_in"], r["length_ft"], r["tensile_psi"], r["modulus_mpsi"], r["weight_lb_ft"], r["guide_type"]))
    A("| | **Total** | | **%s** | | | | |" % d["rod_string_total_ft"])
    A("")
    A("### Operating / model settings")
    A("")
    A("| Parameter | Value |")
    A("|---|---|")
    op = d["operation"]
    for label, key, unit in [
        ("Pumping speed", "pumping_speed_spm", "SPM"), ("Speed variation option (varied)", "speed_variation_key", ""),
        ("Pump fillage option", "pump_fillage_option", ""), ("Percent pump fillage", "percent_pump_fillage", "%"),
        ("Service factor", "service_factor", ""),
        ("Upstroke damping factor", "upstroke_damping", ""), ("Downstroke damping factor", "downstroke_damping", ""),
        ("Non-dimensional fluid damping", "non_dimensional_fluid_damping", ""),
        ("Pump friction", "pump_friction_lbs", "lbs"), ("Stuffing box friction", "stuffing_box_friction_lbs", "lbs"),
        ("Pump load adjustment", "pump_load_adjustment_lbs", "lbs"), ("Pump load coefficient", "pump_load_coefficient", "lbs/ft/s"),
        ("Buoyant weight adjustment", "buoyant_weight_adjustment_lbs", "lbs"),
        ("Rod friction coefficient", "rod_friction_coefficient", ""),
        ("Molded / wheeled / other guide friction ratio", None, ""),
        ("Molded guide type", "molded_guide_type", ""),
        ("Max side load: base / molded / wheeled", None, "lbs/rod"),
        ("Rod length: steel / fiberglass", None, "ft"),
        ("Runtime", "runtime_h_per_d", "h/d"), ("Electric cost", "electric_cost_cents_per_kwh", "cents/kWh"),
        ("Nominal belt slip", "nominal_belt_slip_pct", "%"),
        ("C'bal option (0 = SROD defined)", "cbal_option", ""),
        ("Sheave option (0 = computed)", "sheave_option", "")]:
        if key is None:
            if "friction ratio" in label:
                val = "%s / %s / %s" % (op["molded_guide_friction_ratio"], op["wheeled_guide_friction_ratio"], op["other_guide_friction_ratio"])
            elif "side load" in label:
                val = "%s / %s / %s" % (op["max_side_load_base"], op["max_side_load_molded"], op["max_side_load_wheeled"])
            else:
                val = "%s / %s" % (op["rod_length_steel_ft"], op["rod_length_fiberglass_ft"])
        else:
            val = op[key]
        A("| %s | %s %s |" % (label, val, unit))
    A("")
    A("_Notes: `PumpFillageOption = %s` means COMPLETE pump fillage (report shows 100%% fillage); `SpeedVariationKey = %s` = VARIED speed; `PumpingSpeedOption = %s`._" % (op["pump_fillage_option"], op["speed_variation_key"], op["pumping_speed_option"]))
    A("")
    A("## Output data (from the exported report)")
    A("")
    A("### Summary")
    A("")
    A("| Section | Parameter | Value |")
    A("|---|---|---|")
    rows = [
        ("Prime mover", "Max speed (rpm)", o["max_speed"]),
        ("Prime mover", "Min speed (rpm)", o["min_speed"]),
        ("Prime mover", "Speed variation (%)", o["speed_var"]),
        ("Prime mover", "Cyclic load factor", o["clf"]),
        ("Prime mover", "Power required (hp)", { "BRENICE-02": 51.04, "BRNICE-31": 50.7 }[case]),
        ("Prime mover", "Peak regenerative power (hp)", { "BRENICE-02": -36.33, "BRNICE-31": -39.04 }[case]),
        ("Prime mover", "Motor load (% of rating)", o["motor_load_pct"]),
        ("Prime mover", "Prime mover output (hp)", o["prime_out"]),
        ("Prime mover", "Sheave ratio (unit/prime mover)", o["sheave_ratio"]),
        ("Pumping unit", "Actual max load (lbs)", o["max_load"]),
        ("Pumping unit", "Actual min load (lbs)", o["min_load"]),
        ("Pumping unit", "Average pumping speed (SPM)", o["spm"]),
        ("Pumping unit", "Max load (% of rating)", o["structure_pct"]),
        ("Pumping unit", "Polished rod power (hp)", o["ppr_power"]),
        ("Pumping unit", "Unit and drive train loss (hp)", o["unit_loss"]),
        ("Pumping unit", "Computed surface stroke (in)", o["stroke_surface"]),
        ("Reducer (in balance)", "Max torque (M in-lbs)", o["max_torque"]),
        ("Reducer (in balance)", "Min torque (M in-lbs)", o["min_torque"]),
        ("Reducer (in balance)", "Counterbalance moment (M in-lbs)", o["cbal_moment"]),
        ("Reducer (in balance)", "Counterbalance effect (x100 lbs)", o["cbal_effect"]),
        ("Reducer (in balance)", "Percent of reducer rating (%)", o["reducer_pct"]),
        ("Downhole", "Gross stroke (in)", o["gross_stroke"]),
        ("Downhole", "Net stroke (in)", o["net_stroke"]),
        ("Downhole", "Gross BPD @100% eff.", o["bpd100"]),
        ("Downhole", "Gross BPD @80% eff.", o["bpd80"]),
        ("Downhole", "Net BPD @100% eff.", o["bpd100_net"]),
        ("Downhole", "Net BPD @80% eff.", o["bpd80_net"]),
        ("Downhole", "Tubing stretch (in)", 0.5 if case == "BRENICE-02" else 0.2),
        ("Downhole", "Lost displacement (bpd)", 1),
        ("Downhole", "Loss along rod string (hp)", o["rod_loss"]),
        ("Downhole", "Pump power (hp)", o["pump_power"]),
        ("Downhole", "Pump fillage (%)", 100),
        ("Non-dimensional", "Fo/S/Kr", o["fo_skr"]),
        ("Non-dimensional", "N/No'", o["n_non"]),
        ("Other basic data", "Reducer rating (in-lbs)", 1280 if case == "BRENICE-02" else 912),
        ("Other basic data", "Overall speed ratio", o["osr"]),
        ("Other basic data", "Buoyant rod weight (lbs)", o["buoyant"]),
        ("Other basic data", "Total load on pump Fo (lbs)", o["total_load"]),
        ("Other basic data", "SV load (lbs)", o["sv"]),
        ("Other basic data", "TV load (lbs)", o["tv"]),
        ("Electric", "Input to motor, true (hp)", o["motor_in"]),
        ("Electric", "Input to motor, detent (hp)", o["motor_in_detent"]),
        ("Electric", "Peak upstroke / downstroke amps", { "BRENICE-02": "139.8 / 140.9", "BRNICE-31": "143.6 / 147.5" }[case]),
        ("Electric", "Thermal current (amps)", o["thermal"]),
        ("Electric", "Average / max / min power factor", { "BRENICE-02": "0.581 / 0.897 / -0.548", "BRNICE-31": "0.553 / 0.899 / -0.564" }[case]),
        ("Electric", "Demand (kW)", o["demand"]),
        ("Electric", "Motor load (% of rated amps)", o["motor_amps_pct"]),
        ("Electric", "Electrical CLF", o["elec_clf"]),
        ("Electric", "KVA", o["kva"]),
        ("Efficiencies", "Overall surface equipment eff. (%)", o["surf_eff"]),
        ("Efficiencies", "Motor efficiency (%)", o["motor_eff"]),
        ("Efficiencies", "Rod efficiency (%)", o["rod_eff"]),
        ("Efficiencies", "Overall system efficiency (%)", o["sys_eff"]),
    ]
    for sec, p, v in rows:
        A("| %s | %s | %s |" % (sec, p, v))
    A("")
    A("### Rod loading at top of each taper")
    A("")
    A("| Taper | Rod | Diam (in) | Max load (lbs) | Min load (lbs) | Max stress (psi) | Min stress (psi) | Rod loading @ SF=%s |" % ("0.9" if case == "BRENICE-02" else "1.0"))
    A("|---|---|---|---|---|---|---|---|")
    for i, a in enumerate(AXIAL[case], 1):
        A("| %d | %s | %s | %s | %s | %s | %s | %s%% |" % (i, a["rod"], a["d"], a["max_load"], a["min_load"], a["smax"], a["smin"], a["pct"]))
    A("")
    A("### Buckling (axial/buckling report)")
    A("")
    bk = ("| Max buckling (lbs) | 200 |\n| Location of max buckling (ft) | 8300 |\n| Buckling starts at (ft) | 8217 |\n| Neutral point MD (ft) | 7304 |\n| Neutral point rod diameter (in) | 0.75 |\n| Neutral point max/min load (lbs) | 8731 / -3 |"
          if case == "BRENICE-02" else
          "| Max buckling (lbs) | 199 |\n| Location of max buckling (ft) | 6000 |\n| Buckling starts at (ft) | 5960 |\n| Neutral point MD (ft) | 5260 |\n| Neutral point rod diameter (in) | 0.875 |\n| Neutral point max/min load (lbs) | 8212 / -8 |")
    A("| Item | Value |")
    A("|---|---|")
    A(bk)
    A("")
    A("### Side / drag load")
    A("")
    A("| Item | Value |")
    A("|---|---|")
    A("| Max side load (lbs/rod) | %s |" % (0 if case == "BRENICE-02" else 49))
    A("| Max drag load (lbs/rod) | %s |" % (0 if case == "BRENICE-02" else 10))
    A("| Rod length steel / fiberglass (ft) | 25 / 37.5 |")
    A("")
    A("### Warnings")
    A("")
    A("- %s" % ("Slimhole couplings have been added to the rod 'NORRIS 97' for taper diameter of 1 in." if case == "BRENICE-02" else "None."))
    A("")
    A("> Full report text: `report_text/%s.txt`" % case)
    open(os.path.join(HERE, "reference_%s.md" % case), "w", encoding="utf-8").write("\n".join(L) + "\n")

print("written inputs.json, reference_BRENICE-02.md, reference_BRNICE-31.md")
