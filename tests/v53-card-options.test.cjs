const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {JSDOM} = require('jsdom');
for (const source of ['ha-yaml-checker.js','custom_components/ha_yaml_checker/www/ha-yaml-checker.js']) {
  test(`${source}: options, guide, unknown and contradictory results`, async () => {
    const dom = new JSDOM('', {runScripts:'dangerously',url:'http://localhost/'});
    dom.window.eval(readFileSync(source,'utf8'));
    const card = dom.window.document.createElement('ha-yaml-checker');
    card.setConfig({default_tab:'paste-validate',show_support:false});
    dom.window.document.body.append(card);
    card.hass = {language:'pl',user:{id:'qa',is_admin:true},config:{components:[]},themes:{},connection:{connected:true},callApi:async()=>({result:'valid',errors:'synthetic error',warnings:null})};
    assert.equal(card._activeTab,'paste-validate');
    card.shadowRoot.querySelector('#btn-guide').click();
    assert.match(card.shadowRoot.textContent,/Mieszanie spacji/);
    card.setConfig({compact:true,show_support:false});
    assert.ok(card.shadowRoot.querySelector('#tabs.compact-hidden'));
    assert.ok(card.shadowRoot.querySelector('.ht-tab-picker.compact-hidden'));
    assert.equal(card.shadowRoot.querySelector('.ht-tab-picker').nextElementSibling, card.shadowRoot.querySelector('#tabs'));
    assert.ok(card.shadowRoot.querySelector('#btn-check'));
    await card._runConfigCheck();
    assert.equal(card._checkResult.ok,false);
    assert.doesNotMatch(card.shadowRoot.getElementById('tab-content').textContent,/Wszystko w porządku/);
    card._checkResult={ok:null,errors:[],warnings:[],ts:'12:00'};
    assert.match(card._renderCheckResult(card._checkResult),/nieznany/);
    dom.window.close();
  });
}
