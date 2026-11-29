'use strict';
// A simple critical path scheduler: reschedules a programme from a data date, using its logic,
// durations, constraints and working calendars, in the same way as P6 or MS Project.
// Time is measured in days since 1970 (fractions are the time of day). Each calendar works a window
// of `hoursPerDay` from `startHour` on its working days; durations are counted in those working days.

const dayNum = iso => Math.round(Date.parse(iso + 'T00:00:00Z') / 864e5);
const isoOf = n => new Date(Math.floor(n + 1e-9) * 864e5).toISOString().slice(0, 10);
const FIVE_DAY = [false, true, true, true, true, true, false];
const EPS = 1e-6;

function makeCalendar(c) {
  const wd = c?.workDays?.length === 7 && c.workDays.some(Boolean) ? c.workDays : FIVE_DAY;
  const hol = new Set((c?.holidays || []).map(dayNum));
  const wex = new Set((c?.workingExceptions || []).map(dayNum));
  const span = Math.min(24, Math.max(1, c?.hoursPerDay || 8)) / 24;
  const a = span >= 1 - EPS ? 0 : Math.min(c?.startHour ?? 8, 24 * (1 - span)) / 24;
  const memo = new Map();
  const isWork = n => {
    let v = memo.get(n);
    if (v === undefined) { v = wex.has(n) || (!hol.has(n) && wd[((n % 7) + 11) % 7]); memo.set(n, v); }
    return v;
  };
  const nextWork = n => { while (!isWork(n)) n++; return n; };
  const prevWork = n => { while (!isWork(n)) n--; return n; };
  const dayStart = n => n + a, dayEnd = n => n + a + span;
  // The time at or after t when work can happen.
  const snapStart = t => {
    const n = Math.floor(t + EPS);
    if (isWork(n) && t < dayEnd(n) - EPS) return Math.max(t, dayStart(n));
    return dayStart(nextWork(n + 1));
  };
  // The time at or before t when work last happened (t itself if it is within working time).
  const snapEnd = t => {
    const n = Math.floor(t - EPS);
    if (isWork(n) && t > dayStart(n) + EPS) return Math.min(t, dayEnd(n));
    const m = Math.floor(t + EPS);
    if (m !== n && isWork(m) && Math.abs(t - dayStart(m)) < EPS) return t;
    return dayEnd(prevWork(n - (t <= dayStart(n) + EPS ? 1 : 0)));
  };
  // Finish time of d working days starting at t.
  const add = (t, d) => {
    const s = snapStart(t);
    if (d <= EPS) return s;
    const n = Math.floor(s + EPS);
    let left = d - (dayEnd(n) - s) / span;
    if (left <= EPS) return s + d * span;
    for (let m = n + 1; ; m++) if (isWork(m)) { if (left <= 1 + EPS) return dayStart(m) + left * span; left -= 1; }
  };
  // Start time from which d working days end at t.
  const sub = (t, d) => {
    const e = snapEnd(t);
    if (d <= EPS) return e;
    const n = Math.floor(e - EPS);
    let left = d - (e - dayStart(n)) / span;
    if (left <= EPS) return e - d * span;
    for (let m = n - 1; ; m--) if (isWork(m)) { if (left <= 1 + EPS) return dayEnd(m) - left * span; left -= 1; }
  };
  const lag = (t, d) => (d > EPS ? add(t, d) : d < -EPS ? sub(t, -d) : t);
  // Within working time (including its very start and end)?
  const inWork = t => { const n = Math.floor(t + EPS); const m = Math.floor(t - EPS); return (isWork(n) && t >= dayStart(n) - EPS && t <= dayEnd(n) + EPS) || (isWork(m) && t >= dayStart(m) - EPS && t <= dayEnd(m) + EPS); };
  // Working days between two times.
  const between = (t1, t2) => {
    if (t2 < t1 - EPS) return -between(t2, t1);
    let k = 0;
    for (let n = Math.floor(t1); n <= Math.floor(t2); n++) if (isWork(n)) k += Math.max(0, Math.min(t2, dayEnd(n)) - Math.max(t1, dayStart(n)));
    return Math.round(k / span * 10) / 10;
  };
  return { isWork, inWork, snapStart, snapEnd, add, sub, lag, between, dayStart, dayEnd };
}

const isMilestone = a => /milestone/.test(a.type) || (!a.durationDays && a.type === 'task');
const isStartMs = a => a.type === 'milestone_start' || (!a.durationDays && a.type === 'task');
const isAlap = a => /late as possible/i.test(a.constraint?.type || '');

/**
 * Reschedule `prog` from `dataDate`. Activities keep their actual dates; remaining work starts no earlier than the
 * data date and follows the logic ("retained logic"). `remaining[key]` sets the remaining working days of an
 * activity. Returns a new programme with start, finish, total float and critical flags recalculated.
 */
function reschedule(prog, dataDate, remaining = {}, opts = {}) {
  const cals = {}, byName = {};
  for (const c of prog.calendars || []) { const m = makeCalendar(c); if (c.id != null) cals[c.id] = m; if (!byName[c.name]) byName[c.name] = m; }
  const dflt = Object.values(byName)[0] || makeCalendar(null);
  const calOf = a => (a.calendarId != null && cals[a.calendarId]) || byName[a.calendar] || dflt;
  const acts = prog.activities.map(a => ({ ...a }));
  const by = Object.fromEntries(acts.map(a => [a.key, a]));
  const scheduled = a => a.type !== 'loe' && a.type !== 'wbs_summary';
  const rels = (prog.relationships || []).filter(r => by[r.pred] && by[r.succ] && r.pred !== r.succ && scheduled(by[r.pred]) && scheduled(by[r.succ]));
  const preds = {}, succs = {};
  for (const r of rels) { (preds[r.succ] = preds[r.succ] || []).push(r); (succs[r.pred] = succs[r.pred] || []).push(r); }
  const DD = dayNum(dataDate) + (opts.dataDateHour ?? (dataDate === prog.dataDate ? prog.dataDateHour : null) ?? 8) / 24;
  const ES = {}, EF = {}, DUR = {}, EFLOGIC = {};

  const indeg = Object.fromEntries(acts.map(a => [a.key, 0]));
  for (const r of rels) indeg[r.succ]++;
  const order = [], q = acts.filter(a => !indeg[a.key]).map(a => a.key), seen = new Set();
  while (q.length) { const k = q.shift(); order.push(k); seen.add(k); for (const r of succs[k] || []) if (--indeg[r.succ] === 0) q.push(r.succ); }
  for (const a of acts) if (!seen.has(a.key)) order.push(a.key);

  // Forward pass.
  for (const k of order) {
    const a = by[k];
    if (!scheduled(a)) continue;
    const cal = calOf(a), ms = isMilestone(a);
    if (a.status === 'complete' && (a.actualFinish || a.actualStart)) {
      const s = cal.dayStart(dayNum(a.actualStart || a.actualFinish)), f = cal.dayEnd(dayNum(a.actualFinish || a.actualStart));
      ES[k] = ms ? (isStartMs(a) ? s : f) : s; EF[k] = ms ? ES[k] : f; DUR[k] = 0; continue;
    }
    let es = DD, efMin = -Infinity;
    for (const r of preds[k] || []) {
      if (ES[r.pred] == null) continue;
      const pc = calOf(by[r.pred]), lg = r.lagDays || 0;
      if (r.type === 'FS') es = Math.max(es, pc.lag(EF[r.pred], lg));
      else if (r.type === 'SS') es = Math.max(es, pc.lag(ES[r.pred], lg));
      else if (r.type === 'FF') efMin = Math.max(efMin, pc.lag(EF[r.pred], lg));
      else if (r.type === 'SF') efMin = Math.max(efMin, pc.lag(ES[r.pred], lg));
    }
    // "Must"/"mandatory" constraints fix the date (P6 sets early and late dates to it); the others set a minimum.
    let fixS = null, fixF = null;
    for (const c of [a.constraint, a.constraint2]) {
      if (!c?.date) continue;
      const day = dayNum(c.date);
      const at = h => (c.hour != null ? day + c.hour / 24 : h(day));
      if (/must start|mandatory start/i.test(c.type)) fixS = at(cal.dayStart);
      else if (/must finish|mandatory finish/i.test(c.type)) fixF = at(cal.dayEnd);
      else if (/start (on or after|no earlier)/i.test(c.type)) es = Math.max(es, at(cal.dayStart));
      else if (/finish (on or after|no earlier)/i.test(c.type)) efMin = Math.max(efMin, at(cal.dayEnd));
    }
    if ((fixS != null || fixF != null) && a.status === 'not_started') {
      const d = ms ? 0 : Math.max(0.01, remaining[k] ?? a.remainingDays ?? a.durationDays ?? 0);
      // Where the logic would finish it, for the predecessors' late dates.
      EFLOGIC[k] = Math.max(d ? cal.add(cal.snapStart(es), d) : es, efMin);
      if (fixF != null) { EF[k] = fixF; ES[k] = d ? cal.sub(fixF, d) : fixF; } else { ES[k] = fixS; EF[k] = d ? cal.add(fixS, d) : fixS; }
      DUR[k] = d; continue;
    }
    if (a.status === 'in_progress' && a.actualStart) {
      // Started: keep the actual start; the remaining work follows the data date and the logic.
      const rem = Math.max(0, remaining[k] ?? a.remainingDays ?? a.durationDays ?? 0);
      let ef = cal.add(Math.max(DD, es), rem);
      if (efMin > ef) ef = cal.snapEnd(efMin);
      ES[k] = cal.dayStart(dayNum(a.actualStart)); EF[k] = Math.max(ef, ES[k]); DUR[k] = rem; continue;
    }
    if (ms) {
      // Start milestones sit at the next working time; finish milestones when the driving work ends.
      // A finish milestone stays at the time its work ends; anything in non-working time moves forward.
      const t = Math.max(es, efMin);
      ES[k] = EF[k] = isStartMs(a) || !cal.inWork(t) ? cal.snapStart(t) : t;
      DUR[k] = 0; continue;
    }
    // P6 schedules on the remaining duration, which the planner may have changed from the original.
    const d = Math.max(0.01, remaining[k] ?? a.remainingDays ?? a.durationDays ?? 0);
    let s = cal.snapStart(es), f = cal.add(s, d);
    if (efMin > f + EPS) { f = cal.snapEnd(efMin); s = cal.sub(f, d); }
    ES[k] = s; EF[k] = f; DUR[k] = d;
  }

  // "As late as possible" work moves as late as it can without delaying its successors (its free float).
  for (const k of [...order].reverse()) {
    const a = by[k];
    if (!isAlap(a) || a.status !== 'not_started' || ES[k] == null || !succs[k]?.length) continue;
    const cal = calOf(a), d = DUR[k] || 0;
    let lf = Infinity;
    for (const r of succs[k]) {
      if (ES[r.succ] == null) continue;
      const lg = -(r.lagDays || 0);
      if (r.type === 'FS') lf = Math.min(lf, cal.lag(ES[r.succ], lg));
      else if (r.type === 'FF') lf = Math.min(lf, cal.lag(EF[r.succ], lg));
      else if (r.type === 'SS') lf = Math.min(lf, cal.add(cal.lag(ES[r.succ], lg), d));
      else if (r.type === 'SF') lf = Math.min(lf, cal.add(cal.lag(EF[r.succ], lg), d));
    }
    if (Number.isFinite(lf) && lf > EF[k] + EPS) { EF[k] = cal.snapEnd(lf); ES[k] = d > 0 ? cal.sub(EF[k], d) : EF[k]; }
  }

  // Backward pass for total float. Open ends finish at the latest early finish.
  const end = Math.max(...Object.values(EF).filter(Number.isFinite));
  const LF = {}, LS = {}, LFP = {}, LSP = {}; // LFP/LSP: the late dates passed on to predecessors
  for (const k of [...order].reverse()) {
    const a = by[k];
    if (ES[k] == null || !scheduled(a)) continue;
    const cal = calOf(a), d = DUR[k] || 0;
    let lf = end;
    for (const r of succs[k] || []) {
      if (LSP[r.succ] == null) continue;
      const lg = -(r.lagDays || 0);
      if (r.type === 'FS') lf = Math.min(lf, cal.lag(LSP[r.succ], lg));
      else if (r.type === 'FF') lf = Math.min(lf, cal.lag(LFP[r.succ], lg));
      else if (r.type === 'SS') lf = Math.min(lf, cal.add(cal.lag(LSP[r.succ], lg), d));
      else if (r.type === 'SF') lf = Math.min(lf, cal.add(cal.lag(LFP[r.succ], lg), d));
    }
    // Deadlines limit the late dates. "Mandatory" dates pass on to the predecessors; "must" dates only set the
    // activity's own float (as P6 does).
    let own = lf;
    for (const c of [a.constraint, a.constraint2]) {
      if (!c?.date) continue;
      const day = dayNum(c.date), at = h => (c.hour != null ? day + c.hour / 24 : h(day));
      if (/mandatory finish/i.test(c.type) && a.status === 'not_started') lf = own = at(cal.dayEnd);
      else if (/mandatory start/i.test(c.type) && a.status === 'not_started') lf = own = cal.add(at(cal.dayStart), d);
      else if (/must (finish|start)/i.test(c.type) && a.status === 'not_started') {
        own = /finish/i.test(c.type) ? at(cal.dayEnd) : cal.add(at(cal.dayStart), d);
        lf = Math.min(lf, Math.max(own, EFLOGIC[k] ?? own));
      }
      else if (/finish (on or before|no later)/i.test(c.type)) lf = own = Math.min(lf, at(cal.dayEnd));
      else if (/start (on or before|no later)/i.test(c.type)) lf = own = Math.min(lf, cal.add(at(cal.dayStart), d));
    }
    LF[k] = own; LS[k] = d > 0 ? cal.sub(own, d) : own;
    LFP[k] = lf; LSP[k] = d > 0 ? cal.sub(lf, d) : lf;
  }

  // Level of effort and WBS summaries span what they are linked to.
  for (const a of acts) {
    if (scheduled(a)) continue;
    const linked = (prog.relationships || []).filter(r => r.pred === a.key || r.succ === a.key).map(r => (r.pred === a.key ? r.succ : r.pred)).filter(x => ES[x] != null);
    if (!linked.length) continue;
    ES[a.key] = Math.min(...linked.map(x => ES[x])); EF[a.key] = Math.max(...linked.map(x => EF[x]));
  }

  const out = acts.map(a => {
    const k = a.key;
    if (ES[k] == null) return a;
    const cal = calOf(a), ms = isMilestone(a), done = a.status === 'complete';
    const tf = done || LF[k] == null ? null : cal.between(EF[k], LF[k]);
    let start = isoOf(ES[k]), finish = isoOf(EF[k] - EPS);
    if (ms) start = finish = isoOf(ES[k]);
    if (done) { start = a.actualStart || start; finish = a.actualFinish || finish; }
    if (a.status === 'in_progress') start = a.actualStart;
    const res = { ...a, start, finish, earlyStart: start, earlyFinish: finish, totalFloatDays: tf, critical: !done && tf != null && tf <= 0 };
    if (opts.trace) Object.assign(res, { _es: ES[k], _ef: EF[k], _ls: LS[k], _lf: LF[k] });
    return res;
  });
  return { ...prog, activities: out, dataDate };
}

module.exports = { reschedule, makeCalendar, dayNum, isoOf };
