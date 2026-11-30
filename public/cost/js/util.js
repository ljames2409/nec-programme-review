// Shared helpers: parsing money/dates from pasted screens, formatting, date maths.
// Works in the browser (window.U) and in Node (globalThis.U) for the check scripts.
(function (g) {
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  const pad = n => String(n).padStart(2, '0');
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = o => (o == null ? o : JSON.parse(JSON.stringify(o)));
  const sum = (arr, f) => (arr || []).reduce((a, x) => a + (Number(f(x)) || 0), 0);

  // "£1,234.56", "-£5,000.00", "(1,234)", "1,234-", "TBC" -> number | null
  function num(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    let s = String(v).trim();
    if (!s || /^(n\/?a|tbc|tba|nil|none|[-–—]+)$/i.test(s)) return null;
    let neg = false;
    if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
    if (/^[£$€]?\s*[-−–]/.test(s) || /[-−–]\s*$/.test(s)) neg = true;
    const m = s.replace(/[^0-9.]/g, '');
    if (!m || m === '.') return null;
    const n = parseFloat(m);
    if (!isFinite(n)) return null;
    return neg ? -n : n;
  }

  function isoOf(y, m, d) {
    if (!(y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1) return null;
    return `${y}-${pad(m)}-${pad(d)}`;
  }
  const fullYear = y => { y = +y; return y < 100 ? 2000 + y : y; };
  const monthIdx = s => {
    const i = MONTHS.findIndex(m => String(s).slice(0, 3).toLowerCase() === m.toLowerCase());
    return i < 0 ? null : i + 1;
  };

  // Accepts 14/11/25, 14/11/2025, 2025-11-14, 14 Nov 2025, 14-Nov-25, Nov 25 (-> 1st), Excel serials.
  function date(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date) return isoOf(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
    const s = String(v).trim();
    if (/^\d{5}(\.\d+)?$/.test(s)) {
      const n = Math.floor(+s);
      if (n < 20000 || n > 80000) return null;
      const d = new Date(Date.UTC(1899, 11, 30) + n * 864e5);
      return isoOf(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    }
    let m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return isoOf(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})\b/))) return isoOf(fullYear(m[3]), +m[2], +m[1]);
    if ((m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s\-]+([A-Za-z]{3,})[\s\-,]+(\d{2,4})\b/))) {
      const mo = monthIdx(m[2]);
      return mo ? isoOf(fullYear(m[3]), mo, +m[1]) : null;
    }
    if ((m = s.match(/^([A-Za-z]{3,})\s+(\d{1,2}),?\s+(\d{4})$/))) {
      const mo = monthIdx(m[1]);
      return mo ? isoOf(+m[3], mo, +m[2]) : null;
    }
    if ((m = s.match(/^([A-Za-z]{3,})[\s\-']+(\d{2,4})$/))) {
      const mo = monthIdx(m[1]);
      return mo ? isoOf(fullYear(m[2]), mo, 1) : null;
    }
    if ((m = s.match(/^(\d{1,2})[/.\-](\d{4})$/))) return isoOf(+m[2], +m[1], 1);
    return null;
  }
  const month = v => { const d = date(v); return d ? d.slice(0, 7) : null; };

  const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d || 1)); };
  const fromDate = dt => isoOf(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  const addDays = (s, n) => fromDate(new Date(toDate(s).getTime() + n * 864e5));
  const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);
  const weeksBetween = (a, b) => daysBetween(a, b) / 7;
  const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  function addMonths(mk, n) {
    let [y, m] = mk.split('-').map(Number);
    m += n;
    y += Math.floor((m - 1) / 12);
    m = (((m - 1) % 12) + 12) % 12 + 1;
    return `${y}-${pad(m)}`;
  }
  function monthRange(a, b) {
    const out = [];
    for (let m = a; m <= b && out.length < 600; m = addMonths(m, 1)) out.push(m);
    return out;
  }
  function today() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  const ordinal = d => d + (d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th');

  const parts = s => s.split('-').map(Number);
  const fmt = {
    // Whole pounds by default; negatives in brackets like the Excel reports.
    money(n, o = {}) {
      if (n == null || n === '' || isNaN(n)) return o.blank ?? '-';
      const dp = o.dp ?? 0;
      const r = Math.abs(n) < (dp ? 0.005 : 0.5) ? 0 : Number(n);
      if (r === 0) return o.zero ?? '-';
      const s = Math.abs(r).toLocaleString('en-GB', { minimumFractionDigits: dp, maximumFractionDigits: dp });
      const p = o.pound ? '£' : '';
      return r < 0 ? (o.minus ? `-${p}${s}` : `(${p}${s})`) : p + s;
    },
    input(n) { return n == null || n === '' ? '' : Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); },
    pct(n, dp = 2) { return n == null || !isFinite(n) ? '-' : (n * 100).toFixed(dp) + '%'; },
    dLong(s) { if (!s) return '-'; const [y, m, d] = parts(s); return `${pad(d)} ${MONTHS_LONG[m - 1]} ${y}`; },
    dMed(s) { if (!s) return '-'; const [y, m, d] = parts(s); return `${pad(d)} ${MONTHS[m - 1]} ${y}`; },
    dShort(s) { if (!s) return '-'; const [y, m, d] = parts(s); return `${pad(d)}/${pad(m)}/${String(y).slice(2)}`; },
    dOrd(s) { if (!s) return '-'; const [y, m, d] = parts(s); return `${ordinal(d)} ${MONTHS_LONG[m - 1]} ${y}`; },
    mon(mk) { if (!mk) return '-'; const [y, m] = parts(mk); return `${MONTHS[m - 1]} ${String(y).slice(2)}`; },
    monDash(mk) { if (!mk) return '-'; const [y, m] = parts(mk); return `${MONTHS[m - 1]}-${String(y).slice(2)}`; },
    wks(n, dp = 0) { return n == null || !isFinite(n) ? '-' : `${n.toFixed(dp)} Wks`; }
  };

  // CE / EW references: "CE-1", "CE 001", "CEN-0001" all share key "n1".
  function refNum(ref) {
    const m = String(ref ?? '').match(/(\d+)(?!.*\d)/);
    return m ? parseInt(m[1], 10) : null;
  }
  function refKey(ref) {
    const n = refNum(ref);
    return n != null ? 'n' + n : 's' + String(ref ?? '').toUpperCase().replace(/\s+/g, '');
  }
  function fmtRef(ref, prefix, style) {
    if (!style || style === 'source') return ref ?? '';
    const n = refNum(ref);
    if (n == null) return ref ?? '';
    return `${prefix}-${String(n).padStart(style.length, '0')}`;
  }
  // [CE-13, CE-14, CE-15, CE-17] -> "CE-13 to CE-15 and CE-17"
  function compressRefs(items) {
    const sorted = items.filter(Boolean).slice().sort((a, b) => (a.n ?? 1e9) - (b.n ?? 1e9));
    const groups = [];
    for (const it of sorted) {
      const last = groups[groups.length - 1];
      if (last && it.n != null && last.end.n != null && it.n === last.end.n + 1) last.end = it;
      else groups.push({ start: it, end: it });
    }
    const words = groups.flatMap(gp => {
      if (gp.start === gp.end) return [gp.start.label];
      if (gp.end.n - gp.start.n === 1) return [gp.start.label, gp.end.label];
      return [`${gp.start.label} to ${gp.end.label}`];
    });
    return joinAnd(words);
  }
  function joinAnd(words) {
    if (words.length <= 1) return words.join('');
    return words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1];
  }

  g.U = {
    MONTHS, MONTHS_LONG, pad, uid, esc, clone, sum, num, date, month, toDate, fromDate, addDays, daysBetween,
    weeksBetween, daysInMonth, addMonths, monthRange, today, fmt, refNum, refKey, fmtRef, compressRefs, joinAnd
  };
})(typeof window !== 'undefined' ? window : globalThis);
