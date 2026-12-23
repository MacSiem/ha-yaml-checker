'use strict';
// 5.4.4: a file Home Assistant would not load says why, and 5.4 with both count
// sensors disabled is not described as a 5.3 integration. Synthetic hass only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');
const installDialogHarness = require('./helpers/native-dialog.cjs');

const source = readFileSync(resolve(__dirname, '..', 'ha-yaml-checker.js'), 'utf8');
const text = node => node?.textContent.replace(/\s+/g, ' ').trim();

function mount(t, config, { language = 'en', states, services = {}, registered = ['issues_found'] } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  window.scrollTo = () => {};
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  installDialogHarness(window);
  window.eval(source);
  t.after(() => window.close());
  const entities = Object.fromEntries(registered.map(key => [`sensor.yc_${key}`, { entity_id: `sensor.yc_${key}`, platform: 'ha_yaml_checker', translation_key: key }]));
  const card = window.document.createElement('ha-yaml-checker');
  card.setConfig({ type: 'custom:ha-yaml-checker', ...config });
  window.document.body.append(card);
  card.hass = {
    user: { id: 'qa', is_admin: true, name: 'User' }, language, locale: { language, time_format: '24', time_zone: 'server' },
    config: { time_zone: 'Europe/Warsaw', components: ['ha_yaml_checker'] }, themes: { darkMode: false, themes: {} },
    entities, services, connection: { connected: true }, states,
    callWS: async () => [], callApi: async () => ({ version: '2026.10.0', components: [], config_dir: '/config' }), callService: async () => {},
  };
  return { card, root: card.shadowRoot };
}

test('5.4 with both count sensors disabled says "N files", nothing about included files', t => {
  const services = { ha_yaml_checker: { scan: {}, send_test_notification: {} } };
  const states = { 'sensor.yc_issues_found': { state: '0', attributes: { warnings: 0, files_scanned: 57 } } };
  for (const [language, part, value] of [['en', '57 files', 'No errors'], ['pl', '57 plików', 'Bez błędów']]) {
    const { root } = mount(t, { variant: 'tile' }, { language, states, services });
    assert.equal(text(root.querySelector('.yc-part[data-kind="info"]')), part);
    assert.equal(text(root.querySelector('.hat-l-value')), value);
    assert.doesNotMatch(root.textContent + root.innerHTML, /top-level|bez plików dołączanych|plików głównych/);
  }
});

test('a file Home Assistant would not load shows the reason in the card language', async t => {
  const result = { schema: 'ha-yaml-file-scan-v2', scope: 'include_graph', include_problems: [], include_notes: [],
    not_covered: { include_references: 0, files: 0, outside_include_graph: 0 },
    files: [{ file: 'configuration.yaml', status: 'fail', reason: 'env_missing', line: 2, column: 4 },
      { file: 'secrets.yaml', status: 'skipped', reason: 'secret_file' }] };
  for (const [language, label, reason] of [['en', /❌ error 2:4/, 'The !env_var variable is not set and has no default'],
    ['pl', /❌ błąd 2:4/, 'Zmienna z !env_var nie jest ustawiona i nie ma wartości domyślnej']]) {
    const { card, root } = mount(t, {}, { language, states: {} });
    card._hass.callWS = async message => message.type === 'ha_yaml_checker/scan_files' ? result : [];
    card.setActiveTab('file-scanner');
    await card._runFileScan();
    const row = root.querySelector('[data-file-attention] .file-item');
    assert.match(text(row.querySelector('.file-status-icon')), label);
    assert.equal(text(row.querySelector('.file-reason')), reason);
  }
});

const counted = (uses, errors = '0') => ({ 'sensor.yc_issues_found': { state: errors, attributes: {} },
  'sensor.yc_files_scanned': { state: '7', attributes: { files_not_covered: 0, ...(uses ? { secret_uses: uses } : {}) } },
  'sensor.yc_warnings': { state: '0', attributes: {} } });
const ALL = ['issues_found', 'files_scanned', 'warnings'];

test('files that use !secret: the full card says secrets were not checked, the verdict and colour stay', t => {
  for (const [language, value, note] of [['en', 'No errors', /whether your secrets exist \(!secret uses: 4\).*Developer tools → YAML → Check configuration/],
    ['pl', 'Bez błędów', /czy sekrety istnieją \(użycia !secret: 4\).*Narzędzia deweloperskie → YAML → Sprawdź konfigurację/]]) {
    const { root } = mount(t, {}, { language, states: counted(4), registered: ALL });
    const line = root.querySelector('[data-yc-last-scan]');
    assert.equal(line.dataset.state, 'ok');
    assert.match(text(line.querySelector('[data-yc-last-scan-text]')), new RegExp(`^${value} ·`));
    assert.match(text(line.querySelector('[data-yc-secrets]')), note);
  }
  assert.equal(mount(t, {}, { states: counted(0), registered: ALL }).root.querySelector('[data-yc-secrets]'), null);
  const tile = mount(t, { variant: 'tile' }, { states: counted(4), registered: ALL }).root;
  assert.equal(text(tile.querySelector('.hat-l-value')), 'No errors');
  assert.doesNotMatch(tile.querySelector('.hat-l').textContent, /secret/i);
});

test('the Files tab says it next to the result, with a number only', async t => {
  const result = { schema: 'ha-yaml-file-scan-v2', scope: 'include_graph', include_problems: [], include_notes: [], secret_uses: 2,
    not_covered: { include_references: 0, files: 0, outside_include_graph: 0 }, files: [{ file: 'configuration.yaml', status: 'pass' }] };
  const { card, root } = mount(t, {}, { states: {} });
  card._hass.callWS = async message => message.type === 'ha_yaml_checker/scan_files' ? result : [];
  card.setActiveTab('file-scanner');
  await card._runFileScan();
  assert.match(text(root.querySelector('[data-secrets-unchecked]')), /!secret uses: 2/);
});
