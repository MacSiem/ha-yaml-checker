const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

// 5.4.0: the editor is Home Assistant's own ha-form (an unknown element in
// JSDOM, so its properties are read directly and value-changed is dispatched
// by hand). Focus and typing stay because the form node is never rebuilt.
// Exercise both distributed copies through their registered, connected editor.
const plain = value => JSON.parse(JSON.stringify(value));
for (const source of [
  'ha-yaml-checker.js',
  'custom_components/ha_yaml_checker/www/ha-yaml-checker.js',
]) {
  function fixture(config = {
    type: 'custom:ha-yaml-checker', title: 'Before', show_support: false,
    future_setting: { enabled: true, names: ['retained'] },
  }) {
    const dom = new JSDOM('<!doctype html><body><button id="outside">Outside</button></body>', {
      runScripts: 'dangerously', url: 'http://qa.invalid/',
      pretendToBeVisual: true, virtualConsole: new VirtualConsole(),
    });
    dom.window.eval(readFileSync(path.join(__dirname, '..', source), 'utf8'));
    const editor = dom.window.document.createElement('ha-yaml-checker-editor');
    editor.setConfig(config);
    dom.window.document.body.append(editor);
    const form = editor.shadowRoot.querySelector('ha-form');
    const emit = value => form.dispatchEvent(new dom.window.CustomEvent('value-changed', { detail: { value } }));
    return { dom, editor, form, emit, config };
  }

  test(`${source}: synchronous config echo keeps the same form and emits one event per change`, () => {
    const f = fixture();
    try {
      const events = [];
      const echoed = [];
      f.dom.window.document.body.addEventListener('config-changed', event => {
        events.push(event);
        f.editor.setConfig({ ...event.detail.config });
        echoed.push(f.editor.shadowRoot.querySelector('ha-form'));
      });
      for (const value of ['Edited title', '<title> & "quoted"', 'Zażółć title']) {
        f.emit({ ...f.form.data, title: value });
        assert.equal(echoed.at(-1), f.form, 'an HA echo keeps the same form node');
        assert.equal(f.form.data.title, value);
        assert.equal(events.at(-1).detail.config.title, value);
      }
      assert.equal(events.length, 3, 'one event per change despite repeated host echoes');
      assert.equal(events[0].bubbles, true);
      assert.equal(events[0].composed, true);
      assert.equal(events[0].detail.config.title, 'Edited title', 'later edits must not mutate prior payloads');
      assert.equal(f.editor.shadowRoot.querySelectorAll('img,script').length, 0);
    } finally { f.dom.window.close(); }
  });

  test(`${source}: clearing and retyping the title retains unknown config`, () => {
    const original = Object.freeze({
      type: 'custom:ha-yaml-checker', title: 'Before', show_support: false,
      future_setting: Object.freeze({ enabled: true, names: Object.freeze(['retained']) }),
    });
    const f = fixture(original);
    try {
      const events = [];
      f.editor.addEventListener('config-changed', event => { events.push(plain(event.detail.config)); f.editor.setConfig(event.detail.config); });
      f.emit({ ...f.form.data, title: '' });
      assert.equal(Object.hasOwn(events.at(-1), 'title'), false, 'an empty title is removed (the card shows its default title)');
      f.emit({ ...f.form.data, title: 'Again' });
      assert.deepEqual(events.at(-1), { type: 'custom:ha-yaml-checker', title: 'Again', show_support: false,
        future_setting: { enabled: true, names: ['retained'] } });
      assert.equal(original.title, 'Before');
    } finally { f.dom.window.close(); }
  });

  test(`${source}: external config updates the form without emitting changes or taking focus`, () => {
    const f = fixture();
    try {
      const outside = f.dom.window.document.getElementById('outside');
      outside.focus();
      const events = [];
      f.editor.addEventListener('config-changed', event => events.push(event));
      f.editor.setConfig({ type: 'custom:ha-yaml-checker', title: 'From HA', variant: 'tile', another_unknown: { version: 2 } });
      assert.equal(f.editor.shadowRoot.querySelector('ha-form'), f.form);
      assert.equal(f.form.data.title, 'From HA');
      assert.equal(f.form.data.variant, 'tile');
      assert.equal(events.length, 0, 'programmatic updates must not create echo loops');
      assert.equal(f.dom.window.document.activeElement, outside);
      f.emit({ ...f.form.data, title: 'Next' });
      assert.deepEqual(plain(events[0].detail.config), { type: 'custom:ha-yaml-checker', title: 'Next', variant: 'tile', another_unknown: { version: 2 } },
        'the next edit uses the latest complete config');
    } finally { f.dom.window.close(); }
  });

  test(`${source}: repeated config and reconnects leave one form and one listener`, () => {
    const f = fixture();
    try {
      const events = [];
      f.editor.addEventListener('config-changed', event => events.push(event));
      for (let index = 0; index < 3; index++) {
        f.editor.setConfig({ type: 'custom:ha-yaml-checker', title: `Round ${index}` });
        f.editor.remove();
        f.dom.window.document.body.append(f.editor);
      }
      assert.equal(events.length, 0);
      assert.equal(f.editor.shadowRoot.querySelectorAll('ha-form').length, 1);
      assert.equal(f.editor.shadowRoot.querySelector('ha-form'), f.form);
      f.emit({ ...f.form.data, title: 'Once' });
      assert.equal(events.length, 1);
    } finally { f.dom.window.close(); }
  });
}
