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
    files: [{ file: 'configuration.yaml', status: 'fail', reason: 'secret_missing', line: 2, column: 4 },
      { file: 'secrets.yaml', status: 'skipped', reason: 'secret_file' }] };
  for (const [language, label, reason] of [['en', /❌ error 2:4/, 'This !secret name is not in secrets.yaml'],
    ['pl', /❌ błąd 2:4/, 'Brak tej nazwy z !secret w secrets.yaml']]) {
    const { card, root } = mount(t, {}, { language, states: {} });
    card._hass.callWS = async message => message.type === 'ha_yaml_checker/scan_files' ? result : [];
    card.setActiveTab('file-scanner');
    await card._runFileScan();
    const row = root.querySelector('[data-file-attention] .file-item');
    assert.match(text(row.querySelector('.file-status-icon')), label);
    assert.equal(text(row.querySelector('.file-reason')), reason);
  }
});
