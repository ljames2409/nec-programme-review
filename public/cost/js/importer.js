// "Clone the screen": turn whatever was copied from CEMAR / Contract Bee / Excel into register rows.
// Copying a web table puts an HTML <table> on the clipboard; Excel puts HTML and tab-separated text.
// We read either, find the header row, guess which column is which, and merge by reference.
(function (g) {
  const U = g.U, NEC = g.NEC;

  const REF_RE = /^(ce|cen|ew|ewn|pmi)?\s*(ref(erence)?|no\.?|number|id|#)$/i;

  const TYPES = {
    ces: {
      label: 'Compensation events',
      keyField: 'ref',
      fields: [
        { k: 'ref', label: 'CE ref', req: true, re: REF_RE },
        { k: 'implementedDate', label: 'Date implemented', type: 'date', re: /implement\w*\s*date|date\s*(of\s*)?implement|accept\w*\s*date/i, ifDates: /^implement(ed|ation)?$/i },
        { k: 'dateNotified', label: 'Date notified', type: 'date', re: /notif\w*.*date|date.*notif|date\s*raised|raised\s*(on|date)|^date$|created/i },
        { k: 'timeImpact', label: 'Impact on Completion (days)', re: /impact|delay|days|completion|programme|time/i, not: /date\s*(of|notif)|notif/i },
        { k: 'quotation', label: "Contractor's quotation", type: 'money', re: /quot|submitted|contractor.*(value|amount|price)|proposed/i, not: /%|saving|status|date|required|due\b|weeks|\bby\b/i },
        { k: 'implemented', label: 'Implemented value', type: 'money', re: /implement|accepted\s*(value|amount)|agreed\s*(value|amount)|assessed|pm.*(assess|value)|final\s*value/i, not: /%|date|status/i },
        { k: 'forecastManual', label: 'Forecast / budget', type: 'money', re: /forecast|budget|estimate|anticipated/i, not: /%|date|status/i },
        { k: 'price', label: 'Price (new CEs only)', type: 'money', re: /^(price|value|amount)$/i },
        { k: 'status', label: 'Status', re: /status|stage|state/i },
        { k: 'notifiedBy', label: 'Notified by', re: /notified\s*by|raised\s*by|originator|^from$|^party$|author|created\s*by/i, prefer: /^from$|^party$/i },
        { k: 'description', label: 'Description / title', re: /title|description|subject|summary|^name$|^event$/i },
        { k: 'clause', label: 'Clause', re: /clause|60\.|event\s*type|^type$/i },
        { k: 'section', label: 'Section', re: /section|area|workstream|location/i },
        { k: 'narrative', label: 'Narrative / comments', re: /narrative|comment|notes?|remarks|detail/i }
      ]
    },
    ews: {
      label: 'Early warnings',
      keyField: 'ref',
      fields: [
        { k: 'ref', label: 'EW ref', req: true, re: REF_RE },
        // A reply (or closed) date means the early warning has been dealt with. "Reply due" is a deadline, not a reply.
        { k: 'replyDate', label: 'Reply / closed date', type: 'date', re: /repl(y|ied)|respon\w*\s*(date|on)|date\s*(of\s*)?(reply|response)|closed\s*(on|date)|date\s*closed|resolved\s*(on|date)/i, not: /due|required|requested|deadline|by\s*date|target/i },
        { k: 'date', label: 'Date notified', type: 'date', re: /^communicated$|date|raised|created|notified\s*on/i, not: /repl(y|ied)|respon|closed|resolved|due|deadline|target/i },
        { k: 'raisedBy', label: 'Raised by', re: /notified\s*by|raised\s*by|originator|^from$|author|created\s*by/i },
        { k: 'status', label: 'Status', re: /status|stage|state|open/i },
        { k: 'description', label: 'Description / title', re: /title|description|subject|summary|^name$|risk/i },
        { k: 'mitigation', label: 'Mitigation / actions', re: /mitigat|action|comment|notes?|response|repl(y|ied)\s*(desc|text|detail|comment)/i, not: /date|due|\bon$/i }
      ]
    },
    valuations: {
      label: 'Payments / valuations',
      keyField: 'no',
      fields: [
        { k: 'no', label: 'Valuation / certificate no.', req: true, re: /^(val\w*|cert\w*|payment|application|assessment)?\s*(no\.?|number|ref|#|id)$|^no\.?$/i },
        { k: 'certifiedDate', label: 'Certified date', type: 'date', re: /certif\w*\s*date|date\s*certif|issued|cert.*date/i },
        { k: 'assessmentDate', label: 'Assessment date', type: 'date', re: /assess\w*\s*date|valuation\s*date|^date$|due\s*date|period/i },
        { k: 'gross', label: 'Gross / Price for Work Done to Date', type: 'money', re: /gross|price\s*for\s*work|pwdd|cumulative|to\s*date|valuation\s*(value|amount)|total/i, not: /date|net|retention|this\s*(period|month)/i },
        { k: 'retention', label: 'Retention', type: 'money', re: /retention/i, not: /date/i },
        { k: 'net', label: 'Net valuation to date', type: 'money', re: /^net|net\s*(valuation|amount|to\s*date)/i, not: /date|this\s*(period|month)/i },
        { k: 'notes', label: 'Notes', re: /notes?|comment|remarks/i }
      ]
    },
    cashflow: {
      label: 'Cashflow',
      keyField: 'month',
      fields: [
        { k: 'month', label: 'Month', type: 'month', req: true, re: /month|period|date|due/i },
        { k: 'budget', label: 'Budget (monthly)', type: 'money', re: /budget|baseline|tender|original/i, not: /cumul/i },
        { k: 'forecast', label: 'Forecast (monthly)', type: 'money', re: /forecast|current|revised|defined\s*cost|final\s*account/i, not: /cumul/i }
      ]
    }
  };

  const clean = s => String(s ?? '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

  function tablesFromHtml(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const out = [];
    doc.querySelectorAll('table').forEach(tb => {
      const rows = [];
      for (const tr of tb.rows) {
        const cells = [];
        for (const td of tr.cells) {
          const span = Math.min(+td.getAttribute('colspan') || 1, 50);
          cells.push(clean(td.textContent));
          for (let i = 1; i < span; i++) cells.push('');
        }
        if (cells.some(c => c)) rows.push(cells);
      }
      if (rows.length) out.push(rows);
    });
    return out;
  }

  function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') q = false;
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(clean(cell)); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(clean(cell)); cell = '';
        if (row.some(c => c)) rows.push(row);
        row = [];
      } else cell += ch;
    }
    row.push(clean(cell));
    if (row.some(c => c)) rows.push(row);
    return rows;
  }

  function tablesFromText(text) {
    const lines = String(text || '').split(/\r?\n/).filter(l => l.trim());
    if (!lines.length) return [];
    if (lines.some(l => l.includes('\t'))) return [lines.map(l => l.split('\t').map(clean))];
    return [parseCsv(text)];
  }

  const looksNumeric = s => /^[£$€(\-−]?\s*[\d,.]+\)?%?$/.test(s) || !!U.date(s);

  // Find the header row (most text-like cells in the first 15 rows) and the data under it.
  function pickTable(tables) {
    if (!tables.length) return null;
    const best = tables.slice().sort((a, b) => b.length * Math.max(...b.map(r => r.length)) - a.length * Math.max(...a.map(r => r.length)))[0];
    let hi = 0, hiScore = -1;
    best.slice(0, 15).forEach((r, i) => {
      const score = r.filter(c => c && !looksNumeric(c)).length;
      if (score > hiScore) { hiScore = score; hi = i; }
    });
    const width = Math.max(...best.map(r => r.length));
    const headers = [];
    const seen = {};
    for (let i = 0; i < width; i++) {
      let h = best[hi][i] || `Column ${i + 1}`;
      if (seen[h]) h = `${h} (${++seen[h]})`; else seen[h] = 1;
      headers.push(h);
    }
    const rows = best.slice(hi + 1).map(r => headers.map((_, i) => r[i] ?? ''));
    return { headers, rows };
  }

  // With several sheets/tables, choose the sheet and header row whose headings best match this register.
  function bestTable(type, tables) {
    if (!type || !TYPES[type]) return pickTable(tables);
    let best = null;
    for (const t of tables) {
      const width = Math.max(...t.map(r => r.length));
      for (let hi = 0; hi < Math.min(25, t.length - 1); hi++) {
        const headers = [];
        const seen = {};
        for (let i = 0; i < width; i++) {
          let h = t[hi][i] || `Column ${i + 1}`;
          if (seen[h]) h = `${h} (${++seen[h]})`; else seen[h] = 1;
          headers.push(h);
        }
        const map = guessMap(type, headers);
        const score = Object.keys(map).length + (map[TYPES[type].keyField] ? 5 : 0);
        const rows = t.slice(hi + 1).map(r => headers.map((_, i) => r[i] ?? ''));
        if (!best || score > best.score || (score === best.score && rows.length > best.rows.length)) best = { score, headers, rows };
      }
    }
    return best && best.score > 5 ? { headers: best.headers, rows: best.rows } : pickTable(tables);
  }

  function parse({ html, text }, type) {
    let tables = html && /<table/i.test(html) ? tablesFromHtml(html) : [];
    if (!tables.length) tables = tablesFromText(text);
    return bestTable(type, tables);
  }

  // ---- Excel (.xlsx) reader: an .xlsx is a zip of XML files; read every worksheet as a table. ----
  async function unzip(buf) {
    const dv = new DataView(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Not a valid .xlsx file');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const dec = new TextDecoder();
    const files = {};
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commLen = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = dec.decode(new Uint8Array(buf, p + 46, nameLen));
      files[name] = { method, csize, local };
      p += 46 + nameLen + extraLen + commLen;
    }
    async function read(name) {
      const f = files[name];
      if (!f) return null;
      const start = f.local + 30 + dv.getUint16(f.local + 26, true) + dv.getUint16(f.local + 28, true);
      const data = new Uint8Array(buf, start, f.csize);
      if (f.method === 0) return dec.decode(data);
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(stream).text();
    }
    return { names: Object.keys(files), read };
  }

  const colIndex = ref => {
    const letters = String(ref).replace(/\d+/g, '');
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  };

  async function readXlsx(buf) {
    const z = await unzip(buf);
    const xml = s => new DOMParser().parseFromString(s, 'application/xml');
    const shared = [];
    const ss = await z.read('xl/sharedStrings.xml');
    if (ss) for (const si of xml(ss).getElementsByTagName('si')) shared.push([...si.getElementsByTagName('t')].map(t => t.textContent).join(''));
    const sheetNames = z.names.filter(n => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort();
    const tables = [];
    for (const name of sheetNames) {
      const doc = xml(await z.read(name));
      const rows = [];
      for (const row of doc.getElementsByTagName('row')) {
        const cells = [];
        let next = 0;
        for (const c of row.getElementsByTagName('c')) {
          const i = c.getAttribute('r') ? colIndex(c.getAttribute('r')) : next;
          next = i + 1;
          const t = c.getAttribute('t');
          const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
          let val;
          if (t === 's') val = shared[+v] ?? '';
          else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map(x => x.textContent).join('');
          else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
          else val = v;
          while (cells.length < i) cells.push('');
          cells[i] = clean(val);
        }
        if (cells.some(x => x)) rows.push(cells);
      }
      if (rows.length) tables.push(rows);
    }
    return tables;
  }

  // Read an exported file: .xlsx / .xlsm, or .csv / .txt.
  function decodeText(buf) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
  }

  async function parseFile(file, type) {
    const name = file.name.toLowerCase();
    if (/\.(xlsx|xlsm)$/.test(name)) return bestTable(type, await readXlsx(await file.arrayBuffer()));
    if (/\.xls$/.test(name)) throw new Error('This is an old-style .xls file. Open it in Excel and "Save As" .xlsx (or .csv), then import that.');
    return bestTable(type, tablesFromText(decodeText(await file.arrayBuffer())));
  }

  // rows (optional): the data under the headers, so a column of dates is never taken as money (CEMAR's "Implemented").
  function guessMap(type, headers, saved, rows) {
    const DATE_RE = /^\s*(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{4}-\d{2}-\d{2})\b/;
    const dateCol = h => {
      const i = headers.indexOf(h);
      if (!rows || i < 0) return false;
      const vals = rows.map(r => String(r[i] ?? '').trim()).filter(v => v && !/^content unavailable$/i.test(v)).slice(0, 60);
      return vals.length > 0 && vals.filter(v => DATE_RE.test(v)).length / vals.length >= 0.6;
    };
    const fits = saved && Object.values(saved).every(h => !h || headers.includes(h));
    const map = fits ? { ...saved } : {};
    for (const fd of TYPES[type].fields) {
      if (map[fd.k] && ((fd.not && fd.not.test(map[fd.k])) || (fd.type === 'money' && dateCol(map[fd.k])))) delete map[fd.k];
    }
    const used = new Set(Object.values(map).filter(Boolean));
    for (const f of TYPES[type].fields) {
      if (f.k in map) continue;
      const ok = x => !used.has(x) && !(f.not && f.not.test(x)) && !(f.type === 'money' && dateCol(x)) &&
        (f.re.test(x) || (f.ifDates && f.ifDates.test(x) && dateCol(x)));
      const h = (f.prefer && headers.find(x => f.prefer.test(x) && ok(x))) || headers.find(ok);
      if (h) { map[f.k] = h; used.add(h); }
    }
    return map;
  }

  function convert(f, raw) {
    // CEMAR shows "Content unavailable" where it hides the text: treat it as blank.
    if (raw == null || clean(raw) === '' || /^content unavailable$/i.test(clean(raw))) return null;
    if (f.type === 'money') return /^\s*\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\s*$/.test(String(raw)) ? null : U.num(raw);
    if (f.type === 'date') return U.date(raw);
    if (f.type === 'month') return U.month(raw);
    return clean(raw);
  }

  // Turn parsed rows into objects using the column map; drop totals/blank lines.
  function mapRows(type, parsed, map, statusMap) {
    const def = TYPES[type];
    const idx = Object.fromEntries(Object.entries(map).filter(([, h]) => h).map(([k, h]) => [k, parsed.headers.indexOf(h)]));
    const out = [];
    for (const r of parsed.rows) {
      const o = {};
      for (const f of def.fields) if (idx[f.k] >= 0) o[f.k] = convert(f, r[idx[f.k]]);
      const key = o[def.keyField];
      if (key == null || key === '') continue;
      if ((type === 'ces' || type === 'ews') && U.refNum(key) == null) continue;
      if (type === 'valuations') { o.no = U.num(o.no); if (o.no == null) continue; }
      if (type === 'ces' && 'status' in o) {
        o.rawStatus = o.status;
        o.status = statusMap?.[o.status ?? ''] || NEC.guessCeStatus(o.status);
      }
      if (type === 'ews' && 'status' in o) o.status = NEC.guessEwStatus(o.status);
      if (type === 'ews' && o.replyDate) o.status = 'Closed';
      if (type === 'ces' && o.timeImpact != null) o.timeImpact = String(o.timeImpact);
      // CEMAR names the event type "(1) PM instruction changing the Scope": the reports show it as "60.1 (1)".
      if (type === 'ces' && o.clause) { const m = String(o.clause).match(/^\s*\((\d{1,2})\)/); if (m) o.clause = `60.1 (${m[1]})`; }
      out.push(o);
    }
    return out;
  }

  const keyOf = (type, o) =>
    type === 'valuations' ? 'v' + o.no : type === 'cashflow' ? 'm' + o.month : U.refKey(o.ref);

  // Preview what an import would do without changing anything.
  function plan(p, type, rows) {
    const list = type === 'cashflow' ? (p.cashflow.rows || []) : (p[type] || []);
    const byKey = new Map(list.map(x => [x.key || keyOf(type, x), x]));
    const res = { add: [], update: [], same: 0 };
    for (let r of rows) {
      const k = keyOf(type, r);
      const cur = byKey.get(k);
      if (type === 'ces' && 'price' in r) {
        const { price, ...rest } = r;
        if (!cur && price != null && rest.forecastManual == null) rest.forecastManual = price;
        r = rest;
      }
      if (!cur) { res.add.push(r); continue; }
      const changed = Object.keys(r).filter(f => r[f] != null && r[f] !== '' && JSON.stringify(cur[f]) !== JSON.stringify(r[f]));
      if (changed.length) res.update.push({ cur, r, changed });
      else res.same++;
    }
    return res;
  }

  function apply(p, type, rows, source) {
    const pl = plan(p, type, rows);
    const now = new Date().toISOString();
    const list = type === 'cashflow' ? p.cashflow.rows : p[type];
    for (const u of pl.update) {
      for (const f of u.changed) u.cur[f] = u.r[f];
      if (type === 'ces' || type === 'ews') u.cur.key = keyOf(type, u.cur);
      u.cur.updatedAt = now;
    }
    for (const r of pl.add) {
      const base = type === 'ces'
        ? { status: 'Notified', forecastManual: null, quotation: null, implemented: null }
        : type === 'ews' ? { status: 'Open' } : {};
      list.push({ id: U.uid(), ...base, ...r, key: keyOf(type, r), source, updatedAt: now });
    }
    if (type === 'cashflow') list.sort((a, b) => (a.month < b.month ? -1 : 1));
    if (type === 'valuations') list.sort((a, b) => a.no - b.no);
    return { added: pl.add.length, updated: pl.update.length, same: pl.same };
  }

  g.Importer = { TYPES, parse, parseFile, readXlsx, parseCsv, guessMap, mapRows, plan, apply, keyOf };
})(typeof window !== 'undefined' ? window : globalThis);
