'use strict';
// Reads a programme printed to PDF (P6, MS Project, Asta layouts) from the positioned text pdf.js
// extracts: finds the column headings, then reads each row of the activity table. Logic links are
// drawn as graphics, so they cannot be read; the programme is flagged accordingly.
// Input: { name, pages: [{ items: [{ s, x, y, w }] }] }

const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const pad = n => String(n).padStart(2, '0');
function iso(y, m, d) {
  if (y < 100) y += 2000;
  if (!(y > 1990 && y < 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}
// "30-Mar-26 A", "01-Jun-26*", "Mon 01/06/26", "01/06/2026", "1 June 2026", "Jun 1 '26"
function parseDate(raw) {
  if (!raw) return null;
  const s = String(raw).replace(/^(mon|tue|wed|thu|fri|sat|sun)\w*\s+/i, '').trim();
  let m;
  if ((m = s.match(/(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s,']*(\d{2,4})/))) { const mo = MON[m[2].slice(0, 3).toLowerCase()]; return mo ? iso(+m[3], mo, +m[1]) : null; }
  // Day first, as UK programmes print them: 18/10/28, 18.10.2028, 18-10-28.
  if ((m = s.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?!\d)/))) return iso(+m[3], +m[2], +m[1]);
  if ((m = s.match(/(\d{4})-(\d{2})-(\d{2})/))) return iso(+m[1], +m[2], +m[3]);
  if ((m = s.match(/([A-Za-z]{3,9})\s+(\d{1,2}),?\s+'?(\d{2,4})/))) { const mo = MON[m[1].slice(0, 3).toLowerCase()]; return mo ? iso(+m[3], mo, +m[2]) : null; }
  return null;
}
// "15d", "15 days", "3w", "-5d", "2.5" -> working days
function parseDays(raw) {
  if (raw == null) return null;
  const m = String(raw).replace(/,/g, '').match(/(-?\d+(?:\.\d+)?)\s*(d|days?|w|wks?|weeks?|h|hrs?|hours?|mo|mons?|months?)?\b/i);
  if (!m) return null;
  const n = +m[1], u = (m[2] || 'd').toLowerCase();
  if (u.startsWith('w')) return n * 5;
  if (u.startsWith('h')) return Math.round((n / 8) * 10) / 10;
  if (u.startsWith('mo')) return n * 20;
  return n;
}

const COLS = [
  ['pct', /%|^(physical\s+)?complete$|percent/i],
  ['id', /^(activity\s*)?id$|activity id|task id|^id\b|unique id|^ref/i],
  ['remDur', /remaining/i],
  ['origDur', /original|duration|dur\b|planned dur/i],
  ['start', /start/i],
  ['finish', /finish|^end\b|end date/i],
  ['float', /total float|float|slack/i],
  ['name', /name|description|task|activity/i]
];
const ID_RE = /^[A-Za-z]{0,8}[-_.\/]?\d[\w.\-\/]*$/;

function lines(items) {
  const sorted = items.filter(i => i.s && i.s.trim()).slice().sort((a, b) => b.y - a.y || a.x - b.x);
  const out = [];
  for (const it of sorted) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.y - it.y) <= 3) last.items.push(it);
    else out.push({ y: it.y, items: [it] });
  }
  for (const l of out) l.items.sort((a, b) => a.x - b.x);
  return out;
}

function findHeader(ls) {
  for (let i = 0; i < Math.min(ls.length, 40); i++) {
    const t = ls[i].items.map(x => x.s).join(' ').toLowerCase();
    if (/\bstart\b/.test(t) && /\b(finish|end)\b/.test(t) && /(name|description|task|activity)/.test(t)) return i;
  }
  return -1;
}

function buildColumns(ls, hi) {
  // Merge a second heading line (e.g. "Remaining" / "Duration") into the heading above it.
  const head = ls[hi].items.map(x => ({ ...x }));
  const next = ls[hi + 1];
  if (next && ls[hi].y - next.y < 16) {
    for (const it of next.items) {
      const h = head.find(c => it.x >= c.x - 10 && it.x <= c.x + (c.w || 40) + 10);
      if (h) h.s += ' ' + it.s;
    }
  }
  const cols = [];
  let ganttX = Infinity;
  for (const h of head) {
    const key = (COLS.find(([, re]) => re.test(h.s.trim())) || [])[0];
    if (!key) {
      // The first unrecognised short heading after the table (months, years, weeks) starts the bar chart.
      if (cols.some(c => c.key === 'finish' || c.key === 'start') && /^([A-Za-z]{1,3}|\d{2,4}|Q\d|W\d+|\d{1,2})$/.test(h.s.trim())) { ganttX = Math.min(ganttX, h.x - 2); }
      continue;
    }
    if (cols.some(c => c.key === key)) { if (key === 'origDur' && !cols.some(c => c.key === 'remDur') && /remain/i.test(h.s)) { /* handled above */ } continue; }
    cols.push({ key, x0: h.x, x1: h.x + (h.w || h.s.length * 5) });
  }
  cols.sort((a, b) => a.x0 - b.x0);
  return { cols, ganttX, skip: next && ls[hi].y - next.y < 16 ? 2 : 1 };
}

const VALUE_RE = /^[-\d.,]+\s*[a-z]{0,6}$|\d{1,2}[-\s/.][A-Za-z0-9]{2,9}[-\s/.]\d{2,4}/i;
function assign(cols, it) {
  const x = it.x, r = it.x + (it.w || 0);
  // A column whose heading span contains the text's start; for numbers and dates (often right-aligned)
  // the end of the text counts too.
  const isValue = VALUE_RE.test(it.s.trim());
  let best = null;
  for (const c of cols) {
    if ((x >= c.x0 - 4 && x <= c.x1 + 6) || (isValue && r >= c.x0 && r <= c.x1 + 8)) { if (!best || Math.abs(c.x0 - x) < Math.abs(best.x0 - x)) best = c; }
  }
  if (best) return best.key;
  let left = null;
  for (const c of cols) if (c.x0 <= x) left = c;
  return left ? left.key : cols[0]?.key;
}

function parsePdfProgramme(doc) {
  const warnings = [];
  const activities = [];
  const wbsStack = [];
  let cols = null, ganttX = Infinity, printDate = null, dataDate = null, title = null;
  const allText = [];
  let n = 0;

  doc.pages.forEach((pg, pi) => {
    const ls = lines(pg.items || []);
    for (const l of ls) allText.push(l.items.map(i => i.s).join(' '));
    const hi = findHeader(ls);
    let start = 0;
    if (hi >= 0) {
      const b = buildColumns(ls, hi);
      if (b.cols.some(c => c.key === 'start' || c.key === 'finish')) { cols = b.cols; ganttX = b.ganttX; start = hi + b.skip; }
      if (pi === 0) {
        for (const l of ls.slice(0, hi)) {
          const t = l.items.map(i => i.s).join(' ');
          const pd = t.match(/(\d{1,2}[-\s][A-Za-z]{3}[-\s]\d{2,4})\s+\d{1,2}:\d{2}/);
          if (pd && !printDate) printDate = parseDate(pd[1]);
          if (!title && l.items[0] && l.items[0].s.trim().length > 8) title = l.items[0].s.trim();
        }
      }
    }
    if (!cols) return;
    for (const l of ls.slice(start)) {
      const text = l.items.map(i => i.s).join(' ');
      if (/^page \d+ of \d+|©|oracle corporation|level of effort|critical remaining|^legend/i.test(text.trim()) || /page \d+ of \d+/i.test(text)) continue;
      const row = {};
      for (const it of l.items) {
        if (it.x >= ganttX) continue;
        const k = assign(cols, it);
        row[k] = row[k] ? `${row[k]} ${it.s.trim()}` : it.s.trim();
      }
      const startRaw = row.start || '', finishRaw = row.finish || '';
      const s = parseDate(startRaw), f = parseDate(finishRaw);
      if (!s && !f) continue;
      // Activity ID column: an ID-like token, or a WBS band name (summary row).
      let id = (row.id || '').trim();
      let name = (row.name || '').trim();
      const idTok = id.split(/\s+/)[0];
      const dup = /^(.{3,}?)\s+\1$/;
      if (!id && dup.test(name)) { id = name; name = ''; } // band name printed twice
      if (id && (!ID_RE.test(idTok) || dup.test(id))) {
        // WBS band: P6 prints the band name in the ID column (often twice); track it for the path.
        const band = id.replace(/^(.{3,}?)\s+\1$/, '$1');
        const indent = Math.round((l.items.find(i => i.x < (cols.find(c => c.key === 'name')?.x0 ?? 9e9))?.x ?? 0) / 5);
        while (wbsStack.length && wbsStack[wbsStack.length - 1].indent >= indent) wbsStack.pop();
        wbsStack.push({ indent, name: band });
        continue;
      }
      if (id && idTok !== id) { name = `${id.slice(idTok.length).trim()} ${name}`.trim(); id = idTok; }
      if (!id && !name) continue;
      const aS = /\d\s*A\b/.test(startRaw), aF = /\d\s*A\b/.test(finishRaw);
      const orig = parseDays(row.origDur), rem = parseDays(row.remDur);
      const tf = row.float != null ? parseDays(row.float) : null;
      const status = aF || (aS && !f && !rem) ? 'complete' : aS ? 'in_progress' : 'not_started';
      const milestone = orig === 0 || (!!s !== !!f);
      const a = {
        key: id || `row${++n}`,
        code: id || name,
        name: name || id,
        wbs: wbsStack.map(w => w.name).join(' / '),
        type: milestone ? (f && !s ? 'milestone_finish' : s && !f ? 'milestone_start' : 'milestone_finish') : 'task',
        status,
        start: s || f, finish: f || s,
        earlyStart: null, earlyFinish: null, lateStart: null, lateFinish: null,
        actualStart: aS ? s : (status === 'complete' && milestone ? (s || f) : null),
        actualFinish: aF ? f : (status === 'complete' && milestone ? (f || s) : null),
        plannedStart: null, plannedFinish: null,
        durationDays: orig, remainingDays: rem,
        totalFloatDays: status === 'complete' ? null : tf,
        freeFloatDays: null,
        critical: status !== 'complete' && tf != null && tf <= 0,
        constraint: /\*/.test(startRaw + finishRaw) ? { type: 'Constraint (marked * on the PDF)', date: /\*/.test(finishRaw) ? f : s, hard: false } : null,
        constraint2: null,
        pct: null, calendar: '', resources: []
      };
      activities.push(a);
    }
  });

  if (!cols) throw new Error('Could not find the activity table in this PDF. It needs column headings such as Activity ID, Activity Name, Start and Finish.');
  if (!activities.length) throw new Error('No activities could be read from this PDF.');

  for (const t of allText) {
    const m = t.match(/\b(data date|status date|time now|progress date|report date)\b[:\s-]*(.{6,20})/i);
    if (m && parseDate(m[2])) { dataDate = parseDate(m[2]); break; }
  }
  const latestActual = activities.map(a => a.actualFinish || a.actualStart).filter(Boolean).sort().pop() || null;
  let dataDateAssumed = false;
  if (!dataDate) {
    // The data date lies between the latest actual date and the earliest start of work not yet started.
    // The print date is often weeks later than the data date, so keep it inside that window.
    const firstRemaining = activities.filter(a => a.status === 'not_started' && a.start).map(a => a.start).sort()[0] || null;
    let d = printDate || firstRemaining || latestActual;
    if (firstRemaining && d > firstRemaining) d = firstRemaining;
    if (latestActual && d < latestActual) d = latestActual;
    dataDate = d;
    dataDateAssumed = true;
    warnings.push(`The PDF does not state a data date; ${dataDate} has been assumed from ${dataDate === printDate ? 'the print date' : 'the dates of the remaining work'}. Check the data date with the Contractor.`);
  }
  const keys = cols.map(c => c.key);
  if (!keys.includes('float')) warnings.push('The PDF has no Total Float column, so float cannot be checked.');
  if (!keys.includes('origDur') && !keys.includes('remDur')) warnings.push('The PDF has no duration column.');
  warnings.push('Read from a PDF: logic links, lags and constraints types are not shown in a PDF, so those checks could not be made.');

  return {
    source: 'pdf',
    name: title || doc.name || 'PDF programme',
    dataDate,
    dataDateAssumed,
    projectStart: activities.map(a => a.start).filter(Boolean).sort()[0] || null,
    projectFinish: activities.map(a => a.finish).filter(Boolean).sort().pop() || null,
    calendars: [],
    activities,
    relationships: [],
    logicUnavailable: true,
    columns: keys,
    warnings
  };
}

module.exports = { parsePdfProgramme, parseDate, parseDays };
