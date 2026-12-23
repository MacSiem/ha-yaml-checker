const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

function fixture(language = 'en') {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true,
  });
  dom.window.eval(readFileSync(path.join(__dirname, '..', 'ha-yaml-checker.js'), 'utf8'));
  const card = dom.window.document.createElement('ha-yaml-checker');
  card.setConfig({ type: 'custom:ha-yaml-checker', show_support: false });
  dom.window.document.body.append(card);
  const hass = { language, user: { is_admin: true }, states: {},
    config: { components: [] }, themes: { darkMode: false } };
  card.hass = hass;
  return { card, dom, hass };
}

function tab(card, name) {
  (name === 'common-issues' ? card.shadowRoot.querySelector('#btn-guide') : card.shadowRoot.querySelector(`[data-tab="${name}"].tab-btn`)).click();
}

test('ordinary hass language updates refresh the active guide and navigation for each card', () => {
  const a = fixture('en'), b = fixture('pl');
  try {
    tab(a.card, 'common-issues'); tab(b.card, 'common-issues');
    const plText = b.card.shadowRoot.getElementById('tab-content').textContent;
    a.card.hass = { ...a.hass, language: 'pl' };
    assert.match(a.card.shadowRoot.querySelector('[data-tab="paste-validate"].tab-btn').textContent, /Wklej/);
    assert.equal(a.card.shadowRoot.getElementById('tab-content').textContent, plText);
    b.card.hass = { ...b.hass, language: 'en' };
    assert.match(b.card.shadowRoot.getElementById('tab-content').textContent, /Mixing spaces and tabs/);
    assert.equal(a.card.shadowRoot.getElementById('tab-content').textContent, plText);
  } finally { a.dom.window.close(); b.dom.window.close(); }
});

for (const [name, id, draft] of [
  ['paste-validate', 'yaml-input', 'name: QA\nvalue: unsaved'],
  ['template-tester', 'template-input', '{{ states("sun.sun") }} unsaved'],
]) {
  test(`ordinary locale updates retain ${name} draft, focus and selection while translating labels`, () => {
    const { card, dom, hass } = fixture('en');
    try {
      tab(card, name);
      const input = card.shadowRoot.getElementById(id);
      input.value = draft;
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      input.focus(); input.setSelectionRange(2, 9, 'backward'); input.scrollTop = 5;
      card.hass = { ...hass, language: 'pl' };
      const current = card.shadowRoot.getElementById(id);
      assert.match(card.shadowRoot.querySelector(`[data-tab="${name}"].tab-btn`).textContent,
        name === 'paste-validate' ? /Wklej/ : /Szablon/);
      assert.equal(current.value, draft);
      assert.equal(card.shadowRoot.activeElement, current);
      assert.equal(current.selectionStart, 2); assert.equal(current.selectionEnd, 9);
      assert.equal(current.selectionDirection, 'backward');
      assert.equal(current.scrollTop, 5);
      card.hass = hass;
      assert.equal(card.shadowRoot.getElementById(id).value, draft);
      assert.equal(card._activeTab, name);
    } finally { dom.window.close(); }
  });
}

test('ordinary state updates in the same locale leave an open editor untouched', () => {
  const { card, dom, hass } = fixture('en');
  try {
    tab(card, 'paste-validate');
    const input = card.shadowRoot.getElementById('yaml-input');
    input.value = 'name: live draft'; input.focus(); input.setSelectionRange(3, 8);
    card.hass = { ...hass, states: { 'sensor.qa': { state: '2', attributes: {} } } };
    assert.equal(card.shadowRoot.getElementById('yaml-input'), input);
    assert.equal(card.shadowRoot.activeElement, input);
    assert.equal(input.selectionStart, 3); assert.equal(input.selectionEnd, 8);
  } finally { dom.window.close(); }
});

test('retained own paste diagnostics follow the locale without repeating backend validation', async () => {
  const { card, dom, hass } = fixture('en');
  let requests = 0;
  const current = { ...hass, config: { components: ['ha_yaml_checker'] },
    callWS: async () => { requests++; return { schema: 'ha-yaml-syntax-v1', status: 'invalid', line: 2, column: 4 }; } };
  try {
    card.hass = current; tab(card, 'paste-validate');
    const input = card.shadowRoot.getElementById('yaml-input');
    input.value = '{% endif %}'; input.dispatchEvent(new dom.window.Event('input'));
    card.shadowRoot.getElementById('btn-validate').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(card.shadowRoot.getElementById('tab-content').textContent, /without an opening/);
    assert.equal(card._pasteSyntax.status, 'invalid');
    const edited = card.shadowRoot.getElementById('yaml-input');
    edited.value = 'name: unvalidated new draft'; edited.dispatchEvent(new dom.window.Event('input'));
    card.hass = { ...current, language: 'pl' };
    const text = card.shadowRoot.getElementById('tab-content').textContent;
    assert.doesNotMatch(text, /bez otwierającego/);
    assert.doesNotMatch(text, /without an opening/);
    assert.equal(card.shadowRoot.getElementById('yaml-input').value, 'name: unvalidated new draft');
    assert.equal(card._pasteSyntax, null); assert.equal(requests, 1);
    card.hass = current;
    assert.doesNotMatch(card.shadowRoot.getElementById('tab-content').textContent, /without an opening/);
    assert.equal(requests, 1);
  } finally { dom.window.close(); }
});

test('retained own unavailable-config note follows ordinary locale changes without a new API request', async () => {
  const { card, dom, hass } = fixture('en');
  let requests = 0;
  const current = { ...hass, callApi: async () => { requests++; throw Error('Synthetic unavailable'); }, callService: async () => { requests++; throw Error('Synthetic unavailable'); } };
  try {
    card.hass = current; tab(card, 'config-check');
    card.shadowRoot.getElementById('btn-check').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(requests, 2); assert.equal(card._checkResult.apiError, true);
    assert.match(card.shadowRoot.getElementById('tab-content').textContent, /could not run; result unknown/);
    card.hass = { ...current, language: 'pl' };
    assert.match(card.shadowRoot.getElementById('tab-content').textContent, /Nie udało się uruchomić natywnej walidacji HA/);
    assert.doesNotMatch(card.shadowRoot.getElementById('tab-content').textContent, /could not run; result unknown/);
    assert.equal(card._checkResult.ok, null); assert.equal(requests, 2);
    card.hass = current;
    assert.match(card.shadowRoot.getElementById('tab-content').textContent, /could not run; result unknown/);
    assert.equal(requests, 2);
  } finally { dom.window.close(); }
});

function deferred() { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; }

test('late paste response leaves the selected tab and template editor untouched', async () => {
  const {card, dom, hass} = fixture(); const pending = deferred();
  try {
    card.hass = {...hass, config: {components: ['ha_yaml_checker']}, callWS: () => pending.promise};
    tab(card, 'paste-validate'); const check = card._runPasteValidation('name: QA');
    tab(card, 'template-tester'); const input = card.shadowRoot.getElementById('template-input');
    input.value = '{{ 2 }}'; input.dispatchEvent(new dom.window.Event('input')); input.focus();
    pending.resolve({schema: 'ha-yaml-syntax-v1', status: 'valid'}); await check;
    assert.equal(card._activeTab, 'template-tester'); assert.equal(card.shadowRoot.activeElement, input);
  } finally { dom.window.close(); }
});

test('editing a pending paste draft invalidates its syntax result and retains focus', async () => {
  const {card, dom, hass} = fixture(); const pending = deferred();
  try {
    card.hass = {...hass, config: {components: ['ha_yaml_checker']}, callWS: () => pending.promise};
    tab(card, 'paste-validate'); const check = card._runPasteValidation('name: QA');
    const input = card.shadowRoot.getElementById('yaml-input'); input.value = 'x: [';
    input.dispatchEvent(new dom.window.Event('input')); input.focus(); input.setSelectionRange(1, 3);
    pending.resolve({schema: 'ha-yaml-syntax-v1', status: 'valid'}); await check;
    assert.equal(card._pasteSyntax, null); assert.equal(card.shadowRoot.activeElement, input);
    assert.equal(input.selectionStart, 1); assert.equal(input.selectionEnd, 3);
  } finally { dom.window.close(); }
});

for (const boundary of ['user', 'disconnect']) {
  test(`pending admin config result is discarded after ${boundary}`, async () => {
    const {card, dom, hass} = fixture(); const pending = deferred();
    try {
      card.hass = {...hass, callApi: () => pending.promise}; tab(card, 'config-check');
      const check = card._runConfigCheck();
      if (boundary === 'user') card.hass = {...hass, user: {id: 'ordinary', is_admin: false}};
      else card.remove();
      const hash = dom.window.location.hash;
      pending.resolve({result: 'invalid', errors: 'Synthetic admin detail'}); await check;
      assert.equal(card._checkResult, null); assert.equal(dom.window.location.hash, hash);
      assert.doesNotMatch(card.shadowRoot.textContent, /Synthetic admin detail/);
    } finally { dom.window.close(); }
  });
}

test('duplicate labels and file syntax statuses follow the current locale', async () => {
  const {card, dom, hass} = fixture();
  try {
    card.hass = {...hass, config: {components: ['ha_yaml_checker']},
      states: {'automation.a': {state: 'on', attributes: {}}, 'automation.b': {state: 'on', attributes: {}}},
      callApi: async () => ({version: 'QA'}),
      callWS: async msg => msg.type === 'automation/config' ? {config: {id: 'duplicate', actions: []}}
        : msg.type === 'ha_yaml_checker/scan_files' ? {schema: 'ha-yaml-file-scan-v1', scope: 'top_level_syntax_only', files: [
          {file: 'configuration.yaml', status: 'pass'}, {file: 'secrets.yaml', status: 'skipped', reason: 'secret_file'}]} : []};
    tab(card, 'entity-validator'); await card._runEntityValidation();
    assert.match(card.shadowRoot.getElementById('tab-content').textContent, /Duplicate automation IDs/);
    assert.doesNotMatch(card.shadowRoot.getElementById('tab-content').textContent, /Duplikaty|brak alias/);
    card.hass = {...card._hass, language: 'pl'};
    tab(card, 'file-scanner'); await card._runFileScan();
    const statuses = Array.from(card.shadowRoot.querySelectorAll('.file-status-icon'));
    assert.match(statuses[0].textContent, /poprawna/);
    assert.match(statuses.find(x => x.closest('.file-item').querySelector('.file-path').textContent === 'secrets.yaml').getAttribute('title'), /Wartości sekretów nie są pokazywane/);
    assert.doesNotMatch(statuses.map(x => x.textContent+' '+x.title).join(' '), /secret_file|Top-level|skipped|unknown/);
  } finally {dom.window.close();}
});

for (const [name, id, draft] of [
  ['paste-validate', 'yaml-input', 'owner_synthetic: unsaved'],
  ['template-tester', 'template-input', '{{ 6 * 7 }} unsaved'],
]) {
  test(`dashboard detach and reinsert restores ${name} without a fresh hass assignment or replaying a check`, async () => {
    const {card, dom, hass} = fixture();
    let calls = 0;
    try {
      card.hass = {...hass, callApi: async () => { calls++; return {result: 'valid'}; }};
      await card._runConfigCheck();
      tab(card, name);
      const input = card.shadowRoot.getElementById(id);
      input.value = draft;
      input.dispatchEvent(new dom.window.Event('input', {bubbles: true}));
      card.setConfig({...card._config, title: 'Edited YAML card'});
      for (let cycle = 0; cycle < 2; cycle++) {
        card.remove();
        assert.equal(card.shadowRoot.childElementCount, 0);
        dom.window.document.body.append(card);
        // HA can reattach the same custom element without assigning hass again.
        assert.equal(card.shadowRoot.querySelector('h2')?.textContent, 'Edited YAML card');
        assert.equal(card.shadowRoot.getElementById(id)?.value, draft);
        assert.equal(calls, 1, 'reconnection must not rerun HA checks');
        assert.equal(JSON.parse(card._yamlReports.build({format: 'json'}).serialized).checks
          .every(check => check.phase === 'missing'), true, 'old observations stay invalidated');
      }
    } finally { dom.window.close(); }
  });
}
