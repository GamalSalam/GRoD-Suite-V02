(function (GRoD) {
  "use strict";
  /**
   * Theta GSRoD Expert System ("Guru") Scoring, Letter Grading & Engineering Verification Guardrails
   * Extracted directly from Theta.Shared.VB.XR.Scoring.* & RSWINV3.RUNCALC / RSWINV3.Verify.
   */

  function getScoreGrade(frac) {
    if (frac >= 0.95) return 'A+';
    if (frac >= 0.92) return 'A';
    if (frac >= 0.90) return 'A-';
    if (frac >= 0.85) return 'B+';
    if (frac >= 0.80) return 'B';
    if (frac >= 0.75) return 'B-';
    if (frac >= 0.65) return 'C';
    if (frac >= 0.60) return 'D';
    return 'F';
  }

  function scoreGearboxLoading(gbLoadFrac, unitType = 1) {
    if (unitType === 6) return { score: 100, warn: false, summary: 'Hydraulic / linear unit — no mechanical gearbox reducer.' };
    if (gbLoadFrac < 0.50) return { score: 60, warn: true, summary: `Gearbox underloaded (${(gbLoadFrac * 100).toFixed(0)}%); consider a smaller pumping unit.` };
    if (gbLoadFrac < 0.60) return { score: 70, warn: true, summary: `Gearbox lightly loaded (${(gbLoadFrac * 100).toFixed(0)}%); smaller reducer may save capex.` };
    if (gbLoadFrac < 0.70) return { score: 85, warn: true, summary: `Gearbox moderately loaded (${(gbLoadFrac * 100).toFixed(0)}%; optimal band 70–95%).` };
    if (gbLoadFrac < 0.75) return { score: 98, warn: false, summary: 'No recommendations necessary (optimal 70–95% band).' };
    if (gbLoadFrac < 0.80) return { score: 99, warn: false, summary: 'No recommendations necessary (optimal 70–95% band).' };
    if (gbLoadFrac < 0.85) return { score: 100, warn: false, summary: 'Optimal gearbox utilization (80–85%).' };
    if (gbLoadFrac < 0.90) return { score: 99, warn: false, summary: 'No recommendations necessary (optimal 70–95% band).' };
    if (gbLoadFrac <= 0.95) return { score: 97, warn: false, summary: 'No recommendations necessary (optimal 70–95% band).' };
    if (gbLoadFrac <= 1.00) return { score: 75, warn: true, summary: `Gearbox near capacity (${(gbLoadFrac * 100).toFixed(0)}%); optimize CBal or slow SPM.` };
    if (gbLoadFrac <= 1.10) return { score: 35, warn: true, summary: `Gearbox overloaded (${(gbLoadFrac * 100).toFixed(0)}%); reduce stroke/SPM or upsize unit.` };
    if (gbLoadFrac <= 1.20) return { score: 20, warn: true, summary: `Severe gearbox overload (${(gbLoadFrac * 100).toFixed(0)}%).` };
    if (gbLoadFrac <= 1.35) return { score: 10, warn: true, summary: `Critical gearbox overload (${(gbLoadFrac * 100).toFixed(0)}%).` };
    return { score: 0, warn: true, summary: `Gearbox exceeds safe limit (${(gbLoadFrac * 100).toFixed(0)}%).` };
  }

  function scoreStructureLoading(structFrac) {
    if (structFrac < 0.50) return { score: 60, warn: true, summary: `Structure lightly loaded (${(structFrac * 100).toFixed(0)}%).` };
    if (structFrac < 0.60) return { score: 70, warn: true, summary: `Structure underutilized (${(structFrac * 100).toFixed(0)}%).` };
    if (structFrac < 0.70) return { score: 90, warn: true, summary: `Structure loading (${(structFrac * 100).toFixed(0)}%) slightly below 70–95% target.` };
    if (structFrac <= 0.95) return { score: 100, warn: false, summary: 'No recommendations necessary (70–95% structural loading).' };
    if (structFrac <= 0.98) return { score: 98, warn: true, summary: `Structure near rating (${(structFrac * 100).toFixed(0)}%).` };
    if (structFrac <= 1.00) return { score: 80, warn: true, summary: `Structure at limit (${(structFrac * 100).toFixed(0)}%).` };
    if (structFrac <= 1.05) return { score: 50, warn: true, summary: `Structure overloaded (${(structFrac * 100).toFixed(0)}%).` };
    if (structFrac <= 1.10) return { score: 30, warn: true, summary: `High structural overload (${(structFrac * 100).toFixed(0)}%).` };
    if (structFrac <= 1.20) return { score: 10, warn: true, summary: `Severe structural overload (${(structFrac * 100).toFixed(0)}%).` };
    return { score: 0, warn: true, summary: `Structure exceeds safe limit (${(structFrac * 100).toFixed(0)}%).` };
  }

  function scoreMaximumRodLoading(rodFrac) {
    if (rodFrac < 0.40) return { score: 50, warn: true, summary: `Rod string heavily oversized (${(rodFrac * 100).toFixed(0)}%).` };
    if (rodFrac < 0.50) return { score: 60, warn: true, summary: `Rod string underloaded (${(rodFrac * 100).toFixed(0)}%).` };
    if (rodFrac < 0.60) return { score: 75, warn: true, summary: `Rod loading (${(rodFrac * 100).toFixed(0)}%) below 70% target.` };
    if (rodFrac < 0.70) return { score: 90, warn: true, summary: `Rod loading (${(rodFrac * 100).toFixed(0)}%) slightly conservative.` };
    if (rodFrac < 0.75) return { score: 98, warn: false, summary: 'No recommendations necessary (70–95% rod fatigue).' };
    if (rodFrac < 0.85) return { score: 100, warn: false, summary: 'Optimal rod string fatigue loading (75–85%).' };
    if (rodFrac < 0.90) return { score: 98, warn: false, summary: 'No recommendations necessary (70–95% rod fatigue).' };
    if (rodFrac < 0.95) return { score: 97, warn: false, summary: 'No recommendations necessary (70–95% rod fatigue).' };
    if (rodFrac < 1.00) return { score: 45, warn: true, summary: `Rod loading approaching 100% (${(rodFrac * 100).toFixed(0)}%); upgrade grade or taper.` };
    if (rodFrac < 1.10) return { score: 25, warn: true, summary: `Rod fatigue overloaded (${(rodFrac * 100).toFixed(0)}%).` };
    if (rodFrac < 1.20) return { score: 5, warn: true, summary: `Severe rod fatigue overload (${(rodFrac * 100).toFixed(0)}%).` };
    return { score: 0, warn: true, summary: `Rod fatigue exceeds 120% (${(rodFrac * 100).toFixed(0)}%).` };
  }

  function scoreBottomMinStress(stressPsi, isFG = false, pumpDepth = 5000) {
    if (!isFG && pumpDepth < 1000) {
      return { score: 100, warn: false, summary: 'Shallow well (<1,000 ft) — bottom stress exempted.' };
    }
    if (isFG) {
      if (stressPsi > 1000) return { score: 100, warn: false, summary: `Fiberglass bottom min stress ${stressPsi.toFixed(0)} psi (>1,000 psi target).` };
      if (stressPsi > 700) return { score: 80, warn: true, summary: `FG bottom min stress ${stressPsi.toFixed(0)} psi (add steel/sinker bar to exceed 1,000 psi).` };
      if (stressPsi > 400) return { score: 60, warn: true, summary: `Low FG bottom min stress (${stressPsi.toFixed(0)} psi); add sinker bar weight.` };
      if (stressPsi > 50) return { score: 30, warn: true, summary: `Critically low FG bottom stress (${stressPsi.toFixed(0)} psi); risk of FG compression.` };
      return { score: 0, warn: true, summary: `Fiberglass in compression (${stressPsi.toFixed(0)} psi); add steel bottom/sinker bars.` };
    }
    if (stressPsi > 300 && stressPsi <= 650) return { score: 100, warn: false, summary: `Optimal bottom min stress (${stressPsi.toFixed(0)} psi in 300–650 psi sweet spot).` };
    if ((stressPsi > 200 && stressPsi <= 300) || (stressPsi > 650 && stressPsi <= 800)) return { score: 95, warn: false, summary: `Good bottom min stress (${stressPsi.toFixed(0)} psi).` };
    if ((stressPsi > 100 && stressPsi <= 200) || (stressPsi > 800 && stressPsi <= 1200)) return { score: 90, warn: true, summary: `Acceptable bottom min stress (${stressPsi.toFixed(0)} psi).` };
    if ((stressPsi > 50 && stressPsi <= 100) || (stressPsi > 1200 && stressPsi <= 2000)) return { score: 80, warn: true, summary: `Bottom min stress ${stressPsi.toFixed(0)} psi (target 300–650 psi).` };
    if (stressPsi > 25 && stressPsi <= 50) return { score: 70, warn: true, summary: `Low bottom tension (${stressPsi.toFixed(0)} psi); consider sinker bars.` };
    if ((stressPsi > 0 && stressPsi <= 25) || (stressPsi > 2000 && stressPsi <= 3000)) return { score: 60, warn: true, summary: `Bottom stress ${stressPsi.toFixed(0)} psi outside ideal band.` };
    if ((stressPsi > -300 && stressPsi <= 0) || stressPsi > 3000) return { score: 50, warn: true, summary: stressPsi <= 0 ? `Slight bottom compression (${stressPsi.toFixed(0)} psi); add sinker bars.` : `Excessive bottom tension (${stressPsi.toFixed(0)} psi); reduce sinker length.` };
    return { score: 30, warn: true, summary: `Severe bottom compression (${stressPsi.toFixed(0)} psi); add sinker bars.` };
  }

  function scoreSystemEfficiency(sysEffFrac) {
    const pct = sysEffFrac * 100;
    if (sysEffFrac >= 0.50) return { score: 100, warn: false, summary: `Excellent overall system efficiency (${pct.toFixed(1)}%).` };
    if (sysEffFrac >= 0.45) return { score: 100, warn: false, summary: `Very good system efficiency (${pct.toFixed(1)}%).` };
    if (sysEffFrac >= 0.42) return { score: 95, warn: false, summary: `Good system efficiency (${pct.toFixed(1)}%).` };
    if (sysEffFrac >= 0.40) return { score: 90, warn: true, summary: `Solid system efficiency (${pct.toFixed(1)}%).` };
    if (sysEffFrac >= 0.35) return { score: 80, warn: true, summary: `Moderate system efficiency (${pct.toFixed(1)}%); check fillage, friction & CBal.` };
    if (sysEffFrac >= 0.30) return { score: 65, warn: true, summary: `Low system efficiency (${pct.toFixed(1)}%); check pump fillage, motor size & tubing anchor.` };
    if (sysEffFrac >= 0.25) return { score: 50, warn: true, summary: `Poor system efficiency (${pct.toFixed(1)}%).` };
    return { score: 20, warn: true, summary: `Very low system efficiency (${pct.toFixed(1)}%); check for severe pound, slip, or drag.` };
  }

  function scoreMinPRL(mprlLb) {
    if (mprlLb >= 200) return { score: 100, warn: false, summary: 'No recommendations necessary (MPRL >= 200 lbf).' };
    if (mprlLb >= 100) return { score: 90, warn: true, summary: `Low MPRL (${mprlLb.toFixed(0)} lbf); monitor stuffing box & float.` };
    if (mprlLb >= 50) return { score: 80, warn: true, summary: `Very low MPRL (${mprlLb.toFixed(0)} lbf); check for rod float/stacking.` };
    if (mprlLb >= 20) return { score: 50, warn: true, summary: `Near-zero MPRL (${mprlLb.toFixed(0)} lbf); high risk of carrier bar float.` };
    if (mprlLb >= 0) return { score: 30, warn: true, summary: `Critical MPRL (${mprlLb.toFixed(0)} lbf); reduce SPM or add sinker weight.` };
    return { score: 0, warn: true, summary: `Negative MPRL (${mprlLb.toFixed(0)} lbf); severe polished rod compression.` };
  }

  /**
   * RSWINV3.RUNCALC.ExcessiveUndertravel (exact GSRoD threshold table)
   */
  function checkExcessiveUndertravel(foSkr, nOverNop) {
    if (foSkr >= 0.675 || nOverNop >= 0.98) return true;
    if (foSkr >= 0.60 && nOverNop <= 0.70) return true;
    if (foSkr >= 0.55 && nOverNop <= 0.50) return true;
    if (foSkr >= 0.50 && nOverNop <= 0.45) return true;
    if (foSkr >= 0.40 && nOverNop <= 0.375) return true;
    return false;
  }

  /**
   * RSWINV3.RUNCALC.MaxRecSPM (exact cubic polynomial + unit/material multipliers)
   */
  function calcMaxRecSPM({ unitType = 1, strokeIn = 144, hasFGorCF = false, fluidInertiaActive = false }) {
    const s = Math.max(20, Math.min(350, strokeIn || 144));
    if (unitType === 4 || unitType === 6) return 4.5; // Long stroke / Hydraulic
    let maxSpm = 39.04 - 0.347 * s + 0.00171 * s * s - 3.15e-6 * s * s * s;
    if (unitType === 5) maxSpm *= 0.75; // Strap Jack / Beam
    else if (unitType === 6) maxSpm *= 0.85;
    else maxSpm *= 0.90;
    if (hasFGorCF) maxSpm *= 1.25;
    if (fluidInertiaActive) maxSpm *= 1.10;
    return Math.max(3.0, Math.round(maxSpm * 10) / 10);
  }

  /**
   * RSWINV3.Verify.VerifyFluidVelocity (6.5 ft/s annular velocity check)
   */
  function evaluateFluidVelocity(totalLiquidBPD, runtimeHours, tubingIdIn, maxRodDiamIn) {
    const qAdj = (totalLiquidBPD || 0) * (24 / Math.max(1, runtimeHours || 24)) * 6.49836e-5; // cfs
    const pinEquiv = maxRodDiamIn <= 0.5 ? 1.0 : (maxRodDiamIn <= 0.625 ? 1.5 : (maxRodDiamIn <= 0.75 ? 1.625 : (maxRodDiamIn <= 0.875 ? 1.8125 : (maxRodDiamIn <= 1.0 ? 2.1875 : 2.375))));
    const annAreaFt2 = Math.max(1e-4, (Math.PI / 4) * (tubingIdIn * tubingIdIn - pinEquiv * pinEquiv) / 144);
    const velFtS = qAdj / annAreaFt2;
    return { velFtS, excessive: velFtS > 6.5, limitFtS: 6.5 };
  }

  /**
   * Computes complete GSRoD Expert Design Score, Grade, Sub-Scores, and Verify Guardrails
   */
  function evaluateGSRoDExpertScore(res) {
    const { effectiveCase, unit, waveResult, torqueResult, electricalResult, rodLoadingResult, apiResult, devAnalysis } = res;
    const ws = waveResult.summary;
    const es = electricalResult.summary;
    const tapers = effectiveCase.rods.tapers || [];
    const pumpDepth = effectiveCase.well.pumpDepth || 5000;

    const gbFrac = (torqueResult.gbLoading || 0);
    const structFrac = ws.pprl / Math.max(1000, unit.structureRating || 30500);
    const maxRodFrac = (rodLoadingResult.maxLoadingPct || 0) / 100;
    const sysEffFrac = (es.overallSystemEffPct || 0) / 100;

    // Bottom stress section: check taper above sinker bar if sinker bar is at bottom, else bottom taper
    let botIdx = Math.max(0, waveResult.taperLoads.length - 1);
    const lastTap = waveResult.taperLoads[botIdx];
    const lastGrade = lastTap ? GRoD.findRodGrade(lastTap.rodTypeId) : null;
    if (waveResult.taperLoads.length > 1 && (lastGrade?.isSinkerBar || (lastTap.diameter > (waveResult.taperLoads[botIdx - 1]?.diameter || 0)))) {
      botIdx -= 1;
    }
    const targetBot = waveResult.taperLoads[botIdx];
    const botGrade = targetBot ? GRoD.findRodGrade(targetBot.rodTypeId) : null;
    const botIsFG = Boolean(botGrade && (!botGrade.isSteel || botGrade.isFG));
    const botStressPsi = targetBot ? targetBot.minStressBottomPsi : 450;

    const sGb = scoreGearboxLoading(gbFrac, unit.unitType);
    const sStruct = scoreStructureLoading(structFrac);
    const sRod = scoreMaximumRodLoading(maxRodFrac);
    const sBot = scoreBottomMinStress(botStressPsi, botIsFG, pumpDepth);
    const sEff = scoreSystemEfficiency(sysEffFrac);
    const sMprl = scoreMinPRL(ws.mprl);

    const rawTotal = (sGb.score + sStruct.score + sRod.score + sBot.score + sEff.score + sMprl.score) / 600;
    const scoreComponents = [sGb, sStruct, sRod, sBot, sEff, sMprl];
    const scoreFallback = !scoreComponents.every((component) => component && Number.isFinite(component.score) && component.summary);
    const totalScoreFrac = scoreFallback ? 0.35 : rawTotal;
    const anyZero = scoreComponents.some((component) => component?.score === 0);
    const grade = getScoreGrade(totalScoreFrac);

    // GSRoD Verify checks
    const verifications = [];
    const hasFGorCF = tapers.some((t) => {
      const g = GRoD.findRodGrade(t.rodTypeId);
      return !g.isSteel || g.isFG || g.isCF;
    });
    const maxRecSpm = calcMaxRecSPM({
      unitType: unit.unitType,
      strokeIn: ws.surfaceStrokeIn,
      hasFGorCF,
      fluidInertiaActive: ws.fluidInertiaActive,
    });
    if ((effectiveCase.pump.spm || 8) > maxRecSpm) {
      verifications.push({ level: 'warn', code: 'MAX_REC_SPM', msg: `Pumping speed (${effectiveCase.pump.spm.toFixed(1)} SPM) exceeds GSRoD max recommended ${maxRecSpm.toFixed(1)} SPM for ${ws.surfaceStrokeIn.toFixed(0)}" stroke.` });
    }
    if (apiResult && checkExcessiveUndertravel(apiResult.Fo_Sk, apiResult.N_Nop)) {
      verifications.push({ level: 'warn', code: 'EXCESSIVE_UNDERTRAVEL', msg: `Excessive plunger undertravel risk (Fo/Sk = ${apiResult.Fo_Sk.toFixed(2)}, N/No' = ${apiResult.N_Nop.toFixed(2)}). Increase rod diameter, use fiberglass top, or slow SPM.` });
    }

    const tub = (GRoD.TUBING_CATALOG || []).find((t) => t.key === Number(effectiveCase.well.tubingSizeKey || 3)) || { id: 2.441, od: 2.875 };
    const maxRodDiam = tapers.reduce((m, t) => Math.max(m, t.diameter || 0), 0.875);
    const velCheck = evaluateFluidVelocity(ws.totalLiquidBPD, effectiveCase.motor.runtimeHours, tub.id, maxRodDiam);
    if (velCheck.excessive) {
      verifications.push({ level: 'warn', code: 'FLUID_VELOCITY', msg: `Annular fluid velocity (${velCheck.velFtS.toFixed(1)} ft/s) exceeds 6.5 ft/s GSRoD threshold; risk of gas-lock or tubing erosion.` });
    }

    const mprlLimit = pumpDepth < 2000 ? 50 : 100;
    if (ws.mprl < mprlLimit) {
      verifications.push({ level: 'bad', code: 'LOW_MPRL', msg: `MPRL (${ws.mprl.toFixed(0)} lbf) is below ${mprlLimit} lbf GSRoD safety floor.` });
    }

    if ((waveResult.bucklingSummary?.maxBucklingLb || 0) > 100) {
      verifications.push({ level: 'warn', code: 'LUBINSKI_BUCKLING', msg: `Lubinski triaxial compression (${waveResult.bucklingSummary.maxBucklingLb.toFixed(0)} lbf max at ${waveResult.bucklingSummary.maxBucklingMD.toFixed(0)} ft).` });
    }

    if (ws.fluidInertiaActive) {
      verifications.push({ level: 'info', code: 'FLUID_INERTIA_ON', msg: '1D Compressible Fluid Inertia coupled wave active (Depth < 4,250 ft & Plunger >= 2.0").' });
    }
    if (ws.autoDampingApplied) {
      verifications.push({ level: 'info', code: 'AUTO_DAMPING', msg: `GSRoD Auto-Damping applied (Up=${ws.effUpDamp.toFixed(3)}, Dn=${ws.effDnDamp.toFixed(3)}).` });
    }

    return {
      totalScorePct: Math.round(totalScoreFrac * 100),
      grade,
      anyCriticalZero: anyZero,
      scoreFallback,
      maxRecSpm,
      fluidVelocityFtS: velCheck.velFtS,
      categories: [
        { key: 'gearbox', label: 'Gearbox Loading', valPct: (gbFrac * 100).toFixed(1) + '%', ...sGb },
        { key: 'structure', label: 'Structure Loading', valPct: (structFrac * 100).toFixed(1) + '%', ...sStruct },
        { key: 'rodLoad', label: 'Max Rod Fatigue', valPct: (maxRodFrac * 100).toFixed(1) + '%', ...sRod },
        { key: 'botStress', label: 'Bottom Min Stress', valPct: `${botStressPsi.toFixed(0)} psi`, ...sBot },
        { key: 'sysEff', label: 'System Efficiency', valPct: (sysEffFrac * 100).toFixed(1) + '%', ...sEff },
        { key: 'mprl', label: 'Min Polished Rod Load', valPct: `${ws.mprl.toFixed(0)} lbf`, ...sMprl },
      ],
      verifications,
    };
  }

  Object.assign(GRoD, {
    getScoreGrade,
    checkExcessiveUndertravel,
    calcMaxRecSPM,
    evaluateFluidVelocity,
    evaluateGSRoDExpertScore,
  });
})(window.GRoD = window.GRoD || {});
