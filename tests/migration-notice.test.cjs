const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

for (const language of ['en', 'pl']) {
  test(`migration notice follows administrator, integration and language state (${language})`, () => {
    const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'dangerously', url: 'http://localhost/' });
    try {
      dom.window.eval(readFileSync(path.join(__dirname, '..', 'ha-yaml-checker.js'), 'utf8'));
      const card = dom.window.document.createElement('ha-yaml-checker');
      card.setConfig({ type: 'custom:ha-yaml-checker', show_support: false });
      dom.window.document.body.append(card);
      const hass = { language, user: { is_admin: true }, config: { components: [] }, states: {}, themes: {} };
      const notices = () => card.shadowRoot.querySelectorAll('[data-migration-notice]');
      card.hass = hass;
      assert.equal(notices().length, 1);
      assert.match(notices()[0].textContent, language === 'pl' ? /domyślnym katalogu HACS z kategorii Dashboard do Integration/ : /move from Dashboard to Integration in the default HACS catalog/);
      assert.match(notices()[0].textContent, language === 'pl' ? /Instrukcja migracji/ : /Migration instructions/);
      card.hass = { ...hass, states: { 'sensor.test': { state: '1' } } };
      assert.equal(notices().length, 1);
      card.hass = { ...hass, config: { components: ['ha_yaml_checker'] } };
      assert.equal(notices().length, 1);
      card.hass = { ...hass, user: { is_admin: false } };
      assert.equal(notices().length, 0);
    } finally { dom.window.close(); }
  });
}

test('standalone and integration frontend copies are identical', () => {
  assert.deepEqual(readFileSync(path.join(__dirname, '..', 'ha-yaml-checker.js')), readFileSync(path.join(__dirname, '..', 'custom_components/ha_yaml_checker/www/ha-yaml-checker.js')));
});
