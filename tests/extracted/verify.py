"""Verify SROD equations against the values in the exported reports.

Inputs : /report/*.inp6e  (SROD input files)
Values : transcribed from /report/GS-*.docx (output report text)
"""
import json, math, os, sys
import xml.etree.ElementTree as ET

REPORT_DIR = r"C:\myGit\GSuite\SROD\report"
DB_DIR = r"C:\myGit\SROD\SROD\DbExport\LufkinMaintained"

def num(v, default=0.0):
    try:
        return float(v)
    except Exception:
        return default

INP_FILE = {"BRENICE-02": "BRENICE-02.inp6e", "BRNICE-31": "BRENICE-31.inp6e"}

def load_case(name):
    root = ET.parse(os.path.join(REPORT_DIR, INP_FILE[name])).getroot()
    case = root.find("Case")
    d = {}
    for el in case:
        d[el.tag] = el.text.strip() if el.text and el.text.strip() else ""
        if el.attrib:
            d[el.tag + "_attrs"] = dict(el.attrib)
    return d

def arr(d, key):
    s = d.get(key, "")
    return [x for x in s.split(":") if x != ""] if s else []

# ---------- equipment db (ReducerSpeedRatio, ratings) ----------
def load_units():
    import csv
    units = {}
    with open(os.path.join(DB_DIR, "PumpingUnits.csv"), encoding="utf-8-sig") as fh:
        for row in csv.DictReader(fh):
            units[row["UnitID"]] = row
    return units

UNITS = load_units()

STUFFING = 100.0
# transcribed outputs (SROD report)
OUT = {
 "BRENICE-02": dict(
   max_load=29276, min_load=12211, spm=6.5, stroke_surface=193.4,
   delta_stroke=0.0,
   sheave_ratio=5.394, osr=151.3,
   ppr_power=25.81, unit_loss=2.87, pump_power=20.75, rod_loss=5.07,
   prime_out=28.68, motor_in=33.29, motor_in_detent=37.42,
   motor_eff=86.2, rod_eff=80.4, surf_eff=77.5, sys_eff=62.3,
   gross_stroke=178.6, net_stroke=178.1, bpd100=415, bpd80=332,
   bpd100_net=414, bpd80_net=331,
   buoyant=16885, total_load=6731, sv=16585, tv=23916,
   max_stress=37148, min_stress=15675,
   max_torque=938.0, min_torque=-324.2, cbal_moment=2064.1, cbal_effect=218.31,
   reducer_pct=73.3, structure_pct=68.6, motor_load_pct=51.0,
   motor_amps_pct=58.3, thermal=81.6, avg_pf=0.581, rated_v=380, kva=42.7,
   demand=24.8, elec_clf=1.0787, speed_var=6.9, max_speed=1016, min_speed=946,
   clf=1.722, fo_skr=0.19, n_non=0.2,
 ),
 "BRNICE-31": dict(
   max_load=26570, min_load=8223, spm=6.99, stroke_surface=169.4,
   sheave_ratio=4.915, osr=141.0,
   ppr_power=23.48, unit_loss=2.61, pump_power=17.51, rod_loss=5.97,
   prime_out=26.09, motor_in=30.91, motor_in_detent=36.66,
   motor_eff=84.4, rod_eff=74.6, surf_eff=76.0, sys_eff=56.7,
   gross_stroke=152.2, net_stroke=152.0, bpd100=628, bpd80=502,
   bpd100_net=627, bpd80_net=502,
   buoyant=13698, total_load=6155, sv=13398, tv=20153,
   max_stress=33703, min_stress=10597,
   max_torque=913.2, min_torque=-303.9, cbal_moment=1756.2, cbal_effect=204.19,
   reducer_pct=100.1, structure_pct=72.8, motor_load_pct=50.7,
   motor_amps_pct=58.4, thermal=81.8, avg_pf=0.553, rated_v=380, kva=41.7,
   demand=23.1, elec_clf=1.0736, speed_var=7.3, max_speed=1017, min_speed=943,
   clf=1.943, fo_skr=0.13, n_non=0.17,
 ),
}

# rod loading at top-of-interval (axial report values: loads exclude stuffing-box friction)
AXIAL = {
 "BRENICE-02": [
   dict(rod="NORRIS 97", d=1.0,    max_load=29176, min_load=12311, smax=37148, smin=15675, pct=62, T=140000, kind="norris97", sf=0.9),
   dict(rod="NORRIS 97", d=1.0,    max_load=21053, min_load=7010,  smax=26806, smin=8926,  pct=46, T=140000, kind="norris97", sf=0.9),
   dict(rod="NORRIS 97", d=0.875,  max_load=20504, min_load=6606,  smax=34098, smin=10987, pct=61, T=140000, kind="norris97", sf=0.9),
   dict(rod="NORRIS 97", d=0.75,   max_load=13547, min_load=2222,  smax=30665, smin=5031,  pct=62, T=140000, kind="norris97", sf=0.9),
   dict(rod="API D",     d=1.0,    max_load=6925,  min_load=-1373, smax=8818,  smin=-1748, pct=40, T=115000, kind="api",      sf=0.9),
 ],
 "BRNICE-31": [
   dict(rod="NORRIS 97", d=1.0,   max_load=26470, min_load=8323,  smax=33703, smin=10597, pct=53, T=140000, kind="norris97", sf=1.0),
   dict(rod="NORRIS 97", d=0.875, max_load=18305, min_load=4068,  smax=30442, smin=6766,  pct=52, T=140000, kind="norris97", sf=1.0),
   dict(rod="API K",     d=1.5,   max_load=3676,  min_load=-3521, smax=2080,  smin=-1993, pct=17, T=90000,  kind="api",      sf=1.0),
 ],
}

def allow_max_stress(kind, T, smin, sf):
    if kind == "api":
        return (T / 4.0 + 0.5625 * smin) * sf
    if kind == "norris97":
        return (T / 2.8 + 0.375 * smin) * sf
    raise ValueError(kind)

def rod_loading_pct(kind, T, smin, smax, sf):
    sa = allow_max_stress(kind, T, smin, sf)
    return (smax - smin) / (sa - smin) * 100.0

rows = []
def chk(case, eq, calc, rep, unit="", tol=None):
    ok = (abs(calc - rep) <= (tol if tol is not None else 0.005 * max(abs(rep), 1e-9)))
    rows.append((case, eq, calc, rep, unit, "OK" if ok else "CHECK"))

for case, o in OUT.items():
    d = load_case(case)
    unit = UNITS[d["PumpingUnitID"]]
    rsr = float(unit["ReducerSpeedRatio"])
    rating_red = float(unit["ReducerRating"])
    rating_struct = float(unit["StructureRating"])
    grad = num(d["TubingGradient"])
    depth = num(d["PumpDepth"])
    bore = num(d["PumpDiameter"])
    pip = num(d["PumpIntakePressure"])
    thp = num(d["TubingHeadPressure"]) if d.get("TubingHeadPressure") else num(d["FlowlinePressure"])
    spm = num(d["PumpingSpeed"])
    sf = num(d["ServiceFactor"])
    A = math.pi / 4.0 * bore ** 2

    # 1. sheave / speed ratios
    chk(case, "SheaveRatio = OSR / ReducerSpeedRatio", o["osr"] / rsr, o["sheave_ratio"], "", 0.01 * o["sheave_ratio"])
    chk(case, "OSR = RSR * SheaveRatio", rsr * o["sheave_ratio"], o["osr"], "", 0.5)

    # 2. pump displacement (uses reported average pumping speed)
    bpd_gross = A * o["gross_stroke"] * o["spm"] * 1440.0 / 231.0 / 42.0
    chk(case, "BPD@100% (gross) = A*Sg*N*1440/9702", bpd_gross, o["bpd100"], "bpd", 1.0)
    bpd_net = A * o["net_stroke"] * o["spm"] * 1440.0 / 231.0 / 42.0
    chk(case, "BPD@100% (net) = A*Sn*N*1440/9702", bpd_net, o["bpd100_net"], "bpd", 1.0)
    chk(case, "BPD@80% (gross)", bpd_gross * 0.8, o["bpd80"], "bpd", 1.0)
    chk(case, "BPD@80% (net)", bpd_net * 0.8, o["bpd80_net"], "bpd", 1.0)

    # 3. fluid load on pump (Fo)
    fo = A * (grad * depth + thp - pip)
    chk(case, "Fo = A*(gradient*depth + P_tubinghead - P_intake)", fo, o["total_load"], "lbs", 5.0)

    # 4. buoyant rod weight (with 0.433 psi/ft = 62.4 lb/ft3 water -> steel 490)
    wt_air = 0.0
    for dia, ln, w in zip(arr(d, "TaperDiameterArray"), arr(d, "TaperLengthArray"), arr(d, "TaperWeightArray")):
        if num(ln) > 0 and num(dia) > 0:
            wt_air += num(ln) * num(w)
    sg_fluid = grad / 0.433
    buoy = wt_air * (1.0 - 62.4 * sg_fluid / 490.0)
    chk(case, "Buoyant weight = W_air*(1 - rho_f/rho_steel)", buoy, o["buoyant"], "lbs", 0.01 * o["buoyant"])

    # 5. SV / TV static loads
    chk(case, "SV = W_buoyant - stuffing - pump friction", o["buoyant"] - STUFFING - num(d["PumpFriction"]), o["sv"], "lbs", 5.0)
    chk(case, "TV = W_buoyant + Fo + stuffing + pump friction", o["buoyant"] + o["total_load"] + STUFFING + num(d["PumpFriction"]), o["tv"], "lbs", 5.0)

    # 6. rod stresses & rod loading
    for a in AXIAL[case]:
        Ar = math.pi / 4.0 * a["d"] ** 2
        chk(case, "Smax = Fmax/A (d=%s)" % a["d"], a["max_load"] / Ar, a["smax"], "psi", 5.0)
        chk(case, "Smin = Fmin/A (d=%s)" % a["d"], a["min_load"] / Ar, a["smin"], "psi", 5.0)
        pct = rod_loading_pct(a["kind"], a["T"], a["smin"], a["smax"], a["sf"])
        chk(case, "Rod loading %% (d=%s, %s, SF=%s)" % (a["d"], a["rod"], a["sf"]), pct, a["pct"], "%", 0.6)

    # 7. efficiencies
    chk(case, "Motor eff = PrimeMoverOut / MotorInput", o["prime_out"] / o["motor_in"] * 100, o["motor_eff"], "%", 0.1)
    chk(case, "Rod eff = PumpPower / PolishedRodPower", o["pump_power"] / o["ppr_power"] * 100, o["rod_eff"], "%", 0.1)
    chk(case, "Overall system eff = PumpPower / MotorInput", o["pump_power"] / o["motor_in"] * 100, o["sys_eff"], "%", 0.1)
    chk(case, "Surface equip eff = PolishedRodPower / MotorInput", o["ppr_power"] / o["motor_in"] * 100, o["surf_eff"], "%", 0.1)
    chk(case, "PPR power - rod loss = pump power", o["ppr_power"] - o["rod_loss"], o["pump_power"], "hp", 0.02)
    chk(case, "PMO - unit loss = PPR power", o["prime_out"] - o["unit_loss"], o["ppr_power"], "hp", 0.02)

    # 8. motor / electrical
    chk(case, "Motor load % = PowerReq / rating(100hp)", o["motor_load_pct"], 100.0 * o["motor_load_pct"] / 100.0, "%", 0.0) if False else None
    chk(case, "Motor load (amps) % = thermal / rated(140A)", (o["thermal"] / 140.0 * 100), o["motor_amps_pct"], "%", 0.2)
    chk(case, "Speed variation % = (max-min)/max", (o["max_speed"] - o["min_speed"]) / o["max_speed"] * 100, o["speed_var"], "%", 0.2)

    # 9. reducer / structure loading
    chk(case, "Reducer % = peak|torque| / reducer rating", max(abs(o["max_torque"]), abs(o["min_torque"])) / rating_red * 100, o["reducer_pct"], "%", 0.2)
    chk(case, "Structure % = PPRL / structure rating", o["max_load"] / rating_struct * 100, o["structure_pct"], "%", 0.2)

    # 10. kVA = V * I * sqrt(3) / 1000
    # find thermal? use average? kVA given 42.7 for V=380 -> I = 42.7*1000/(380*1.732)=64.9 A  (rms over cycle incl PF)
    kva = math.sqrt(3) * o["rated_v"] * (o["kva"] * 1000 / (math.sqrt(3) * o["rated_v"])) / 1000
    # just informational

    # 11. Fo/S/Kr nondimensional  (Kr = 1 / sum(L/(A*E)))
    comp = 0.0
    for dia, ln, mod in zip(arr(d, "TaperDiameterArray"), arr(d, "TaperLengthArray"), arr(d, "TaperModulusArray")):
        if num(ln) > 0 and num(dia) > 0:
            Ai = math.pi / 4.0 * num(dia) ** 2
            comp += num(ln) * 12.0 / (Ai * num(mod) * 1e6)
    kr = 1.0 / comp
    fo_skr = o["total_load"] / (o["stroke_surface"] * kr)
    chk(case, "Fo/(S*Kr), Kr = 1/sum(L/AE)", fo_skr, o["fo_skr"], "", 0.01)

if __name__ == "__main__":
    print("case | equation | calc | report | unit | status")
    for r in rows:
        print("%s | %s | %.3f | %s | %s | %s" % r)

    outp = os.path.join(os.path.dirname(os.path.abspath(__file__)), "verification.tsv")
    with open(outp, "w", encoding="utf-8") as fh:
        fh.write("case\tequation\tcalc\treport\tunit\tstatus\n")
        for r in rows:
            fh.write("%s\t%s\t%.4f\t%s\t%s\t%s\n" % r)
    print("\nchecks:", len(rows), "failed:", sum(1 for r in rows if r[5] != "OK"))
