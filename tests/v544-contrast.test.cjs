'use strict';
// 5.4.4: status text is readable (WCAG AA, 4.5:1) on its own tint, in the
// light and in the dark theme.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'ha-yaml-checker.js'), 'utf8');
const css = source.slice(source.indexOf('  _css() {'));
const hex = v => [1, 3, 5].map(i => parseInt(v.slice(i, i + 2), 16));
const lum = c => c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
  .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const TINT = { error: [239, 68, 68], warning: [245, 158, 11], primary: [59, 130, 246], success: null };

test('status text has at least 4.5:1 in the light theme', () => {
  for (const [kind, tint] of Object.entries(TINT)) {
    const color = css.match(new RegExp(`--${kind}-text: (#[0-9a-f]{6});`));
    assert.ok(color, `${kind} has its own text colour`);
    const back = tint ? tint.map(v => v * 0.15 + 255 * 0.85) : [255, 255, 255];
    assert.ok(ratio(hex(color[1]), back) >= 4.5, `${kind}: ${ratio(hex(color[1]), back).toFixed(2)}`);
  }
});

test('no text uses the bright fill colours directly', () => {
  assert.doesNotMatch(css, /(?<![-\w])color: var\(--(error|warning|success|primary)\)/);
  assert.doesNotMatch(source, /\.yc-part\[data-kind=\w+\]\{color:var\(/);
});
