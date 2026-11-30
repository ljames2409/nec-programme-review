// The dates the cost report needs from a programme: its data date, start, the Contractor's planned Completion and,
// where the programme shows it, the contractual Completion Date.
const { findCompletion } = require('./analysis');

const isMilestone = a => a.type === 'milestone_start' || a.type === 'milestone_finish';

function programmeDates(prog, name) {
  const work = (prog.activities || []).filter(a => a.type !== 'wbs_summary' && a.type !== 'loe');
  const fc = findCompletion(prog);
  const starts = work.map(a => a.actualStart || a.start).filter(Boolean).sort();
  // A contractual Completion Date is usually a constrained milestone called "Completion Date" (or "Contract
  // Completion"), kept apart from the Contractor's planned Completion.
  const contract = work.filter(a => isMilestone(a) && /completion\s*date|contract(ual)?\s+completion|completion\s*\(contract/i.test(a.name || '') &&
    !/planned|forecast|anticipated|section|key date|phase|stage|sectional/i.test(a.name || '') && a !== fc.completionAct);
  const cd = contract.find(a => a.constraint?.date) || contract[0] || null;
  return {
    name: String(name || '').replace(/\.(pdf|xer|xml|mpp)$/i, ''), // "… (Programme 14)", as the reports quote it
    source: prog.source || null,
    dataDate: prog.dataDate || null,
    start: starts[0] || prog.projectStart || null,
    plannedCompletion: fc.plannedCompletion || null,
    plannedBy: fc.completionAct ? { id: fc.completionAct.id || fc.completionAct.code || null, name: fc.completionAct.name || '' } : null,
    completionDate: cd ? (cd.constraint?.date || cd.finish || null) : null,
    completionBy: cd ? { id: cd.id || cd.code || null, name: cd.name || '' } : null,
    activities: work.length
  };
}

module.exports = { programmeDates };
