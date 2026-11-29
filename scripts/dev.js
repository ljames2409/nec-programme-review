// Development launcher: no browser pop-up, test data kept outside the app folder.
const path = require('path');
const os = require('os');
process.env.NO_BROWSER = '1';
process.env.PROGRAMME_REVIEW_DATA = process.env.PROGRAMME_REVIEW_DATA || path.join(os.tmpdir(), 'programme-review-dev');
require('../src/main.js');
