// Reads payment certificates (PDF) into valuations: certificate number, assessment and certified dates, the value of
// work done to date, retention and the net amount certified to date. Text PDFs are read directly with pdf.js; scanned
// ones go through the offline text reader. Nothing leaves the computer.
(function (g) {
  const U = g.U;
  let pdfjs = null;
  async function lib() {
    if (!pdfjs) {
      pdfjs = await import(new URL('../pdf.min.mjs', document.baseURI).href);
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('../pdf.worker.min.mjs', document.baseURI).href;
    }
    return pdfjs;
  }

  // The PDF's text as lines, in reading order (words on the same baseline joined with a double space).
  async function pdfLines(doc, maxPages = 3) {
    const out = [];
    for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
      const items = (await (await doc.getPage(i)).getTextContent()).items.filter(t => t.str.trim());
      const rows = [];
      for (const t of items) {
        const y = t.transform[5];
        let r = rows.find(r => Math.abs(r.y - y) <= 2.5);
        if (!r) rows.push(r = { y, items: [] });
        r.items.push(t);
      }
      rows.sort((a, b) => b.y - a.y);
      for (const r of rows) out.push(r.items.sort((a, b) => a.transform[4] - b.transform[4]).map(t => t.str.trim()).join('  '));
    }
    return out;
  }
  // A scanned certificate: draw the first pages and read them.
  async function scanLines(doc, onMsg) {
    const out = [];
    for (let i = 1; i <= Math.min(doc.numPages, 2); i++) {
      onMsg && onMsg(`Reading the scanned page${doc.numPages > 1 ? ` ${i}` : ''}…`);
      const pg = await doc.getPage(i);
      const vp = pg.getViewport({ scale: 2.5 });
      const c = document.createElement('canvas');
      c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      out.push(...(await g.Ocr.text(c)).split('\n'));
    }
    return out;
  }

  const MONEY = /-?\(?£\s*-?\(?[\d,]+(?:\.\d{1,2})?\)?|\(?-?\d{1,3}(?:,\d{3})+(?:\.\d{2})?\)?|\(?-?\d+\.\d{2}\)?/g;
  const DATE = /\b\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+\d{4}\b/i;
  const moneyIn = s => {
    const m = String(s).replace(/\d+(\.\d+)?\s*%/g, ' ').match(MONEY);
    return m ? U.num(m[m.length - 1].replace(/[()]/g, '')) * (/^\(.*\)$/.test(m[m.length - 1].trim()) ? -1 : 1) : null;
  };
  const dateIn = s => { const m = String(s).match(DATE); return m ? U.date(m[0]) : null; };
  const hasWords = s => /[a-z]{3,}/i.test(String(s).replace(MONEY, ''));

  // Pick the figures out of the certificate's lines.
  function parse(lines, name) {
    const L = lines.map(s => String(s).replace(/\s+/g, ' ').trim()).filter(Boolean);
    const find = re => L.findIndex(s => re.test(s));
    // The amount on a labelled line, or on the line after it when the figure sits on its own line.
    const amountAt = i => {
      if (i < 0) return null;
      const v = moneyIn(L[i]);
      if (v != null) return v;
      const n = L[i + 1];
      return n != null && !hasWords(n) ? moneyIn(n) : null;
    };
    const dateAfter = re => { for (const s of L) { const m = s.match(re); if (m) { const d = dateIn(s.slice(m.index + m[0].length)); if (d) return d; } } return null; };

    const r = { name, warnings: [] };
    // Certificate number.
    const noRe = [/(?:payment|contract|interim)\s+certificate\s*(?:no|nr|number)\.?\s*[:.]?\s*(\d+)/i, /(?:application|assessment)\s*(?:no|nr|number)\.?\s*[:.]?\s*(\d+)/i,
      /recommendation\s+for\s+payment\s*(?:no|nr)\.?\s*(\d+)/i, /certificate\s*(?:no|nr|number)\.?\s*[:.]?\s*(\d+)/i, /valuation\s*(?:no|nr|number)\.?\s*[:.]?\s*(\d+)/i];
    for (const re of noRe) { const s = L.find(x => re.test(x)); if (s) { r.no = +s.match(re)[1]; break; } }
    if (r.no == null) { const m = String(name).match(/(?:no|nr|certificate|valuation|application)[\s._-]*(\d{1,3})\b/i); if (m) r.no = +m[1]; }

    // Value of work done to date (cumulative, before retention).
    const iGross = find(/total value of (the )?work(s)? (executed|done)|price for work done to date|gross valuation|value of work done to date|cumulative value|gross value to date|gross assessment/i);
    r.gross = amountAt(iGross);
    // Retention held (release lines reduce it).
    let ret = null;
    L.forEach((s, i) => {
      if (!/retention/i.test(s) || /retention\s*free/i.test(s)) return;
      const v = amountAt(i);
      if (v == null) return;
      if (/release/i.test(s)) ret = (ret || 0) - Math.abs(v);
      else if (/deduct|add\/deduct|retention\s*@|retention\s*percentage|less\s*retention|retention\s*held|retention\s*\(/i.test(s)) ret = (ret || 0) + Math.abs(v);
    });
    r.retention = ret;
    // Previously certified, and this certificate's amount (before VAT).
    const iPrev = find(/previously\s+certified|previous\s+(application|certificate|payment|valuation)s?|less\s+previous/i);
    r.previous = amountAt(iPrev);
    if (iPrev >= 0) {
      for (let i = iPrev + 1; i < L.length; i++) {
        const v = amountAt(i);
        if (v != null && /sub\s*-?\s*total|amount of this|this (certificate|application|payment|valuation)|amount (now )?due|payment now due|net (amount|payment)/i.test(L[i])) { r.thisCert = v; break; }
        if (/^(add\s+)?v\.?a\.?t|total for payment|in the sum of|i certify|recommend/i.test(L[i])) break;
      }
      // Net certified to date: the sub total just above "previously certified".
      for (let i = iPrev - 1; i >= 0 && i >= iPrev - 4; i--) if (/sub\s*-?\s*total/i.test(L[i]) && amountAt(i) != null) { r.net = amountAt(i); break; }
    }
    if (r.net == null && r.previous != null && r.thisCert != null) r.net = Math.round((r.previous + r.thisCert) * 100) / 100;
    if (r.net == null && r.gross != null) r.net = Math.round((r.gross - (r.retention || 0)) * 100) / 100;

    // Dates: assessment (or the application / invoice it answers), and the date it was signed.
    r.assessmentDate = dateAfter(/assessment\s+date|date\s+of\s+assessment|valuation\s+date|date\s+of\s+valuation/i) ||
      dateAfter(/date\s+application\s+received|application\s+(received\s+)?date|invoice\s+received\s+date|date\s+of\s+application/i);
    r.certifiedDate = dateAfter(/signed\b.*?\bdate\b/i) || dateAfter(/certified\s+(on|date)|date\s+certified|issue\s+date|date\s+of\s+issue/i) || dateAfter(/^date\b/i);
    r.dueDate = dateAfter(/payment\s+due\s+by|latest\s+date\s+for\s+payment|should\s+be\s+made\s+by|final\s+date\s+for\s+payment/i);
    if (!r.dueDate) { const i = find(/latest\s+date\s+for\s+payment/i); if (i >= 0 && L[i + 1]) r.dueDate = dateIn(L[i + 1]); }
    r.title = (L.find(s => /^(project|scheme)\s+title|^contract\s*:/i.test(s)) || '').replace(/^(project|scheme)\s+title\s*|^contract\s*:\s*/i, '').trim();

    // Checks.
    if (r.no == null) r.warnings.push('No certificate number found.');
    if (r.gross == null) r.warnings.push('No value of work done to date found.');
    if (!r.assessmentDate) r.warnings.push('No assessment date found.');
    if (r.previous != null && r.thisCert != null && r.net != null && Math.abs(r.previous + r.thisCert - r.net) > 0.05) r.warnings.push("The previous and this certificate's amounts don't add up to the total certified.");
    return r;
  }

  async function read(file, onMsg) {
    const pdf = await lib();
    const doc = await pdf.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    let lines = await pdfLines(doc);
    let scanned = false;
    if (lines.join('').replace(/\s/g, '').length < 60) { lines = await scanLines(doc, onMsg); scanned = true; }
    const r = parse(lines, file.name);
    r.scanned = scanned;
    if (scanned) r.warnings.unshift('Read from a scan: check the figures.');
    return r;
  }

  // Across a set of certificates: each one's "previously certified" should be the one before's total.
  function crossCheck(list, existing = []) {
    const byNo = new Map(existing.map(v => [v.no, U.netOf ? U.netOf(v) : v.net ?? (v.gross || 0) - (v.retention || 0)]));
    for (const r of list) if (r.no != null && r.net != null) byNo.set(r.no, r.net);
    for (const r of list) {
      if (r.no == null || r.previous == null) continue;
      const before = byNo.get(r.no - 1);
      if (r.no === 1 && Math.abs(r.previous) > 0.05) r.warnings.push('Certificate 1 shows an amount previously certified.');
      else if (before != null && Math.abs(before - r.previous) > 0.05) r.warnings.push(`Previously certified (${U.fmt.money(r.previous, { dp: 2, pound: true })}) differs from certificate ${r.no - 1} (${U.fmt.money(before, { dp: 2, pound: true })}).`);
    }
    return list;
  }

  g.Certs = { read, parse, crossCheck };
})(window);
