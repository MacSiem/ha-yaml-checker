// 5.4.3 scenario-matrix fixes (D1-D5): administrator-only template tester,
// visible reasons on skipped file rows, an honest "nothing verified" paste
// note, an unquoted-template warning and no doubled quotes in include hints.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const ASSETS = [
  ['root', path.join(__dirname, '..', 'ha-yaml-checker.js')],
  ['served-www', path.join(__dirname, '..', 'custom_components', 'ha_yaml_checker', 'www', 'ha-yaml-checker.js')],
];

function load(assetPath) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true,
  });
  dom.window.eval(readFileSync(assetPath, 'utf8'));
  return { dom, Card: dom.window.customElements.get('ha-yaml-checker') };
}

function mount(dom, { admin, language = 'en', calls, syntax = null, tab }) {
  const element = dom.window.document.createElement('ha-yaml-checker');
  element.setConfig({ type: 'custom:ha-yaml-checker', show_support: false });
  dom.window.document.body.append(element);
  element.hass = {
    language, user: { id: admin ? 'a' : 'h', is_admin: admin }, states: {},
    connection: { connected: true }, config: { components: ['ha_yaml_checker'] }, themes: { darkMode: false },
    callApi: async (method, endpoint) => { calls.push(`api:${method} ${endpoint}`); return endpoint === 'config' ? { version: '2026.12.2' } : 'rendered'; },
    callWS: async msg => {
      calls.push(`ws:${msg.type}`);
      if (msg.type === 'ha_yaml_checker/check_syntax') return syntax || { schema: 'ha-yaml-syntax-v1', status: 'valid' };
      return [];
    },
  };
  element.shadowRoot.querySelector(`[data-tab="${tab}"].tab-btn`).click();
  return element;
}
const tick = () => new Promise(resolve => setTimeout(resolve, 20));

for (const [assetName, assetPath] of ASSETS) {
  for (const language of ['en', 'pl']) {
    test(`D1 household: template Execute is disabled with a hint and sends nothing (${language}, ${assetName})`, async () => {
      const { dom } = load(assetPath);
      try {
        const calls = [];
        const card = mount(dom, { admin: false, language, calls, tab: 'template-tester' });
        const button = card.shadowRoot.getElementById('btn-template');
        assert.equal(button.disabled, true);
        assert.match(button.title, language === 'pl' ? /wymaga konta administratora/ : /requires an administrator account/);
        assert.ok(card.shadowRoot.querySelector('[data-admin-only]'), 'visible hint');
        button.click();
        card._templateValue = '{{ 1 }}';
        await card._runTemplateTester();
        await tick();
        assert.deepEqual(calls.filter(call => call.includes('template')), []);
        assert.equal(card._templateResult, null);
      } finally { dom.window.close(); }
    });
  }

  test(`D1 administrator: template Execute still calls the template API (${assetName})`, async () => {
    const { dom } = load(assetPath);
    try {
      const calls = [];
      const card = mount(dom, { admin: true, calls, tab: 'template-tester' });
      assert.equal(card.shadowRoot.getElementById('btn-template').disabled, false);
      assert.equal(card.shadowRoot.querySelector('[data-admin-only]'), null);
      card.shadowRoot.getElementById('btn-template').click();
      await tick();
      assert.deepEqual(calls.filter(call => call.includes('template')), ['api:POST template']);
    } finally { dom.window.close(); }
  });

  test(`D1 household: the file scan never asks for the administrator-only system log (${assetName})`, async () => {
    const { dom } = load(assetPath);
    try {
      for (const admin of [false, true]) {
        const calls = [];
        const card = mount(dom, { admin, calls, tab: 'file-scanner' });
        card.shadowRoot.getElementById('btn-scan').click();
        await tick();
        assert.equal(calls.includes('ws:system_log/list'), admin, `admin=${admin}: ${calls}`);
      }
    } finally { dom.window.close(); }
  });

  test(`D2 skipped and undecodable rows say why, in both languages (${assetName})`, () => {
    const { dom, Card } = load(assetPath);
    try {
      const result = Card.graphResult({ files: [
        { file: 'a/bad.yaml', status: 'skipped', reason: 'invalid_encoding' },
        { file: 'a/big.yaml', status: 'skipped', reason: 'too_large' },
        { file: 'a/deep.yaml', status: 'skipped', reason: 'too_complex' },
        { file: 'a/bin.yaml', status: 'fail', reason: 'invalid_encoding', line: 1, column: 1 },
        { file: 'configuration.yaml', status: 'skipped', reason: 'unreadable_or_symlink' },
        { file: 'ok.yaml', status: 'pass' },
      ] });
      const expected = { en: [/Invalid UTF-8/, /size limit/, /complexity limit/, /Invalid UTF-8/, /Unreadable file or symbolic link/],
        pl: [/Nieprawidłowe kodowanie UTF-8/, /limit rozmiaru/, /limit złożoności/, /Nieprawidłowe kodowanie UTF-8/, /niedostępny lub dowiązanie/] };
      for (const lang of ['en', 'pl']) {
        const card = new Card();
        card._lang = lang;
        const host = dom.window.document.createElement('div');
        host.innerHTML = card._renderGraphFiles(result);
        const reasons = [...host.querySelectorAll('.file-reason')].map(node => node.textContent.trim());
        assert.equal(reasons.length, 5, `${lang}: ${reasons}`);
        expected[lang].forEach(pattern => assert.ok(reasons.some(text => pattern.test(text)), `${lang} ${pattern}`));
        assert.equal(host.querySelectorAll('[data-file-passed] .file-reason').length, 0);
      }
    } finally { dom.window.close(); }
  });

  for (const status of ['unsupported', 'unavailable']) {
    test(`D3 unverified paste with no heuristic findings says nothing was verified (${status}, ${assetName})`, async () => {
      const { dom } = load(assetPath);
      try {
        const calls = [];
        const card = mount(dom, { admin: false, calls, tab: 'paste-validate',
          syntax: { schema: 'ha-yaml-syntax-v1', status: 'unsupported' } });
        card.hass = { ...card.hass, config: { components: [] } };
        const input = card.shadowRoot.getElementById('yaml-input');
        input.value = 'a: 1\n';
        input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
        card.shadowRoot.getElementById('btn-validate').click();
        await tick();
        const shown = card.shadowRoot.getElementById('paste-result').textContent;
        assert.match(shown, /YAML syntax not verified/);
        assert.match(shown, /Nothing was verified/);
        assert.doesNotMatch(shown, /The simple rules of the card found nothing else/);
        card.hass = { ...card.hass, language: 'pl' };
        const polish = card.shadowRoot.getElementById('paste-result').textContent;
        assert.match(polish, /Nic nie zweryfikowano/);
        assert.doesNotMatch(polish, /Proste reguły karty nie mają więcej uwag/);
      } finally { dom.window.close(); }
    });
  }

  test(`D3 a verified valid paste keeps the heuristic note (${assetName})`, async () => {
    const { dom } = load(assetPath);
    try {
      const card = mount(dom, { admin: true, calls: [], tab: 'paste-validate' });
      const input = card.shadowRoot.getElementById('yaml-input');
      input.value = 'a: 1\n';
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      card.shadowRoot.getElementById('btn-validate').click();
      await tick();
      const shown = card.shadowRoot.getElementById('paste-result').textContent;
      assert.match(shown, /YAML syntax valid/);
      assert.match(shown, /The simple rules of the card found nothing else/);
      assert.doesNotMatch(shown, /Nothing was verified/);
    } finally { dom.window.close(); }
  });

  test(`D4 an unquoted value starting with {{ or {% is flagged; quoted and block values are not (${assetName})`, () => {
    const { dom, Card } = load(assetPath);
    try {
      const rows = yaml => { const card = new Card(); card._lang = 'en'; const r = card._validateYAML(yaml); return [...r.errors, ...r.warnings]; };
      const flagged = rows("a:\n  message: {{ states('sun.sun') }}\n  list:\n    - {{ x }}\n  other: {% if a %}b{% endif %}\n")
        .filter(row => /needs quotes/.test(row.msg));
      assert.deepEqual(flagged.map(row => row.line), [2, 4, 5]);
      assert.ok(flagged.every(row => row.severity === 'warning' && !row.parserCovered));
      const pl = new Card(); pl._lang = 'pl';
      assert.ok(pl._validateYAML("message: {{ x }}\n").warnings.some(row => /wymaga cudzysłowów/.test(row.msg)));
      const clean = rows([
        "a: \"{{ states('sun.sun') }}\"", "b: '{{ x }}'", 'c: >', "  {{ states('sun.sun') }}", "d: |", "  {% if x %}y{% endif %}",
        "e: >-", "  {{ a }}", "f: text {{ x }} later", "g: { a: 1 }", "# h: {{ x }}", "- 'i'", ''].join('\n'))
        .filter(row => /needs quotes/.test(row.msg));
      assert.deepEqual(clean, []);
    } finally { dom.window.close(); }
  });

  test(`D5 include hint does not double the quotes (${assetName})`, () => {
    const { dom, Card } = load(assetPath);
    try {
      for (const lang of ['en', 'pl']) {
        const card = new Card(); card._lang = lang;
        const rows = card._validateYAML('a: !include "żółć/ąę"\nb: !include_dir_merge_list \'x y\'\nc: !include plain.yaml\n').warnings;
        const messages = rows.filter(row => row.severity === 'info' && /żółć|x y|plain/.test(row.msg)).map(row => row.msg);
        assert.equal(messages.length, 3, JSON.stringify(rows));
        messages.forEach(message => assert.doesNotMatch(message, /""|''|"'|'"/, message));
        assert.match(messages[0], /"żółć\/ąę"/);
        assert.match(messages[1], /"x y"/);
        assert.match(messages[2], /"plain\.yaml"/);
      }
    } finally { dom.window.close(); }
  });
}
