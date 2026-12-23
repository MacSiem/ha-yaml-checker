'use strict';
// Card sizes (5.4.0) for YAML Checker: grids, the legacy full card, summary
// from the integration's entities, household read-only, the administrator
// Check now action, editor, XSS, the full-card dialog and registration.
// Synthetic hass only; no live HA.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const installDialogHarness = require('./helpers/native-dialog.cjs');
const { renderAll } = require('./helpers/legacy-render.cjs');

const ROOT = resolve(__dirname, '..');
const ENTRY = 'custom_components/ha_yaml_checker/www/ha-yaml-checker.js';
const source = readFileSync(resolve(ROOT, ENTRY), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const text = node => node?.textContent.replace(/\s+/g, ' ').trim();
const turn = () => new Promise(done => setImmediate(done));
const flush = async () => { for (let index = 0; index < 4; index++) await turn(); };

const PINNED_NOW = Date.parse('2026-12-07T12:00:00.000Z');

function shell(t) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(String(error?.message || error)));
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole });
  const { window } = dom;
  window.scrollTo = () => {};
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  window.addEventListener('error', event => errors.push(String(event.message)));
  installDialogHarness(window);
  // The fixtures' scans happened on 2026-12-07; the clock is pinned to that
  // day so "checked 03:17" does not gain a date as the calendar moves on.
  window.Date.now = () => PINNED_NOW;
  window.eval(source);
  t.after(() => window.close());
  const mount = (hass, config) => {
    const card = window.document.createElement('ha-yaml-checker');
    card.setConfig({ type: 'custom:ha-yaml-checker', ...config });
    window.document.body.append(card);
    if (hass) card.hass = hass;
    return card;
  };
  return { dom, window, document: window.document, mount, errors };
}

// Contract entities (platform ha_yaml_checker, found by translation_key;
// entity IDs follow the user's language, as on a Polish home).
// notCovered: files the scan knows of but did not check (0 = the whole include
// graph was checked; null = no coverage attribute, as from a 5.3 integration).
// outside: root YAML files HA never loads (information only).
function contract({ errors = '0', warnings = '0', files = '6', includes = 0, notCovered = 0, outside = 0, problem = 'off', checked = '2026-12-07T10:55:00.000Z', omit = [], legacy = null } = {}) {
  const entities = {}, states = {};
  const add = (key, entity_id, translation_key, state, attributes = {}) => {
    if (omit.includes(key)) return;
    entities[entity_id] = { entity_id, platform: 'ha_yaml_checker', translation_key };
    if (state !== undefined) states[entity_id] = { entity_id, state, attributes };
  };
  add('errors', 'sensor.yaml_checker_znalezione_problemy', 'issues_found', errors, legacy || {});
  add('warnings', 'sensor.yaml_checker_ostrzezenia_skanu', 'warnings', warnings);
  add('files', 'sensor.yaml_checker_sprawdzone_pliki', 'files_scanned', files,
    notCovered === null ? {} : { includes_not_checked: includes, files_not_covered: notCovered, outside_include_graph: outside });
  add('checked', 'sensor.yaml_checker_ostatnie_sprawdzenie', 'last_checked', checked);
  add('problem', 'binary_sensor.yaml_checker_problem_konfiguracji', 'configuration_problem', problem);
  add('check', 'button.yaml_checker_sprawdz', 'check', 'unknown');
  entities['sensor.unrelated'] = { entity_id: 'sensor.unrelated', platform: 'other', translation_key: 'issues_found' };
  states['sensor.unrelated'] = { entity_id: 'sensor.unrelated', state: '99', attributes: {} };
  return { entities, states };
}

function smallHass({ admin = false, language = 'en', entities = {}, states = {}, services = {} } = {}) {
  const calls = { ws: [], api: [], services: [] };
  const hass = {
    user: { id: admin ? 'admin-a' : 'member-b', is_admin: admin, name: 'User' },
    language, locale: { language, time_format: '24', time_zone: 'server' },
    config: { time_zone: 'Europe/Warsaw', language: 'en', components: ['ha_yaml_checker'] },
    themes: { darkMode: false, themes: {} }, entities, states, services, connection: { connected: true },
    callWS: async message => { calls.ws.push(plain(message)); return []; },
    callApi: async (...args) => { calls.api.push(plain(args)); return {}; },
    callService: async (...args) => { calls.services.push(plain(args)); return {}; },
  };
  return { hass, calls };
}

const small = card => card.shadowRoot.querySelector('.hat-l');
const parts = node => [...(node?.querySelectorAll('.yc-part') || [])].map(text);
const label = root => root.querySelector('[data-hat-open]').getAttribute('aria-label');

test('no variant keeps the 5.3.0 grid, card size and tolerant legacy keys', t => {
  const { document } = shell(t);
  const card = document.createElement('ha-yaml-checker');
  card.setConfig({ type: 'custom:ha-yaml-checker' });
  assert.deepEqual(plain(card.getGridOptions()), { columns: 12, min_rows: 3, min_columns: 6 });
  assert.equal(card.getCardSize(), 8);
  const legacy = { type: 'custom:ha-yaml-checker', compact: true, default_tab: '__proto__', show_support: 0, title: 7 };
  assert.doesNotThrow(() => card.setConfig(legacy));
  assert.deepEqual(plain(card.getGridOptions()), { columns: 12, min_rows: 3, min_columns: 6 });
  assert.equal(card.getCardSize(), 8);
  assert.equal(card._isSmall(), false);
  assert.equal(card._legacyCompactView(), true, 'compact: true without a size keeps the 5.3 Config check card');
  assert.doesNotThrow(() => card.setConfig(['not', 'an', 'object']));
  assert.doesNotThrow(() => card.setConfig(null));
  // The sidebar panel never calls setConfig.
  const panel = document.createElement('ha-yaml-checker');
  assert.deepEqual(plain(panel.getGridOptions()), { columns: 12, min_rows: 3, min_columns: 6 });
  assert.equal(panel.getCardSize(), 8);
});

test('button, tile, compact and full grids come from the layout module', t => {
  const { document } = shell(t);
  const card = document.createElement('ha-yaml-checker');
  const grid = variant => { card.setConfig({ variant }); return [plain(card.getGridOptions()), card.getCardSize()]; };
  assert.deepEqual(grid('button'), [{ columns: 6, rows: 1, min_columns: 3, min_rows: 1, max_rows: 1 }, 1]);
  assert.deepEqual(grid('tile'), [{ columns: 6, rows: 1, min_columns: 3, min_rows: 1, max_rows: 2 }, 1]);
  assert.deepEqual(grid('compact'), [{ columns: 12, rows: 'auto', min_rows: 2, min_columns: 6 }, 3]);
  assert.deepEqual(grid('full'), [{ columns: 12, min_rows: 3, min_columns: 6 }, 8]);
  assert.throws(() => card.setConfig({ variant: 'huge' }), /variant/);
  assert.throws(() => card.setConfig({ appearance: 'neon' }), /appearance/);
  assert.throws(() => card.setConfig({ quick_actions: ['delete_everything'] }), /quick_actions/);
  assert.throws(() => card.setConfig({ tabs: ['nope'] }), /tabs/);
});

// Golden render of origin/main 5add87b (5.3.0 plus a test-only fix). CI checks
// out without history, so the baseline is a fixture written by
// scripts/write-legacy-golden.cjs. The accepted differences are the version
// badge and, from 5.4.1, the HACS move notice: it no longer shows to every
// administrator, only while a second copy of the card loads (not in these
// renders, which have the integration and no other copy).
const LEGACY_GOLDEN = resolve(__dirname, 'fixtures/yaml-checker-5.3.0-full.json');
const OLD_MOVE_NOTICE = /<div class="info-box" role="status" data-migration-notice="">YAML Checker (?:will move|przejdzie) [^<]*<a href="https:\/\/github\.com\/MacSiem\/ha-yaml-checker#installation" target="_blank" rel="noopener noreferrer">[^<]*<\/a><\/div>/g;
test('legacy full card renders byte for byte like 5.3.0 without variant', async () => {
  const golden = JSON.parse(readFileSync(LEGACY_GOLDEN, 'utf8'));
  let removed = 0;
  for (const item of Object.values(golden.cases)) {
    item.body = item.body.replace(OLD_MOVE_NOTICE, () => { removed++; return ''; });
  }
  assert.equal(removed, 9, 'the old notice was in every administrator case and nowhere else');
  assert.doesNotMatch(golden.cases['member-en-files'].body, /data-migration-notice/);
  const version = JSON.parse(readFileSync(resolve(ROOT, 'custom_components/ha_yaml_checker/manifest.json'), 'utf8')).version;
  const current = await renderAll(source);
  assert.deepEqual(Object.keys(current), Object.keys(golden.cases));
  for (const [name, item] of Object.entries(current)) {
    // 5.4.1: even tab rows on narrow cards, appended at the end of the stylesheet.
    const rows = item.html.match(/\n\/\* 5\.4\.1 tab rows \*\/[\s\S]*?\/\* end 5\.4\.1 tab rows \*\//g) || [];
    assert.equal(rows.length, 1, `${name}: one tab-rows block`);
    item.html = item.html.replace(rows[0], '');
    // 5.4.3 (named exception): a disabled primary button no longer brightens on hover.
    const hover = '.btn-primary:hover:not(:disabled) { opacity: 0.9; }';
    assert.equal(item.html.split(hover).length, 2, `${name}: one disabled-hover rule`);
    item.html = item.html.replace(hover, '.btn-primary:hover { opacity: 0.9; }');
    // 5.4.3 (named exception): a paste summary with hints only has its own neutral header.
    const info = '\n      .result-header.info { background: color-mix(in srgb, var(--primary-color, #03a9f4) 8%, transparent); border: 1px solid color-mix(in srgb, var(--primary-color, #03a9f4) 25%, transparent); }';
    assert.equal(item.html.split(info).length, 2, `${name}: one hint-only header rule`);
    item.html = item.html.replace(info, '');
    // 5.4.4 (named exception): active tab, notes and long badges, appended at the end of the stylesheet.
    const readable = item.html.match(/\n\/\* 5\.4\.4 readable text \*\/[\s\S]*?\/\* end 5\.4\.4 readable text \*\//g) || [];
    assert.equal(readable.length, 1, `${name}: one readable-text block`);
    item.html = item.html.replace(readable[0], '');
    // 5.4.4 (named exception): readable status text, see v544-contrast.test.cjs.
    const tokens = item.html.match(/        \/\* Text needs 4\.5:1 [^\n]*\n(?:        --(?:primary|success|warning|error)-text: #[0-9a-f]{6};\n){4}/g) || [];
    const dark = item.html.match(/      :host\(\.bento-dark\) \{ --primary-text: [^\n]*\}\n/g) || [];
    assert.deepEqual([tokens.length, dark.length], [1, 1], `${name}: one set of text colours`);
    item.html = item.html.replace(tokens[0], '').replace(dark[0], '');
    assert.equal(item.html.match(/color: var\(--(?:primary|success|warning|error)-text\)/g).length, 8, `${name}: eight text rules`);
    item.html = item.html.replace(/color: var\(--(primary|success|warning|error)-text\)/g, 'color: var(--$1)');
    const badge = `<span class="version-badge">v${version}</span>`;
    assert.equal(item.html.split(badge).length, 2, `${name}: one version badge`);
    assert.equal(item.html.replace(badge, '<span class="version-badge">v5.3.0</span>'), golden.style + golden.cases[name].body, name);
    assert.deepEqual(item.grid, golden.cases[name].grid, name);
    assert.equal(item.size, golden.cases[name].size, name);
  }
  assert.match(golden.cases['admin-pl-compact'].body, /compact-hidden/, 'the golden covers the 5.3 compact mode');
  assert.match(golden.cases['member-en-files'].body, /data-tab="file-scanner"/);
});

test('household member: entity summary, separate meanings, spoken breakdown, no action and zero requests', async t => {
  const { mount, errors } = shell(t);
  const { entities, states } = contract({ errors: '2', warnings: '1', includes: 3, notCovered: 3, problem: 'on' });
  const { hass, calls } = smallHass({ entities, states, services: { ha_yaml_checker: { scan: {} } } });
  const card = mount(hass, { variant: 'tile' });
  await flush();
  const root = small(card);
  assert.equal(root.dataset.state, 'error');
  assert.equal(text(root.querySelector('.hat-l-name')), 'YAML Checker');
  assert.equal(text(root.querySelector('.hat-l-value')), '2 errors', 'the value is the error count, never added to warnings');
  assert.deepEqual(parts(root.querySelector('.hat-l-secondary')), ['1 warning', '6 of 9 files', 'checked 11:55']);
  assert.deepEqual([...root.querySelectorAll('.yc-part')].map(part => part.dataset.kind), ['warn', 'info', 'info']);
  const spoken = 'YAML Checker: 2 files with a YAML error, 1 file could not be checked, 6 of 9 files checked, checked 11:55';
  assert.equal(label(root), spoken);
  assert.equal(root.querySelector('[data-hat-open]').getAttribute('title'), spoken);
  assert.equal(text(root.querySelector('.yc-v-short')), '2');
  assert.equal(root.querySelector('.yc-v-short').getAttribute('aria-hidden'), 'true');
  assert.equal(root.querySelector('.yc-v-short ha-icon').getAttribute('icon'), 'mdi:file-alert-outline', 'the narrow value keeps the tool icon');
  assert.equal(root.querySelector('ha-icon').getAttribute('icon'), 'mdi:file-alert-outline');
  assert.equal(root.querySelectorAll('[data-hat-action]').length, 0, 'no administrator action for a household member');
  card.hass = { ...hass, states: { ...hass.states } };
  await flush();
  assert.equal(small(card), root, 'an unchanged summary is not re-rendered');
  assert.deepEqual(calls, { ws: [], api: [], services: [] });
  assert.equal(card.shadowRoot.querySelector('.tab-content, #tab-content, .card'), null, 'no full card markup');
  assert.deepEqual(errors, []);
});

test('state colours: red only for syntax errors, amber for unchecked files, neutral without a scan', async t => {
  const { mount } = shell(t);
  const cases = [
    [{}, 'ok', 'No errors', ['6 files', 'checked 11:55'], 'mdi:file-check-outline', '0'],
    [{ errors: '1', problem: 'on' }, 'error', '1 error', ['6 files', 'checked 11:55'], 'mdi:file-alert-outline', '1'],
    // Warnings are files the scan could not check: amber, their own number, never added to errors.
    [{ warnings: '2', problem: 'unknown' }, 'warn', 'Partial check', ['2 warnings', '6 files', 'checked 11:55'], 'mdi:file-question-outline', '2'],
    [{ errors: '3', warnings: '2', problem: 'on' }, 'error', '3 errors', ['2 warnings', '6 files', 'checked 11:55'], 'mdi:file-alert-outline', '3'],
    // Green only when the whole include graph was checked: a partial check
    // without errors stays neutral and says how much was checked.
    [{ notCovered: 2 }, 'idle', 'Partial check', ['6 of 8 files', 'checked 11:55'], 'mdi:file-code-outline', '?'],
    [{ notCovered: 2, warnings: '1', problem: 'unknown' }, 'warn', 'Partial check', ['1 warning', '6 of 8 files', 'checked 11:55'], 'mdi:file-question-outline', '1'],
    // Unknown coverage (5.3 integration: top-level files only) is never green.
    [{ notCovered: null }, 'idle', 'Partial check', ['6 top-level files', 'checked 11:55'], 'mdi:file-code-outline', '?'],
    [{ notCovered: 0, files: '59' }, 'ok', 'No errors', ['59 files', 'checked 11:55'], 'mdi:file-check-outline', '0'],
    // Root YAML files HA never loads are not part of the configuration: the
    // whole include graph checked is still green, and they are not in the total.
    [{ notCovered: 0, outside: 5, files: '54' }, 'ok', 'No errors', ['54 files', 'checked 11:55'], 'mdi:file-check-outline', '0'],
    // The error counter disabled by the user: the problem sensor still says it.
    [{ omit: ['errors'], problem: 'on' }, 'error', 'YAML error', ['6 files', 'checked 11:55'], 'mdi:file-alert-outline', '—'],
    // Before the first scan every sensor is unknown: nothing is claimed.
    [{ errors: 'unknown', warnings: 'unknown', files: 'unknown', checked: 'unknown', problem: 'unknown' }, 'idle', 'Not checked yet', [], 'mdi:file-code-outline', '—'],
    [{ checked: '2026-12-04T07:00:00.000Z' }, 'ok', 'No errors', ['6 files', /^checked (4 Dec|Dec 4),? 08:00$/], 'mdi:file-check-outline', '0'],
  ];
  for (const [values, state, value, secondary, icon, short] of cases) {
    const { entities, states } = contract(values);
    const card = mount(smallHass({ entities, states }).hass, { variant: 'tile' });
    await flush();
    const root = small(card);
    assert.equal(root.dataset.state, state, JSON.stringify(values));
    assert.equal(text(root.querySelector('.hat-l-value')), value, JSON.stringify(values));
    const got = parts(root.querySelector('.hat-l-secondary'));
    assert.equal(got.length, secondary.length, JSON.stringify(got));
    secondary.forEach((expected, index) => expected instanceof RegExp ? assert.match(got[index], expected) : assert.equal(got[index], expected));
    assert.equal(root.querySelector('ha-icon').getAttribute('icon'), icon);
    assert.equal(text(root.querySelector('.yc-v-short')), short);
    assert.equal(root.querySelector('.yc-v-short ha-icon').getAttribute('icon'), icon, 'the tool icon in every state');
    card.remove();
  }
  // 5.3 integration: warnings and the file count were issue sensor attributes.
  const old = contract({ omit: ['warnings', 'files'], warnings: undefined, legacy: { warnings: 1, files_scanned: 5 } });
  const legacy = mount(smallHass(old).hass, { variant: 'tile' });
  await flush();
  assert.equal(small(legacy).dataset.state, 'warn');
  assert.deepEqual(parts(small(legacy).querySelector('.hat-l-secondary')), ['1 warning', '5 top-level files', 'checked 11:55']);
  // 5.3 without warnings: top-level files only is a partial check, never "No errors".
  const oldClean = contract({ omit: ['warnings', 'files'], legacy: { warnings: 0, files_scanned: 4 } });
  const legacyClean = mount(smallHass(oldClean).hass, { variant: 'tile' });
  await flush();
  assert.equal(small(legacyClean).dataset.state, 'idle');
  assert.equal(text(small(legacyClean).querySelector('.hat-l-value')), 'Partial check');
  assert.deepEqual(parts(small(legacyClean).querySelector('.hat-l-secondary')), ['4 top-level files', 'checked 11:55']);
  assert.match(label(small(legacyClean)), /4 top-level files checked, included files not checked/);
  const missing = mount(smallHass({ entities: {}, states: {} }).hass, { variant: 'button' });
  await flush();
  assert.equal(small(missing).dataset.state, 'idle');
  assert.equal(text(small(missing).querySelector('.hat-l-value')), 'Not set up');
  assert.equal(small(missing).querySelector('.yc-v-short ha-icon').getAttribute('icon'), 'mdi:file-code-outline', 'not set up: the tool icon next to the dash');
  assert.equal(label(small(missing)), 'YAML Checker: the YAML Checker integration is not set up');
});

test('Polish summary wording, plural forms and spoken breakdown', async t => {
  const { mount } = shell(t);
  const cases = [
    [{ errors: '1', problem: 'on', files: '1' }, '1 błąd', ['1 plik', 'sprawdzono 11:55'], 'YAML Checker: 1 plik z błędem YAML, sprawdzono 1 plik, sprawdzono 11:55'],
    [{ errors: '3', warnings: '2', problem: 'on' }, '3 błędy', ['2 ostrzeżenia', '6 plików', 'sprawdzono 11:55'], 'YAML Checker: 3 pliki z błędem YAML, 2 pliki bez sprawdzenia, sprawdzono 6 plików, sprawdzono 11:55'],
    [{ errors: '5', warnings: '5', problem: 'on', files: '22' }, '5 błędów', ['5 ostrzeżeń', '22 pliki', 'sprawdzono 11:55'], null],
    [{ notCovered: 0, files: '59' }, 'Bez błędów', ['59 plików', 'sprawdzono 11:55'], 'YAML Checker: bez błędów YAML, sprawdzono 59 plików, sprawdzono 11:55'],
    [{ notCovered: 5, files: '54' }, 'Niepełny skan', ['54 z 59 plików', 'sprawdzono 11:55'], 'YAML Checker: w sprawdzonych plikach nie ma błędów YAML, skan jest niepełny, sprawdzono 54 z 59 plików, sprawdzono 11:55'],
    [{ notCovered: 0, outside: 5, files: '54' }, 'Bez błędów', ['54 pliki', 'sprawdzono 11:55'], 'YAML Checker: bez błędów YAML, sprawdzono 54 pliki, sprawdzono 11:55'],
    [{ notCovered: 1, files: '0' }, 'Nie sprawdzono', ['0 z 1 pliku', 'sprawdzono 11:55'], null],
    [{ notCovered: null, files: '4' }, 'Niepełny skan', ['4 pliki główne', 'sprawdzono 11:55'], 'YAML Checker: w sprawdzonych plikach nie ma błędów YAML, skan jest niepełny, sprawdzono 4 pliki główne, bez plików dołączanych, sprawdzono 11:55'],
    [{ notCovered: null, files: '5' }, 'Niepełny skan', ['5 plików głównych', 'sprawdzono 11:55'], null],
  ];
  for (const [values, value, secondary, spoken] of cases) {
    const { entities, states } = contract(values);
    const card = mount(smallHass({ language: 'pl', entities, states }).hass, { variant: 'tile' });
    await flush();
    assert.equal(text(small(card).querySelector('.hat-l-value')), value);
    assert.deepEqual(parts(small(card).querySelector('.hat-l-secondary')), secondary);
    if (spoken) assert.equal(label(small(card)), spoken);
    card.remove();
  }
  const missing = mount(smallHass({ language: 'pl' }).hass, { variant: 'tile' });
  await flush();
  assert.equal(text(small(missing).querySelector('.hat-l-value')), 'Nieskonfigurowane');
});

test('compact shows the parts on their own line; narrow sizes show the tool icon and the number, no ellipsis', async t => {
  const { mount } = shell(t);
  const card = mount(smallHass(contract({ errors: '2', problem: 'on' })).hass, { variant: 'compact', name: 'Config' });
  await flush();
  assert.deepEqual(parts(card.shadowRoot.querySelector('.hat-l-summary')), ['6 files', 'checked 11:55']);
  assert.equal(label(small(card)), 'Config: 2 files with a YAML error, 6 files checked, checked 11:55', 'the custom name leads the spoken label');
  const css = card.shadowRoot.querySelector('style').textContent;
  assert.match(css, /@container \(max-width:140px\)\{\.hat-l-line \.hat-l-value\{display:none\}\.yc-v-short\{display:inline-flex\}\}/);
  assert.match(css, /@container \(max-width:90px\)\{\.yc-v-short ha-icon\{display:inline-flex\}\}/);
  // Narrow value like Automation Analyzer and Sentence Manager: icon and number
  // in the state colour; neutral keeps the number in the text colour.
  assert.match(css, /\.yc-v-short\{display:none;align-items:center;gap:2px;font-weight:600;color:var\(--hat-l-state\)/);
  assert.match(css, /\.hat-l\[data-state=idle\] \.yc-v-short\{color:var\(--primary-text-color\)\}/);
  assert.match(css, /\.yc-v-short ha-icon\{display:none;color:var\(--hat-l-state\)\}/);
  assert.doesNotMatch(css.match(/\.yc-v-short\{[^}]*\}/)[0], /ellipsis/, 'the narrow value never ends in an ellipsis');
  assert.match(css, /\.hat-l-line \.yc-parts\{flex:1 1 0;block-size:16px\}/, 'a part that does not fit wraps out of the one-line box');
  // Only theme colours in the small sizes.
  const own = css.slice(css.indexOf(':host{display:block;block-size:100%'));
  assert.doesNotMatch(own, /#[0-9a-f]{3,8}\b|rgba?\(/i, 'small-size CSS uses theme variables only');
});

test('Check now: administrator only, only with ha_yaml_checker.scan, asks first, busy while running, never another service', async t => {
  const { window, mount } = shell(t);
  const { entities, states } = contract();
  const member = smallHass({ entities, states, services: { ha_yaml_checker: { scan: {} } } });
  assert.equal(mount(member.hass, { variant: 'compact' }).shadowRoot.querySelectorAll('[data-hat-action]').length, 0);
  const without = smallHass({ admin: true, entities, states, services: { homeassistant: { check_config: {} } } });
  assert.equal(mount(without.hass, { variant: 'compact' }).shadowRoot.querySelectorAll('[data-hat-action]').length, 0, 'no scan action, no button');

  const admin = smallHass({ admin: true, entities, states, services: { ha_yaml_checker: { scan: {} } } });
  let release;
  admin.hass.callService = (...args) => { admin.calls.services.push(plain(args)); return new Promise(done => { release = done; }); };
  const questions = [];
  let answer = false;
  window.confirm = question => { questions.push(question); return answer; };
  const card = mount(admin.hass, { variant: 'compact' });
  await flush();
  const toasts = [];
  window.addEventListener('hass-notification', event => toasts.push(event.detail.message));
  const action = card.shadowRoot.querySelector('[data-hat-action="check"]');
  assert.ok(action && !action.disabled);
  assert.equal(text(action), 'Check now');
  action.click();
  await flush();
  assert.equal(questions.length, 1);
  assert.match(questions[0], /Check the configuration file syntax now\?/);
  assert.match(questions[0], /never secrets\.yaml/);
  assert.deepEqual(admin.calls.services, [], 'cancelled: nothing is called');
  // A later tap: one within 600 ms of the tap before is taken for the same one.
  let at = 0;
  const later = button => {
    const event = new window.MouseEvent('click', { bubbles: true, composed: true, cancelable: true });
    Object.defineProperty(event, 'timeStamp', { value: Date.now() + (at += 1000) });
    button.dispatchEvent(event);
  };
  answer = true;
  action.focus();
  later(action);
  await flush();
  assert.equal(card.shadowRoot.querySelector('[data-hat-action="check"]').disabled, true, 'busy while the scan runs');
  card.shadowRoot.querySelector('[data-hat-action="check"]').click();
  release({});
  await flush();
  assert.deepEqual(admin.calls.services, [['ha_yaml_checker', 'scan', {}]]);
  assert.deepEqual(toasts, ['File scan finished.']);
  const enabled = card.shadowRoot.querySelector('[data-hat-action="check"]');
  assert.equal(enabled.disabled, false);
  assert.equal(card.shadowRoot.activeElement, enabled, 'focus returns to the action');
  admin.hass.callService = async () => { throw new Error('Unauthorized'); };
  later(enabled);
  await flush();
  assert.equal(toasts.at(-1), 'The scan could not run.');
  assert.deepEqual(admin.calls.ws, [], 'the summary never reads over WebSocket');
  assert.deepEqual(admin.calls.api, []);
  const tile = mount(admin.hass, { variant: 'tile', quick_actions: [] });
  await flush();
  assert.equal(tile.shadowRoot.querySelectorAll('[data-hat-action]').length, 0, 'quick_actions: [] hides the action');
  const pl = smallHass({ admin: true, language: 'pl', entities, states, services: { ha_yaml_checker: { scan: {} } } });
  const polish = mount(pl.hass, { variant: 'compact' });
  await flush();
  assert.equal(text(polish.shadowRoot.querySelector('[data-hat-action="check"]')), 'Sprawdź teraz');
});

test('XSS: name, title and values are escaped on every small size', async t => {
  const { mount } = shell(t);
  const { entities, states } = contract();
  states['sensor.yaml_checker_znalezione_problemy'].state = '<img src=x onerror=alert(1)>';
  states['sensor.yaml_checker_sprawdzone_pliki'].attributes.includes_not_checked = '<script>x</script>';
  states['sensor.yaml_checker_sprawdzone_pliki'].attributes.files_not_covered = '<script>x</script>';
  for (const variant of ['button', 'tile', 'compact']) {
    const card = mount(smallHass({ entities, states }).hass, { variant, name: '<img src=x onerror=alert(1)>', title: '"><script>x</script>' });
    await flush();
    assert.equal(card.shadowRoot.querySelector('img, script'), null, variant);
    assert.equal(text(small(card).querySelector('.hat-l-name')), '<img src=x onerror=alert(1)>');
    assert.equal(text(small(card).querySelector('.hat-l-value')), 'No data', 'a non-numeric state is never shown');
    assert.doesNotMatch(text(small(card).querySelector('.hat-l-secondary, .hat-l-summary')), /script|!include/, 'a non-numeric include count is never shown');
    for (const element of card.shadowRoot.querySelectorAll('*')) for (const attribute of element.attributes) assert.ok(!/^on/i.test(attribute.name), attribute.name);
  }
  assert.throws(() => mount(smallHass().hass, { variant: 'tile', icon: '"><b>' }), /icon/);
});

test('tap opens the full card in the module dialog; Esc closes it and hass is forwarded', async t => {
  const { window, document, mount } = shell(t);
  const { entities, states } = contract();
  const { hass, calls } = smallHass({ admin: true, entities, states });
  const card = mount(hass, { variant: 'button', title: 'Config <i>', tabs: ['file-scanner', 'config-check'], default_tab: 'file-scanner', appearance: 'pill' });
  await flush();
  card.shadowRoot.querySelector('[data-hat-open]').click();
  await flush();
  const dialog = document.querySelector('ha-tools-full-card-dialog-v1');
  assert.ok(dialog);
  assert.equal(dialog.shadowRoot.querySelector('#t').textContent, 'Config <i>');
  const inner = dialog.card;
  assert.equal(inner.localName, 'ha-yaml-checker');
  assert.equal(inner._layout.variant, 'full');
  assert.equal(inner._raw.appearance, undefined, 'small-card keys are not passed to the full card');
  assert.deepEqual([...inner.shadowRoot.querySelectorAll('.tabs [data-tab]')].map(button => button.dataset.tab), ['config-check', 'file-scanner']);
  assert.equal(inner._activeTab, 'file-scanner');
  assert.ok(inner.shadowRoot.getElementById('btn-scan'), 'the Files tab opens in the dialog');
  assert.equal(inner.shadowRoot.getElementById('btn-guide').hidden, true, 'a hidden Guide tab hides its button');
  assert.deepEqual(calls.ws, [], 'opening the dialog runs no check');
  assert.deepEqual(calls.api, []);
  const next = { ...hass, states: { ...hass.states } };
  card.hass = next;
  assert.equal(inner._hass, next);
  dialog.shadowRoot.querySelector('dialog').dispatchEvent(new window.Event('cancel', { cancelable: true }));
  await flush();
  assert.equal(document.querySelector('ha-tools-full-card-dialog-v1'), null);
  card.shadowRoot.querySelector('[data-hat-open]').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter' }));
  await flush();
  assert.ok(document.querySelector('ha-tools-full-card-dialog-v1'), 'Enter opens it too');
});

test('show_header: false hides only the title row content of the full card; show_help: false hides the guide', async t => {
  const { mount } = shell(t);
  const { hass } = smallHass({ admin: true });
  const card = mount(hass, { variant: 'full', title: 'Config' });
  await flush();
  assert.equal(text(card.shadowRoot.querySelector('.card-header h2')), 'Config');
  assert.doesNotMatch(card.shadowRoot.querySelector('style').textContent, /\.card-header h2, \.card-header \.version-badge \{ display:none; \}/);
  card.setConfig({ variant: 'full', title: 'Config', show_header: false, show_help: false });
  await flush();
  assert.match(card.shadowRoot.querySelector('style').textContent, /\.card-header \.card-title-icon, \.card-header h2, \.card-header \.version-badge \{ display:none; \}/);
  assert.ok(card.shadowRoot.getElementById('btn-export-report'), 'the export button stays');
  assert.equal(card.shadowRoot.getElementById('btn-guide').hidden, true);
  assert.ok(card.shadowRoot.querySelector('.tabs'));
});

test('switching between a small size and the full card stops and restarts the full card cleanly', async t => {
  const { window, mount, errors } = shell(t);
  const { entities, states } = contract();
  const { hass, calls } = smallHass({ admin: true, entities, states, services: { ha_yaml_checker: { scan: {} } } });
  const card = mount(hass, { variant: 'tile' });
  await flush();
  assert.ok(small(card));
  card.setConfig({ type: 'custom:ha-yaml-checker' });
  await flush();
  assert.equal(small(card), null);
  assert.ok(card.shadowRoot.querySelector('.card .tabs'));
  card.setConfig({ type: 'custom:ha-yaml-checker', variant: 'button' });
  await flush();
  assert.ok(small(card));
  assert.equal(card.shadowRoot.querySelector('.card'), null);
  assert.equal(card._tabResizeObserver, null, 'the tab observer stops');
  card.hass = { ...hass, states: { ...hass.states } };
  window.dispatchEvent(new window.Event('offline'));
  window.dispatchEvent(new window.Event('online'));
  await flush();
  assert.ok(small(card), 'browser connection events do not bring the full card back');
  card.setConfig({ type: 'custom:ha-yaml-checker', default_tab: 'file-scanner' });
  await flush();
  assert.ok(card.shadowRoot.getElementById('btn-scan'));
  assert.deepEqual(calls.ws, [], 'no check runs by itself in either size');
  assert.deepEqual(calls.api, []);
  assert.deepEqual(errors, []);
});

test('setConfig keeps the raw YAML, including unknown keys, for the full card and its dialog', t => {
  const { document } = shell(t);
  const card = document.createElement('ha-yaml-checker');
  const config = { type: 'custom:ha-yaml-checker', variant: 'tile', tabs: ['template-tester'], appearance: 'flat', double_tap_action: 'none', private_option: 'PRIVATE' };
  card.setConfig(config);
  assert.equal(card._raw, config);
  assert.equal(card._layout.variant, 'tile');
  assert.deepEqual(plain(card._layout.tabs), ['template-tester']);
  assert.equal(card._layout.default_tab, 'template-tester');
  assert.equal(card._raw.private_option, 'PRIVATE');
});

const formNames = form => { const names = []; const walk = list => list.forEach(item => item.schema ? walk(item.schema) : names.push(item.name)); walk(form.schema); return names; };

test('editor: ha-form schema with size, title, tabs, quick action, appearance, actions and the 5.3 compact option', t => {
  const { window, document } = shell(t);
  const editor = window.customElements.get('ha-yaml-checker').getConfigElement();
  assert.equal(editor.localName, 'ha-yaml-checker-editor');
  const events = [];
  document.body.addEventListener('config-changed', event => events.push(plain(event.detail.config)));
  const original = { type: 'custom:ha-yaml-checker', title: 'YAML Checker', default_tab: 'config-check' };
  editor.setConfig(original);
  editor.hass = { language: 'pl', locale: { language: 'pl' } };
  document.body.append(editor);
  const form = editor.shadowRoot.querySelector('ha-form');
  const names = formNames(form);
  for (const name of ['variant', 'title', 'tabs', 'default_tab', 'quick_actions', 'show_header', 'show_help', 'show_support', 'compact',
    'appearance', 'accent', 'icon', 'name', 'show_icon', 'show_name', 'show_state', 'tap_target', 'hold_action', 'double_tap_action']) assert.ok(names.includes(name), name);
  assert.equal(form.computeLabel({ name: 'variant' }), 'Rozmiar karty');
  assert.match(form.computeLabel({ name: 'compact' }), /Tylko sprawdzanie konfiguracji/);
  const content = form.schema.find(item => item.name === 'content_group').schema;
  assert.deepEqual(plain(content.find(item => item.name === 'quick_actions').selector.select.options), [{ value: 'check', label: 'Sprawdź teraz' }]);
  assert.deepEqual(plain(content.find(item => item.name === 'tabs').selector.select.options.map(option => option.value)),
    ['config-check', 'entity-validator', 'file-scanner', 'paste-validate', 'template-tester', 'common-issues']);
  assert.equal(form.data.show_support, true, 'show_support starts in its real state');
  assert.equal(form.data.compact, false);
  // Choosing a size, then clearing it, restores the original YAML exactly.
  const emit = value => form.dispatchEvent(new window.CustomEvent('value-changed', { detail: { value } }));
  emit({ ...form.data, variant: 'button' });
  assert.deepEqual(events.at(-1), { ...original, variant: 'button' });
  emit({ ...form.data, variant: undefined });
  assert.deepEqual(events.at(-1), original);
  emit({ ...form.data, show_support: false, appearance: 'pill', variant: 'tile' });
  assert.deepEqual(events.at(-1), { ...original, show_support: false, appearance: 'pill', variant: 'tile' });
  emit({ ...form.data, compact: true });
  assert.equal(events.at(-1).compact, true);
  editor.hass = { language: 'en' };
  assert.equal(form.computeLabel({ name: 'title' }), 'Title');
});

test('editor: a minimal YAML stays minimal and legacy compact and tolerant keys survive choosing and clearing a size', t => {
  const { window, document } = shell(t);
  const editor = window.customElements.get('ha-yaml-checker').getConfigElement();
  const events = [];
  document.body.addEventListener('config-changed', event => events.push(plain(event.detail.config)));
  editor.setConfig({ type: 'custom:ha-yaml-checker' });
  document.body.append(editor);
  const form = editor.shadowRoot.querySelector('ha-form');
  const emit = value => form.dispatchEvent(new window.CustomEvent('value-changed', { detail: { value } }));
  emit({ ...form.data, variant: 'tile' });
  assert.deepEqual(events.at(-1), { type: 'custom:ha-yaml-checker', variant: 'tile' });
  emit({ ...form.data, variant: '' });
  assert.deepEqual(events.at(-1), { type: 'custom:ha-yaml-checker' }, 'clearing the size restores the minimal YAML');
  const legacy = { type: 'custom:ha-yaml-checker', compact: true, default_tab: '__proto__', show_support: 'no', title: 7 };
  editor.setConfig(legacy);
  assert.equal(form.data.default_tab, 'config-check', 'the form shows the tab the card opens');
  assert.equal(form.data.show_support, true, 'the card reads anything but false as shown');
  assert.equal(form.data.compact, true);
  emit({ ...form.data, variant: 'compact' });
  assert.deepEqual(events.at(-1), { ...legacy, variant: 'compact' });
  emit({ ...form.data, variant: '' });
  assert.deepEqual(events.at(-1), legacy);
  editor.setConfig({ type: 'custom:ha-yaml-checker', compact: false });
  emit({ ...form.data, title: 'Kept false' });
  assert.deepEqual(events.at(-1), { type: 'custom:ha-yaml-checker', compact: false, title: 'Kept false' }, 'an explicit compact: false stays');
});

test('registration: one picker entry named as in hacs.json with documentation, no window global, loading twice does not throw', t => {
  const { window } = shell(t);
  const entries = window.customCards.filter(card => card.type === 'ha-yaml-checker');
  assert.deepEqual(plain(entries), [{
    type: 'ha-yaml-checker', name: 'YAML Checker', description: 'YAML validator: config check, entities, templates',
    preview: false, documentationURL: 'https://github.com/MacSiem/ha-yaml-checker',
  }]);
  assert.equal(JSON.parse(readFileSync(resolve(ROOT, 'hacs.json'), 'utf8')).name, entries[0].name, 'picker name matches hacs.json');
  assert.equal(typeof window.createCardLayoutV1, 'undefined');
  assert.equal(typeof window.ycSummary, 'undefined');
  assert.doesNotThrow(() => window.eval(source));
  assert.equal(window.customCards.filter(card => card.type === 'ha-yaml-checker').length, 1);
  assert.ok(window.customElements.get('ha-yaml-checker-editor'));
});

test('the version is the same in the banner, badge, manifest and const', () => {
  const manifest = JSON.parse(readFileSync(resolve(ROOT, 'custom_components/ha_yaml_checker/manifest.json'), 'utf8'));
  const constants = readFileSync(resolve(ROOT, 'custom_components/ha_yaml_checker/const.py'), 'utf8');
  const version = manifest.version.replace(/\./g, '\\.');
  assert.match(source.split('\n')[0], new RegExp(`ha-yaml-checker v${version} `));
  assert.match(source, new RegExp(`<span class="version-badge">v${version}</span>`));
  assert.match(constants, new RegExp(`^VERSION = "${version}"$`, 'm'));
  assert.equal(manifest.version, '5.4.4');
  // 5.4.3: the inner banner, the cache-bust URL in the README and the changelog follow too.
  assert.match(source, new RegExp(`^ \\* HA YAML Checker v${version}$`, 'm'));
  const readme = readFileSync(resolve(ROOT, 'README.md'), 'utf8');
  assert.equal(readme.split(`/ha_yaml_checker/ha-yaml-checker.js?v=${manifest.version}\``).length, 3);
  assert.match(readme, new RegExp(`Current version: \\*\\*${version}\\*\\*`));
  assert.match(readFileSync(resolve(ROOT, 'CHANGELOG.md'), 'utf8'), new RegExp(`^## ${version} `, 'm'));
  assert.match(readFileSync(resolve(ROOT, 'custom_components/ha_yaml_checker/frontend.py'), 'utf8'), /return f"\{CARD_URL\}\?v=\{VERSION\}&h=\{revision\}"/);
});
