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

for (const f of fs.readdirSync(path.join(root, 'public'))) {
  if (f !== 'index.html') fs.copyFileSync(path.join(root, 'public', f), path.join(out, f));
}
// pdf.js reads PDF contract documents in the browser.
for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) fs.copyFileSync(path.join(root, 'node_modules', 'pdfjs-dist', 'build', f), path.join(out, f));
const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8')
  .replace('<script src="report.js"></script>', '<script src="engine.js"></script>\n<script src="report.js"></script>');
if (!html.includes('engine.js')) throw new Error('Could not add engine.js to index.html');
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log(`Built web version in ${out}`);
