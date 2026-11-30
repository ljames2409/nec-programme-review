'use strict';
// The text reader used to read register screenshots in the cost report: served from ocr/, taken from node_modules.
module.exports = [
  ['ocr/tesseract.min.js', 'tesseract.js/dist/tesseract.min.js'], ['ocr/worker.min.js', 'tesseract.js/dist/worker.min.js'],
  ['ocr/tesseract-core-lstm.wasm.js', 'tesseract.js-core/tesseract-core-lstm.wasm.js'],
  ['ocr/tesseract-core-simd-lstm.wasm.js', 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js'],
  ['ocr/tesseract-core-relaxedsimd-lstm.wasm.js', 'tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['ocr/eng.traineddata.gz', '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz']
];
