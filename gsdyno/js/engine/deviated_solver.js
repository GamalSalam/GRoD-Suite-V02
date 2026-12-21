/**
 * XDIAG Deviated Wellbore 3D Survey & Implicit Finite-Difference Solver (js/deviated_solver.js)
 * Implements equations from XDIAG_DIAGNOSTICS.md Section 1.3 & XDIAG.DeviationProfile::calc_sur / XDIAG.TEImpred:
 *  - Minimum-curvature 3D survey tangent vectors, dogleg angle (rad), radius of curvature, TVD
 *  - Directional damping coefficients using 4633.0632: c_up/dn = pi * damp * sqrt(4633.0632 * E / rho) / (2 * L_total)
 *  - Element dogleg & lateral Coulomb side-load drag: F_dog = sin(dog/2)*(F_n + F_{n-1}), F_fric = sgn(v)*|F_side|*mu
 *  - Multi-station inverse wave + Coulomb friction drag + TVD projection (Surface -> Pump)
 *  - Forward implicit tridiagonal Thomas solver (TEImpred::calc_sim) for surface-card verification match
 */
(function (root) {
  'use strict';

  const XDiag = (root.XDiag = root.XDiag || {});
  const G_ACCEL = 32.17405;
  const TEIMPRED_CONST = 4633.0632;

  /**
   * XDIAG.DeviationProfile::calc_sur
   * Computes tangent vector t, dogleg angle (rad), normal vector n, curvature radius, and 3D (X, Y, TVD).
   */
  function computeSurveyGeometry(rawSurvey) {
    if (!rawSurvey || rawSurvey.length < 2) return [];
    const DEG2RAD = Math.PI / 180.0;
    const pts = rawSurvey
      .map(p => ({ md: Number(p.md) || 0, incDeg: Number(p.inc) || 0, aziDeg: Number(p.azi) || 0 }))
      .sort((a, b) => a.md - b.md)
      .map(p => {
        const inc = p.incDeg * DEG2RAD;
        const azi = p.aziDeg * DEG2RAD;
        return {
          ...p,
          inc,
          azi,
          tan: {
            x: Math.sin(inc) * Math.sin(azi),
            y: Math.sin(inc) * Math.cos(azi),
            z: Math.cos(inc)
          },
          dog: 0,
          rad: -9999,
          nor: { x: 0, y: 0, z: 0 },
          pos: { x: 0, y: 0, z: 0 }
        };
      });

    const eps = 1e-6;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      let dp = a.tan.x * b.tan.x + a.tan.y * b.tan.y + a.tan.z * b.tan.z;
      if (dp > 1) dp = 1;
      if (dp < -1) dp = -1;
      a.dog = Math.acos(dp);
      if (a.dog > eps) {
        a.rad = (b.md - a.md) / a.dog;
        const nx = b.tan.x - dp * a.tan.x;
        const ny = b.tan.y - dp * a.tan.y;
        const nz = b.tan.z - dp * a.tan.z;
        const nMag = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        a.nor = { x: nx / nMag, y: ny / nMag, z: nz / nMag };
      } else {
        a.dog = 0;
        a.rad = -9999;
      }
    }

    pts[0].pos = { x: 0, y: 0, z: pts[0].md === 0 ? 0 : pts[0].md * Math.cos(pts[0].inc) };
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1], cur = pts[i];
      const dMD = cur.md - prev.md;
      if (prev.dog > eps) {
        const rf = (2.0 / prev.dog) * Math.tan(prev.dog / 2.0);
        cur.pos = {
          x: prev.pos.x + 0.5 * dMD * (prev.tan.x + cur.tan.x) * rf,
          y: prev.pos.y + 0.5 * dMD * (prev.tan.y + cur.tan.y) * rf,
          z: prev.pos.z + 0.5 * dMD * (prev.tan.z + cur.tan.z) * rf
        };
      } else {
        cur.pos = {
          x: prev.pos.x + dMD * prev.tan.x,
          y: prev.pos.y + dMD * prev.tan.y,
          z: prev.pos.z + dMD * prev.tan.z
        };
      }
    }
    return pts;
  }

  function interpolateSurveyAtMD(surveyPts, md) {
    if (!surveyPts || !surveyPts.length) {
      return { md, tvd: md, inc: 0, cosInc: 1, sinInc: 0, dogPerFt: 0 };
    }
    if (md <= surveyPts[0].md) {
      const p = surveyPts[0];
      return { md, tvd: md * Math.cos(p.inc), inc: p.inc, cosInc: p.tan.z, sinInc: Math.sin(p.inc), dogPerFt: 0 };
    }
    for (let i = 0; i < surveyPts.length - 1; i++) {
      const a = surveyPts[i], b = surveyPts[i + 1];
      if (md <= b.md) {
        const span = Math.max(1e-6, b.md - a.md);
        const f = (md - a.md) / span;
        const inc = a.inc + f * (b.inc - a.inc);
        const tvd = a.pos.z + f * (b.pos.z - a.pos.z);
        return {
          md,
          tvd,
          inc,
          cosInc: Math.cos(inc),
          sinInc: Math.sin(inc),
          dogPerFt: a.dog / span
        };
      }
    }
    const last = surveyPts[surveyPts.length - 1];
    const extra = md - last.md;
    return {
      md,
      tvd: last.pos.z + extra * last.tan.z,
      inc: last.inc,
      cosInc: last.tan.z,
      sinInc: Math.sin(last.inc),
      dogPerFt: 0
    };
  }

  /**
   * Forward Tridiagonal Thomas Solver (`TEImpred::calc_sim`)
   * Runs implicit finite-difference wave propagation over linearized rod elements from Pump boundary
   * up to Surface, verifying reconstructed pump card against measured surface card.
   */
  function runForwardTridiagonalVerifier(well, elements, pumpCard, spm, ntUp) {
    const nt = pumpCard.length;
    const period = 60.0 / spm;
    const dt = period / nt;
    const ne = elements.length;
    if (ne < 2) return null;

    const nCycles = 3;
    const v = new Float64Array(ne + 1);
    const F = new Float64Array(ne + 1);

    F[ne] = pumpCard[0].load;
    for (let e = ne - 1; e >= 0; e--) {
      F[e] = F[e + 1] + elements[e].gravityForce;
    }

    const predSurfLoad = new Float64Array(nt);
    const sbf = Number(well.stuffingBoxFriction) || 0;

    for (let cyc = 0; cyc < nCycles; cyc++) {
      for (let step = 0; step < nt; step++) {
        const surfU = -well.surfaceCard[step].pos / 12.0;
        const nextIdx = (step + 1) % nt;
        const nextSurfU = -well.surfaceCard[nextIdx].pos / 12.0;
        const vSurf = (nextSurfU - surfU) / dt;
        const pLoad = pumpCard[step].load;

        const N = ne;
        const a = new Float64Array(N + 1);
        const b = new Float64Array(N + 1);
        const c = new Float64Array(N + 1);
        const d = new Float64Array(N + 1);

        for (let e = 1; e <= ne; e++) {
          const el = elements[e - 1];
          const kPrev = el.ea / el.length;
          const kNext = e < ne ? (elements[e].ea / elements[e].length) : 0;
          const mEff = el.mass / G_ACCEL;
          const cDamp = v[e] > 0 ? el.dampUp : el.dampDn;
          const fSideDog = Math.sin(0.5 * el.dog) * Math.abs(F[e - 1] + F[e]);
          const fSideWt = Math.abs(el.weightUnbuoyed * el.sinInc);
          const sideMag = Math.sqrt(fSideDog * fSideDog + fSideWt * fSideWt);
          const fFric = v[e] === 0 ? 0 : Math.sign(v[e]) * Math.min(sideMag * el.mu, Math.abs((v[e] * mEff) / dt));

          a[e] = -kPrev * dt;
          b[e] = mEff / dt + mEff * cDamp + (kPrev + kNext) * dt;
          c[e] = e < ne ? -kNext * dt : 0;
          d[e] = (mEff / dt) * v[e] + (F[e - 1] - (e < ne ? F[e] : pLoad)) - el.gravityForce - fFric;
          if (e === 1) {
            d[e] += kPrev * dt * vSurf;
            a[e] = 0;
          }
        }

        const w = new Float64Array(N + 1);
        const g = new Float64Array(N + 1);
        w[1] = b[1];
        g[1] = d[1] / w[1];
        for (let e = 2; e <= N; e++) {
          const m = a[e] / w[e - 1];
          w[e] = b[e] - m * c[e - 1];
          g[e] = (d[e] - m * g[e - 1]) / w[e];
        }
        v[N] = g[N];
        for (let e = N - 1; e >= 1; e--) {
          v[e] = g[e] - (c[e] * v[e + 1]) / w[e];
        }
        v[0] = vSurf;

        for (let e = 0; e < ne; e++) {
          const el = elements[e];
          const k = el.ea / el.length;
          F[e] = F[e] + k * dt * (v[e] - v[e + 1]);
        }
        F[ne] = pLoad;
        const rawTop = F[0] + (step < ntUp ? sbf : -sbf);
        if (cyc === nCycles - 1) predSurfLoad[step] = rawTop;
      }
    }

    const measLoads = well.surfaceCard.map(p => p.load);
    const minL = Math.min(...measLoads, ...predSurfLoad);
    const maxL = Math.max(...measLoads, ...predSurfLoad);
    const span = Math.max(1, maxL - minL);
    let errSum = 0;
    for (let i = 0; i < nt; i++) {
      errSum += Math.abs(measLoads[i] - predSurfLoad[i]);
    }
    const surfScore = Math.max(0, 1.0 - errSum / (nt * span));
    return { predSurfLoad: Array.from(predSurfLoad), surfScore };
  }

  /**
   * Deviated Surface-to-Downhole Wave + Side-Load Coulomb Friction Solver.
   * Uses TEImpred directional damping constants (4633.0632), TVD gravity projection (W*cos I),
   * dogleg curvature & lateral weight Coulomb friction per discretized element, and 12-harmonic
   * Wstring wave propagation, plus outputs multi-station loops and forward tridiagonal match score.
   */
  function solveDeviatedWave(well, options = {}) {
    const WS = XDiag.WaveSolver;
    if (!WS) throw new Error('WaveSolver module is required.');

    const surfaceCard = well.surfaceCard || [];
    const nt = surfaceCard.length;
    if (nt < 4) throw new Error('At least 4 surface card points are required.');

    const surveyPts = computeSurveyGeometry(well.survey || []);
    const spm = Number(well.spm) || 8.0;
    const period = 60.0 / spm;
    const omega = 6.28318530718 / period;
    const ntUp = Number(well.ntstepsUpstroke) || Math.max(1, Math.floor(nt / 2));
    const sbf = Number(well.stuffingBoxFriction) || 0;
    const fspgr = Number(well.fluidSPGR) || 0.9;
    const fluidGrad = fspgr * 62.4;
    const tpres = Number(well.tubingPressure) || 0;
    const rods = WS.normalizeTapers(well);
    const totalLen = rods.reduce((s, r) => s + r.length, 0) || 1;

    const upMult = Number(well.upstrokeFrictionMult) || 1.0;
    const dnMult = Number(well.downstrokeFrictionMult) || 1.0;
    const baseFric = Number(well.friction) || 0.5;
    const dampUp = Math.max(0.01, (baseFric * upMult) / 10.0);
    const dampDn = Math.max(0.01, (baseFric * dnMult) / 10.0);
    const effDamp = 0.5 * (dampUp + dampDn);

    const times = new Array(nt + 1);
    for (let i = 0; i < nt; i++) times[i] = (i * period) / nt;
    times[nt] = period;
    const dt = new Array(nt);
    dt[0] = ((times[nt] - times[nt - 1]) + (times[1] - times[0])) / 2.0;
    for (let i = 1; i < nt; i++) dt[i] = (times[i + 1] - times[i - 1]) / 2.0;

    const cosTab = new Array(nt), sinTab = new Array(nt);
    for (let i = 0; i < nt; i++) {
      const ang = omega * times[i];
      const cs = new Float64Array(WS.N_FOURIER + 1), sn = new Float64Array(WS.N_FOURIER + 1);
      cs[0] = 1.0; sn[0] = 0.0;
      cs[1] = Math.cos(ang); sn[1] = Math.sin(ang);
      for (let n = 2; n <= WS.N_FOURIER; n++) {
        cs[n] = 2 * cs[1] * cs[n - 1] - cs[n - 2];
        sn[n] = 2 * cs[1] * sn[n - 1] - sn[n - 2];
      }
      cosTab[i] = cs; sinTab[i] = sn;
    }

    const adjLoad = surfaceCard.map((p, i) => (i < ntUp ? p.load - sbf : p.load + sbf));
    const surfPos = surfaceCard.map(p => p.pos);
    let sig0 = 0, nu0 = 0;
    for (let i = 0; i < nt; i++) {
      sig0 += adjLoad[i] * dt[i];
      nu0 += (-surfPos[i] / 12.0) * dt[i];
    }
    sig0 /= period; nu0 /= period;
    const sig = new Float64Array(WS.N_FOURIER + 1), tau = new Float64Array(WS.N_FOURIER + 1);
    const ni = new Float64Array(WS.N_FOURIER + 1), delta = new Float64Array(WS.N_FOURIER + 1);
    for (let n = 1; n <= WS.N_FOURIER; n++) {
      for (let i = 0; i < nt; i++) {
        const wC = cosTab[i][n] * dt[i], wS = sinTab[i][n] * dt[i];
        sig[n] += wC * adjLoad[i]; tau[n] += wS * adjLoad[i];
        ni[n] += wC * (-surfPos[i] / 12.0); delta[n] += wS * (-surfPos[i] / 12.0);
      }
      const sc = 2.0 / period;
      sig[n] *= sc; tau[n] *= sc; ni[n] *= sc; delta[n] *= sc;
    }

    const state = { sig0, nu0, ni, delta, sig, tau };
    const totalRodAirWeight = rods.reduce((s, r) => s + r.length * r.weightPerFt, 0);
    const stations = [];
    const taperBoundaries = [];
    const elements = [];

    const endGeom = interpolateSurveyAtMD(surveyPts, totalLen);
    let botForceTotal = 0;
    if (!well.includeBuoyancy) {
      let cMD = 0;
      for (let i = 0; i < rods.length; i++) {
        cMD += rods[i].length;
        const gTVD = interpolateSurveyAtMD(surveyPts, cMD).tvd;
        const aI = rods[i].area;
        botForceTotal += i < rods.length - 1
          ? 0.433 * fspgr * gTVD * (aI - rods[i + 1].area)
          : 0.433 * fspgr * gTVD * aI;
      }
    }

    stations.push({
      depth: 0,
      tvd: 0,
      taperIndex: 0,
      taperDiameter: rods[0].diameter,
      taperMaterial: rods[0].label || rods[0].gradeKey,
      isTaperBoundary: true,
      remainingRodWeight: totalRodAirWeight,
      doglegDeg100: 0,
      sideForce: 0,
      points: surfaceCard.map(p => ({ pos: p.pos, load: p.load })),
      stroke: Math.max(...surfPos) - Math.min(...surfPos),
      minLoad: Math.min(...surfaceCard.map(p => p.load)),
      maxLoad: Math.max(...surfaceCard.map(p => p.load))
    });

    let cumMD = 0, removedWeight = 0, totalSideDrag = 0;
    for (let k = 0; k < rods.length; k++) {
      const r = rods[k];
      const mu = Number(r.frictionCoef) || 0.2;
      const nSub = Math.max(3, Math.min(14, Math.ceil((r.length / totalLen) * (options.targetStations || 26))));
      const dL = r.length / nSub;
      const aTe = Math.sqrt((r.E * TEIMPRED_CONST) / r.density);

      for (let s = 1; s <= nSub; s++) {
        const midMD = cumMD + 0.5 * dL;
        const gMid = interpolateSurveyAtMD(surveyPts, midMD);
        const dogElem = gMid.dogPerFt * dL;

        WS.propagateWstringStep(state, dL, r.E, r.density, r.area, effDamp, omega);
        cumMD += dL;
        removedWeight += dL * r.weightPerFt;
        const gEnd = interpolateSurveyAtMD(surveyPts, cumMD);

        const massElem = (r.area / 144.0) * r.density * dL;
        const axialGrav = dL * r.weightPerFt * gMid.cosInc;
        const fDog = Math.sin(0.5 * dogElem) * Math.max(0, 2 * state.sig0 - axialGrav);
        const fSideWt = dL * r.weightPerFt * gMid.sinInc;
        const sideForce = Math.sqrt(fDog * fDog + fSideWt * fSideWt);
        const fFric = sideForce * mu;
        totalSideDrag += fFric;

        if (fFric > 0.01) {
          state.tau[1] -= (4.0 * fFric) / Math.PI;
          state.tau[3] -= (4.0 * fFric) / (3.0 * Math.PI);
        }

        const isTaperEnd = s === nSub;
        let fBuoyShoulder = 0;
        if (isTaperEnd && k < rods.length - 1 && r.area >= rods[k + 1].area) {
          fBuoyShoulder = (r.area - rods[k + 1].area) * ((gEnd.tvd * fluidGrad) / 144.0 + tpres);
        }

        const v13 = ((dL * dL) / r.E) * (r.density / 288.0) * gMid.cosInc;
        state.sig0 = state.sig0 - (axialGrav - fBuoyShoulder);
        state.nu0 = state.nu0 + v13 + (state.sig0 * dL) / (r.E * r.area);

        elements.push({
          length: dL,
          ea: r.E * r.area,
          mass: massElem,
          weightUnbuoyed: dL * r.weightPerFt,
          gravityForce: axialGrav,
          sinInc: gMid.sinInc,
          dog: dogElem,
          mu,
          dampUp: (Math.PI * baseFric * upMult * aTe) / (2.0 * totalLen),
          dampDn: (Math.PI * baseFric * dnMult * aTe) / (2.0 * totalLen)
        });

        const isBottom = isTaperEnd && k === rods.length - 1;
        const evalCard = (() => {
          const pts = [];
          const loads = new Array(nt), rPos = new Array(nt);
          for (let i = 0; i < nt; i++) {
            let ld = state.sig0, ps = state.nu0;
            for (let n = 1; n <= WS.N_FOURIER; n++) {
              ld += cosTab[i][n] * state.sig[n] + sinTab[i][n] * state.tau[n];
              ps += cosTab[i][n] * state.ni[n] + sinTab[i][n] * state.delta[n];
            }
            loads[i] = ld + (isBottom ? botForceTotal : 0);
            rPos[i] = ps * -12.0;
          }
          const mn = Math.min(...rPos), mx = Math.max(...rPos);
          for (let i = 0; i < nt; i++) pts.push({ pos: rPos[i] - mn, load: loads[i] });
          return { points: pts, stroke: mx - mn, minLoad: Math.min(...loads), maxLoad: Math.max(...loads) };
        })();

        stations.push({
          depth: Math.round(cumMD * 10) / 10,
          tvd: Math.round(gEnd.tvd * 10) / 10,
          taperIndex: k,
          taperDiameter: r.diameter,
          taperMaterial: r.label || r.gradeKey,
          isTaperBoundary: isTaperEnd,
          remainingRodWeight: Math.max(0, totalRodAirWeight - removedWeight),
          doglegDeg100: (gMid.dogPerFt * 100 * 180) / Math.PI,
          sideForce,
          ...evalCard
        });

        if (isTaperEnd) {
          taperBoundaries.push({ depth: Math.round(cumMD * 10) / 10, taperIndex: k, diameter: r.diameter });
        }
      }
    }

    const finalStation = stations[stations.length - 1];
    const forwardCheck = runForwardTridiagonalVerifier(well, elements, finalStation.points, spm, ntUp);

    return {
      solverType: 'deviated-teimpred',
      pumpCard: finalStation.points,
      grossPumpStroke: finalStation.stroke,
      surfaceStroke: stations[0].stroke,
      minPumpLoad: finalStation.minLoad,
      maxPumpLoad: finalStation.maxLoad,
      botForce: botForceTotal,
      wRodsInAir: totalRodAirWeight,
      wRodsInFluid: totalRodAirWeight - botForceTotal,
      ntsteps: nt,
      ntstepsUpstroke: ntUp,
      stations,
      taperBoundaries,
      surveySummary: {
        stationCount: surveyPts.length,
        totalMD: cumMD,
        pumpTVD: endGeom.tvd,
        maxInclinationDeg: surveyPts.length ? Math.max(...surveyPts.map(s => s.incDeg)) : 0,
        maxDoglegDeg100: stations.length ? Math.max(...stations.map(s => s.doglegDeg100 || 0)) : 0,
        totalSideDragLbf: totalSideDrag,
        forwardSurfaceMatchScore: forwardCheck ? forwardCheck.surfScore : null
      },
      dampCoeff: effDamp
    };
  }

  const api = {
    TEIMPRED_CONST,
    computeSurveyGeometry,
    interpolateSurveyAtMD,
    runForwardTridiagonalVerifier,
    solveDeviatedWave
  };

  XDiag.DeviatedSolver = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
