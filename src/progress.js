'use strict';
// Progress from the Supervisor's records (daily site diaries) up to a dividing date, and the programme updated
// with that progress. Diaries are matched to activities by their wording; the user confirms every match.
const { reschedule, makeCalendar, dayNum, isoOf } = require('./schedule');
const { findCompletion } = require('./analysis');

// ---------- dates ----------
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const WD = '(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*\\.?,?\\s+';
const MON = '(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const DATE_RES = [
  new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?[\\s\\-\\/]+${MON}[\\s\\-\\/,]+(\\d{2,4})\\b`, 'i'), // 3rd March 2026, 3-Mar-26
  new RegExp(`\\b${MON}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i'), // March 3, 2026
  /\b(\d{4})-(\d{2})-(\d{2})\b/, // 2026-03-03
  /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})\b/ // 03/03/2026 (UK order)
];
function parseDate(s) {
  let m;
  const y4 = y => (y.length <= 2 ? 2000 + +y : +y);
  const ok = (y, mo, d) => (mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100 ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null);
  if ((m = s.match(DATE_RES[0]))) return { iso: ok(y4(m[3]), MONTHS[m[2].toLowerCase().slice(0, 4)] || MONTHS[m[2].toLowerCase().slice(0, 3)], +m[1]), index: m.index, len: m[0].length };
  if ((m = s.match(DATE_RES[1]))) return { iso: ok(+m[3], MONTHS[m[1].toLowerCase().slice(0, 4)] || MONTHS[m[1].toLowerCase().slice(0, 3)], +m[2]), index: m.index, len: m[0].length };
  if ((m = s.match(DATE_RES[2]))) return { iso: ok(+m[1], +m[2], +m[3]), index: m.index, len: m[0].length };
  if ((m = s.match(DATE_RES[3]))) return { iso: ok(y4(m[3]), +m[2], +m[1]), index: m.index, len: m[0].length };
  return null;
}
// A line that starts a day's entry: "Monday 3 March 2026", "Date: 03/03/26", "03/03/2026 - ...".
const DAY_HEAD = new RegExp(`^\\s*(?:date\\s*[:\\-]?\\s*)?(?:${WD})?(?=\\d|${MON})`, 'i');

// Split the records into dated entries: [{ date, doc, page, text }].
function datedEntries(records) {
  const out = [];
  for (const r of records) {
    let carry = parseDate(r.name || '')?.iso || null; // a date in the file name applies until the text gives one
    (r.pages || []).forEach((pg, pi) => {
      const lines = String(pg).split(/\n+/);
      const heads = [];
      lines.forEach((l, i) => { if (DAY_HEAD.test(l)) { const d = parseDate(l.slice(0, 60)); if (d?.iso && d.index < 25) heads.push({ i, iso: d.iso }); } });
      if (heads.length >= 2 || (heads.length === 1 && heads[0].i > 0)) {
        // Several days on one page (a log), or a day starting part-way down: split at each date heading.
        if (heads[0].i > 0) out.push({ date: carry, doc: r.name, page: pi + 1, text: lines.slice(0, heads[0].i).join('\n') });
        heads.forEach((h, k) => { out.push({ date: h.iso, doc: r.name, page: pi + 1, text: lines.slice(h.i, heads[k + 1]?.i ?? lines.length).join('\n') }); carry = h.iso; });
        return;
      }
      // One diary page: its date is the first date near the top.
      const top = parseDate(String(pg).slice(0, 400));
      if (top?.iso) carry = top.iso;
      out.push({ date: carry, doc: r.name, page: pi + 1, text: String(pg) });
    });
  }
  return out.filter(e => e.text.trim());
}

// Total working days of an activity as the programme now has it (done so far + remaining), and the working
// days from a start date to the dividing date, on its own calendar.
function planDays(prog) {
  const cals = {};
  for (const c of prog.calendars || []) { const m = makeCalendar(c); if (c.id != null) cals[c.id] = m; if (!cals[c.name]) cals[c.name] = m; }
  const dflt = Object.values(cals)[0] || makeCalendar(null);
  const calOf = a => (a.calendarId != null && cals[a.calendarId]) || cals[a.calendar] || dflt;
  const worked = (a, from, to) => { const c = calOf(a); return from && to && to > from ? c.between(c.dayStart(dayNum(from)), c.dayStart(dayNum(to))) : 0; };
  const total = a => {
    const rem = a.remainingDays ?? a.durationDays ?? 0;
    return a.status === 'in_progress' && a.actualStart ? worked(a, a.actualStart, prog.dataDate) + rem : (a.status === 'not_started' ? rem : a.durationDays || 0);
  };
  return { total, worked, calOf };
}

// ---------- wording ----------
const STOP = new Set(('the and of to for in on at a an with from by inc incl including include includes all any new existing temp temporary works work '
  + 'phase stage area areas zone site complete completion completed construct construction install installation installed provide '
  + 'carry carried out undertake undertaken etc various general misc miscellaneous item items part parts no nr number ref '
  + 'day days week weeks start started finish finished commence commenced continue continued ongoing progress').split(' '));
const stem = w => (w.length > 4 ? w.replace(/(?:ings|ing|ations|ation|ments|ment|ers|er|ies|ed|es|s)$/, '') : w);
const words = s => String(s).toLowerCase().replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean).map(stem);
const NEG = /\b(no|not|nil|none|didn'?t|did not|cancel\w*|postpon\w*|unable|stood down|abandon\w*|await\w*|delayed|deferred|rescheduled)\b/i;
// Lines about deliveries, visitors, meetings and so on aren't progress on the work they mention.
const NOT_WORK = /\b(deliver(?:y|ies|ed)?|order(?:ed)?|visitors?|meeting|toolbox|briefing|inspection of|weather|h&s|health and safety|plant on site|materials? on site|requested|instructed|query|rfi)\b/i;
const FIN = /\b(complete[d]?|completion of|finish(?:ed)?|done|signed off|handed over|100\s?%|all (?:laid|installed|poured|placed))\b/i;
const STA = /\b(start(?:ed|ing)?|commenc\w*|began|begun|mobilis\w*|mobiliz\w*|set(?:ting)? up|first day)\b/i;

/**
 * Find evidence of progress on each activity in the diaries, up to the dividing date.
 * Returns { entries, undated, proposals: [...], unrecorded: [...] }.
 */
function scanRecords(prog, records, dividingDate) {
  const entries = datedEntries(records);
  const usable = entries.filter(e => e.date && e.date <= dividingDate);
  // Milestones are not recorded in diaries (their wording, e.g. "Completion of X", only names a place).
  const acts = prog.activities.filter(a => a.type === 'task' && a.durationDays);
  // Distinctive words in each activity name, weighted by how rare they are across the programme.
  const toks = new Map(), df = new Map();
  for (const a of acts) {
    const t = [...new Set(words(a.name).filter(w => !STOP.has(w) && (w.length >= 3 || /^\d+$/.test(w))))];
    toks.set(a.key, t);
    for (const w of t) df.set(w, (df.get(w) || 0) + 1);
  }
  const N = acts.length, idf = w => Math.log(1 + N / (df.get(w) || 1));
  const index = new Map();
  for (const a of acts) for (const w of toks.get(a.key)) { if (!index.has(w)) index.set(w, []); index.get(w).push(a); }
  const codeRe = new Map(acts.filter(a => a.code && String(a.code).length >= 4).map(a => [a.key, new RegExp(`\\b${String(a.code).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')]));

  // Location words from the WBS (the last two levels), used to tell apart activities with the same name.
  const loc = new Map();
  for (const a of acts) {
    const parts = String(a.wbs || '').split(' / ').slice(-2).join(' ');
    loc.set(a.key, [...new Set(words(parts).filter(w => !STOP.has(w) && !toks.get(a.key).includes(w) && (w.length >= 2 || /\d/.test(w))))]);
  }
  // Rare location words (a phase number, a street) count for more than common ones ("Farnham Rd").
  const ldf = new Map();
  for (const ws of loc.values()) for (const w of ws) ldf.set(w, (ldf.get(w) || 0) + 1);
  const lidf = w => Math.log(1 + N / (ldf.get(w) || 1));
  const sig = a => toks.get(a.key).join(' ');
  const daysApart = (iso, a) => {
    const t = Date.parse(iso), s = Date.parse(a.start || iso), f = Date.parse(a.finish || a.start || iso);
    return t < s ? (s - t) / 864e5 : t > f ? (t - f) / 864e5 : 0;
  };

  const ev = new Map();
  for (const e of usable) {
    const dayWords = new Set(words(e.text));
    const sentences = e.text.replace(/\s+/g, ' ').split(/(?<=[.!?;])\s+|\s+[•\-–]\s+/).filter(s => s.length > 8);
    for (const s of sentences) {
      if ((NEG.test(s) && !FIN.test(s)) || NOT_WORK.test(s)) continue;
      const sw = new Set(words(s));
      const cand = new Set();
      for (const w of sw) for (const a of index.get(w) || []) cand.add(a);
      const scored = [];
      for (const a of cand) {
        const t = toks.get(a.key);
        if (!t.length) continue;
        const hit = t.filter(w => sw.has(w));
        const named = hit.filter(w => !/^\d+$/.test(w)).length;
        const score = hit.reduce((x, w) => x + idf(w), 0) / t.reduce((x, w) => x + idf(w), 0);
        if (named && score >= 0.6 && hit.length >= Math.min(2, t.length)) scored.push({ a, score });
      }
      for (const [key, re] of codeRe) if (re.test(s)) scored.push({ a: acts.find(x => x.key === key), score: 2 });
      if (!scored.length) continue;
      const best = Math.max(...scored.map(x => x.score));
      const top = scored.filter(x => x.score >= best - 0.05);
      // Activities with the same name: choose by the location mentioned, then by when the work was planned.
      const groups = new Map();
      for (const x of top) { const g = sig(x.a); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(x); }
      const kind = FIN.test(s) ? 'finish' : STA.test(s) ? 'start' : 'progress';
      for (const g of groups.values()) {
        let pick = g, how = 'name', alts = null;
        if (g.length > 1) {
          // A location word in the sentence that this activity's WBS doesn't have counts against it.
          const ctx = x => { const l = loc.get(x.a.key); return l.reduce((n, w) => n + (sw.has(w) ? lidf(w) : 0), 0); };
          const m = Math.max(...g.map(ctx));
          if (m > 0) { pick = g.filter(x => ctx(x) >= m - 1e-9); how = 'location'; }
          if (pick.length > 1) {
            // Not settled by the wording: suggest the one planned nearest that date, and list the others to choose from.
            const byNear = [...pick].sort((x, y) => daysApart(e.date, x.a) - daysApart(e.date, y.a));
            alts = byNear.slice(0, 8).map(x => x.a.key);
            pick = byNear.slice(0, 1);
            if (how !== 'location') how = 'choose';
          }
        }
        for (const { a } of pick) {
          if (!ev.has(a.key)) ev.set(a.key, []);
          ev.get(a.key).push({ date: e.date, kind, text: s.slice(0, 220), doc: e.doc, page: e.page, how, alts });
        }
      }
    }
  }

  const plan = planDays(prog);
  const proposals = [];
  for (const a of acts) {
    const list = (ev.get(a.key) || []).sort((x, y) => x.date.localeCompare(y.date));
    if (!list.length || a.status === 'complete') continue;
    const daysWorked = new Set(list.map(x => x.date)).size;
    const start = a.actualStart && a.actualStart < list[0].date ? a.actualStart : list[0].date;
    const fin = list.find(x => x.kind === 'finish' && x.date >= start)?.date || null;
    const d = a.durationDays || 0;
    // Unless the diaries say it finished, assume it has progressed at the planned rate since it started.
    const tot = plan.total(a);
    const pct = fin ? 100 : tot ? Math.max(5, Math.min(95, Math.round(plan.worked(a, start, dividingDate) / tot * 100))) : 50;
    // Where the wording fits several activities of the same name, the user chooses which.
    const unsure = list.every(x => x.how === 'choose');
    const choices = unsure ? [...new Set(list.flatMap(x => x.alts || []))].slice(0, 8).map(k => { const c = acts.find(y => y.key === k); return { key: k, code: c.code, name: c.name, where: String(c.wbs || '').split(' / ').pop(), plannedStart: c.start, plannedFinish: c.finish }; }) : null;
    const confidence = unsure ? 'choose' : fin || daysWorked >= 3 ? 'high' : daysWorked === 2 ? 'medium' : 'low';
    proposals.push({
      key: a.key, code: a.code, name: a.name, plannedStart: a.start, plannedFinish: a.finish, durationDays: d, baseStatus: a.status,
      where: String(a.wbs || '').split(' / ').pop(),
      actualStart: start, actualFinish: fin, pct, confidence, daysWorked, choices,
      evidence: list.slice(0, 6).map(({ alts, ...x }) => x), evidenceCount: list.length, include: confidence === 'high' || confidence === 'medium'
    });
  }
  proposals.sort((x, y) => (x.plannedStart || '').localeCompare(y.plannedStart || ''));
  const found = new Set(proposals.map(p => p.key));
  const unrecorded = acts.filter(a => !found.has(a.key) && a.status !== 'complete' && a.start && a.start <= dividingDate && !/milestone/.test(a.type))
    .map(a => ({ key: a.key, code: a.code, name: a.name, plannedStart: a.start, plannedFinish: a.finish, baseStatus: a.status }))
    .sort((x, y) => x.plannedStart.localeCompare(y.plannedStart));
  return {
    entries: usable.length, undated: entries.filter(e => !e.date).length, later: entries.filter(e => e.date && e.date > dividingDate).length,
    days: new Set(usable.map(e => e.date)).size, proposals, unrecorded
  };
}

/**
 * Apply confirmed progress to `prog` and reschedule it from the dividing date.
 * updates: [{ key, actualStart, actualFinish, pct }]. asPlanned: activities with no update that were due to start
 * before the dividing date are taken to have progressed as planned; otherwise they are moved to the dividing date.
 */
function applyProgress(prog, dividingDate, updates, { asPlanned = true } = {}) {
  const p = JSON.parse(JSON.stringify(prog));
  const by = Object.fromEntries(p.activities.map(a => [a.key, a]));
  const plan = planDays(prog);
  const calOf = plan.calOf;
  const remaining = {};
  const log = [];
  const DD = dayNum(dividingDate);
  const clamp = d => (d && d > dividingDate ? dividingDate : d);
  const done = new Set();
  for (const u of updates || []) {
    const a = by[u.key];
    if (!a || !u.actualStart) continue;
    done.add(a.key);
    a.actualStart = clamp(u.actualStart);
    if (u.actualFinish) {
      a.actualFinish = clamp(u.actualFinish < a.actualStart ? a.actualStart : u.actualFinish);
      a.status = 'complete'; a.remainingDays = 0; a.pct = 100;
    } else {
      // Remaining work: the share not yet done of the activity's total as the programme has it.
      const tot = plan.total(prog.activities.find(x => x.key === a.key));
      a.actualFinish = null; a.status = 'in_progress';
      const pct = Math.max(0, Math.min(99, +u.pct || 0));
      remaining[a.key] = Math.max(0.5, tot * (1 - pct / 100));
      a.remainingDays = remaining[a.key]; a.pct = pct;
    }
    log.push({ code: a.code, name: a.name, actualStart: a.actualStart, actualFinish: a.actualFinish, pct: a.pct, source: 'records' });
  }
  if (asPlanned) {
    for (const a of p.activities) {
      if (done.has(a.key) || a.status === 'complete' || a.type === 'wbs_summary' || a.type === 'loe' || !a.start || a.start > dividingDate) continue;
      const cal = calOf(a);
      if (!a.actualStart) a.actualStart = a.start;
      if (a.finish && a.finish < dividingDate) {
        a.actualFinish = a.finish; a.status = 'complete'; a.remainingDays = 0; a.pct = 100;
      } else {
        a.status = 'in_progress';
        remaining[a.key] = /milestone/.test(a.type) ? 0 : Math.max(0.5, cal.between(cal.dayStart(DD), cal.dayEnd(dayNum(a.finish || dividingDate))));
        a.remainingDays = remaining[a.key];
      }
      log.push({ code: a.code, name: a.name, actualStart: a.actualStart, actualFinish: a.actualFinish, pct: a.pct, source: 'as planned' });
    }
  }
  const out = reschedule(p, dividingDate, remaining);
  return { programme: out, log };
}

// Planned Completion, found the same way as in the review.
const plannedCompletion = prog => findCompletion(prog).plannedCompletion;

/** Build the programme at the dividing date and a summary of what changed. */
function buildAtDividingDate(base, baseLabel, dividingDate, updates, asPlanned) {
  if (base.logicUnavailable) throw new Error('This Accepted Programme was read from a PDF, which has no logic links, so it cannot be rescheduled. Add the Accepted Programme as a P6 .xer or MS Project file.');
  const { programme, log } = applyProgress(base, dividingDate, updates, { asPlanned });
  const was = plannedCompletion(base), now = plannedCompletion(programme);
  programme.name = `${base.name || 'Programme'} at ${dividingDate}`;
  programme.derived = { from: baseLabel, dividingDate, fromRecords: log.filter(x => x.source === 'records'), asPlanned: log.filter(x => x.source === 'as planned').length, created: new Date().toISOString() };
  programme.warnings = [`Updated by this tool to ${dividingDate} from ${baseLabel} and the Supervisor's records.`];
  const days = was && now ? Math.round((Date.parse(now) - Date.parse(was)) / 864e5) : null;
  return { programme, summary: { completionWas: was, completionNow: now, movement: days, fromRecords: programme.derived.fromRecords.length, asPlanned: programme.derived.asPlanned } };
}

// The effect of progress to the dividing date, and of the event measured from that updated programme.
function recordsEffect(u, atDividing, quotationCompletion) {
  const at = plannedCompletion(atDividing);
  const days = (a, b) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 864e5) : null);
  return {
    dividingDate: u.dividingDate, fromRecords: u.summary?.fromRecords ?? null, asPlanned: u.summary?.asPlanned ?? null, updateId: u.id,
    completionBefore: u.summary?.completionWas || null, completionAtDividing: at,
    progressEffect: days(u.summary?.completionWas, at), eventEffect: days(at, quotationCompletion)
  };
}

module.exports = { recordsEffect, scanRecords, applyProgress, buildAtDividingDate, plannedCompletion, datedEntries, parseDate, isoOf };
