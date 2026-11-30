// Builds the web version into ./site for GitHub Pages: the app pages plus engine.js
// (the checks bundled to run in the browser). Run: npm run build:web
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'site');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

require('esbuild').buildSync({
  entryPoints: [path.join(root, 'web', 'entry.js')],
  bundle: true, platform: 'browser', format: 'iife', target: 'es2020', minify: true,
  outfile: path.join(out, 'engine.js'), legalComments: 'none', logLevel: 'warning'
});

// Every file in public/, including sub-folders (the cost report app lives in public/cost/).
const copyDir = (from, to, top) => {
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from, { withFileTypes: true })) {
    if (f.isDirectory()) copyDir(path.join(from, f.name), path.join(to, f.name), false);
    else if (!(top && f.name === 'index.html')) fs.copyFileSync(path.join(from, f.name), path.join(to, f.name));
  }
};
copyDir(path.join(root, 'public'), out, true);
// The text reader for register screenshots in the cost report.
fs.mkdirSync(path.join(out, 'ocr'), { recursive: true });
for (const [to, from] of require('./ocr-files')) fs.copyFileSync(path.join(root, 'node_modules', from), path.join(out, to));
// pdf.js reads PDF contract documents in the browser.
for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) fs.copyFileSync(path.join(root, 'node_modules', 'pdfjs-dist', 'build', f), path.join(out, f));
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8')
  .replace('<script src="report.js"></script>', '<script src="engine.js"></script>\n<script src="report.js"></script>');
if (!html.includes('engine.js')) throw new Error('Could not add engine.js to index.html');
fs.writeFileSync(path.join(out, 'index.html'), html);

// Browsers keep GitHub Pages files for up to 10 minutes, and the cost report frame isn't refreshed by Ctrl+F5.
// Tag each page's scripts and styles (and the frame's address) with this build, so an update loads at once.
const stamp = Date.now().toString(36);
const tag = file => {
  const p = path.join(out, file);
  const s = fs.readFileSync(p, 'utf8').replace(/(<(?:script|link)\b[^>]*?\b(?:src|href)=")(?!https?:|\/\/|data:)([^"?#]+\.(?:js|css))"/g, `$1$2?v=${stamp}"`);
  fs.writeFileSync(p, s);
};
tag('index.html');
tag(path.join('cost', 'index.html'));
tag(path.join('cost', 'report.html'));
const appJs = path.join(out, 'app.js');
const app = fs.readFileSync(appJs, 'utf8');
if (!app.includes('cost/index.html?theme=')) throw new Error('Could not tag the cost report frame address');
fs.writeFileSync(appJs, app.replace('cost/index.html?theme=', `cost/index.html?v=${stamp}&theme=`));
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log(`Built web version in ${out}`);
