// 5.4.3 P-HOME findings on a parser-valid automations.yaml, rebuilt from
// synthetic text of the same shape (no household file in the repository):
// multi-line quoted Jinja values, "{% endif" split over two lines, icon
// values with a colon, a tip repeated on many lines, and the tile's
// "checked" part at 360/390 px.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const ASSETS = [
  ['root', path.join(__dirname, '..', 'ha-yaml-checker.js')],
  ['served-www', path.join(__dirname, '..', 'custom_components', 'ha_yaml_checker', 'www', 'ha-yaml-checker.js')],
];
const STRUCTURE = /Niespójne wcięcia|Inconsistent indentation|Niezamknięty \{% (if|for)|Unclosed \{% (if|for)|bez otwierającego|without an opening|Sprawdź składnię \{% set|Check \{% set/;

// Single-quoted value over many lines with '' escapes, a list inside a Jinja
// test, "{% endif" and "%}" on two lines, and text lines that look like keys
// or sit at other indents than the lines around them.
const QUOTED_SINGLE = `- id: '1700000000101'
  alias: Battery report
  triggers:
  - trigger: time
    at: '20:00:00'
  actions:
  - action: notify.mobile_app_phone
    data:
      title: Battery
      message: 'Battery levels:

          {% set low = states.sensor | selectattr(''attributes.device_class'', ''eq'', ''battery'') | list %}
          {% if low | count > 0 %} Low batteries: {{ low | count }} {% endif
          %}

            Status: {{ states(''sensor.hall'') | default(''unknown'') }}
          {% if states(''sensor.state'') not in [''ok'', ''idle'', ''done''] %} Check
          now: {{ now().strftime(''%H:%M'') }} {% endif %}
        - not a list item: just text
      '
  mode: single
`;

const QUOTED_DOUBLE = `script:
  status_message:
    sequence:
      - action: persistent_notification.create
        data:
          message: "Summary:
              {% for s in states.light %}
            {{ s.name }}: {{ \\"on\\" if s.state == 'on' else \\"off\\" }}
                {%- endfor %}
              key: value inside text"
      - delay: '00:00:05'
`;

const PLAIN_MULTILINE = `automation:
  - alias: Plain text
    description: This automation turns on the lights
      when somebody comes home
        and it is dark
    triggers: []
    actions: []
`;

function load(assetPath) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true,
  });
  dom.window.eval(readFileSync(assetPath, 'utf8'));
  return { dom, Card: dom.window.customElements.get('ha-yaml-checker') };
}

function findings(Card, yaml, lang = 'pl') {
  const instance = new Card();
  instance._lang = lang;
  const result = instance._validateYAML(yaml);
  return [...result.errors, ...result.warnings];
}

async function paste(dom, yaml, { status = 'valid', language = 'pl' } = {}) {
  const element = dom.window.document.createElement('ha-yaml-checker');
  element.setConfig({ type: 'custom:ha-yaml-checker', show_support: false });
  dom.window.document.body.append(element);
  element.hass = {
    language, user: { id: 'synthetic-admin', is_admin: true }, states: {},
    connection: { connected: true }, config: { components: ['ha_yaml_checker'] }, themes: { darkMode: false },
    callWS: async () => ({ schema: 'ha-yaml-syntax-v1', status }),
  };
  element.shadowRoot.querySelector('[data-tab="paste-validate"].tab-btn').click();
  const input = element.shadowRoot.getElementById('yaml-input');
  input.value = yaml;
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  element.shadowRoot.getElementById('btn-validate').click();
  await new Promise(resolve => setImmediate(resolve));
  return element;
}

for (const [assetName, assetPath] of ASSETS) {
  for (const [name, yaml] of [['single-quoted multi-line Jinja with \'\' escapes', QUOTED_SINGLE],
    ['double-quoted multi-line Jinja with \\" escapes', QUOTED_DOUBLE], ['plain multi-line scalar', PLAIN_MULTILINE]]) {
    test(`${name}: no indentation, Jinja or colon finding, even without the parser (${assetName})`, () => {
      const { dom, Card } = load(assetPath);
      try {
        for (const lang of ['pl', 'en']) {
          const rows = findings(Card, yaml, lang);
          const bad = rows.filter(row => STRUCTURE.test(row.msg) || /bez cudzysłowów|without quotes/.test(row.msg) || row.severity === 'error');
          assert.deepEqual(bad, [], `${lang}: ${JSON.stringify(bad)}`);
        }
      } finally { dom.window.close(); }
    });
  }

  test(`real Jinja mistakes are still found while the parser has not run (${assetName})`, () => {
    const { dom, Card } = load(assetPath);
    try {
      const rows = findings(Card, "a: '{% if x %} yes'\nb: '{% endfor %}'\nc: '{% for i in y %}'\n", 'en');
      assert.deepEqual(rows.filter(row => STRUCTURE.test(row.msg)).map(row => row.line).sort(), [1, 2, 3]);
      // A commented-out template and a namespace assignment are fine.
      const fine = findings(Card, "# {% if old %}\na: '{% set ns.found = true %}{% set a, b = 1, 2 %}'\n", 'en');
      assert.deepEqual(fine.filter(row => STRUCTURE.test(row.msg)), []);
    } finally { dom.window.close(); }
  });

  test(`HA parser "valid" hides YAML structure guesses; other results keep them (${assetName})`, async () => {
    const { dom } = load(assetPath);
    try {
      const yaml = "automation:\n  - alias: Three\n    trigger:\n       - platform: state\ntitle: Status: on\nempty:\n";
      const guesses = /Niespójne wcięcia|bez cudzysłowów|Pusta wartość|Inconsistent indentation|without quotes|Empty value/;
      const valid = await paste(dom, yaml, { status: 'valid' });
      const shown = valid.shadowRoot.getElementById('paste-result').textContent;
      assert.match(shown, /Składnia YAML poprawna \(parser HA\)/);
      assert.doesNotMatch(shown, guesses);
      assert.equal([...valid._pasteErrors.errors, ...valid._pasteErrors.warnings].some(row => row.parserCovered), false);
      valid.hass = { ...valid.hass, language: 'en' };
      assert.doesNotMatch(valid.shadowRoot.getElementById('paste-result').textContent, guesses, 'a language change keeps them hidden');
      const invalid = await paste(dom, yaml, { status: 'invalid' });
      const kept = invalid.shadowRoot.getElementById('paste-result').textContent;
      assert.match(kept, /Niespójne wcięcia/);
      assert.match(kept, /bez cudzysłowów/);
      assert.match(kept, /Pusta wartość/);
    } finally { dom.window.close(); }
  });

  test(`parser "valid" keeps a real unclosed {% if %} in a multi-line quoted value: one error at its line (${assetName})`, async () => {
    const { dom } = load(assetPath);
    try {
      const yaml = QUOTED_SINGLE.replace("{% if states(''sensor.state'') not in [''ok'', ''idle'', ''done''] %} Check\n          now: {{ now().strftime(''%H:%M'') }} {% endif %}",
        "{% if states(''sensor.state'') not in [''ok'', ''idle'', ''done''] %} Check\n          now: {{ now().strftime(''%H:%M'') }}");
      assert.notEqual(yaml, QUOTED_SINGLE);
      const line = yaml.split('\n').findIndex(row => row.includes("{% if states(''sensor.state'')")) + 1;
      for (const [language, pattern] of [['pl', /Niezamknięty \{% if %\}/], ['en', /Unclosed \{% if %\}/]]) {
        const element = await paste(dom, yaml, { status: 'valid', language });
        const jinja = [...element._pasteErrors.errors, ...element._pasteErrors.warnings].filter(row => STRUCTURE.test(row.msg));
        assert.equal(jinja.length, 1, JSON.stringify(jinja));
        assert.match(jinja[0].msg, pattern);
        assert.equal(jinja[0].line, line);
        assert.equal(jinja[0].severity, 'error');
        assert.match(element.shadowRoot.getElementById('paste-result').textContent, pattern);
        // The same file with the block closed: no Jinja finding with "valid".
        const closed = await paste(dom, QUOTED_SINGLE, { status: 'valid', language });
        assert.deepEqual([...closed._pasteErrors.errors, ...closed._pasteErrors.warnings].filter(row => STRUCTURE.test(row.msg)), []);
      }
    } finally { dom.window.close(); }
  });

  test(`a colon without a following space is valid YAML: no unquoted-colon warning (${assetName})`, () => {
    const { dom, Card } = load(assetPath);
    try {
      const icons = Array.from({ length: 2500 }, (_, i) => `sensor_${i}:\n  icon: mdi:test-tube\n  at: 10:00\n  url: http://example.invalid/a:b\n`).join('');
      for (const lang of ['pl', 'en']) {
        assert.equal(findings(Card, icons, lang).some(row => /bez cudzysłowów|without quotes/.test(row.msg)), false);
        const real = findings(Card, 'title: Status: on\nlabel: Done:\n', lang).filter(row => /bez cudzysłowów|without quotes/.test(row.msg));
        assert.deepEqual(real.map(row => row.line), [1, 2]);
      }
    } finally { dom.window.close(); }
  });

  test(`a tip on 183 lines is one entry with a counter and its first line (${assetName})`, async () => {
    const { dom } = load(assetPath);
    try {
      const yaml = 'template:\n' + Array.from({ length: 183 }, (_, i) => `  - sensor:\n      - name: S${i}\n        value_template: "{{ ${i} }}"\n`).join('');
      const element = await paste(dom, yaml, { status: 'valid' });
      const items = [...element.shadowRoot.querySelectorAll('#paste-result .issue-item')].map(node => node.textContent.replace(/\s+/g, ' ').trim());
      const tips = items.filter(item => /Rozważ bieżącą składnię template sensors/.test(item));
      assert.equal(tips.length, 1, JSON.stringify(items));
      assert.match(tips[0], /^.*Linia 4: .*\(183×\)$/);
      assert.equal(items.filter(item => /availability_template/.test(item)).length, 1);
      assert.ok(items.length <= 5, JSON.stringify(items));
    } finally { dom.window.close(); }
  });

  test(`tile: a "checked" part that does not fit wraps out whole and carries its text as a tooltip (${assetName})`, async () => {
    const { dom } = load(assetPath);
    try {
      const { window } = dom;
      const entities = {}, states = {};
      const add = (entity_id, translation_key, state, attributes = {}) => {
        entities[entity_id] = { entity_id, platform: 'ha_yaml_checker', translation_key };
        states[entity_id] = { entity_id, state, attributes };
      };
      add('sensor.yc_issues', 'issues_found', '0');
      add('sensor.yc_warnings', 'warnings', '0');
      add('sensor.yc_files', 'files_scanned', '59', { includes_not_checked: 0, files_not_covered: 0, outside_include_graph: 0 });
      add('sensor.yc_checked', 'last_checked', new Date().toISOString());
      add('binary_sensor.yc_problem', 'configuration_problem', 'off');
      const card = window.document.createElement('ha-yaml-checker');
      card.setConfig({ type: 'custom:ha-yaml-checker', variant: 'tile' });
      window.document.body.append(card);
      card.hass = {
        language: 'pl', locale: { language: 'pl', time_format: '24' }, user: { id: 'u', is_admin: false },
        config: { components: ['ha_yaml_checker'], time_zone: 'UTC' }, themes: { darkMode: false }, entities, states, services: {},
        connection: { connected: true }, callWS: async () => [],
      };
      for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve));
      const items = [...card.shadowRoot.querySelectorAll('.hat-l-secondary .yc-part')];
      assert.ok(items.some(item => /^sprawdzono \d\d:\d\d$/.test(item.textContent)), items.map(item => item.textContent).join('|'));
      for (const item of items) assert.equal(item.getAttribute('title'), item.textContent);
      const css = card.shadowRoot.querySelector('style').textContent;
      assert.match(css, /\.yc-part\{flex:0 0 auto;max-inline-size:100%;/, 'parts never shrink into a cut-off word; one that does not fit wraps out whole');
      assert.match(card.shadowRoot.querySelector('[data-hat-open]').getAttribute('title'), /sprawdzono \d\d:\d\d/);
    } finally { dom.window.close(); }
  });
}

// P-HOME on 515483a: "Missing quotes in argument: is_state(trigger.entity_id,"
// on a valid file. Only a bare entity ID of a known domain is reported.
for (const [assetName, assetPath] of ASSETS) {
  test(`missing quotes only for a bare entity ID, never for a variable (${assetName})`, () => {
    const { dom, Card } = load(assetPath);
    try {
      const QUOTES = /Brak cudzysłowów w argumencie|Missing quotes in argument/;
      const check = (yaml, lang) => findings(Card, yaml, lang).filter(row => QUOTES.test(row.msg));
      for (const lang of ['pl', 'en']) {
        assert.deepEqual(check("value_template: \"{{ is_state(trigger.entity_id, 'on') }}\"\n", lang), []);
        assert.deepEqual(check("value_template: \"{{ is_state(repeat.item, 'on') }}\"\n", lang), []);
        assert.deepEqual(check("value_template: >\n  {% set ent = 'light.kitchen' %}\n  {{ is_state(ent, 'on') }}\n", lang), []);
        assert.deepEqual(check("value_template: >\n  {% for light in lights %}{{ is_state(light.entity_id, 'on') }}{% endfor %}\n", lang), []);
        assert.deepEqual(check("value_template: \"{{ is_state('light.kitchen', 'on') and state_attr(this.entity_id, 'x') }}\"\n", lang), []);
        const real = check("alias: Kitchen\nvalue_template: \"{{ is_state(light.kitchen, 'on') }}\"\n", lang);
        assert.equal(real.length, 1, JSON.stringify(real));
        assert.equal(real[0].line, 2);
        assert.match(real[0].msg, /is_state\(light\.kitchen,/);
        assert.equal(check("t: \"{{ states(input_boolean.guest) }}\"\n", lang).length, 1);
      }
    } finally { dom.window.close(); }
  });
}

// Paste summary: plural forms in lower case, hints (ℹ️) counted apart from warnings.
for (const [assetName, assetPath] of ASSETS) {
  test(`paste summary uses plural forms for 0/1/2/5/22 (${assetName})`, () => {
    const { dom, Card } = load(assetPath);
    try {
      const expected = {
        pl: { 0: ['0 błędów', '0 ostrzeżeń', '0 wskazówek'], 1: ['1 błąd', '1 ostrzeżenie', '1 wskazówka'],
          2: ['2 błędy', '2 ostrzeżenia', '2 wskazówki'], 5: ['5 błędów', '5 ostrzeżeń', '5 wskazówek'],
          22: ['22 błędy', '22 ostrzeżenia', '22 wskazówki'] },
        en: { 0: ['0 errors', '0 warnings', '0 hints'], 1: ['1 error', '1 warning', '1 hint'],
          2: ['2 errors', '2 warnings', '2 hints'], 5: ['5 errors', '5 warnings', '5 hints'],
          22: ['22 errors', '22 warnings', '22 hints'] },
      };
      for (const lang of ['pl', 'en']) {
        for (const n of [0, 1, 2, 5, 22]) {
          const [e, w, h] = expected[lang][n];
          assert.equal(Card.pasteTally({ errors: n, warnings: n, hints: n }, lang), n ? `${e}, ${w}, ${h}` : `${e}, ${w}`);
        }
        assert.equal(Card.pasteTally({ errors: 0, warnings: 0, hints: 2 }, lang), lang === 'pl' ? '0 błędów, 0 ostrzeżeń, 2 wskazówki' : '0 errors, 0 warnings, 2 hints');
      }
    } finally { dom.window.close(); }
  });

  test(`hints do not count as warnings in the rendered paste summary (${assetName})`, async () => {
    const { dom } = load(assetPath);
    try {
      // Two hints only: the notify.notify tip and "mode: single".
      const yaml = "alias: Notify\nactions:\n  - action: notify.notify\n    data:\n      message: Hi\nmode: single\n";
      for (const [language, summary, words] of [['pl', /^0 błędów, 0 ostrzeżeń, \d+ wskazów(ka|ki|ek)$/, /Ostrzeżenia|Błędy/],
        ['en', /^0 errors, 0 warnings, \d+ hints?$/, /Warnings|Errors/]]) {
        const element = await paste(dom, yaml, { status: 'valid', language });
        const rows = [...element._pasteErrors.errors, ...element._pasteErrors.warnings];
        assert.ok(rows.length > 0 && rows.every(row => row.severity === 'info'), JSON.stringify(rows));
        const header = element.shadowRoot.querySelector('#paste-result .result-header');
        const strong = header.querySelector('strong').textContent.trim();
        assert.match(strong, summary);
        assert.doesNotMatch(strong, words);
        assert.ok(header.classList.contains('info'));
        assert.equal(header.querySelector('.result-icon').textContent, 'ℹ️');
        const mixed = await paste(dom, "title: Status: on\n" + yaml, { status: 'invalid', language });
        assert.match(mixed.shadowRoot.querySelector('#paste-result .result-header strong').textContent,
          language === 'pl' ? /^0 błędów, 1 ostrzeżenie, \d+ wskazów/ : /^0 errors, 1 warning, \d+ hints?$/);
        assert.ok(mixed.shadowRoot.querySelector('#paste-result .result-header').classList.contains('warning'));
      }
    } finally { dom.window.close(); }
  });
}
