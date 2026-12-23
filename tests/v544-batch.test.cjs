'use strict';
// 5.4.4: no "No errors" over what was not checked, "starting" before Home
// Assistant has any state of the entities, one multi-line message is one
// error, wrapping, reasons and times. Synthetic hass only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');
const installDialogHarness = require('./helpers/native-dialog.cjs');

const source = readFileSync(resolve(__dirname, '..', 'ha-yaml-checker.js'), 'utf8');
const text = node => node?.textContent.replace(/\s+/g, ' ').trim();

function mount(t, config, { language = 'en', admin = true, states, ...rest } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  window.scrollTo = () => {};
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  installDialogHarness(window);
  window.eval(source);
  t.after(() => window.close());
  const ids = { issues_found: 'sensor.yc_errors', files_scanned: 'sensor.yc_files', warnings: 'sensor.yc_warnings' };
  const entities = Object.fromEntries(Object.entries(ids).map(([key, id]) => [id, { entity_id: id, platform: 'ha_yaml_checker', translation_key: key }]));
  const hass = {
    user: { id: 'qa', is_admin: admin, name: 'User' }, language, locale: { language, time_format: '24', time_zone: 'server' },
    config: { time_zone: 'Asia/Tokyo', components: ['ha_yaml_checker'] }, themes: { darkMode: false, themes: {} },
    entities, services: {}, connection: { connected: true },
    states: states || { 'sensor.yc_errors': { state: '0', attributes: {} }, 'sensor.yc_warnings': { state: '0', attributes: {} },
      'sensor.yc_files': { state: '6', attributes: { files_not_covered: 0 } } },
    callWS: async () => [], callApi: async () => ({ version: '2026.10.0', components: [], config_dir: '/config' }), callService: async () => {}, ...rest,
  };
  const card = window.document.createElement('ha-yaml-checker');
  card.setConfig({ type: 'custom:ha-yaml-checker', ...config });
  window.document.body.append(card);
  card.hass = hass;
  return { window, card, hass, root: card.shadowRoot };
}

const scan = (errors, warnings, files, notCovered) => ({ 'sensor.yc_errors': { state: errors, attributes: {} }, 'sensor.yc_warnings': { state: warnings, attributes: {} },
  'sensor.yc_files': { state: files, attributes: { files_not_covered: notCovered } } });

test('nothing checked or a missing include is never "No errors"', t => {
  for (const [states, en, pl] of [[scan('0', '1', '0', 1), 'Not checked', 'Nie sprawdzono'], [scan('0', '1', '1', 1), 'Partial check', 'Niepełny skan']]) {
    for (const [language, value] of [['en', en], ['pl', pl]]) {
      const { root } = mount(t, { variant: 'tile' }, { language, states });
      assert.equal(text(root.querySelector('.hat-l-value')), value);
      assert.doesNotMatch(root.querySelector('[data-hat-open]').getAttribute('aria-label'), /: (no YAML|bez błędów)[^,]*,(?! the check| skan)/);
      const full = mount(t, {}, { language, states });
      assert.match(text(full.root.querySelector('[data-yc-last-scan-text]')), new RegExp(`^${value} `));
    }
  }
});

test('while Home Assistant starts, entities without any state yet say so, not "not checked yet"', t => {
  for (const state of ['NOT_RUNNING', 'STARTING']) for (const [language, said] of [['en', 'Home Assistant is starting'], ['pl', 'Home Assistant się uruchamia']]) {
    const config = { time_zone: 'Europe/Warsaw', components: [], state };
    const states = { 'sun.sun': { state: 'above_horizon', attributes: {} } };
    const small = mount(t, { variant: 'compact' }, { language, states, config });
    assert.match(text(small.root.querySelector('.hat-l-notice')), new RegExp(said));
    const full = mount(t, {}, { language, states, config });
    assert.match(text(full.root.querySelector('[data-yc-state="starting"]')), new RegExp(said));
  }
});

const YAML_ERROR = 'Error loading /config/configuration.yaml: while parsing a flow node\nexpected the node content, but found \'-\'\n  in "/config/scripts.yaml", line 4, column 7';
const TWO = `${YAML_ERROR}\nInvalid config for 'automation' at automations.yaml, line 1: required key 'actions' not provided`;

test('one multi-line message of Home Assistant is one error, in the card and by action', async t => {
  for (const [raw, count] of [[YAML_ERROR, 1], [TWO, 2]]) {
    for (const transport of [{ callApi: async () => ({ result: 'invalid', errors: raw, warnings: null }) },
      { callApi: async () => { throw new Error('404'); }, callService: async () => { throw new Error(`The configuration is not valid: ${raw}`); } }]) {
      const { card, root } = mount(t, {}, transport);
      await card._runConfigCheck();
      assert.equal(root.querySelectorAll('.issue-item.error').length, count);
      assert.match(text(root.querySelector('.issue-section h3')), new RegExp(`\\(${count}\\)`));
      assert.equal(card._checkResult.raw.errors.length, count);
    }
  }
});

test('time of a check is shown in the time zone of the last scan line', async t => {
  const { card, root } = mount(t, {}, { callApi: async () => ({ result: 'valid', errors: null, warnings: null }) });
  await card._runConfigCheck();
  const tokyo = new Intl.DateTimeFormat('en', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Tokyo' });
  assert.ok([Date.now(), Date.now() - 60000].some(at => text(root.querySelector('.result-header small')).startsWith(tokyo.format(at))));
  assert.equal(root.querySelector('.result-header').getAttribute('role'), 'status');
});

test('long IDs and paths may wrap after their separators', t => {
  const { card, root } = mount(t, {});
  card._entityResult = { totalEntities: 1, totalAutomations: 1, totalScripts: 0, domainCounts: {}, dupIds: [], broken: [{ entity: 'sensor.backup_last_automatic', in: 'A' }] };
  card.setActiveTab('entity-validator');
  assert.equal(root.querySelector('.issue-item.error strong').innerHTML, 'sensor.<wbr>backup_<wbr>last_<wbr>automatic');
  card._entityResult = { ...card._entityResult, noFriendlyName: ['sensor.backup_last'] };
  card.setActiveTab('config-check');
  card.setActiveTab('entity-validator');
  assert.equal(root.querySelector('.badge.warning').innerHTML, 'sensor.<wbr>backup_<wbr>last');
  card._scanResult = { graph: true, checkedFiles: 1, filesNotCovered: 0, files: [{ path: 'sensors/binary.yaml', status: 'fail', graph: true }] };
  card.setActiveTab('file-scanner');
  assert.equal(root.querySelector('.file-path').innerHTML, 'sensors/<wbr>binary.yaml');
});

test('stat labels, the dot of a missing entity and the card edge are styled', t => {
  const small = mount(t, { variant: 'tile', tap_target: 'more-info', tap_entity: 'light.gone' });
  assert.match(small.root.querySelector('style').textContent, /\[data-yc-missing\][^{}]*\.yc-part:first-child::before\{content:none\}/);
  assert.match(small.root.querySelector('style').textContent, /@container \(max-width:180px\)\{\.hat-l\[data-variant=compact\] \.hat-l-name\{display:none\}/);
  const full = mount(t, {});
  const css = full.root.querySelector('style').textContent;
  assert.match(css, /@container \(max-width: 560px\) \{[^@]*\.stat-label \{ letter-spacing: 0 !important; \}/);
  assert.match(css, /\[data-include-problems\] \.file-status-icon[^{]*\{[^}]*white-space: normal/);
  assert.match(css, /\.donate-section\[data-source="own-card"\] \{ padding-inline: 20px !important; \}/);
  assert.match(full.root.querySelector('[data-yc-last-scan]').getAttribute('style'), /margin:10px 20px 4px/);
});

test('without a read automation there is no count and no all-clear', async t => {
  for (const [admin, states, note] of [[true, {}, '[data-no-automations]'], [false, { 'automation.a': { state: 'on', attributes: {} } }, '.note-box']]) {
    const { card, root } = mount(t, {}, { admin, states: { 'sun.sun': { state: 'x', attributes: {} }, ...states } });
    card.setActiveTab('entity-validator');
    await card._runEntityValidation();
    assert.equal(text([...root.querySelectorAll('.stat-value')].at(-1)), '—');
    assert.equal(root.querySelector('.all-good'), null);
    assert.ok(root.querySelector(note));
    if (!admin) assert.match(text(root.querySelector('.tab-pane')), /requires an administrator account/);
  }
});

test('a household member reads why syntax was not checked', async t => {
  for (const [language, paste, files] of [['en', /administrators only/, /requires an administrator account/], ['pl', /tylko dla administratorów/, /wymaga konta administratora/]]) {
    const { card, root } = mount(t, {}, { language, admin: false, callWS: async message => { if (message.type === 'ha_yaml_checker/check_syntax') throw { code: 'unauthorized' }; return []; } });
    await card._runFileScan();
    card.setActiveTab('file-scanner');
    assert.match(text(root.querySelector('[data-admin-syntax]')), files);
    card.setActiveTab('paste-validate');
    await card._runPasteValidation('a: 1');
    assert.match(text(root.querySelector('#paste-result [role="status"]')), paste);
  }
});

test('one date formatter per new time, not one per state change', t => {
  const { card, window, hass } = mount(t, { variant: 'tile' }, {});
  const entities = { ...hass.entities, 'sensor.yc_last': { entity_id: 'sensor.yc_last', platform: 'ha_yaml_checker', translation_key: 'last_checked' } };
  const states = { ...hass.states, 'sensor.yc_last': { state: '2026-12-01T10:00:00+00:00', attributes: {} } };
  card.hass = { ...hass, entities, states };
  const Real = window.Intl.DateTimeFormat;
  let made = 0;
  window.Intl.DateTimeFormat = function (...args) { made += 1; return new Real(...args); };
  for (let i = 0; i < 20; i += 1) card.hass = { ...hass, entities, states: { ...states } };
  assert.equal(made, 0);
});
