const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

test('HA template error bodies render a readable message and allow retry', async () => {
  const { instance, dom } = card();
  try {
    delete instance._updateTab;
    instance.setConfig({ type: 'custom:ha-yaml-checker', show_support: false });
    dom.window.document.body.append(instance);
    instance.hass = { language: 'en', user: { id: 'qa', is_admin: true }, states: {},
      config: { components: [] }, callApi: async () => { throw { body: { message: 'TemplateError: division by zero' } }; } };
    instance._templateValue = '{{ 1 / 0 }}';
    instance._updateTab('template-tester');
    await instance._runTemplateTester();
    assert.match(instance.shadowRoot.textContent, /TemplateError: division by zero/);
    assert.doesNotMatch(instance.shadowRoot.textContent, /\[object Object\]/);
    instance.hass = { ...instance._hass, callApi: async () => '42' };
    await instance._runTemplateTester();
    assert.match(instance.shadowRoot.textContent, /42/);
  } finally { dom.window.close(); }
});

for (const payload of ['<img src=x onerror="alert(1)">', ['<img src=x onerror="alert(1)">']]) {
  test(`entity API errors are rendered as text for ${typeof payload}`, () => {
    const { instance, dom } = card();
    try {
      instance._entityResult = { error: payload };
      const view = dom.window.document.createElement('div');
      view.innerHTML = instance._renderEntityValidator();
      assert.equal(view.querySelector('img'), null);
      assert.match(view.textContent, /<img src=x/);
    } finally { dom.window.close(); }
  });
}

test('Polish paste diagnostics use Polish text for indentation, duplicate keys and includes', () => {
  const { instance, dom } = card();
  try {
    instance._lang = 'pl';
    const result = instance._validateYAML('homeassistant:\n  name: QA\n    latitude: 0\nhomeassistant: !include qa.yaml\n');
    const text = result.warnings.map(row => row.msg).join('\n');
    assert.match(text, /Niespójne wcięcia/);
    assert.match(text, /Powtórzony klucz/);
    assert.match(text, /Sprawdź ścieżkę/);
    assert.doesNotMatch(text, /Inconsistent indentation|Duplicate root-level key|referenced file/);
  } finally { dom.window.close(); }
});

test('English paste diagnostics localize tab and Jinja control-flow errors with line numbers retained', () => {
  const { instance, dom } = card();
  try {
    instance._lang = 'en';
    const result = instance._validateYAML('\tname: QA\n{% endif %}\n{% endfor %}\n{% if true %}\n{% for x in [1] %}\n');
    assert.deepEqual(Array.from(result.errors, row => row.line), [1, 2, 3, 4, 5]);
    const text = result.errors.map(row => row.msg).join('\n');
    assert.match(text, /Tabs cannot be used/);
    assert.match(text, /without an opening/);
    assert.match(text, /Unclosed/);
    assert.doesNotMatch(text, /zamiast|bez otwierającego|Niezamknięty/);
  } finally { dom.window.close(); }
});

test('changing language localizes paste counts and template examples without changing drafts or template code', () => {
  const { instance, dom } = card();
  try {
    instance._pasteValue = 'name: QA';
    instance._pasteErrors = { errors: [], warnings: [{ line: 1, msg: 'QA', severity: 'info' }], lineCount: 1 };
    instance._templateValue = '{{ states("sun.sun") }}';
    for (const [lang, count, time, attribute] of [['pl', 'Liczba linii: 1', 'czas', 'atrybut'], ['en', 'Lines: 1', 'time', 'attribute']]) {
      instance._lang = lang;
      assert.match(instance._renderPasteValidate(), new RegExp(count));
      const div = dom.window.document.createElement('div');
      div.innerHTML = instance._renderTemplateTester();
      const examples = Array.from(div.querySelectorAll('.template-example'));
      assert.match(examples[1].textContent, new RegExp(time));
      assert.match(examples[2].textContent, new RegExp(attribute));
      assert.equal(examples[1].dataset.tpl, '{{ now().strftime("%H:%M") }}');
      assert.equal(examples[2].dataset.tpl, '{{ state_attr("sun.sun","elevation") | round(1) }}');
    }
    assert.equal(instance._pasteValue, 'name: QA');
    assert.equal(instance._templateValue, '{{ states("sun.sun") }}');
  } finally { dom.window.close(); }
});

test('guide language belongs to each card and follows a later language change', () => {
  const a = card(), b = card();
  try {
    a.instance._lang = 'pl'; b.instance._lang = 'en';
    const pl = a.instance._renderCommonIssues();
    const en = b.instance._renderCommonIssues();
    assert.match(pl, /Wcięcia/);
    assert.match(pl, /Mieszanie spacji i tabulatorów/);
    assert.match(pl, /Encje i szablony/);
    assert.doesNotMatch(pl, /Mixing spaces and tabs|Text Strings|Missing alias field/);
    assert.match(en, /Indentation/);
    assert.match(en, /Entities &amp; templates|Entities & templates/);
    assert.doesNotMatch(en, /Stara skladnia|Uzyj true|Usuniety|Encje i szablony/);
    a.instance._lang = 'en';
    assert.equal(a.instance._renderCommonIssues(), en);
    b.instance._lang = 'pl';
    assert.equal(b.instance._renderCommonIssues(), pl);
  } finally { a.dom.window.close(); b.dom.window.close(); }
});

test('supported persistent notification actions are not presented as renamed services', () => {
  const { instance, dom } = card();
  try {
    for (const lang of ['pl', 'en']) {
      instance._lang = lang;
      for (const key of ['service', 'action']) {
        const result = instance._validateYAML(`${key}: persistent_notification.create\ndata:\n  message: QA\n${key}: persistent_notification.dismiss\n`);
        assert.equal(result.warnings.some(row => /renamed|zmieniono|notify\.persistent_notification/.test(row.msg)), false);
      }
    }
  } finally { dom.window.close(); }
});

test('Jinja object methods are not unknown global functions while unknown global calls remain advice', () => {
  const { instance, dom } = card();
  try {
    for (const lang of ['pl', 'en']) {
      instance._lang = lang;
      const result = instance._validateYAML('response: \'{{ text.split(",") }}\'\ntime: \'{{ now().strftime("%H:%M") }}\'\nbad: \'{{ qa_unknown() }}\'\n');
      const unknown = result.warnings.filter(row => /Unknown template function|Nieznana funkcja szablonu/.test(row.msg));
      assert.deepEqual(Array.from(unknown, row => row.line), [3]);
      assert.match(unknown[0].msg, /qa_unknown/);
    }
  } finally { dom.window.close(); }
});

function card() {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    runScripts: 'dangerously', url: 'http://localhost/'
  });
  dom.window.eval(readFileSync(path.join(__dirname, '..', 'ha-yaml-checker.js'), 'utf8'));
  const Card = dom.window.customElements.get('ha-yaml-checker');
  const instance = new Card();
  instance._updateTab = () => {};
  return { instance, dom };
}

// D5 parity with the last card-only release (4.1.13): without the REST
// endpoint the card falls back to the core action homeassistant.check_config.
// That action returns only after validating and fails with "the configuration
// is not valid" otherwise, so its result is a real outcome; any other failure
// stays unknown and never becomes PASS.
test('config check falls back to the core check_config action with real outcomes only', async () => {
  const cases = [
    [async () => {}, true, []],
    [async () => { throw new Error('The system cannot check_config because the configuration is not valid: Invalid config for [light]: bad\nIntegration error: foo'); }, false,
      ['Invalid config for [light]: bad', 'Integration error: foo']],
    [async () => { throw new Error('Unauthorized'); }, null, []],
    [async () => { throw { code: 'not_found', message: 'Service homeassistant.check_config not found' }; }, null, []],
  ];
  for (const [callService, ok, errors] of cases) {
    const { instance, dom } = card();
    const calls = [];
    instance._hass = {
      user: { is_admin: true },
      callApi: async () => { throw new Error('unavailable'); },
      callService: async (...args) => { calls.push(args); return callService(); },
    };
    await instance._runConfigCheck();
    assert.equal(JSON.stringify(calls), JSON.stringify([['homeassistant', 'check_config', {}]]));
    assert.equal(instance._checkResult.ok, ok);
    assert.equal(JSON.stringify(instance._checkResult.errors.map(row => row.message)), JSON.stringify(errors));
    assert.equal(instance._checkResult.apiError === true, ok === null);
    dom.window.close();
  }
});

test('the REST validator stays first and the action is not called when it answers', async () => {
  const { instance, dom } = card();
  let serviceCalls = 0;
  instance._hass = {
    user: { is_admin: true },
    callApi: async () => ({ result: 'valid', errors: null, warnings: null }),
    callService: async () => { serviceCalls++; },
  };
  await instance._runConfigCheck();
  assert.equal(instance._checkResult.ok, true);
  assert.equal(serviceCalls, 0);
  dom.window.close();
});

test('valid HA top-level automation and script keys are not called deprecated', () => {
  const { instance, dom } = card();
  const advice = instance._validateYAML('automation: !include automations.yaml\nscript: !include scripts.yaml\n');
  assert.equal([...advice.errors, ...advice.warnings].some(row => /Deprecated: (automation|script):/.test(row.msg)), false);
  dom.window.close();
});

test('unreadable automation configs cannot be reported as clean references', async () => {
  const { instance, dom } = card();
  instance._hass = {
    user: { is_admin: true },
    states: { 'automation.test': { entity_id: 'automation.test', state: 'on', attributes: {} } },
    callWS: async () => { throw new Error('not_found'); },
  };
  await instance._runEntityValidation();
  assert.equal(instance._entityResult.unreadableAutomations, 1);
  assert.equal(instance._entityResult.totalAutomations, 1);
  assert.equal(instance._entityResult.scriptConfigStatus, 'unsupported');
  dom.window.close();
});

test('entity references exclude service names but retain targets, templates and custom script calls', async () => {
  const { instance, dom } = card();
  instance._hass = {
    user: { is_admin: true },
    states: {
      'automation.test': { state: 'on', attributes: {} },
      'light.existing': { state: 'off', attributes: {} },
    },
    callWS: async () => ({ config: {
      alias: 'light.description_only',
      action: [
        { service: 'light.turn_on', target: { entity_id: ['light.existing', 'light.missing'] } },
        { action: 'input_boolean.turn_off', target: { entity_id: 'input_boolean.missing' } },
        { action: 'script.turn_on', target: { entity_id: 'script.missing_target' } },
        { action: 'script.missing_direct' },
        { service: 'script.missing_legacy' },
        { action: 'scene.turn_on', target: { entity_id: 'scene.missing' } },
        { condition: 'template', value_template: "{{ is_state('sensor.missing', 'on') }}" },
      ],
    } }),
  };
  await instance._runEntityValidation();
  assert.deepEqual(Array.from(instance._entityResult.broken, row => row.entity).sort(), [
    'input_boolean.missing', 'light.missing', 'scene.missing', 'script.missing_direct',
    'script.missing_legacy', 'script.missing_target', 'sensor.missing',
  ].sort());
  assert.deepEqual(Array.from(instance._entityResult.inputRefs, row => row.helper), ['input_boolean.missing']);
  assert.deepEqual(Array.from(instance._entityResult.scriptRefs, row => row.script).sort(), [
    'script.missing_direct', 'script.missing_legacy', 'script.missing_target',
  ]);
  assert.deepEqual(Array.from(instance._entityResult.sceneRefs, row => row.scene), ['scene.missing']);
  dom.window.close();
});

test('scene entity-map keys remain references without treating scene service names as entities', async () => {
  const { instance, dom } = card();
  instance._hass = {
    user: { is_admin: true },
    states: {
      'automation.test': { state: 'on', attributes: {} },
      'light.existing': { state: 'off', attributes: {} },
    },
    callWS: async () => ({ config: {
      alias: 'scene.description_only',
      action: [
        { action: 'scene.apply', data: { entities: {
          'light.existing': { state: 'on' },
          'light.missing': { state: 'off' },
          'media_player.missing': 'off',
        } } },
        { service: 'scene.create', data: {
          scene_id: 'temporary',
          entities: { 'input_boolean.missing': 'on' },
          snapshot_entities: ['sensor.missing'],
        } },
      ],
    } }),
  };
  await instance._runEntityValidation();
  assert.deepEqual(Array.from(instance._entityResult.broken, row => row.entity).sort(), [
    'input_boolean.missing', 'light.missing', 'media_player.missing', 'sensor.missing',
  ]);
  assert.deepEqual(Array.from(instance._entityResult.sceneRefs), []);
  assert.deepEqual(Array.from(instance._entityResult.inputRefs, row => row.helper), ['input_boolean.missing']);
  assert.equal(instance._entityResult.checkedCount, 1);
  dom.window.close();
});

test('syntax response is separate from heuristic lint and uses the integration endpoint', async () => {
  const { instance, dom } = card();
  const calls = [];
  instance._hass = {
    config: { components: ['ha_yaml_checker'] }, user: { is_admin: true },
    callWS: async message => {
      calls.push(message);
      return { schema: 'ha-yaml-syntax-v1', status: 'invalid', line: 2, column: 4 };
    },
  };
  await instance._runPasteValidation('a: [invalid\n');
  assert.equal(calls[0].type, 'ha_yaml_checker/check_syntax');
  assert.equal(instance._pasteSyntax.status, 'invalid');
  assert.equal(instance._pasteSyntax.line, 2);
  dom.window.close();
});

for (const status of ['valid', 'unsupported', 'unavailable']) {
  test(`signed-in user gets the server's paste validation result: ${status}`, async () => {
    const { instance, dom } = card();
    const calls = [];
    instance._hass = {
      config: { components: ['ha_yaml_checker'] }, user: { id: 'qa', is_admin: false },
      callWS: async message => {
        calls.push(message.type);
        if (status === 'unsupported') throw { code: 'unauthorized' };
        if (status === 'unavailable') throw new Error('Connection lost');
        return { schema: 'ha-yaml-syntax-v1', status: 'valid' };
      },
    };
    try {
      await instance._runPasteValidation('enabled: true');
      assert.deepEqual(calls, ['ha_yaml_checker/check_syntax']);
      assert.equal(instance._pasteSyntax.status, status);
    } finally { dom.window.close(); }
  });
}

test('system inventory reads native WebSocket registries, not nonexistent REST routes', async () => {
  const { instance, dom } = card();
  const calls = [];
  instance._hass = {
    user: { id: 'qa', is_admin: true },
    callWS: async message => { calls.push(message.type); return [{}, {}]; },
    callApi: async (_method, route) => route === 'config' ? { version: '2026.9.3' } : '',
  };
  await instance._runFileScan();
  assert.deepEqual(calls.sort(), ['config/area_registry/list', 'config/device_registry/list', 'config/entity_registry/list', 'system_log/list']);
  assert.equal(instance._scanResult.entityCount, 2);
  dom.window.close();
});

// S1b: the log tally reads Home Assistant's structured system log instead of
// downloading the whole error_log and searching it for "ERROR" (which also
// counted the word inside messages), and the never-used system_health request is gone.
test('log errors and warnings come from system_log/list; error_log and system_health are never requested', async () => {
  const { instance, dom } = card();
  const api = [];
  const ws = [];
  instance._hass = {
    user: { id: 'qa', is_admin: true },
    callWS: async message => {
      ws.push(message.type);
      if (message.type !== 'system_log/list') return [];
      return [
        { level: 'ERROR', message: ['Synthetic ERROR in a WARNING message'], count: 4 },
        { level: 'CRITICAL', message: ['Synthetic critical'], count: 1 },
        { level: 'WARNING', message: ['Synthetic ERROR text inside a warning'], count: 2 },
        { level: 'INFO', message: ['ERROR WARNING words only'], count: 1 },
        null,
      ];
    },
    callApi: async (method, route) => { api.push(`${method} ${route}`); return route === 'config' ? { version: '2026.9.3' } : 'ERROR ERROR WARNING'; },
  };
  await instance._runFileScan();
  assert.deepEqual(api, ['GET config']);
  assert.ok(ws.includes('system_log/list'));
  assert.equal(instance._scanResult.logErrors, 2, 'one per error or critical entry, not per word');
  assert.equal(instance._scanResult.logWarnings, 1);
  dom.window.close();
});

test('without system log access the log tally stays unknown', async () => {
  const { instance, dom } = card();
  instance._hass = {
    callWS: async message => { if (message.type === 'system_log/list') throw new Error('Unauthorized'); return []; },
    callApi: async (_method, route) => route === 'config' ? { version: '2026.9.3' } : '',
  };
  await instance._runFileScan();
  assert.equal(instance._scanResult.logErrors, '?');
  assert.equal(instance._scanResult.logWarnings, '?');
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'ha-yaml-checker.js'), 'utf8');
  assert.doesNotMatch(source, /callApi\(\s*'GET',\s*'(error_log|system_health)'/);
  dom.window.close();
});

// Honest scan scope: the Files tab says what the scan does not open, with the
// integration's include count (a number only, never the referenced paths).
test('the file scan result states what it does not cover, with the include count', async () => {
  const { instance, dom } = card();
  const scan = references => ({
    user: { is_admin: true }, config: { components: ['ha_yaml_checker'] },
    callWS: async message => message.type === 'ha_yaml_checker/scan_files'
      ? { schema: 'ha-yaml-file-scan-v1', scope: 'top_level_syntax_only', files: [{ file: 'configuration.yaml', status: 'pass', includes: references }],
        not_covered: { include_references: references } } : [],
    callApi: async (_method, route) => route === 'config' ? { version: '2026.9.3' } : '',
  });
  const note = () => {
    const box = dom.window.document.createElement('div');
    box.innerHTML = instance._renderScanResult(instance._scanResult);
    return box.querySelector('[data-not-covered]').textContent.replace(/\s+/g, ' ');
  };
  instance._hass = scan(3);
  await instance._runFileScan();
  assert.equal(instance._scanResult.includeReferences, 3);
  assert.match(note(), /Not covered by this scan/);
  assert.match(note(), /3 !include references in the checked files \(packages included\): the files they point to are not opened\./);
  assert.match(note(), /secrets\.yaml is never read/);
  instance._hass = scan(1);
  await instance._runFileScan();
  assert.match(note(), /1 !include reference in the checked files/);
  instance._lang = 'pl';
  assert.match(note(), /1 odwołanie !include w sprawdzonych plikach/);
  instance._hass = scan(0);
  instance._lang = 'en';
  await instance._runFileScan();
  assert.match(note(), /The checked files have no !include references\./);
  // An older integration without the count: the scope is still stated.
  instance._hass = { ...scan(0), callWS: async message => message.type === 'ha_yaml_checker/scan_files'
    ? { schema: 'ha-yaml-file-scan-v1', scope: 'top_level_syntax_only', files: [] } : [] };
  await instance._runFileScan();
  assert.equal(instance._scanResult.includeReferences, null);
  assert.match(note(), /Files reached through !include and packages are not opened\./);
  dom.window.close();
});

// 5.4 integration: the scan follows the include graph. The Files tab lists the
// files with an error or not checked first, the includes that could not be
// followed at their file and line, the checked files folded, and the coverage.
test('include-graph scan: problems first, includes at file and line, checked files folded, honest coverage, files HA never loads apart', async () => {
  const { instance, dom } = card();
  const passed = Array.from({ length: 52 }, (_, index) => ({ file: `packages/p${index}.yaml`, status: 'pass' }));
  const result = { schema: 'ha-yaml-file-scan-v2', scope: 'include_graph', files: [
    { file: 'configuration.yaml', status: 'pass' }, ...passed,
    { file: 'packages/<img src=x onerror=alert(1)>.yaml', status: 'fail', line: 7, column: 3 },
    { file: 'addon.yaml', status: 'skipped', reason: 'outside_include_graph' },
    { file: 'big.yaml', status: 'skipped', reason: 'too_large' },
    { file: 'secrets.yaml', status: 'skipped', reason: 'secret_file' },
  ], include_problems: [
    { file: 'configuration.yaml', line: 9, column: 9, tag: '!include', reason: 'missing', target: 'gone.yaml' },
    { file: 'configuration.yaml', line: 10, column: 6, tag: '!include', reason: 'outside_config' },
  ], include_notes: [
    { file: 'configuration.yaml', line: 11, column: 9, tag: '!include_dir_list', reason: 'empty_directory', target: 'nowhere' },
  ], not_covered: { include_references: 2, files: 3, outside_include_graph: 1 } };
  instance._hass = {
    user: { is_admin: true }, config: { components: ['ha_yaml_checker'] },
    callWS: async message => message.type === 'ha_yaml_checker/scan_files' ? result : [],
    callApi: async (_method, route) => route === 'config' ? { version: '2026.12.0' } : '',
  };
  await instance._runFileScan();
  const r = instance._scanResult;
  assert.equal(r.graph, true);
  assert.equal(r.checkedFiles, 54);
  assert.equal(r.filesNotCovered, 3);
  const box = dom.window.document.createElement('div');
  box.innerHTML = instance._renderScanResult(r);
  assert.equal(box.querySelector('img, script'), null, 'paths are escaped');
  assert.match(box.querySelector('.file-list-header').textContent, /from configuration\.yaml through !include/);
  const attention = [...box.querySelectorAll('[data-file-attention] .file-path')].map(node => node.textContent.trim());
  assert.deepEqual(attention, ['packages/<img src=x onerror=alert(1)>.yaml', 'big.yaml', 'secrets.yaml'],
    'an error first, then unchecked files and the secrets file last');
  const headers = [...box.querySelectorAll('.file-list-header')].map(node => node.textContent);
  assert.equal(headers.at(-1), 'YAML files outside the configuration (HA does not load them)');
  assert.deepEqual([...box.querySelectorAll('[data-file-outside] .file-path')].map(node => node.textContent.trim()), ['addon.yaml']);
  assert.match(box.querySelector('[data-file-outside] .file-status-icon').getAttribute('title'), /Not loaded by HA/);
  assert.match(box.querySelector('[data-include-notes]').textContent.replace(/\s+/g, ' '),
    /configuration\.yaml 11:9 !include_dir_list nowhere ℹ️ Folder does not exist — HA treats it as empty/);
  assert.match(box.querySelector('[data-file-attention] .file-status-icon').textContent, /syntax error 7:3/);
  const includes = [...box.querySelectorAll('[data-include-problems] .file-item')].map(node => node.textContent.replace(/\s+/g, ' ').trim());
  assert.equal(includes.length, 2);
  assert.match(includes[0], /configuration\.yaml 9:9 !include gone\.yaml ⚠️ File is missing/);
  assert.match(includes[1], /configuration\.yaml 10:6 !include ⚠️ Outside the configuration folder — rejected/);
  const folded = box.querySelector('details[data-file-passed]');
  assert.equal(folded.open, false);
  assert.equal(folded.querySelector('summary').textContent, 'Syntax valid: 53');
  assert.equal(folded.querySelectorAll('.file-item').length, 53);
  const note = box.querySelector('[data-not-covered]').textContent.replace(/\s+/g, ' ');
  assert.match(note, /Scan coverage/);
  assert.match(note, /54 of 57 files checked\./, 'the total is the include graph only');
  assert.match(note, /1 YAML file in the configuration folder is not included from configuration\.yaml\. HA does not load it, so it is not part of the configuration or of this result/);
  assert.match(note, /never through symbolic links/);
  assert.match(note, /From secrets\.yaml the scan uses only the names, to find a missing !secret; values are never shown\./);
  instance._lang = 'pl';
  box.innerHTML = instance._renderScanResult(r);
  const pl = box.querySelector('[data-not-covered]').textContent.replace(/\s+/g, ' ');
  assert.match(pl, /Sprawdzono 54 z 57 plików\./);
  assert.match(pl, /1 plik YAML w katalogu konfiguracji nie jest dołączany z configuration\.yaml\. HA go nie wczytuje, więc nie jest częścią konfiguracji/);
  for (const [outside, words] of [[3, '3 pliki YAML w katalogu konfiguracji nie są dołączane z configuration.yaml. HA ich nie wczytuje, więc nie są częścią'], [5, '5 plików YAML w katalogu konfiguracji nie jest dołączanych']]) {
    box.innerHTML = instance._renderScanResult({ ...r, outsideGraph: outside });
    assert.match(box.querySelector('[data-not-covered]').textContent, new RegExp(words));
  }
  assert.equal(box.querySelector('details[data-file-passed] summary').textContent, 'Składnia poprawna: 53');
  assert.equal(box.querySelectorAll('.file-list-header')[box.querySelectorAll('.file-list-header').length - 1].textContent,
    'Pliki YAML poza konfiguracją (HA ich nie wczytuje)');
  // The whole graph checked.
  result.files = [{ file: 'configuration.yaml', status: 'pass' }, { file: 'secrets.yaml', status: 'skipped', reason: 'secret_file' }];
  result.include_problems = [];
  result.not_covered = { include_references: 0, files: 0, outside_include_graph: 0 };
  instance._lang = 'en';
  await instance._runFileScan();
  box.innerHTML = instance._renderScanResult(instance._scanResult);
  assert.match(box.querySelector('[data-not-covered]').textContent, /Every file of the include graph was checked \(1\)\./);
  assert.equal(box.querySelector('[data-include-problems]'), null);
  dom.window.close();
});

test('server file statuses are kept separate from HA config validity', async () => {
  const { instance, dom } = card();
  instance._hass = {
    user: { is_admin: true }, config: { components: ['ha_yaml_checker'] },
    callWS: async message => message.type === 'ha_yaml_checker/scan_files'
      ? { schema: 'ha-yaml-file-scan-v1', scope: 'top_level_syntax_only', files: [
        { file: 'configuration.yaml', status: 'pass' },
        { file: 'automations.yaml', status: 'fail', line: 2, column: 4 },
        { file: 'secrets.yaml', status: 'skipped', reason: 'secret_file' },
      ] } : [],
    callApi: async (_method, route) => route === 'config' ? { version: '2026.9.3' } : '',
  };
  await instance._runFileScan();
  const rows = Object.fromEntries(instance._scanResult.files.map(row => [row.path, row]));
  assert.equal(rows['configuration.yaml'].status, 'pass');
  assert.equal(rows['automations.yaml'].status, 'fail');
  assert.equal(rows['secrets.yaml'].status, 'skipped');
  assert.equal(instance._checkResult, null);
  dom.window.close();
});

test('file heading describes available syntax results and keeps unknown fallback', async () => {
  for (const language of ['en', 'pl']) {
    const { instance, dom } = card();
    instance._lang = language;
    instance._hass = {
      user: { is_admin: true }, config: { components: ['ha_yaml_checker'] },
      callWS: async message => message.type === 'ha_yaml_checker/scan_files'
        ? { schema: 'ha-yaml-file-scan-v1', scope: 'top_level_syntax_only', files: [
          { file: 'configuration.yaml', status: 'pass' },
          { file: 'secrets.yaml', status: 'skipped', reason: 'secret_file' },
        ] } : [],
      callApi: async (_method, route) => route === 'config' ? { version: '2026.9.4' } : '',
    };
    await instance._runFileScan();
    instance.shadowRoot.innerHTML = instance._renderFileScan();
    const heading = instance.shadowRoot.querySelector('.file-list-header').textContent;
    assert.match(heading, language === 'pl' ? /składnia YAML najwyższego poziomu/ : /top-level YAML syntax/);
    assert.doesNotMatch(heading, /status unknown/);
    assert.match(instance.shadowRoot.textContent, /!include/);
    instance._hass.config.components = [];
    await instance._runFileScan();
    instance.shadowRoot.innerHTML = instance._renderFileScan();
    assert.match(instance.shadowRoot.querySelector('.file-list-header').textContent, language === 'pl' ? /status nieznany/ : /status unknown/);
    dom.window.close();
  }
});


test('nested YAML values and indentless sequences are not empty-key warnings', () => {
  const { instance, dom } = card();
  for (const yaml of [
    'homeassistant:\n  name: "HA Tools QA YAML"\n',
    'homeassistant:\n  # comment\n\n  customize:\n    sensor.example:\n      friendly_name: Example\n',
    'automation:\n- alias: Example\n  trigger: []\n  action: []\n',
  ]) {
    const advice = instance._validateYAML(yaml);
    assert.equal(advice.warnings.some(row => /Empty value|Pusta warto/.test(row.msg)), false, yaml);
  }
  for (const yaml of ['foo:\nbar: value\n', 'foo:\n# only comment\n', 'parent:\n  foo:\n  bar: value\n']) {
    const advice = instance._validateYAML(yaml);
    assert.equal(advice.warnings.some(row => /Empty value|Pusta warto/.test(row.msg)), true, yaml);
  }
  dom.window.close();
});


test('configured title is rendered as escaped text and defaults to YAML Checker', () => {
  const { instance, dom } = card();
  const title = 'HA Tools QA '+('long label '.repeat(12))+'<img src=x onerror=alert(1)>';
  instance.setConfig({ title });
  instance.shadowRoot.innerHTML = instance._html();
  assert.equal(instance.shadowRoot.querySelector('h2').textContent, title);
  assert.equal(instance.shadowRoot.querySelector('h2 img'), null);
  instance.setConfig({});
  instance.shadowRoot.innerHTML = instance._html();
  assert.equal(instance.shadowRoot.querySelector('h2').textContent, 'YAML Checker');
  dom.window.close();
});


test('household and unknown roles cannot run native configuration validation', async () => {
  for (const user of [{ is_admin: false }, undefined]) {
    for (const language of ['en', 'pl']) {
      const { instance, dom } = card();
      let requests = 0;
      instance._lang = language;
      instance._hass = { user, callApi: async () => { requests++; return { result: 'valid' }; } };
      instance.shadowRoot.innerHTML = instance._renderConfigCheck();
      assert.equal(instance.shadowRoot.querySelector('#btn-check').disabled, true);
      assert.match(instance.shadowRoot.textContent, language === 'pl' ? /administrator/i : /administrator/i);
      await instance._runConfigCheck();
      assert.equal(requests, 0, 'a direct or stale handler must also refuse the request');
      assert.equal(instance._checkLoading, false);
      dom.window.close();
    }
  }
});

test('an administrator retains native validation and its actual result', async () => {
  const { instance, dom } = card();
  let requests = 0;
  instance._hass = { user: { is_admin: true }, callApi: async () => { requests++; return { result: 'valid' }; } };
  instance.shadowRoot.innerHTML = instance._renderConfigCheck();
  assert.equal(instance.shadowRoot.querySelector('#btn-check').disabled, false);
  await instance._runConfigCheck();
  assert.equal(requests, 1);
  assert.equal(instance._checkResult.ok, true);
  // Authority may change after the button was rendered.
  instance._hass.user.is_admin = false;
  await instance._runConfigCheck();
  assert.equal(requests, 1);
  dom.window.close();
});


test('tab navigation updates the selected state exposed to assistive technology', () => {
  const { instance, dom } = card();
  instance.setConfig({});
  instance.shadowRoot.innerHTML = instance._html();
  // Use the production navigation handler rather than the test stub.
  const navigate = Object.getPrototypeOf(instance)._updateTab.bind(instance);
  for (const tab of ['file-scanner', 'paste-validate', 'template-tester', 'config-check']) {
    navigate(tab);
    const selected = instance.shadowRoot.querySelectorAll('[role="tab"][aria-selected="true"]');
    assert.equal(selected.length, 1);
    assert.equal(selected[0].dataset.tab, tab);
    assert.ok(instance.shadowRoot.querySelector(`.tab-pane[data-tab="${tab}"]`));
  }
  dom.window.close();
});

// Append to existing tests/runtime-contract.test.cjs; reuses its card() helper.
test('templated action and legacy service retain literal entity dependencies without service-name false positives', async () => {
  const { instance, dom } = card();
  instance._hass = {
    user: { is_admin: true },
    states: {
      'automation.test': { state: 'on', attributes: {} },
      'switch.ac': { state: 'off', attributes: {} },
    },
    callWS: async () => ({ config: {
      alias: 'template service dependency fixture',
      actions: [
        { action: "{% if states('sensor.missing') | float(15) > 15 %} switch.turn_on {% else %} switch.turn_off {% endif %}", target: { entity_id: 'switch.ac' } },
        { service: "{% if is_state('input_boolean.missing', 'on') %} light.turn_on {% else %} light.turn_off {% endif %}" },
        { action: "{{ 'script.missing' }}" },
        { service: "{{ 'script.legacy_missing' }}" },
        { action: "{{ 'light.turn_on' }}" },
        { action: "{{ 'script.turn_on' }}", target: { entity_id: 'script.target_missing' } },
      ],
    } }),
  };
  await instance._runEntityValidation();
  assert.deepEqual(Array.from(instance._entityResult.broken, row => row.entity).sort(), [
    'input_boolean.missing', 'script.legacy_missing', 'script.missing',
    'script.target_missing', 'sensor.missing',
  ]);
  assert.equal(instance._entityResult.checkedCount, 1);
  assert.deepEqual(Array.from(instance._entityResult.scriptRefs, row => row.script).sort(), [
    'script.legacy_missing', 'script.missing', 'script.target_missing',
  ]);
  assert.deepEqual(Array.from(instance._entityResult.inputRefs, row => row.helper), ['input_boolean.missing']);
  dom.window.close();
});


test('event types are not entities while event entity targets and template dependencies remain references', async () => {
  const { instance, dom } = card();
  instance._hass = {
    user: { is_admin: true },
    states: { 'automation.test': { state: 'on', attributes: {} } },
    callWS: async () => ({ config: {
      triggers: [
        { trigger: 'event', event_type: 'timer.finished', event_data: { entity_id: 'timer.missing' } },
        { trigger: 'event', event_type: "{{ states('input_select.event_missing') }}" },
        { trigger: 'state', entity_id: 'event.missing' },
      ],
    } }),
  };
  await instance._runEntityValidation();
  assert.deepEqual(Array.from(instance._entityResult.broken, row => row.entity).sort(), [
    'event.missing', 'input_select.event_missing', 'timer.missing',
  ]);
  dom.window.close();
});

test('template variable methods are not entities while literal and states-object dependencies remain references', async () => {
  const { instance, dom } = card();
  instance._hass = {
    user: { is_admin: true },
    states: { 'automation.test': { state: 'on', attributes: {} } },
    callWS: async () => ({ config: {
      actions: [{ variables: {
        response: "{% set text = states('input_text.missing') %}{{ text.split('.') | first }}",
        chained: "{{ states.sensor.missing.state }} / {{ states['sensor.bracket_missing'].state }}",
        target: "{{ 'light.literal_missing' if has_value('sensor.condition_missing') else 'light.fallback_missing' }}",
      } }],
    } }),
  };
  await instance._runEntityValidation();
  assert.deepEqual(Array.from(instance._entityResult.broken, row => row.entity).sort(), [
    'input_text.missing', 'light.fallback_missing', 'light.literal_missing',
    'sensor.bracket_missing', 'sensor.condition_missing', 'sensor.missing',
  ]);
  dom.window.close();
});

test('notification icon metadata is not an entity and templated icon dependencies are retained', async () => {
  const { instance, dom } = card();
  instance._hass = {
    user: { is_admin: true },
    states: { 'automation.test': { state: 'on', attributes: {} } },
    callWS: async () => ({ config: {
      actions: [{ action: 'notify.mobile_app_test', data: { data: { actions: [
        { action: 'OPEN', icon: 'mdi:lock.open', title: 'Open' },
        { action: 'OTHER', icon: "{{ 'mdi:lock.open' if is_state('binary_sensor.icon_missing', 'on') else 'mdi:lock' }}" },
      ] } } }, { action: 'lock.open', target: { entity_id: 'lock.missing' } }],
    } }),
  };
  await instance._runEntityValidation();
  assert.deepEqual(Array.from(instance._entityResult.broken, row => row.entity).sort(), [
    'binary_sensor.icon_missing', 'lock.missing',
  ]);
  dom.window.close();
});

test('Polish scan views and English entity statistics use their selected language', async () => {
  const { instance, dom } = card();
  instance._lang = 'pl';
  instance._hass = { language: 'pl', user: { is_admin: true }, states: {},
    callWS: async () => [], callApi: async () => ({}) };
  instance.shadowRoot.innerHTML = instance._html();
  const plTabs = Array.from(instance.shadowRoot.querySelectorAll('[role="tab"]'), b => b.getAttribute('aria-label'));
  assert.deepEqual(plTabs, ['Sprawdzanie konfiguracji', 'Walidator encji', 'Skaner plików', 'Sprawdź wklejony YAML', 'Tester szablonów']);
  assert.match(instance.shadowRoot.textContent, /Opcjonalne wsparcie HA Tools/);
  assert.match(instance._renderEntityValidator(), /Skanuje dostępne automatyzacje/);
  instance._lang = 'en';
  await instance._runEntityValidation();
  const wrap = dom.window.document.createElement('div');
  wrap.innerHTML = instance._renderEntityResult(instance._entityResult);
  assert.deepEqual(Array.from(wrap.querySelectorAll('.stat-label'), e => e.textContent), ['Entities in HA', 'Automations', 'Scripts', 'Broken refs']);
  assert.doesNotMatch(wrap.textContent, /Encji w HA|Automatyzacji|Skryptów/);
  dom.window.close();
});
