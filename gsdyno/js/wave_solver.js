/**
 * XDIAG Inverse Wave Equation Solver & Multi-Station Propagator (js/wave_solver.js)
 * Implements exact equations from XDIAG_DIAGNOSTICS.md Section 1:
 *  - XDIAG.PumpCard::CalcPumpCard / DownWave_Original (12-harmonic Fourier series)
 *  - XDIAG.PumpCard::Wstring (4x4 damped hyperbolic/trigonometric transfer matrix)
 *  - XDIAG.PumpCard::CalcBotForce (hydrostatic bottom buoyancy when !includeBuoyancy)
 *  - XDIAG.MWDown::DownWave (directional up/down damping averaging)
 *  - XDIAG.RODUTIL::TubingStretch
 *  - Multi-station depth discretization (0 ft .. Pump Depth with taper boundary nodes)
 */
(function (root) {
  'use strict';

  const XDiag = (root.XDiag = root.XDiag || {});
  const FOURIER_CONST_G144 = 4632.48; // 144 * 32.17
  const N_FOURIER = 12;               // NFourCoeff = 12

  /**
   * RODUTIL::TubingStretch(fluidLoad, tubingAnchored, tubingAnchorDepth, well)
   * Returns elastic tubing stretch in inches.
   */
  function calcTubingStretch(fluidLoad, well) {
    const pumpDepth = Number(well.pumpDepth) || 0;
    const anchored = !!well.tubingAnchored;
    const anchorDepth = Number(well.tubingAnchorDepth) || 0;
    if (anchored && (pumpDepth - anchorDepth <= 50 || anchorDepth > pumpDepth)) {
      return 0;
    }
    const freeLen = anchored ? Math.max(0, pumpDepth - anchorDepth) : pumpDepth;
    const tod = Number(well.tubingOD) || 2.875;
    const tid = Number(well.tubingID) || 2.441;
    const denom = (tod * tod - tid * tid) * 30500000;
    if (denom <= 0) return 0;
    return (15.28 * fluidLoad * freeLen) / denom;
  }

  /**
   * PumpCard::CalcBotForce
   * Applied to pump load when gbIncludeBuoyancy is false so downhole card reflects true plunger load.
   */
  function calcBotForce(well, rods) {
    if (well.includeBuoyancy) return 0;
    const fspgr = Number(well.fluidSPGR) || 0.9;
    let cumDepth = 0;
    let botForce = 0;
    for (let i = 0; i < rods.length; i++) {
      cumDepth += rods[i].length;
      const aI = rods[i].area;
      if (i < rods.length - 1) {
        botForce += 0.433 * fspgr * cumDepth * (aI - rods[i + 1].area);
      } else {
        botForce += 0.433 * fspgr * cumDepth * aI;
      }
    }
    return botForce;
  }

  /**
   * Normalize rod section specs (Grade 4161 & 16399 special cases per DownWave_Original).
   */
  function normalizeTapers(well) {
    const getSpec = XDiag.Parsers ? XDiag.Parsers.getRodSpec : null;
    return (well.rodTapers || []).map((r) => {
      const gradeCode = Number(r.code) || 4099;
      const rawDiam = Number(r.diameter) || 0.75;
      const effDiam = gradeCode === 4161 ? 1.322 : rawDiam;
      const spec = getSpec ? getSpec(r.gradeKey, effDiam, r.E, r.density) : { E: r.E || 30500000, density: r.density || 490 };
      const E = Number(r.E) > 0 ? Number(r.E) : spec.E;
      const density = Number(r.density) > 0 ? Number(r.density) : spec.density;
      const area = gradeCode === 16399 ? 0.618 : (Math.PI * effDiam * effDiam) / 4.0;
      const weightPerFt = Number(r.weightPerFt) > 0 ? Number(r.weightPerFt) : (area / 144.0) * density;
      return {
        ...r,
        code: gradeCode,
        diameter: rawDiam,
        effDiam,
        length: Math.max(0, Number(r.length) || 0),
        E,
        density,
        area,
        weightPerFt
      };
    });
  }

  /**
   * PumpCard::Wstring core propagator for a length dL (ft) of uniform rod properties.
   * Mutates Fourier displacement (ni, delta) [downward + ft] and force (sig, tau) [lbf].
   */
  function propagateWstringStep(state, L, E, density, area, dampCoeff, omega) {
    if (L <= 0) return;
    const EA = E * area;
    const a = Math.sqrt((E * FOURIER_CONST_G144) / density); // ft/s
    const { ni, delta, sig, tau } = state;

    for (let n = 1; n <= N_FOURIER; n++) {
      const v15 = (n * omega) / (a * 1.4142135);
      const v16 = Math.sqrt(1.0 + (dampCoeff / n) / (omega * omega));
      const v17 = v15 * Math.sqrt(v16 + 1.0); // trig wavenumber alpha_n
      const v18 = v15 * Math.sqrt(v16 - 1.0); // hyp wavenumber beta_n

      const v5 = EA * (v17 * v17 + v18 * v18);
      const v6 = (sig[n] * v18 - tau[n] * v17) / v5;
      const t0241 = (sig[n] * v17 + tau[n] * v18) / v5;

      const c = Math.cos(v17 * L);
      const s = Math.sin(v17 * L);
      const ch = Math.cosh(v18 * L);
      const sh = Math.sinh(v18 * L);

      const nextNi = (t0241 * ch + delta[n] * sh) * s + (v6 * sh + ni[n] * ch) * c;
      const nextDe = (t0241 * sh + delta[n] * ch) * c - (v6 * ch + ni[n] * sh) * s;

      const v8 =
        ((tau[n] / EA) * sh + (delta[n] * v18 - ni[n] * v17) * ch) * s +
        ((sig[n] / EA) * ch + (ni[n] * v18 + delta[n] * v17) * sh) * c;
      const v10 =
        ((tau[n] / EA) * ch + (delta[n] * v18 - ni[n] * v17) * sh) * c -
        ((sig[n] / EA) * sh + (ni[n] * v18 + delta[n] * v17) * ch) * s;

      ni[n] = nextNi;
      delta[n] = nextDe;
      sig[n] = v8 * EA;
      tau[n] = v10 * EA;
    }
  }

  function evalFourierLoop(state, times, cosTab, sinTab, botForce = 0) {
    const nt = times.length - 1;
    const rawPosIn = new Array(nt);
    const loads = new Array(nt);
    for (let i = 0; i < nt; i++) {
      let ld = state.sig0;
      let ps = state.nu0;
      for (let n = 1; n <= N_FOURIER; n++) {
        const c = cosTab[i][n];
        const s = sinTab[i][n];
        ld += c * state.sig[n] + s * state.tau[n];
        ps += c * state.ni[n] + s * state.delta[n];
      }
      loads[i] = ld + botForce;
      rawPosIn[i] = ps * -12.0; // downward ft -> upward inches
    }
    const minP = Math.min(...rawPosIn);
    const maxP = Math.max(...rawPosIn);
    const points = [];
    for (let i = 0; i < nt; i++) {
      points.push({ pos: rawPosIn[i] - minP, load: loads[i] });
    }
    return {
      points,
      rawMeanPosFt: state.nu0,
      stroke: maxP - minP,
      minLoad: Math.min(...loads),
      maxLoad: Math.max(...loads)
    };
  }

  /**
   * Solve inverse wave equation (Surface -> Downhole Pump) AND save ~24-30 depth stations
   * from 0 ft to Pump Depth with exact nodes at every rod taper transition.
   */
  function solveInverseWave(well, options = {}) {
    const surfaceCard = well.surfaceCard || [];
    const nt = surfaceCard.length;
    if (nt < 4) throw new Error('At least 4 surface card points are required.');

    const spm = Number(well.spm) || 8.0;
    const period = 60.0 / spm;
    const omega = 6.28318530718 / period;
    const ntUp = Number(well.ntstepsUpstroke) || Math.max(1, Math.floor(nt / 2));
    const sbf = Number(well.stuffingBoxFriction) || 0;
    const fspgr = Number(well.fluidSPGR) || 0.9;
    const fluidGrad = fspgr * 62.4;
    const tpres = Number(well.tubingPressure) || 0;

    // Effective damping: DownWave_Original uses Friction / 10, MWDown averages up/down multipliers
    const upMult = Number(well.upstrokeFrictionMult) || 1.0;
    const dnMult = Number(well.downstrokeFrictionMult) || 1.0;
    let baseFric = (Number(well.friction) || 0.5) * 0.5 * (upMult + dnMult);
    const rods = normalizeTapers(well);
    if (!rods.length) throw new Error('At least 1 rod taper is required.');
    if ((upMult !== 1.0 || dnMult !== 1.0) && rods.some(r => r.material === 'fiberglass')) {
      const fUp = Math.max(0.5, (Number(well.friction) || 0.5) * upMult);
      const fDn = Math.max(0.5, (Number(well.friction) || 0.5) * dnMult);
      baseFric = 0.5 * (fUp + fDn);
    }
    const dampCoeff = baseFric / 10.0;

    // 1. Apply Stuffing Box Friction (PumpCard::CalcPumpCard)
    const adjLoad = new Array(nt);
    const surfPos = new Array(nt);
    for (let i = 0; i < nt; i++) {
      surfPos[i] = surfaceCard[i].pos;
      adjLoad[i] = i < ntUp ? surfaceCard[i].load - sbf : surfaceCard[i].load + sbf;
    }

    // 2. Time grid & periodic trapezoidal integration weights
    const times = new Array(nt + 1);
    for (let i = 0; i < nt; i++) {
      times[i] = (surfaceCard[i].t !== undefined && Number.isFinite(surfaceCard[i].t))
        ? surfaceCard[i].t
        : (i * period) / nt;
    }
    times[nt] = times[0] + period;

    const dt = new Array(nt);
    dt[0] = ((times[nt] - times[nt - 1]) + (times[1] - times[0])) / 2.0;
    for (let i = 1; i < nt; i++) dt[i] = (times[i + 1] - times[i - 1]) / 2.0;

    const cosTab = new Array(nt);
    const sinTab = new Array(nt);
    for (let i = 0; i < nt; i++) {
      const ang = omega * times[i];
      const cs = new Float64Array(N_FOURIER + 1);
      const sn = new Float64Array(N_FOURIER + 1);
      cs[1] = Math.cos(ang);
      sn[1] = Math.sin(ang);
      cs[2] = 2 * cs[1] * cs[1] - 1;
      sn[2] = 2 * cs[1] * sn[1];
      for (let n = 3; n <= N_FOURIER; n++) {
        cs[n] = 2 * cs[1] * cs[n - 1] - cs[n - 2];
        sn[n] = 2 * cs[1] * sn[n - 1] - sn[n - 2];
      }
      cosTab[i] = cs;
      sinTab[i] = sn;
    }

    // 3. Fourier coefficients of surface boundary
    let sig0 = 0, nu0 = 0;
    for (let i = 0; i < nt; i++) {
      sig0 += adjLoad[i] * dt[i];
      nu0 += (-surfPos[i] / 12.0) * dt[i];
    }
    sig0 /= period;
    nu0 /= period;

    const sig = new Float64Array(N_FOURIER + 1);
    const tau = new Float64Array(N_FOURIER + 1);
    const ni = new Float64Array(N_FOURIER + 1);
    const delta = new Float64Array(N_FOURIER + 1);
    for (let n = 1; n <= N_FOURIER; n++) {
      for (let i = 0; i < nt; i++) {
        const wC = cosTab[i][n] * dt[i];
        const wS = sinTab[i][n] * dt[i];
        sig[n] += wC * adjLoad[i];
        tau[n] += wS * adjLoad[i];
        ni[n] += wC * (-surfPos[i] / 12.0);
        delta[n] += wS * (-surfPos[i] / 12.0);
      }
      const scale = 2.0 / period;
      sig[n] *= scale; tau[n] *= scale;
      ni[n] *= scale; delta[n] *= scale;
    }

    const totalLen = rods.reduce((s, r) => s + r.length, 0) || 1;
    const totalRodAirWeight = rods.reduce((s, r) => s + r.length * r.weightPerFt, 0);
    const botForceTotal = calcBotForce(well, rods);

    const state = { sig0, nu0, ni, delta, sig, tau };
    const stations = [];
    const taperBoundaries = [];

    // Surface station (0 ft) - record measured surface card
    stations.push({
      depth: 0,
      taperIndex: 0,
      taperDiameter: rods[0].diameter,
      taperMaterial: rods[0].label || rods[0].gradeKey,
      isTaperBoundary: true,
      remainingRodWeight: totalRodAirWeight,
      points: surfaceCard.map(p => ({ pos: p.pos, load: p.load })),
      stroke: Math.max(...surfPos) - Math.min(...surfPos),
      minLoad: Math.min(...surfaceCard.map(p => p.load)),
      maxLoad: Math.max(...surfaceCard.map(p => p.load))
    });

    let cumDepth = 0;
    let removedWeight = 0;

    for (let k = 0; k < rods.length; k++) {
      const r = rods[k];
      const nSub = Math.max(2, Math.min(14, Math.ceil((r.length / totalLen) * (options.targetStations || 26))));
      const dL = r.length / nSub;

      for (let s = 1; s <= nSub; s++) {
        propagateWstringStep(state, dL, r.E, r.density, r.area, dampCoeff, omega);
        cumDepth += dL;
        removedWeight += dL * r.weightPerFt;

        const isTaperEnd = s === nSub;
        let fBuoyShoulder = 0;
        if (isTaperEnd && k < rods.length - 1) {
          const nextArea = rods[k + 1].area;
          if (r.area >= nextArea) {
            fBuoyShoulder = (r.area - nextArea) * ((cumDepth * fluidGrad) / 144.0 + tpres);
          }
        }

        const v13 = ((dL * dL) / r.E) * (r.density / 288.0);
        state.sig0 = state.sig0 - (dL * r.weightPerFt - fBuoyShoulder);
        state.nu0 = state.nu0 + v13 + (state.sig0 * dL) / (r.E * r.area);

        const isBottomStation = isTaperEnd && k === rods.length - 1;
        const evalCard = evalFourierLoop(state, times, cosTab, sinTab, isBottomStation ? botForceTotal : 0);

        stations.push({
          depth: Math.round(cumDepth * 10) / 10,
          taperIndex: k,
          taperDiameter: r.diameter,
          taperMaterial: r.label || r.gradeKey,
          isTaperBoundary: isTaperEnd,
          remainingRodWeight: Math.max(0, totalRodAirWeight - removedWeight),
          ...evalCard
        });

        if (isTaperEnd) {
          taperBoundaries.push({ depth: Math.round(cumDepth * 10) / 10, taperIndex: k, diameter: r.diameter });
        }
      }
    }

    const finalStation = stations[stations.length - 1];
    const wRodsInAir = totalRodAirWeight;
    const wRodsInFluid = rods.reduce(
      (s, r) => s + r.length * r.weightPerFt * (1.0 - (fluidGrad / (r.density || 490))),
      0
    );

    return {
      solverType: 'fourier-12',
      pumpCard: finalStation.points,
      grossPumpStroke: finalStation.stroke,
      surfaceStroke: stations[0].stroke,
      minPumpLoad: finalStation.minLoad,
      maxPumpLoad: finalStation.maxLoad,
      botForce: botForceTotal,
      wRodsInAir,
      wRodsInFluid,
      ntsteps: nt,
      ntstepsUpstroke: ntUp,
      stations,
      taperBoundaries,
      dampCoeff
    };
  }

  const api = {
    N_FOURIER,
    FOURIER_CONST_G144,
    calcTubingStretch,
    calcBotForce,
    normalizeTapers,
    propagateWstringStep,
    solveInverseWave
  };

  XDiag.WaveSolver = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
