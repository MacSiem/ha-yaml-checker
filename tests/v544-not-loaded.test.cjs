'use strict';
// 5.4.4: while the integration is installed but not loaded, the card says so in
// English or Polish; card layout 1.0.4 behaviour that YAML Checker shows.
// Synthetic hass only; no live HA.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');
const installDialogHarness = require('./helpers/native-dialog.cjs');

const source = readFileSync(resolve(__dirname, '..', 'ha-yaml-checker.js'), 'utf8');
const turn = () => new Promise(done => setImmediate(done));
const flush = async () => { for (let index = 0; index < 8; index++) await turn(); };
const text = node => node?.textContent.replace(/\s+/g, ' ').trim();
const notLoaded = { code: 'not_loaded', message: 'YAML Checker is not loaded', translation_key: 'not_loaded', translation_domain: 'ha_yaml_checker' };
const EXPECTED = { en: /YAML Checker is not loaded\. An administrator can check it in Settings/, pl: /YAML Checker nie jest załadowany\. Administrator może/ };

function mount(t, config, { language = 'en', admin = true, states = {}, entities = {} } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  window.scrollTo = () => {};
  window.confirm = () => true;
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  installDialogHarness(window);
  window.eval(source);
  t.after(() => window.close());
  const hass = {
    user: { id: 'qa', is_admin: admin, name: 'User' }, language, locale: { language, time_format: '24', time_zone: 'server' },
    config: { time_zone: 'Europe/Warsaw', components: ['ha_yaml_checker'] }, themes: { darkMode: false, themes: {} },
    entities, states, services: { ha_yaml_checker: { scan: {} } }, connection: { connected: true },
    callWS: async message => { if (message.type.startsWith('ha_yaml_checker/')) throw { ...notLoaded }; return []; },
    callApi: async () => ({ version: '2026.10.0', components: [], config_dir: '/config' }),
    callService: async () => { throw { ...notLoaded, code: 'service_validation_error' }; },
  };
  const card = window.document.createElement('ha-yaml-checker');
  card.setConfig({ type: 'custom:ha-yaml-checker', ...config });
  window.document.body.append(card);
  card.hass = hass;
  return { window, card };
}

for (const language of ['en', 'pl']) {
  test(`${language}: the file scan says the integration is not loaded`, async t => {
    const { card } = mount(t, { default_tab: 'file-scanner' }, { language });
    await card._runFileScan();
    await flush();
    assert.match(text(card.shadowRoot.querySelector('[data-not-loaded]')), EXPECTED[language]);
  });

  test(`${language}: pasted YAML says the integration is not loaded`, async t => {
    const { card } = mount(t, { default_tab: 'paste-validate' }, { language });
    await card._runPasteValidation('name: x\n');
    await flush();
    assert.match(text(card.shadowRoot.querySelector('#paste-result [role="status"]')), EXPECTED[language]);
  });

  test(`${language}: Check now on a small card says the integration is not loaded`, async t => {
    const { card } = mount(t, { variant: 'tile' }, { language });
    const messages = [];
    card.addEventListener('hass-notification', event => messages.push(event.detail.message));
    await card._runSmallCheck();
    await flush();
    assert.equal(messages.length, 1);
    assert.match(messages[0], EXPECTED[language]);
  });
}

test('a compact card keeps the action row for a household member', t => {
  const { card } = mount(t, { variant: 'compact', quick_actions: ['check'] }, { admin: false });
  assert.ok(card.shadowRoot.querySelector('.hat-l-actions[data-hat-reserved]'));
});

test('warning and error small cards are tinted by the layout module', t => {
  const { card } = mount(t, { variant: 'tile' });
  const css = card.shadowRoot.querySelector('style').textContent;
  assert.match(css, /\.hat-l\[data-state=warn\],\.hat-l\[data-state=error\]\{background:linear-gradient\(var\(--hat-l-tint\)/);
});
