'use strict';
// 5.4.1: migration from the HACS Dashboard (card-only) install with no gap.
// Administrators see a card-only notice without the integration, and a
// double-load notice only while a second copy of the card loads next to the
// integration's own. Household members never see either. The full card shows
// the last file scan from the integration's entities; a narrow sidebar panel
// gets Home Assistant's toolbar; card layout 1.0.3 is inlined once.
// Synthetic hass only; no live HA.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const SOURCES = ['ha-yaml-checker.js', 'custom_components/ha_yaml_checker/www/ha-yaml-checker.js'];
const read = file => readFileSync(path.join(ROOT, file), 'utf8');
const LAYOUT_SHA = '23dc9e1be8262e1f655f74cdb2d1e1de19738d269f8810832cf1f5a31af2a9a5';
const CARD_ONLY = ['lovelace', 'frontend'];
const WITH_INTEGRATION = ['lovelace', 'frontend', 'ha_yaml_checker'];
const ADMIN = { id: 'qa-admin', is_admin: true, name: 'Admin' };
const MEMBER = { id: 'qa-member', is_admin: false, name: 'Member' };
const text = node => node?.textContent.replace(/\s+/g, ' ').trim();

// Contract entities (platform ha_yaml_checker, found by translation_key; the
// entity IDs follow the user's language, as on a Polish home).
function entities({ errors = '0', warnings = '0', files = '54', notCovered = 0, problem = 'off', checked = '2026-12-07T02:17:00.000Z' } = {}) {
  const registry = {}, states = {};
  const add = (entity_id, translation_key, state, attributes = {}) => {
    registry[entity_id] = { entity_id, platform: 'ha_yaml_checker', translation_key };
    states[entity_id] = { entity_id, state, attributes };
  };
  add('sensor.yaml_checker_znalezione_problemy', 'issues_found', errors);
  add('sensor.yaml_checker_ostrzezenia_skanu', 'warnings', warnings);
  add('sensor.yaml_checker_sprawdzone_pliki', 'files_scanned', files, { includes_not_checked: 0, files_not_covered: notCovered, outside_include_graph: 0 });
  add('sensor.yaml_checker_ostatnie_sprawdzenie', 'last_checked', checked);
  add('binary_sensor.yaml_checker_problem_konfiguracji', 'configuration_problem', problem);
  return { entities: registry, states };
}

function shell({ foreign = null, beforeLoad } = {}) {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/dashboard-test/yaml' });
  const { window } = dom;
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  window.scrollTo = () => {};
  if (foreign) {
    // An inert tag: never fetched or run, but listed like a loaded module.
    const script = window.document.createElement('script');
    script.type = 'qa-inert';
    script.setAttribute('src', foreign);
    window.document.head.append(script);
  }
  beforeLoad?.(window);
  window.eval(read(SOURCES[0]));
  const calls = [];
  // Home Assistant keeps one connection object across state pushes.
  const connection = { connected: true };
  const hassFor = ({ language = 'en', user = ADMIN, components = WITH_INTEGRATION, data = { entities: {}, states: {} } } = {}) => ({
    language, user, locale: { language, time_format: '24', time_zone: 'server' },
    config: { components, time_zone: 'Europe/Warsaw' }, themes: { darkMode: false, themes: {} },
    connection, services: {}, entities: data.entities, states: data.states,
    callWS: async message => { calls.push(message.type); return []; }, callApi: async () => ({}), callService: async () => ({}),
  });
  const mount = (hass, config = {}) => {
    const card = window.document.createElement('ha-yaml-checker');
    card.setConfig({ type: 'custom:ha-yaml-checker', show_support: false, ...config });
    window.document.body.append(card);
    card.hass = hass;
    return card;
  };
  return { dom, window, mount, hassFor, calls };
}

const notice = card => card.shadowRoot.querySelector('.migration-notice');

for (const language of ['en', 'pl']) {
  const pl = language === 'pl';

  test(`${language}: with the integration and no second copy an administrator sees no migration notice`, () => {
    const { dom, mount, hassFor } = shell();
    try {
      const card = mount(hassFor({ language }));
      assert.equal(notice(card), null);
      assert.equal(card.shadowRoot.querySelector('[data-migration-notice]'), null, 'the 5.4.0 HACS move notice is gone');
    } finally { dom.window.close(); }
  });

  for (const foreign of ['/hacsfiles/ha-yaml-checker/ha-yaml-checker.js?hacstag=1', '/local/community/ha-yaml-checker/ha-yaml-checker.js', '/local/my-cards/ha-yaml-checker.js']) {
    test(`${language}: double-load notice names ${foreign.split('?')[0]} and points to the repair`, () => {
      const { dom, window, mount, hassFor } = shell({ foreign });
      try {
        const card = mount(hassFor({ language }));
        const box = notice(card);
        assert.equal(box.dataset.notice, 'double-load');
        assert.equal(box.getAttribute('role'), 'status');
        assert.equal(box.querySelector('code').textContent, foreign.split('?')[0]);
        const link = box.querySelector('a.migration-link');
        assert.equal(link.getAttribute('href'), '/config/repairs');
        assert.equal(link.hasAttribute('target'), false, 'Repairs opens in Home Assistant');
        assert.equal(text(box), pl
          ? `Karta YAML Checker ładuje się też z ${foreign.split('?')[0]}. Otwórz Ustawienia → Naprawy i wybierz „Przełącz zasób YAML Checker” – karty działają dalej. Potem usuń wpis Dashboard w HACS.×`
          : `The YAML Checker card also loads from ${foreign.split('?')[0]}. Open Settings → Repairs and select “Switch the YAML Checker resource” – your cards keep working. Then remove the Dashboard entry in HACS.×`);
        const close = box.querySelector('.migration-dismiss');
        assert.equal(close.getAttribute('aria-label'), pl ? 'Ukryj informację o migracji' : 'Dismiss migration notice');
        close.click();
        assert.equal(notice(card), null);
        assert.equal(window.localStorage.getItem('ha-yaml-checker-migration-notice-v1-dismissed'), '1');
        assert.equal(window.localStorage.getItem('ha-yaml-checker-card-only-notice-v1-dismissed'), null);
        assert.equal(notice(mount(hassFor({ language }))), null, 'stays closed on a new card');
      } finally { dom.window.close(); }
    });
  }

  test(`${language}: card-only notice links the README steps and closes separately`, () => {
    const { dom, window, mount, hassFor, calls } = shell({ foreign: '/hacsfiles/ha-yaml-checker/ha-yaml-checker.js' });
    try {
      const card = mount(hassFor({ language, components: CARD_ONLY }));
      const box = notice(card);
      assert.equal(box.dataset.notice, 'card-only');
      const link = box.querySelector('a.migration-link');
      assert.equal(link.getAttribute('href'), pl
        ? 'https://github.com/MacSiem/ha-yaml-checker#migracja-z-instalacji-dashboard-sama-karta--bez-przerwy'
        : 'https://github.com/MacSiem/ha-yaml-checker#migrating-from-the-dashboard-card-only-install--no-downtime');
      assert.equal(link.getAttribute('target'), '_blank');
      assert.equal(link.getAttribute('rel'), 'noopener noreferrer');
      assert.equal(text(box), pl
        ? 'Integracja YAML Checker nie jest zainstalowana – HACS zainstalował tylko kartę. Karta działa dalej; kroki są w README: „Migracja z instalacji Dashboard bez przerwy”.×'
        : 'The YAML Checker integration is not installed – HACS installed only the card. The card keeps working; see “Migrating from the Dashboard install with no downtime” in the README.×');
      // Without the integration nothing claims an error: no error box, no last scan, no integration call.
      assert.equal(card.shadowRoot.querySelector('.error-box'), null);
      assert.equal(card.shadowRoot.querySelector('[data-yc-last-scan]'), null);
      assert.deepEqual(calls.filter(type => type.startsWith('ha_yaml_checker/')), []);
      box.querySelector('.migration-dismiss').click();
      assert.equal(window.localStorage.getItem('ha-yaml-checker-card-only-notice-v1-dismissed'), '1');
      assert.equal(window.localStorage.getItem('ha-yaml-checker-migration-notice-v1-dismissed'), null);
      assert.equal(notice(mount(hassFor({ language, components: CARD_ONLY }))), null);
      // The double-load notice has its own key: installing the integration shows it.
      assert.equal(notice(mount(hassFor({ language }))).dataset.notice, 'double-load');
    } finally { dom.window.close(); }
  });

  test(`${language}: household members and inactive administrators see no notice`, () => {
    const { dom, mount, hassFor } = shell({ foreign: '/hacsfiles/ha-yaml-checker/ha-yaml-checker.js' });
    try {
      for (const components of [CARD_ONLY, WITH_INTEGRATION]) {
        for (const user of [MEMBER, { ...ADMIN, is_active: false }, null]) {
          assert.equal(notice(mount(hassFor({ language, user, components }))), null);
        }
      }
      // A notice disappears when the same card gets a household member's hass.
      const card = mount(hassFor({ language }));
      assert.ok(notice(card));
      card.hass = hassFor({ language, user: MEMBER });
      assert.equal(notice(card), null);
    } finally { dom.window.close(); }
  });

  test(`${language}: the full card shows the last file scan from the integration's entities`, () => {
    const { dom, mount, hassFor, calls } = shell();
    try {
      const card = mount(hassFor({ language, data: entities() }));
      const line = card.shadowRoot.querySelector('[data-yc-last-scan]');
      assert.equal(text(line), pl ? 'Ostatni skan plików: Bez błędów · 54 pliki · sprawdzono 03:17' : 'Last file scan: No errors · 54 files · checked 03:17');
      assert.equal(line.dataset.state, 'ok');
      assert.equal(calls.length, 0, 'entity states only, no request');
      // A new result updates the same line in place.
      card.hass = hassFor({ language, data: entities({ errors: '2', files: '52', problem: 'on', checked: '2026-12-07T09:05:00.000Z' }) });
      const after = card.shadowRoot.querySelector('[data-yc-last-scan]');
      assert.equal(after, line);
      assert.equal(text(after), pl ? 'Ostatni skan plików: 2 błędy · 52 pliki · sprawdzono 10:05' : 'Last file scan: 2 errors · 52 files · checked 10:05');
      assert.equal(after.dataset.state, 'error');
      // Before the first scan nothing is claimed.
      card.hass = hassFor({ language, data: entities({ errors: 'unknown', warnings: 'unknown', files: 'unknown', problem: 'unknown', checked: 'unknown' }) });
      assert.equal(card.shadowRoot.querySelector('[data-yc-last-scan]'), null);
      // Household members read the same entity states.
      assert.ok(mount(hassFor({ language, user: MEMBER, data: entities() })).shadowRoot.querySelector('[data-yc-last-scan]'));
    } finally { dom.window.close(); }
  });
}

// panel_custom sets hass, narrow, route and panel; it never calls setConfig.
function panelElement(window, hass, narrow, title = 'YAML Checker') {
  const el = window.document.createElement('ha-yaml-checker');
  el.hass = hass;
  el.narrow = narrow;
  el.route = { prefix: '/yaml-checker', path: '' };
  el.panel = { url_path: 'yaml-checker', title, config: {} };
  window.document.body.append(el);
  return el;
}

test('a narrow sidebar panel has Home Assistant\'s menu button and the title once, in the toolbar', () => {
  const { dom, window, hassFor, mount } = shell();
  try {
    for (const language of ['en', 'pl']) {
      const hass = hassFor({ language });
      const el = panelElement(window, hass, true);
      const root = el.shadowRoot, bar = root.querySelector('.hat-panel-toolbar');
      assert.ok(bar);
      assert.equal(root.firstElementChild, bar);
      assert.equal(bar.querySelector('ha-menu-button').narrow, true);
      assert.equal(bar.querySelector('ha-menu-button').hass, hass);
      assert.equal(bar.querySelector('.hat-panel-title').textContent, 'YAML Checker');
      assert.match(bar.querySelector('style[data-yc-panel-title]').textContent, /\.hat-panel-toolbar ~ \.card \.card-header h2\{display:none\}/);
      // Header actions stay; only the title text moves to the toolbar.
      assert.ok(root.querySelector('.card-header #btn-export-report'));
      // A render replaces the shadow content; the toolbar comes back first.
      el._render();
      assert.equal(root.firstElementChild, bar);
      const next = hassFor({ language });
      el.hass = next;
      assert.equal(bar.querySelector('ha-menu-button').hass, next);
      el.narrow = false;
      assert.equal(root.querySelector('.hat-panel-toolbar'), null, 'the wide layout is untouched');
    }
    const own = panelElement(window, hassFor({ language: 'pl' }), true, 'Moje YAML');
    assert.equal(own.shadowRoot.querySelector('.hat-panel-title').textContent, 'Moje YAML', 'a title the user chose is kept');
    assert.ok(panelElement(window, { ...hassFor(), dockedSidebar: 'always_hidden' }, false).shadowRoot.querySelector('.hat-panel-toolbar'));
    assert.equal(mount(hassFor()).shadowRoot.querySelector('.hat-panel-toolbar'), null, 'cards never get a toolbar');
  } finally { dom.window.close(); }
});

test('show_title: false (the full-card window) hides only the card\'s own title', () => {
  const { dom, mount, hassFor } = shell();
  try {
    const css = card => [...card.shadowRoot.querySelectorAll('style')].map(style => style.textContent).join('\n');
    assert.doesNotMatch(css(mount(hassFor())), /\.card-header \.card-title-icon, \.card-header h2 \{ display:none; \}/);
    const hidden = mount(hassFor(), { show_title: false });
    assert.match(css(hidden), /\n\.card-header \.card-title-icon, \.card-header h2 \{ display:none; \}/);
    assert.ok(hidden.shadowRoot.querySelector('.version-badge'));
    assert.ok(hidden.shadowRoot.querySelector('#btn-export-report'));
  } finally { dom.window.close(); }
});

for (const source of SOURCES) {
  test(`${source}: card layout 1.0.3 is inlined once with its provenance and no second VERSION`, () => {
    const code = read(source);
    assert.equal(createHash('sha256').update(read('shared/ha-tools-card-layout.js')).digest('hex'), LAYOUT_SHA);
    const provenance = JSON.parse(read('shared/yaml-report-provenance.json')).files['shared/ha-tools-card-layout.js'];
    assert.equal(provenance.sourceSha256, LAYOUT_SHA);
    assert.equal(provenance.version, '1.0.3');
    assert.equal(provenance.origin, 'ha-tools-shared/shared/ha-tools-card-layout.js@d057bff4627a1e2321688135ea217b82d40c451b');
    assert.ok(code.includes(`// Provenance: ha-tools-shared shared/ha-tools-card-layout.js 1.0.3 SHA256 ${LAYOUT_SHA}\n// HA_CARD_LAYOUT_START\n`));
    assert.equal(code.split('function createCardLayoutV1(').length, 2);
    assert.equal(code.split('// HA_CARD_LAYOUT_START').length, 2);
    assert.match(code, /const LAYOUT_VERSION = '1\.0\.3';/);
    assert.equal(code.match(/\bconst VERSION\s*=/g), null, 'frontend publish checks read a version constant named VERSION');
    assert.equal(code.split('// HA_PANEL_TOOLBAR_START').length, 2);
  });
}

// W2: the card's own browser preferences use the same localStorage keys with
// and without the integration, so moving from the Dashboard install keeps them.
test('the card preferences use the same browser keys with and without the integration', () => {
  const seen = {};
  for (const components of [CARD_ONLY, WITH_INTEGRATION]) {
    const keys = new Set();
    const { dom, window, mount, hassFor } = shell({ beforeLoad(win) {
      const proto = win.Storage.prototype;
      for (const method of ['getItem', 'setItem', 'removeItem']) {
        const original = proto[method];
        proto[method] = function (key, ...rest) { keys.add(String(key)); return original.call(this, key, ...rest); };
      }
    } });
    try {
      const card = mount(hassFor({ components }), { show_support: true });
      for (const tab of ['entity-validator', 'file-scanner', 'paste-validate', 'template-tester', 'config-check']) {
        card.shadowRoot.querySelector(`.tab-btn[data-tab="${tab}"]`).click();
      }
      card.shadowRoot.querySelector('.support-dismiss').click();
      seen[components.join()] = [...keys].filter(key => !key.includes('notice')).sort();
      assert.equal(JSON.parse(window.localStorage.getItem('ha-tools-yaml-checker-settings'))._activeTab, 'config-check');
    } finally { dom.window.close(); }
  }
  const [cardOnly, integration] = Object.values(seen);
  assert.deepEqual(cardOnly, integration);
  assert.deepEqual(cardOnly, ['ha-tools-yaml-checker-settings', 'ha-yaml-checker-support-dismissed']);
  // The component-local persistence helper keys on the card name alone (ha-yaml-checker-<k>), never on the install.
  const persistence = read(SOURCES[0]).split('\n').find(line => line.startsWith('const haToolsPersistence'));
  assert.equal([...persistence.matchAll(/localStorage\.(?:get|set)Item\('ha-yaml-checker-' \+ k\b/g)].length, 3);
  assert.doesNotMatch(persistence, /components|ha_yaml_checker|hass\.config/);
});

test('standalone and integration frontend copies are identical', () => {
  assert.deepEqual(readFileSync(path.join(ROOT, SOURCES[0])), readFileSync(path.join(ROOT, SOURCES[1])));
});
