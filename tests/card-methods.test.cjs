'use strict';
// Every method the full card and its editor call on themselves must exist. A
// call to a missing method only fails when its handler runs, so it slips past
// render tests.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

for (const file of ['ha-yaml-checker.js', 'custom_components/ha_yaml_checker/www/ha-yaml-checker.js']) {
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const classBody = (name, end) => {
    const start = source.indexOf(`class ${name} extends HTMLElement`);
    const stop = source.indexOf(end, start);
    assert.ok(start >= 0 && stop > start, `${name} source found`);
    return source.slice(start, stop);
  };
  test(`${file}: the card and its editor only call methods they define`, () => {
    const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: new VirtualConsole() });
    try {
      dom.window.scrollTo = () => {};
      dom.window.eval(source);
      const classes = [
        ['ha-yaml-checker', classBody('HAYamlChecker', "registerCardOnce(window, 'ha-yaml-checker',")],
        ['ha-yaml-checker-editor', classBody('HaYamlCheckerEditor', "registerCardOnce(window, 'ha-yaml-checker-editor',")],
      ];
      for (const [tag, body] of classes) {
        const element = dom.window.document.createElement(tag);
        const called = new Set([...body.matchAll(/\bthis\.([A-Za-z_$][\w$]*)\(/g)].map(match => match[1]));
        assert.ok(called.size > 5, `${tag}: calls found`);
        // Static getters call static helpers through `this` (the class).
        assert.deepEqual([...called].filter(name => typeof element[name] !== 'function' && typeof element.constructor[name] !== 'function'), [], `${tag}: calls to missing methods`);
      }
    } finally { dom.window.close(); }
  });
}
