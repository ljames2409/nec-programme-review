'use strict';
// Read any programme file into the normalised model (or a PDF for Claude to read directly).
const fs = require('fs');
const path = require('path');
const os = require('os');
const { parseXer } = require('./xer');
const { parseMspXml } = require('./mspxml');
const { mppToXml } = require('../convert');

async function readProgramme(filePath, originalName) {
  const ext = (originalName || filePath).toLowerCase().split('.').pop();
  const buf = fs.readFileSync(filePath);
  if (ext === 'xer') return { programme: parseXer(buf) };
  if (ext === 'xml') return { programme: parseMspXml(buf) };
  if (ext === 'mpp') {
    const out = path.join(os.tmpdir(), `prog-${Date.now()}.xml`);
    await mppToXml(filePath, out);
    try {
      const p = parseMspXml(fs.readFileSync(out));
      p.source = 'mpp';
      return { programme: p };
    } finally { try { fs.unlinkSync(out); } catch { /* ignore */ } }
  }
  if (ext === 'pdf') return { programme: null, pdf: buf };
  if (ext === 'pp') throw new Error('Asta Powerproject (.pp) files can\'t be read directly. In Asta use File > Export to save as Primavera .xer or MS Project .xml (or print to PDF), then upload that.');
  if (ext === 'mpx') throw new Error('Old .mpx files are not supported. Save the programme as MS Project .xml or .mpp.');
  throw new Error('Upload the programme as P6 .xer, MS Project .mpp or .xml, or PDF.');
}

module.exports = { readProgramme };
