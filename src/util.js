'use strict';
// Small shared helpers.

const DAY = 864e5;

// '2026-03-30 08:00' / '2026-03-30T08:00:00' -> '2026-03-30'
function isoDate(v) {
  if (!v) return null;
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
const toTime = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
function daysBetween(a, b) {
  if (!a || !b) return null;
  return Math.round((toTime(b) - toTime(a)) / DAY);
}
function addDays(d, n) {
  const t = new Date(toTime(d) + n * DAY);
  return t.toISOString().slice(0, 10);
}
const round1 = n => (n == null || !isFinite(n) ? null : Math.round(n * 10) / 10);
const pct = (a, b) => (b ? (a / b) * 100 : 0);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function decodeEntities(s) {
  return String(s)
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

// Decode a text file that may be UTF-8 or Windows-1252 (P6 exports are often the latter).
function decodeText(buf) {
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  if (!utf8.includes('�')) return utf8.replace(/^﻿/, '');
  return new TextDecoder('windows-1252').decode(buf);
}

module.exports = { isoDate, daysBetween, addDays, round1, pct, uid, decodeEntities, decodeText };
