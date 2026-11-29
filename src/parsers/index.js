'use strict';
// Read any programme file into the normalised model.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { parseMspXml } = require('./mspxml');
const { parseProgrammeBytes } = require('./bytes');
const { mppToXml } = require('../convert');

async function readProgramme(filePath, originalName) {
  const name = originalName || filePath;
  const ext = name.toLowerCase().split('.').pop();
  if (ext === 'mpp') {
    const out = path.join(os.tmpdir(), `prog-${Date.now()}.xml`);
    await mppToXml(filePath, out);
    try {
      const p = parseMspXml(fs.readFileSync(out));
      p.source = 'mpp';
      return { programme: p };
    } finally { try { fs.unlinkSync(out); } catch { /* ignore */ } }
  }
  if (ext === 'pdf') throw new Error('Add the PDF through the app so its activity table can be read.');
  if (ext === 'pp') throw new Error('Asta Powerproject (.pp) files can\'t be read directly. In Asta use File > Export to save as Primavera .xer or MS Project .xml (or print to PDF), then upload that.');
  if (ext === 'mpx') throw new Error('Old .mpx files are not supported. Save the programme as MS Project .xml or .mpp.');
  const p = parseProgrammeBytes(name, fs.readFileSync(filePath));
  if (!p) throw new Error('Upload the programme as P6 .xer, MS Project .mpp or .xml, or PDF.');
  return { programme: p };
}

module.exports = { readProgramme };
