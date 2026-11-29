'use strict';
// Writes a programme as Microsoft Project XML (MSPDI). It opens in MS Project and can be imported into P6.
// Activity IDs are kept in a custom text field called "Activity ID"; the WBS becomes summary tasks.

const X = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const TEXT1 = '188743731';
const LINK = { FF: 0, FS: 1, SF: 2, SS: 3 };
const CONSTRAINT = [
  [/late as possible/i, 1], [/must start|mandatory start/i, 2], [/must finish|mandatory finish/i, 3],
  [/start (on or after|no earlier)/i, 4], [/start (on or before|no later)/i, 5],
  [/finish (on or after|no earlier)/i, 6], [/finish (on or before|no later)/i, 7]
];
const hhmm = h => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}:00`;
const dur = hours => { const m = Math.round(Math.max(0, hours) * 60); return `PT${Math.floor(m / 60)}H${m % 60}M0S`; };

const { makeCalendar, dayNum } = require('../schedule');
// Working-day counts between two dates (whole days) on a calendar.
const calCache = new WeakMap();
const calTool = c => {
  if (!calCache.has(c)) {
    const m = makeCalendar(c);
    calCache.set(c, { between: (from, to) => m.between(m.dayStart(dayNum(from)), m.dayStart(dayNum(to))) });
  }
  return calCache.get(c);
};

function toMspXml(prog, opts = {}) {
  // The most-used calendar becomes the project calendar (MS Project counts link lags on it).
  const use = new Map();
  for (const a of prog.activities) { const k = a.calendarId ?? a.calendar; use.set(k, (use.get(k) || 0) + 1); }
  const cals = (prog.calendars?.length ? [...prog.calendars] : [{ name: 'Standard', hoursPerDay: 8 }])
    .sort((x, y) => (use.get(y.id ?? y.name) || use.get(y.name) || 0) - (use.get(x.id ?? x.name) || use.get(x.name) || 0));
  const calUid = new Map(cals.map((c, i) => [c.id ?? c.name, i + 1]));
  const calOf = a => cals.find(c => (a.calendarId != null && c.id === a.calendarId) || c.name === a.calendar) || cals[0];
  const hpdOf = a => calOf(a).hoursPerDay || 8;
  const startH = c => (c.hoursPerDay >= 24 ? 0 : c.startHour ?? 8);
  const endH = c => Math.min(24, startH(c) + (c.hoursPerDay || 8));
  const dates = prog.activities.flatMap(a => [a.start, a.finish]).filter(Boolean).sort();
  const lo = dates[0] ? `${+dates[0].slice(0, 4) - 1}` : '0000', hi = dates.length ? `${+dates[dates.length - 1].slice(0, 4) + 1}~` : '9999';
  const inRange = d => d >= lo && d <= hi;

  // MS Project needs unique calendar names and one exception per day.
  const used = new Set();
  const calName = c => { let n = String(c.name || 'Calendar').slice(0, 50), k = 2; while (used.has(n.toLowerCase())) n = `${String(c.name).slice(0, 45)} (${k++})`; used.add(n.toLowerCase()); return n; };
  const calXml = cals.map((c, i) => {
    const wd = c.workDays || [false, true, true, true, true, true, false];
    const days = wd.map((w, d) => `<WeekDay><DayType>${d + 1}</DayType><DayWorking>${w ? 1 : 0}</DayWorking>${w ? `<WorkingTimes><WorkingTime><FromTime>${hhmm(startH(c))}</FromTime><ToTime>${hhmm(endH(c) % 24)}</ToTime></WorkingTime></WorkingTimes>` : ''}</WeekDay>`).join('');
    const exDays = new Map();
    for (const d of (c.workingExceptions || []).filter(inRange)) exDays.set(d, 1);
    for (const d of (c.holidays || []).filter(inRange)) exDays.set(d, 0);
    const exc = [...exDays.entries()].sort((x, y) => x[0].localeCompare(y[0]))
      .map(([d, w]) => `<Exception><EnteredByOccurrences>0</EnteredByOccurrences><TimePeriod><FromDate>${d}T00:00:00</FromDate><ToDate>${d}T23:59:00</ToDate></TimePeriod><Occurrences>1</Occurrences><Name>${w ? 'Working day' : 'Holiday'}</Name><Type>1</Type><DayWorking>${w}</DayWorking>${w ? `<WorkingTimes><WorkingTime><FromTime>${hhmm(startH(c))}</FromTime><ToTime>${hhmm(endH(c) % 24)}</ToTime></WorkingTime></WorkingTimes>` : ''}</Exception>`).join('');
    return `<Calendar><UID>${i + 1}</UID><Name>${X(calName(c))}</Name><IsBaseCalendar>1</IsBaseCalendar><IsBaselineCalendar>0</IsBaselineCalendar><BaseCalendarUID>0</BaseCalendarUID><WeekDays>${days}</WeekDays>${exc ? `<Exceptions>${exc}</Exceptions>` : ''}</Calendar>`;
  }).join('');

  // Tasks in WBS order, with summary tasks for each WBS level.
  const work = prog.activities.filter(a => a.type !== 'wbs_summary');
  const sorted = [...work].sort((a, b) => (a.wbs || '').localeCompare(b.wbs || '') || (a.start || '').localeCompare(b.start || '') || String(a.code).localeCompare(String(b.code)));
  const uidOf = new Map();
  let uid = 1, id = 1;
  const tasks = [];
  let path = [];
  const at = (d, c, end) => (d ? `${d}T${hhmm(end ? (endH(c) >= 24 ? 23.99 : endH(c)) : startH(c))}` : '');
  for (const a of sorted) {
    const parts = (a.wbs || '').split(' / ').filter(Boolean);
    let same = 0;
    while (same < parts.length && same < path.length && parts[same] === path[same]) same++;
    for (let i = same; i < parts.length; i++) tasks.push(`<Task><UID>${uid++}</UID><ID>${id++}</ID><Name>${X(parts[i])}</Name><Active>1</Active><Manual>0</Manual><Type>1</Type><IsNull>0</IsNull><OutlineLevel>${i + 1}</OutlineLevel><Summary>1</Summary></Task>`);
    path = parts;
    const c = calOf(a), hpd = hpdOf(a);
    const ms = /milestone/.test(a.type) || (!a.durationDays && a.type !== 'loe');
    const loe = a.type === 'loe';
    // MS Project schedules on Duration = actual + remaining, where P6 uses the remaining duration.
    const rem = a.status === 'complete' ? 0 : Math.max(0, a.remainingDays ?? a.durationDays ?? 0);
    let total = a.durationDays || 0, done = 0;
    if (a.status === 'not_started') total = rem;
    else if (a.status === 'in_progress') { done = a.actualStart && prog.dataDate ? Math.max(0, calTool(c).between(a.actualStart, prog.dataDate)) : Math.max(0, total - rem); total = done + rem; }
    else done = total;
    const pct = a.status === 'complete' ? 100 : a.status === 'in_progress' ? Math.max(1, Math.min(99, total ? Math.round(done / total * 100) : 50)) : 0;
    const ct = CONSTRAINT.find(([re]) => re.test(a.constraint?.type || ''))?.[1] || 0;
    const u = uid++;
    uidOf.set(a.key, u);
    // Element order follows MS Project's own XML; it rejects files with elements out of order.
    // Level of effort has no MS Project equivalent: it is written as a manually scheduled task over its dates.
    const span = loe && a.start && a.finish ? Math.max(0.1, calTool(c).between(a.start, a.finish) + 1) : 0;
    tasks.push({ a, u, xml: `<UID>${u}</UID><ID>${id++}</ID><Name>${X(a.name)}</Name><Active>1</Active><Manual>${loe ? 1 : 0}</Manual><Type>1</Type><IsNull>0</IsNull><OutlineLevel>${parts.length + 1}</OutlineLevel>`
      + `<Start>${at(a.start, c)}</Start><Finish>${at(a.finish, c, !ms)}</Finish>`
      + `<Duration>${dur((ms ? 0 : loe ? span : total) * hpd)}</Duration>`
      + (loe ? `<ManualStart>${at(a.start, c)}</ManualStart><ManualFinish>${at(a.finish, c, true)}</ManualFinish><ManualDuration>${dur(span * hpd)}</ManualDuration>` : '')
      + `<DurationFormat>7</DurationFormat>`
      + `<Milestone>${ms ? 1 : 0}</Milestone><Summary>0</Summary><Critical>${a.critical ? 1 : 0}</Critical>`
      + (a.totalFloatDays != null ? `<TotalSlack>${Math.round(a.totalFloatDays * hpd * 600)}</TotalSlack>` : '')
      + `<PercentComplete>${pct}</PercentComplete>`
      + (a.actualStart ? `<ActualStart>${at(a.actualStart, c)}</ActualStart>` : '') + (a.actualFinish ? `<ActualFinish>${at(a.actualFinish, c, !ms)}</ActualFinish>` : '')
      + (done > 0 && !ms && !loe ? `<ActualDuration>${dur(done * hpd)}</ActualDuration>` : '')
      + `<RemainingDuration>${dur((ms ? 0 : loe ? 0 : rem) * hpd)}</RemainingDuration>`
      + `<ConstraintType>${ct}</ConstraintType><CalendarUID>${calUid.get(c.id ?? c.name) || 1}</CalendarUID>`
      + (ct > 1 && a.constraint?.date ? `<ConstraintDate>${at(a.constraint.date, c, /finish/i.test(a.constraint.type))}</ConstraintDate>` : '') });
  }
  const preds = {};
  const byKey = Object.fromEntries(prog.activities.map(a => [a.key, a]));
  // Links out of level-of-effort activities would wrongly drive their successors in MS Project.
  for (const r of prog.relationships || []) if (uidOf.has(r.pred) && uidOf.has(r.succ) && byKey[r.pred].type !== 'loe') (preds[r.succ] = preds[r.succ] || []).push(r);
  const taskXml = tasks.map(t => {
    if (typeof t === 'string') return t;
    const links = (preds[t.a.key] || []).map(r => `<PredecessorLink><PredecessorUID>${uidOf.get(r.pred)}</PredecessorUID><Type>${LINK[r.type] ?? 1}</Type><CrossProject>0</CrossProject><LinkLag>${Math.round((r.lagDays || 0) * hpdOf(byKey[r.succ]) * 600)}</LinkLag><LagFormat>7</LagFormat></PredecessorLink>`).join('');
    return `<Task>${t.xml}${links}<ExtendedAttribute><FieldID>${TEXT1}</FieldID><Value>${X(t.a.code)}</Value></ExtendedAttribute></Task>`;
  }).join('\n');

  const c0 = cals[0];
  const title = opts.title || prog.name || 'Programme';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Project xmlns="http://schemas.microsoft.com/project">
<SaveVersion>14</SaveVersion><Name>${X(title)}.xml</Name><Title>${X(title)}</Title>
<ScheduleFromStart>1</ScheduleFromStart><StartDate>${(prog.dataDate || dates[0]) ? `${prog.dataDate || dates[0]}T${hhmm(startH(c0))}` : ''}</StartDate>
<CalendarUID>1</CalendarUID><DefaultStartTime>${hhmm(startH(c0))}</DefaultStartTime><DefaultFinishTime>${hhmm(endH(c0) % 24)}</DefaultFinishTime>
<MinutesPerDay>${Math.round((c0.hoursPerDay || 8) * 60)}</MinutesPerDay><MinutesPerWeek>${Math.round((c0.hoursPerDay || 8) * 60 * 5)}</MinutesPerWeek><DaysPerMonth>20</DaysPerMonth>
<DurationFormat>7</DurationFormat><WorkFormat>2</WorkFormat><HonorConstraints>1</HonorConstraints><NewTasksEffortDriven>0</NewTasksEffortDriven><MoveCompletedEndsBack>0</MoveCompletedEndsBack>
${prog.dataDate ? `<StatusDate>${prog.dataDate}T${hhmm(startH(c0))}</StatusDate><CurrentDate>${prog.dataDate}T${hhmm(startH(c0))}</CurrentDate>` : ''}<NewTasksAreManual>0</NewTasksAreManual>
<ExtendedAttributes><ExtendedAttribute><FieldID>${TEXT1}</FieldID><FieldName>Text1</FieldName><Alias>Activity ID</Alias></ExtendedAttribute></ExtendedAttributes>
<Calendars>${calXml}</Calendars>
<Tasks>
${taskXml}
</Tasks>
</Project>
`;
}

module.exports = { toMspXml };
