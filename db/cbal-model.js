/**
 * db/cbal-model.js — shared counterbalance model for GRoD and GSDyno.
 *
 * Built on db/suite-db.js (window.SuiteDB). One "slot" is one physical
 * counterweight assembly: a master weight plus an optional auxiliary weight.
 * A unit can have any number of slots (the apps use 4).
 *
 * Geometry comes straight from the CBal export:
 *   master.dcg    = CG distance from crank centre (in)
 *   master.maxMove= how far the assembly can slide toward the shaft (in)
 *   aux.dcg       = CG distance of the auxiliary weight (in)
 *
 * Moment of one slot at slide `move` (in):
 *   mArm = max(0, master.dcg - move)
 *   aArm = max(0, aux.dcg    - move)     (aux moves with its master)
 *   moment = master.weight * mArm + aux.weight * aArm      [in-lb]
 *
 * Total counterbalance moment = crank.moment + sum(slot moments).
 * "move = 0" is the outermost position (maximum arm). Negative moves are
 * allowed by the math (arm > DCG) so the apps can show how far a target is
 * outside the physical travel instead of silently clamping it. A move larger
 * than maxMove is also evaluated, but the arm is never allowed below zero.
 *
 * No UI here — just data + math so both apps calculate the same numbers.
 */
(function (root) {
  'use strict';

  const DB = root.SuiteDB;
  if (!DB) {
    if (root.console) root.console.warn('cbal-model.js: SuiteDB is not loaded (db/suite-db.js must load first).');
    return;
  }

  const NONE = Object.freeze({ mid: 0, aid: 0, id: 'None', weight: 0, dcg: 0, maxMove: 0, aux: [], isNone: true });

  const isPinned = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));

  function cbalFor(crankId) {
    return DB.cbalFor(crankId);
  }

  /** Resolve a crank by CID (number/numeric string) or CrankID label. */
  function crankInfo(ref) {
    if (ref === null || ref === undefined || ref === '') return null;
    const s = String(ref);
    if (/^\d+$/.test(s)) return DB.crankByCid(Number(s)) || DB.crank(s);
    return DB.crank(s);
  }

  /** Crank dropdown options: { value: CID, label } (CrankID labels are not unique). */
  function crankOptions() {
    return DB.crankOptions();
  }

  /** Master-weight options for one crank, including a synthetic "None". */
  function masterOptions(crankId) {
    const c = cbalFor(crankId);
    return [NONE, ...(c ? c.masters : [])];
  }

  function master(crankId, mid) {
    if (!mid) return NONE;
    const c = cbalFor(crankId);
    if (!c) return NONE;
    return c.masters.find((m) => String(m.mid) === String(mid)) || NONE;
  }

  /** Auxiliary-weight options for one crank + master, including "None". */
  function auxOptions(crankId, mid) {
    const m = master(crankId, mid);
    return [NONE, ...(m && m.aux ? m.aux : [])];
  }

  function aux(crankId, mid, aid) {
    if (!aid) return NONE;
    const m = master(crankId, mid);
    return findAux(m, aid);
  }

  function findMaster(masters, mid) {
    if (!mid) return NONE;
    return (masters || []).find((m) => String(m.mid) === String(mid)) || NONE;
  }

  function findAux(m, aid) {
    if (!aid || !m || !m.aux) return NONE;
    return m.aux.find((a) => String(a.aid) === String(aid)) || NONE;
  }

  /** Moment of one slot at a given slide distance. */
  function slotMoment(m, a, move) {
    // Keep the raw slide distance. A negative value means the weight would sit
    // outside the outermost position (arm > DCG); the apps display that value
    // instead of clamping it so the user can judge whether it is acceptable.
    const mv = Number.isFinite(Number(move)) ? Number(move) : 0;
    const mArm = m && m.weight > 0 ? Math.max(0, m.dcg - mv) : 0;
    const aArm = a && a.weight > 0 ? Math.max(0, a.dcg - mv) : 0;
    return {
      move: mv,
      masterArm: mArm,
      auxArm: aArm,
      moment: (m ? m.weight || 0 : 0) * mArm + (a ? a.weight || 0 : 0) * aArm
    };
  }

  function normalizeSlot(s) {
    return {
      masterId: s && s.masterId != null ? s.masterId : (s && s.mid != null ? s.mid : 0),
      auxId: s && s.auxId != null ? s.auxId : (s && s.aid != null ? s.aid : 0),
      move: s && isPinned(s.move) ? Number(s.move) : null
    };
  }

  /**
   * Evaluate a set of slots against a list of master weights.
   * @param {Array} masters   master objects with { mid, weight, dcg, maxMove, aux[] }
   * @param {Array<{masterId,auxId,move}>} slots  move=null means "not fixed"
   * @param {number} crankMoment  bare crank moment (in-lb)
   * @returns {{crankEffect, rows, existingM, maxM, minM}}
   */
  function evaluateMasters(masters, slots, crankMoment) {
    const crankEffect = Number(crankMoment) || 0;
    const list = (slots || []).map(normalizeSlot);

    let sum = 0;
    let sumAtZero = 0;
    let sumAtMax = 0;
    const rows = list.map((s) => {
      const m = findMaster(masters, s.masterId);
      const a = findAux(m, s.auxId);
      const atZero = slotMoment(m, a, 0);
      const atMax = slotMoment(m, a, m.maxMove || 0);
      const used = slotMoment(m, a, s.move == null ? 0 : s.move);
      sum += used.moment;
      sumAtZero += atZero.moment;
      sumAtMax += atMax.moment;
      return {
        masterId: m.mid,
        auxId: a.aid,
        master: m,
        aux: a,
        maxMove: m.maxMove || 0,
        move: used.move,
        pinned: s.move != null,
        masterArm: used.masterArm,
        auxArm: used.auxArm,
        moment: used.moment,
        momentAtZero: atZero.moment,
        momentAtMax: atMax.moment
      };
    });

    return {
      crankEffect,
      rows,
      existingM: crankEffect + sum,
      maxM: crankEffect + sumAtZero,
      minM: crankEffect + sumAtMax
    };
  }

  /**
   * Evaluate a set of slots for a crank (by CID or CrankID label).
   * @returns {{crank, crankEffect, rows, existingM, maxM, minM}}
   */
  function evaluate(crankId, slots) {
    const crank = crankInfo(crankId) || { id: crankId, moment: 0 };
    const cbal = cbalFor(crankId);
    const res = evaluateMasters(cbal ? cbal.masters : [], slots, crank.moment);
    return { crank, ...res };
  }

  /**
   * Solve slide distances for a list of master weights.
   * Pinned slots keep their move; free slots share one fraction of their
   * available travel (proportional to each slot's own maxMove).
   */
  function solveMasters(masters, slots, crankMoment, targetM) {
    const ev = evaluateMasters(masters, slots, crankMoment);
    const target = Math.abs(Number(targetM) || 0);

    let pinnedMoment = 0;
    let freeBase = 0;
    let freeEnd = 0;
    const parts = ev.rows.map((r) => {
      if (r.pinned) {
        pinnedMoment += r.moment;
        return { ...r, move: r.move };
      }
      freeBase += r.momentAtZero;
      freeEnd += r.momentAtMax;
      return { ...r, move: 0 };
    });

    const available = Math.max(0, freeBase - freeEnd);
    // Do not clamp `needed` or `fraction`: a target above the outermost moment
    // gives a negative move (weight outside the end of the crank), and a target
    // below the full-inward moment gives a move larger than maxMove. Both are
    // returned so the UI can show the number and warn, rather than refusing.
    const needed = (ev.crankEffect + pinnedMoment + freeBase) - target;
    const fraction = available > 1e-9 ? needed / available : 0;

    let total = ev.crankEffect;
    let minTotal = ev.crankEffect;
    let maxTotal = ev.crankEffect;
    const rows = parts.map((r) => {
      if (r.pinned) {
        total += r.moment;
        minTotal += r.moment;
        maxTotal += r.moment;
        return r;
      }
      const mv = fraction * (r.maxMove || 0);
      const used = slotMoment(r.master, r.aux, mv);
      total += used.moment;
      minTotal += r.momentAtMax;
      maxTotal += r.momentAtZero;
      return {
        ...r,
        move: used.move,
        masterArm: used.masterArm,
        auxArm: used.auxArm,
        moment: used.moment
      };
    });

    const tol = 0.5; // in-lb
    const outOfRange = rows.some((r) => r.move < -1e-9 ||
      (r.maxMove > 0 ? r.move > r.maxMove + 1e-9 : r.move > 1e-9));
    const negative = rows.some((r) => r.move < -1e-9);
    return {
      feasible: Math.abs(total - target) <= tol,
      fraction,
      rows,
      existingM: total,
      minM: minTotal,
      maxM: maxTotal,
      crankEffect: ev.crankEffect,
      targetM: target,
      outOfRange,
      negative
    };
  }

  /**
   * Solve the slide distances so the total moment equals targetM.
   * @param {string|number} crankId
   * @param {Array<{masterId,auxId,move}>} slots
   * @param {number} targetM  target total moment (in-lb)
   * @returns {{feasible, fraction, rows, existingM, minM, maxM, targetM}}
   */
  function solve(crankId, slots, targetM) {
    const crank = crankInfo(crankId) || { id: crankId, moment: 0 };
    const cbal = cbalFor(crankId);
    return { crank, ...solveMasters(cbal ? cbal.masters : [], slots, crank.moment, targetM) };
  }

  root.SuiteCBal = {
    NONE,
    cbalFor,
    crankInfo,
    crankOptions,
    masterOptions,
    master,
    auxOptions,
    aux,
    findMaster,
    findAux,
    slotMoment,
    evaluateMasters,
    evaluate,
    solveMasters,
    solve
  };
})(typeof window !== 'undefined' ? window : globalThis);
