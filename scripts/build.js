// Builds "dist/NEC Programme Review.exe": bundles the app with esbuild, then packages it as a
// Node.js single executable application with the web pages embedded as assets.
// Run: npm run build
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dist = path.join(root, 'dist');
fs.mkdirSync(dist, { recursive: true });

require('esbuild').buildSync({
  entryPoints: [path.join(root, 'src', 'main.js')],
  bundle: true, platform: 'node', format: 'cjs', target: 'node22',
  outfile: path.join(dist, 'app.cjs'), legalComments: 'none', logLevel: 'warning'
});

const assets = {};
// Every file in public/, including sub-folders (the cost report app lives in public/cost/).
const walk = (dir, rel = '') => {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    if (f.isDirectory()) walk(path.join(dir, f.name), `${rel}${f.name}/`);
    else assets[rel + f.name] = path.join(dir, f.name);
  }
};
walk(path.join(root, 'public'));
for (const [to, from] of require('./ocr-files')) assets[to] = path.join(root, 'node_modules', from);
for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) assets[f] = path.join(root, 'node_modules', 'pdfjs-dist', 'build', f);
const exe = path.join(dist, 'NEC Programme Review.exe');
const config = {
  main: path.join(dist, 'app.cjs'),
  output: exe,
  disableExperimentalSEAWarning: true,
  useCodeCache: false,
  assets
};
fs.writeFileSync(path.join(dist, 'sea-config.json'), JSON.stringify(config, null, 1));
try { fs.unlinkSync(exe); } catch { /* first build */ }
execFileSync(process.execPath, ['--build-sea', path.join(dist, 'sea-config.json')], { stdio: 'inherit' });
fs.unlinkSync(path.join(dist, 'sea-config.json'));
console.log(`Built ${exe} (${(fs.statSync(exe).size / 1048576).toFixed(0)} MB)`);
