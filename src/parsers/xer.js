'use strict';
// Primavera P6 .xer reader -> normalised programme.
const { isoDate, round1, decodeText } = require('../util');

function readTables(text) {
  const tables = {};
  let cur = null;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('%T\t')) { cur = { fields: [], rows: [] }; tables[line.slice(3).trim()] = cur; }
    else if (line.startsWith('%F\t') && cur) cur.fields = line.slice(3).split('\t');
    else if (line.startsWith('%R\t') && cur) {
      const vals = line.slice(3).split('\t');
      const o = {};
      cur.fields.forEach((f, i) => { o[f] = vals[i] ?? ''; });
      cur.rows.push(o);
    }
  }
  return tables;
}

const TYPE = { TT_Task: 'task', TT_Rsrc: 'task', TT_Mile: 'milestone_start', TT_FinMile: 'milestone_finish', TT_LOE: 'loe', TT_WBS: 'wbs_summary' };
const STATUS = { TK_NotStart: 'not_started', TK_Active: 'in_progress', TK_Complete: 'complete' };
const CONSTRAINT = {
  CS_MSO: 'Must start on', CS_MEO: 'Must finish on', CS_MSOA: 'Start on or after', CS_MSOB: 'Start on or before',
  CS_MEOA: 'Finish on or after', CS_MEOB: 'Finish on or before', CS_ALAP: 'As late as possible',
  CS_MANDSTART: 'Mandatory start', CS_MANDFIN: 'Mandatory finish'
};
const HARD = new Set(['CS_MSO', 'CS_MEO', 'CS_MANDSTART', 'CS_MANDFIN', 'CS_MSOB', 'CS_MEOB']);

// P6 calendar data: which weekdays are worked (P6 numbers Sunday as 1) and the exception days.
// Exception dates are day serials counted from 30 Dec 1899; an exception with no work periods is a holiday.
function workPattern(data) {
  const s = String(data || '');
  const workDays = [false, true, true, true, true, true, false];
  const dow = s.indexOf('DaysOfWeek'), exc = s.indexOf('Exceptions');
  if (dow >= 0) {
    const sect = s.slice(dow, exc > dow ? exc : undefined);
    const marks = [...sect.matchAll(/\(0\|\|([1-7])\(\)\(/g)];
    if (marks.length === 7) marks.forEach((m, i) => {
      const body = sect.slice(m.index, marks[i + 1]?.index ?? sect.length);
      workDays[(+m[1] - 1) % 7] = /s\|\d/.test(body);
    });
  }
  const sm = s.slice(dow >= 0 ? dow : 0).match(/s\|(\d{1,2}):(\d{2})/);
  const startHour = sm ? +sm[1] + +sm[2] / 60 : 8;
  const holidays = [], workingExceptions = [];
  if (exc >= 0) {
    const sect = s.slice(exc);
    const marks = [...sect.matchAll(/\(d\|(\d+)\)/g)];
    marks.forEach((m, i) => {
      const iso = new Date(Date.UTC(1899, 11, 30) + +m[1] * 864e5).toISOString().slice(0, 10);
      const body = sect.slice(m.index + m[0].length, marks[i + 1]?.index ?? sect.length);
      (/s\|\d/.test(body) ? workingExceptions : holidays).push(iso);
    });
  }
  return { workDays, holidays, workingExceptions, startHour };
}

const hourOf = s => { const m = String(s || '').match(/\s(\d{1,2}):\d{2}/); return m ? +m[1] : null; };

function parseXer(buf) {
  const t = readTables(decodeText(buf));
  if (!t.TASK) throw new Error('This .xer file has no activities (TASK table missing).');
  const warnings = [];

  // Choose the project with the most activities.
  const counts = {};
  for (const r of t.TASK.rows) counts[r.proj_id] = (counts[r.proj_id] || 0) + 1;
  const projId = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  const projects = t.PROJECT?.rows || [];
  if (projects.length > 1) warnings.push(`The file contains ${projects.length} projects; the largest (${counts[projId]} activities) was reviewed.`);
  const proj = projects.find(p => p.proj_id === projId) || {};

  const cal = {};
  for (const c of t.CALENDAR?.rows || []) cal[c.clndr_id] = { name: c.clndr_name, hpd: parseFloat(c.day_hr_cnt) || 8, base: c.base_clndr_id, ...workPattern(c.clndr_data) };
  // Project and resource calendars inherit the holidays and exceptions of their base (global) calendar.
  for (const c of Object.values(cal)) {
    const b = cal[c.base];
    if (!b || b === c) continue;
    const own = new Set([...c.holidays, ...c.workingExceptions]);
    c.holidays = [...c.holidays, ...b.holidays.filter(d => !own.has(d))];
    c.workingExceptions = [...c.workingExceptions, ...b.workingExceptions.filter(d => !own.has(d))];
  }
  const hpdOf = id => cal[id]?.hpd || 8;

  const wbs = {};
  for (const w of t.PROJWBS?.rows || []) wbs[w.wbs_id] = w;
  const wbsPath = id => {
    const parts = [];
    let w = wbs[id], guard = 0;
    while (w && w.proj_node_flag !== 'Y' && guard++ < 30) { parts.unshift(w.wbs_name || w.wbs_short_name); w = wbs[w.parent_wbs_id]; }
    return parts.join(' / ');
  };

  const rsrcName = {};
  for (const r of t.RSRC?.rows || []) rsrcName[r.rsrc_id] = r.rsrc_name || r.rsrc_short_name;
  const taskRes = {};
  for (const a of t.TASKRSRC?.rows || []) (taskRes[a.task_id] = taskRes[a.task_id] || []).push(rsrcName[a.rsrc_id] || 'Resource');

  const critHrs = parseFloat(proj.critical_drtn_hr_cnt) || 0;
  const byId = {};
  const activities = [];
  for (const r of t.TASK.rows) {
    if (r.proj_id !== projId) continue;
    const hpd = hpdOf(r.clndr_id);
    const h = v => (v === '' || v == null ? null : round1(parseFloat(v) / hpd));
    const status = STATUS[r.status_code] || 'not_started';
    const tf = status === 'complete' ? null : h(r.total_float_hr_cnt);
    const a = {
      key: r.task_id,
      code: r.task_code,
      name: r.task_name,
      wbs: wbsPath(r.wbs_id),
      type: TYPE[r.task_type] || 'task',
      status,
      start: isoDate(r.act_start_date || r.restart_date || r.early_start_date || r.target_start_date),
      finish: isoDate(r.act_end_date || r.reend_date || r.early_end_date || r.target_end_date),
      earlyStart: isoDate(r.early_start_date), earlyFinish: isoDate(r.early_end_date),
      lateStart: isoDate(r.late_start_date), lateFinish: isoDate(r.late_end_date),
      actualStart: isoDate(r.act_start_date), actualFinish: isoDate(r.act_end_date),
      plannedStart: isoDate(r.target_start_date), plannedFinish: isoDate(r.target_end_date),
      durationDays: h(r.target_drtn_hr_cnt),
      // Kept precise: the rescheduler adds these up along long chains.
      remainingDays: r.remain_drtn_hr_cnt === '' || r.remain_drtn_hr_cnt == null ? null : Math.round(parseFloat(r.remain_drtn_hr_cnt) / hpd * 1000) / 1000,
      totalFloatDays: tf,
      freeFloatDays: status === 'complete' ? null : h(r.free_float_hr_cnt),
      critical: status !== 'complete' && (r.driving_path_flag === 'Y' || (tf != null && tf <= critHrs / hpd)),
      constraint: r.cstr_type ? { type: CONSTRAINT[r.cstr_type] || r.cstr_type, date: isoDate(r.cstr_date), hour: hourOf(r.cstr_date), hard: HARD.has(r.cstr_type) } : null,
      constraint2: r.cstr_type2 ? { type: CONSTRAINT[r.cstr_type2] || r.cstr_type2, date: isoDate(r.cstr_date2), hour: hourOf(r.cstr_date2), hard: HARD.has(r.cstr_type2) } : null,
      pct: parseFloat(r.phys_complete_pct) || 0,
      calendar: cal[r.clndr_id]?.name || '',
      calendarId: r.clndr_id || null,
      resources: taskRes[r.task_id] || []
    };
    Object.defineProperty(a, '_hpd', { value: hpd, enumerable: false });
    byId[r.task_id] = a;
    activities.push(a);
  }

  const relationships = [];
  let external = 0;
  for (const p of t.TASKPRED?.rows || []) {
    const pred = byId[p.pred_task_id], succ = byId[p.task_id];
    if (!pred || !succ) { if (pred || succ) external++; continue; }
    relationships.push({
      pred: pred.key, succ: succ.key,
      type: (p.pred_type || 'PR_FS').replace('PR_', ''),
      lagDays: Math.round((parseFloat(p.lag_hr_cnt) || 0) / succ._hpd * 1000) / 1000
    });
  }
  if (external) warnings.push(`${external} relationship(s) link to activities in other projects and were ignored.`);

  return {
    source: 'xer',
    name: proj.proj_short_name || 'P6 project',
    dataDate: isoDate(proj.last_recalc_date || proj.next_data_date),
    projectStart: isoDate(proj.plan_start_date),
    projectFinish: isoDate(proj.scd_end_date),
    exportedBy: new TextDecoder('windows-1252').decode(buf.subarray(0, 300)).split(/\r?\n/)[0].split('\t').slice(5, 6)[0] || '',
    dataDateHour: hourOf(proj.last_recalc_date || proj.next_data_date),
    calendars: Object.entries(cal).map(([id, c]) => ({ id, name: c.name, hoursPerDay: c.hpd, startHour: c.startHour, workDays: c.workDays, holidays: c.holidays, workingExceptions: c.workingExceptions })),
    activities,
    relationships,
    warnings
  };
}

module.exports = { parseXer };
