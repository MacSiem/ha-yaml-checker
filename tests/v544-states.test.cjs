'use strict';
// 5.4.4 (docs/state-event-contract.md, C): missing entities, failures in the
// user's language, a changed account during Check now, and large results.
// Synthetic hass only; no live HA.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');
const installDialogHarness = require('./helpers/native-dialog.cjs');

const ROOT = resolve(__dirname, '..');
const source = readFileSync(resolve(ROOT, 'ha-yaml-checker.js'), 'utf8');
const turn = () => new Promise(done => setImmediate(done));
const flush = async () => { for (let index = 0; index < 8; index++) await turn(); };
const text = node => node?.textContent.replace(/\s+/g, ' ').trim();

function mount(t, config, { language = 'en', admin = true, ...rest } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  window.scrollTo = () => {};
  window.confirm = () => true;
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  installDialogHarness(window);
  window.eval(source);
  t.after(() => window.close());
  const ids = { issues_found: 'sensor.yc_errors', files_scanned: 'sensor.yc_files', configuration_problem: 'binary_sensor.yc_problem' };
  const entities = Object.fromEntries(Object.entries(ids).map(([key, id]) => [id, { entity_id: id, platform: 'ha_yaml_checker', translation_key: key }]));
  const states = { 'sensor.yc_errors': { state: '0', attributes: {} }, 'sensor.yc_files': { state: '6', attributes: { files_not_covered: 0 } },
    'binary_sensor.yc_problem': { state: 'off', attributes: {} } };
  const hass = {
    user: { id: 'qa', is_admin: admin, name: 'User' }, language, locale: { language, time_format: '24', time_zone: 'server' },
    config: { time_zone: 'Europe/Warsaw', components: ['ha_yaml_checker'] }, themes: { darkMode: false, themes: {} },
    entities, states, services: { ha_yaml_checker: { scan: {} } }, connection: { connected: true },
    callWS: async () => [], callApi: async () => ({ version: '2026.10.0', components: [], config_dir: '/config' }), callService: async () => {}, ...rest,
  };
  const card = window.document.createElement('ha-yaml-checker');
  card.setConfig({ type: 'custom:ha-yaml-checker', ...config });
  window.document.body.append(card);
  card.hass = hass;
  return { window, card, hass };
}

const GONE = { tap_target: 'more-info', tap_entity: 'light.gone' };
const LONG = { en: { true: /Entity not found: light\.gone .*Edit this card/, false: /Entity not found: light\.gone .*Ask an administrator/ },
  pl: { true: /Nie znaleziono encji: light\.gone .*Edytuj tę kartę/, false: /Nie znaleziono encji: light\.gone .*Poproś administratora/ } };
for (const variant of ['button', 'tile', 'compact', 'full']) for (const language of ['en', 'pl']) for (const admin of [true, false]) {
  test(`${variant}, ${language}, ${admin ? 'administrator' : 'household member'}: a missing entity is named until it is back`, async t => {
    const { card, hass } = mount(t, { ...(variant === 'full' ? {} : { variant }), ...GONE }, { language, admin });
    const root = card.shadowRoot, long = LONG[language][admin];
    if (variant === 'full') assert.match(text(root.querySelector('[data-yc-missing][role="status"]')), long);
    else {
      const small = root.querySelector('.hat-l');
      assert.equal(small.dataset.state, 'warn');
      assert.match(small.querySelector('[data-hat-open]').getAttribute('title'), long);
      if (variant === 'compact') assert.match(text(small.querySelector('.hat-l-notice')), long);
      else assert.equal(text(small.querySelector('.hat-l-secondary')), language === 'pl' ? 'Brak encji' : 'Missing entity');
    }
    card.hass = { ...hass, states: { ...hass.states, 'light.gone': { state: 'on', attributes: {} } } };
    await flush();
    assert.equal(root.querySelector('p[data-yc-missing], [data-yc-missing] .hat-l'), null);
    assert.doesNotMatch(root.querySelector('.hat-l, .card').outerHTML, /light\.gone/);
  });
}

test('Check now: the answer never reaches another account, role or connection, and the button is free', async t => {
  for (const change of [{ user: { id: 'other', is_admin: true } }, { connection: { connected: true } }, { user: { id: 'qa', is_admin: false } }]) {
    let release;
    const { card, hass } = mount(t, { variant: 'tile' }, { callService: () => new Promise((_done, fail) => { release = fail; }) });
    const messages = [];
    card.addEventListener('hass-notification', event => messages.push(event.detail.message));
    const run = card._runSmallCheck();
    assert.equal(card.shadowRoot.querySelector('[data-hat-action]').disabled, true);
    card.hass = { ...hass, ...change };
    release(new Error('x'));
    await run;
    assert.deepEqual(messages, []);
    assert.equal(card.shadowRoot.querySelector('[data-hat-action]')?.disabled ?? false, false);
  }
});

test('Check now answers in the language of the moment', async t => {
  let release;
  const { card, hass } = mount(t, { variant: 'tile' }, { callService: () => new Promise(done => { release = done; }) });
  const messages = [];
  card.addEventListener('hass-notification', event => messages.push(event.detail.message));
  const run = card._runSmallCheck();
  card.hass = { ...hass, language: 'pl' };
  release();
  await run;
  assert.deepEqual(messages, ['Skan plików zakończony.']);
});

const RAW = 'RAW-backend_code: HTTP 500';
const FAILURES = [
  [{ status_code: 500, body: { message: RAW } }, /Home Assistant did not complete the request/, /Home Assistant nie wykonał żądania/],
  [{ code: 'unauthorized', message: RAW }, /requires an administrator account/, /wymaga konta administratora/],
  [{ code: 'unknown_command', message: RAW }, /does not offer this check/, /nie udostępnia tego sprawdzenia/],
  [{ code: 3, message: RAW }, /connection to Home Assistant was lost/, /Utracono połączenie z Home Assistant/],
];
test('every failure of the file scan and the system scan is a sentence, also after a language change', async t => {
  for (const [failure, en, pl] of FAILURES) for (const where of ['callApi', 'callWS']) {
    const { card, hass } = mount(t, { default_tab: 'file-scanner' }, { [where]: async message => { if (where === 'callApi' || message.type === 'ha_yaml_checker/scan_files') throw failure; return []; } });
    await card._runFileScan();
    const said = () => text(card.shadowRoot.querySelector('.error-box'));
    assert.match(said(), en);
    assert.doesNotMatch(text(card.shadowRoot.querySelector('.card')), /RAW/);
    card._entityResult = { error: 'x', cause: failure };
    card.setActiveTab('entity-validator');
    assert.match(said(), en);
    card._lang = 'pl'; card._hass = { ...hass, language: 'pl' }; card._render();
    assert.match(said(), pl);
  }
});

test('a rejected template shows the message of Home Assistant only as a labelled detail', async t => {
  for (const [language, lead] of [['en', 'Home Assistant could not run this template. Details from Home Assistant: TemplateSyntaxError: x'],
    ['pl', 'Home Assistant nie mógł wykonać tego szablonu. Szczegóły z Home Assistant: TemplateSyntaxError: x']]) {
    let failure = { status_code: 400, body: { message: 'TemplateSyntaxError: x' } };
    const { card } = mount(t, { default_tab: 'template-tester' }, { language, callApi: async () => { throw failure; } });
    card._templateValue = '{{ x }';
    await card._runTemplateTester();
    assert.equal(text(card.shadowRoot.querySelector('.error-box')), lead);
    failure = { status_code: 500, body: { message: RAW } };
    await card._runTemplateTester();
    assert.doesNotMatch(text(card.shadowRoot.querySelector('.error-box')), /RAW/);
  }
});

test('the Polish card names tabs as they are labelled and has no English leftovers', async t => {
  const { card } = mount(t, { default_tab: 'file-scanner' }, { language: 'pl' });
  await card._runFileScan();
  const tab = text(card.shadowRoot.querySelector('[data-tab="config-check"]')).replace(/^\W+/u, '');
  assert.match(text(card.shadowRoot.querySelector('[data-not-covered]')), new RegExp(`użyj zakładki ${tab} \\(`));
  card._entityResult = { totalEntities: 1, totalAutomations: 1, totalScripts: 0, domainCounts: {}, broken: [{ entity: 'light.x', in: 'A', type: 'automation' }], dupIds: [] };
  card.setActiveTab('entity-validator');
  assert.match(text(card.shadowRoot.querySelector('.issue-item.error')), /light\.x w automatyzacji: A/);
  assert.equal(text(card.shadowRoot.querySelector('.donate-section a')), 'Opcjonalne wsparcie HA Tools');
  assert.equal(card.shadowRoot.querySelector('.support-dismiss').getAttribute('aria-label'), 'Ukryj odnośnik wsparcia');
});

test('no Polish text says "w Ustawienia"', () => {
  for (const file of ['ha-yaml-checker.js', 'README.md', 'CHANGELOG.md', 'custom_components/ha_yaml_checker/translations/pl.json', 'custom_components/ha_yaml_checker/notifications.py']) {
    assert.doesNotMatch(readFileSync(resolve(ROOT, file), 'utf8'), /w\s+Ustawienia/, file);
  }
});

test('a list shows at most 500 rows and says how many more there are', async t => {
  const { card } = mount(t, {}, { language: 'en' });
  const many = Array.from({ length: 4000 }, (_, index) => index);
  const more = () => [...card.shadowRoot.querySelectorAll('[data-more-rows]')].map(text);
  card._checkResult = { ok: false, errors: many.map(n => ({ message: `e${n}` })), warnings: many.map(n => ({ message: `w${n}` })), ts: '' };
  card.setActiveTab('config-check');
  assert.equal(card.shadowRoot.querySelectorAll('.issue-item').length, 1000);
  assert.deepEqual(more(), ['...and 3500 more', '...and 3500 more']);
  card._entityResult = { totalEntities: 1, totalAutomations: 1, totalScripts: 0, domainCounts: {}, broken: many.map(n => ({ entity: `light.x${n}`, in: 'A' })), dupIds: many.map(n => ({ id: n, alias: 'A' })) };
  card.setActiveTab('entity-validator');
  assert.equal(more().length, 2);
  const row = (file, status, reason) => ({ file, status, reason });
  card._scanResult = { ...card.constructor.graphResult({ files: many.flatMap(n => [row(`a${n}`, 'pass'), row(`b${n}`, 'fail')]),
    include_problems: many.map(n => ({ file: `c${n}`, reason: 'missing', tag: '!include' })), include_notes: [] }), ts: '' };
  card.setActiveTab('file-scanner');
  assert.ok(card.shadowRoot.querySelectorAll('.file-item').length <= 1500);
  assert.equal(more().at(1), '...and 3500 more', 'counted from all includes, not from the part that was kept');
  card._pasteValue = card._pasteValidatedValue = 'x'; card._pasteSyntax = { status: 'invalid' };
  card._pasteErrors = { errors: many.map(n => ({ line: n + 1, msg: `m${n}`, severity: 'error' })), warnings: [], lineCount: 4000 };
  card.setActiveTab('paste-validate');
  assert.deepEqual(more(), ['...and 3500 more']);
});

test('checking pasted YAML copies a number of lines proportional to its length', t => {
  const { window, card } = mount(t, {});
  const real = window.Array.prototype.slice;
  let copied = 0;
  window.Array.prototype.slice = function (...args) { const out = real.apply(this, args); copied += out.length; return out; };
  try {
    const work = lines => { copied = 0; card._validateYAML('key:\n'.repeat(lines)); return copied; };
    const small = work(500), large = work(2000);
    assert.ok(large <= Math.max(small, 500) * 4.5, `${small} -> ${large}`);
  } finally { window.Array.prototype.slice = real; }
});

test('the references of an automation are read once', async t => {
  const { card } = mount(t, { default_tab: 'entity-validator' }, {
    states: Object.fromEntries(Array.from({ length: 30 }, (_, n) => [`automation.a${n}`, { state: 'on', attributes: {} }])),
    callWS: async message => message.type === 'automation/config' ? { config: { id: message.entity_id, action: [{ entity_id: 'light.gone' }] } } : [] });
  const real = card._entityReferences;
  let reads = 0;
  card._entityReferences = function (config) { reads++; return real.call(this, config); };
  await card._runEntityValidation();
  assert.equal(card._entityResult.broken.length, 30);
  assert.equal(reads, 30);
});

test('both copies of the card are identical', () => {
  assert.equal(readFileSync(resolve(ROOT, 'custom_components/ha_yaml_checker/www/ha-yaml-checker.js'), 'utf8'), source);
});
