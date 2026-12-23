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

// color-mix(in srgb, <token> N%, <token>) of the small sizes, on their own tint.
const THEMES = {
  light: { text: '#212121', secondary: '#727272', bg: '#ffffff' }, dark: { text: '#e1e1e1', secondary: '#9b9b9b', bg: '#1c1c1c' } };
const FILL = { error: '#db4437', warn: '#ffa600', ok: '#43a047' };
const mix = (a, share, b) => a.map((v, i) => v * share + b[i] * (1 - share));
test('small sizes: the narrow value and the parts have 4.5:1 on the state tint, in both themes', () => {
  const small = source.slice(source.indexOf('const YC_SMALL_CSS'), source.indexOf('const YC_READABLE_CSS'));
  assert.match(small, /\.hat-l\[data-variant=button\] \.hat-l-line,\.hat-l\[data-variant=tile\] \.hat-l-line\{opacity:1;/, 'no dimming on top of the colours');
  for (const [name, theme] of Object.entries(THEMES)) {
    const ink = hex(theme.text);
    for (const [state, fill] of Object.entries(FILL)) {
      const back = state === 'ok' ? hex(theme.bg) : mix(hex(fill), 0.16, hex(theme.bg));
      const rules = [small.match(new RegExp(`\\.hat-l\\[data-state=${state}\\] \\.yc-v-short\\{color:color-mix\\(in srgb,var\\(--\\w+-color\\) (\\d+)%,var\\(--primary-text-color\\)\\)`))];
      if (state !== 'ok') rules.push(small.match(new RegExp(`\\.yc-part\\[data-kind=${state}\\]\\{color:color-mix\\(in srgb,var\\(--\\w+-color\\) (\\d+)%`)));
      for (const rule of rules) {
        assert.ok(rule, `${state} has its own colour`);
        const value = ratio(mix(hex(fill), Number(rule[1]) / 100, ink), back);
        assert.ok(value >= 4.5, `${name} ${state}: ${value.toFixed(2)}`);
      }
      assert.ok(ratio(mix(ink, 0.8, back), back) >= 4.5, `${name} ${state}: plain parts`);
    }
  }
});

test('full card: the active tab and the secondary text on tinted boxes', () => {
  const block = source.slice(source.indexOf('const YC_READABLE_CSS'), source.indexOf('/* end 5.4.4 readable text */`'));
  assert.match(block, /\.tab-btn\.active \{ color: var\(--primary-text\) !important; \}/);
  assert.ok(source.indexOf('${YC_TAB_ROWS_CSS}${YC_READABLE_CSS}') > 0, 'after every other rule');
  const share = Number(block.match(/--text-secondary: color-mix\(in srgb, var\(--bento-text-secondary\) (\d+)%/)?.[1]) / 100;
  for (const [name, theme] of Object.entries(THEMES)) for (const tint of [[239, 68, 68, 0.08], [59, 130, 246, 0.06], [245, 158, 11, 0.08]]) {
    const back = mix(tint.slice(0, 3), tint[3], hex(theme.bg));
    const value = ratio(mix(hex(theme.secondary), share, hex(theme.text)), back);
    assert.ok(value >= 4.5, `${name}: ${value.toFixed(2)}`);
  }
});

test('narrow columns: buttons and long names wrap, and no column gives a field a height in px', () => {
  const block = source.slice(source.indexOf('const YC_READABLE_CSS'), source.indexOf('/* end 5.4.4 readable text */`'));
  assert.match(block, /\[data-tab="template-tester"\] > div > div:last-child \{ flex-wrap: wrap; \}/);
  assert.match(block, /\.badge \{ max-width: calc\(100% - 6px\);[^}]*white-space: normal;/);
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  assert.ok(rules.length > 50);
  for (const [, selector, body] of rules) assert.doesNotMatch(body, /flex(?:-basis)?:[^;]*\b[1-9]\d*px/, selector.trim());
});
