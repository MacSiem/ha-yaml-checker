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
  pl: /YAML Checker nie jest załadowany\. W menu Ustawienia → Urządzenia oraz usługi znajdź integrację „YAML Checker” i dodaj ją, włącz albo wybierz „Wczytaj ponownie”\./ };
const MEMBER = { en: /YAML Checker is not loaded\. Ask an administrator to check the integration\./, pl: /YAML Checker nie jest załadowany\. Poproś administratora o sprawdzenie integracji\./ };
// The integration's entities as Home Assistant keeps them: loaded, not loaded
// (unavailable + restored) or, with a disabled entry or disabled entities, none.
function own(kind) {
  const entities = { 'light.a': { entity_id: 'light.a', platform: 'demo' } }, states = { 'light.a': { entity_id: 'light.a', state: 'on', attributes: {} } };
  const rows = { issues_found: ['sensor', '0'], files_scanned: ['sensor', '6'], last_checked: ['sensor', '2026-12-04T10:55:00+00:00'], configuration_problem: ['binary_sensor', 'off'] };
  if (kind !== 'none') for (const [key, [domain, state]] of Object.entries(rows)) {
    const id = `${domain}.yc_${key}`;
    entities[id] = { entity_id: id, platform: 'ha_yaml_checker', translation_key: key };
    states[id] = kind === 'loaded' ? { entity_id: id, state, attributes: key === 'files_scanned' ? { files_not_covered: 0 } : {} }
      : { entity_id: id, state: 'unavailable', attributes: { restored: true } };
  }
  return { entities, states };
}

function mount(t, config, { language = 'en', admin = true, states = {}, entities = {}, state = 'RUNNING', installed = true, entry } = {}) {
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
    config: { state, time_zone: 'Europe/Warsaw', components: installed ? ['ha_yaml_checker'] : ['demo'] }, themes: { darkMode: false, themes: {} },
    entities, states, services: { ha_yaml_checker: { scan: {} } }, connection: { connected: true },
    callWS: async message => { if (entry && message.type === 'config_entries/get') return entry(message); if (message.type.startsWith('ha_yaml_checker/')) throw { ...notLoaded }; return []; },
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

for (const variant of ['button', 'tile', 'compact']) for (const admin of [true, false]) for (const language of ['en', 'pl']) {
  test(`${variant}, ${admin ? 'administrator' : 'household member'}, ${language}: says it is not loaded, without buttons, and comes back`, async t => {
    const { card } = mount(t, { variant }, { language, admin, ...own('restored') });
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

const ENTRY = { disabled: [{ domain: 'ha_yaml_checker', state: 'not_loaded', disabled_by: 'user' }], absent: [],
  not_loaded: [{ domain: 'ha_yaml_checker', state: 'setup_error', disabled_by: null }],
  entities_off: [{ domain: 'ha_yaml_checker', state: 'loaded', disabled_by: null }] };
// state: value of the small sizes, line of button and tile, sentence for an administrator and for a household member.
const SAYS = {
  disabled: { en: ['Disabled', 'YAML Checker is disabled', 'YAML Checker is disabled. In Settings → Devices & services, enable “YAML Checker”.', 'YAML Checker is disabled. Ask an administrator to enable the integration.'],
    pl: ['Wyłączony', 'YAML Checker jest wyłączony', 'YAML Checker jest wyłączony. W menu Ustawienia → Urządzenia oraz usługi włącz integrację „YAML Checker”.', 'YAML Checker jest wyłączony. Poproś administratora o włączenie integracji.'] },
  absent: { en: ['Not set up', 'The integration is not set up', 'The YAML Checker integration is not set up. In Settings → Devices & services, add “YAML Checker”. If it is not on the list, first install it in HACS as an integration and restart Home Assistant.', 'The YAML Checker integration is not set up. Ask an administrator to add it.'],
    pl: ['Nieskonfigurowane', 'Integracja nie jest skonfigurowana', 'Integracja YAML Checker nie jest skonfigurowana. W menu Ustawienia → Urządzenia oraz usługi dodaj integrację „YAML Checker”. Jeśli nie ma jej na liście, najpierw zainstaluj ją w HACS jako integrację i uruchom Home Assistant ponownie.', 'Integracja YAML Checker nie jest skonfigurowana. Poproś administratora o jej dodanie.'] },
  not_loaded: { en: ['Unavailable', 'YAML Checker is not loaded', 'YAML Checker is not loaded. In Settings → Devices & services, find “YAML Checker” and add, enable or reload it. If its files are gone, install it again in HACS as an integration and restart Home Assistant.', 'YAML Checker is not loaded. Ask an administrator to check the integration.'],
    pl: ['Niedostępna', 'YAML Checker nie jest załadowany', 'YAML Checker nie jest załadowany. W menu Ustawienia → Urządzenia oraz usługi znajdź integrację „YAML Checker” i dodaj ją, włącz albo wybierz „Wczytaj ponownie”. Jeśli brakuje jej plików, zainstaluj ją ponownie w HACS jako integrację i uruchom Home Assistant ponownie.', 'YAML Checker nie jest załadowany. Poproś administratora o sprawdzenie integracji.'] },
  entities_off: { en: ['No data', 'Its entities are disabled', 'The YAML Checker entities with the scan result are disabled. In Settings → Devices & services → YAML Checker, enable them.', 'The YAML Checker entities with the scan result are disabled. Ask an administrator to enable them.'],
    pl: ['Brak danych', 'Jego encje są wyłączone', 'Encje YAML Checker z wynikiem skanu są wyłączone. Włącz je w menu Ustawienia → Urządzenia oraz usługi → YAML Checker.', 'Encje YAML Checker z wynikiem skanu są wyłączone. Poproś administratora o ich włączenie.'] },
};
for (const [state, words] of Object.entries(SAYS)) for (const language of ['en', 'pl']) for (const admin of [true, false]) {
  test(`${state}, ${language}, ${admin ? 'administrator' : 'household member'}: every size says it, and it goes away`, async t => {
    const [value, line] = words[language], sentence = words[language][admin ? 2 : 3];
    for (const variant of ['button', 'tile', 'compact', 'full']) {
      const asked = [];
      const { card } = mount(t, variant === 'full' ? {} : { variant }, { language, admin, ...own('none'), entry: message => { asked.push(message); return ENTRY[state]; } });
      await flush();
      const root = card.shadowRoot;
      assert.deepEqual(asked.map(message => ({ ...message })), [{ type: 'config_entries/get', domain: 'ha_yaml_checker' }]);
      if (variant === 'full') {
        const shown = text(root.querySelector('[data-yc-not-loaded], [data-yc-state]'));
        // The card's own checks work then, so the full card claims nothing.
        if (state === 'entities_off' || state === 'absent') assert.equal(shown, undefined); else assert.equal(shown?.replace(/^\W+ (?=\p{L})/u, ''), sentence);
      } else {
        assert.equal(text(root.querySelector('.hat-l-value')), value);
        assert.equal(root.querySelectorAll('[data-hat-action]').length, admin && state === 'entities_off' ? 1 : 0);
        assert.ok(root.querySelector('[data-hat-open]').getAttribute('aria-label').includes(sentence));
        assert.equal(text(root.querySelector(variant === 'compact' ? '.hat-l-notice' : '.hat-l-secondary')), variant === 'compact' ? sentence : line);
      }
      card.hass = { ...card._hass, ...own('loaded') };
      await flush();
      assert.ok(!text(root).includes(sentence) && !text(root).includes(line));
      assert.equal(asked.length, 1);
    }
  });
}

test('only the result entities are disabled: not "not set up", and nothing is asked', async t => {
  const some = own('loaded'), asked = [];
  for (const id of Object.keys(some.entities)) if (id.startsWith('binary_sensor.') || id.endsWith('issues_found')) { delete some.entities[id]; delete some.states[id]; }
  const { card } = mount(t, { variant: 'tile' }, { ...some, entry: message => { asked.push(message); return []; } });
  await flush();
  assert.equal(text(card.shadowRoot.querySelector('.hat-l-value')), 'No data');
  assert.equal(text(card.shadowRoot.querySelector('.hat-l-secondary')), 'Its entities are disabled');
  assert.equal(asked.length, 0);
});

for (const state of ['NOT_RUNNING', 'STARTING']) for (const kind of ['restored', 'none']) for (const language of ['en', 'pl']) {
  test(`${state}, ${kind}, ${language}: Home Assistant is starting, in every size and without a question`, async t => {
    const sentence = language === 'pl' ? 'Home Assistant się uruchamia' : 'Home Assistant is starting';
    for (const variant of ['button', 'tile', 'compact', 'full']) {
      const asked = [];
      const { card } = mount(t, variant === 'full' ? {} : { variant }, { language, state, ...own(kind), entry: message => { asked.push(message); return ENTRY.disabled; } });
      await flush();
      const root = card.shadowRoot;
      assert.ok(text(root.querySelector(variant === 'full' ? '[data-yc-state]' : '.hat-l')).includes(sentence), variant);
      assert.equal(root.querySelectorAll('[data-hat-action]').length, 0);
      assert.equal(asked.length, 0);
      card.hass = { ...card._hass, config: { ...card._hass.config, state: 'RUNNING' } };
      await flush();
      assert.ok(!text(root).includes(sentence));
      assert.equal(asked.length, kind === 'none' ? 1 : 0);
    }
  });
}

test('a full card without the integration says nothing while Home Assistant starts', t => {
  const { card } = mount(t, {}, { state: 'STARTING', installed: false, ...own('none') });
  assert.equal(card.shadowRoot.querySelector('[data-yc-state], [data-yc-not-loaded]'), null);
});

// Date.now and setTimeout of the card's window, moved by the test.
function clock(window) {
  let now = 1_800_000_000_000, id = 0;
  const timers = new Map();
  window.Date.now = () => now;
  window.setTimeout = (run, wait = 0) => { timers.set(++id, { at: now + wait, run }); return id; };
  window.clearTimeout = key => timers.delete(key);
  return async ms => {
    now += ms;
    for (const [key, timer] of [...timers]) if (timer.at <= now) { timers.delete(key); timer.run(); }
    await flush();
  };
}
const push = card => { card.hass = { ...card._hass, states: { ...card._hass.states, 'light.a': { entity_id: 'light.a', state: String(Math.random()), attributes: {} } } }; };

for (const variant of ['tile', 'compact', 'full']) test(`${variant}: hass changing while the answer is on its way asks nothing more`, async t => {
  let answer, asked = 0;
  const { window, card } = mount(t, variant === 'full' ? {} : { variant }, { ...own('none'), entry: () => { asked++; return new Promise(done => { answer = done; }); } });
  const other = window.document.createElement('ha-yaml-checker');
  other.setConfig({ type: 'custom:ha-yaml-checker', variant: 'tile' });
  window.document.body.append(other);
  other.hass = card._hass;
  const hold = async () => { for (let index = 0; index < 200; index++) { push(card); push(other); if (index % 20 === 0) await turn(); } };
  await hold();
  assert.equal(asked, 1, 'one question for both cards');
  if (variant !== 'full') assert.equal(text(card.shadowRoot.querySelector('.hat-l-value')), 'Loading…');
  answer(ENTRY.disabled);
  await flush();
  assert.match(text(card.shadowRoot), /YAML Checker is disabled/);
  assert.match(text(other.shadowRoot), /YAML Checker is disabled/);
  await hold();
  await flush();
  assert.equal(asked, 1, 'the answer does not start the next question');
});

test('a failed question is repeated after 5, 10 … 120 seconds and no sooner', async t => {
  let asked = 0, works = false;
  const { window, card } = mount(t, { variant: 'tile' }, { ...own('loaded'), entry: () => { asked++; if (works) return ENTRY.disabled; throw new Error('x'); } });
  const pass = clock(window);
  card.hass = { ...card._hass, ...own('none') };
  await flush();
  assert.equal(asked, 1);
  assert.equal(text(card.shadowRoot.querySelector('.hat-l-value')), 'No data');
  assert.doesNotMatch(text(card.shadowRoot), /not loaded|not set up/i);
  let expected = 1;
  for (const seconds of [5, 10, 20, 40, 80, 120, 120]) {
    for (let index = 0; index < 50; index++) push(card);
    await pass(seconds * 1000 - 100);
    for (let index = 0; index < 50; index++) push(card);
    await flush();
    assert.equal(asked, expected, `before ${seconds} s`);
    await pass(200); // Home Assistant is quiet: the timer alone asks again
    assert.equal(asked, ++expected, `after ${seconds} s`);
  }
  works = true;
  await pass(121000);
  assert.match(text(card.shadowRoot), /YAML Checker is disabled/);
  card.remove();
  await pass(600000);
  assert.equal(asked, expected + 1, 'a removed card asks nothing');
});

test('an answer for another user is not used', async t => {
  let answer, asked = 0;
  const { card } = mount(t, { variant: 'tile' }, { ...own('none'), entry: () => { asked++; return new Promise(done => { answer ??= done; }); } });
  await flush();
  card.hass = { ...card._hass, user: { id: 'other', is_admin: false } };
  await flush();
  assert.equal(asked, 2);
  answer(ENTRY.disabled);
  await flush();
  assert.equal(text(card.shadowRoot.querySelector('.hat-l-value')), 'Loading…');
});

for (const [language, needs] of [['en', 'This check needs the optional YAML Checker integration.'], ['pl', 'Do tego sprawdzenia potrzebna jest opcjonalna integracja YAML Checker.']]) for (const admin of [true, false]) for (const installed of [false, true]) {
  test(`full card on its own, ${language}, ${admin ? 'administrator' : 'household member'}, component ${installed ? 'loaded' : 'absent'}: only the checks that need the integration say so`, async t => {
    let answer;
    const { card } = mount(t, {}, { language, admin, installed, ...own('none'), entry: () => new Promise(done => { answer = done; }) });
    await flush();
    const root = card.shadowRoot, count = () => text(root.querySelector('.card')).split(needs).length - 1;
    card.setActiveTab('file-scanner');
    await card._runFileScan();
    answer([]); // also when the answer comes after the scan
    await flush();
    assert.equal(count(), 1);
    assert.ok(text(root.querySelector('[data-needs-integration]')).endsWith(needs));
    assert.equal(root.querySelector('[data-yc-state], [data-yc-not-loaded], [data-not-loaded]'), null);
    card.setActiveTab('paste-validate');
    assert.equal(count(), 0);
    await card._runPasteValidation('a: 1\n');
    assert.equal(count(), 1);
    assert.match(text(root.querySelector('#paste-result [role="status"]')), language === 'pl' ? /Składnia YAML niezweryfikowana\. Do tego/ : /YAML syntax not verified\. This check/);
    for (const tab of ['config-check', 'entity-validator', 'template-tester', 'common-issues']) { card.setActiveTab(tab); assert.equal(count(), 0, tab); }
    assert.doesNotMatch(text(root.querySelector('.card')), /Ask an administrator to add|Poproś administratora o jej|nie jest skonfigurowana|not set up/);
  });
}

test('small cards added and removed leave nothing behind', async t => {
  let asked = 0;
  const { window, card } = mount(t, { variant: 'tile' }, { ...own('none'), entry: () => { asked++; return ENTRY.disabled; } });
  await flush();
  const record = card._entryRecord, listeners = new Map();
  assert.ok(record.cards.has(card));
  for (const target of [window, window.document]) {
    const { addEventListener: add, removeEventListener: remove } = target;
    target.addEventListener = (type, ...rest) => { listeners.set(type, (listeners.get(type) || 0) + 1); return add.call(target, type, ...rest); };
    target.removeEventListener = (type, ...rest) => { listeners.set(type, (listeners.get(type) || 0) - 1); return remove.call(target, type, ...rest); };
  }
  const added = [];
  for (let index = 0; index < 60; index++) {
    const other = window.document.createElement('ha-yaml-checker');
    other.setConfig({ type: 'custom:ha-yaml-checker', ...(index % 4 ? { variant: ['button', 'tile', 'compact'][index % 3] } : {}) });
    window.document.body.append(other);
    other.hass = card._hass;
    added.push(other);
  }
  await flush();
  assert.equal(record.cards.size, 61);
  assert.equal(asked, 1);
  // Moved in the dashboard editor: taken out and put back in one step.
  window.document.body.prepend(added[0]);
  assert.ok(record.cards.has(added[0]));
  for (const other of added) other.remove();
  card.remove();
  assert.equal(record.cards.size, 0);
  for (const other of added) assert.equal(other._entryRecord, null);
  // Home Assistant may still hand its state to a removed card.
  for (const other of added) other.hass = { ...card._hass };
  await flush();
  assert.equal(record.cards.size, 0);
  // jsdom itself keeps one mouseover and one mouseout for :hover; the card uses neither.
  assert.deepEqual([...listeners].filter(([type, count]) => count !== 0 && !/^mouse(over|out)$/.test(type)), [], 'every listener outside the card is removed');
  window.document.body.append(card);
  assert.ok(record.cards.has(card), 'put back: listening again');
});

test('a card removed while the question is on its way is not kept', async t => {
  let answer;
  const { card } = mount(t, { variant: 'tile' }, { ...own('none'), entry: () => new Promise(done => { answer = done; }) });
  await flush();
  const record = card._entryRecord;
  card.remove();
  assert.equal(record.cards.size, 0);
  answer(ENTRY.disabled);
  await flush();
  assert.equal(record.cards.size, 0);
  assert.equal(record.value, 'disabled');
});
