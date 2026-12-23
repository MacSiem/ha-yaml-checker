'use strict';
// 5.4.4 review: a list of files that could not be established is never "every
// file", a 5.3 result is a partial check, and a narrow Compact card still says
// what it is about. Synthetic hass only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');
const installDialogHarness = require('./helpers/native-dialog.cjs');

const source = readFileSync(resolve(__dirname, '..', 'ha-yaml-checker.js'), 'utf8');
const text = node => node?.textContent.replace(/\s+/g, ' ').trim();

function mount(t, config, { language = 'en', states, omit = [] } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  window.scrollTo = () => {};
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  installDialogHarness(window);
  window.eval(source);
  t.after(() => window.close());
  const ids = { issues_found: 'sensor.yc_errors', files_scanned: 'sensor.yc_files', warnings: 'sensor.yc_warnings' };
  const entities = Object.fromEntries(Object.entries(ids).filter(([key]) => !omit.includes(key))
    .map(([key, id]) => [id, { entity_id: id, platform: 'ha_yaml_checker', translation_key: key }]));
  const hass = {
    user: { id: 'qa', is_admin: true, name: 'User' }, language, locale: { language, time_format: '24', time_zone: 'server' },
    config: { time_zone: 'Europe/Warsaw', components: ['ha_yaml_checker'] }, themes: { darkMode: false, themes: {} },
    entities, services: {}, connection: { connected: true }, states,
    callWS: async () => [], callApi: async () => ({ version: '2026.10.0', components: [], config_dir: '/config' }), callService: async () => {},
  };
  const card = window.document.createElement('ha-yaml-checker');
  card.setConfig({ type: 'custom:ha-yaml-checker', ...config });
  window.document.body.append(card);
  card.hass = hass;
  return { window, card, hass, root: card.shadowRoot };
}

const sensors = (errors, warnings, files, attributes) => ({ 'sensor.yc_errors': { state: errors, attributes: {} },
  'sensor.yc_warnings': { state: warnings, attributes: {} }, 'sensor.yc_files': { state: files, attributes } });

// What the scan answers for a broken configuration.yaml with !include in it.
const BROKEN_ROOT = { schema: 'ha-yaml-file-scan-v2', scope: 'include_graph', list_incomplete: true, include_problems: [], include_notes: [],
  not_covered: { include_references: 0, files: 0, outside_include_graph: 1 },
  files: [{ file: 'configuration.yaml', status: 'fail', line: 3, column: 1 }, { file: 'automations.yaml', status: 'skipped', reason: 'outside_include_graph' },
    { file: 'secrets.yaml', status: 'skipped', reason: 'secret_file' }] };

test('a list that could not be established is never "every file" nor "HA does not load them"', async t => {
  for (const language of ['en', 'pl']) {
    const { card, root } = mount(t, {}, { language, states: sensors('1', '0', '1', { files_not_covered: 0, list_incomplete: true }) });
    card._hass.callWS = async message => message.type === 'ha_yaml_checker/scan_files' ? BROKEN_ROOT : [];
    card.setActiveTab('file-scanner');
    await card._runFileScan();
    const shown = text(root.querySelector('[data-not-covered]').parentNode);
    assert.doesNotMatch(shown, /Every file of the include graph|Sprawdzono wszystkie pliki|HA does not load|HA ich nie wczytuje|HA go nie wczytuje/);
    assert.match(shown, language === 'pl' ? /Pełnej listy plików nie udało się ustalić/ : /full list of files could not be established/);
    assert.match(shown, language === 'pl' ? /nie wiadomo, czy HA/ : /not known whether HA loads/);
  }
});

test('small sizes do not count an unestablished list as complete', t => {
  for (const [language, part] of [['en', '1 file, list incomplete'], ['pl', '1 plik, lista niepełna']]) {
    const { root } = mount(t, { variant: 'tile' }, { language, states: sensors('1', '0', '1', { files_not_covered: 0, list_incomplete: true }) });
    assert.equal(text(root.querySelector('.yc-part[data-kind="info"]')), part);
  }
});

test('a 5.3 result says only top-level files were checked, not "No errors"', t => {
  for (const [language, value] of [['en', 'Partial check'], ['pl', 'Niepełny skan']]) {
    const states = { 'sensor.yc_errors': { state: '0', attributes: { warnings: 0, files_scanned: 4 } } };
    const { root } = mount(t, { variant: 'tile' }, { language, states, omit: ['files_scanned', 'warnings'] });
    assert.equal(text(root.querySelector('.hat-l-value')), value);
  }
});

test('5.4 with the file count disabled is not described as a 5.3 integration', t => {
  const states = { 'sensor.yc_errors': { state: '0', attributes: { warnings: 0, files_scanned: 57 } }, 'sensor.yc_warnings': { state: '0', attributes: {} } };
  const { root } = mount(t, { variant: 'tile' }, { states, omit: ['files_scanned'] });
  assert.equal(text(root.querySelector('.hat-l-value')), 'No errors');
  assert.equal(text(root.querySelector('.yc-part[data-kind="info"]')), '57 files checked');
});

test('a narrow Compact card shows the short name; a custom name stays', t => {
  for (const language of ['en', 'pl']) {
    const { root } = mount(t, { variant: 'compact' }, { language, states: sensors('0', '0', '6', { files_not_covered: 0 }) });
    assert.equal(root.querySelector('.hat-l-name').dataset.ycShort, 'YAML');
    const css = root.querySelector('style').textContent;
    assert.match(css, /\.hat-l-name\[data-yc-short\]::after\{content:attr\(data-yc-short\)/);
    assert.match(css, /@container \(min-width:100px\) and \(max-width:140px\)\{\.hat-l\[data-variant=compact\] \.hat-l-name\{display:block\}/);
  }
  const custom = mount(t, { variant: 'compact', name: 'Config' }, { states: sensors('0', '0', '6', { files_not_covered: 0 }) });
  assert.equal(custom.root.querySelector('.hat-l-name').dataset.ycShort, undefined);
});
