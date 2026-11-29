'use strict';
// Microsoft Project XML (MSPDI) reader -> normalised programme.
const { isoDate, round1, decodeEntities } = require('../util');

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? decodeEntities(m[1]) : null;
};
const blocks = (xml, name) => xml.match(new RegExp(`<${name}>[\\s\\S]*?</${name}>`, 'g')) || [];
// Strip nested blocks so tag() only sees a task's own fields.
const own = (xml, ...nested) => nested.reduce((s, n) => s.replace(new RegExp(`<${n}>[\\s\\S]*?</${n}>`, 'g'), ''), xml);

// PT16H0M0S -> hours
function ptHours(v) {
  if (!v) return null;
  const m = v.match(/PT(-?\d+(?:\.\d+)?)H(-?\d+(?:\.\d+)?)M(-?\d+(?:\.\d+)?)S/);
  return m ? +m[1] + +m[2] / 60 + +m[3] / 3600 : null;
}

const LINK = { 0: 'FF', 1: 'FS', 2: 'SF', 3: 'SS' };
const CONSTRAINT = { 0: null, 1: 'As late as possible', 2: 'Must start on', 3: 'Must finish on', 4: 'Start no earlier than', 5: 'Start no later than', 6: 'Finish no earlier than', 7: 'Finish no later than' };
const HARD = new Set([2, 3, 5, 7]);

// The project calendar: working weekdays (DayType 1 = Sunday), start of the working day, and exception days.
function projectCalendar(xml, head, hpd) {
  const uid = tag(head, 'CalendarUID');
  const cals = blocks(xml.split('<Calendars>')[1]?.split('</Calendars>')[0] || '', 'Calendar');
  const byUid = Object.fromEntries(cals.map(c => [tag(own(c, 'WeekDays', 'Exceptions', 'WorkWeeks'), 'UID'), c]));
  const read = (c, depth = 0) => {
    const out = { workDays: null, holidays: [], workingExceptions: [], startHour: null };
    if (!c) return out;
    const base = depth < 3 ? read(byUid[tag(own(c, 'WeekDays', 'Exceptions', 'WorkWeeks'), 'BaseCalendarUID')], depth + 1) : out;
    const wd = base.workDays ? [...base.workDays] : [false, true, true, true, true, true, false];
    const days = (d, from, to, working) => {
      for (let t = Date.parse(from.slice(0, 10)), e = Date.parse(to.slice(0, 10)); t <= e && t - Date.parse(from.slice(0, 10)) < 400 * 864e5; t += 864e5) {
        (working ? out.workingExceptions : out.holidays).push(new Date(t).toISOString().slice(0, 10));
      }
    };
    for (const w of blocks(c.split('<WeekDays>')[1]?.split('</WeekDays>')[0] || '', 'WeekDay')) {
      const type = +tag(w, 'DayType'), working = tag(w, 'DayWorking') === '1';
      if (type >= 1 && type <= 7) wd[type - 1] = working;
      else if (type === 0) { const tp = tag(w, 'FromDate') && w; if (tp) days(0, tag(w, 'FromDate'), tag(w, 'ToDate') || tag(w, 'FromDate'), working); }
      const ft = tag(w, 'FromTime');
      if (working && ft && out.startHour == null) out.startHour = +ft.slice(0, 2) + +ft.slice(3, 5) / 60;
    }
    for (const x of blocks(c.split('<Exceptions>')[1]?.split('</Exceptions>')[0] || '', 'Exception')) {
      const f = tag(x, 'FromDate'), t = tag(x, 'ToDate');
      if (f) days(0, f, t || f, tag(x, 'DayWorking') === '1');
    }
    out.workDays = wd;
    out.holidays = [...new Set([...base.holidays.filter(d => !out.workingExceptions.includes(d)), ...out.holidays])];
    out.workingExceptions = [...new Set([...base.workingExceptions.filter(d => !out.holidays.includes(d)), ...out.workingExceptions])];
    out.startHour = out.startHour ?? base.startHour;
    return out;
  };
  const r = read(byUid[uid] || cals[0]);
  return { id: 'project', name: 'Project calendar', hoursPerDay: hpd, startHour: r.startHour ?? 8, workDays: r.workDays, holidays: r.holidays, workingExceptions: r.workingExceptions };
}

function parseMspXml(buf) {
  const xml = new TextDecoder('utf-8').decode(buf);
  if (!/<Project[\s>]/.test(xml) || !/schemas\.microsoft\.com\/project/.test(xml)) throw new Error('This XML file is not a Microsoft Project XML export.');
  const warnings = [];
  const head = xml.split(/<Tasks>/)[0];
  const minutesPerDay = parseFloat(tag(head, 'MinutesPerDay')) || 480;
  const hpd = minutesPerDay / 60;
  // Slack and lag are stored in tenths of a minute.
  const tenthsToDays = v => (v == null || v === '' ? null : round1(parseFloat(v) / 10 / minutesPerDay));

  const resName = {};
  for (const r of blocks(xml.split('<Resources>')[1]?.split('</Resources>')[0] || '', 'Resource')) {
    resName[tag(r, 'UID')] = tag(r, 'Name');
  }
  const taskRes = {};
  for (const a of blocks(xml.split('<Assignments>')[1]?.split('</Assignments>')[0] || '', 'Assignment')) {
    const r = tag(a, 'ResourceUID');
    if (!r || r === '-65535') continue;
    const t = tag(a, 'TaskUID');
    (taskRes[t] = taskRes[t] || []).push(resName[r] || 'Resource');
  }

  const attrDefs = blocks(head.split('<ExtendedAttributes>')[1]?.split('</ExtendedAttributes>')[0] || '', 'ExtendedAttribute');
  const idField = tag(attrDefs.find(x => /^(activity id|task code|id)$/i.test(tag(x, 'Alias') || '')) || '', 'FieldID');
  const tasksXml = xml.split('<Tasks>')[1]?.split('</Tasks>')[0] || '';
  const activities = [];
  const byUid = {};
  const preds = [];
  const outline = [];
  for (const tb of blocks(tasksXml, 'Task')) {
    const t = own(tb, 'PredecessorLink', 'Baseline', 'ExtendedAttribute', 'TimephasedData');
    const uid = tag(t, 'UID');
    const level = parseInt(tag(t, 'OutlineLevel') || '1', 10);
    // An "Activity ID" stored in a custom text field (as this tool exports) takes priority over the WBS code.
    const idAttr = idField ? blocks(tb, 'ExtendedAttribute').find(x => tag(x, 'FieldID') === idField) : null;
    const name = tag(t, 'Name') || '';
    if (tag(t, 'IsNull') === '1' || uid === '0') continue;
    outline.length = Math.max(0, level - 1);
    if (tag(t, 'Summary') === '1') { outline[level - 1] = name; continue; }
    if (tag(t, 'Active') === '0') continue;
    const pctC = parseFloat(tag(t, 'PercentComplete') || '0');
    const actualStart = isoDate(tag(t, 'ActualStart'));
    const actualFinish = isoDate(tag(t, 'ActualFinish'));
    const status = pctC >= 100 || actualFinish ? 'complete' : actualStart ? 'in_progress' : 'not_started';
    const milestone = tag(t, 'Milestone') === '1';
    const ct = parseInt(tag(t, 'ConstraintType') || '0', 10);
    const tf = status === 'complete' ? null : tenthsToDays(tag(t, 'TotalSlack'));
    const base = blocks(tb, 'Baseline').find(b => tag(b, 'Number') === '0');
    const a = {
      key: uid,
      code: (idAttr && tag(idAttr, 'Value')) || tag(t, 'WBS') || tag(t, 'ID') || uid,
      name,
      wbs: outline.filter(Boolean).join(' / '),
      type: milestone ? 'milestone_finish' : 'task',
      status,
      start: isoDate(tag(t, 'Start')), finish: isoDate(tag(t, 'Finish')),
      earlyStart: isoDate(tag(t, 'EarlyStart')), earlyFinish: isoDate(tag(t, 'EarlyFinish')),
      lateStart: isoDate(tag(t, 'LateStart')), lateFinish: isoDate(tag(t, 'LateFinish')),
      actualStart, actualFinish,
      plannedStart: base ? isoDate(tag(base, 'Start')) : null,
      plannedFinish: base ? isoDate(tag(base, 'Finish')) : null,
      durationDays: round1((ptHours(tag(t, 'Duration')) ?? 0) / hpd),
      remainingDays: round1((ptHours(tag(t, 'RemainingDuration')) ?? 0) / hpd),
      totalFloatDays: tf,
      freeFloatDays: status === 'complete' ? null : tenthsToDays(tag(t, 'FreeSlack')),
      critical: status !== 'complete' && (tag(t, 'Critical') === '1' || (tf != null && tf <= 0)),
      constraint: CONSTRAINT[ct] ? { type: CONSTRAINT[ct], date: isoDate(tag(t, 'ConstraintDate')), hard: HARD.has(ct) } : null,
      constraint2: null,
      pct: pctC,
      calendar: 'Project calendar',
      resources: taskRes[uid] || []
    };
    activities.push(a);
    byUid[uid] = a;
    for (const pl of blocks(tb, 'PredecessorLink')) {
      preds.push({ pred: tag(pl, 'PredecessorUID'), succ: uid, type: LINK[tag(pl, 'Type')] || 'FS', lagDays: tenthsToDays(tag(pl, 'LinkLag')) || 0 });
    }
  }
  // Summary tasks were skipped: links to/from them are reported but cannot be checked.
  const relationships = preds.filter(r => byUid[r.pred] && byUid[r.succ]);
  const summaryLinks = preds.length - relationships.length;
  if (summaryLinks) warnings.push(`${summaryLinks} link(s) attach to summary tasks; summary-level logic is poor practice and was excluded from the logic checks.`);

  const status = tag(head, 'StatusDate');
  if (!status) warnings.push('No status date is set in the MS Project file; the data date has been taken as the latest actual date.');
  const latestActual = activities.map(a => a.actualFinish || a.actualStart).filter(Boolean).sort().pop() || null;
  return {
    source: 'mspxml',
    name: tag(head, 'Title') || tag(head, 'Name') || 'MS Project file',
    dataDate: isoDate(status) || latestActual,
    projectStart: isoDate(tag(head, 'StartDate')),
    projectFinish: isoDate(tag(head, 'FinishDate')),
    summaryLinks,
    calendars: [projectCalendar(xml, head, hpd)],
    activities,
    relationships,
    warnings
  };
}

module.exports = { parseMspXml };
