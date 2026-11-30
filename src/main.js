'use strict';
// Entry point: start the local server and open the app in the default browser.
// Packaged as a single .exe (Node single executable application); also runs with `node src/main.js`.
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

let sea = null;
try { const s = require('node:sea'); if (s.isSea()) sea = s; } catch { /* not packaged */ }

const APP_DIR = sea ? path.dirname(process.execPath) : path.join(__dirname, '..');
const DATA_DIR = process.env.PROGRAMME_REVIEW_DATA || path.join(APP_DIR, 'data');
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const store = require('./store');
const { createServer, VERSION } = require('./server');

const OCR_FILES = [
  ['ocr/tesseract.min.js', 'tesseract.js/dist/tesseract.min.js'], ['ocr/worker.min.js', 'tesseract.js/dist/worker.min.js'],
  ['ocr/tesseract-core-lstm.wasm.js', 'tesseract.js-core/tesseract-core-lstm.wasm.js'],
  ['ocr/tesseract-core-simd-lstm.wasm.js', 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js'],
  ['ocr/tesseract-core-relaxedsimd-lstm.wasm.js', 'tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['ocr/eng.traineddata.gz', '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz']
];

function readAsset(name) {
  // Files in public/, including sub-folders such as cost/js/app.js (never anything above it).
  if (!/^[\w.-]+(\/[\w.-]+)*$/.test(name) || name.split('/').includes('..')) return null;
  if (sea) { try { return Buffer.from(sea.getAsset(name)); } catch { return null; } }
  try { return fs.readFileSync(path.join(PUBLIC_DIR, name)); } catch { /* not in public */ }
  // The screenshot text reader comes from node_modules when not packaged.
  if (name.startsWith('ocr/')) {
    const hit = OCR_FILES.find(([to]) => to === name);
    if (hit) { try { return fs.readFileSync(path.join(__dirname, '..', 'node_modules', hit[1])); } catch { /* not installed */ } }
  }
  // pdf.js (for reading PDF contract documents in the browser) comes from node_modules when not packaged.
  if (/^pdf(\.worker)?\.min\.mjs$/.test(name)) {
    try { return fs.readFileSync(path.join(__dirname, '..', 'node_modules', 'pdfjs-dist', 'build', name)); } catch { /* not installed */ }
  }
  return null;
}

function openBrowser(url) {
  if (process.env.NO_BROWSER) return;
  if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
}

// If the app is already running on a port, just open it again.
function probe(port) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/state', timeout: 800, headers: { host: `localhost:${port}` } }, res => {
      let b = ''; res.on('data', c => { b += c; }); res.on('end', () => { try { resolve(!!JSON.parse(b).version); } catch { resolve(false); } });
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
  });
}

async function start() {
  store.init(DATA_DIR);
  const base = Number(process.env.PORT) || 4340;
  for (let port = base; port < base + 10; port++) {
    if (await probe(port)) {
      console.log(`NEC Programme Review is already running at http://localhost:${port}`);
      openBrowser(`http://localhost:${port}`);
      setTimeout(() => process.exit(0), 1500);
      return;
    }
    const server = createServer(readAsset);
    const ok = await new Promise(resolve => {
      server.once('error', () => resolve(false));
      server.listen(port, '127.0.0.1', () => resolve(true));
    });
    if (ok) {
      const url = `http://localhost:${port}`;
      console.log(`NEC Programme Review ${VERSION}`);
      console.log(`Running at ${url}  (keep this window open while you use it; close it to stop)`);
      console.log(`Data folder: ${DATA_DIR}`);
      openBrowser(url);
      return;
    }
  }
  console.error('Could not find a free port between 4340 and 4349.');
  process.exit(1);
}

start();
