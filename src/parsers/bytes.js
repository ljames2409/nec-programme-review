'use strict';
// Formats both the desktop and web versions can read straight from bytes.
//   .xer             Primavera P6 export
//   .xml             MS Project XML
//   .pdfprog.json    the text layout of a PDF programme (extracted in the browser), read as a table
//   .prog.json       a programme already read into the normalised model (kept from an earlier review)
const { parseXer } = require('./xer');
const { parseMspXml } = require('./mspxml');
const { parsePdfProgramme } = require('./pdfprog');

const text = bytes => new TextDecoder('utf-8').decode(bytes);

// The name to show for a stored file (a converted PDF keeps its original name).
const displayName = name => String(name || '').replace(/\.pdfprog\.json$/i, '').replace(/\.prog\.json$/i, '');

function parseProgrammeBytes(name, bytes) {
  const n = String(name || '').toLowerCase();
  if (n.endsWith('.pdfprog.json')) {
    const layout = JSON.parse(text(bytes));
    const p = parsePdfProgramme({ ...layout, name: displayName(name) });
    if (!p.activities.length) throw new Error('No activity table could be read from this PDF. It needs to be a programme printout with activity names and start and finish dates as text (not a scanned image).');
    return p;
  }
  if (n.endsWith('.prog.json')) return JSON.parse(text(bytes));
  const ext = n.split('.').pop();
  if (ext === 'xer') return parseXer(bytes);
  if (ext === 'xml') return parseMspXml(bytes);
  return null;
}

module.exports = { parseProgrammeBytes, displayName };
