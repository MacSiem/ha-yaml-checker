'use strict';
// 5.4.4: small cards keep every state readable, and a held space bar or Enter
// leaves the card window open. Synthetic hass only; no live HA. Widths were measured in
// Chrome; jsdom has no layout, so the rules that make the text fit are read here.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');
const installDialogHarness = require('./helpers/native-dialog.cjs');

const source = readFileSync(resolve(__dirname, '..', 'ha-yaml-checker.js'), 'utf8');

function mount(t, variant, language) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  window.scrollTo = () => {};
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  installDialogHarness(window);
  window.eval(source);
  t.after(() => window.close());
  const card = window.document.createElement('ha-yaml-checker');
  card.setConfig({ type: 'custom:ha-yaml-checker', variant });
  window.document.body.append(card);
  card.hass = { user: { id: 'qa', is_admin: true, name: 'User' }, language, locale: { language, time_zone: 'server' },
    config: { state: 'RUNNING', components: ['demo'] }, themes: {}, entities: { 'light.a': { entity_id: 'light.a', platform: 'demo' } },
    states: { 'light.a': { entity_id: 'light.a', state: 'on', attributes: {} } }, services: {}, connection: { connected: true },
    callWS: async () => [], callApi: async () => ({}), callService: async () => ({}) };
  return { window, card };
}

test('a narrow tile says in full that the integration is missing', async t => {
  const { card } = mount(t, 'tile', 'pl');
  await new Promise(done => setTimeout(done, 20));
  const root = card.shadowRoot, css = root.querySelector('style').textContent;
  assert.equal(root.querySelector('.hat-l-value').textContent, 'Brak integracji');
  assert.match(css, /\.hat-l\[data-variant\] \.hat-l-value\{white-space:normal/);
  assert.match(css, /\[data-yc-state\][^{]*\.yc-part\{white-space:normal/);
  assert.equal(root.querySelector('[data-yc-small]').hasAttribute('data-yc-state'), true);
});

for (const variant of ['button', 'tile', 'compact']) {
  test(`a held space bar or Enter does not press Close in the card window (${variant})`, async t => {
    const { window, card } = mount(t, variant, 'en');
    await new Promise(done => setTimeout(done, 20));
    const key = (node, type) => {
      const event = new window.KeyboardEvent(type, { key: ' ', bubbles: true, composed: true, cancelable: true });
      node.dispatchEvent(event);
      return event.defaultPrevented;
    };
    key(card.shadowRoot.querySelector('[data-hat-open]'), 'keydown');
    const dialog = card._fullDialog;
    assert.ok(dialog, 'the window opened');
    const close = dialog.shadowRoot.querySelector('button');
    assert.equal(key(close, 'keyup'), true, 'the release is not a press of Close');
    key(close, 'keydown');
    assert.equal(key(close, 'keyup'), false, 'a new press closes it');
    // The card in the window has its own guard: the space bar must still press its buttons.
    const inner = dialog.shadowRoot.querySelector('ha-yaml-checker') || dialog.querySelector('ha-yaml-checker');
    const button = inner.shadowRoot.querySelector('button');
    assert.ok(button, 'the card in the window has a button');
    key(button, 'keydown');
    assert.equal(key(button, 'keyup'), false, 'the space bar presses a button inside the window');
    const held = new window.KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, composed: true, cancelable: true });
    close.dispatchEvent(held);
    assert.equal(held.defaultPrevented, true, 'a held Enter does not press Close');
  });
}
