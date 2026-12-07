'use strict';
// Renders the full card exactly as a dashboard without `variant` would, for
// the golden comparison with the last release. Synthetic data only.
const { JSDOM, VirtualConsole } = require('jsdom');
const installDialogHarness = require('./native-dialog.cjs');

const TABS = ['config-check', 'entity-validator', 'file-scanner', 'paste-validate', 'template-tester', 'common-issues'];
const settle = async () => { for (let index = 0; index < 20; index++) await new Promise(done => setTimeout(done, 0)); };

async function renderLegacy(source, config, { admin = true, language = 'en' } = {}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'dangerously', pretendToBeVisual: true,
    url: 'http://localhost/dashboard-test/stan-urzadzen', virtualConsole: new VirtualConsole() });
  const { window } = dom;
  try {
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
    installDialogHarness(window);
    window.eval(source);
    const card = window.document.createElement('ha-yaml-checker');
    const hass = {
      user: { id: admin ? 'golden-admin' : 'golden-member', is_admin: admin, name: 'Golden' }, language,
      locale: { language, time_format: '24', time_zone: 'server' }, config: { time_zone: 'Europe/Warsaw', components: ['ha_yaml_checker'] },
      themes: { darkMode: false }, connection: { connected: true }, entities: {}, states: {}, services: {},
      callApi: async () => ({}), callWS: async () => [], callService: async () => ({}),
    };
    card.setConfig(config);
    window.document.body.append(card);
    card.hass = hass;
    await settle();
    return { html: card.shadowRoot.innerHTML, grid: JSON.parse(JSON.stringify(card.getGridOptions())), size: card.getCardSize() };
  } finally { window.close(); }
}

// Every tab for an administrator, a household member, the 5.3 compact mode
// and the tolerant fallbacks of the options that existed before 5.4.
const CASES = [
  ...TABS.map(tab => ({ name: `admin-${tab}`, config: { type: 'custom:ha-yaml-checker', title: 'YAML <b>', default_tab: tab } })),
  { name: 'admin-en-default', config: { type: 'custom:ha-yaml-checker' } },
  { name: 'member-en-files', config: { type: 'custom:ha-yaml-checker', default_tab: 'file-scanner' }, options: { admin: false } },
  { name: 'admin-pl-compact', config: { type: 'custom:ha-yaml-checker', compact: true, show_support: false }, options: { language: 'pl' } },
  { name: 'admin-en-invalid-legacy', config: { type: 'custom:ha-yaml-checker', default_tab: 'nope', show_support: 'no', compact: 'x', title: 7 } },
];

async function renderAll(source) {
  const out = {};
  for (const item of CASES) out[item.name] = await renderLegacy(source, item.config, item.options);
  return out;
}

// The stylesheet is the same in every case and is stored once.
function toGolden(renders, from) {
  const styleOf = html => html.slice(0, html.indexOf('</style>') + 8);
  const styles = new Set(Object.values(renders).map(item => styleOf(item.html)));
  if (styles.size !== 1) throw new Error('expected one stylesheet for every case');
  const [style] = styles;
  return { source: from, style, cases: Object.fromEntries(Object.entries(renders).map(([name, item]) =>
    [name, { body: item.html.slice(style.length), grid: item.grid, size: item.size }])) };
}

module.exports = { renderAll, toGolden, CASES };
