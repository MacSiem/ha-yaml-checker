'use strict';
// Writes tests/fixtures/yaml-checker-5.3.0-full.json, the golden render of the
// card on origin/main 5add87b (5.3.0 plus a test-only fix) used by
// tests/card-layout-variants.test.cjs. CI checks out without history, so the
// test never reads git; run this once in a full clone:
//   git show 5add87b:ha-yaml-checker.js > old.js
//   node scripts/write-legacy-golden.cjs old.js
const { readFileSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { renderAll, toGolden } = require('../tests/helpers/legacy-render.cjs');

const input = process.argv[2];
if (!input) {
  console.error('usage: node scripts/write-legacy-golden.cjs <5.3.0 card file>');
  process.exit(2);
}
renderAll(readFileSync(input, 'utf8')).then(renders => {
  writeFileSync(resolve(__dirname, '../tests/fixtures/yaml-checker-5.3.0-full.json'),
    JSON.stringify(toGolden(renders, '5add87b:ha-yaml-checker.js'), null, 1) + '\n');
});
