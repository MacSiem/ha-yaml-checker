// 5.4.3 "Paste" tab: the 64 KB parser limit is explained and enforced in the
// browser, and the indentation heuristic accepts standard 2-space nesting with
// list dashes while still flagging a tab or a 3-space step, at a real line.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const ASSETS = [
  ['root', path.join(__dirname, '..', 'ha-yaml-checker.js')],
  ['served-www', path.join(__dirname, '..', 'custom_components', 'ha_yaml_checker', 'www', 'ha-yaml-checker.js')],
];

function card(assetPath) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true,
  });
  dom.window.eval(readFileSync(assetPath, 'utf8'));
  const Card = dom.window.customElements.get('ha-yaml-checker');
  return { dom, Card };
}

const AUTOMATION = `- id: '1700000000001'
  alias: Hall light
  description: ''
  triggers:
  - trigger: state
    entity_id: binary_sensor.hall_motion
    to: 'on'
  conditions: []
  actions:
  - action: light.turn_on
    target:
      entity_id: light.hall
    data:
      brightness_pct: 80
  mode: single
`;

const AUTOMATION_NESTED = `automation:
  - alias: Evening lights
    trigger:
      - platform: sun
        event: sunset
    condition:
      - condition: state
        entity_id: group.family
        state: home
    action:
      - service: light.turn_on
        data:
          message: >
            Lights on at
             sunset
          brightness: 100
      - delay: '00:01:00'
  - alias: Morning
    trigger:
      - platform: time
        at: '07:00:00'
    action: []
`;

const SCRIPTS = `morning_routine:
  alias: Morning routine
  sequence:
    - service: cover.open_cover
      target:
        entity_id:
          - cover.bedroom
          - cover.kitchen
    - wait_template: "{{ is_state('cover.bedroom', 'open') }}"
    - choose:
        - conditions:
            - condition: time
              after: '06:00:00'
          sequence:
            - service: script.turn_on
              target: {entity_id: script.coffee}
  mode: single
`;

const FOUR_SPACES = `homeassistant:
    name: Home
    customize:
        light.hall:
            friendly_name: Hall
automation:
    - alias: Test
      trigger:
          - platform: state
            entity_id: light.hall
`;

const LIST_OF_LISTS = `matrix:
  - - 1
    - 2
  - - 3
    - - 4
      - 5
`;

const ROOT_LIST_OF_LISTS = `- - a
  - b
- - c
  - - d
    - e
`;

// 250 automations, ~3,750 lines: the size of file that raised "Line 0: mixed 2 and 4 spaces (990x / 1485x)".
const LARGE = Array.from({ length: 250 }, (_, i) => AUTOMATION.replace('1700000000001', String(i))).join('');

for (const [assetName, assetPath] of ASSETS) {
  for (const [name, yaml] of [['automations.yaml (HA dump, indentless lists)', AUTOMATION],
    ['automations with "  - alias:" and keys at 4 spaces', AUTOMATION_NESTED], ['scripts', SCRIPTS],
    ['consistent 4-space nesting', FOUR_SPACES], ['lists of lists', LIST_OF_LISTS], ['root lists of lists', ROOT_LIST_OF_LISTS], ['250 automations', LARGE]]) {
    test(`standard ${name} gives no indentation warning (${assetName})`, () => {
      const { dom, Card } = card(assetPath);
      try {
        for (const lang of ['pl', 'en']) {
          const instance = new Card();
          instance._lang = lang;
          const result = instance._validateYAML(yaml);
          const rows = [...result.errors, ...result.warnings];
          assert.equal(rows.some(row => /Niespójne wcięcia|Inconsistent indentation|Tab/.test(row.msg)), false,
            `${lang}: ${JSON.stringify(rows.filter(row => /wcięcia|indentation/i.test(row.msg)))}`);
          assert.equal(rows.every(row => Number.isInteger(row.line) && row.line >= 1), true);
        }
      } finally { dom.window.close(); }
    });
  }

  for (const [name, yaml, line, kind] of [
    ['a block with a tab', 'automation:\n  - alias: Tab\n    trigger:\n\t  - platform: state\n', 4, 'error'],
    ['a block with 3 spaces next to 2', 'automation:\n  - alias: Three\n    trigger:\n       - platform: state\n    action: []\n', 4, 'warning'],
    ['a 3-space map step next to 2', 'sensor:\n  - platform: template\n    sensors:\n       hall:\n         value_template: x\n', 4, 'warning'],
    ['a dedent that matches no level', 'homeassistant:\n    name: Home\n  unit_system: metric\n', 3, 'warning'],
    ['a key deeper than a scalar value', 'homeassistant:\n  name: QA\n    latitude: 0\n', 3, 'warning'],
  ]) {
    test(`${name} is flagged at line ${line}, never line 0 (${assetName})`, () => {
      const { dom, Card } = card(assetPath);
      try {
        for (const [lang, pattern] of [['pl', /Niespójne wcięcia|Tabulator/], ['en', /Inconsistent indentation|Tabs cannot/]]) {
          const instance = new Card();
          instance._lang = lang;
          const result = instance._validateYAML(yaml);
          const rows = (kind === 'error' ? result.errors : result.warnings).filter(row => pattern.test(row.msg));
          assert.equal(rows.length, 1, `${lang}: ${JSON.stringify(result)}`);
          assert.equal(rows[0].line, line);
          assert.equal([...result.errors, ...result.warnings].some(row => row.line === 0), false);
        }
      } finally { dom.window.close(); }
    });
  }

  for (const [language, expected] of [
    ['pl', /tekst ma ponad 64 KB, więc parser HA go nie sprawdził\. Sprawdź plik w zakładce Pliki\./],
    ['en', /the text is over 64 KB, so the HA parser did not check it\. Check the file in the Files tab\./],
  ]) {
    for (const [source, local] of [['browser', true], ['integration', false]]) {
      test(`over 64 KB the paste explains why (${language}, ${source} limit, ${assetName})`, async () => {
        const { dom } = card(assetPath);
        try {
          const element = dom.window.document.createElement('ha-yaml-checker');
          element.setConfig({ type: 'custom:ha-yaml-checker', show_support: false });
          dom.window.document.body.append(element);
          const messages = [];
          element.hass = {
            language, user: { id: 'synthetic-admin', is_admin: true }, states: {},
            connection: { connected: true }, config: { components: ['ha_yaml_checker'] }, themes: { darkMode: false },
            callWS: async message => {
              messages.push(message);
              return { schema: 'ha-yaml-syntax-v1', status: 'unsupported', reason: 'too_large' };
            },
          };
          element.shadowRoot.querySelector('[data-tab="paste-validate"].tab-btn').click();
          const input = element.shadowRoot.getElementById('yaml-input');
          // 65,536 bytes is still sent; one byte more is not. "ł" is 2 bytes in UTF-8.
          const atLimit = 'a: ' + 'x'.repeat(65536 - 3);
          input.value = local ? atLimit + 'x' : atLimit;
          input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
          element.shadowRoot.getElementById('btn-validate').click();
          await new Promise(resolve => setImmediate(resolve));
          assert.equal(messages.length, local ? 0 : 1);
          assert.equal(element._pasteSyntax.reason, 'too_large');
          const status = element.shadowRoot.querySelector('#paste-result .note-box').textContent;
          assert.match(status, expected);
        } finally { dom.window.close(); }
      });
    }
  }

  test(`the browser limit counts UTF-8 bytes like the integration (${assetName})`, () => {
    const { dom, Card } = card(assetPath);
    try {
      assert.equal(Card.PASTE_MAX_BYTES, 65536);
      assert.equal(Card.utf8Length('ał€😀'), 1 + 2 + 3 + 4);
    } finally { dom.window.close(); }
  });

  test(`a too complex paste explains why (${assetName})`, () => {
    const { dom, Card } = card(assetPath);
    try {
      for (const [lang, expected] of [['pl', /ponad 20 000 elementów YAML/], ['en', /over 20,000 YAML elements/]]) {
        const instance = new Card();
        instance._lang = lang;
        instance._pasteSyntax = { schema: 'ha-yaml-syntax-v1', status: 'unsupported', reason: 'too_complex' };
        assert.match(instance._renderPasteValidate(), expected);
      }
    } finally { dom.window.close(); }
  });
}
