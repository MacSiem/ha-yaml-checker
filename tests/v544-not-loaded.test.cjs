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
const EXPECTED = { en: /YAML Checker is not loaded\. In Settings → Devices & services, find “YAML Checker” and add, enable or reload it\./,
  pl: /YAML Checker nie jest załadowany\. W menu Ustawienia → Urządzenia oraz usługi znajdź integrację „YAML Checker” i dodaj ją, włącz albo przeładuj\./ };
const MEMBER = { en: /YAML Checker is not loaded\. Ask an administrator to check the integration\./, pl: /YAML Checker nie jest załadowany\. Poproś administratora o sprawdzenie integracji\./ };
// The integration's entities as Home Assistant keeps them: loaded, not loaded
// (unavailable + restored) or, with a disabled entry, gone from the registry.
function own(kind) {
  const entities = { 'light.a': { entity_id: 'light.a', platform: 'demo' } }, states = { 'light.a': { entity_id: 'light.a', state: 'on', attributes: {} } };
  const rows = { issues_found: ['sensor', '0'], files_scanned: ['sensor', '6'], last_checked: ['sensor', '2026-12-04T10:55:00+00:00'], configuration_problem: ['binary_sensor', 'off'] };
  if (kind !== 'disabled') for (const [key, [domain, state]] of Object.entries(rows)) {
    const id = `${domain}.yc_${key}`;
    entities[id] = { entity_id: id, platform: 'ha_yaml_checker', translation_key: key };
    states[id] = kind === 'loaded' ? { entity_id: id, state, attributes: key === 'files_scanned' ? { files_not_covered: 0 } : {} }
      : { entity_id: id, state: 'unavailable', attributes: { restored: true } };
  }
  return { entities, states };
}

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

for (const variant of ['button', 'tile', 'compact']) for (const kind of ['restored', 'disabled']) for (const admin of [true, false]) for (const language of ['en', 'pl']) {
  test(`${variant}, ${kind}, ${admin ? 'administrator' : 'household member'}, ${language}: says it is not loaded, without buttons, and comes back`, async t => {
    const { card } = mount(t, { variant }, { language, admin, ...own(kind) });
    const root = card.shadowRoot.querySelector('.hat-l'), pl = language === 'pl';
    const sentence = (admin ? EXPECTED : MEMBER)[language];
    assert.equal(text(root.querySelector('.hat-l-value')), pl ? 'Niedostępna' : 'Unavailable');
    assert.equal(root.querySelectorAll('[data-hat-action]').length, 0, 'no button that cannot work');
    assert.match(root.querySelector('[data-hat-open]').getAttribute('aria-label'), sentence);
    if (variant === 'compact') assert.match(text(root.querySelector('.hat-l-notice')), sentence);
    else assert.equal(text(root.querySelector('.hat-l-secondary')), pl ? 'YAML Checker nie jest załadowany' : 'YAML Checker is not loaded');
    card.hass = { ...card._hass, ...own('loaded') };
    await flush();
    const back = card.shadowRoot.querySelector('.hat-l');
    assert.equal(text(back.querySelector('.hat-l-value')), pl ? 'Bez błędów' : 'No errors');
    assert.equal(back.querySelectorAll('[data-hat-action]').length, admin ? 1 : 0);
    assert.equal(back.querySelector('.hat-l-notice'), null);
  });
}

for (const admin of [true, false]) test(`full card, ${admin ? 'administrator' : 'household member'}: one sentence above the tabs, and everything comes back`, async t => {
  const { card } = mount(t, { default_tab: 'file-scanner' }, { language: 'pl', admin, ...own('restored') });
  const root = card.shadowRoot;
  assert.match(text(root.querySelector('[data-yc-not-loaded]')), (admin ? EXPECTED : MEMBER).pl);
  assert.equal(root.querySelector('[data-yc-last-scan]'), null);
  await card._runFileScan();
  await card._runPasteValidation('a: 1\n');
  await flush();
  if (admin) assert.equal(card._scanResult.notLoaded, true);
  card.setActiveTab('file-scanner');
  assert.equal(text(root).split('nie jest załadowany').length, 2, 'said once');
  card.hass = { ...card._hass, ...own('loaded') };
  await flush();
  assert.equal(root.querySelector('[data-yc-not-loaded]'), null);
  assert.doesNotMatch(text(root.querySelector('.card')), /nie jest załadowany/);
  assert.equal(card._pasteSyntax, null, 'the earlier paste answer is gone as well');
  assert.ok(root.querySelector('[data-yc-last-scan]'));
});

test('an entity that is only unavailable, or a card before the first states, is not "not loaded"', t => {
  const unavailable = own('restored');
  for (const state of Object.values(unavailable.states)) delete state.attributes.restored;
  assert.doesNotMatch(text(mount(t, { variant: 'compact' }, unavailable).card.shadowRoot.querySelector('.hat-l')), /not loaded/);
  assert.equal(text(mount(t, { variant: 'tile' }).card.shadowRoot.querySelector('.hat-l-value')), 'Not set up');
});
