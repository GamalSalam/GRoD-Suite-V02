/**
 * GSDyno-Suite — Gearbox Torque & Counterbalance Solver (js/gb_solver.js)
 * Implements 4-bar linkage kinematics, 360-deg torque analysis, permissible load,
 * CLF, motor power, counterweight movement, and Quick CBE Estimator.
 */
(function (root) {
  'use strict';

  const GSDyno = (root.GSDyno = root.GSDyno || {});

  function clamp(v) {
    return Math.max(-1, Math.min(1, v));
  }

  const EQ = (root.EQ = root.EQ || {
    calcPhi: (I_, K) => Math.asin(clamp(I_ / K)),
    calcCb: (C, K, P, R) => Math.acos(clamp((C * C + K * K - (P + R) * (P + R)) / (2 * C * K))),
    calcCt: (C, K, P, R) => Math.acos(clamp((C * C + K * K - (P - R) * (P - R)) / (2 * C * K))),
    calcE: (B_rad, Phi, C, P, K, R) => {
      const phi_off = B_rad - Phi;
      return Math.acos(clamp((C * C + P * P - K * K - R * R + 2 * K * R * Math.cos(phi_off)) / (2 * C * P)));
    },
    calcF: (B_rad, Phi, K, R) => {
      const phi_off = B_rad - Phi;
      return Math.sqrt(R * R + K * K - 2 * R * K * Math.cos(phi_off));
    },
    calcG: (B_rad, Phi, C, P, K, R, F_) => {
      const phi_off = B_rad - Phi;
      return Math.acos(clamp((C * C + F_ * F_ - P * P) / (2 * C * F_))) - Math.asin(clamp((R * Math.sin(phi_off)) / F_));
    },
    calcH: (E, G, B_rad, Phi) => E + G - (B_rad - Phi),
    calcPRPos: (A, Cb, G) => A * (Cb - G),
    calcTorqueFactor: (rotation, R, A, C, H, E) => {
      const sinE = Math.sin(E);
      if (Math.abs(sinE) < 1e-10) return 0;
      return ((rotation * R * A) / C) * (Math.sin(H) / sinE);
    },
    calcMOptimized: (peakRow, minRow, B_unbal) => {
      const I3 = peakRow.load, J3 = peakRow.B_rad, K3 = peakRow.tf;
      const I4 = minRow.load, J4 = minRow.B_rad, K4 = minRow.tf;
      const sinDiff = Math.sin(J3) - Math.sin(J4);
      if (Math.abs(sinDiff) < 1e-10) return 0;
      return -Math.abs((K3 * (I3 - B_unbal) - K4 * (I4 - B_unbal)) / sinDiff);
    },
    calcMMinPeakTorque: (kinem, B_unbal, rotation) => {
      if (!kinem || !kinem.length) return 0;
      const rows = kinem.map((r) => ({
        base: r.tf * (r.load - B_unbal),
        coeff: Math.sin(r.B_rad) * rotation
      }));
      const maxBase = Math.max(...rows.map((r) => Math.abs(r.base)));
      if (!Number.isFinite(maxBase) || maxBase < 1e-10) return 0;
      const objective = (m) => rows.reduce((peak, r) => Math.max(peak, Math.abs(r.base + m * r.coeff)), 0);
      // The minimax objective is convex in crank moment. Its optimum is inside
      // +/-2*max(|unbalanced well torque|), since larger moments cannot improve
      // the peak at a crank angle where |sin(theta)| is near one.
      let lo = -2 * maxBase, hi = 2 * maxBase;
      const ratio = (Math.sqrt(5) - 1) / 2;
      let x1 = hi - ratio * (hi - lo), x2 = lo + ratio * (hi - lo);
      let f1 = objective(x1), f2 = objective(x2);
      for (let i = 0; i < 96; i++) {
        if (f1 <= f2) {
          hi = x2; x2 = x1; f2 = f1;
          x1 = hi - ratio * (hi - lo); f1 = objective(x1);
        } else {
          lo = x1; x1 = x2; f1 = f2;
          x2 = lo + ratio * (hi - lo); f2 = objective(x2);
        }
      }
      return (lo + hi) / 2;
    },
    calcWellLoadTorque: (tf, load, B_unbal) => tf * (load - B_unbal),
    calcCBEOptTorque: (M_opt, B_rad, rotation) => M_opt * Math.sin(B_rad) * rotation,
    calcCBEExistTorque: (M_exist, B_rad, rotation) => M_exist * Math.sin(B_rad) * rotation,
    calcGBCurrentTorque: (wellLoad, cbeExist) => wellLoad + cbeExist,
    calcGBOptTorque: (wellLoad, cbeOpt) => wellLoad + cbeOpt,
    calcPermissibleLoad: (gbRating, cbeExist, tf, B_unbal, structLoad) => {
      if (Math.abs(tf) < 1e-9) return structLoad;
      const calc = (gbRating - cbeExist) / tf + B_unbal;
      return calc < structLoad ? calc : structLoad;
    },
    calcCLF: (gbCurrentTorqueArr) => {
      const n = gbCurrentTorqueArr.length;
      if (n === 0) return 0;
      let sumSq = 0;
      let sumR = 0;
      for (let i = 0; i < n; i++) {
        const r = gbCurrentTorqueArr[i];
        sumSq += r * r;
        sumR += r;
      }
      if (Math.abs(sumR) < 1e-10) return 0;
      return (Math.sqrt(sumSq / 360) / sumR) * 360;
    },
    calcMotorPower: (clf, prPowerHp) => (clf * prPowerHp) / (0.9 * 0.9),
    calcCWMovement: (M_optimized, crankEffect, crankLength, cw1, cw2, manualMv1) => {
      const delta = Math.abs(M_optimized) - crankEffect;
      const side2active = !!(cw2 && cw2.weight > 0);
      const manualOverride = manualMv1 !== null && manualMv1 !== undefined && !isNaN(manualMv1);

      let mv1 = null;
      let mv2 = null;
      let moment1 = null;

      if (manualOverride && cw1 && cw1.weight > 0) {
        mv1 = manualMv1;
        moment1 = cw1.weight * 2 * (crankLength - cw1.armLength / 2 - mv1);
        if (side2active) {
          const target2m = delta - moment1;
          mv2 = crankLength - cw2.armLength / 2 - target2m / (cw2.weight * 2);
        }
      } else {
        const target1 = side2active ? delta / 2 : delta;
        const target2 = delta / 2;
        if (cw1 && cw1.weight > 0) {
          mv1 = crankLength - cw1.armLength / 2 - target1 / (cw1.weight * 2);
        }
        if (side2active) {
          mv2 = crankLength - cw2.armLength / 2 - target2 / (cw2.weight * 2);
        }
      }

      return { mv1, mv2, delta, side2active, manualOverride, moment1 };
    }
  });

  function splitStroke(positions, loads) {
    const n = positions.length;
    const upRaw = [];
    const dnRaw = [];
    const upstroke = [];
    const downstroke = [];

    for (let i = 0; i < n; i++) {
      const isUp = i === 0 ? (n > 1 ? positions[1] >= positions[0] : true) : positions[i] > positions[i - 1];
      const pt = { index: i, position: positions[i], load: loads[i] };
      if (isUp) {
        upRaw.push({ position: positions[i], load: loads[i] });
        upstroke.push(pt);
      } else {
        dnRaw.push({ position: positions[i], load: loads[i] });
        downstroke.push(pt);
      }
    }

    function buildLookup(raw) {
      const sorted = raw.slice().sort((a, b) => a.position - b.position);
      const deduped = [];
      for (let i = 0; i < sorted.length; i++) {
        if (deduped.length === 0 || sorted[i].position !== deduped[deduped.length - 1].position) {
          deduped.push({ position: sorted[i].position, load: sorted[i].load });
        } else {
          deduped[deduped.length - 1].load = sorted[i].load;
        }
      }
      return deduped;
    }

    return {
      upstroke,
      downstroke,
      upSL: buildLookup(upRaw),
      dnSL: buildLookup(dnRaw),
      peakLoad: n ? Math.max(...loads) : 0,
      minLoad: n ? Math.min(...loads) : 0
    };
  }

  function vlookupLoad(target, table) {
    if (!table || table.length === 0) return 0;
    let result = table[0].load;
    for (let i = 0; i < table.length; i++) {
      if (table[i].position <= target) {
        result = table[i].load;
      } else {
        break;
      }
    }
    return result;
  }

  function calcCounterBalance(unit, cw1, mv1, cw2, mv2) {
    if (!unit) return 0;
    const crankEffect = unit.crankEffect || 0;
    const crankLength = unit.crankLength || 0;
    const c1 = cw1 || { weight: 0, armLength: 0 };
    const c2 = cw2 || { weight: 0, armLength: 0 };
    const m1 = Number.isFinite(mv1) ? mv1 : 0;
    const m2 = Number.isFinite(mv2) ? mv2 : 0;
    const moment1 = 2 * c1.weight * (crankLength - c1.armLength / 2 - m1);
    const moment2 = 2 * c2.weight * (crankLength - c2.armLength / 2 - m2);
    return crankEffect + moment1 + moment2;
  }

  function runTorqueAnalysis({ positions, loads, spm, unit, stroke, rotation, existingM }) {
    if (!unit || !stroke || !positions.length || !loads.length) return null;

    const split = splitStroke(positions, loads);
    const A = unit.A;
    const P = unit.P;
    const C = unit.C;
    const I_ = unit.I;
    const K = unit.K;
    const R = stroke.r;
    const rot = rotation || -1;
    const gbRating = unit.gbRating;
    const structLoad = unit.structLoad;
    const B_unbal = parseFloat(unit.B_Unbal) || 0;
    const M_existing = -(existingM || 0);

    const Phi = EQ.calcPhi(I_, K);
    const Cb = EQ.calcCb(C, K, P, R);
    const Ct = EQ.calcCt(C, K, P, R);

    const kinem = [];
    let prevPrPos = null;
    const degStart = rot < 0 ? 360 : 0;
    const degStep = rot < 0 ? -1 : 1;

    for (let step = 0; step <= 360; step++) {
      const deg = degStart + step * degStep;
      const B_rad = (deg * 2 * Math.PI) / 360;
      const E = EQ.calcE(B_rad, Phi, C, P, K, R);
      const F_ = EQ.calcF(B_rad, Phi, K, R);
      const G = EQ.calcG(B_rad, Phi, C, P, K, R, F_);
      const H = EQ.calcH(E, G, B_rad, Phi);
      const tf = EQ.calcTorqueFactor(rot, R, A, C, H, E);
      const prPos = EQ.calcPRPos(A, Cb, G);

      const isUp = prevPrPos === null ? true : prPos > prevPrPos;
      const load = vlookupLoad(prPos, isUp ? split.upSL : split.dnSL);
      kinem.push({ deg, B_rad, E, F_, G, H, tf, prPos, load, isUp });
      prevPrPos = prPos;
    }

    const M_optimized = EQ.calcMMinPeakTorque(kinem, B_unbal, rot);

    const results = [];
    let peakCurrentTorque = 0;
    let peakCurrentSign = 1;
    let peakOptTorque = 0;
    let peakOptSign = 1;

    for (let i = 0; i < kinem.length; i++) {
      const { deg, B_rad, tf, prPos, load, isUp } = kinem[i];
      const wellLoadTorque = EQ.calcWellLoadTorque(tf, load, B_unbal);
      const cbeOptTorque = EQ.calcCBEOptTorque(M_optimized, B_rad, rot);
      const cbeExistTorque = EQ.calcCBEExistTorque(M_existing, B_rad, rot);
      const gbCurrentTorque = EQ.calcGBCurrentTorque(wellLoadTorque, cbeExistTorque);
      const gbOptTorque = EQ.calcGBOptTorque(wellLoadTorque, cbeOptTorque);
      const permLoad = EQ.calcPermissibleLoad(gbRating, cbeExistTorque, tf, B_unbal, structLoad);

      results.push({
        deg,
        prPos,
        load,
        tf,
        isUp,
        wellLoadTorque,
        cbeOptTorque,
        cbeExistTorque,
        gbCurrentTorque,
        gbOptTorque,
        permLoad,
        netTorque: gbCurrentTorque,
        cbeTorque: cbeExistTorque
      });

      if (Math.abs(gbCurrentTorque) > peakCurrentTorque) {
        peakCurrentTorque = Math.abs(gbCurrentTorque);
        peakCurrentSign = gbCurrentTorque >= 0 ? 1 : -1;
      }
      if (Math.abs(gbOptTorque) > peakOptTorque) {
        peakOptTorque = Math.abs(gbOptTorque);
        peakOptSign = gbOptTorque >= 0 ? 1 : -1;
      }
    }

    let totalWork = 0;
    const dTheta = (2 * Math.PI) / (results.length - 1);
    for (let i = 0; i < results.length - 1; i++) {
      totalWork += ((results[i].gbCurrentTorque + results[i + 1].gbCurrentTorque) / 2) * dTheta;
    }
    totalWork = Math.abs(totalWork);
    const prWorkFtLbf = totalWork / 12;
    const prPowerHp = (prWorkFtLbf * (spm || 5)) / 33000;

    const clf = EQ.calcCLF(results.map((r) => r.gbCurrentTorque));
    const motorPowerHp = EQ.calcMotorPower(clf, prPowerHp);
    const gbLoading = gbRating > 0 ? peakCurrentTorque / gbRating : 0;
    const gbLoadingOpt = gbRating > 0 ? peakOptTorque / gbRating : 0;

    return {
      split,
      results,
      kinem,
      constants: { Phi, Cb, Ct, B_unbal, M_existing, M_optimized, gbRating, structLoad },
      summary: {
        gbLoading,
        gbLoadingOpt,
        clf,
        prWorkFtLbf,
        prPowerHp,
        motorPowerHp,
        peakCurrentSigned: peakCurrentTorque * peakCurrentSign,
        peakOptSigned: peakOptTorque * peakOptSign,
        M_optimized,
        M_existing: existingM || 0,
        gbRating,
        structLoad,
        crankEffect: unit.crankEffect,
        crankLength: unit.crankLength
      }
    };
  }

  function calcTFmax(unit, stroke) {
    const A = unit.A, P = unit.P, C = unit.C, I_ = unit.I, K = unit.K, R = stroke.r;
    const Phi = EQ.calcPhi(I_, K);
    let tfMax = 0;
    for (let deg = 0; deg < 360; deg++) {
      const B_rad = (deg * Math.PI) / 180;
      const E = EQ.calcE(B_rad, Phi, C, P, K, R);
      const F_ = EQ.calcF(B_rad, Phi, K, R);
      const G = EQ.calcG(B_rad, Phi, C, P, K, R, F_);
      const H = EQ.calcH(E, G, B_rad, Phi);
      const tf = EQ.calcTorqueFactor(1, R, A, C, H, E);
      if (Math.abs(tf) > Math.abs(tfMax)) tfMax = tf;
    }
    return tfMax;
  }

  function calcQuickCBE({ pprl, mprl, unit, stroke, cw1, cw2, manualMv1, crankId, slots }) {
    if (!Number.isFinite(pprl) || !Number.isFinite(mprl)) return null;
    const effCBE = (pprl + mprl) / 2;
    if (!unit || !stroke) {
      return { effCBE, tfMax: null, mIc: null, movement: null, solved: null };
    }
    const B_unbal = parseFloat(unit.B_Unbal) || 0;
    const tfMax = calcTFmax(unit, stroke);
    const mIc = (effCBE - B_unbal) * Math.abs(tfMax);

    // Shared 4-slot CBal model (master + auxiliary weight per slot).
    const CB = root.SuiteCBal;
    const sharedCrank = crankId != null ? crankId : (unit && unit.crankCid);
    if (CB && sharedCrank != null && Array.isArray(slots)) {
      const solved = CB.solve(sharedCrank, slots, Math.abs(mIc));
      return { effCBE, tfMax, mIc, movement: null, solved };
    }

    const movement = EQ.calcCWMovement(mIc, unit.crankEffect, unit.crankLength, cw1, cw2, manualMv1);
    return { effCBE, tfMax, mIc, movement, solved: null };
  }

  /** Shared CBal helpers (db/cbal-model.js) for callers that want total moment in in-lb. */
  function calcCounterBalanceShared(crankId, slots) {
    const CB = root.SuiteCBal;
    if (!CB || crankId == null) return null;
    return CB.evaluate(crankId, slots || []);
  }

  function solveCounterBalanceShared(crankId, slots, targetM) {
    const CB = root.SuiteCBal;
    if (!CB || crankId == null) return null;
    return CB.solve(crankId, slots || [], targetM);
  }

  GSDyno.GBSolver = {
    EQ,
    splitStroke,
    vlookupLoad,
    calcCounterBalance,
    calcCounterBalanceShared,
    solveCounterBalanceShared,
    runTorqueAnalysis,
    calcTFmax,
    calcQuickCBE,
    calcCWMovement: EQ.calcCWMovement
  };
})(window);
