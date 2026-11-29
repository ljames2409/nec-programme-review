'use strict';
// A project's Accepted Programmes over time. The latest is "the" Accepted Programme; for a compensation event the
// one current at the dividing date is used (clauses 62.2 and 63.5).

function history(p) {
  if (!Array.isArray(p.acceptedHistory)) {
    p.acceptedHistory = p.accepted ? [{ ...p.accepted, acceptedDate: p.accepted.acceptedDate || (p.accepted.added || '').slice(0, 10) || null }] : [];
  }
  return p.acceptedHistory;
}
function sync(p) {
  const h = history(p).sort((a, b) => (a.acceptedDate || '').localeCompare(b.acceptedDate || '') || (a.added || '').localeCompare(b.added || ''));
  p.accepted = h.length ? h[h.length - 1] : null;
  return p;
}
function add(p, entry) { history(p).push(entry); return sync(p); }
function remove(p, id) {
  const h = history(p);
  const i = h.findIndex(x => x.id === id);
  const [gone] = i >= 0 ? h.splice(i, 1) : [];
  sync(p);
  return gone || null;
}
function setDate(p, id, date) {
  const e = history(p).find(x => x.id === id);
  if (e && /^\d{4}-\d{2}-\d{2}$/.test(date)) e.acceptedDate = date;
  return sync(p);
}

/** Which Accepted Programme to use: a chosen one, the one current at the dividing date, or the latest. */
function pick(p, { id, dividingDate } = {}) {
  const h = history(p);
  if (id) { const e = h.find(x => x.id === id); return e ? { entry: e, note: null } : { entry: null, note: 'That Accepted Programme is no longer on the project.' }; }
  if (dividingDate && h.length) {
    const before = h.filter(x => x.acceptedDate && x.acceptedDate <= dividingDate);
    if (before.length) return { entry: before[before.length - 1], atDividing: true, note: null };
    return { entry: h[0], atDividing: false, note: `No Accepted Programme is dated on or before the dividing date (${dividingDate}); the earliest one on the project was used.` };
  }
  return { entry: p.accepted || null, note: null };
}

module.exports = { history, sync, add, remove, setDate, pick };
