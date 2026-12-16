'use strict';
// 5.4.2: nothing to migrate. The Dashboard (card-only) install is a complete
// installation and the integration settles the card source by itself, so the
// card shows no migration, card-only or double-load notice to anyone, links to
// no README steps and writes no notice keys. The full card shows the last file
// scan from the integration's entities; a narrow sidebar panel gets Home
// Assistant's toolbar; card layout 1.0.3 is inlined once.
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
// 5.4.3: d057bff plus the name title of the button/tile variants (ha-tools-shared 1.0.4).
const LAYOUT_SHA = '45e4c96468c05c4225e7baae58ec27b3c5b5a34ce98ee563c569f4849acfed14';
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
  // The fixtures' scans happened on 2026-12-07; pin the clock to that day.
  window.Date.now = () => Date.parse('2026-12-07T12:00:00.000Z');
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

const OLD_NOTICES = /HACS installed only|HACS zainstalował tylko|Switch the YAML Checker resource|Przełącz zasób|\/config\/repairs/i;
const COPY_KEY = 'ha-yaml-checker-card-copy-notice-v2-dismissed';
const OUTSIDE = ['/hacsfiles/ha-yaml-checker/ha-yaml-checker.js?hacstag=1',
  '/local/community/ha-yaml-checker/ha-yaml-checker.js', '/local/my-cards/ha-yaml-checker.js'];
const OWN = '/ha_yaml_checker/ha-yaml-checker.js?v=5.4.3&h=abc';

// 5.4.3 (A3, owner check of 07.12): the notice is back, but only where it is
// true and useful: an administrator, the integration installed, and this card
// loaded from a copy outside the integration. README link, × in the corner.
test('the card copy notice shows only to an administrator with the integration and a copy loaded from outside it', () => {
  for (const language of ['en', 'pl']) for (const foreign of [null, OWN, ...OUTSIDE]) {
    const { dom, window, mount, hassFor, calls } = shell({ foreign });
    try {
      for (const components of [CARD_ONLY, WITH_INTEGRATION, undefined]) {
        for (const user of [ADMIN, MEMBER, { ...ADMIN, is_active: false }]) {
          const label = `${language} ${foreign} ${components ? components.join('+') : 'unknown'} admin=${user.is_admin} active=${user.is_active !== false}`;
          const expected = user === ADMIN && (components || WITH_INTEGRATION) === WITH_INTEGRATION && OUTSIDE.includes(foreign);
          for (const config of [{}, { variant: 'compact' }, { variant: 'tile' }, { variant: 'button' }]) {
            const root = mount(hassFor({ language, user, components }), config).shadowRoot;
            const notice = root.querySelector('[data-yc-copy-notice]');
            assert.equal(Boolean(notice), expected && !config.variant, label + ' ' + JSON.stringify(config));
            assert.equal(root.querySelector('.migration-notice, [data-migration-notice]'), null, label);
            assert.doesNotMatch(root.textContent, OLD_NOTICES, label);
            if (!notice) continue;
            const pl = language === 'pl';
            assert.equal(text(notice).replace(/×$/, '').trim(), pl
              ? 'Ta karta YAML Checker ładuje się z kopii spoza integracji (na przykład z pobrania HACS Dashboard). Integracja ma własną kopię karty. Zobacz „Która kopia karty się ładuje” w README, żeby zostawić jedną.'
              : 'This YAML Checker card is loaded from a copy outside the integration (for example the HACS Dashboard download). The integration brings its own copy of the card. See “Which copy of the card loads” in the README to keep just one.');
            const link = notice.querySelector('a.yc-copy-link');
            assert.equal(link.getAttribute('href'), pl
              ? 'https://github.com/MacSiem/ha-yaml-checker#kt%C3%B3ra-kopia-karty-si%C4%99-%C5%82aduje'
              : 'https://github.com/MacSiem/ha-yaml-checker#which-copy-of-the-card-loads');
            assert.equal(link.getAttribute('target'), '_blank');
            assert.match(link.getAttribute('rel'), /noopener/);
            const close = notice.querySelector('button.yc-copy-dismiss');
            assert.equal(close.textContent, '×');
            assert.equal(close.getAttribute('aria-label'), pl ? 'Zamknij informację o kopii karty' : 'Close the card copy notice');
            // The × sits in the top corner, clear of the text.
            assert.match(close.getAttribute('style'), /position:absolute;top:2px;inset-inline-end:2px;min-width:44px;min-height:44px/);
            assert.match(notice.getAttribute('style'), /position:relative;.*padding-inline-end:52px/);
          }
        }
      }
      assert.deepEqual(Object.keys(window.localStorage).filter(key => key.includes('notice')), []);
      // Without the integration nothing calls it and nothing claims an error.
      const card = mount(hassFor({ language, components: CARD_ONLY }));
      assert.equal(card.shadowRoot.querySelector('.error-box'), null);
      assert.equal(card.shadowRoot.querySelector('[data-yc-last-scan]'), null);
      assert.deepEqual(calls.filter(type => type.startsWith('ha_yaml_checker/')), []);
    } finally { dom.window.close(); }
  }
});

test('closing the card copy notice is remembered in this browser under a versioned key', () => {
  const { dom, window, mount, hassFor } = shell({ foreign: OUTSIDE[0], beforeLoad: win => {
    // A notice closed in 5.4.1 does not hide this one.
    win.localStorage.setItem('ha-yaml-checker-migration-notice-v1-dismissed', '1');
    win.localStorage.setItem('ha-yaml-checker-card-only-notice-v1-dismissed', '1');
  } });
  try {
    const card = mount(hassFor());
    const close = card.shadowRoot.querySelector('[data-yc-copy-notice] .yc-copy-dismiss');
    assert.ok(close);
    close.click();
    assert.equal(card.shadowRoot.querySelector('[data-yc-copy-notice]'), null);
    assert.equal(window.localStorage.getItem(COPY_KEY), '1');
    // A later render, and another card in the same browser, stay without it.
    card.hass = hassFor({ language: 'pl' });
    assert.equal(card.shadowRoot.querySelector('[data-yc-copy-notice]'), null);
    assert.equal(mount(hassFor()).shadowRoot.querySelector('[data-yc-copy-notice]'), null);
  } finally { dom.window.close(); }
});

for (const source of SOURCES) {
  test(`${source}: only the 5.4.3 card copy notice is left`, () => {
    const code = read(source);
    assert.doesNotMatch(code, /ycMigrationNotice|ycForeignCardCopy|migration-notice-v1-dismissed|card-only-notice-v1-dismissed|#migrating-from-the-dashboard|#migracja-z-instalacji-dashboard/);
    assert.equal(code.split("const YC_COPY_NOTICE_KEY = 'ha-yaml-checker-card-copy-notice-v2-dismissed';").length, 2);
  });
}

for (const language of ['en', 'pl']) {
  const pl = language === 'pl';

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

// 5.4.3 (A3, owner check of 07.12 on 5.4.0): at 390 px "Szablon" / "Template"
// sat alone on the second row of tabs. jsdom has no layout engine and no
// container queries, so the cascade is evaluated here from the card's own
// stylesheet for the widths a 390 px phone gives the card.
function containerBlocks(css) {
  const blocks = [];
  const pattern = /@container ha-tools-card \(([^)]*)\) \{/g;
  let match;
  while ((match = pattern.exec(css))) {
    let depth = 1, index = pattern.lastIndex;
    while (depth && index < css.length) { if (css[index] === '{') depth++; else if (css[index] === '}') depth--; index++; }
    const condition = match[1].replace(/\s+/g, ' ').trim();
    const range = /^(\d+)px <= width < (\d+)px$/.exec(condition) || /^width < (\d+)px$/.exec(condition);
    const [min, max] = range.length === 3 ? [Number(range[1]), Number(range[2])] : [0, Number(range[1])];
    blocks.push({ min, max, body: css.slice(pattern.lastIndex, index - 1), at: match.index });
  }
  return blocks;
}
function rowsFor(count, block) {
  const twoColumns = /:nth-child\(4\):last-child\)[^{]*:nth-child\(2\):last-child\)[^{]*\{ grid-template-columns:repeat\(2,/.test(block.body);
  const columns = count === 1 ? 1 : (twoColumns && (count === 4 || count === 2)) ? 2 : Number(/display:grid !important; grid-template-columns:repeat\((\d+),/.exec(block.body)[1]);
  const rows = [];
  for (let left = count; left > 0; left -= columns) rows.push(Math.min(columns, left));
  return rows;
}

for (const language of ['en', 'pl']) {
  test(`${language}: at 390 px the five tabs sit in two even rows, Template never alone`, () => {
    const { dom, mount, hassFor } = shell();
    try {
      const card = mount(hassFor({ language, data: entities() }));
      const tabs = [...card.shadowRoot.querySelectorAll('#tabs > .tab-btn')];
      assert.deepEqual(tabs.map(tab => text(tab)), language === 'pl'
        ? ['✅ Konfiguracja', '🔗 Encje', '📁 Pliki', '📝 Wklej', '🧪 Szablon']
        : ['✅ Config', '🔗 Entities', '📁 Files', '📝 Paste', '🧪 Template']);
      const css = [...card.shadowRoot.querySelectorAll('style')].map(style => style.textContent).join('\n');
      const blocks = containerBlocks(css);
      const observed = css.lastIndexOf(':host([data-responsive-tabs-observed]) .tabs:not([hidden]) { display:flex !important; }');
      assert.ok(observed > 0);
      // A 390 px phone: dashboard column (390 - 2 x 8), sidebar panel, Sections column with padding.
      for (const width of [374, 390, 358]) {
        const matching = blocks.filter(block => width >= block.min && width < block.max && /\.tabs/.test(block.body));
        assert.equal(matching.length, 1, `${width}px: one tab layout applies`);
        const [block] = matching;
        assert.ok(block.at > observed, 'the even rows come after the observed-host flex rule, so they win');
        assert.match(block.body, /:host\(\[data-responsive-tabs-observed\]\) \.tabs:not\(\[hidden\]\) \{ display:grid !important/);
        assert.deepEqual(rowsFor(tabs.length, block), [3, 2], `${width}px`);
        for (let count = 2; count <= 5; count++) {
          const rows = rowsFor(count, block);
          assert.ok(rows.every(size => size >= 2), `${width}px, ${count} tabs: no tab alone on a row (${rows})`);
          assert.ok(Math.max(...rows) - Math.min(...rows) <= 1, `${width}px, ${count} tabs: balanced rows (${rows})`);
        }
        // Each tab may wrap its label inside its cell instead of pushing a neighbour down.
        assert.match(block.body, /\.tabs > \.tab-btn \{ min-width:0 !important;/);
      }
      // Below 280 px the tab picker replaces the tabs.
      assert.ok(blocks.some(block => block.min === 0 && block.max === 280 && /\.tabs \{ display:none !important; \}/.test(block.body)));
    } finally { dom.window.close(); }
  });

  // 5.4.3 (A3): the full card states time, scope and result of the last scan,
  // with warnings and partial coverage, after a browser reload (entity states only).
  test(`${language}: after a reload the full card shows when, how much and what the last scan found`, () => {
    const pl = language === 'pl';
    const { dom, mount, hassFor, calls } = shell();
    try {
      const card = mount(hassFor({ language, data: entities({ errors: '1', warnings: '2', files: '52', notCovered: 2, problem: 'on', checked: '2026-12-07T05:40:00.000Z' }) }));
      const line = card.shadowRoot.querySelector('[data-yc-last-scan]');
      assert.equal(text(line), pl
        ? 'Ostatni skan plików: 1 błąd · 2 ostrzeżenia · 52 z 54 plików · sprawdzono 06:40'
        : 'Last file scan: 1 error · 2 warnings · 52 of 54 files · checked 06:40');
      assert.equal(line.dataset.state, 'error');
      assert.equal(calls.length, 0);
    } finally { dom.window.close(); }
  });
}
