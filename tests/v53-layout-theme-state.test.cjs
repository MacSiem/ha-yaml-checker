const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const SOURCE = readFileSync(path.join(__dirname, '..', 'ha-yaml-checker.js'), 'utf8');

function fixture(language = 'en') {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true,
  });
  dom.window.eval(SOURCE);
  const card = dom.window.document.createElement('ha-yaml-checker');
  card.setConfig({ type: 'custom:ha-yaml-checker', show_support: false });
  dom.window.document.body.append(card);
  const hass = { language, user: { id: 'admin', is_admin: true }, states: {},
    config: { components: [] }, themes: { darkMode: false } };
  card.hass = hass;
  return { card, dom, hass };
}

function cardCss(card) {
  return [...card.shadowRoot.querySelectorAll('style')].map(style => style.textContent).join('\n');
}

function rule(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matches = [...css.matchAll(new RegExp('(?:^|[\\s}])' + escaped + '\\s*\\{([^}]*)\\}', 'g'))];
  assert.ok(matches.length, `missing CSS rule ${selector}`);
  return matches.map(match => match[1]).join('\n');
}

test('card picker entry is registered once even when the bundle is evaluated twice', () => {
  const { dom } = fixture();
  try {
    dom.window.eval(SOURCE);
    const entries = dom.window.customCards.filter(entry => entry && entry.type === 'ha-yaml-checker');
    assert.equal(entries.length, 1);
  } finally { dom.window.close(); }
});

test('both bundled copies stay identical', () => {
  const copy = readFileSync(path.join(__dirname, '..', 'custom_components', 'ha_yaml_checker', 'www', 'ha-yaml-checker.js'), 'utf8');
  assert.equal(copy, SOURCE);
  assert.match(SOURCE.split('\n')[0], /v5\.3\.0 —/);
  assert.doesNotMatch(SOURCE.split('\n')[0], /unreleased/i);
});

test('narrow cards wrap prose by words and keep badges and flex text readable', () => {
  const { card, dom } = fixture();
  try {
    const css = cardCss(card);
    assert.match(rule(css, '.card'), /overflow-wrap:break-word/);
    assert.doesNotMatch(rule(css, '.card'), /anywhere/);
    assert.match(rule(css, 'button,summary,a[href]'), /overflow-wrap:break-word/);
    assert.doesNotMatch(rule(css, 'button,summary,a[href]'), /anywhere/);
    for (const selector of ['.badge', '.version-badge', '.file-status-icon']) {
      assert.match(rule(css, selector), /white-space: nowrap/, selector);
      assert.match(rule(css, selector), /flex: 0 0 auto/, selector);
    }
    for (const selector of ['.result-header div', '.file-info', '.common-item-header strong', '.issue-item > div']) {
      assert.match(rule(css, selector), /min-width: 0/, selector);
      assert.doesNotMatch(rule(css, selector), /flex: 1;/, selector);
    }
    for (const selector of ['.result-header', '.file-item', '.common-item-header', '.paste-toolbar']) {
      assert.match(rule(css, selector), /flex-wrap: wrap/, selector);
    }
    // Code-like content may still break anywhere.
    assert.match(rule(css, '.file-path'), /overflow-wrap: anywhere/);
    assert.doesNotMatch(card.shadowRoot.getElementById('btn-export-report').getAttribute('style'), /anywhere/);
  } finally { dom.window.close(); }
});

test('theme luminance is read only on connection and when the HA themes object changes', () => {
  const { card, dom, hass } = fixture();
  try {
    let reads = 0;
    const original = dom.window.getComputedStyle;
    dom.window.getComputedStyle = function (element, ...rest) {
      if (element === card) reads++;
      return original.call(this, element, ...rest);
    };
    for (let i = 0; i < 25; i++) card.hass = { ...hass, states: { ['sensor.qa_' + i]: { state: String(i), attributes: {} } } };
    assert.equal(reads, 0);
    card.style.setProperty('--card-background-color', '#111111');
    card.hass = { ...hass, themes: { darkMode: true } };
    assert.equal(reads, 1);
    assert.equal(card.classList.contains('bento-dark'), true);
    const themes = { darkMode: false };
    card.hass = { ...hass, themes };
    card.hass = { ...hass, themes };
    assert.equal(reads, 2);
    // Reconnecting re-reads the theme (layout code may also measure the card).
    card.remove(); dom.window.document.body.append(card);
    assert.ok(reads >= 3);
  } finally { dom.window.close(); }
});

test('language re-render keeps focus on a non-editor control and inner scroll positions', () => {
  const { card, dom, hass } = fixture('en');
  try {
    card.shadowRoot.querySelector('[data-tab="paste-validate"].tab-btn').click();
    const input = card.shadowRoot.getElementById('yaml-input');
    input.value = 'a: 1\n'.repeat(80);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    input.scrollTop = 7;
    card.shadowRoot.getElementById('btn-validate').focus();
    card.hass = { ...hass, language: 'pl' };
    assert.match(card.shadowRoot.querySelector('[data-tab="paste-validate"].tab-btn').textContent, /Wklej/);
    assert.equal(card.shadowRoot.activeElement?.id, 'btn-validate');
    assert.equal(card.shadowRoot.getElementById('yaml-input').scrollTop, 7);
    assert.equal(card.shadowRoot.getElementById('yaml-input').value, 'a: 1\n'.repeat(80));
  } finally { dom.window.close(); }
});

test('language re-render keeps an existing file scan result of the active tab', () => {
  const { card, dom, hass } = fixture('en');
  try {
    card.shadowRoot.querySelector('[data-tab="file-scanner"].tab-btn').click();
    card._scanResult = { ts: '10:00', files: [{ path: 'configuration.yaml', status: 'pass', critical: true }], fileSyntaxAvailable: true };
    card._refreshTab('file-scanner');
    assert.match(card.shadowRoot.getElementById('tab-content').textContent, /configuration\.yaml/);
    card.hass = { ...hass, language: 'pl' };
    assert.equal(card._activeTab, 'file-scanner');
    assert.match(card.shadowRoot.getElementById('tab-content').textContent, /configuration\.yaml/);
  } finally { dom.window.close(); }
});
