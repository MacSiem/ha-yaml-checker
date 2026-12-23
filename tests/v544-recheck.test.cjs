'use strict';
// 5.4.4 second review: the small sizes call every error a YAML error and say
// when secrets were not checked; the Files tab says it once, in short, with the
// menu names of the running Home Assistant. Synthetic hass only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');
const installDialogHarness = require('./helpers/native-dialog.cjs');

const source = readFileSync(resolve(__dirname, '..', 'ha-yaml-checker.js'), 'utf8');
const text = node => node?.textContent.replace(/\s+/g, ' ').trim();

function mount(t, config, { language = 'en', states, panels, admin = true } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  window.scrollTo = () => {};
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  installDialogHarness(window);
  window.eval(source);
  t.after(() => window.close());
  const entities = Object.fromEntries(['issues_found', 'files_scanned', 'warnings'].map(key => [`sensor.yc_${key}`, { entity_id: `sensor.yc_${key}`, platform: 'ha_yaml_checker', translation_key: key }]));
  const card = window.document.createElement('ha-yaml-checker');
  card.setConfig({ type: 'custom:ha-yaml-checker', ...config });
  window.document.body.append(card);
  card.hass = {
    user: { id: 'qa', is_admin: admin, name: 'User' }, language, locale: { language, time_format: '24', time_zone: 'server' }, panels,
    config: { time_zone: 'Europe/Warsaw', components: ['ha_yaml_checker'] }, themes: { darkMode: false, themes: {} },
    entities, services: {}, connection: { connected: true }, states: states || {},
    callWS: async () => [], callApi: async () => ({ version: '2026.10.0', components: [], config_dir: '/config' }), callService: async () => {},
  };
  return { card, root: card.shadowRoot };
}
const counted = (errors, uses) => ({ 'sensor.yc_issues_found': { state: errors, attributes: {} },
  'sensor.yc_files_scanned': { state: '7', attributes: { files_not_covered: 0, ...(uses ? { secret_uses: uses } : {}) } },
  'sensor.yc_warnings': { state: '0', attributes: {} } });

test('small sizes never call a file that does not load a syntax error', t => {
  for (const [language, said] of [['en', /2 files with a YAML error,/], ['pl', /2 pliki z błędem YAML,/]]) {
    const { root } = mount(t, { variant: 'tile' }, { language, states: counted('2') });
    const label = root.querySelector('[data-hat-open]').getAttribute('aria-label');
    assert.match(label, said);
    assert.doesNotMatch(root.innerHTML, /syntax error|błęd\w+ składni|błąd składni/);
  }
});

test('tooltip and label of a small size say that secrets were not checked', t => {
  for (const [language, said] of [['en', /secrets not checked$|secrets not checked,/], ['pl', /sekretów nie sprawdzono/]]) {
    for (const variant of ['button', 'tile', 'compact']) {
      const open = mount(t, { variant }, { language, states: counted('0', 4) }).root.querySelector('[data-hat-open]');
      assert.match(open.getAttribute('aria-label'), said);
      assert.match(open.getAttribute('title'), said);
      const without = mount(t, { variant }, { language, states: counted('0') }).root.querySelector('[data-hat-open]');
      assert.doesNotMatch(without.getAttribute('aria-label'), said);
    }
  }
});

test('the secrets note is short and names the menu of the running Home Assistant', t => {
  const newer = { config: {}, lovelace: {} }, older = { config: {}, 'developer-tools': {} };
  for (const [language, panels, menu] of [['en', newer, 'Settings → Tools → YAML → Check configuration'], ['en', older, 'Developer tools → YAML → Check configuration'],
    ['pl', newer, 'Ustawienia → Narzędzia → YAML → Sprawdź konfigurację'], ['pl', older, 'Narzędzia deweloperskie → YAML → Sprawdź konfigurację']]) {
    const note = text(mount(t, {}, { language, panels, states: counted('0', 4) }).root.querySelector('[data-yc-secrets]'));
    assert.ok(note.includes(menu), note);
    assert.ok(note.length <= 160, `${note.length}: ${note}`);
  }
  const household = text(mount(t, {}, { panels: newer, admin: false, states: counted('0', 4) }).root.querySelector('[data-yc-secrets]'));
  assert.match(household, /An administrator can check it/);
  assert.doesNotMatch(household, /→/);
});

test('the Files tab shows the secrets note once and no "syntax valid" over the include graph', async t => {
  const result = { schema: 'ha-yaml-file-scan-v2', scope: 'include_graph', include_problems: [], include_notes: [], secret_uses: 2,
    not_covered: { include_references: 0, files: 0, outside_include_graph: 0 },
    files: [{ file: 'configuration.yaml', status: 'pass' }, { file: 'p.yaml', status: 'fail', reason: 'bad_package_name' }] };
  for (const [language, heading, folded, reason] of [['en', 'YAML errors from configuration.yaml', 'No errors: 1', /^Invalid package name/],
    ['pl', 'błędy YAML od configuration.yaml', 'Bez błędów: 1', /^Zła nazwa pakietu/]]) {
    const { card, root } = mount(t, {}, { language, states: counted('1', 2) });
    card._hass.callWS = async message => message.type === 'ha_yaml_checker/scan_files' ? result : [];
    card.setActiveTab('file-scanner');
    await card._runFileScan();
    assert.equal(root.querySelectorAll('[data-yc-secrets], [data-secrets-unchecked]').length, 1);
    assert.ok([...root.querySelectorAll('.file-list-header')].some(node => node.textContent.includes(heading)));
    assert.equal(text(root.querySelector('[data-file-passed] summary')), folded);
    assert.match(text(root.querySelector('[data-file-attention] .file-reason')), reason);
    assert.doesNotMatch(root.querySelector('[data-file-passed]').textContent, /syntax valid|składnia poprawna/i);
    assert.doesNotMatch(text(root.querySelector('[data-not-covered]')), /checks YAML syntax|sprawdza składnię YAML/);
  }
});
