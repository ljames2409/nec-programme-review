'use strict';
// Convert a native MS Project .mpp to MS Project XML using the copy of Microsoft Project installed on this PC.
const { execFile } = require('child_process');
const fs = require('fs');

const SCRIPT = `
$ErrorActionPreference = 'Stop'
$running = Get-Process WINPROJ -ErrorAction SilentlyContinue
try { $app = New-Object -ComObject MSProject.Application } catch { Write-Output 'NO_MSPROJECT'; exit 3 }
$alerts = $app.DisplayAlerts
try {
  if (-not $running) { $app.Visible = $false }
  $app.DisplayAlerts = $false
  $null = $app.FileOpenEx($env:MPP_IN, $true)
  [void][System.__ComObject].InvokeMember('FileSaveAs', [Reflection.BindingFlags]::InvokeMethod, $null, $app, [object[]]@($env:MPP_OUT, 'MSProject.XML'), $null, $null, [string[]]@('Name', 'FormatID'))
  $null = $app.FileCloseEx(0)
} finally {
  if ($running) { $app.DisplayAlerts = $alerts } else { $app.Quit(0) }
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
}
Write-Output 'OK'
`;

function mppToXml(inPath, outPath) {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') return reject(new Error('Converting .mpp files needs Windows with Microsoft Project installed.'));
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT], {
      env: { ...process.env, MPP_IN: inPath, MPP_OUT: outPath }, timeout: 240000, windowsHide: true
    }, (err, stdout) => {
      if (/NO_MSPROJECT/.test(stdout)) return reject(new Error('Microsoft Project is not installed on this PC, so the .mpp file cannot be read. Ask for the programme as an MS Project .xml export, a P6 .xer, or a PDF.'));
      if (err || !fs.existsSync(outPath)) return reject(new Error('Microsoft Project could not convert this .mpp file. Open it in MS Project and use File > Save As > XML Format, then upload the .xml.'));
      resolve(outPath);
    });
  });
}

module.exports = { mppToXml };
