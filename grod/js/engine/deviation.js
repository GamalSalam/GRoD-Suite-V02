(function (GRoD) {
  "use strict";
/**
 * GRoD 3D Wellbore Deviation, Dogleg Severity, Side Load, Drag, Buckling & Rod Guide Design
 * Exact implementation of CalculateWellDeviationForSurvey, GoSub5190,
 * CalculateDeviatedFrictionFunction, CalculateBucklingForMD, CalculateMinMaxSideLoadForMD,
 * CalculateDragLoadForMD, and CalculateRodGuideDesign.
 */

const DEG2RAD = 0.0174532; // SROD FNM (not Math.PI/180)

/**
 * Parses tabular survey text (MD, Inc, Az per line).
 */
function parseSurveyText(text) {
  const lines = String(text || '').trim().split(/\r?\n/);
  const rows = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const cols = trimmed.split(/[,\t;\s]+/);
    if (cols.length < 2) continue;
    const md = parseFloat(cols[0]);
    const inc = parseFloat(cols[1]);
    const az = cols.length >= 3 ? parseFloat(cols[2]) : 0;
    if (Number.isFinite(md) && Number.isFinite(inc)) {
      rows.push({ md, inc, az: Number.isFinite(az) ? az : 0 });
    }
  }
  rows.sort((a, b) => a.md - b.md);
  return rows;
}

/**
 * Synthetic 3D Build-and-Hold / Drop-off Wellbore Designer.
 */
function generateBuildAndHoldSurvey({
  totalMD = 6000,
  mdInterval = 100,
  kop = 1000,
  initInc = 0,
  buildRate = 2.0, // deg / 100 ft
  maxInc = 25.0,
  holdLength = 2000,
  dropRate = 0.0, // deg / 100 ft
  leadDir = 45.0,
  walkRate = 0.0, // deg / 100 ft
} = {}) {
  const step = Math.max(10, mdInterval);
  const pts = [];
  let inc = initInc;
  let az = leadDir;
  for (let md = 0; md <= totalMD + 1e-6; md += step) {
    const curMD = Math.min(md, totalMD);
    if (curMD <= kop) {
      inc = initInc;
    } else {
      const distPastKop = curMD - kop;
      const buildDist = buildRate > 0 ? ((maxInc - initInc) / buildRate) * 100 : 0;
      if (distPastKop <= buildDist) {
        inc = initInc + (buildRate * distPastKop) / 100;
      } else if (distPastKop <= buildDist + holdLength || dropRate <= 0) {
        inc = maxInc;
      } else {
        const dropDist = distPastKop - buildDist - holdLength;
        inc = Math.max(0, maxInc - (dropRate * dropDist) / 100);
      }
      az = leadDir + (walkRate * distPastKop) / 100;
    }
    pts.push({ md: Math.round(curMD * 100) / 100, inc: Math.round(inc * 1000) / 1000, az: Math.round(az * 1000) / 1000 });
    if (curMD >= totalMD) break;
  }
  return pts;
}

/**
 * Exact Minimum Curvature Method from GRoDCalculationSolver::CalculateWellDeviationForSurvey.
 */
function calculateWellDeviationForSurvey(surveyInput, maxDepthFilter = Infinity) {
  let survey = (surveyInput || []).filter((s) => Number.isFinite(s.md) && Number.isFinite(s.inc));
  if (survey.length === 0) {
    // Vertical default trajectory
    const maxD = Number.isFinite(maxDepthFilter) ? maxDepthFilter : 5000;
    return [
      { md: 0, inc: 0, az: 0, tvd: 0, north: 0, east: 0, closureDist: 0, dls: 0, ux: 0, uy: 0, uz: 1 },
      { md: maxD, inc: 0, az: 0, tvd: maxD, north: 0, east: 0, closureDist: 0, dls: 0, ux: 0, uy: 0, uz: 1 },
    ];
  }
  survey = [...survey].sort((a, b) => a.md - b.md);
  // SROD CalculateWellDeviationForSurvey (14117-14119) starts the first survey
  // station at TVD = East = North = 0 and integrates only between stations, so
  // any MD offset above the first station contributes no displacement.
  if (survey[0].md > 0) {
    survey.unshift({ md: 0, inc: survey[0].inc, az: survey[0].az || 0, __surface: true });
  }

  const out = [];
  let tvd = 0;
  let north = 0; // Y0 in GRoD (North)
  let east = 0;  // X0 in GRoD (East)

  const unitVec = (incDeg, azDeg) => {
    const I = incDeg * DEG2RAD;
    const A = azDeg * DEG2RAD;
    return {
      ux: Math.sin(I) * Math.sin(A),
      uy: Math.sin(I) * Math.cos(A),
      uz: Math.cos(I),
    };
  };

  const v0 = unitVec(survey[0].inc, survey[0].az || 0);
  out.push({
    md: survey[0].md,
    inc: survey[0].inc,
    az: survey[0].az || 0,
    tvd: 0,
    north: 0,
    east: 0,
    closureDist: 0,
    dls: 0,
    ...v0,
  });

  for (let k = 0; k < survey.length - 1; k++) {
    const s1 = survey[k];
    const s2 = survey[k + 1];
    const dMD = Math.max(0, s2.md - s1.md);
    const u1 = unitVec(s1.inc, s1.az || 0);
    const u2 = unitVec(s2.inc, s2.az || 0);

    let cosPsi = u1.ux * u2.ux + u1.uy * u2.uy + u1.uz * u2.uz;
    if (cosPsi > 1) cosPsi = 1;
    if (cosPsi < -1) cosPsi = -1;
    const sameDir = u1.ux === u2.ux && u1.uy === u2.uy && u1.uz === u2.uz;
    let psi, R;
    if (sameDir) {
      // SROD CalculateWellDeviationForSurvey 14146-14150: R = 1e6 ft, psi = dMD/R
      R = 1000000.0;
      psi = dMD / R;
      cosPsi = 1;
    } else {
      const sinPsi = Math.sqrt(Math.max(0, 1 - cosPsi * cosPsi));
      psi = Math.atan(sinPsi / cosPsi);
      if (psi === 0) psi = 0.000001; // SROD 14169-14172
      R = dMD / psi;
    }
    const dls = 18000.0 / (3.142 * R); // SROD 14201 (uses 3.142, not pi)
    // SROD 14182-14184: d8 = 2R sin(psi/2) / sqrt(2(1+cos(psi)))
    const d8 = (2 * R * Math.sin(0.5 * psi)) / Math.sqrt(2 * (1 + cosPsi));

    if (s1.__surface) {
      // Surface -> first station offset: SROD ignores it (station 1 is TVD 0).
      out.push({
        md: s2.md,
        inc: s2.inc,
        az: s2.az || 0,
        tvd: 0,
        north: 0,
        east: 0,
        closureDist: 0,
        dls: 0,
        ...u2,
      });
      continue;
    }

    east += d8 * (u1.ux + u2.ux);
    north += d8 * (u1.uy + u2.uy);
    tvd += d8 * (u1.uz + u2.uz);

    out.push({
      md: s2.md,
      inc: s2.inc,
      az: s2.az || 0,
      tvd,
      north,
      east,
      closureDist: Math.hypot(north, east),
      dls,
      ...u2,
    });
  }

  return out;
}

/**
 * Interpolate TVD & inclination at arbitrary MD from trajectory.
 */
function getTVDAtMD(trajectory, md) {
  if (!trajectory || trajectory.length === 0) return md;
  if (md <= trajectory[0].md) return trajectory[0].tvd;
  const last = trajectory[trajectory.length - 1];
  if (md >= last.md) return last.tvd + (md - last.md) * Math.cos(last.inc * DEG2RAD);
  for (let i = 0; i < trajectory.length - 1; i++) {
    const a = trajectory[i];
    const b = trajectory[i + 1];
    if (md >= a.md && md <= b.md) {
      const f = (md - a.md) / Math.max(1e-6, b.md - a.md);
      return a.tvd + f * (b.tvd - a.tvd);
    }
  }
  return md;
}

/**
 * Exact 3D curved-hole tension & normal force step (GoSub5190) over one interval [s1 -> s2].
 */
function goSub5190(s1, s2, weightPerFt, muEff, pom, dnm) {
  const dMD = s2.md - s1.md;
  const dx = s2.east - s1.east;
  const dy = s2.north - s1.north;
  const dz = s2.tvd - s1.tvd;
  const rMag = Math.hypot(dx, dy, dz); // SROD 18677: no 1e-6 floor
  const W = weightPerFt * dMD;
  const Wcircle = (W * dz) / rMag;

  const ux = s1.ux, uy = s1.uy, uz = s1.uz;
  const dxu = s2.ux, dyu = s2.uy, dzu = s2.uz;

  if (Math.abs(ux - dxu) < 1e-6 && Math.abs(uy - dyu) < 1e-6 && Math.abs(uz - dzu) < 1e-6) {
    const incRad = s1.inc * DEG2RAD;
    const normTotal = W * Math.sin(incRad);
    const unm = dnm + pom * muEff * Math.abs(normTotal) + W * Math.cos(incRad);
    const normPerFt = Math.abs(normTotal) / dMD;
    const fr = muEff * pom * normPerFt;
    return { unm, normPerFt, fr };
  }

  // SROD GoSub5190 18678, 18699-18723: direct divisions (no protective clamps)
  const uDotDr = ux * dx + uy * dy + uz * dz;
  const delt = (0.5 * rMag * rMag) / uDotDr;
  let nx = delt * ux - 0.5 * dx;
  let ny = delt * uy - 0.5 * dy;
  let nz = delt * uz - 0.5 * dz;
  const sq = Math.hypot(nx, ny, nz);
  nx /= sq;
  ny /= sq;
  nz /= sq;

  const quan1 = ux * nx + uy * ny + uz * nz;
  const quan2 = dxu * nx + dyu * ny + dzu * nz;
  const quan3 = W * nz;

  const denom = 1 + pom * muEff * quan1;
  let unm = (dnm * (1 + pom * muEff * quan2) + pom * quan3 * muEff + Wcircle) / denom;
  let norm = -unm * quan1 + dnm * quan2 + quan3;
  if (norm < 0) {
    unm += 2 * pom * muEff * Math.abs(norm);
  }

  const cx = uy * dzu - uz * dyu;
  const cy = uz * dxu - ux * dzu;
  const cz = ux * dyu - uy * dxu;
  const hyp = Math.hypot(cx, cy, cz);
  const ncomp = (W * (ux * dyu - uy * dxu)) / hyp;
  unm += pom * muEff * Math.abs(ncomp);
  norm = -unm * quan1 + dnm * quan2 + quan3;
  const normTotal = Math.hypot(ncomp, norm);
  const normPerFt = Math.abs(normTotal) / dMD;
  const fr = muEff * pom * normPerFt;
  return { unm, normPerFt, fr };
}

/**
 * Evaluates node/station deviated side-load sensitivity (TH_i, Tens_i) + static friction profile,
 * plus Rod Guide Design recommendations along Measured Depth.
 */
function analyzeDeviationAndGuides({
  trajectory,
  pumpDepth,
  tapers,
  buoyancyFactor = 0.87, // kept for back-compat; SROD uses air weight + BF[] shoulders
  fluidLoadOnPump = 4000, // kept for back-compat; SROD bottom loads are BF[last] and BF[last]+FL
  fluidGradient = 0.433,
  tubingPressure = 50,
  pumpDiameter = 1.75,
  rodLengthSteel = 25,
  rodLengthFiberglass = 37.5,
  rodFrictionCoeff = 0.2,
  moldedRatio = 1.5,
  wheeledRatio = 0.5,
  otherRatio = 2.0,
  maxSideBase = 50,
  maxSideMolded = 40,
  maxSideWheeled = 200,
  guideWeightLb = 0.333,
  addGuideWeight = false,
  isPolyLined = false,
  reducePolyFric = true,
  useCatalogGuideMu = false,
  wellDeviationType,
}) {
  // SROD reads WellDeviationType from the case input into CROOKED
  // (Lufkin.SROD.SRODSolver:10915) and selects the crooked/vertical solver
  // directly from it; survey geometry alone does not switch the path.
  const inputDevFlag = (wellDeviationType === undefined || wellDeviationType === null || wellDeviationType === '')
    ? null
    : Number(wellDeviationType) === 1;
  const resolveDeviated = (maxInc, maxDLS) => (inputDevFlag !== null
    ? inputDevFlag
    : (maxInc > 0.25 || maxDLS > 0.05));

  if (!trajectory || trajectory.length < 2) {
    return {
      isDeviated: inputDevFlag === true,
      stations: [],
      guides: [],
      summary: { maxDLS: 0, maxInc: 0, maxSideLoadPerRod: 0, maxDragLb: 0, moldedCount: 0, wheeledCount: 0, minEffectiveAxial: 0, buckledFootage: 0 },
    };
  }

  // Helper to get taper properties at MD
  const taperBounds = [];
  let acc = 0;
  for (let i = 0; i < tapers.length; i++) {
    const len = tapers[i].length;
    taperBounds.push({ ...tapers[i], top: acc, bottom: acc + len, idx: i });
    acc += len;
  }
  const getTaperAt = (md) => {
    for (const tb of taperBounds) {
      if (md <= tb.bottom + 1e-6) return tb;
    }
    return taperBounds[taperBounds.length - 1];
  };

  // Slice trajectory up to pumpDepth (with interpolated end station at pumpDepth)
  const trajPump = [];
  for (let i = 0; i < trajectory.length; i++) {
    if (trajectory[i].md < pumpDepth) {
      trajPump.push(trajectory[i]);
    } else if (Math.abs(trajectory[i].md - pumpDepth) < 1e-3) {
      trajPump.push(trajectory[i]);
      break;
    } else {
      const prev = trajectory[i - 1] || trajectory[0];
      const next = trajectory[i];
      const f = (pumpDepth - prev.md) / Math.max(1e-6, next.md - prev.md);
      trajPump.push({
        md: pumpDepth,
        inc: prev.inc + f * (next.inc - prev.inc),
        az: prev.az + f * (next.az - prev.az),
        tvd: prev.tvd + f * (next.tvd - prev.tvd),
        north: prev.north + f * (next.north - prev.north),
        east: prev.east + f * (next.east - prev.east),
        dls: next.dls,
        ux: next.ux, uy: next.uy, uz: next.uz,
      });
      break;
    }
  }
  if (trajPump.length === 0) return { isDeviated: inputDevFlag === true, stations: [], guides: [], summary: {} };
  if (trajPump[trajPump.length - 1].md < pumpDepth) {
    const last = trajPump[trajPump.length - 1];
    const drem = pumpDepth - last.md;
    trajPump.push({
      ...last,
      md: pumpDepth,
      tvd: last.tvd + drem * last.uz,
      north: last.north + drem * last.uy,
      east: last.east + drem * last.ux,
    });
  }

  // ---------------------------------------------------------------------------
  // SROD CalculateDeviatedFrictionFunction (13463-14095) + GoSub5580/GoSub5190.
  // Pass 0: frictionless downstroke (SAMMY=3, POM=-1) -> static axial Loc_Force.
  // Pass 1: upstroke at FL;  Pass 2: upstroke at 2*FL (FL = 0.45*Dpump*Ap).
  // Normal force is linearised through the two upstroke points:
  //   NORM(T) = SideCoef1 + SideCoef2*T   (SROD 13828-13839).
  // Rod weight is AIR weight; buoyancy enters only as hydrostatic shoulder /
  // bottom forces BF[k] = (A[k+1]-A[k])*(FLP + GRAD*TVD(IJ[k])).
  // ---------------------------------------------------------------------------
  const taperTop = [];
  {
    let accMd = 0;
    for (let i = 0; i < tapers.length; i++) {
      const tap = tapers[i];
      taperTop.push({
        ...tap,
        area: 0.7853982 * tap.diameter * tap.diameter,
        mdTop: accMd,
        mdBottom: accMd + tap.length,
      });
      accMd += tap.length;
    }
  }

  // Insert survey stations at taper boundaries (SROD GoSub7000 inserts stations
  // at IJ[k]); reuse an existing station when the boundary already falls on one.
  const interpStation = (a, b2, md) => {
    const den = b2.md - a.md;
    const f = Math.abs(den) > 1e-9 ? (md - a.md) / den : 0;
    const inc = a.inc + f * (b2.inc - a.inc);
    const az = (a.az || 0) + f * ((b2.az || 0) - (a.az || 0));
    const I = inc * DEG2RAD, A = az * DEG2RAD;
    return {
      md,
      inc,
      az,
      tvd: a.tvd + f * (b2.tvd - a.tvd),
      north: a.north + f * (b2.north - a.north),
      east: a.east + f * (b2.east - a.east),
      dls: b2.dls || 0,
      closureDist: 0,
      ux: Math.sin(I) * Math.sin(A),
      uy: Math.sin(I) * Math.cos(A),
      uz: Math.cos(I),
    };
  };
  const boundaryIdx = new Array(taperTop.length).fill(-1);
  for (let k = 0; k < taperTop.length; k++) {
    const d = taperTop[k].mdBottom;
    if (k === taperTop.length - 1) {
      boundaryIdx[k] = trajPump.length - 1; // bottom = pump station
      continue;
    }
    let idx = trajPump.findIndex((p) => Math.abs(p.md - d) < 1e-4);
    if (idx < 0) {
      idx = trajPump.findIndex((p) => p.md > d + 1e-4);
      if (idx < 0) continue;
      const inserted = interpStation(trajPump[idx - 1], trajPump[idx], d);
      trajPump.splice(idx, 0, inserted);
      for (let m = 0; m < boundaryIdx.length; m++) {
        if (boundaryIdx[m] >= idx) boundaryIdx[m]++;
      }
    }
    boundaryIdx[k] = idx;
    // Insert a paired lower-side station at d + 0.1 ft (matching SROD GoSub7000) so
    // hydrostatic shoulder jumps BF[k] stay crisp across 0.1 ft instead of smearing
    // over the full adjacent survey interval.
    const dLower = d + 0.1;
    const nextPt = trajPump[idx + 1];
    if (nextPt && dLower < pumpDepth - 1e-3 && nextPt.md > d + 0.2) {
      const lowerStn = interpStation(trajPump[idx], nextPt, dLower);
      trajPump.splice(idx + 1, 0, lowerStn);
      for (let m = 0; m < boundaryIdx.length; m++) {
        if (boundaryIdx[m] >= idx + 1) boundaryIdx[m]++;
      }
    }
  }

  const tvdAt = (md) => {
    const t = getTVDAtMD(trajPump, md);
    return Number.isFinite(t) ? t : md;
  };
  const pAt = (md) => tubingPressure + fluidGradient * tvdAt(md);
  const BF = new Float64Array(taperTop.length); // 0-based k -> SROD BF[k+1]
  for (let k = 0; k < taperTop.length; k++) {
    const aK = taperTop[k].area;
    const aNext = (k + 1 < taperTop.length) ? taperTop[k + 1].area : 0;
    BF[k] = (aNext - aK) * pAt(taperTop[k].mdBottom);
  }
  const bfBottom = taperTop.length > 0 ? BF[taperTop.length - 1] : 0;
  const FL = 0.45 * pumpDepth * 0.7853982 * pumpDiameter * pumpDiameter;

  // Shoulder forces keyed by station index (k < last; BF[last] is the bottom
  // boundary load set by GoSub5710).
  const bfByStation = new Float64Array(trajPump.length + 1);
  for (let k = 0; k < taperTop.length - 1; k++) {
    const idx = boundaryIdx[k];
    if (idx >= 0) bfByStation[idx] += BF[k];
  }

  const nSeg = trajPump.length - 1;
  const segResults = new Array(nSeg);
  // SROD Loc_Force[j] at every survey/lumped station; Loc_Force[last] = BF[last] (13813)
  const stationLoads = new Float64Array(trajPump.length);
  stationLoads[nSeg] = bfBottom;
  let dnmUp = bfBottom + FL;       // pass 1 (upstroke, FL)
  let dnmUp2 = bfBottom + 2 * FL;  // pass 2 (upstroke, 2*FL)
  let dnmDn = bfBottom;            // pass 0 (frictionless downstroke)

  for (let j = nSeg - 1; j >= 0; j--) {
    const s1 = trajPump[j];
    const s2 = trajPump[j + 1];
    const midMD = 0.5 * (s1.md + s2.md);
    const tap = getTaperAt(midMD);
    const rodLen = (tap.modulus || 30.5) < 15 ? rodLengthFiberglass : rodLengthSteel;
    const wAir = tap.weightPerFt;
    // SROD GoSub5580 (18752-18768): segment j (1-based top station) adds BF[k]
    // when j == IJ[k], before GoSub5190(j) (our 0-based segment j == boundary station index).
    const bottomDn = dnmDn;
    const bottomUp = dnmUp;
    const bottomUp2 = dnmUp2;
    const bfAdd = bfByStation[j] || 0;
    if (bfAdd !== 0) {
      dnmUp += bfAdd;
      dnmUp2 += bfAdd;
      dnmDn += bfAdd;
    }

    // Guide friction ratio (SROD FRATIO -> Loc_MUS)
    let mus = 1.0;
    let baseMu = rodFrictionCoeff;
    let guideSideLimit = maxSideMolded;
    const gCode = (tap.guideType || '').trim().toUpperCase();
    const xGuide = GRoD.findRodGuide ? GRoD.findRodGuide(tap.guideType) : null;
    const guideId = xGuide && Number.isFinite(xGuide.id) ? xGuide.id : -1;
    if (guideId === 0 || gCode === 'N' || gCode === 'NOGUIDE' || gCode === 'NONE' || gCode === 'BARE') {
      mus = 1.0;
    } else if (guideId === 2 || gCode.startsWith('W')) {
      mus = wheeledRatio;
    } else if (guideId === 1 || gCode.startsWith('M') || gCode.startsWith('G')) {
      mus = moldedRatio;
    } else if (guideId >= 3) {
      mus = moldedRatio; // named molded guide definitions
    } else {
      mus = otherRatio;
    }
    if (xGuide && xGuide.maxSideLb) guideSideLimit = xGuide.maxSideLb;
    if (useCatalogGuideMu && xGuide && guideId >= 3 && xGuide.mu) baseMu = xGuide.mu;
    if (isPolyLined && reducePolyFric) baseMu *= 0.5;

    const muEff = baseMu * mus;

    // Pass 0 (SAMMY=3, POM=-1, no friction): static axial profile
    const dnStep = goSub5190(s1, s2, wAir, 0, -1, dnmDn);
    // Pass 1 (upstroke at FL) and pass 2 (upstroke at 2*FL)
    const upStep = goSub5190(s1, s2, wAir, muEff, 1, dnmUp);
    const upStep2 = goSub5190(s1, s2, wAir, muEff, 1, dnmUp2);

    const sideCoefRaw1 = upStep.normPerFt;
    const sideCoefRaw2 = upStep2.normPerFt;
    const t1 = upStep.unm;
    const t2 = upStep2.unm;
    const dtT = t2 - t1;
    const sideCoef2 = dtT !== 0 ? (sideCoefRaw2 - sideCoefRaw1) / dtT : 0;
    const sideCoef1 = sideCoefRaw1 - sideCoef2 * t1;

    const sideLoadUpPerFt = Math.abs(sideCoef1 + sideCoef2 * t1);
    const sideLoadDnPerFt = Math.abs(sideCoef1 + sideCoef2 * dnStep.unm);
    const maxSidePerFt = Math.max(sideLoadUpPerFt, sideLoadDnPerFt);
    const maxSidePerRod = maxSidePerFt * rodLen;

    // Guide recommendation (matching GetRodGuideRequired & GSRoD GetGuideAndNum, max 10-12 per rod)
    let recType = 'Bare Rod';
    let guidesPerRod = 0;
    let recMuMult = 1.0;
    if (maxSidePerRod > maxSideBase) {
      const nMolded = Math.floor(maxSidePerRod / Math.max(1, guideSideLimit) + 0.5)
        + ((maxSidePerRod / Math.max(1, guideSideLimit)) > Math.floor(maxSidePerRod / Math.max(1, guideSideLimit) + 0.5) ? 1 : 0);
      if (nMolded <= 6) {
        recType = xGuide && guideId >= 4 ? xGuide.name : 'Molded Guide';
        guidesPerRod = Math.max(1, nMolded);
        recMuMult = moldedRatio;
      } else {
        recType = 'Wheeled Guide';
        guidesPerRod = Math.max(1, Math.min(10, Math.ceil(maxSidePerRod / Math.max(1, maxSideWheeled))));
        recMuMult = wheeledRatio;
      }
    }

    // Hydrostatic pressure & Lubinski effective axial buckling force:
    // dnStep.unm is true axial force (F_true), so F_eff = F_true + P_hydro * A.
    const tvdMid = 0.5 * (s1.tvd + s2.tvd);
    const pHydro = tvdMid * fluidGradient + tubingPressure;
    const area = 0.7853982 * tap.diameter * tap.diameter;
    const effAxialMin = dnStep.unm + pHydro * area;
    const bucklingForce = effAxialMin < -1 ? Math.abs(effAxialMin) : 0;

    const dragLbPerFt = muEff * maxSidePerFt;
    stationLoads[j] = dnStep.unm;

    segResults[j] = {
      mdTop: s1.md,
      mdBottom: s2.md,
      mdMid: midMD,
      tvd: tvdMid,
      inc: s2.inc,
      dls: s2.dls,
      taperDiam: tap.diameter,
      rodLen,
      axialMax: upStep.unm,
      axialMin: dnStep.unm,        // static pass-0 load at mdTop (Loc_Force[j])
      axialBottom: bottomDn,       // static pass-0 load at mdBottom (Loc_Force[j+1])
      axialMaxUpBottom: bottomUp,
      axialMax2Bottom: bottomUp2,
      effAxialMin,
      bucklingForce,
      sideCoef1,
      sideCoef2,
      sideLoadUpPerFt,
      sideLoadDnPerFt,
      sideLoadMaxPerFt: maxSidePerFt,
      maxSidePerRod,
      dragLbPerFt,
      muEff,
      recType,
      guidesPerRod,
      segmentRods: (s2.md - s1.md) / rodLen,
    };

    dnmUp = upStep.unm;
    dnmUp2 = upStep2.unm;
    dnmDn = dnStep.unm;
  }

  // High side at the bottom station = BF[last] (SROD 13813)
  const axialAtBottom = bfBottom;
  const axialAtTop = stationLoads[0];

  let maxDLS = 0, maxInc = 0, maxSidePerRod = 0, maxDragLb = 0, moldedCount = 0, wheeledCount = 0, minEffAxial = Infinity, buckledFootage = 0;
  for (const seg of segResults) {
    maxDLS = Math.max(maxDLS, seg.dls);
    maxInc = Math.max(maxInc, seg.inc);
    maxSidePerRod = Math.max(maxSidePerRod, seg.maxSidePerRod);
    maxDragLb += seg.dragLbPerFt * (seg.mdBottom - seg.mdTop);
    minEffAxial = Math.min(minEffAxial, seg.effAxialMin);
    if (seg.bucklingForce > 0) buckledFootage += (seg.mdBottom - seg.mdTop);
    if (seg.recType === 'Molded Guide') moldedCount += Math.round(seg.segmentRods * seg.guidesPerRod);
    if (seg.recType === 'Wheeled Guide') wheeledCount += Math.round(seg.segmentRods * seg.guidesPerRod);
  }

  return {
    isDeviated: resolveDeviated(maxInc, maxDLS),
    trajectory: trajPump,
    stations: segResults,
    stationLoads,
    axialAtTop,
    axialAtBottom,
    summary: {
      maxDLS,
      maxInc,
      maxSideLoadPerRod: maxSidePerRod,
      maxDragLb,
      moldedCount,
      wheeledCount,
      totalGuideWeightLb: (moldedCount + wheeledCount) * guideWeightLb,
      minEffectiveAxial: minEffAxial === Infinity ? 0 : minEffAxial,
      buckledFootage,
    },
  };
}

  Object.assign(GRoD, { parseSurveyText, generateBuildAndHoldSurvey, calculateWellDeviationForSurvey, getTVDAtMD, goSub5190, analyzeDeviationAndGuides });
})(window.GRoD = window.GRoD || {});
