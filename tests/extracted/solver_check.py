"""Numerical spot-checks of SROD solver internals vs the current GRoD JS engine.

Executes the actual GRoD JS engine (Node VM harness, same loading order as the
browser) and compares its outputs with formulas ported from the decompiled SROD
solver (Lufkin.SROD.SRODSolver.decompiled.cs):

* acoustic wave speed: SROD ConfigulateRodStringForSimulation (SPSD, 17272-17278)
  vs GRoD buildRodPhysics().vAvg
* viscous damping rate: SROD 1.5708*v*factor/L vs GRoD 1.5707963*vAvg*factor/L
* static rod compliance: SROD CalculateRodStrechDueToFluid (18129-18142) vs
  GRoD calculateStaticRodStretchIn(1, tapers)
* buoyant rod weight: SROD straight hydrostatic shoulder model (17302-17321) vs
  GRoD buildRodPhysics().rawBuoyWeight; and SROD crooked pass-0 Axial[1]
  (CROOKED==1, GoSub7000/5580/5190) vs GRoD deviation axialAtTop / summary
* tubing stretch: SROD PreCalculate TSADJ (10507-10523) + CalculateTubingStrech
  (17050-17088) vs GRoD calculateTubingStretchIn for headers 0..9 and anchor
  edge cases
* report output values (rounded) from reference_BRENICE-02.md / reference_BRNICE-31.md

Writes solver_check.tsv. Run: python solver_check.py
"""
import json
import math
import os
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPORT_DIR = HERE.parent
ENGINE_DIR = REPORT_DIR / "GRoD_js" / "engine"
CASES = ["BRENICE-02", "BRNICE-31"]
INPUT_FILES = {
    "BRENICE-02": REPORT_DIR / "BRENICE-02.inp6e",
    "BRNICE-31": REPORT_DIR / "BRENICE-31.inp6e",
}

# SROD CalculateTubingStrech denominators (17058-17088), keyed 1..9.
TUBING_EA = {
    1: 28.00e6,
    2: 39.12e6,
    3: 54.36e6,
    4: 77.70e6,
    5: 92.31e6,
    6: 108.03e6,
    7: 131.23e6,
    8: 174.86e6,
    9: 23.90e6,
}

# SROD crooked pass-0 (CROOKED==1) expected values, from an independent port of
# GoSub7000 station insertion (taper boundaries; non-last get TEST + 0.1) plus
# GoSub5580/GoSub5190 static downstroke integration.
SROD_CROOKED = {
    "BRENICE-02": {
        "axialAtTop": 16884.971736856,
        "axialAtBottom": -2773.476662592,
        "stations": 91,
        "IJ": [25, 29, 58, 83, 91],
        "BF": [0.0, -215.011961, -363.37859, 1114.53895, -2773.476663],
    },
    "BRNICE-31": {
        "axialAtTop": 13698.156550904,
        "axialAtBottom": -4679.313428256,
        "stations": 46,
        "IJ": [24, 42, 46],
        "BF": [-180.563885, 2960.84648, -4679.313428],
    },
}

# Rounded values transcribed from GS-BRENICE-02.docx / GS-BRNICE-31.docx.
REPORT = {
    "BRENICE-02": {
        "buoyant": 16885.0, "sv": 16585.0, "tv": 23916.0, "fo": 6731.0,
        "tubingStretch": 0.5, "maxSide": 0.0, "maxDrag": 0.0,
    },
    "BRNICE-31": {
        "buoyant": 13698.0, "sv": 13398.0, "tv": 20153.0, "fo": 6155.0,
        "tubingStretch": 0.2, "maxSide": 49.0, "maxDrag": 10.0,
    },
}

ANCHOR_TESTS = [
    ("anchor_0", 0.0),
    ("anchor_half_depth", 0.5),
    ("anchor_below_0.96L", 0.9599),
    ("anchor_at_0.96L", 0.96),
    ("anchor_in_0.96..1_clamp", 0.97),
    ("anchor_near_bottom_clamp", 0.999999),
    ("anchor_at_pump_depth", 1.0),
    ("anchor_above_pump_depth", 1.012),
]

NODE_SCRIPT = r"""
const fs = require('fs');
const vm = require('vm');
global.window = global;
const cfg = JSON.parse(process.env.SOLVER_CHECK_CFG);
for (const f of cfg.files) {
  vm.runInThisContext(fs.readFileSync(cfg.engineDir + '/' + f, 'utf8'), { filename: f });
}
const G = global.GRoD;
const out = { cases: {}, tubingKeys: {}, anchors: {}, catalog: G.TUBING_CATALOG };
for (const name of Object.keys(cfg.inputs)) {
  const c = G.parseINP6(fs.readFileSync(cfg.inputs[name], 'utf8'));
  const taps = G.ensureValidTapers(c);
  const phys = G.buildRodPhysics(
    taps,
    c.well.tubingGradient,
    c.pump.buoyantWeightAdj || 0,
    false,
    0.333,
    c.rods.rodLengthSteel || 25,
    { tubingPressure: c.well.tubingPressure || 0 }
  );
  const res = G.runFullGRoDAnalysis(c);
  const w = res.waveResult.summary;
  const dev = res.devAnalysis;
  out.cases[name] = {
    pumpDepth: c.well.pumpDepth,
    tubingSizeKey: c.well.tubingSizeKey,
    tubingAnchorDepth: c.well.tubingAnchorDepth,
    gradient: c.well.tubingGradient,
    tubingPressure: c.well.tubingPressure,
    wellDeviationType: c.well.wellDeviationType,
    vAvg: phys.vAvg,
    airWeight: phys.totalAirWeight,
    shoulderForce: phys.shoulderForce,
    rawBuoyWeight: phys.rawBuoyWeight,
    complianceUnit: G.calculateStaticRodStretchIn(1, taps),
    summary: {
      pprl: w.pprl, mprl: w.mprl,
      buoyantRodWeight: w.buoyantRodWeight, airRodWeight: w.airRodWeight,
      fluidLoadW: w.fluidLoadW, fluidLoadWf: w.fluidLoadWf,
      svLoad: w.svLoad, tvLoad: w.tvLoad,
      tubingStretchIn: w.tubingStretchIn,
      staticRodStretchIn: w.staticRodStretchIn,
      effUpDamp: w.effUpDamp, effDnDamp: w.effDnDamp,
      prhp: w.prhp, pumpHP: w.pumpHP,
    },
    dev: {
      isDeviated: dev.isDeviated,
      trajectoryLen: dev.trajectory ? dev.trajectory.length : 0,
      stationsLen: dev.stations ? dev.stations.length : 0,
      axialAtTop: dev.axialAtTop,
      axialAtBottom: dev.axialAtBottom,
      summary: dev.summary,
    },
  };
}
// Tubing stretch header tests use BRENICE-02 Fo/depth (anchor = 0).
const c02 = out.cases['BRENICE-02'];
for (let k = 0; k <= 9; k++) {
  out.tubingKeys[k] = G.calculateTubingStretchIn(c02.summary.fluidLoadWf, c02.pumpDepth, 0, k);
}
for (const [label, ratio] of cfg.anchorTests) {
  out.anchors[label] = G.calculateTubingStretchIn(
    c02.summary.fluidLoadWf, c02.pumpDepth, ratio * c02.pumpDepth, 3
  );
}
console.log(JSON.stringify(out));
"""


def run_engine_check():
    cfg = {
        "engineDir": str(ENGINE_DIR).replace("\\", "/"),
        "files": [
            "catalog.js", "apiTables.js", "gsrodData.js", "units.js",
            "fluidAndIpr.js", "kinematics.js", "rodAndApi.js", "deviation.js",
            "waveSolver.js", "expertSystem.js", "engine.js",
        ],
        "inputs": {k: str(v).replace("\\", "/") for k, v in INPUT_FILES.items()},
        "anchorTests": ANCHOR_TESTS,
    }
    env = dict(os.environ)
    env["SOLVER_CHECK_CFG"] = json.dumps(cfg)
    proc = subprocess.run(
        ["node", "-e", NODE_SCRIPT],
        capture_output=True, text=True, encoding="utf-8", env=env, check=True,
    )
    return json.loads(proc.stdout)


def srod_spsd(rods):
    total = sum(r["length_ft"] for r in rods)
    return sum(
        (r["length_ft"] / total) * 1000.0
        * math.sqrt(24.74 * r["modulus_mpsi"] * r["diameter_in"] ** 2 / r["weight_lb_ft"])
        for r in rods
    )


def rod_inv_compliance(rods):
    inv_k = 0.0
    for r in rods:
        area = 0.7853982 * r["diameter_in"] ** 2
        inv_k += (12.0 * r["length_ft"]) / (area * r["modulus_mpsi"] * 1e6 * 1.007)
    return inv_k


def straight_srod_buoyant_weight(rods, gradient, flp):
    """SROD ConfigulateRodStringForSimulation straight path (17302-17321)."""
    air_w = sum(r["weight_lb_ft"] * r["length_ft"] for r in rods)
    shoulder = 0.0
    depth = rods[0]["length_ft"]
    for i in range(len(rods) - 1):
        a_i = 0.7853982 * rods[i]["diameter_in"] ** 2
        a_b = 0.7853982 * rods[i + 1]["diameter_in"] ** 2
        shoulder += (a_i - a_b) * (flp + gradient * depth)
        depth += rods[i + 1]["length_ft"]
    a_bot = 0.7853982 * rods[-1]["diameter_in"] ** 2
    shoulder += a_bot * (flp + gradient * depth)
    return air_w, shoulder, air_w - shoulder


def srod_tubing_stretch(fluid_load, pump_depth, anchor_depth, key):
    """SROD PreCalculate TSADJ (10507-10523) + CalculateTubingStrech (17050-17088)."""
    if not key or key == 0:
        return 0.0
    ald = float(pump_depth)
    anchor = float(anchor_depth)
    if 0.96 * ald < anchor < ald:
        num4 = 0.96 * ald
    elif anchor > ald:
        num4 = ald
    else:
        num4 = anchor
    tsadj = abs(1.0 - num4 / ald)
    if tsadj == 0.0:
        return 0.0
    return 12.0 * max(0.0, fluid_load) * ald * tsadj / TUBING_EA[key]


def main():
    data = json.loads((HERE / "inputs.json").read_text(encoding="utf-8"))
    js = run_engine_check()
    rows = []

    def diff_pct(s_val, g_val):
        if s_val == 0:
            return 0.0 if g_val == 0 else float("inf")
        return 100.0 * (g_val / s_val - 1.0)

    def add(case, metric, s_val, g_val, status, note):
        d = diff_pct(s_val, g_val)
        rows.append((
            case, metric, f"{s_val:.9f}", f"{g_val:.9f}",
            f"{d:+.6f}", status, note,
        ))

    for case in CASES:
        inp = data[case]
        rods = inp["rod_string"]
        well = inp["well"]
        op = inp["operation"]
        jc = js["cases"][case]
        depth = well["pump_depth_ft"]
        grad = well["tubing_gradient_psi_ft"]
        flp = well["tubing_head_pressure_psi"]

        spsd = srod_spsd(rods)
        vavg = jc["vAvg"]
        add(case, "wave_speed_ft_s", spsd, vavg,
            "MATCH" if math.isclose(spsd, vavg, rel_tol=1e-6) else "DIFF",
            "SROD SPSD=1000*sum(RPCTL*sqrt(24.74*E*d^2/w)) vs JS buildRodPhysics().vAvg")

        up = op["upstroke_damping"]
        dn = op["downstroke_damping"]
        s_up = 1.5708 * spsd * up / depth
        s_dn = 1.5708 * spsd * dn / depth
        g_up = 1.5707963 * vavg * jc["summary"]["effUpDamp"] / depth
        g_dn = 1.5707963 * vavg * jc["summary"]["effDnDamp"] / depth
        add(case, "damping_up_1_s", s_up, g_up,
            "MATCH" if math.isclose(s_up, g_up, rel_tol=1e-5) else "DIFF",
            "SROD 1.5708*SPSD*factor/L vs JS 1.5707963*vAvg*effUpDamp/L")
        add(case, "damping_down_1_s", s_dn, g_dn,
            "MATCH" if math.isclose(s_dn, g_dn, rel_tol=1e-5) else "DIFF",
            "SROD 1.5708*SPSD*factor/L vs JS 1.5707963*vAvg*effDnDamp/L")

        invk = rod_inv_compliance(rods)
        g_invk = jc["complianceUnit"]
        add(case, "rod_compliance_in_per_lbf", invk, g_invk,
            "MATCH" if math.isclose(invk, g_invk, rel_tol=1e-6) else "DIFF",
            "SROD sum(12*L/(A*E*1.007)) vs JS calculateStaticRodStretchIn(1, tapers)")

        s_air, s_shoulder, s_buoy_straight = straight_srod_buoyant_weight(rods, grad, flp)
        g_buoy_straight = jc["rawBuoyWeight"]
        add(case, "buoyant_weight_straight_lb", s_buoy_straight, g_buoy_straight,
            "MATCH" if math.isclose(s_buoy_straight, g_buoy_straight, abs_tol=1e-4) else "DIFF",
            f"straight Configulate path (17302-17321, air={s_air:.4f}, shoulder={s_shoulder:.6f}, FLP={flp})")

        crook = SROD_CROOKED[case]
        g_top = jc["dev"]["axialAtTop"]
        top_delta = abs(g_top - crook["axialAtTop"])
        boundary_note = (
            "SROD GoSub7000 inserts two 0.1-ft stations at non-last taper boundaries "
            "(BF: " + ",".join(f"{v:.3f}" for v in crook["BF"]) + "); "
            f"JS single boundary interpolation differs by {top_delta:.6f} lb"
        )
        add(case, "buoyant_weight_crooked_lb", crook["axialAtTop"], g_top,
            "MATCH" if top_delta < 1e-3 else "DIFF", boundary_note)

        g_bot = jc["dev"]["axialAtBottom"]
        bot_delta = abs(g_bot - crook["axialAtBottom"])
        add(case, "axial_at_bottom_lb", crook["axialAtBottom"], g_bot,
            "MATCH" if bot_delta < 1e-3 else "DIFF",
            f"SROD crooked BF[last] (GoSub5580/5190 pass 0); JS bfBottom differs by {bot_delta:.6f} lb")

        # Input <TubingSize> is the SROD 1..9 header key.
        key = int(jc["tubingSizeKey"])
        s_tube = srod_tubing_stretch(
            jc["summary"]["fluidLoadWf"], depth,
            well["tubing_anchor_depth_ft"], key,
        )
        g_tube = jc["summary"]["tubingStretchIn"]
        add(case, "tubing_stretch_case_in", s_tube, g_tube,
            "MATCH" if math.isclose(s_tube, g_tube, rel_tol=1e-6) else "DIFF",
            f"key={key}, anchor={well['tubing_anchor_depth_ft']} (0.96L={0.96*depth:.1f}), Wf={jc['summary']['fluidLoadWf']:.4f}")

        rep = REPORT[case]
        s = jc["summary"]

        add(case, "report_buoyant_rod_weight_lb", rep["buoyant"], s["buoyantRodWeight"],
            "ROUNDED" if round(s["buoyantRodWeight"]) == rep["buoyant"] else "DIFF",
            "Exported report integer vs JS wave summary buoyantRodWeight")
        add(case, "report_sv_load_lb", rep["sv"], s["svLoad"],
            "ROUNDED" if round(s["svLoad"]) == rep["sv"] else "DIFF",
            "Exported report SV load vs JS summary svLoad")
        add(case, "report_tv_load_lb", rep["tv"], s["tvLoad"],
            "ROUNDED" if round(s["tvLoad"]) == rep["tv"] else "DIFF",
            "Exported report TV load vs JS summary tvLoad")
        add(case, "report_fluid_load_lb", rep["fo"], s["fluidLoadWf"],
            "ROUNDED" if round(s["fluidLoadWf"]) == rep["fo"] else "DIFF",
            "Exported report Fo vs JS summary fluidLoadWf")
        add(case, "report_tubing_stretch_in", rep["tubingStretch"], s["tubingStretchIn"],
            "ROUNDED" if f"{s['tubingStretchIn']:.1f}" == f"{rep['tubingStretch']:.1f}" else "DIFF",
            "Exported report (1 decimal) vs JS summary tubingStretchIn")

        g_side = jc["dev"]["summary"]["maxSideLoadPerRod"]
        if case == "BRENICE-02":
            add(case, "report_max_side_load_lb_per_rod", rep["maxSide"], g_side,
                "MATCH" if g_side == 0 else "DIFF",
                "Exported report max side load per rod vs JS devAnalysis summary")
        else:
            add(case, "report_max_side_load_lb_per_rod", rep["maxSide"], g_side, "APPROX",
                "SROD report uses CalculateMinMaxSideLoadForMD with wave MaxLoad/MinLoad + "
                "StaticForce (dynamic coupling); JS devAnalysis uses static pass loads")

        g_drag = jc["dev"]["summary"]["maxDragLb"]
        if case == "BRENICE-02":
            add(case, "report_max_drag_load_lb_per_rod", rep["maxDrag"], g_drag,
                "MATCH" if g_drag == 0 else "DIFF",
                "Exported report max drag load per rod vs JS devAnalysis summary")
        else:
            add(case, "report_max_drag_load_lb_per_rod", rep["maxDrag"], g_drag, "DIFF",
                "SROD MaxMaxDrag is max per-rod drag |MU*MUS*SIDENM|; JS summary.maxDragLb "
                "is integrated total Coulomb drag along the string (UI 'Total Coulomb Drag')")

    # Tubing stretch keys 0..9
    c02 = js["cases"]["BRENICE-02"]
    fl = c02["summary"]["fluidLoadWf"]
    depth = c02["pumpDepth"]
    for k in range(0, 10):
        s_val = srod_tubing_stretch(fl, depth, 0.0, k)
        g_val = js["tubingKeys"][str(k)]
        add("TUBING-KEYS", f"stretch_key_{k}_anchor_0_in", s_val, g_val,
            "MATCH" if math.isclose(s_val, g_val, rel_tol=1e-6, abs_tol=1e-9) else "DIFF",
            f"header key {k}, EA={TUBING_EA.get(k, 'n/a')}, depth={depth}, Wf={fl:.4f}")

    # Anchor edge cases (key 3, BRENICE-02 depth/Wf)
    for label, ratio in ANCHOR_TESTS:
        anchor = ratio * depth
        s_val = srod_tubing_stretch(fl, depth, anchor, 3)
        g_val = js["anchors"][label]
        if ratio > 0.96 and ratio < 1.0:
            note = f"anchor={anchor:.4f} > 0.96L -> SROD clamps num4=0.96L (TSADJ=0.04)"
        elif ratio >= 1.0:
            note = f"anchor={anchor:.4f} >= L -> SROD num4=L (TSADJ=0, stretch 0)"
        elif ratio == 0.96:
            note = f"anchor={anchor:.4f} == 0.96L (TSADJ=0.04)"
        else:
            note = f"anchor={anchor:.4f}, TSADJ={abs(1-ratio):.6f}"
        add("TUBING-ANCHOR", label + "_in", s_val, g_val,
            "MATCH" if math.isclose(s_val, g_val, rel_tol=1e-6, abs_tol=1e-9) else "DIFF",
            note)

    out = HERE / "solver_check.tsv"
    header = "case\tmetric\tsrod\tgrod\tdiff_pct\tstatus\tnote"
    out.write_text(header + "\n" + "\n".join("\t".join(r) for r in rows) + "\n", encoding="utf-8")
    for r in rows:
        print("\t".join(r))
    counts = {}
    for r in rows:
        counts[r[5]] = counts.get(r[5], 0) + 1
    print(f"\nWrote {out} ({len(rows)} rows: " + ", ".join(f"{k}={v}" for k, v in sorted(counts.items())) + ")")


if __name__ == "__main__":
    main()
