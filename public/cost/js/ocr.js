// Reads a screenshot of a register (CE or EW register from CEMAR or Contract Bee, a payment list…) into a table.
// Text recognition (Tesseract) runs in the browser from files served with the app: nothing is sent anywhere.
(function (g) {
  const BASE = new URL('../ocr/', document.baseURI).href;
  let workerP = null;

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('The text reader could not be loaded.'));
      document.head.appendChild(s);
    });
  }
  async function worker() {
    if (!workerP) {
      workerP = (async () => {
        if (!g.Tesseract) await loadScript(BASE + 'tesseract.min.js');
        const w = await g.Tesseract.createWorker('eng', 1, { workerPath: BASE + 'worker.min.js', corePath: BASE, langPath: BASE, gzip: true, workerBlobURL: false });
        // Treat the image as one block of lines: keeps each word where it is, which is what a table needs.
        await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
        return w;
      })();
      workerP.catch(() => { workerP = null; });
    }
    return workerP;
  }

  // Screenshots have small text; enlarge to about 2x, grey, and dark text on a light background.
  async function prepare(blob) {
    const bmp = await createImageBitmap(blob);
    const scale = bmp.width < 2200 ? Math.min(3, 2400 / bmp.width) : 1;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(bmp, 0, 0, c.width, c.height);
    const img = x.getImageData(0, 0, c.width, c.height), d = img.data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) { const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; d[i] = d[i + 1] = d[i + 2] = v; sum += v; }
    if (sum / (d.length / 4) < 128) for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255 - d[i]; // dark mode
    x.putImageData(img, 0, 0);
    return { canvas: c, scale };
  }

  const median = a => { const s = [...a].sort((p, q) => p - q); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  const HEAD = /\b(ref|reference|no\.?|id|title|description|subject|status|stage|date|notified|raised|value|amount|quot\w*|implement\w*|forecast|budget|impact|days|clause|section|owner|mitigation|action|by|price|gross|net|retention|month)\b/i;

  // Words with positions -> rows -> cells -> columns.
  function toTable(words) {
    words = words.filter(w => w.text.trim() && w.confidence > 15);
    if (!words.length) return [];
    const h = median(words.map(w => w.y1 - w.y0)) || 10;
    // Rows: words whose middles are within half a line of each other.
    const byY = [...words].sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1));
    const rows = [];
    for (const w of byY) {
      const mid = (w.y0 + w.y1) / 2, r = rows[rows.length - 1];
      if (r && Math.abs(mid - r.mid) < h * 0.6) { r.words.push(w); r.mid = (r.mid * (r.words.length - 1) + mid) / r.words.length; } else rows.push({ mid, words: [w] });
    }
    // Cells: words in a row closer than about one character height belong together.
    for (const r of rows) {
      r.y0 = Math.min(...r.words.map(w => w.y0)); r.y1 = Math.max(...r.words.map(w => w.y1));
      r.words.sort((a, b) => a.x0 - b.x0);
      r.cells = [];
      for (const w of r.words) {
        const c = r.cells[r.cells.length - 1];
        if (c && w.x0 - c.x1 < h * 1.1) { c.text += ' ' + w.text; c.x1 = w.x1; } else r.cells.push({ text: w.text, x0: w.x0, x1: w.x1 });
      }
    }
    // Columns from the heading row: the row with the most heading words near the top.
    let head = null, best = 0;
    rows.slice(0, 8).forEach(r => { const n = r.cells.filter(c => HEAD.test(c.text)).length; if (n > best && r.cells.length >= 2) { best = n; head = r; } });
    if (!head || best < 2) head = rows.reduce((m, r) => (r.cells.length > (m?.cells.length || 0) ? r : m), null);
    const cols = head.cells.map(c => ({ x0: c.x0, x1: c.x1, title: c.text }));
    // Text sits from its heading's left edge up to the next heading; figures line up under their heading's right edge.
    const colOf = cell => {
      if (isNumberish(cell.text)) {
        let bi = -1, bd = Infinity;
        cols.forEach((c, i) => { const d = Math.abs(c.x1 - cell.x1); if (d < bd) { bd = d; bi = i; } });
        if (bi >= 0 && bd < h * 4) return bi;
      }
      let i = 0;
      while (i + 1 < cols.length && cell.x0 >= cols[i + 1].x0 - h * 0.6) i++;
      return i;
    };
    const out = [cols.map(c => c.title)];
    const boxes = [];
    let last = null, lastBoxes = null;
    for (const r of rows.slice(rows.indexOf(head) + 1)) {
      const vals = cols.map(() => ''), bx = cols.map(() => null);
      for (const c of r.cells) {
        const i = colOf(c);
        vals[i] = vals[i] ? `${vals[i]} ${c.text}` : c.text;
        bx[i] = bx[i] ? { x0: Math.min(bx[i].x0, c.x0), x1: Math.max(bx[i].x1, c.x1), y0: Math.min(bx[i].y0, r.y0), y1: Math.max(bx[i].y1, r.y1) } : { x0: c.x0, x1: c.x1, y0: r.y0, y1: r.y1 };
      }
      // A line with nothing in the first column continues the row above (a wrapped title).
      if (!vals[0] && last) { vals.forEach((v, i) => { if (v) last[i] = last[i] ? `${last[i]} ${v}` : v; }); continue; }
      out.push(vals); boxes.push(bx); last = vals; lastBoxes = bx;
    }
    return { rows: out.map(row => row.map(tidy)), boxes };
  }
  const isNumberish = s => /\d/.test(s) && /^[£$€]?\s?-?[£$€]?[\dOolIS,.\s()-]+$/.test(s.trim());

  // Common misreads in figures and dates: O for 0, l or I for 1, S for 5, stray spaces in numbers.
  function tidy(s) {
    s = s.replace(/\s+/g, ' ').trim();
    if (isNumberish(s) && !/^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(s)) {
      s = s.replace(/[Oo]/g, '0').replace(/[lI]/g, '1').replace(/S/g, '5').replace(/(\d)\s+(?=[\d,.])/g, '$1').replace(/,\s+/g, ',');
      // "45.802.31": every full stop but the last is a thousands separator.
      const dots = (s.match(/\./g) || []).length;
      if (dots > 1) { let k = 0; s = s.replace(/\./g, () => (++k < dots ? ',' : '.')); }
    }
    return s;
  }

  async function read(blobs, onMsg) {
    const w = await worker();
    const tables = [];
    for (const [i, b] of blobs.entries()) {
      onMsg && onMsg(`Reading screenshot${blobs.length > 1 ? ` ${i + 1} of ${blobs.length}` : ''}…`);
      const { canvas, scale } = await prepare(b);
      const { data } = await w.recognize(canvas, {}, { blocks: true });
      const words = [];
      for (const bl of data.blocks || []) for (const p of bl.paragraphs || []) for (const l of p.lines || []) for (const wd of l.words || []) {
        words.push({ text: wd.text, confidence: wd.confidence, x0: wd.bbox.x0 / scale, x1: wd.bbox.x1 / scale, y0: wd.bbox.y0 / scale, y1: wd.bbox.y1 / scale });
      }
      const t = toTable(words);
      // Second look at each figure: read it on its own, allowing only digits and money signs.
      const money = t.rows[0]?.map((hd, i) => /value|amount|quot|implement|forecast|budget|price|gross|net|retention|total|£/i.test(hd) || t.rows.slice(1).filter(r => isNumberish(r[i] || '')).length > (t.rows.length - 1) / 2) || [];
      const cells = [];
      t.boxes.forEach((bx, ri) => bx.forEach((b, ci) => { if (b && money[ci] && isNumberish(t.rows[ri + 1][ci])) cells.push([ri + 1, ci, b]); }));
      if (cells.length) {
        onMsg && onMsg('Checking the figures…');
        await w.setParameters({ tessedit_char_whitelist: '£$€0123456789,.-()', tessedit_pageseg_mode: '7' });
        for (const [ri, ci, b] of cells) {
          const pad = (b.y1 - b.y0) * 0.35;
          const rect = { left: Math.max(0, (b.x0 - pad) * scale), top: Math.max(0, (b.y0 - pad) * scale), width: (b.x1 - b.x0 + pad * 2) * scale, height: (b.y1 - b.y0 + pad * 2) * scale };
          const r = await w.recognize(canvas, { rectangle: rect });
          const v = tidy(r.data.text || '');
          if (isNumberish(v) && r.data.confidence >= 50) t.rows[ri][ci] = v;
        }
        await w.setParameters({ tessedit_char_whitelist: '', tessedit_pageseg_mode: '6' });
      }
      tables.push(t.rows);
    }
    // Several screenshots of one long register: keep the first heading row, drop repeats.
    const first = tables.find(t => t.length) || [];
    const rows = [first[0] || [], ...tables.flatMap(t => t.slice(1))];
    const seen = new Set();
    const body = rows.slice(1).filter(r => { const k = r.join('|'); if (seen.has(k) || k === rows[0].join('|')) return false; seen.add(k); return true; });
    return [rows[0], ...body].map(r => r.join('\t')).join('\n');
  }

  // The text of a whole page (a scanned certificate), line by line.
  async function text(canvas) {
    const w = await worker();
    await w.setParameters({ tessedit_pageseg_mode: '4' });
    try { return (await w.recognize(canvas)).data.text || ''; } finally { await w.setParameters({ tessedit_pageseg_mode: '6' }); }
  }

  g.Ocr = { read, toTable, text };
})(window);
