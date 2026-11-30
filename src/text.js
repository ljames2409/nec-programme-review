'use strict';
// Shared text helpers: UK-style dates in free text, and the distinctive words of a phrase.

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

const STOP = new Set(('the and of to for in on at a an with from by inc incl including include includes all any new existing temp temporary works work '
  + 'phase stage area areas zone site complete completion completed construct construction install installation installed provide '
  + 'carry carried out undertake undertaken etc various general misc miscellaneous item items part parts no nr number ref '
  + 'day days week weeks start started finish finished commence commenced continue continued ongoing progress').split(' '));
const stem = w => (w.length > 4 ? w.replace(/(?:ings|ing|ations|ation|ments|ment|ers|er|ies|ed|es|s)$/, '') : w);
const words = s => String(s).toLowerCase().replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean).map(stem);

module.exports = { parseDate, MONTHS, WD, MON, STOP, stem, words };
