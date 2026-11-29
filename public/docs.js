// Reads contract documents in the browser and returns their text page by page.
// PDFs use Mozilla pdf.js; Word files are unzipped and their text extracted. Nothing is uploaded anywhere.
(function (g) {
  let pdfjs = null;
  async function loadPdfJs() {
    if (!pdfjs) {
      pdfjs = await import(new URL('pdf.min.mjs', document.baseURI).href);
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', document.baseURI).href;
    }
    return pdfjs;
  }

  async function pdfPages(buf, onProgress) {
    const lib = await loadPdfJs();
    const task = lib.getDocument({ data: new Uint8Array(buf) });
    const doc = await task.promise;
    const pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      pages.push(tc.items.map(it => (it.str || '') + (it.hasEOL ? '\n' : ' ')).join(''));
      if (onProgress && i % 10 === 0) onProgress(`Reading page ${i} of ${doc.numPages}…`);
    }
    try { await (task.destroy ? task.destroy() : doc.cleanup?.()); } catch { /* best effort */ }
    return pages;
  }

  async function unzipEntry(buf, wanted) {
    const dv = new DataView(buf);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('Not a valid Word file');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const dec = new TextDecoder();
    for (let n = 0; n < count && dv.getUint32(p, true) === 0x02014b50; n++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = dec.decode(new Uint8Array(buf, p + 46, nl));
      if (name === wanted) {
        const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
        const data = new Uint8Array(buf, start, csize);
        if (method === 0) return dec.decode(data);
        return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      }
      p += 46 + nl + el + cl;
    }
    return null;
  }

  async function docxPages(buf) {
    const xml = await unzipEntry(buf, 'word/document.xml');
    if (!xml) throw new Error('Could not read the Word document');
    const text = xml.replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*\/>/g, '\n').replace(/<\/w:p>/g, '\n').replace(/<\/w:tc>/g, ' | ')
      .replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
    // Word has no fixed pages; split into sections of roughly a page for references.
    const pages = [];
    let cur = '';
    for (const para of text.split('\n')) { cur += para + '\n'; if (cur.length > 3500) { pages.push(cur); cur = ''; } }
    if (cur.trim()) pages.push(cur);
    return pages;
  }

  async function extract(file, onProgress) {
    const name = file.name.toLowerCase();
    const buf = await file.arrayBuffer();
    if (name.endsWith('.pdf')) return pdfPages(buf, onProgress);
    if (name.endsWith('.docx') || name.endsWith('.docm')) return docxPages(buf);
    if (/\.(txt|md|csv)$/.test(name)) return [new TextDecoder().decode(buf)];
    if (name.endsWith('.doc')) throw new Error(`${file.name}: old .doc files can't be read. Save it as .docx or PDF.`);
    throw new Error(`${file.name}: upload PDF, Word (.docx) or text files.`);
  }

  // A PDF programme: every piece of text with its position, so the activity table can be rebuilt.
  async function layout(file, onProgress) {
    const lib = await loadPdfJs();
    const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
    const doc = await task.promise;
    const r = v => Math.round(v * 10) / 10;
    const pages = [];
    let chars = 0;
    for (let i = 1; i <= doc.numPages; i++) {
      const tc = await (await doc.getPage(i)).getTextContent();
      const items = tc.items.filter(t => t.str && t.str.trim()).map(t => ({ s: t.str, x: r(t.transform[4]), y: r(t.transform[5]), w: r(t.width) }));
      chars += items.length;
      pages.push({ items });
      if (onProgress && i % 5 === 0) onProgress(`Reading page ${i} of ${doc.numPages}…`);
    }
    try { await task.destroy(); } catch { /* best effort */ }
    if (!chars) throw new Error(`${file.name} has no readable text (it may be a scanned image). Ask for a PDF printed from the planning software, or the native file.`);
    return { name: file.name, pages };
  }

  g.Docs = { extract, layout };
})(window);
