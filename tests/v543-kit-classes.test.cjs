'use strict';
// 5.4.3: the defect classes found by the kit in Device Health and Energy
// Optimizer, checked here before the kit checks YAML Checker.
// - an entity state badge says "Unavailable" / "Unknown state" in the card's
//   language, never the raw state;
// - a 12-hour clock shows "8:05 AM", not "08:05 AM";
// - a disabled Check button stays dimmed on hover;
// - a cut-off button/tile name keeps its full text in a title.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const SOURCES = ['ha-yaml-checker.js', 'custom_components/ha_yaml_checker/www/ha-yaml-checker.js'];
const NOW = Date.parse('2026-12-07T12:00:00.000Z');
const turns = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise(resolve => setImmediate(resolve)); };

function shell(source) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: new VirtualConsole() });
  const { window } = dom;
  window.scrollTo = () => {};
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  window.ResizeObserver = class { observe() {} disconnect() {} };
  window.Date.now = () => NOW;
  window.eval(fs.readFileSync(path.join(__dirname, '..', source), 'utf8'));
  return dom;
}

function hass(language, locale = {}) {
  const entities = {}, states = {};
  const add = (entity_id, translation_key, state) => {
    entities[entity_id] = { entity_id, platform: 'ha_yaml_checker', translation_key };
    states[entity_id] = { entity_id, state, attributes: {} };
  };
  add('sensor.yaml_checker_issues', 'issues_found', '0');
  add('sensor.yaml_checker_warnings', 'warnings', '0');
  add('sensor.yaml_checker_files', 'files_scanned', '6');
  add('sensor.yaml_checker_last_checked', 'last_checked', '2026-12-07T08:05:00.000Z');
  add('binary_sensor.yaml_checker_problem', 'configuration_problem', 'off');
  return {
    user: { id: 'admin', is_admin: true, name: 'Admin' },
    language, locale: { language, time_zone: 'server', ...locale },
    config: { time_zone: 'UTC', language: 'en', components: ['ha_yaml_checker'] },
    themes: { darkMode: false, themes: {} }, entities, states, services: {}, connection: { connected: true },
    callWS: async () => [], callApi: async () => ({}), callService: async () => ({}),
  };
}

for (const source of SOURCES) {
  for (const language of ['en', 'pl']) {
    test(`${source}: entity state badges use words, not raw states (${language})`, async () => {
      const dom = shell(source);
      try {
        const card = dom.window.document.createElement('ha-yaml-checker');
        card.setConfig({ type: 'custom:ha-yaml-checker' });
        dom.window.document.body.append(card);
        card.hass = hass(language);
        await turns();
        const html = card._renderEntityResult({
          domainCounts: { sensor: 2 }, totalEntities: 2, totalAutomations: 0, totalScripts: 0, checkedCount: 0,
          broken: [], dupIds: [], noFriendlyName: [], autoNoDesc: [],
          problemStates: [{ entity: 'sensor.a', state: 'unavailable', name: 'A' }, { entity: 'sensor.b', state: 'unknown', name: 'B' }],
        });
        const doc = new dom.window.DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
        const badges = Array.from(doc.querySelectorAll('.issue-item .badge'), node => node.textContent.trim());
        assert.deepEqual(badges, language === 'pl' ? ['Niedostępna', 'Nieznany stan'] : ['Unavailable', 'Unknown state']);
      } finally { dom.window.close(); }
    });
  }

  test(`${source}: the last scan time on a 12-hour clock has no leading zero`, async () => {
    const dom = shell(source);
    try {
      const cases = [
        ['en', {}, 'checked 8:05 AM'],
        ['en', { time_format: '12' }, 'checked 8:05 AM'],
        ['en', { time_format: '24' }, 'checked 08:05'],
        ['pl', {}, 'sprawdzono 08:05'],
      ];
      for (const [language, locale, expected] of cases) {
        const card = dom.window.document.createElement('ha-yaml-checker');
        card.setConfig({ type: 'custom:ha-yaml-checker', variant: 'compact' });
        dom.window.document.body.append(card);
        card.hass = hass(language, locale);
        await turns();
        const parts = Array.from(card.shadowRoot.querySelectorAll('.yc-part'), node => node.textContent.replace(/ /g, ' ').trim());
        assert.ok(parts.includes(expected), `${language} ${JSON.stringify(locale)}: ${parts.join(' | ')}`);
        card.remove();
      }
    } finally { dom.window.close(); }
  });

  test(`${source}: a disabled primary button stays dimmed on hover`, async () => {
    const dom = shell(source);
    try {
      const card = dom.window.document.createElement('ha-yaml-checker');
      card.setConfig({ type: 'custom:ha-yaml-checker' });
      dom.window.document.body.append(card);
      card.hass = hass('en');
      await turns();
      // jsdom does not expose shadow-root style sheets: parse the card's CSS in a page.
      const css = Array.from(card.shadowRoot.querySelectorAll('style'), node => node.textContent).join('\n');
      const page = new JSDOM('<!doctype html><html><head></head><body></body></html>').window.document;
      const style = page.createElement('style'); style.textContent = css; page.head.append(style);
      const hover = [];
      const walk = list => { for (const rule of list) { if (rule.selectorText) { if (rule.style.getPropertyValue('opacity') && /\.btn-primary:hover/.test(rule.selectorText)) hover.push(rule.selectorText); } else if (rule.cssRules) walk(rule.cssRules); } };
      walk(style.sheet.cssRules);
      assert.ok(hover.length > 0, 'a hover opacity rule exists');
      for (const selector of hover) assert.match(selector, /:not\(:disabled\)/, `${selector} must not lift a disabled button`);
    } finally { dom.window.close(); }
  });

  test(`${source}: a cut-off button or tile name keeps its full text in a title`, async () => {
    const dom = shell(source);
    try {
      const name = 'YAML check for the whole house and garden';
      for (const variant of ['button', 'tile']) {
        const card = dom.window.document.createElement('ha-yaml-checker');
        card.setConfig({ type: 'custom:ha-yaml-checker', variant, name });
        dom.window.document.body.append(card);
        card.hass = hass('en');
        await turns();
        const node = card.shadowRoot.querySelector('.hat-l-name');
        assert.ok(node, `${variant}: name rendered`);
        assert.equal(node.getAttribute('title'), node.textContent, `${variant}: title holds the full name`);
        card.remove();
      }
    } finally { dom.window.close(); }
  });
}
