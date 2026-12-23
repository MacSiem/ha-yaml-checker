'use strict';
// 5.4.4 last review: menu names of the running Home Assistant, focus after
// Scan System, and Check now against a held Enter or a second tap. Synthetic.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');
const installDialogHarness = require('./helpers/native-dialog.cjs');

const source = readFileSync(resolve(__dirname, '..', 'ha-yaml-checker.js'), 'utf8');
const tick = () => new Promise(done => setTimeout(done, 0));

function mount(t, config, { language = 'en', panels } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  window.scrollTo = () => {};
  window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  installDialogHarness(window);
  window.eval(source);
  t.after(() => window.close());
  const entities = { 'sensor.yc_issues_found': { entity_id: 'sensor.yc_issues_found', platform: 'ha_yaml_checker', translation_key: 'issues_found' } };
  const card = window.document.createElement('ha-yaml-checker');
  card.setConfig({ type: 'custom:ha-yaml-checker', ...config });
  window.document.body.append(card);
  const calls = [], questions = [];
  window.confirm = question => { questions.push(question); return true; };
  card.hass = {
    user: { id: 'qa', is_admin: true, name: 'User' }, language, locale: { language, time_format: '24', time_zone: 'server' }, panels,
    config: { time_zone: 'Europe/Warsaw', components: ['ha_yaml_checker'] }, themes: { darkMode: false, themes: {} },
    entities, services: { ha_yaml_checker: { scan: {} } }, connection: { connected: true },
    states: { 'sensor.yc_issues_found': { state: '0', attributes: {} } },
    callWS: async () => [], callApi: async () => ({ version: '2026.10.0', components: [], config_dir: '/config' }),
    callService: async (domain, service) => { calls.push(`${domain}.${service}`); },
  };
  return { window, card, root: card.shadowRoot, calls, questions };
}

test('the Guide and the Template tab name the menu of the running Home Assistant', t => {
  for (const [language, panels, wanted, unwanted] of [
    ['en', { config: {} }, /Settings → Tools › States/, /Developer tools/],
    ['en', { config: {}, 'developer-tools': {} }, /Developer tools › States/, /Settings → Tools/],
    ['pl', { config: {} }, /Ustawienia → Narzędzia › Stany/, /deweloperski/],
    ['pl', { config: {}, 'developer-tools': {} }, /Narzędzia deweloperskie › Stany/, /Ustawienia → Narzędzia/]]) {
    const { card, root } = mount(t, {}, { language, panels });
    card.setActiveTab('common-issues');
    assert.match(root.textContent, wanted);
    assert.doesNotMatch(root.textContent, unwanted);
    card.setActiveTab('template-tester');
    assert.doesNotMatch(root.querySelector('#tab-content').textContent, unwanted);
  }
});

test('the focus stays on Scan System when the result is drawn', async t => {
  const { card, root } = mount(t, {});
  card.setActiveTab('file-scanner');
  const button = root.getElementById('btn-scan');
  button.focus();
  button.click();
  for (let i = 0; i < 10; i++) await tick();
  assert.notEqual(root.getElementById('btn-scan'), button);
  assert.equal(root.activeElement?.id, 'btn-scan');
  const held = new (root.ownerDocument.defaultView.KeyboardEvent)('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true });
  root.activeElement.dispatchEvent(held);
  assert.equal(held.defaultPrevented, true, 'a held Enter does not scan again');
});

test('Check now takes one tap: a second one within 600 ms of it is ignored', async t => {
  const { window, root, questions, calls } = mount(t, { variant: 'tile' });
  const tap = async at => {
    const event = new window.MouseEvent('click', { bubbles: true, composed: true, cancelable: true });
    Object.defineProperty(event, 'timeStamp', { value: at });
    root.querySelector('[data-hat-action="check"]').dispatchEvent(event);
    for (let i = 0; i < 5; i++) await tick();
  };
  await tap(10000);
  await tap(10070);
  await tap(10600);
  assert.equal(questions.length, 1, 'gaps of 70 and 530 ms');
  await tap(11201);
  assert.equal(questions.length, 2, 'a gap of 601 ms');
  assert.equal(calls.length, 2);
});

test('a held Enter does not press Check now again', t => {
  const { window, root } = mount(t, { variant: 'button' });
  const button = root.querySelector('[data-hat-action="check"]');
  const press = repeat => {
    const event = new window.KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, composed: true, cancelable: true });
    button.dispatchEvent(event);
    return event.defaultPrevented;
  };
  assert.equal(press(true), true);
});
