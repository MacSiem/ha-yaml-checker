/* HA Tools split — ha-yaml-checker v5.4.4 — single-tool standalone repo */
(function() {
'use strict';

// BEGIN HA TOOLS UI V3 source-sha256=029c06206e55abad9aa09dfcf65bb13027ec24ce6a0bfacc45a938891b27254e
// HA Tools v3: vendored inside each consumer's own closure, never a window API.
function createUiV3({ language = 'en' } = {}) {
  const pl = String(language).startsWith('pl');
  const states = {
    success: ['Success', 'Sukces', '✓'],
    partial: ['Partial', 'Częściowo', '½'],
    unconfirmed: ['Unconfirmed', 'Niepotwierdzony', '?'],
    error: ['Error', 'Błąd', '✕'],
    not_checked: ['Not checked', 'Nie sprawdzono', '–'],
    no_data: ['No data', 'Brak danych', '∅'],
  };
  const status = (value) => {
    const code = typeof value === 'string' && Object.hasOwn(states, value) ? value : 'not_checked';
    const row = states[code];
    return { code, label: row[pl ? 1 : 0], icon: row[2], countsAsSuccess: code === 'success' };
  };
  const statusHtml = (value) => {
    const result = status(value);
    return `<span class="ht-result-state ht-result-state--${result.code}" data-result-state="${result.code}"><span aria-hidden="true">${result.icon}</span> ${result.label}</span>`;
  };
  const css = `
.ht-result-state { display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border:1px solid currentColor;border-radius:6px;font-size:12px;line-height:1.4;white-space:normal; }
.ht-result-state--success { color:#237b3d;background:rgba(35,123,61,.10); }
.ht-result-state--partial { color:#966400;background:rgba(150,100,0,.10); }
.ht-result-state--unconfirmed { color:#ad5200;background:rgba(173,82,0,.10); }
.ht-result-state--error { color:#c32b2b;background:rgba(195,43,43,.10); }
.ht-result-state--not_checked,.ht-result-state--no_data { color:var(--secondary-text-color,#666);background:transparent; }
.ht-result-state--no_data { border-style:dashed; }
:host(.bento-dark) .ht-result-state--success { color:#81cf99; }
:host(.bento-dark) .ht-result-state--partial { color:#efd080; }
:host(.bento-dark) .ht-result-state--unconfirmed { color:#ffb97b; }
:host(.bento-dark) .ht-result-state--error { color:#ff9999; }
`;
  return { status, statusHtml, css };
}
// END HA TOOLS UI V3

// BEGIN HA TOOLS EXPORT V3 source-sha256=bae4197cb254a7e24affbf90f029833127c5ba09b5b96f876a6fd8112f816a3d
/**
 * W6 export dialog. Pure ES module; vendor this factory INSIDE each consumer's
 * own IIFE (remove only the `export` keyword). Never attach it to window.
 * Construction is inert. open() appends only its own container to root.
 *
 * Required dependency injection:
 * root: Element/ShadowRoot; getLanguage(): 'pl'|'en'; createUiV3: existing W4 factory.
 * getContext(): {role,userId,connectionId,datasetId,revision,connected,canExport,
 *                sourceConfirmed}. Identities/revision are nonempty scalar values;
 * bump revision monotonically for source/filter/selection/identity changes,
 * including a restored source; never reuse an old revision. Never return tokens or data.
 * policy: {id,allowlistedFields:string[],neverInclude:[tokens,users,addresses,raw_config]}.
 * formats: explicit subset of ['json','csv','txt']; defaults must be explicit valid choices.
 * buildPayload({context,draft,policy,signal}): read-only, Promise or sync result:
 * {serialized:string,confirmed:true,sourceConfirmed:true,status:'success'|'partial',
 *  included:string[],excluded:string[],sourceLimit:string}.
 * Included/Excluded/sourceLimit describe the REVIEWED CONSUMER policy and actual
 * source limitations in the current language. The consumer MUST explicitly select
 * allowed fields, exclude tokens/users/addresses/raw configuration under EVERY
 * private opt-in, and sanitize CSV formula cells where applicable. A generic
 * recursive export/redactor of arbitrary raw state/config is NOT a valid consumer.
 * This factory cannot inspect or truthfully sanitize an unknown arbitrary schema.
 * For partial reports the consumer also encodes the partial status, inclusion
 * scope and source limitations IN its allowlisted file schema, not only UI text.
 * performDownload({serialized,blob,filename,format,context,signal}): explicit Save
 * only. Return {outcome:'initiated'|'saved'|'unknown'}; 'saved' requires actual
 * adapter confirmation, never infer disk persistence from an anchor click.
 * Optional clock(): monotonic milliseconds; setTimer(fn,ms), clearTimer(handle).
 *
 * Returned API: open({opener}), cancel(), contextChanged(), destroy(). Every open
 * resets private consent. contextChanged() discards bytes/consent immediately;
 * owner also calls cancel/destroy on disconnect. Save ALWAYS rechecks context.
 * One preview on open, explicit Refresh thereafter; bounded 10s, no automatic
 * retries/downloads/persistence. AbortSignal is advisory; late results are ignored.
 */
function createExportDialog(options) {
  const { root, getContext, getLanguage, createUiV3, buildPayload, performDownload,
    clock = () => globalThis.performance.now(), setTimer = (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimer = id => globalThis.clearTimeout(id), defaultFormat, defaultFilename } = options || {};
  const allowedFormats = ['json', 'csv', 'txt', 'yaml'];
  const excludedCategories = ['tokens', 'users', 'addresses', 'raw_config'];
  const strings = value => Array.isArray(value) && value.length > 0 && value.every(v => typeof v === 'string' && v.trim());
  if (!root?.append || !root.ownerDocument || [getContext, getLanguage, createUiV3, buildPayload, performDownload, clock, setTimer, clearTimer].some(fn => typeof fn !== 'function')) {
    throw new TypeError('root and injected getContext/getLanguage/createUiV3/buildPayload/performDownload/clock/timers are required');
  }
  const suppliedPolicy = options.policy;
  if (!suppliedPolicy || typeof suppliedPolicy.id !== 'string' || !suppliedPolicy.id.trim() || !strings(suppliedPolicy.allowlistedFields) || !strings(suppliedPolicy.neverInclude) || excludedCategories.some(key => !suppliedPolicy.neverInclude.includes(key))) {
    throw new TypeError('Explicit reviewed consumer policy with allowlistedFields and neverInclude is required');
  }
  const policy = Object.freeze({ id: suppliedPolicy.id, allowlistedFields: Object.freeze([...suppliedPolicy.allowlistedFields]), neverInclude: Object.freeze([...suppliedPolicy.neverInclude]) });
  if (!strings(options.formats) || options.formats.some(f => !allowedFormats.includes(f)) || new Set(options.formats).size !== options.formats.length || !options.formats.includes(defaultFormat) || typeof defaultFilename !== 'string') {
    throw new TypeError('Explicit formats/defaultFormat/defaultFilename are required');
  }
  const formats = Object.freeze([...options.formats]);
  const doc = root.ownerDocument;
  const mime = { json: 'application/json;charset=utf-8', csv: 'text/csv;charset=utf-8', txt: 'text/plain;charset=utf-8', yaml: 'application/yaml;charset=utf-8' };
  const copy = {
    en: { title: 'Export', filename: 'Filename', format: 'Format', private: 'Include reviewed private fields (this export only)', included: 'Included in the file', excluded: 'Excluded from the file', source: 'Source and limits', preview: 'Exact file content', save: 'Save', refresh: 'Refresh preview', cancel: 'Cancel', busy: 'Building preview… Save waits for confirmed bytes.', changed: 'Choices changed. Refresh preview before Save.', context: 'Source or access changed. Review the source and refresh preview.', unavailable: 'Source unavailable or unconfirmed. Reconnect or confirm the source, then refresh.', invalidFormat: 'Choose an allowed format: JSON, CSV, TXT or YAML as offered.', invalidName: 'Use a basename of 1–128 characters: no paths, control characters, reserved names or leading/trailing spaces.', extension: 'Filename must end with the selected extension. Edit the filename, then refresh.', timeout: 'Preview exceeded 10 seconds. Check the source and explicitly refresh.', buildError: 'Could not build a confirmed preview. Check the source and refresh.', unconfirmed: 'Bytes or source metadata are unconfirmed. Confirm the source and refresh.', noData: 'No confirmed file content. Select available data and refresh.', saving: 'Handing off the confirmed preview… Wait for the adapter result.', initiated: 'Download initiated. Saving to the filesystem is not confirmed. Refresh only for a new export intent.', saved: 'Save confirmed by the download adapter.', unknown: 'Download result unconfirmed. Check the previous attempt before explicitly refreshing for a new export intent.' },
    pl: { title: 'Eksport', filename: 'Nazwa pliku', format: 'Format', private: 'Dołącz sprawdzone pola prywatne (tylko ten eksport)', included: 'W pliku jest', excluded: 'W pliku nie ma', source: 'Źródło i ograniczenia', preview: 'Dokładna zawartość pliku', save: 'Zapisz', refresh: 'Odśwież podgląd', cancel: 'Anuluj', busy: 'Przygotowywanie podglądu… Zapis wymaga potwierdzonej zawartości.', changed: 'Wybór zmieniony. Odśwież podgląd przed zapisem.', context: 'Źródło lub uprawnienia zmienione. Sprawdź źródło i odśwież podgląd.', unavailable: 'Źródło niedostępne lub niepotwierdzone. Połącz lub potwierdź źródło i odśwież.', invalidFormat: 'Wybierz dostępny format: JSON, CSV, TXT lub YAML z listy.', invalidName: 'Użyj nazwy pliku o długości 1–128 znaków: bez ścieżek, znaków sterujących, nazw zastrzeżonych i skrajnych spacji.', extension: 'Nazwa pliku musi mieć rozszerzenie wybranego formatu. Popraw nazwę i odśwież.', timeout: 'Podgląd przekroczył 10 sekund. Sprawdź źródło i jawnie odśwież.', buildError: 'Nie udało się przygotować potwierdzonego podglądu. Sprawdź źródło i odśwież.', unconfirmed: 'Zawartość lub opis źródła niepotwierdzony. Potwierdź źródło i odśwież.', noData: 'Brak potwierdzonej zawartości pliku. Wybierz dostępne dane i odśwież.', saving: 'Przekazywanie potwierdzonego podglądu… Poczekaj na wynik zapisu.', initiated: 'Pobieranie rozpoczęte. Zapis na dysku nie jest potwierdzony. Odśwież tylko dla nowej próby eksportu.', saved: 'Adapter pobierania potwierdził zapis.', unknown: 'Wynik pobierania niepotwierdzony. Sprawdź poprzednią próbę przed jawnym odświeżeniem dla nowego eksportu.' },
  };
  const css = `
[data-ha-tools-export] { min-width:0;max-width:100%;color:var(--primary-text-color,#1e293b);font:inherit; }
[data-ha-tools-export] * { box-sizing:border-box; }
[data-ha-tools-export] dialog { width:min(520px,calc(100vw - 32px));max-width:none;max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);min-width:0;margin:auto;padding:0;border:1px solid var(--divider-color,#e2e8f0);border-radius:18px;background:var(--card-background-color,#fff);color:inherit;font:inherit;box-shadow:0 24px 64px #0f172a33;overflow:hidden; }
[data-ha-tools-export] dialog[open] { display:flex;flex-direction:column; }
[data-ha-tools-export] dialog::backdrop { background:#0f172a66; }
[data-ha-tools-export] .ht-export-body { min-height:0;overflow:auto;overscroll-behavior:contain;padding:24px; }
[data-ha-tools-export] h2,[data-ha-tools-export] h3,[data-ha-tools-export] p,[data-ha-tools-export] li { overflow-wrap:anywhere;white-space:normal; }
[data-ha-tools-export] h2 { margin:0 0 16px;font-size:1.25em;line-height:1.4; }
[data-ha-tools-export] h3 { margin:16px 0 6px;font-size:1em;line-height:1.5; }
[data-ha-tools-export] p { line-height:1.5; }
[data-ha-tools-export] .ht-export-fields { display:grid;grid-template-columns:minmax(0,1fr);gap:12px; }
[data-ha-tools-export] label { display:flex;flex-direction:column;gap:6px;min-width:0;overflow-wrap:anywhere; }
[data-ha-tools-export] .ht-export-format { margin-top:16px; }
[data-ha-tools-export] .ht-export-private { flex-direction:row;align-items:center;min-height:44px;margin-top:12px; }
[data-ha-tools-export] input:not([type=checkbox]),[data-ha-tools-export] select,[data-ha-tools-export] button { font:inherit;min-width:44px;min-height:44px;max-width:100%; }
[data-ha-tools-export] input:not([type=checkbox]),[data-ha-tools-export] select { width:100%;color:inherit;background:var(--ht-export-field-bg,#f8fafc);border:1px solid var(--divider-color,#cbd5e1);border-radius:8px;padding:8px 12px; }
[data-ha-tools-export] input[type=checkbox] { width:24px;height:24px;flex:none;margin:10px; }
[data-ha-tools-export] [data-export-scope] { padding:12px 14px;border-radius:10px;margin-top:14px; }
[data-ha-tools-export] [data-export-scope] h3 { margin:0 0 6px; }
[data-ha-tools-export] [data-export-scope=included] { background:var(--ht-export-included-bg,#ecfdf3);color:var(--ht-export-included-text,#166534); }
[data-ha-tools-export] [data-export-scope=excluded] { background:var(--ht-export-excluded-bg,#fff1f2);color:var(--ht-export-excluded-text,#9f1239); }
[data-ha-tools-export] ul { padding:0;margin:0;list-style:none; }
[data-ha-tools-export] li { display:flex;gap:6px;line-height:1.5; }
[data-ha-tools-export] li + li { margin-top:4px; }
[data-ha-tools-export] [data-export-scope=included] li::before { content:'✓';flex:none; }
[data-ha-tools-export] [data-export-scope=excluded] li::before { content:'×';flex:none; }
[data-ha-tools-export] button { padding:8px 12px;white-space:normal;overflow-wrap:anywhere;cursor:pointer;border:1px solid transparent;border-radius:8px;color:var(--ht-export-accent,#0369a1);background:transparent; }
[data-ha-tools-export] [data-export=save] { color:var(--ht-export-save-text,#fff);background:var(--ht-export-accent,#0369a1); }
[data-ha-tools-export] :focus-visible { outline:3px solid var(--ht-export-accent,#0369a1);outline-offset:2px; }
[data-ha-tools-export] button:disabled { cursor:default;opacity:.6; }
[data-ha-tools-export] .ht-export-actions { display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;flex:none;padding:12px 24px;border-top:1px solid var(--divider-color,#e2e8f0);background:var(--card-background-color,#fff); }
[data-ha-tools-export] pre { max-width:100%;min-width:0;max-height:260px;overflow:auto;white-space:pre;margin:0;padding:12px;border:1px solid var(--divider-color,#cbd5e1);border-radius:8px;background:var(--ht-export-field-bg,#f8fafc); }
:host(.bento-dark) { --ht-export-field-bg:#0f172a;--ht-export-included-bg:#103827;--ht-export-included-text:#bbf7d0;--ht-export-excluded-bg:#43212a;--ht-export-excluded-text:#fda4af;--ht-export-accent:#7dd3fc;--ht-export-save-text:#0f172a; }
@media (max-width:399px) { [data-ha-tools-export] .ht-export-body { padding:16px; } [data-ha-tools-export] .ht-export-actions { padding:12px 16px;gap:6px; } }
@media (max-width:319px) { [data-ha-tools-export] dialog { width:calc(100vw - 16px); } [data-ha-tools-export] .ht-export-actions button { flex:1 1 auto; } }
`;  let container, nodes, L, ui, opener, alive = false, destroyed = false, serial = 0;
  let pending = null, handoff = null, ready = null, observed = null;
  const listeners = [];
  const on = (target, event, handler, capture = false) => {
    target.addEventListener(event, handler, capture);
    listeners.push(() => target.removeEventListener(event, handler, capture));
  };
  const contextKeys = ['role', 'userId', 'connectionId', 'datasetId', 'revision'];
  function readContext() {
    try {
      const value = getContext();
      if (!value || contextKeys.some(k => !['string', 'number'].includes(typeof value[k]) || String(value[k]).trim() === '' || (typeof value[k] === 'number' && !Number.isFinite(value[k])))) return null;
      return Object.freeze(Object.fromEntries([...contextKeys, 'connected', 'canExport', 'sourceConfirmed'].map(k => [k, value[k]])));
    } catch { return null; }
  }
  const same = (a, b) => !!a && !!b && [...contextKeys, 'connected', 'canExport', 'sourceConfirmed'].every(k => a[k] === b[k]);
  const available = c => !!c && c.connected === true && c.canExport === true && c.sourceConfirmed === true;
  const draft = () => Object.freeze({ filename: nodes.filename.value, format: nodes.format.value, includePrivate: nodes.private.checked });
  const sameDraft = (a, b) => a.filename === b.filename && a.format === b.format && a.includePrivate === b.includePrivate;
  function validation(value) {
    if (!formats.includes(value.format)) return 'invalidFormat';
    const name = value.filename;
    if (!name || [...name].length > 128 || name !== name.trim() || /[\p{Cc}\p{Cf}/\\<>:"|?*]/u.test(name) || /[. ]$/.test(name) || /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(name)) return 'invalidName';
    if (!name.endsWith(`.${value.format}`) || name.length <= value.format.length + 1) return 'extension';
    return null;
  }
  function status(code, message) {
    if (!alive) return;
    const result = ui.status(code); // exact existing W4 labels/icons/codes
    nodes.status.className = `ht-result-state ht-result-state--${result.code}`;
    nodes.status.dataset.resultState = result.code;
    nodes.status.replaceChildren();
    const icon = doc.createElement('span'); icon.setAttribute('aria-hidden', 'true'); icon.textContent = result.icon;
    nodes.status.append(icon, doc.createTextNode(` ${result.label}`));
    nodes.message.textContent = ` ${L[message]}`;
    nodes.save.disabled = !ready || !!pending || !!handoff;
    nodes.refresh.disabled = !!pending || !!handoff;
  }
  function stop(job) {
    if (!job) return;
    if (job.timer !== null) clearTimer(job.timer);
    job.timer = null; job.controller.abort();
  }
  function discard(resetPrivate = false) {
    serial++; stop(pending); pending = null; ready = null;
    if (alive) {
      nodes.preview.textContent = ''; nodes.included.replaceChildren(); nodes.excluded.replaceChildren(); nodes['source-limit'].textContent = '';
      if (resetPrivate) nodes.private.checked = false;
    }
  }
  function contextChanged() {
    if (!alive) return;
    observed = readContext(); discard(true);
    // Once a handoff began we cannot retract a browser download. Ignore its late
    // callback and retain the prohibition on a second write until it settles.
    if (handoff) handoff.controller.abort();
    status(root.isConnected && available(observed) ? 'unconfirmed' : 'no_data', 'context');
  }
  function validContext(original) {
    const current = readContext();
    if (!root.isConnected || !same(original, current) || !available(current)) { contextChanged(); return false; }
    return true;
  }
  function changeDraft() {
    if (!alive) return;
    if (!same(observed, readContext())) { contextChanged(); return; }
    discard();
    const error = validation(draft()); status(error ? 'error' : 'not_checked', error || 'changed');
  }
  function fillList(node, items) {
    node.replaceChildren(...items.map(text => { const li = doc.createElement('li'); li.textContent = text; return li; }));
  }
  async function refresh() {
    if (!alive || pending || handoff) return;
    const current = readContext();
    if (!same(observed, current)) { observed = current; discard(true); }
    const value = draft(), error = validation(value);
    discard();
    if (error) { status('error', error); return; }
    if (!root.isConnected || !available(current)) { status(!root.isConnected || current?.connected === false ? 'no_data' : 'unconfirmed', 'unavailable'); return; }
    observed = current;
    const job = { id: serial, context: current, draft: value, started: clock(), controller: new globalThis.AbortController(), timer: null };
    pending = job; status('not_checked', 'busy');
    const timeout = () => {
      if (!alive || pending !== job) return;
      discard(); status('unconfirmed', 'timeout');
    };
    job.timer = setTimer(timeout, 10000);
    try {
      const payload = await buildPayload(Object.freeze({ context: current, draft: value, policy, signal: job.controller.signal }));
      if (!alive || pending !== job || job.id !== serial) return;
      if (clock() - job.started >= 10000) { timeout(); return; }
      if (!validContext(current)) return;
      clearTimer(job.timer); job.timer = null;
      if (!sameDraft(value, draft())) { changeDraft(); return; }
      const { serialized, confirmed, sourceConfirmed, status: resultState, included, excluded, sourceLimit } = payload || {};
      if (resultState === 'no_data' || serialized === '') { pending = null; status('no_data', 'noData'); return; }
      if (confirmed !== true || sourceConfirmed !== true || !['success', 'partial'].includes(resultState) || typeof serialized !== 'string' || !strings(included) || !strings(excluded) || typeof sourceLimit !== 'string' || !sourceLimit.trim()) {
        pending = null; status('unconfirmed', 'unconfirmed'); return;
      }
      // Freeze the only serialized bytes and build the only Blob NOW; Save never
      // re-runs serialization or builds a second payload from potentially newer data.
      ready = Object.freeze({ serialized, blob: new globalThis.Blob([serialized], { type: mime[value.format] }), context: current, draft: value });
      nodes.preview.textContent = ready.serialized;
      fillList(nodes.included, [...included]); fillList(nodes.excluded, [...excluded]);
      nodes['source-limit'].textContent = sourceLimit;
      pending = null; status(resultState, 'changed'); nodes.message.textContent = '';
    } catch {
      if (!alive || pending !== job || job.id !== serial) return;
      if (clock() - job.started >= 10000) { timeout(); return; }
      if (!validContext(current)) return;
      discard(); status('error', 'buildError');
    }
  }
  async function save() {
    if (!alive || !ready || pending || handoff) return;
    if (!validContext(ready.context)) return;
    const value = draft(), error = validation(value);
    if (error || !sameDraft(value, ready.draft) || nodes.preview.textContent !== ready.serialized) {
      discard(); status(error ? 'error' : 'unconfirmed', error || 'changed'); return;
    }
    const snapshot = ready; ready = null; // consume intent BEFORE invoking adapter
    const job = { id: serial, context: snapshot.context, controller: new globalThis.AbortController() };
    handoff = job; status('unconfirmed', 'saving');
    // choices cannot initiate another preview while the adapter result is unknown
    for (const key of ['filename', 'format', 'private']) nodes[key].disabled = true;
    try {
      const result = await performDownload(Object.freeze({ serialized: snapshot.serialized, blob: snapshot.blob, filename: snapshot.draft.filename, format: snapshot.draft.format, context: snapshot.context, signal: job.controller.signal }));
      if (!alive || handoff !== job || job.id !== serial || !validContext(job.context)) return;
      status(result?.outcome === 'saved' ? 'success' : 'unconfirmed', result?.outcome === 'saved' ? 'saved' : result?.outcome === 'initiated' ? 'initiated' : 'unknown');
    } catch {
      if (alive && handoff === job && job.id === serial && validContext(job.context)) status('unconfirmed', 'unknown');
    } finally {
      if (handoff === job) {
        handoff = null;
        if (alive) {
          for (const key of ['filename', 'format', 'private']) nodes[key].disabled = false;
          nodes.refresh.disabled = false; nodes.save.disabled = true;
          if (job.id !== serial) status('unconfirmed', 'unknown');
        }
      }
    }
  }
  function focusable() {
    return Array.from(nodes.dialog.querySelectorAll('input,select,button,[tabindex="0"]')).filter(el => !el.disabled);
  }
  function keydown(event) {
    if (!alive) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel(); }
    if (event.key === 'Tab') {
      const items = focusable(), first = items[0], last = items.at(-1);
      const active = nodes.dialog.getRootNode().activeElement || root.activeElement || doc.activeElement;
      if (event.shiftKey && (active === first || !nodes.dialog.contains(active))) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (active === last || !nodes.dialog.contains(active))) { event.preventDefault(); first?.focus(); }
    }
  }
  function cancel() {
    if (!alive) return;
    discard(true); if (handoff) handoff.controller.abort();
    alive = false; listeners.splice(0).forEach(off => off());
    if (nodes.dialog.open) nodes.dialog.close();
    container.remove();
    container = null; nodes = null; observed = null;
    // A pending handoff remains latched until settled: reopening never repeats it.
    if (opener?.isConnected && typeof opener.focus === 'function') opener.focus();
    opener = null;
  }
  function open({ opener: target } = {}) {
    if (destroyed) throw new Error('Export dialog destroyed');
    if (alive) return;
    const language = String(getLanguage());
    L = copy[language.startsWith('pl') ? 'pl' : 'en'];
    ui = createUiV3({ language });
    opener = target || root.activeElement || doc.activeElement;
    container = doc.createElement('div'); container.setAttribute('data-ha-tools-export', '');
    // The own shadow boundary contains CSS and local IDs; adjacent W4 status
    // elements retain their existing styling. Consumers can query this open root.
    const shadow = container.attachShadow({ mode: 'open' });
    if (root.host?.classList.contains('bento-dark')) container.classList.add('bento-dark');
    const style = doc.createElement('style'); style.textContent = ':host{display:block;min-width:0;max-width:100%;}' + css + '\n' + ui.css;
    shadow.append(style);
    const shell = doc.createElement('div'); shell.setAttribute('data-ha-tools-export', ''); shadow.append(shell);
    nodes = {};
    const make = (tag, key, parent, text) => { const node = doc.createElement(tag); if (key) { node.dataset.export = key; nodes[key] = node; } if (text) node.textContent = text; parent.append(node); return node; };
    const dialog = make('dialog', 'dialog', shell); dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true');
    const body = make('div', null, dialog); body.className = 'ht-export-body';
    const title = make('h2', 'title', body, L.title);
    // Locally unique IDs, no random or global counters/persistent state.
    const prefix = `ht-export-${String(clock()).replace(/\W/g, '')}`;
    title.id = prefix + '-title'; dialog.setAttribute('aria-labelledby', title.id);
    const fields = make('div', null, body); fields.className = 'ht-export-fields';
    const filenameLabel = make('label', null, fields); make('span', null, filenameLabel, L.filename);
    const filename = make('input', 'filename', filenameLabel); filename.type = 'text'; filename.value = defaultFilename; filename.autocomplete = 'off';
    for (const key of ['included', 'excluded']) {
      const scope = make('section', null, body); scope.dataset.exportScope = key;
      make('h3', null, scope, L[key]); make('ul', key, scope);
    }
    const formatLabel = make('label', null, body); formatLabel.className = 'ht-export-format'; make('span', null, formatLabel, L.format);
    const format = make('select', 'format', formatLabel);
    formats.forEach(value => { const option = make('option', null, format, value.toUpperCase()); option.value = value; }); format.value = defaultFormat;
    const privateLabel = make('label', null, body); privateLabel.className = 'ht-export-private';
    const privateInput = make('input', 'private', privateLabel); privateInput.type = 'checkbox'; privateInput.checked = false; make('span', null, privateLabel, L.private);
    const statusLine = make('p', null, body); statusLine.setAttribute('role', 'status'); statusLine.setAttribute('aria-live', 'polite');
    make('span', 'status', statusLine); make('span', 'message', statusLine);
    make('h3', null, body, L.source); make('p', 'source-limit', body);
    const previewHeading = make('h3', null, body, L.preview); previewHeading.id = prefix + '-preview';
    const preview = make('pre', 'preview', body); preview.tabIndex = 0; preview.setAttribute('aria-labelledby', previewHeading.id);
    const actions = make('div', null, dialog); actions.className = 'ht-export-actions';
    for (const key of ['refresh', 'save', 'cancel']) { const button = make('button', key, actions, L[key]); button.type = 'button'; }
    root.append(container); alive = true; observed = readContext();
    for (const [key, event] of [['filename', 'input'], ['format', 'change'], ['private', 'change']]) on(nodes[key], event, changeDraft);
    on(nodes.refresh, 'click', refresh); on(nodes.save, 'click', save); on(nodes.cancel, 'click', cancel);
    on(dialog, 'keydown', keydown);
    on(dialog, 'cancel', event => { event.preventDefault(); cancel(); });
    on(dialog, 'close', () => { if (alive && nodes?.dialog === dialog) cancel(); });
    try {
      if (typeof dialog.showModal !== 'function') throw new Error('Native export dialog is unavailable');
      dialog.showModal();
    } catch (error) {
      cancel();
      throw error;
    }
    // The consumer supplies exact opener even when its shadow DOM hides activeElement.
    filename.focus();
    if (handoff) {
      for (const key of ['filename', 'format', 'private']) nodes[key].disabled = true;
      preview.focus();
      status('unconfirmed', 'saving');
    } else { status('not_checked', 'changed'); void refresh(); }
  }
  function destroy() { cancel(); destroyed = true; }
  return Object.freeze({ open, cancel, contextChanged, destroy });
}
// END HA TOOLS EXPORT V3

// BEGIN HA YAML REPORTS V1 source-sha256=14db561d14ed7e076b699a6b989a71a8554802a9bc7ae7e12ce229752e6c30a7
// Reviewed YAML Checker report policy. No raw objects, arbitrary strings or recursive redaction.
function csvCell(value) {
  let text = typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
  if (/^[\s\uFEFF]*[=+@-]/u.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
function createYamlReports({now = () => Date.now(), monotonic = () => performance.now()} = {}) {
  const definitions = {
    config: {method:'POST config/core/check_config',source:'ha_native_validator',metrics:['checks','errors','warnings','skipped','notChecked'],
      en:'Native HA validator response only; no YAML, configuration, messages, paths or component names.',
      pl:'Tylko odpowiedź natywnego walidatora HA; bez YAML, konfiguracji, komunikatów, ścieżek i nazw komponentów.'},
    entities: {method:'explicit automation/config and states snapshot',source:'ha_automation_and_state_snapshot',metrics:['checks','entities','automations','scripts','checkedReferences','errors','duplicateIds','problemStates','unnamedEntities','undescribedAutomations','skipped','notChecked'],
      en:'Automation references and state snapshot only; script configuration unsupported; unnamed entities capped at 50. No IDs, aliases, names or configuration.',
      pl:'Tylko odwołania automatyzacji i migawka stanów; konfiguracja skryptów nieobsługiwana; encje bez nazw ograniczone do 50. Bez ID, aliasów, nazw i konfiguracji.'},
    files: {method:'explicit registry/log counts and ha_yaml_checker/scan_files',source:'ha_registry_and_top_level_syntax',metrics:['files','checks','errors','skipped','notChecked','entities','devices','areas','logErrors','logWarnings','components'],
      en:'YAML syntax of the files reached from configuration.yaml through includes (top-level files only with a 5.3 integration); secrets are not read; registry/log counts may be unavailable. fileSlot follows the 1-based file list shown by the checker; locations cover observed diagnostics only, capped at 500. No file paths, log content, HA address or configuration.',
      pl:'Składnia YAML plików osiągalnych z configuration.yaml przez dołączenia (z integracją 5.3 tylko pliki główne); sekrety nie są czytane; liczniki rejestrów/logów mogą być niedostępne. fileSlot to pozycja od 1 na liście plików karty; lokalizacje obejmują tylko zaobserwowane diagnozy, limit 500. Bez ścieżek, treści logów, adresu HA i konfiguracji.'},
    paste: {method:'explicit local heuristics and ha_yaml_checker/check_syntax',source:'local_heuristics_and_optional_ha_syntax',metrics:['checks','lines','errors','warnings','hints','syntaxErrors','skipped','notChecked'],
      en:'Local heuristic counts (errors/warnings/hints, counted as the card shows them) plus optional HA syntax parser (syntaxErrors is the first parser diagnostic); no schema/integration validation or included files. Available line/column numbers cover observed diagnostics only, capped at 500. No pasted YAML or diagnostic messages.',
      pl:'Liczniki lokalnych heurystyk (errors/warnings/hints, liczone tak jak pokazuje karta) i opcjonalny parser składni HA (syntaxErrors to pierwsza diagnoza parsera); bez walidacji schematu/integracji i dołączonych plików. Dostępne numery wiersza/kolumny obejmują tylko zaobserwowane diagnozy, limit 500. Bez wklejonego YAML i komunikatów diagnostycznych.'},
    template: {method:'POST template',source:'ha_template_invocation',metrics:['checks','errors','skipped','notChecked'],
      en:'Template API invocation status only; does not validate configuration or template semantics. No template input, output or error message.',
      pl:'Tylko status wywołania API szablonów; nie waliduje konfiguracji ani znaczenia szablonu. Bez treści, wyniku i komunikatu błędu szablonu.'},
  };
  const count = v => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;
  const length = v => Array.isArray(v) ? v.length : null;
  // Paste rows are counted by what the card shows (error, warning, hint = severity 'info'), not by the list they sit in.
  const pasteSeverity = (row, key) => row?.severity==='error'||row?.severity==='warning' ? row.severity : row?.severity==='info' ? 'hint' : key==='errors' ? 'error' : 'warning';
  const pasteCount = (heuristic, kind) => {
    const lists=[heuristic?.errors,heuristic?.warnings];
    if(!lists.every(Array.isArray))return null;
    return lists.reduce((n,rows,i)=>n+rows.filter(row=>pasteSeverity(row,i?'warnings':'errors')===kind).length,0);
  };
  const messages = v => v === null ? 0 : v === undefined ? null : typeof v === 'string' ? v.split('\n').filter(x=>x.trim()).length : Array.isArray(v) ? v.length : null;
  let epoch=0, ordinal=0;
  const observations = new Map();
  const nullMetrics = scope => Object.fromEntries(definitions[scope].metrics.map(key=>[key,null]));
  function begin(scope) {
    if (!Object.hasOwn(definitions,scope)) throw new TypeError('Unknown reviewed scope');
    const token=Object.freeze({scope,epoch,ordinal:++ordinal,started:monotonic()});
    observations.set(scope,{token,phase:'pending',status:'not_checked',observedAt:null,metrics:nullMetrics(scope),timing:null});
    return token;
  }
  // Numeric locations only; coverage concerns observed diagnostics, never full validity.
  // fileSlot is a 1-based position in the card's top-level file list, never a path/name.
  function projectLocations(scope, result) {
    const positive = value => Number.isSafeInteger(value) && value > 0 ? value : null;
    if (!['files','paste'].includes(scope)) return {locations:null,locationCoverage:'unavailable'};
    let locations=[], expected=0, complete=true;
    const add = (kind, row, fileSlot=null) => {
      expected++;
      const line=positive(row?.line),column=positive(row?.column);
      if(line!==null && locations.length<500) locations.push({kind,fileSlot,line,column});
    };
    if(scope==='files') {
      if(result.error || !Array.isArray(result.files) || !result.files.some(row=>['pass','fail'].includes(row?.status))) return {locations:null,locationCoverage:'unavailable'};
      result.files.forEach((row,index)=>{if(row?.status==='fail')add('syntax',row,index+1);});
    } else {
      const syntax=result.syntax?.status;
      if(syntax==='invalid')add('syntax',result.syntax);
      else if(syntax!=='valid')complete=false;
      for(const key of ['errors','warnings']) {
        const rows=result.heuristic?.[key];
        if(Array.isArray(rows))rows.forEach(row=>add('heuristic_'+pasteSeverity(row,key),row));else complete=false;
      }
    }
    if(expected!==locations.length)complete=false;
    return {locations,locationCoverage:complete?'complete':'partial'};
  }
  function finish(token,result) {
    if (!token || token.epoch!==epoch || observations.get(token.scope)?.token!==token) return false;
    const r=result && typeof result==='object' ? result : {},scope=token.scope,m=nullMetrics(scope);
    let status='unconfirmed';
    if (scope==='config') {
      if (r.ok===true || r.ok===false) {
        status=r.ok ? 'success':'error';m.checks=1;m.errors=messages(r.raw?.errors);m.warnings=messages(r.raw?.warnings);m.skipped=0;m.notChecked=0;
      }
    } else if (scope==='entities' && !r.error && count(r.totalEntities)!==null) {
      m.entities=count(r.totalEntities);m.automations=count(r.totalAutomations);m.scripts=count(r.totalScripts);m.checkedReferences=count(r.checkedCount);
      m.errors=length(r.broken);m.duplicateIds=length(r.dupIds);m.problemStates=length(r.problemStates);m.unnamedEntities=length(r.noFriendlyName);m.undescribedAutomations=length(r.autoNoDesc);
      m.skipped=count(r.unreadableAutomations);m.notChecked=count(r.totalScripts);
      m.checks=m.automations!==null && m.skipped!==null && m.skipped<=m.automations ? m.automations-m.skipped : null;
      status=m.checks===null || m.errors===null || m.duplicateIds===null || m.skipped===null || m.notChecked===null || m.problemStates===null || m.unnamedEntities===null || m.undescribedAutomations===null ? 'unconfirmed'
        : m.errors>0 || m.duplicateIds>0 ? 'error' : m.skipped>0 || m.notChecked>0 || m.problemStates>0 || m.unnamedEntities>0 || m.undescribedAutomations>0 ? 'partial' : 'success';
    } else if (scope==='files' && !r.error && Array.isArray(r.files)) {
      m.files=r.files.length;m.checks=r.files.filter(f=>f?.status==='pass'||f?.status==='fail').length;
      m.errors=r.files.filter(f=>f?.status==='fail').length;m.skipped=r.files.filter(f=>f?.status==='skipped').length;
      m.notChecked=m.files-m.checks-m.skipped;
      if(m.checks===0)m.errors=null;
      if(m.checks===0 && m.notChecked===m.files)m.skipped=null;
      for (const [key,input] of [['entities','entityCount'],['devices','deviceCount'],['areas','areaCount'],['logErrors','logErrors'],['logWarnings','logWarnings'],['components','components']]) m[key]=count(r[input]);
      status=m.errors>0?'error':m.checks===0?'unconfirmed':m.skipped>0||m.notChecked>0||['entities','devices','areas','logErrors','logWarnings','components'].some(k=>m[k]===null)?'partial':'success';
    } else if (scope==='paste') {
      const syntax=r.syntax?.status;
      m.syntaxErrors=syntax==='invalid'?1:syntax==='valid'?0:null;
      m.lines=count(r.heuristic?.lineCount);m.errors=pasteCount(r.heuristic,'error');m.warnings=pasteCount(r.heuristic,'warning');m.hints=pasteCount(r.heuristic,'hint');
      m.checks=['valid','invalid'].includes(syntax)?1:0;m.skipped=syntax==='unsupported'?1:0;m.notChecked=m.checks===0?1:0;
      status=syntax==='invalid'?'error':syntax==='valid'?(m.lines===null||m.errors===null||m.warnings===null?'unconfirmed':m.errors>0||m.warnings>0?'partial':'success'):syntax==='unsupported'?'partial':'unconfirmed';
    } else if (scope==='template' && typeof r.ok==='boolean') {
      // Success means only observed API completion, never template semantic validity.
      status=r.ok?'success':'error';m.checks=1;m.errors=r.ok?0:1;m.skipped=0;m.notChecked=0;
    }
    observations.set(scope,{token,phase:'observed',status,observedAt:new Date(now()).toISOString(),metrics:m,...projectLocations(scope,r),
      timing:{durationMs:Math.max(0,Math.round(monotonic()-token.started)),checkOrdinal:token.ordinal}});
    return true;
  }
  function invalidate(scope) {
    // Deleting one scope removes its token permanently; unrelated completed checks remain useful.
    if(scope) observations.delete(scope);else {epoch++;observations.clear();}
  }
  function cancelPending() {
    epoch++;
    for(const [scope,row] of observations)if(row.phase==='pending')observations.delete(scope);
  }
  const hasObserved = () => Array.from(observations.values()).some(row=>row.phase==='observed');
  function build({format,includePrivate=false,language='en'}={}) {
    if (!['json','csv','txt'].includes(format)) throw new TypeError('Unsupported reviewed format');
    const pl=String(language).startsWith('pl'),lang=pl?'pl':'en';
    const sourceLimit=pl?'Tylko wyniki zaobserwowanych, jawnie uruchomionych kontroli. To częściowy raport, nie potwierdzenie poprawności całej konfiguracji. null oznacza brak pomiaru; brak i oczekiwanie nie są sukcesem.':'Only observed, explicitly started checks. This is a partial report, not confirmation that the full configuration is valid. null means no measurement; missing and pending are not success.';
    const checks=Object.entries(definitions).map(([scope,d])=>{
      const row=observations.get(scope),data={scope,method:d.method,source:d.source,timeSource:'frontend_observed_utc',phase:row?.phase||'missing',observedAt:row?.observedAt||null,status:row?.status||'not_checked',metrics:row?{...row.metrics}:nullMetrics(scope),limitations:d[lang],locations:row?.locations??null,locationCoverage:row?.locationCoverage||'unavailable'};
      if(includePrivate && row?.timing)data.timing={durationMs:row.timing.durationMs,checkOrdinal:row.timing.checkOrdinal};
      return data;
    });
    const report={schema:'ha-yaml-report-v1',status:'partial',sourceLimit,checks};
    let serialized;
    if(format==='json')serialized=JSON.stringify(report,null,2)+'\n';
    else {
      // Fixed schema: no caller-supplied keys, names or object coercion.
      const rows=[['schema','status','sourceLimit','scope','method','source','timeSource','phase','observedAt','resultState','metric','value','limitations','durationMs','checkOrdinal','locationKind','fileSlot','line','column','locationCoverage']];
      for(const row of checks) {
        const prefix=[report.schema,report.status,sourceLimit,row.scope,row.method,row.source,row.timeSource,row.phase,row.observedAt,row.status];
        for(const [metric,value]of Object.entries(row.metrics))rows.push([...prefix,metric,value===null?'null':value,row.limitations,row.timing?.durationMs??'',row.timing?.checkOrdinal??'','','','','',row.locationCoverage]);
        for(const location of row.locations||[])rows.push([...prefix,'location','observed',row.limitations,row.timing?.durationMs??'',row.timing?.checkOrdinal??'',location.kind,location.fileSlot??'',location.line,location.column??'null',row.locationCoverage]);
      }
      serialized=format==='csv'?rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n'
        :rows.map(row=>row.map(v=>v===null?'null':String(v)).join('\t')).join('\n')+'\n';
    }
    const included=[pl?'Metoda, źródło, czas UTC obserwacji, zakres, status W4, sprawdzone liczniki i dostępne numery lokalizacji diagnostycznych (maksymalnie 500 na zakres).':'Method, source, observed UTC time, scope, W4 status, reviewed counts and available numeric diagnostic locations (maximum 500 per scope).'];
    included.push(includePrivate?(pl?'Opcjonalnie: zmierzony czas trwania i lokalny numer jawnej kontroli.':'Optional: measured duration and local explicit-check ordinal.'):(pl?'Dodatkowe metadane czasu i kolejności wyłączone.':'Additional timing and sequence metadata off.'));
    const excluded=[pl?'YAML, treść/wynik szablonu, surowe błędy, konfiguracja, tokeny, użytkownicy, adresy, identyfikatory, nazwy i ścieżki.':'YAML, template input/output, raw errors, configuration, tokens, users, addresses, identifiers, names and paths.'];
    return {serialized,confirmed:hasObserved(),sourceConfirmed:hasObserved(),status:'partial',included,excluded,sourceLimit};
  }
  return Object.freeze({begin,finish,invalidate,cancelPending,hasObserved,build});
}
// END HA YAML REPORTS V1

// Provenance: ha-tools-shared shared/ha-tools-card-layout.js 1.0.4 SHA256 d20f816edec8c73720bcc5c4726f1997be417d1387d1d00f165248f4156010bd
// HA_CARD_LAYOUT_START
// HA Tools card layout DB1 1.0.4 (ha-tools-shared shared/ha-tools-card-layout.js):
// variants, sections grid, appearance, tap/hold/double actions, small-card
// summary rendering, full-card dialog, ha-form editor schema and guarded
// registration. Vendored inside each consumer's closure, never a window API.
//
// Contract for consumers (one card):
//   const L = createCardLayoutV1();
//   setConfig(raw)      { this._raw = raw; this._layout = L.normalizeCardLayoutConfig(raw, SPEC); }
//   getGridOptions()    { return L.cardGridOptions(this._layout, SPEC); }
//   getCardSize()       { return L.cardSize(this._layout, SPEC); }
//   render small        root.innerHTML = `<style>${L.layoutCss}</style>` +
//                         L.renderSummary(this._layout, SPEC.summary(hass, this._layout), esc);
//                       L.bindCardActions(root.querySelector('[data-hat-open]'), {
//                         tap: () => L.fireTapAction(this, L.tapAction(this._layout), {tagName, config: L.fullConfigFor(this._raw), hass}),
//                         hold: ..., doubleTap: ... });
//   full card         reads showTitle(config): false inside the full-card dialog, where
//                       only the card's own title text is hidden (actions, status stay).
//   `variant` absent (normalized.variant === null) means the tool's own legacy
//   rendering and SPEC.fullGrid: existing YAML must render exactly as before.
//   Persist the raw config; the normalized object is runtime-only.
//
// State colours (1.0.4, one rule for the portfolio): ok and idle colour only
// the icon. warn and error also tint the card background with the theme's
// --warning-color / --error-color at STATE_TINT % over the card background
// (a translucent layer, so `flat` tints whatever is behind it the same way);
// text on a tinted card keeps >= 4.5:1 in HA's light and dark themes.
// accent: theme opts out (theme colour instead of state colour). Themes and
// card-mod override the layer with --ha-tools-warn-tint / --ha-tools-error-tint.
// Tools must not add their own state background on top of it.
// Compact (1.0.4): its height does not depend on width or the user's role.
// Every line is one line with an ellipsis and its full text in `title`;
// action buttons never wrap; when quick actions are configured but none is
// offered to this user (e.g. administrator-only actions for a household
// member) the empty action row keeps its height. The one exception is a
// notice (summary.notice, e.g. a missing entity): it wraps below the lines,
// because a warning cut by an ellipsis hides what to do.
// Missing entities (1.0.4): entityRefs / missingEntities / missingEntityNotice
// name an entity of the card's own YAML that no longer exists, with the
// editor's label of its field (never the raw key such as `tap_entity`).
function createCardLayoutV1() {
  // Not named VERSION: frontend publish checks take a plugin's own version from
  // a version constant of that name in the asset, and this module is vendored into plugins.
  const LAYOUT_VERSION = '1.0.4';
  const VARIANTS = ['button', 'tile', 'compact', 'full'];
  const TAP_KINDS = ['full', 'more-info', 'navigate'];
  const GESTURE_KINDS = ['none', 'full', 'more-info', 'navigate'];
  const APPEARANCES = ['card', 'flat', 'pill'];
  const ACCENTS = ['state', 'theme'];
  const STATES = ['ok', 'warn', 'error', 'idle'];
  const BOOLEANS = ['show_header', 'show_help', 'show_support', 'show_icon', 'show_name', 'show_state'];
  const MAX_QUICK_ACTIONS = 3;
  const BASE_DEFAULTS = {show_header:true, show_help:true, show_support:true, show_icon:true, show_name:true,
    show_state:true, appearance:'card', accent:'state', tap_target:'full', hold_action:'none', double_tap_action:'none'};
  const GRID = {
    button: {columns:6, rows:1, min_columns:3, min_rows:1, max_rows:1},
    tile: {columns:6, rows:1, min_columns:3, min_rows:1, max_rows:2},
    compact: {columns:12, rows:'auto', min_rows:2, min_columns:6},
  };
  const DEFAULT_FULL_GRID = {columns:12, min_rows:3, min_columns:6};
  // Shared by layoutCss and estimateRows: every text line is nowrap+ellipsis
  // and actions never wrap, so heights do not depend on the card width.
  const METRICS = {row:56, gap:8, pad:8, icon:36, line:20, small:16, action:36, lineGap:4};
  // Button and tile wider than 140 px follow Bubble Card's button (measured on
  // a live dashboard): 42 px icon circle, 24 px glyph, 10 px to the text, 13/18
  // name, 12/18 state at 70 % opacity, 16 px after the text.
  const BUTTON = {icon:42, glyph:24, textGap:10, name:13, state:12, line:18, end:16, stateOpacity:0.7};
  // Background tint of warn and error cards, in % of the state colour.
  const STATE_TINT = 16;
  const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;
  const ICON = /^[a-z0-9-]+:[a-z0-9-]+$/;
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const copy = value => Array.isArray(value) ? value.map(copy) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v)])) : value;
  const label = (value, language) => {
    if (value && typeof value === 'object') return String(String(language).startsWith('pl') ? value.pl ?? value.en ?? '' : value.en ?? value.pl ?? '');
    return value == null ? '' : String(value);
  };
  const validPath = value => typeof value === 'string' && value.length <= 512 && /^\/(?!\/)[^\s\\\u0000-\u001f\u007f]*$/.test(value);

  // ---- spec ---------------------------------------------------------------
  function checkSpec(spec = {}) {
    if (!spec || typeof spec !== 'object') throw new TypeError('card layout spec must be an object');
    const tabs = spec.tabs || [];
    if (!Array.isArray(tabs) || new Set(tabs).size !== tabs.length || tabs.some(id => typeof id !== 'string' || !id)) throw new TypeError('spec.tabs must be unique tab ids');
    if (spec.defaultTab !== undefined && !tabs.includes(spec.defaultTab)) throw new TypeError('spec.defaultTab must be one of spec.tabs');
    const variants = spec.variants || VARIANTS;
    if (!Array.isArray(variants) || !variants.length || variants.some(v => !VARIANTS.includes(v))) throw new TypeError('spec.variants must be a subset of ' + VARIANTS.join(', '));
    const quick = spec.quickActions || [];
    if (!Array.isArray(quick) || new Set(quick.map(a => a?.id)).size !== quick.length || quick.some(a => typeof a?.id !== 'string' || !a.id)) throw new TypeError('spec.quickActions must have unique ids');
    for (const [key, scope] of Object.entries(spec.scope || {})) {
      if (!['entity', 'area', 'select', 'text'].includes(scope?.selector)) throw new TypeError(`spec.scope.${key}.selector must be entity / area / select / text`);
      if (scope.selector === 'select' && !Array.isArray(scope.options)) throw new TypeError(`spec.scope.${key}.options must be a list`);
    }
    return {tabs, variants, quick, defaults:{...BASE_DEFAULTS, ...(spec.defaults || {})}, lenient:new Set(spec.lenientKeys || [])};
  }
  const defaultQuickActions = s => s.quick.filter(a => a.default === true).map(a => a.id).slice(0, MAX_QUICK_ACTIONS);
  const defaultTabFor = (spec, visible) => spec.defaultTab !== undefined && visible.includes(spec.defaultTab) ? spec.defaultTab : visible[0];

  // ---- normalization ------------------------------------------------------
  // Throws only for keys this module introduces. Keys listed in
  // spec.lenientKeys existed in the tool before DB1: an invalid value falls
  // back to the default exactly as the tool tolerated it. `title` never throws.
  function normalizeCardLayoutConfig(config, spec = {}) {
    if (config === undefined) config = {};
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Invalid configuration: expected an object');
    const s = checkSpec(spec);
    const out = {...config};
    const fail = (key, message) => { if (!s.lenient.has(key)) throw new Error(`${key}: ${message}`); return undefined; };
    const given = key => own(config, key) && config[key] !== undefined;

    // Variant. compact:true is the legacy flag; spec.legacyCompact keeps the
    // tool's old compact rendering (variant stays null, config.compact passes through).
    let variant = null;
    if (given('variant')) {
      variant = s.variants.includes(config.variant) ? config.variant : fail('variant', `expected one of ${s.variants.join(' / ')}`) ?? null;
    } else if (config.compact === true && !spec.legacyCompact && s.variants.includes('compact')) variant = 'compact';
    out.variant = variant;

    for (const key of BOOLEANS) out[key] = given(key) ? (typeof config[key] === 'boolean' ? config[key] : fail(key, 'expected true or false') ?? s.defaults[key]) : s.defaults[key];
    out.appearance = given('appearance') ? (APPEARANCES.includes(config.appearance) ? config.appearance : fail('appearance', 'expected card / flat / pill') ?? s.defaults.appearance) : s.defaults.appearance;
    out.accent = given('accent') ? (ACCENTS.includes(config.accent) ? config.accent : fail('accent', 'expected state / theme') ?? s.defaults.accent) : s.defaults.accent;
    if (given('icon') && !(typeof config.icon === 'string' && ICON.test(config.icon))) { fail('icon', 'expected an icon such as mdi:shield'); delete out.icon; }
    if (given('name') && typeof config.name !== 'string') { fail('name', 'expected text'); delete out.name; }
    if (given('title') && typeof config.title !== 'string' && typeof config.title !== 'number') delete out.title;

    // Entity and path used by tap/hold/double. spec.entityKey names a legacy
    // key (EO: `entity`) read when tap_entity is absent.
    const entity = given('tap_entity') ? config.tap_entity : spec.entityKey && given(spec.entityKey) ? config[spec.entityKey] : undefined;
    out.tap_entity = null;
    if (entity !== undefined) {
      if (typeof entity === 'string' && ENTITY_ID.test(entity)) out.tap_entity = entity;
      else if (given('tap_entity')) fail('tap_entity', 'expected an entity id such as sensor.example');
    }
    out.navigation_path = null;
    if (given('navigation_path')) {
      if (validPath(config.navigation_path)) out.navigation_path = config.navigation_path;
      else fail('navigation_path', 'expected a Home Assistant path starting with a single /');
    }
    const gesture = (key, kinds) => {
      if (!given(key)) return s.defaults[key];
      let value = config[key];
      if (typeof value === 'string' && value.startsWith('/') && kinds === TAP_KINDS) {
        // DH/Baby shipped `tap_target: /panel` before DB1.
        return validPath(value) ? {action:'navigate', navigation_path:value} : fail(key, 'path must start with a single /') ?? s.defaults[key];
      }
      if (typeof value === 'string' && spec.tapAliases && own(spec.tapAliases, value)) value = spec.tapAliases[value];
      if (typeof value === 'string') return kinds.includes(value) ? value : fail(key, `expected one of ${kinds.join(' / ')}`) ?? s.defaults[key];
      if (value && typeof value === 'object' && !Array.isArray(value) && kinds.includes(value.action)) {
        if (value.entity !== undefined && !(typeof value.entity === 'string' && ENTITY_ID.test(value.entity))) return fail(key, 'entity must be an entity id') ?? s.defaults[key];
        if (value.navigation_path !== undefined && !validPath(value.navigation_path)) return fail(key, 'navigation_path must start with a single /') ?? s.defaults[key];
        return {...value};
      }
      return fail(key, `expected one of ${kinds.join(' / ')}`) ?? s.defaults[key];
    };
    out.tap_target = gesture('tap_target', TAP_KINDS);
    out.hold_action = gesture('hold_action', GESTURE_KINDS);
    out.double_tap_action = gesture('double_tap_action', GESTURE_KINDS);
    for (const key of ['tap_target', 'hold_action', 'double_tap_action']) {
      const kind = typeof out[key] === 'string' ? out[key] : out[key].action;
      if (kind === 'more-info' && !(out[key].entity || out.tap_entity)) fail(key, 'more-info needs tap_entity');
      if (kind === 'navigate' && !(out[key].navigation_path || out.navigation_path)) fail(key, 'navigate needs navigation_path');
    }

    // Tabs exist only for tools that declare them; otherwise the keys pass through.
    if (s.tabs.length) {
      let visible = s.tabs;
      if (given('tabs')) {
        const tabs = config.tabs;
        if (Array.isArray(tabs) && tabs.length && new Set(tabs).size === tabs.length && tabs.every(id => s.tabs.includes(id))) visible = [...tabs];
        else fail('tabs', `expected a non-empty list of unique tabs from ${s.tabs.join(', ')}`);
      }
      out.tabs = visible;
      out.default_tab = defaultTabFor(spec, visible);
      if (given('default_tab')) {
        if (visible.includes(config.default_tab)) out.default_tab = config.default_tab;
        else fail('default_tab', `must be one of the visible tabs (${visible.join(', ')})`);
      }
    }

    if (s.quick.length) {
      out.quick_actions = defaultQuickActions(s);
      if (given('quick_actions')) {
        const ids = config.quick_actions, known = s.quick.map(a => a.id);
        if (Array.isArray(ids) && ids.length <= MAX_QUICK_ACTIONS && new Set(ids).size === ids.length && ids.every(id => known.includes(id))) out.quick_actions = [...ids];
        else fail('quick_actions', `expected up to ${MAX_QUICK_ACTIONS} unique actions from ${known.join(', ')}`);
      }
    }

    for (const [key, scope] of Object.entries(spec.scope || {})) {
      if (!given(key)) continue;
      const value = config[key], list = Array.isArray(value) ? value : [value];
      const ok = (scope.multiple ? Array.isArray(value) : !Array.isArray(value)) && list.every(item =>
        scope.selector === 'entity' ? typeof item === 'string' && ENTITY_ID.test(item) && (!scope.domain || item.startsWith(scope.domain + '.'))
          : scope.selector === 'select' ? scope.options.some(option => (option?.value ?? option) === item)
            : typeof item === 'string' && item.length > 0);
      // A lenient (pre-DB1) scope key keeps the tool's own handling of its value.
      if (!ok) fail(key, `invalid ${scope.selector}${scope.multiple ? ' list' : ''}`);
    }
    return out;
  }

  // ---- grid ---------------------------------------------------------------
  function cardGridOptions(normalized, spec = {}, state = {}) {
    const variant = normalized?.variant ?? null;
    if (state.expanded !== true && GRID[variant]) return {...GRID[variant]};
    if (variant === null && normalized?.compact === true && spec.legacyCompact?.grid) return {...spec.legacyCompact.grid};
    return {...(spec.fullGrid || DEFAULT_FULL_GRID)};
  }
  function cardSize(normalized, spec = {}, state = {}) {
    const variant = normalized?.variant ?? null;
    if (state.expanded !== true && (variant === 'button' || variant === 'tile')) return 1;
    if (state.expanded !== true && variant === 'compact') return spec.compactCardSize ?? 3;
    if (variant === null && normalized?.compact === true && spec.legacyCompact?.cardSize) return spec.legacyCompact.cardSize;
    return spec.fullCardSize ?? 6;
  }
  // Rows the small variant needs in a sections grid (56 px rows, 8 px gaps).
  function estimateRows(variant, shape = {}) {
    const m = METRICS;
    let height;
    if (variant === 'button' || variant === 'tile') height = m.row;
    else if (variant === 'compact') {
      height = m.pad * 2 + m.icon;
      if (shape.secondary) height += m.lineGap + m.line;
      if (Math.min(shape.actions || 0, MAX_QUICK_ACTIONS) > 0) height += m.lineGap + m.action;
    } else return null;
    return Math.max(1, Math.ceil((height + m.gap) / (m.row + m.gap)));
  }

  // ---- actions ------------------------------------------------------------
  // Descriptor: {kind:'open-full'|'more-info'|'navigate'|'none', entityId?, path?}
  function tapAction(normalized, which = 'tap') {
    const key = which === 'hold' ? 'hold_action' : which === 'double_tap' ? 'double_tap_action' : 'tap_target';
    const value = normalized?.[key] ?? (key === 'tap_target' ? 'full' : 'none');
    const kind = typeof value === 'string' ? value : value?.action;
    if (kind === 'more-info') {
      const entityId = value?.entity || normalized.tap_entity;
      return entityId ? {kind:'more-info', entityId} : {kind:'none'};
    }
    if (kind === 'navigate') {
      const path = value?.navigation_path || normalized.navigation_path;
      return validPath(path) ? {kind:'navigate', path} : {kind:'none'};
    }
    if (kind === 'full') return {kind:'open-full'};
    return {kind:'none'};
  }
  // Dispatches HA's own frontend events; never calls services. Returns true
  // when handled. 'open-full' needs fullCard = {tagName, config, hass?, title?, language?};
  // the dialog title is the small card's name, title or tool name (displayNameFor).
  function fireTapAction(host, descriptor, fullCard) {
    const win = host?.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (!win || !descriptor) return false;
    const Custom = win.CustomEvent || (typeof CustomEvent !== 'undefined' ? CustomEvent : null);
    if (descriptor.kind === 'more-info' && typeof descriptor.entityId === 'string' && ENTITY_ID.test(descriptor.entityId)) {
      host.dispatchEvent(new Custom('hass-more-info', {detail:{entityId:descriptor.entityId}, bubbles:true, composed:true}));
      return true;
    }
    if (descriptor.kind === 'navigate' && validPath(descriptor.path)) {
      win.history.pushState(null, '', descriptor.path);
      win.dispatchEvent(new Custom('location-changed', {detail:{replace:false}}));
      return true;
    }
    if (descriptor.kind === 'open-full' && fullCard?.tagName) return !!openFullCardDialog(host, fullCard.tagName, fullCard.config, fullCard);
    return false;
  }
  // Pointer, click and keyboard (Enter/Space) on the [data-hat-open] element.
  // Without a doubleTap handler a tap fires immediately.
  function bindCardActions(element, handlers = {}, options = {}) {
    const holdMs = options.holdMs ?? 500, doubleMs = options.doubleMs ?? 250;
    let holdTimer = null, tapTimer = null, held = false;
    const clearHold = () => { if (holdTimer !== null) clearTimeout(holdTimer); holdTimer = null; };
    const tap = () => {
      if (!handlers.doubleTap) { handlers.tap?.(); return; }
      if (tapTimer !== null) { clearTimeout(tapTimer); tapTimer = null; handlers.doubleTap(); return; }
      tapTimer = setTimeout(() => { tapTimer = null; handlers.tap?.(); }, doubleMs);
    };
    const down = event => {
      if (!handlers.hold || (event.button !== undefined && event.button !== 0)) return;
      held = false; clearHold();
      holdTimer = setTimeout(() => { holdTimer = null; held = true; handlers.hold(); }, holdMs);
    };
    const click = event => { clearHold(); if (held) { held = false; event.preventDefault?.(); return; } tap(); };
    const key = event => {
      if (event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault?.(); handlers.tap?.();
    };
    const menu = event => { if (handlers.hold) event.preventDefault?.(); };
    const listeners = [['pointerdown', down], ['pointerup', clearHold], ['pointercancel', clearHold], ['pointerleave', clearHold], ['click', click], ['keydown', key], ['contextmenu', menu]];
    for (const [type, fn] of listeners) element.addEventListener(type, fn);
    return () => { clearHold(); if (tapTimer !== null) clearTimeout(tapTimer); tapTimer = null; for (const [type, fn] of listeners) element.removeEventListener(type, fn); };
  }
  // The config given to the full card inside the dialog: same tool settings,
  // full layout, no small-card keys (prevents a dialog opening a dialog).
  // The dialog header already shows the title, so show_title: false asks the
  // card to hide only its own title text; its header actions and status stay.
  // show_header is never set here: an explicit value in the YAML passes through.
  // A card that ignores show_title shows the title twice, which is harmless.
  function fullConfigFor(config = {}) {
    const out = copy(config);
    for (const key of ['compact', 'tap_target', 'tap_entity', 'navigation_path', 'hold_action', 'double_tap_action', 'appearance', 'accent', 'show_icon', 'show_name', 'show_state', 'icon', 'name', 'quick_actions']) delete out[key];
    out.variant = 'full';
    out.show_title = config?.show_title === true;
    return out;
  }
  // Whether a card shows its own title text (false only for show_title: false).
  const showTitle = config => config?.show_title !== false;
  // The full-card dialog title of a small card: its `name`, then its `title`,
  // then the tool's name, as renderSummary writes it on the [data-hat-open]
  // element; '' when absent.
  function displayNameFor(host) {
    const el = host?.shadowRoot?.querySelector?.('[data-hat-open][data-hat-name]');
    return el ? el.getAttribute('data-hat-name') || '' : '';
  }

  // ---- full card dialog ---------------------------------------------------
  const DIALOG_TAG = 'ha-tools-full-card-dialog-v1';
  // Behaviour revision of the dialog element. A window defines the element
  // once; when an older bundle defined it first, this copy uses its own tag
  // (DIALOG_TAG-r<revision>) instead of the older behaviour.
  const DIALOG_REVISION = 2;
  const DIALOG_CSS = `:host{position:fixed;inset:0;z-index:8;pointer-events:none}
dialog{pointer-events:auto;box-sizing:border-box;inline-size:min(calc(100vw - 32px),960px);max-inline-size:none;max-block-size:calc(100dvh - 32px);padding:0;border:var(--ha-card-border-width,1px) solid var(--ha-card-border-color,var(--divider-color,#e0e0e0));border-radius:var(--ha-dialog-border-radius,var(--ha-card-border-radius,12px));background:var(--ha-dialog-surface-background,var(--card-background-color,#fff));color:var(--primary-text-color,#212121);overflow:hidden;display:flex;flex-direction:column}
dialog:not([open]){display:none}
dialog::backdrop{background:var(--ha-dialog-scrim-color,var(--dialog-backdrop-color,rgba(0,0,0,.32)))}
header{display:flex;align-items:center;gap:8px;padding:8px 8px 8px 16px;border-block-end:1px solid var(--divider-color,#e0e0e0)}
h2{flex:1;min-inline-size:0;margin:0;font-size:18px;line-height:24px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
button{display:grid;place-items:center;inline-size:44px;block-size:44px;padding:0;border:0;border-radius:50%;background:transparent;color:inherit;font:inherit;cursor:pointer}
button:focus-visible{outline:2px solid var(--primary-color,#03a9f4);outline-offset:2px}
.body{overflow:auto;overscroll-behavior:contain;padding:8px;min-block-size:0}
[data-hat-guard]{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;opacity:0}
@media (max-width:599px){dialog{inline-size:100vw;block-size:100dvh;max-block-size:100dvh;margin:0;border:0;border-radius:0}}`;
  // Sequential focus order of a subtree, across open shadow roots and slots
  // (flat tree order). Hidden, disabled and inert elements are skipped.
  function tabbableElements(root) {
    const out = [];
    const visible = el => typeof el.checkVisibility === 'function' ? el.checkVisibility({visibilityProperty:true, checkVisibilityCSS:true}) : el.getClientRects?.().length > 0;
    const tabbable = el => el.tabIndex >= 0 && el.disabled !== true && !el.matches?.(':disabled') && !el.inert && !el.hasAttribute?.('data-hat-guard') && visible(el);
    const children = node => {
      if (node.shadowRoot) return [...node.shadowRoot.children];
      if (node.localName === 'slot' && typeof node.assignedElements === 'function') {
        const assigned = node.assignedElements({flatten:true});
        if (assigned.length) return assigned;
      }
      return [...(node.children || [])];
    };
    const visit = node => { for (const el of children(node)) { if (el.inert) continue; if (tabbable(el)) out.push(el); visit(el); } };
    visit(root);
    return out;
  }
  // Where Tab / Shift+Tab must move focus so it never leaves the modal dialog;
  // null lets the browser move it. `inside` = focus is in the dialog,
  // `active` = the deepest focused element, `list` = tabbableElements(dialog).
  function tabTrapTarget({shift = false, inside = true, active = null, list = []} = {}) {
    if (!list.length) return null;
    const first = list[0], last = list[list.length - 1];
    if (!inside) return shift ? last : first;
    if (!shift && active === last) return first;
    if (shift && active === first) return last;
    return null;
  }
  // Where focus goes when the dialog closes: the opener while it is still in
  // the page; after the small card re-rendered (opener replaced), the
  // [data-hat-open] element of the same card, then the card itself.
  function returnTarget(opener, host) {
    if (opener?.isConnected) return opener;
    if (!host?.isConnected) return null;
    const open = host.shadowRoot?.querySelector?.('[data-hat-open]');
    return open?.isConnected ? open : host;
  }
  // Focused elements from the document down through open shadow roots.
  function activeChain(doc) {
    const chain = [];
    for (let a = doc.activeElement; a; a = a.shadowRoot?.activeElement) chain.push(a);
    return chain;
  }
  // True when `el` sits inside an open modal <dialog> other than `own`.
  function inOtherModal(el, own) {
    for (let n = el; n; n = n.parentNode || n.host) if (n !== own && n.localName === 'dialog' && n.matches?.(':modal')) return true;
    return false;
  }
  // Defined once per window, whichever bundle loads first.
  function defineFullCardDialog(win) {
    const existing = win.customElements.get(DIALOG_TAG);
    if (existing && (existing.haToolsRevision || 0) >= DIALOG_REVISION) return DIALOG_TAG;
    const tag = existing ? `${DIALOG_TAG}-r${DIALOG_REVISION}` : DIALOG_TAG;
    if (win.customElements.get(tag)) return tag;
    win.customElements.define(tag, class extends win.HTMLElement {
      static get haToolsRevision() { return DIALOG_REVISION; }
      open({tagName, config, hass, title, language, opener, host}) {
        const doc = this.ownerDocument, view = doc.defaultView, pl = String(language || '').startsWith('pl');
        const root = this.shadowRoot || this.attachShadow({mode:'open'});
        root.innerHTML = `<style>${DIALOG_CSS}</style><dialog aria-labelledby="t" aria-modal="true"><header><h2 id="t"></h2><button type="button" data-close autofocus><ha-icon icon="mdi:close" aria-hidden="true"></ha-icon></button></header><div class="body"></div><span data-hat-guard tabindex="0" aria-hidden="true"></span></dialog>`;
        root.querySelector('h2').textContent = title ? String(title) : '';
        const close = root.querySelector('[data-close]');
        close.setAttribute('aria-label', pl ? 'Zamknij' : 'Close');
        const card = doc.createElement(tagName);
        card.setConfig(copy(config || {}));
        if (hass) card.hass = hass;
        root.querySelector('.body').append(card);
        this._card = card; this._opener = opener || null; this._host = host || null;
        this._id = Math.random().toString(36).slice(2);
        this._popstate = () => { if (view.history.state?.haToolsFullCard !== this._id) this.close(true); };
        const dialog = root.querySelector('dialog');
        dialog.addEventListener('cancel', event => { event.preventDefault(); this.close(); });
        close.addEventListener('click', () => this.close());
        // Focus trap: Tab after the last control and Shift+Tab before the close
        // button wrap around, so focus never reaches the page or browser chrome.
        // A dialog Home Assistant opens on top (more-info from a row in the
        // full card) keeps its own focus; ours resumes when it closes.
        this._keydown = event => {
          if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
          const chain = activeChain(doc), active = chain[chain.length - 1] || null, inside = chain.includes(this);
          if (!inside && inOtherModal(active, dialog)) return;
          const target = tabTrapTarget({shift:event.shiftKey, inside, active, list:tabbableElements(dialog)});
          if (target) { event.preventDefault(); target.focus(); }
        };
        this._lastFocus = null;
        dialog.addEventListener('focusin', event => { this._lastFocus = event.composedPath()[0] || null; });
        this._dialogClosed = () => setTimeout(() => {
          if (!this._id) return;
          const chain = activeChain(doc), active = chain[chain.length - 1] || null;
          if (chain.includes(this) || inOtherModal(active, dialog)) return;
          (this._lastFocus?.isConnected ? this._lastFocus : close).focus({preventScroll:true});
        }, 0);
        // Navigation from inside the full card leaves the dialog behind.
        this._href = view.location.href;
        this._location = () => { if (view.location.href !== this._href) this.close(true); };
        root.querySelector('[data-hat-guard]').addEventListener('focus', () => close.focus());
        doc.addEventListener('keydown', this._keydown, true);
        view.history.pushState({...(view.history.state || {}), haToolsFullCard:this._id}, '', view.location.href);
        view.addEventListener('popstate', this._popstate);
        view.addEventListener('location-changed', this._location);
        view.addEventListener('dialog-closed', this._dialogClosed);
        dialog.showModal();
        this._setBackground(true);
        if (root.activeElement !== close) close.focus();
        return this;
      }
      // The page behind the modal is inert and hidden from assistive technology
      // while it is open; only what this dialog changed is restored. Mounted in
      // Home Assistant's root, that is the branch holding the page and the
      // opener plus the other body children; HA's own dialogs mounted beside
      // it stay usable, so more-info opened from the full card works.
      _backgroundTargets() {
        const doc = this.ownerDocument, mount = this.parentNode;
        const skip = el => el === this || el.inert || ['script', 'style', 'link', 'template', 'meta'].includes(el.localName);
        if (!mount || mount === doc.body) return [...doc.body.children].filter(el => !skip(el));
        let branch = null;
        for (let n = this._opener; n; n = n.parentNode || n.host) if (n.parentNode === mount) { branch = n; break; }
        return [...[...mount.children].filter(el => !skip(el) && (el === branch || el.localName === 'home-assistant-main')),
          ...[...doc.body.children].filter(el => el !== mount.host && !skip(el))];
      }
      _setBackground(hidden) {
        if (hidden) {
          this._background = [];
          for (const el of this._backgroundTargets()) {
            this._background.push([el, el.getAttribute('aria-hidden')]);
            el.inert = true; el.setAttribute('aria-hidden', 'true');
          }
          return;
        }
        for (const [el, aria] of this._background || []) {
          el.inert = false;
          if (aria === null) el.removeAttribute('aria-hidden'); else el.setAttribute('aria-hidden', aria);
        }
        this._background = [];
      }
      set hass(value) { if (this._card) this._card.hass = value; }
      get card() { return this._card || null; }
      disconnectedCallback() { if (this._id) this.close(true); }
      close(fromHistory = false) {
        if (!this._id) return;
        const doc = this.ownerDocument, view = doc.defaultView, id = this._id;
        this._id = null;
        view.removeEventListener('popstate', this._popstate);
        view.removeEventListener('location-changed', this._location);
        view.removeEventListener('dialog-closed', this._dialogClosed);
        doc.removeEventListener('keydown', this._keydown, true);
        this._setBackground(false);
        this.shadowRoot?.querySelector('dialog')?.close();
        if (!fromHistory && view.history.state?.haToolsFullCard === id) view.history.back();
        this.remove();
        returnTarget(this._opener, this._host)?.focus({preventScroll:true});
        this.dispatchEvent(new view.CustomEvent('closed'));
      }
    });
    return tag;
  }
  const openDialogs = new WeakMap();
  // Native <dialog>.showModal() plus a focus trap and an inert page behind it:
  // Tab wraps inside, Esc and browser back close it, focus returns to the
  // opener, full-screen sheet below 600 px. Forward hass with handle.hass = hass.
  // Mounted where Home Assistant mounts its own dialogs (the home-assistant
  // shadow root; document.body elsewhere), so the frontend events of the full
  // card (hass-more-info, hass-action, show-dialog, hass-notification,
  // context-request ...) reach HA's root listeners on their normal path.
  // The title is the small card's name, then its title, then the tool's name
  // (displayNameFor), then options.title, then the config's title.
  function openFullCardDialog(host, tagName, fullConfig, options = {}) {
    const doc = host.ownerDocument, win = doc.defaultView;
    const current = openDialogs.get(host);
    if (current?.isConnected) return current;
    const element = doc.createElement(defineFullCardDialog(win));
    const ha = doc.querySelector('home-assistant');
    (ha?.shadowRoot || doc.body).append(element);
    const opener = options.opener || host.shadowRoot?.activeElement || host;
    try {
      element.open({tagName, config:fullConfig, hass:options.hass ?? host.hass ?? host._hass,
        title:displayNameFor(host) || options.title || fullConfig?.title, language:options.language ?? (host.hass ?? host._hass)?.language, opener, host});
    } catch (error) { element.remove(); throw error; }
    openDialogs.set(host, element);
    element.addEventListener('closed', () => { if (openDialogs.get(host) === element) openDialogs.delete(host); });
    return element;
  }

  // ---- appearance and small-card rendering --------------------------------
  // Inline custom properties for the .hat-l root. Theme and card-mod users
  // override --ha-tools-* on the card host; defaults produce no overrides.
  function appearanceVars(normalized = {}) {
    const vars = {};
    if (normalized.appearance === 'pill') vars['--hat-l-radius'] = 'var(--ha-tools-card-radius,999px)';
    if (normalized.appearance === 'flat') {
      vars['--hat-l-bg'] = 'var(--ha-tools-card-background,transparent)';
      vars['--hat-l-border'] = 'var(--ha-tools-card-border,none)';
      vars['--hat-l-shadow'] = 'var(--ha-tools-card-box-shadow,none)';
    }
    if (normalized.accent === 'theme') {
      vars['--hat-l-accent'] = 'var(--ha-tools-accent,var(--primary-color,#03a9f4))';
      vars['--hat-l-glyph'] = 'var(--hat-l-accent)';
      vars['--hat-l-tint'] = 'transparent';
    }
    return vars;
  }
  const styleAttr = vars => Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';');
  const m = METRICS, b = BUTTON;
  const layoutCss = `.hat-l{container-type:inline-size;box-sizing:border-box;min-inline-size:0;block-size:100%;overflow:hidden;font:inherit;color:var(--primary-text-color,#212121);
--hat-l-state:var(--secondary-text-color,#727272);
--hat-l-bg:var(--ha-tools-card-background,var(--ha-card-background,var(--card-background-color,#fff)));
--hat-l-border:var(--ha-tools-card-border,var(--ha-card-border-width,1px) solid var(--ha-card-border-color,var(--divider-color,#e0e0e0)));
--hat-l-radius:var(--ha-tools-card-radius,var(--ha-card-border-radius,12px));
--hat-l-shadow:var(--ha-tools-card-box-shadow,var(--bubble-button-box-shadow,var(--bubble-box-shadow,var(--ha-card-box-shadow,none))));
--hat-l-pill-h:var(--ha-tools-pill-height,${m.row}px);
--hat-l-accent:var(--ha-tools-accent,var(--hat-l-state));
--hat-l-icon-bg:var(--ha-tools-icon-background,var(--bubble-button-icon-background-color,var(--bubble-icon-background-color,var(--secondary-background-color,#e5e5e5))));
--hat-l-glyph:var(--ha-tools-icon-color,var(--bubble-icon-color,var(--primary-text-color,#212121)));
background:var(--hat-l-bg);border:var(--hat-l-border);border-radius:var(--hat-l-radius);box-shadow:var(--hat-l-shadow);display:flex;align-items:center;gap:8px;padding:0 ${m.pad}px}
.hat-l[data-state=ok]{--hat-l-state:var(--success-color,#43a047)}
.hat-l[data-state=warn]{--hat-l-state:var(--warning-color,#ffa600)}
.hat-l[data-state=error]{--hat-l-state:var(--error-color,#db4437)}
.hat-l[data-state=idle]{--hat-l-state:var(--disabled-text-color,var(--secondary-text-color,#727272))}
.hat-l[data-state=warn],.hat-l[data-state=error]{--hat-l-glyph:var(--hat-l-accent)}
.hat-l[data-state=warn]{--hat-l-tint:var(--ha-tools-warn-tint,color-mix(in srgb,var(--hat-l-state) ${STATE_TINT}%,transparent))}
.hat-l[data-state=error]{--hat-l-tint:var(--ha-tools-error-tint,color-mix(in srgb,var(--hat-l-state) ${STATE_TINT}%,transparent))}
.hat-l[data-state=warn],.hat-l[data-state=error]{background:linear-gradient(var(--hat-l-tint),var(--hat-l-tint)),var(--hat-l-bg)}
.hat-l[data-variant=compact][data-state=warn] .hat-l-line,.hat-l[data-variant=compact][data-state=error] .hat-l-line,.hat-l[data-state=warn] .hat-l-summary,.hat-l[data-state=error] .hat-l-summary{color:color-mix(in srgb,var(--primary-text-color,#212121) 80%,transparent)}
.hat-l[data-variant=button]{block-size:var(--hat-l-pill-h)}
.hat-l-main{flex:1 1 auto;min-inline-size:0;display:flex;align-items:center;gap:${b.textGap}px;align-self:stretch;cursor:pointer;border-radius:inherit;outline:none;-webkit-tap-highlight-color:transparent;user-select:none}
.hat-l-main:focus-visible,.hat-l button:focus-visible{outline:2px solid var(--primary-color,#03a9f4);outline-offset:-2px}
.hat-l-icon{flex:none;display:grid;place-items:center;inline-size:${m.icon}px;block-size:${m.icon}px;border-radius:50%;color:var(--hat-l-accent);background:color-mix(in srgb,var(--hat-l-accent) 18%,transparent);--mdc-icon-size:22px}
.hat-l-text{flex:1 1 auto;min-inline-size:0;display:grid}
.hat-l-name,.hat-l-line,.hat-l-secondary{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-inline-size:0}
.hat-l-name{font-size:14px;line-height:${m.line}px;font-weight:500}
.hat-l-line{font-size:12px;line-height:${m.small}px;color:var(--secondary-text-color,#727272)}
.hat-l-value{font-weight:600;color:var(--primary-text-color,#212121)}
.hat-l[data-variant=button] .hat-l-icon,.hat-l[data-variant=tile] .hat-l-icon{inline-size:${b.icon}px;block-size:${b.icon}px;--mdc-icon-size:${b.glyph}px;color:var(--hat-l-glyph);background:var(--hat-l-icon-bg)}
.hat-l[data-variant=button] .hat-l-text,.hat-l[data-variant=tile] .hat-l-text{padding-inline-end:${b.end - m.pad}px}
.hat-l[data-variant=button] .hat-l-name,.hat-l[data-variant=tile] .hat-l-name{font-size:${b.name}px;line-height:${b.line}px;font-weight:600}
.hat-l[data-variant=button] .hat-l-line,.hat-l[data-variant=tile] .hat-l-line{font-size:${b.state}px;line-height:${b.line}px;color:var(--primary-text-color,#212121);opacity:${b.stateOpacity}}
.hat-l[data-variant=button] .hat-l-value,.hat-l[data-variant=tile] .hat-l-value{font-weight:400;color:inherit}
.hat-l-line .hat-l-secondary::before{content:" · "}
.hat-l-actions{flex:none;display:flex;flex-wrap:nowrap;gap:4px;min-inline-size:0}
.hat-l-actions button{display:inline-flex;align-items:center;justify-content:center;gap:6px;block-size:${m.action}px;min-inline-size:${m.action}px;padding:0 8px;border:0;border-radius:var(--ha-tools-action-radius,999px);background:color-mix(in srgb,var(--hat-l-accent) 14%,transparent);color:var(--primary-text-color,#212121);font:inherit;font-size:13px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;--mdc-icon-size:20px}
.hat-l-actions button:disabled{opacity:.5;cursor:default}
.hat-l[data-variant=button] .hat-l-actions button{padding:0;inline-size:${m.action}px;border-radius:50%}
.hat-l[data-variant=button] .hat-l-action-label{display:none}
.hat-l[data-variant=compact]{display:grid;grid-template-columns:minmax(0,1fr);align-content:start;gap:${m.lineGap}px;padding:${m.pad}px}
.hat-l[data-variant=compact] .hat-l-main{align-self:auto;block-size:${m.icon}px}
.hat-l[data-variant=compact] .hat-l-text{grid-template-columns:minmax(0,1fr) auto;column-gap:8px;align-items:baseline}
.hat-l[data-variant=compact] .hat-l-line{font-size:14px;line-height:${m.line}px;text-align:end}
.hat-l-summary{font-size:13px;line-height:${m.line}px;color:var(--secondary-text-color,#727272);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hat-l-notice{margin:0;font-size:13px;line-height:${m.line}px;color:var(--primary-text-color,#212121);white-space:normal;overflow-wrap:anywhere;min-inline-size:0}
.hat-l[data-variant=compact] .hat-l-actions button{flex:1 1 0;min-inline-size:0}
.hat-l[data-variant=compact] .hat-l-actions[data-hat-reserved]{block-size:${m.action}px}
@container (max-width:239px){.hat-l[data-variant=button] .hat-l-actions,.hat-l[data-variant=tile] .hat-l-actions,.hat-l[data-variant=button] .hat-l-line .hat-l-secondary,.hat-l[data-variant=tile] .hat-l-line .hat-l-secondary{display:none}.hat-l-action-label{display:none}}
@container (max-width:140px){.hat-l-name,.hat-l-line .hat-l-secondary,.hat-l[data-variant=button] .hat-l-actions,.hat-l[data-variant=tile] .hat-l-actions{display:none}.hat-l-main{gap:6px}.hat-l[data-variant=button] .hat-l-icon,.hat-l[data-variant=tile] .hat-l-icon{inline-size:${m.icon}px;block-size:${m.icon}px;--mdc-icon-size:22px}.hat-l[data-variant=button] .hat-l-text,.hat-l[data-variant=tile] .hat-l-text{padding-inline-end:0}.hat-l[data-variant=button] .hat-l-line,.hat-l[data-variant=tile] .hat-l-line{line-height:${m.small}px}}
@container (max-width:90px){.hat-l-icon{display:none}}`;

  function sanitizeSummary(summary = {}) {
    const text = value => value == null ? '' : typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
    return {
      icon: typeof summary.icon === 'string' && ICON.test(summary.icon) ? summary.icon : 'mdi:information-outline',
      name: text(summary.name), value: text(summary.value), secondary: text(summary.secondary), notice: text(summary.notice),
      state: STATES.includes(summary.state) ? summary.state : 'idle',
      actions: (Array.isArray(summary.actions) ? summary.actions : []).filter(a => a && typeof a.id === 'string' && a.id)
        .map(a => ({id:a.id, label:text(a.label) || a.id, icon:typeof a.icon === 'string' && ICON.test(a.icon) ? a.icon : '', disabled:a.disabled === true})),
    };
  }
  // Renders the button / tile / compact surface from one tool summary.
  // `esc` must escape & < > " ' (the tool's own HTML escaper). The
  // [data-hat-open] element is role=button tabindex=0: the consumer binds
  // bindCardActions() (click, hold, double tap, Enter and Space) to it, and
  // delegated clicks on [data-hat-action] buttons run quick actions.
  function renderSummary(normalized, summary, esc) {
    if (typeof esc !== 'function') throw new TypeError('renderSummary needs an HTML escape function');
    const n = normalized || {}, s = sanitizeSummary(summary);
    const variant = ['button', 'tile', 'compact'].includes(n.variant) ? n.variant : 'tile';
    const icon = typeof n.icon === 'string' && ICON.test(n.icon) ? n.icon : s.icon;
    const name = typeof n.name === 'string' && n.name ? n.name : s.name;
    // Dialog title: the card's name, then its title, then the tool's name.
    const title = (typeof n.title === 'string' || typeof n.title === 'number') ? String(n.title) : '';
    const dialogName = typeof n.name === 'string' && n.name ? n.name : title || s.name;
    const showIcon = n.show_icon !== false, showName = n.show_name !== false, showState = n.show_state !== false;
    const limit = variant === 'tile' ? 1 : MAX_QUICK_ACTIONS;
    const allowed = Array.isArray(n.quick_actions) ? n.quick_actions : null;
    const actions = (allowed ? allowed.map(id => s.actions.find(a => a.id === id)).filter(Boolean) : s.actions).slice(0, limit);
    const spoken = [name, s.value, s.secondary].filter(Boolean).join(', ');
    const style = styleAttr(appearanceVars(n));
    const compact = variant === 'compact', tip = text => compact && text ? ` title="${esc(text)}"` : '';
    const line = showState && (s.value || s.secondary) ? `<span class="hat-l-line"${tip(s.value)}>${s.value ? `<span class="hat-l-value">${esc(s.value)}</span>` : ''}${s.secondary && variant !== 'compact' ? `<span class="hat-l-secondary">${esc(s.secondary)}</span>` : ''}</span>` : '';
    const main = `<div class="hat-l-main" role="button" tabindex="0" data-hat-open data-hat-name="${esc(dialogName)}" aria-label="${esc(spoken || name || icon)}">`
      + (showIcon ? `<span class="hat-l-icon" aria-hidden="true"><ha-icon icon="${esc(icon)}"></ha-icon></span>` : '')
      + `<span class="hat-l-text">${showName && name ? `<span class="hat-l-name" title="${esc(name)}">${esc(name)}</span>` : ''}${line}</span></div>`;
    const summaryRow = variant === 'compact' && showState && s.secondary ? `<div class="hat-l-summary"${tip(s.secondary)}>${esc(s.secondary)}</div>` : '';
    // Compact only: the notice wraps (whole text visible); button and tile keep it in the tool's tooltip.
    const noticeRow = compact && s.notice ? `<p class="hat-l-notice" role="status">${esc(s.notice)}</p>` : '';
    const buttons = actions.length ? `<div class="hat-l-actions">${actions.map(a => `<button type="button" data-hat-action="${esc(a.id)}" aria-label="${esc(a.label)}"${variant === 'button' || compact ? ` title="${esc(a.label)}"` : ''}${a.disabled ? ' disabled' : ''}>${a.icon ? `<ha-icon icon="${esc(a.icon)}" aria-hidden="true"></ha-icon>` : ''}<span class="hat-l-action-label">${esc(a.label)}</span></button>`).join('')}</div>`
      : compact && Array.isArray(n.quick_actions) && n.quick_actions.length ? '<div class="hat-l-actions" data-hat-reserved aria-hidden="true"></div>' : '';
    return `<div class="hat-l" data-variant="${variant}" data-appearance="${esc(APPEARANCES.includes(n.appearance) ? n.appearance : 'card')}" data-state="${s.state}"${style ? ` style="${esc(style)}"` : ''}>${main}${summaryRow}${noticeRow}${buttons}</div>`;
  }
  // The original DB1 tile API: one value, one secondary line, one action.
  function tileMarkup({icon, name, value, secondary, state, actionLabel} = {}, esc) {
    return renderSummary({variant:'tile'}, {icon, name, value, secondary, state, actions:actionLabel ? [{id:'primary', label:actionLabel}] : []}, esc);
  }
  // Calls spec.summary(hass, normalized) and renders it; a throwing summary
  // renders an idle surface instead of breaking the dashboard.
  function renderCardSummary(spec, hass, normalized, esc) {
    let summary;
    try { summary = typeof spec?.summary === 'function' ? spec.summary(hass, normalized) : null; } catch (_) { summary = null; }
    return renderSummary(normalized, summary || {state:'idle'}, esc);
  }

  // ---- editor ---------------------------------------------------------------
  const LABELS = {
    title:['Title', 'Tytuł'], variant:['Card size', 'Rozmiar karty'], appearance_group:['Appearance', 'Wygląd'],
    interactions_group:['Interactions', 'Interakcje'], content_group:['Content', 'Zawartość'],
    appearance:['Style', 'Styl'], accent:['Colour', 'Kolor'], icon:['Icon', 'Ikona'], name:['Name', 'Nazwa'],
    show_icon:['Show icon', 'Pokaż ikonę'], show_name:['Show name', 'Pokaż nazwę'], show_state:['Show state', 'Pokaż stan'],
    show_header:['Show header', 'Pokaż nagłówek'], show_help:['Show help', 'Pokaż pomoc'], show_support:['Show support (administrator)', 'Pokaż wsparcie (administrator)'],
    tap_target:['Tap action', 'Akcja dotknięcia'], hold_action:['Hold action', 'Akcja przytrzymania'], double_tap_action:['Double tap action', 'Akcja podwójnego dotknięcia'],
    tap_entity:['Entity for details', 'Encja do szczegółów'], navigation_path:['Navigation path', 'Ścieżka widoku'],
    tabs:['Visible tabs', 'Widoczne zakładki'], default_tab:['First tab', 'Pierwsza zakładka'], quick_actions:['Quick actions (max 3)', 'Szybkie akcje (maks. 3)'],
  };
  const OPTION_LABELS = {
    button:['Button', 'Przycisk'], tile:['Tile', 'Kafelek'], compact:['Compact', 'Kompaktowa'], full:['Full', 'Pełna'],
    card:['Card', 'Karta'], flat:['Flat (no background)', 'Płaska (bez tła)'], pill:['Pill', 'Pigułka'],
    state:['By state', 'Według stanu'], theme:['Theme colour', 'Kolor motywu'],
    none:['Nothing', 'Nic'], 'more-info':['Entity details', 'Szczegóły encji'], navigate:['Open view', 'Otwórz widok'],
  };
  const OPTION_LABEL_FULL_ACTION = ['Open full card', 'Otwórz pełną kartę'];
  function editorLabels(language = 'en') {
    const i = String(language).startsWith('pl') ? 1 : 0;
    return Object.fromEntries(Object.entries(LABELS).map(([k, v]) => [k, v[i]]));
  }
  // ha-form schema. Pass {config} to hide fields that do not apply (entity
  // only for more-info, path only for navigate); omit it for the full list.
  function editorSchema(spec = {}, options = {}) {
    const s = checkSpec(spec), language = options.language || 'en', i = String(language).startsWith('pl') ? 1 : 0;
    const config = options.config, opt = id => ({value:id, label:OPTION_LABELS[id][i]});
    const action = id => id === 'full' ? {value:'full', label:OPTION_LABEL_FULL_ACTION[i]} : opt(id);
    const select = (ids, make = opt, extra = {}) => ({select:{mode:'dropdown', options:ids.map(make), ...extra}});
    const kinds = config ? ['tap_target', 'hold_action', 'double_tap_action'].map(k => typeof config[k] === 'string' ? config[k] : config[k]?.action) : null;
    const content = [{name:'title', selector:{text:{}}}];
    if (s.tabs.length) {
      const tabOptions = s.tabs.map(id => ({value:id, label:label(spec.tabLabels?.[id] ?? id, language)}));
      const visible = config && Array.isArray(config.tabs) && config.tabs.length ? tabOptions.filter(o => config.tabs.includes(o.value)) : tabOptions;
      content.push({name:'tabs', selector:{select:{multiple:true, mode:'list', options:tabOptions}}}, {name:'default_tab', selector:{select:{mode:'dropdown', options:visible}}});
    }
    for (const [key, scope] of Object.entries(spec.scope || {})) {
      const selector = scope.selector === 'entity' ? {entity:{multiple:!!scope.multiple, ...(scope.domain ? {filter:{domain:scope.domain}} : {})}}
        : scope.selector === 'area' ? {area:{multiple:!!scope.multiple}}
          : scope.selector === 'select' ? {select:{multiple:!!scope.multiple, mode:'dropdown', options:scope.options.map(o => typeof o === 'object' ? {value:o.value, label:label(o.label ?? o.value, language)} : {value:o, label:String(o)})}}
            : {text:{}};
      content.push({name:key, selector});
    }
    if (s.quick.length) content.push({name:'quick_actions', selector:{select:{multiple:true, mode:'list', options:s.quick.map(a => ({value:a.id, label:label(a.label ?? a.id, language)}))}}});
    content.push({name:'show_header', selector:{boolean:{}}}, {name:'show_help', selector:{boolean:{}}}, {name:'show_support', selector:{boolean:{}}});
    const appearance = [
      {name:'appearance', selector:select(APPEARANCES)}, {name:'accent', selector:select(ACCENTS)},
      {name:'icon', selector:{icon:{}}}, {name:'name', selector:{text:{}}},
      {name:'show_icon', selector:{boolean:{}}}, {name:'show_name', selector:{boolean:{}}}, {name:'show_state', selector:{boolean:{}}},
    ];
    const interactions = [
      {name:'tap_target', selector:select(TAP_KINDS, action)},
      {name:'hold_action', selector:select(GESTURE_KINDS, action)},
      {name:'double_tap_action', selector:select(GESTURE_KINDS, action)},
    ];
    if (!kinds || kinds.includes('more-info')) interactions.push({name:'tap_entity', selector:{entity:{}}});
    if (!kinds || kinds.includes('navigate')) interactions.push({name:'navigation_path', selector:{navigation:{}}});
    return [
      {name:'variant', selector:select(s.variants)},
      {name:'content_group', type:'expandable', flatten:true, schema:content},
      {name:'appearance_group', type:'expandable', flatten:true, schema:appearance},
      {name:'interactions_group', type:'expandable', flatten:true, schema:interactions},
    ];
  }
  const fieldNames = schema => schema.flatMap(item => item.type === 'expandable' ? fieldNames(item.schema) : [item.name]);
  // HA getConfigForm() result (HA 2025.2+): {schema, computeLabel, assertConfig}.
  function configForm(spec = {}, options = {}) {
    const labels = editorLabels(options.language);
    return {schema:editorSchema(spec, options), computeLabel:item => labels[item.name] ?? item.name,
      assertConfig:config => { normalizeCardLayoutConfig(config, spec); }};
  }
  // Applies an ha-form value-changed value to the stored config and removes
  // every DB1 key that equals its default, so YAML stays minimal. Keys the
  // form does not own (type, tool options, unknown legacy keys) are kept.
  function mergeEditorValue(config = {}, value = {}, spec = {}) {
    const s = checkSpec(spec), out = {...config}, owned = fieldNames(editorSchema(spec));
    for (const key of owned) {
      if (own(value, key) && value[key] !== undefined && value[key] !== null && value[key] !== '') out[key] = copy(value[key]);
      else delete out[key];
    }
    for (const [key, item] of Object.entries(value)) if (!owned.includes(key) && item !== undefined) out[key] = copy(item);
    // A chosen size wins over legacy compact:true at render time, so compact is kept:
    // clearing the size brings the card back to its earlier layout. Only a pure
    // alias (variant compact on a tool without legacy compact rendering) is dropped.
    if (out.variant === 'compact' && !spec.legacyCompact) delete out.compact;
    for (const key of [...BOOLEANS, 'appearance', 'accent', 'tap_target', 'hold_action', 'double_tap_action']) if (own(out, key) && out[key] === s.defaults[key]) delete out[key];
    const kinds = ['tap_target', 'hold_action', 'double_tap_action'].map(k => typeof out[k] === 'string' ? out[k] : out[k]?.action ?? (k === 'tap_target' ? 'full' : 'none'));
    if (!kinds.includes('more-info')) delete out.tap_entity;
    if (!kinds.includes('navigate')) delete out.navigation_path;
    if (s.tabs.length) {
      const visible = Array.isArray(out.tabs) && out.tabs.length ? out.tabs : s.tabs;
      if (Array.isArray(out.tabs) && (!out.tabs.length || (out.tabs.length === s.tabs.length && out.tabs.every((id, n) => id === s.tabs[n])))) delete out.tabs;
      if (own(out, 'default_tab') && (out.default_tab === defaultTabFor(spec, visible) || !visible.includes(out.default_tab))) delete out.default_tab;
    }
    if (Array.isArray(out.quick_actions)) {
      const fallback = defaultQuickActions(s);
      if (out.quick_actions.length === fallback.length && out.quick_actions.every((id, n) => id === fallback[n])) delete out.quick_actions;
    }
    for (const key of Object.keys(spec.scope || {})) if (Array.isArray(out[key]) && !out[key].length) delete out[key];
    return out;
  }

  // ---- missing entities -----------------------------------------------------
  // Entities named in the card's own YAML: tap_entity and the entity of a
  // more-info tap, hold or double tap. Statistic ids and tool options are the
  // tool's business. Keys are config paths ('tap_entity', 'hold_action.entity').
  const ENTITY_REF_LABEL = {tap_entity:'tap_entity', 'tap_target.entity':'tap_target', 'hold_action.entity':'hold_action', 'double_tap_action.entity':'double_tap_action'};
  function entityRefs(raw) {
    const out = [], c = raw && typeof raw === 'object' ? raw : {};
    const add = (key, id) => { id = typeof id === 'string' ? id.trim() : ''; if (ENTITY_ID.test(id) && !out.some(ref => ref.id === id)) out.push({key, id}); };
    add('tap_entity', c.tap_entity);
    for (const key of ['tap_target', 'hold_action', 'double_tap_action']) if (c[key] && typeof c[key] === 'object' && !Array.isArray(c[key])) add(`${key}.entity`, c[key].entity);
    return out;
  }
  // Nothing is reported before Home Assistant has sent its states.
  function missingEntities(raw, hass) {
    const states = hass?.states;
    if (!states || typeof states !== 'object') return [];
    let loaded = false; for (const _ in states) { loaded = true; break; }
    return loaded ? entityRefs(raw).filter(ref => !own(states, ref.id)) : [];
  }
  // {short, line, long}: short heading, line for a button or tile, long text for
  // the tooltip, the spoken label, Compact's notice and the full card. Each id is
  // followed by the editor's label of its field in the user's language.
  function missingEntityNotice(missing, options = {}) {
    const list = Array.isArray(missing) ? missing.filter(ref => ref && typeof ref.id === 'string') : [];
    const i = String(options.language || 'en').startsWith('pl') ? 1 : 0, t = (en, pl) => i ? pl : en;
    const many = list.length > 1;
    const short = many ? t('Entities not found', 'Nie znaleziono encji') : t('Entity not found', 'Nie znaleziono encji');
    const line = many ? t('Missing entities', 'Brak encji') : t('Missing entity', 'Brak encji');
    const field = key => { const text = LABELS[ENTITY_REF_LABEL[key]]?.[i]; return text ? text.charAt(0).toLocaleLowerCase(i ? 'pl' : 'en') + text.slice(1) : ''; };
    const names = list.map(ref => field(ref.key) ? `${ref.id} (${field(ref.key)})` : ref.id).join(', ');
    const help = options.admin === true
      ? t('Edit this card and choose an existing entity in the visual editor, or correct the entity id in YAML.', 'Edytuj tę kartę i wybierz istniejącą encję w edytorze wizualnym albo popraw identyfikator encji w YAML.')
      : t('Ask an administrator to update this card.', 'Poproś administratora o aktualizację tej karty.');
    return {short, line, long:`${short}: ${names}. ${many ? t('They may have been renamed or removed.', 'Mogły zostać przemianowane lub usunięte.') : t('It may have been renamed or removed.', 'Mogła zostać przemianowana lub usunięta.')} ${help}`};
  }

  // ---- registration -------------------------------------------------------
  // A resource loaded twice (HACS + manual, two dashboards) must not throw.
  function registerCardOnce(win, tag, ctor, customCardEntry) {
    let defined = false, listed = false;
    if (!win.customElements.get(tag)) { win.customElements.define(tag, ctor); defined = true; }
    if (customCardEntry) {
      if (!Array.isArray(win.customCards)) win.customCards = [];
      if (!win.customCards.some(card => card && card.type === customCardEntry.type)) { win.customCards.push({...customCardEntry}); listed = true; }
    }
    return {defined, listed};
  }

  return {
    VERSION:LAYOUT_VERSION, VARIANTS, METRICS, BUTTON_METRICS:copy(BUTTON), GRID:copy(GRID), DIALOG_TAG, DIALOG_REVISION, layoutCss, tileCss:layoutCss,
    normalizeCardLayoutConfig, cardGridOptions, cardSize, estimateRows,
    tapAction, fireTapAction, bindCardActions, fullConfigFor, showTitle, displayNameFor, defineFullCardDialog, openFullCardDialog, tabbableElements, tabTrapTarget, returnTarget,
    appearanceVars, renderSummary, renderCardSummary, tileMarkup,
    editorSchema, editorLabels, configForm, mergeEditorValue, registerCardOnce,
    entityRefs, missingEntities, missingEntityNotice,
  };
}
// HA_CARD_LAYOUT_END

// Component-local persistence retains this card's existing localStorage keys.
const haToolsPersistence = { _cache: {}, _hass: null, setHass(h) { this._hass = h; }, async save(k, d) { try { localStorage.setItem('ha-yaml-checker-' + k, JSON.stringify(d)); } catch(e) { console.debug('[ha-yaml-checker] caught:', e); } }, async load(k) { try { const r = localStorage.getItem('ha-yaml-checker-' + k); return r ? JSON.parse(r) : null; } catch(e) { return null; } }, loadSync(k) { try { const r = localStorage.getItem('ha-yaml-checker-' + k); return r ? JSON.parse(r) : null; } catch(e) { return null; } } };

// -- HA Tools Escape helper (fallback) --
const _esc = ((s) => String(s == null ? '' : s).replace(/[&<>"\']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));

// ===== Card sizes (5.4.0) =====
// button / tile / compact / full from the shared layout module. Without
// `variant` the full card renders exactly as in 5.3; `compact: true` without
// a size keeps the 5.3 Config-check-only card.
const YC_LAYOUT_API = createCardLayoutV1();
const YC_TAG = 'ha-yaml-checker';
const YC_DOMAIN = 'ha_yaml_checker';
const YC_TABS = ['config-check', 'entity-validator', 'file-scanner', 'paste-validate', 'template-tester', 'common-issues'];
const YC_MAX_ROWS = 500;
const YC_FULL_GRID = { columns: 12, min_rows: 3, min_columns: 6 };
const YC_SMALL_VARIANTS = ['button', 'tile', 'compact'];
const YC_LAYOUT = {
  tabs: YC_TABS, defaultTab: 'config-check',
  tabLabels: { 'config-check': { en: 'Config check', pl: 'Konfiguracja' }, 'entity-validator': { en: 'Entities', pl: 'Encje' },
    'file-scanner': { en: 'Files', pl: 'Pliki' }, 'paste-validate': { en: 'Paste', pl: 'Wklej' },
    'template-tester': { en: 'Template', pl: 'Szablon' }, 'common-issues': { en: 'Guide', pl: 'Poradnik' } },
  quickActions: [{ id: 'check', label: { en: 'Check now', pl: 'Sprawdź teraz' }, default: true }],
  // Keys read before 5.4 keep their tolerant handling and never throw.
  lenientKeys: ['title', 'default_tab', 'compact', 'show_support'],
  legacyCompact: { grid: { ...YC_FULL_GRID }, cardSize: 8 },
  fullGrid: YC_FULL_GRID, fullCardSize: 8, compactCardSize: 3,
  summary: hass => ycSummary(hass),
};
const YC_SMALL_CSS = `:host{display:block;block-size:100%;font-family:var(--ha-font-family-body,var(--paper-font-body1_-_font-family,inherit))}
[data-yc-small]{block-size:100%}
.hat-l-line.yc-line{display:flex;align-items:baseline}
.yc-line .hat-l-value{flex:0 1 auto;min-inline-size:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.yc-parts{display:flex;flex-wrap:wrap;align-content:flex-start;overflow:hidden;min-inline-size:0}
.hat-l-line .yc-parts{flex:1 1 0;block-size:16px}
.hat-l-summary.yc-parts{block-size:20px}
.hat-l-line .hat-l-secondary.yc-parts::before{content:none}
.yc-part{flex:0 0 auto;max-inline-size:100%;min-inline-size:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hat-l-line .yc-part::before,.yc-part+.yc-part::before{content:"·";padding-inline:.35em}
.yc-part[data-kind=error]{color:color-mix(in srgb,var(--error-color) 50%,var(--primary-text-color));font-weight:600}
.yc-part[data-kind=warn]{color:color-mix(in srgb,var(--warning-color) 45%,var(--primary-text-color));font-weight:600}
.yc-v-short{display:none;align-items:center;gap:2px;font-weight:600;color:var(--hat-l-state);--mdc-icon-size:16px}
.hat-l[data-state=idle] .yc-v-short{color:var(--primary-text-color)}
.yc-v-short ha-icon{display:none;color:var(--hat-l-state)}
.hat-l[data-variant=button] .hat-l-line,.hat-l[data-variant=tile] .hat-l-line{opacity:1;color:color-mix(in srgb,var(--primary-text-color) 80%,transparent)}
.hat-l[data-state=ok] .yc-v-short{color:color-mix(in srgb,var(--success-color) 45%,var(--primary-text-color))}
.hat-l[data-state=warn] .yc-v-short{color:color-mix(in srgb,var(--warning-color) 45%,var(--primary-text-color))}
.hat-l[data-state=error] .yc-v-short{color:color-mix(in srgb,var(--error-color) 50%,var(--primary-text-color))}
@container (min-width:141px) and (max-width:239px){[data-yc-missing] .hat-l:not([data-variant=compact]) .hat-l-value{display:none}[data-yc-missing] .hat-l:not([data-variant=compact]) .hat-l-line .hat-l-secondary.yc-parts{display:flex}[data-yc-missing] .hat-l:not([data-variant=compact]) .hat-l-line .yc-part:first-child::before{content:none}}
@container (max-width:180px){.hat-l[data-variant=compact] .hat-l-text{grid-template-columns:minmax(0,1fr)}.hat-l[data-variant=compact] .hat-l-line{text-align:start}.hat-l[data-variant=compact] .hat-l-name[data-yc-short]{font-size:0}.hat-l[data-variant=compact] .hat-l-name[data-yc-short]::after{content:attr(data-yc-short);font-size:14px}}
@container (max-width:140px){.hat-l-line .hat-l-value{display:none}.yc-v-short{display:inline-flex}}
@container (min-width:100px) and (max-width:140px){.hat-l[data-variant=compact] .hat-l-name{display:block}}
@container (max-width:90px){.yc-v-short ha-icon{display:inline-flex}}
.hat-l[data-variant] .hat-l-value{white-space:normal;text-overflow:clip;line-height:15px}
@container (max-width:479px){.hat-l[data-variant=button] .yc-line,.hat-l[data-variant=tile] .yc-line{flex-wrap:wrap}.hat-l[data-variant] .yc-line .yc-parts{flex-basis:100%}.hat-l[data-variant] .yc-line .yc-part:first-child::before{content:none}}
@container (max-width:180px){.hat-l[data-variant=button] .hat-l-text,.hat-l[data-variant=tile] .hat-l-text{padding-inline-end:0}}
@container (max-width:339px){.hat-l[data-variant=tile] .hat-l-action-label{display:none}.hat-l[data-variant=tile] .hat-l-actions button{padding:0;inline-size:36px}.hat-l[data-variant=compact] .hat-l-text{grid-template-columns:minmax(0,1fr)}.hat-l[data-variant=compact] .hat-l-line{text-align:start}.hat-l[data-variant=compact] .hat-l-main{block-size:auto;min-block-size:36px}}
@container (min-width:240px){[data-yc-state] .hat-l:not([data-variant=compact]) .hat-l-value{display:none}[data-yc-state] .hat-l:not([data-variant=compact]) .yc-line .yc-parts{flex-basis:100%;block-size:auto}[data-yc-state] .hat-l:not([data-variant=compact]) .yc-part{white-space:normal;line-height:15px}[data-yc-state] .hat-l:not([data-variant=compact]) .yc-part::before{content:none}}`;
const YC_READABLE_CSS = `
/* 5.4.4 readable text */
:host { --text-secondary: color-mix(in srgb, var(--bento-text-secondary) 75%, var(--bento-text)); }
.tab-btn.active { color: var(--primary-text) !important; }
[data-tab="template-tester"] > div > div:last-child { flex-wrap: wrap; }
.badge { max-width: calc(100% - 6px); box-sizing: border-box; white-space: normal; overflow-wrap: anywhere; }
.donate-section[data-source="own-card"] { padding-inline: 20px !important; }
/* A long reason of an include that was not followed wraps inside its row. */
[data-include-problems] .file-status-icon, [data-include-notes] .file-status-icon { flex: 0 1 auto; white-space: normal; min-width: 0; max-width: 100%; }
/* Stat labels keep whole words. */
@container (max-width: 560px) {
  .stats-grid, .stats-grid.system-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .stat-card { padding: 14px 8px !important; }
  .stat-label { letter-spacing: 0 !important; }
}
/* end 5.4.4 readable text */`;
const ycLanguage = hass => String(hass?.language || hass?.locale?.language || '').startsWith('pl') ? 'pl' : 'en';
const ycCount = state => {
  if (!state || typeof state.state !== 'string' || !/^\d+$/.test(state.state)) return null;
  const value = Number(state.state);
  return Number.isSafeInteger(value) ? value : null;
};
const ycCountValue = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const ycIsoTime = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value)) ? value : null;

// YAML Checker entities, found by platform and translation_key (never by
// entity_id, which follows the user's language). Cached per registry object.
const YC_ENTITY_KEYS = {
  errors: ['sensor', 'issues_found'], warnings: ['sensor', 'warnings'], files: ['sensor', 'files_scanned'],
  lastChecked: ['sensor', 'last_checked'], problem: ['binary_sensor', 'configuration_problem'],
};
const ycEntityIndex = new WeakMap();
function ycEntities(hass) {
  const registry = hass?.entities;
  if (!registry || typeof registry !== 'object') return null;
  let index = ycEntityIndex.get(registry);
  if (!index) {
    const own = Object.values(registry).filter(item => item && item.platform === YC_DOMAIN && typeof item.entity_id === 'string');
    index = {};
    for (const [name, [domain, key]] of Object.entries(YC_ENTITY_KEYS)) {
      index[name] = own.find(item => item.translation_key === key && item.entity_id.startsWith(domain + '.'))?.entity_id || null;
    }
    ycEntityIndex.set(registry, index);
  }
  return index;
}

// ===== Is the integration there? (5.4.4) =====
const ycHasKeys = value => { for (const _ in value || {}) return true; return false; };
const ycOwnIds = new WeakMap();
// 'live' (at least one entity is provided now), 'restored' (Home Assistant only
// remembers them: the entry is not loaded), 'none' (no entity at all: never set
// up, disabled, or every entity disabled) or null (not known yet).
function ycRegisteredIds(registry) {
  if (!registry || typeof registry !== 'object') return [];
  let ids = ycOwnIds.get(registry);
  if (!ids) {
    ids = Object.values(registry).filter(item => item?.platform === YC_DOMAIN && typeof item.entity_id === 'string').map(item => item.entity_id);
    ycOwnIds.set(registry, ids);
  }
  return ids;
}
function ycPresence(hass) {
  const registry = hass?.entities;
  if (!registry || typeof registry !== 'object' || !ycHasKeys(hass.states)) return null;
  const ids = ycRegisteredIds(registry);
  if (!ids.length) return ycHasKeys(registry) ? 'none' : null;
  const own = ids.map(id => hass.states[id]).filter(Boolean);
  if (!own.length) return null;
  return own.every(state => state.state === 'unavailable' && state.attributes?.restored === true) ? 'restored' : 'live';
}
// Only the config entry tells the reasons for 'none' apart, and every user may
// read it. One question per connection and user, shared by all cards: never a
// second one while the first is on its way, and after an answer or a failure
// not before `next`, however often hass changes.
const ycEntryRecords = new WeakMap();
const YC_ENTRY_FRESH_MS = 120000, YC_ENTRY_TIMEOUT_MS = 10000;
const ycStarting = hass => ['NOT_RUNNING', 'STARTING'].includes(hass?.config?.state);
const ycInstalled = hass => (hass?.config?.components || []).includes(YC_DOMAIN);
const ycCanAsk = hass => !!hass?.user && hass.user.is_active !== false && typeof hass.callWS === 'function'
  && !!hass.connection && typeof hass.connection === 'object' && hass.connection.connected === true;
function ycEntryRecord(hass) {
  const record = hass?.connection && typeof hass.connection === 'object' ? ycEntryRecords.get(hass.connection) : null;
  return record && record.userId === hass.user?.id ? record : null;
}
// null (nothing to say), 'starting', 'not_loaded', 'disabled', 'absent',
// 'entities_off' (it works, but its result entities are disabled), 'asking' or
// 'unknown' (the question failed). Reads only; ycAskEntry asks.
function ycIntegration(hass) {
  const presence = ycPresence(hass);
  if (presence === 'live') { const index = ycEntities(hass); return index.errors || index.problem ? null : 'entities_off'; }
  // While Home Assistant starts, registered entities have no state at all yet.
  if (!presence) return ycStarting(hass) && ycRegisteredIds(hass?.entities).length ? 'starting' : null;
  if (ycStarting(hass)) return 'starting';
  if (presence === 'restored') return 'not_loaded';
  const record = ycEntryRecord(hass);
  if (record?.value) return record.value === 'loaded' ? 'entities_off' : record.value;
  return !record?.failures && ycCanAsk(hass) ? 'asking' : 'unknown';
}
function ycAskEntry(card) {
  const hass = card._hass, presence = ycPresence(hass);
  let record = ycEntryRecord(hass);
  if (presence !== 'none') {
    // Its entities are there: an earlier answer is over.
    if (presence && record) { record.value = null; record.failures = 0; if (!record.wire) record.next = 0; }
    return;
  }
  if (!card.isConnected || ycStarting(hass) || !ycCanAsk(hass)) return;
  if (!record) {
    record = { userId: hass.user.id, value: null, failures: 0, next: 0, wire: false, installed: null, cards: new Set() };
    ycEntryRecords.set(hass.connection, record);
  }
  if (card._entryRecord !== record) ycForgetCard(card);
  card._entryRecord = record;
  record.cards.add(card);
  if (record.wire) return;
  const installed = ycInstalled(hass);
  if (record.installed !== null && record.installed !== installed) record.next = 0;
  if (Date.now() < record.next) return;
  record.wire = true; record.installed = installed;
  const tell = method => {
    for (const item of [...record.cards]) {
      if (!item.isConnected) record.cards.delete(item);
      else if (ycEntryRecord(item._hass) === record) item[method]();
    }
  };
  let timer;
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), YC_ENTRY_TIMEOUT_MS); });
  Promise.race([Promise.resolve().then(() => hass.callWS({ type: 'config_entries/get', domain: YC_DOMAIN })), deadline]).then(list => {
    if (!Array.isArray(list)) throw new Error('invalid');
    const own = list.filter(item => item?.domain === YC_DOMAIN && item.source !== 'ignore');
    record.value = !own.length ? 'absent' : own.every(item => item.disabled_by) ? 'disabled'
      : own.some(item => item.state === 'loaded') ? 'loaded' : 'not_loaded';
    record.failures = 0; record.next = Date.now() + YC_ENTRY_FRESH_MS;
  }).catch(() => {
    // 5, 10, 20 … at most 120 seconds, also when Home Assistant is quiet.
    const delay = Math.min(120000, 5000 * 2 ** Math.min(record.failures++, 5));
    record.next = Date.now() + delay;
    setTimeout(() => tell('_askEntry'), delay + 50);
  }).finally(() => { clearTimeout(timer); record.wire = false; tell('_entryAnswered'); });
}
// Removed from the page: the shared answer must not keep the card in memory.
// connectedCallback asks again, so a card that was only moved is back at once.
function ycForgetCard(card) {
  card._entryRecord?.cards.delete(card);
  card._entryRecord = null;
}
// Home Assistant answered "not loaded": what the entry said before may be outdated.
function ycCheckEntry(card) {
  const record = ycEntryRecord(card._hass);
  if (record && !record.wire && !record.failures) { if (record.value === 'loaded') record.value = null; record.next = 0; }
  ycAskEntry(card);
}
const YC_STATE_TEXTS = {
  starting: { en: ['Home Assistant is starting'], pl: ['Home Assistant się uruchamia'] },
  not_loaded: {
    en: ['YAML Checker is not loaded. In Settings → Devices & services, find “YAML Checker” and add, enable or reload it. If its files are gone, install it again in HACS as an integration and restart Home Assistant.',
      'YAML Checker is not loaded. Ask an administrator to check the integration.'],
    pl: ['YAML Checker nie jest załadowany. W menu Ustawienia → Urządzenia oraz usługi znajdź integrację „YAML Checker” i dodaj ją, włącz albo wybierz „Wczytaj ponownie”. Jeśli brakuje jej plików, zainstaluj ją ponownie w HACS jako integrację i uruchom Home Assistant ponownie.',
      'YAML Checker nie jest załadowany. Poproś administratora o sprawdzenie integracji.'] },
  disabled: {
    en: ['YAML Checker is disabled. In Settings → Devices & services, enable “YAML Checker”.', 'YAML Checker is disabled. Ask an administrator to enable the integration.'],
    pl: ['YAML Checker jest wyłączony. W menu Ustawienia → Urządzenia oraz usługi włącz integrację „YAML Checker”.', 'YAML Checker jest wyłączony. Poproś administratora o włączenie integracji.'] },
  absent: {
    en: ['The YAML Checker integration is not set up. In Settings → Devices & services, add “YAML Checker”. If it is not on the list, first install it in HACS as an integration and restart Home Assistant.', 'The YAML Checker integration is not set up. Ask an administrator to add it.'],
    pl: ['Integracja YAML Checker nie jest skonfigurowana. W menu Ustawienia → Urządzenia oraz usługi dodaj integrację „YAML Checker”. Jeśli nie ma jej na liście, najpierw zainstaluj ją w HACS jako integrację i uruchom Home Assistant ponownie.', 'Integracja YAML Checker nie jest skonfigurowana. Poproś administratora o jej dodanie.'] },
  entities_off: {
    en: ['The YAML Checker entities with the scan result are disabled. In Settings → Devices & services → YAML Checker, enable them.', 'The YAML Checker entities with the scan result are disabled. Ask an administrator to enable them.'],
    pl: ['Encje YAML Checker z wynikiem skanu są wyłączone. Włącz je w menu Ustawienia → Urządzenia oraz usługi → YAML Checker.', 'Encje YAML Checker z wynikiem skanu są wyłączone. Poproś administratora o ich włączenie.'] },
};
function ycStateText(hass, state, pl) {
  const [admin, member] = YC_STATE_TEXTS[state][pl ? 'pl' : 'en'];
  return hass?.user?.is_admin === true && hass.user.is_active !== false ? admin : member || admin;
}
// The states the full card has a line for. The card works on its own, so a
// missing integration is no fault: only a check that needs it says so.
function ycFullState(hass) {
  const state = ycIntegration(hass);
  return ['not_loaded', 'disabled'].includes(state) || (state === 'starting' && (ycInstalled(hass) || ycPresence(hass) !== 'none')) ? state : null;
}
const ycNeedsIntegration = hass => { const state = ycIntegration(hass); return state === 'absent' || (state === 'unknown' && !ycInstalled(hass)); };
const ycNeedsText = pl => pl ? 'Do tego sprawdzenia potrzebna jest opcjonalna integracja YAML Checker.' : 'This check needs the optional YAML Checker integration.';
const ycLoaded = hass => ycIntegration(hass) === 'entities_off'
  || Object.values(ycEntities(hass) || {}).some(id => id && hass.states?.[id] && hass.states[id].state !== 'unavailable');
// Entities named in the card's own YAML that Home Assistant does not have.
function ycMissing(card) {
  const hass = card._hass;
  const missing = YC_LAYOUT_API.missingEntities(card._raw, hass);
  return missing.length ? YC_LAYOUT_API.missingEntityNotice(missing, { language: card._lang, admin: hass?.user?.is_admin === true }) : null;
}

// What every household member can read: the integration's entities only.
// Never a WebSocket call. errors = files with a YAML syntax error; warnings =
// files or includes the scan could not check; files = files whose syntax was
// checked; notCovered = files the scan knows of but did not check (null for a
// 5.3 integration, which checked top-level files only and reported no coverage).
// 5.4 with both the file count and the warnings sensor disabled looks like 5.3
// in the registry; only 5.4.3 and newer have the test notification action.
const ycBothCountsOff = (hass, index) => !index.files && !index.warnings && !!hass?.services?.[YC_DOMAIN]?.send_test_notification;
function ycSummaryData(hass) {
  const states = hass?.states || {};
  const index = ycEntities(hass);
  if (!index || !(index.errors || index.problem)) return { source: 'none' };
  const read = id => id ? ycCount(states[id]) : null;
  // 5.3 kept warnings and the file count as attributes of the issue sensor.
  const legacy = (index.errors && states[index.errors]?.attributes) || {};
  const problem = index.problem ? states[index.problem]?.state : undefined;
  const files = index.files ? states[index.files] : null;
  return { source: 'entities', errors: read(index.errors),
    warnings: index.warnings && states[index.warnings] ? read(index.warnings) : ycCountValue(legacy.warnings),
    files: files ? ycCount(files) : ycCountValue(legacy.files_scanned),
    notCovered: ycCountValue(files?.attributes?.files_not_covered),
    // Something that was not read may name further files.
    unlisted: files?.attributes?.list_incomplete === true,
    // A 5.3 integration reports no coverage: it checked top-level files only.
    // (5.4 with the file count disabled still has its warnings sensor.)
    topOnly: ycCountValue(files?.attributes?.files_not_covered) === null && !(index.warnings && !index.files)
      && !ycBothCountsOff(hass, index),
    bothOff: ycBothCountsOff(hass, index),
    secretUses: ycCountValue(files?.attributes?.secret_uses) || 0,
    problem: problem === 'on' ? true : problem === 'off' ? false : null,
    checked: index.lastChecked ? ycIsoTime(states[index.lastChecked]?.state) : null };
}
function ycPlural(count, pl, forms) {
  if (!pl) return `${count} ${count === 1 ? forms[0] : forms[1]}`;
  const few = count % 10 >= 2 && count % 10 <= 4 && !(count % 100 >= 12 && count % 100 <= 14);
  return `${count} ${count === 1 ? forms[0] : few ? forms[1] : forms[2]}`;
}
// Time of the last scan in the user's HA time settings; a date is added when
// it is more than 20 hours away.
const ycClockTexts = new Map();
function ycClock(hass, stamp, now = Date.now()) {
  const locale = hass?.locale;
  const key = JSON.stringify([stamp, locale?.language || hass?.language, locale?.time_format, locale?.time_zone, hass?.config?.time_zone,
    Math.abs(now - new Date(stamp).getTime()) > 20 * 3600000]);
  let text = ycClockTexts.get(key);
  if (text === undefined) {
    if (ycClockTexts.size >= 50) ycClockTexts.clear();
    ycClockTexts.set(key, text = ycClockText(hass, stamp, now));
  }
  return text;
}
function ycClockText(hass, stamp, now) {
  const date = new Date(stamp);
  if (!Number.isFinite(date.getTime())) return '';
  const options = { hour: '2-digit', minute: '2-digit' };
  const format = hass?.locale?.time_format;
  if (format === '12') options.hourCycle = 'h12';
  else if (format === '24') options.hourCycle = 'h23';
  if (Math.abs(now - date.getTime()) > 20 * 3600000) { options.day = 'numeric'; options.month = 'short'; }
  const zone = hass?.locale?.time_zone === 'local' ? null : hass?.config?.time_zone;
  const language = hass?.locale?.language || hass?.language || 'en';
  // A 12-hour clock shows "9:05 AM", not "09:05 AM" (5.4.3).
  try {
    const cycle = new Intl.DateTimeFormat(language, { hour: 'numeric', ...(options.hourCycle ? { hourCycle: options.hourCycle } : {}) }).resolvedOptions().hourCycle;
    if (cycle === 'h11' || cycle === 'h12') options.hour = 'numeric';
  } catch (_) { /* keep two digits */ }
  for (const attempt of [{ ...options, ...(zone ? { timeZone: zone } : {}) }, options]) {
    try { return new Intl.DateTimeFormat(language, attempt).format(date); } catch (_) { /* next attempt */ }
  }
  return '';
}
const YC_WORDS = {
  en: { name: 'YAML Checker', loading: 'Loading…', unavailable: 'Unavailable', disabled: 'Disabled', stateLines: { starting: 'Home Assistant is starting', not_loaded: 'YAML Checker is not loaded', disabled: 'YAML Checker is disabled', absent: 'The integration is not set up', entities_off: 'Its entities are disabled' }, notSetUp: 'Not set up', notSetUpSpoken: 'the YAML Checker integration is not set up',
    notChecked: 'Not checked yet', notCheckedSpoken: 'no file scan yet', noData: 'No data', noDataSpoken: 'scan result not available',
    noErrors: 'No errors', noErrorsSpoken: 'no YAML errors',
    partial: 'Partial check', partialSpoken: 'no YAML errors in the checked files, the check is not complete',
    nothing: 'Not checked', nothingSpoken: 'no file was checked',
    errors: n => ycPlural(n, false, ['error', 'errors']), errorsSpoken: n => ycPlural(n, false, ['file with a YAML error', 'files with a YAML error']),
    problem: 'YAML error',
    secrets: 'secrets not checked',
    warnings: n => ycPlural(n, false, ['warning', 'warnings']), warningsSpoken: n => ycPlural(n, false, ['file could not be checked', 'files could not be checked']),
    files: n => ycPlural(n, false, ['file', 'files']), filesSpoken: n => `${ycPlural(n, false, ['file', 'files'])} checked`,
    filesOf: (n, total) => `${n} of ${ycPlural(total, false, ['file', 'files'])}`,
    filesOfSpoken: (n, total) => `${n} of ${ycPlural(total, false, ['file', 'files'])} checked`,
    filesTop: n => ycPlural(n, false, ['top-level file', 'top-level files']),
    filesTopSpoken: n => `${ycPlural(n, false, ['top-level file', 'top-level files'])} checked, included files not checked`,
    filesSome: n => `${ycPlural(n, false, ['file', 'files'])}, list incomplete`,
    filesSomeSpoken: n => `${ycPlural(n, false, ['file', 'files'])} checked, the full list of files is not known`,
    checked: 'checked' },
  pl: { name: 'YAML Checker', loading: 'Wczytywanie…', unavailable: 'Niedostępna', disabled: 'Wyłączony', stateLines: { starting: 'Home Assistant się uruchamia', not_loaded: 'YAML Checker nie jest załadowany', disabled: 'YAML Checker jest wyłączony', absent: 'Integracja nie jest skonfigurowana', entities_off: 'Jego encje są wyłączone' }, notSetUp: 'Brak integracji', notSetUpSpoken: 'integracja YAML Checker nie jest skonfigurowana',
    notChecked: 'Jeszcze nie sprawdzono', notCheckedSpoken: 'jeszcze nie skanowano plików', noData: 'Brak danych', noDataSpoken: 'wynik skanu jest niedostępny',
    noErrors: 'Bez błędów', noErrorsSpoken: 'bez błędów YAML',
    partial: 'Niepełny skan', partialSpoken: 'w sprawdzonych plikach nie ma błędów YAML, skan jest niepełny',
    nothing: 'Nie sprawdzono', nothingSpoken: 'nie sprawdzono żadnego pliku',
    errors: n => ycPlural(n, true, ['błąd', 'błędy', 'błędów']), errorsSpoken: n => `${ycPlural(n, true, ['plik', 'pliki', 'plików'])} z błędem YAML`,
    problem: 'błąd YAML',
    secrets: 'sekretów nie sprawdzono',
    warnings: n => ycPlural(n, true, ['ostrzeżenie', 'ostrzeżenia', 'ostrzeżeń']), warningsSpoken: n => `${ycPlural(n, true, ['plik', 'pliki', 'plików'])} bez sprawdzenia`,
    files: n => ycPlural(n, true, ['plik', 'pliki', 'plików']), filesSpoken: n => `sprawdzono ${ycPlural(n, true, ['plik', 'pliki', 'plików'])}`,
    // "z N" takes the genitive: z 1 pliku, z 59 plików.
    filesOf: (n, total) => `${n} z ${total} ${total === 1 ? 'pliku' : 'plików'}`,
    filesOfSpoken: (n, total) => `sprawdzono ${n} z ${total} ${total === 1 ? 'pliku' : 'plików'}`,
    filesTop: n => ycPlural(n, true, ['plik główny', 'pliki główne', 'plików głównych']),
    filesTopSpoken: n => `sprawdzono ${ycPlural(n, true, ['plik główny', 'pliki główne', 'plików głównych'])}, bez plików dołączanych`,
    filesSome: n => `${ycPlural(n, true, ['plik', 'pliki', 'plików'])}, lista niepełna`,
    filesSomeSpoken: n => `sprawdzono ${ycPlural(n, true, ['plik', 'pliki', 'plików'])}, pełna lista plików nie jest znana`,
    checked: 'sprawdzono' },
};
// One summary for the button, tile and compact sizes. The value is the number
// of files with a YAML syntax error, the only reason for red. Files or
// includes the scan could not check are warnings: a separate amber part, never
// added to the errors. The file count says how much was checked: "59 files"
// only when the whole include graph was checked, "57 of 59 files" otherwise.
// Green only for a complete check without errors or warnings; a partial one
// stays neutral, because "No errors" over part of the configuration is not a
// clean bill of health. `detail` is the full breakdown (aria-label and
// tooltip); `short` is the narrow (<=140 px) value: the tool icon in the state
// colour and the number.
function ycSummary(hass, options = {}) {
  const w = YC_WORDS[ycLanguage(hass)];
  const name = w.name;
  const actions = Array.isArray(options.actions) ? options.actions : [];
  const idleIcon = 'mdi:file-code-outline';
  if (!hass?.states) return { icon: idleIcon, name, value: w.loading, secondary: '', parts: [], state: 'idle', actions: [], detail: w.loading, short: { text: '…', icon: idleIcon } };
  const integration = ycIntegration(hass);
  if (integration === 'asking' || integration === 'unknown') {
    const value = integration === 'asking' ? w.loading : w.noData;
    return { icon: idleIcon, name, value, secondary: '', parts: [], state: 'idle', actions: [], detail: integration === 'asking' ? w.loading : w.noDataSpoken, short: { text: integration === 'asking' ? '…' : '—', icon: idleIcon } };
  }
  if (integration) {
    // Compact has room for the whole sentence. Check now works only when the integration runs.
    const broken = integration === 'not_loaded', icon = broken ? 'mdi:alert-circle-outline' : idleIcon;
    const detail = ycStateText(hass, integration, ycLanguage(hass) === 'pl');
    const parts = options.compact ? [] : [{ kind: broken ? 'error' : 'info', text: w.stateLines[integration] }];
    const value = { starting: w.loading, not_loaded: w.unavailable, disabled: w.disabled, absent: w.notSetUp, entities_off: w.noData }[integration];
    return { icon, name, value, secondary: parts.map(part => part.text).join(''), notice: detail, parts, stateLine: parts.length > 0, state: broken ? 'error' : 'idle',
      actions: integration === 'entities_off' ? actions : [], detail, short: { text: integration === 'starting' ? '…' : '—', icon } };
  }
  const data = ycSummaryData(hass);
  if (data.source === 'none') {
    return { icon: idleIcon, name, value: w.notSetUp, secondary: '', parts: [], state: 'idle', actions, detail: w.notSetUpSpoken, short: { text: '—', icon: idleIcon } };
  }
  const { errors, warnings, files, notCovered, topOnly, bothOff, unlisted } = data;
  const failing = errors !== null ? errors > 0 : data.problem === true;
  const clock = data.checked ? ycClock(hass, data.checked) : '';
  if (errors === null && data.problem === null && !clock) {
    // Unknown until the first scan (or unavailable): nothing is claimed.
    const unknown = !data.checked && data.files === null;
    return { icon: idleIcon, name, value: unknown ? w.notChecked : w.noData, secondary: '', parts: [], state: 'idle', actions,
      detail: unknown ? w.notCheckedSpoken : w.noDataSpoken, short: { text: '—', icon: idleIcon } };
  }
  // "No errors" is never said about something the scan did not check.
  const unchecked = errors === 0 && (files === 0 || warnings > 0 || notCovered > 0 || topOnly || unlisted);
  const clean = files === 0 ? [w.nothing, w.nothingSpoken] : unchecked ? [w.partial, w.partialSpoken] : [w.noErrors, w.noErrorsSpoken];
  const value = errors !== null ? (errors > 0 ? w.errors(errors) : clean[0]) : failing ? w.problem : w.noData;
  const parts = [], spoken = [errors !== null ? (errors > 0 ? w.errorsSpoken(errors) : clean[1]) : failing ? w.problem : w.noDataSpoken];
  if (warnings > 0) { parts.push({ kind: 'warn', text: w.warnings(warnings) }); spoken.push(w.warningsSpoken(warnings)); }
  // Coverage: complete (every file of the include graph checked), partial, or
  // unknown (a 5.3 integration: top-level files only).
  const complete = files !== null && notCovered === 0 && !unlisted;
  if (files !== null) {
    const [text, said] = topOnly ? [w.filesTop(files), w.filesTopSpoken(files)]
      : unlisted ? [w.filesSome(files), w.filesSomeSpoken(files)]
      : notCovered === null ? [bothOff ? w.files(files) : w.filesSpoken(files), bothOff ? w.files(files) : w.filesSpoken(files)]
      : notCovered > 0 ? [w.filesOf(files, files + notCovered), w.filesOfSpoken(files, files + notCovered)]
        : [w.files(files), w.filesSpoken(files)];
    parts.push({ kind: 'info', text }); spoken.push(said);
  }
  if (clock) { parts.push({ kind: 'info', text: `${w.checked} ${clock}` }); spoken.push(`${w.checked} ${clock}`); }
  // The scan never opens secrets.yaml, whatever the verdict says.
  if (data.secretUses > 0) spoken.push(w.secrets);
  const state = failing ? 'error' : warnings > 0 ? 'warn' : errors === 0 && complete ? 'ok' : 'idle';
  const icon = state === 'error' ? 'mdi:file-alert-outline' : state === 'warn' ? 'mdi:file-question-outline' : state === 'ok' ? 'mdi:file-check-outline' : idleIcon;
  // Narrow cards show the number the state is about: errors, or warnings when
  // only warnings are left; never a sum of the two.
  const shortNumber = state === 'warn' ? warnings : errors;
  const short = { text: unchecked && state !== 'warn' ? '?' : shortNumber !== null ? String(shortNumber) : '—', icon };
  return { icon, name, value, secondary: parts.map(part => part.text).join(' · '), parts, state, actions, detail: spoken.join(', '), short };
}
// A missing entity of the card's YAML: the whole sentence in Compact; a button
// or tile has one line for it and the sentence in the tooltip and label.
function ycSummaryWithMissing(summary, missing, compact) {
  if (!missing) return summary;
  const state = summary.state === 'error' ? 'error' : 'warn', detail = `${summary.detail}. ${missing.long}`;
  if (compact) return { ...summary, state, detail, notice: [summary.notice, missing.long].filter(Boolean).join(' ') };
  return { ...summary, state, detail, stateLine: false, secondary: missing.line, parts: [{ kind: 'warn', text: missing.line }] };
}
// Decorates the module's summary markup: the full breakdown as aria-label and
// tooltip, the secondary parts as separate items (a part that does not fit is
// dropped whole, from the right) and the narrow value.
function ycDecorateSmall(host, summary, name) {
  // A narrow compact card shows "YAML", so it is clear what "No errors" is about.
  if (!name) host.querySelector('.hat-l[data-variant=compact] .hat-l-name')?.setAttribute('data-yc-short', 'YAML');
  const open = host.querySelector('[data-hat-open]');
  const label = `${name || summary.name}: ${summary.detail}`;
  if (open) { open.setAttribute('aria-label', label); open.setAttribute('title', label); }
  const doc = host.ownerDocument;
  const fill = (node, parts) => {
    if (!node || !parts.length) return;
    node.classList.add('yc-parts');
    node.replaceChildren(...parts.map(part => {
      const span = doc.createElement('span');
      span.className = 'yc-part'; span.dataset.kind = part.kind; span.textContent = part.text; span.title = part.text;
      return span;
    }));
  };
  const line = host.querySelector('.hat-l-line');
  const secondary = line?.querySelector('.hat-l-secondary');
  if (secondary) { line.classList.add('yc-line'); fill(secondary, summary.parts); }
  fill(host.querySelector('.hat-l-summary'), summary.parts);
  const valueNode = line?.querySelector('.hat-l-value');
  if (valueNode && summary.short) {
    const short = doc.createElement('span');
    short.className = 'yc-v-short';
    short.setAttribute('aria-hidden', 'true');
    if (summary.short.icon) { const icon = doc.createElement('ha-icon'); icon.setAttribute('icon', summary.short.icon); short.append(icon); }
    short.append(doc.createTextNode(summary.short.text));
    valueNode.after(short);
  }
}

/**
 * HA YAML Checker v5.4.4
 * Advanced YAML validator for Home Assistant configuration files.
 * Part of HA Tools Panel - Debug category
 * Author: Jeff (AI) for MacSiem
 *
 * v3.0 Features:
 *  - Tab 1: HA Config Check — trigger HA built-in validation
 *  - Tab 2: Entity Validator — scan automations for broken entity refs
 *  - Tab 3: File Scanner — status of key YAML files + HA system info
 *  - Tab 4: Paste & Validate — client-side YAML linting with HA-specific rules
 *  - Tab 5: Template Tester — test Jinja2 templates via HA template API
 *  - Tab 6: Common Issues — reference & gotchas
 */

/* ===== HA Tools split — inline shared infrastructure ===== */
// Bento Design System CSS (inline copy — keeps tool standalone)
const haToolsBentoCSS = `
/* ═══════════════════════════════════════════════
   HA Tools — Bento Design System v2.0 (Premium)
   ═══════════════════════════════════════════════ */

/* keyboard a11y */
:focus-visible { outline: 2px solid var(--bento-primary, #6366f1); outline-offset: 2px; border-radius: 3px; }

:host {
  /* Brand palette — diamond top, gradient-friendly */
  --bento-primary: #6366f1;
  --bento-primary-2: #8b5cf6;
  --bento-primary-3: #ec4899;
  --bento-primary-hover: #4f46e5;
  --bento-primary-light: rgba(99, 102, 241, 0.08);
  --bento-primary-glow: rgba(99, 102, 241, 0.35);
  --bento-success: #10B981;
  --bento-success-light: rgba(16, 185, 129, 0.10);
  --bento-success-border: rgba(16, 185, 129, 0.25);
  --bento-error: #EF4444;
  --bento-error-light: rgba(239, 68, 68, 0.10);
  --bento-error-border: rgba(239, 68, 68, 0.25);
  --bento-warning: #F59E0B;
  --bento-warning-light: rgba(245, 158, 11, 0.10);
  --bento-warning-border: rgba(245, 158, 11, 0.25);
  --bento-info: #06b6d4;
  --bento-info-light: rgba(6, 182, 212, 0.10);
  --bento-info-border: rgba(6, 182, 212, 0.25);

  /* Theme */
  --bento-bg:     var(--primary-background-color, #fafaf9);
  --bento-bg-2:   var(--card-background-color, #f5f5f4);
  --bento-card:   var(--card-background-color, #ffffff);
  --bento-glass:  rgba(255, 255, 255, 0.7);
  --bento-border: var(--divider-color, #e7e5e4);
  --bento-border-strong: rgba(0, 0, 0, 0.08);
  --bento-text:           var(--primary-text-color,   #0c0a09);
  --bento-text-secondary: var(--secondary-text-color, #57534e);
  --bento-text-muted:     var(--disabled-text-color,  #a8a29e);

  /* Radii */
  --bento-radius-xs: 8px;
  --bento-radius-sm: 12px;
  --bento-radius-md: 18px;
  --bento-radius-lg: 24px;
  --bento-radius-pill: 999px;

  /* Shadows — modern, layered */
  --bento-shadow-sm: 0 1px 2px rgba(0,0,0,0.04), 0 1px 3px rgba(0,0,0,0.02);
  --bento-shadow-md: 0 4px 12px rgba(0,0,0,0.05), 0 2px 6px rgba(0,0,0,0.03);
  --bento-shadow-lg: 0 24px 48px -12px rgba(0,0,0,0.10), 0 12px 24px -8px rgba(0,0,0,0.05);
  --bento-shadow-glow: 0 0 0 1px rgba(99,102,241,0.15), 0 8px 32px -8px rgba(99,102,241,0.25);

  /* Gradients */
  --bento-grad-primary: linear-gradient(135deg, #6366f1, #8b5cf6);
  --bento-grad-rainbow: linear-gradient(135deg, #6366f1 0%, #8b5cf6 50%, #ec4899 100%);
  --bento-grad-success: linear-gradient(135deg, #10b981, #34d399);
  --bento-grad-error:   linear-gradient(135deg, #ef4444, #f87171);
  --bento-grad-warning: linear-gradient(135deg, #f59e0b, #fbbf24);

  /* Motion */
  --bento-trans-fast: 0.15s cubic-bezier(0.4, 0, 0.2, 1);
  --bento-trans:      0.25s cubic-bezier(0.4, 0, 0.2, 1);
  --bento-trans-slow: 0.4s cubic-bezier(0.4, 0, 0.2, 1);

  /* Typography */
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", system-ui, sans-serif;
  font-feature-settings: "cv11" 1, "ss01" 1;
  letter-spacing: -0.01em;
  display: block;
  color: var(--bento-text);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

/* ── Dark mode ───────────────────────────────── */
:host(.bento-dark) {
    --bento-bg:     var(--primary-background-color, #0a0a0f);
    --bento-bg-2:   var(--card-background-color,    #111119);
    --bento-card:   var(--card-background-color,    #16161f);
    --bento-glass:  rgba(22, 22, 31, 0.7);
    --bento-border: var(--divider-color,            #27272f);
    --bento-border-strong: rgba(255, 255, 255, 0.08);
    --bento-text:           var(--primary-text-color,   #fafaf9);
    --bento-text-secondary: var(--secondary-text-color, #d6d3d1);
    --bento-text-muted:     var(--disabled-text-color,  #78716c);
    --bento-primary:        #818cf8;
    --bento-primary-2:      #a78bfa;
    --bento-primary-3:      #f472b6;
    --bento-primary-light:  rgba(129, 140, 248, 0.12);
    --bento-primary-glow:   rgba(129, 140, 248, 0.45);
    --bento-success: #34d399;
    --bento-success-light:  rgba(52, 211, 153, 0.12);
    --bento-success-border: rgba(52, 211, 153, 0.30);
    --bento-error:   #f87171;
    --bento-error-light:    rgba(248, 113, 113, 0.12);
    --bento-error-border:   rgba(248, 113, 113, 0.30);
    --bento-warning: #fbbf24;
    --bento-warning-light:  rgba(251, 191, 36, 0.12);
    --bento-warning-border: rgba(251, 191, 36, 0.30);
    --bento-info:    #22d3ee;
    --bento-info-light:     rgba(34, 211, 238, 0.12);
    --bento-info-border:    rgba(34, 211, 238, 0.30);
    --bento-shadow-sm: 0 1px 2px rgba(0,0,0,0.4);
    --bento-shadow-md: 0 4px 12px rgba(0,0,0,0.4), 0 2px 6px rgba(0,0,0,0.2);
    --bento-shadow-lg: 0 24px 48px -12px rgba(0,0,0,0.6), 0 12px 24px -8px rgba(0,0,0,0.3);
    --bento-shadow-glow: 0 0 0 1px rgba(129,140,248,0.2), 0 8px 32px -8px rgba(129,140,248,0.5);
    --bento-grad-primary: linear-gradient(135deg, #818cf8, #a78bfa);
    --bento-grad-rainbow: linear-gradient(135deg, #818cf8, #a78bfa 50%, #f472b6);
    color-scheme: dark !important;
  }
:host(.bento-dark) .card, :host(.bento-dark) .card-container, :host(.bento-dark) .main-card, :host(.bento-dark) .panel-card {
    background: var(--bento-card) !important; color: var(--bento-text) !important; border-color: var(--bento-border) !important;
  }
:host(.bento-dark) input, :host(.bento-dark) select, :host(.bento-dark) textarea { background: var(--bento-bg-2); color: var(--bento-text); border-color: var(--bento-border); }
:host(.bento-dark) table th { background: var(--bento-bg-2); color: var(--bento-text-secondary); border-color: var(--bento-border); }
:host(.bento-dark) table td { color: var(--bento-text); border-color: var(--bento-border); }
:host(.bento-dark) pre, :host(.bento-dark) code { background: #1e1e2e !important; color: #e2e8f0 !important; }

/* ── Reset & motion preferences ──────────────── */
* { box-sizing: border-box; }
@media (prefers-reduced-motion: reduce) { * { animation-duration: 0s !important; transition-duration: 0s !important; } }

/* ── Main Card Wrapper ───────────────────────── */
.card {
  background: var(--bento-card);
  border: 1px solid var(--bento-border);
  border-radius: var(--bento-radius-md);
  box-shadow: var(--bento-shadow-md);
  color: var(--bento-text);
  font-family: "Inter", -apple-system, BlinkMacSystemFont, sans-serif;
  position: relative;
  transition: box-shadow var(--bento-trans), border-color var(--bento-trans);
}

/* ── Header ──────────────────────────────────── */
.header {
  padding: 20px 24px 0;
  display: flex; align-items: center; gap: 12px;
}
.header-icon { font-size: 24px; }
.header-title {
  font-size: 18px; font-weight: 700; letter-spacing: -0.02em;
  color: var(--bento-text);
}
.header-badge {
  margin-left: auto;
  background: var(--bento-grad-primary); color: #fff;
  font-size: 11px; padding: 4px 10px; border-radius: var(--bento-radius-pill);
  font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase;
  box-shadow: 0 4px 14px -2px var(--bento-primary-glow);
}
.content { padding: 20px 24px 24px; }

/* ── Tabs (modern pill style) ────────────────── */
.tabs, .tab-bar, .tab-nav, .tab-header {
  display: flex !important; gap: 4px !important;
  padding: 4px !important;
  background: var(--bento-bg-2) !important;
  border-radius: var(--bento-radius-pill) !important;
  margin-bottom: 20px !important;
  overflow: visible !important;
  -webkit-overflow-scrolling: touch !important;
  flex-wrap: wrap !important; border-bottom: 0 !important;
  width: 100%; max-width: 100%; box-sizing: border-box;
}
.tab, .tab-btn, .tab-button, .dtab {
  padding: 8px 16px !important;
  border: none !important; background: transparent !important; cursor: pointer !important;
  font-size: 13px !important; font-weight: 600 !important;
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, system-ui, sans-serif !important;
  color: var(--bento-text-secondary) !important;
  border-radius: var(--bento-radius-pill) !important;
  margin-bottom: 0 !important;
  transition: all var(--bento-trans) !important;
  white-space: normal !important; flex: 1 1 auto !important; text-align: center !important; min-height: 44px !important;
  letter-spacing: -0.005em !important;
}
.tab:hover, .tab-btn:hover, .tab-button:hover, .dtab:hover {
  color: var(--bento-text) !important;
  background: var(--bento-card) !important;
}
.tab.active, .tab-btn.active, .tab-button.active, .dtab.active {
  background: var(--bento-card) !important;
  color: var(--bento-primary) !important;
  box-shadow: var(--bento-shadow-sm) !important;
  font-weight: 700 !important;
}
.tab-content { display: block; }
.tab-content.active { animation: bentoFadeIn 0.35s cubic-bezier(0.4, 0, 0.2, 1); }
@keyframes bentoFadeIn {
  from { opacity: 0; transform: translateY(8px); }
  to   { opacity: 1; transform: translateY(0); }
}

/* ── Stat / KPI cards (premium) ──────────────── */
.stat-card, .stat-item, .metric-card, .kpi-card {
  background: var(--bento-bg-2) !important;
  border: 1px solid var(--bento-border) !important;
  border-radius: var(--bento-radius-sm) !important;
  padding: 18px !important;
  text-align: left !important;
  transition: transform var(--bento-trans), box-shadow var(--bento-trans), border-color var(--bento-trans);
  position: relative; overflow: hidden;
}
.stat-card::before, .metric-card::before, .kpi-card::before {
  content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px;
  background: var(--bento-grad-primary);
  opacity: 0; transition: opacity var(--bento-trans);
}
.stat-card:hover, .stat-item:hover, .metric-card:hover, .kpi-card:hover {
  transform: translateY(-2px); box-shadow: var(--bento-shadow-lg); border-color: var(--bento-primary-light);
}
.stat-card:hover::before, .metric-card:hover::before, .kpi-card:hover::before { opacity: 1; }
.stat-icon { font-size: 22px; margin-bottom: 6px; opacity: 0.85; }
.stat-value, .stat-val, .metric-value, .kpi-val {
  font-size: 26px; font-weight: 800; line-height: 1.1;
  letter-spacing: -0.02em; color: var(--bento-text);
  font-feature-settings: "tnum" 1;
}
.stat-label, .stat-lbl, .metric-label, .kpi-lbl {
  font-size: 11px; color: var(--bento-text-secondary);
  margin-top: 4px; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 600;
}
.stat-num {
  font-size: 24px; font-weight: 800; color: var(--bento-primary);
  font-feature-settings: "tnum" 1; letter-spacing: -0.02em;
}
.stat-sub { font-size: 12px; color: var(--bento-text-muted); font-weight: 500; }

/* ── Overview grid ───────────────────────────── */
.overview-grid, .stats-grid, .summary-grid, .stat-cards, .kpi-grid, .metrics-grid {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 12px; margin-bottom: 20px;
}

/* ── Section headers ─────────────────────────── */
.section-header, .section-title {
  display: flex; align-items: center; justify-content: space-between;
  position: relative; padding-left: 12px;
  font-size: 12px; font-weight: 700; color: var(--bento-text-secondary);
  text-transform: uppercase; letter-spacing: 0.08em;
  margin: 16px 0 10px;
}
.section-header::before, .section-title::before {
  content: ""; width: 4px; height: 4px; border-radius: 50%; background: var(--bento-primary);
  position: absolute; left: 0; top: 50%; transform: translateY(-50%); flex-shrink: 0;
}

/* ── Loading / Empty / Info ──────────────────── */
.loading-bar {
  height: 3px; border-radius: var(--bento-radius-pill);
  background: linear-gradient(90deg, var(--bento-primary), var(--bento-primary-2), transparent);
  background-size: 200% 100%;
  animation: bentoLoad 1.5s linear infinite; margin-bottom: 12px;
}
@keyframes bentoLoad { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

.empty-state, .no-data, .no-results {
  text-align: center; color: var(--bento-text-secondary);
  padding: 40px 20px; font-size: 14px;
  background: var(--bento-bg-2); border-radius: var(--bento-radius-md);
  border: 1px dashed var(--bento-border);
}
.info-note, .tip-box {
  font-size: 13px; color: var(--bento-text-secondary);
  background: var(--bento-primary-light);
  border-radius: var(--bento-radius-sm); padding: 12px 14px;
  border-left: 3px solid var(--bento-primary); margin-top: 12px;
  line-height: 1.55;
}
.last-updated {
  font-size: 11px; color: var(--bento-text-muted);
  text-align: right; margin-top: 12px; font-feature-settings: "tnum" 1;
}

/* ── Buttons (premium) ───────────────────────── */
.refresh-btn {
  background: var(--bento-bg-2); border: 1px solid var(--bento-border);
  border-radius: var(--bento-radius-pill); padding: 6px 14px;
  font-size: 12px; color: var(--bento-text-secondary);
  cursor: pointer; font-weight: 600; transition: all var(--bento-trans);
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, system-ui, sans-serif;
}
.refresh-btn:hover {
  background: var(--bento-card); color: var(--bento-primary);
  border-color: var(--bento-primary); transform: translateY(-1px);
  box-shadow: var(--bento-shadow-sm);
}
.toggle-btn, .action-btn {
  background: var(--bento-grad-primary); border: none;
  border-radius: var(--bento-radius-xs); padding: 8px 16px;
  font-size: 13px; color: #fff; cursor: pointer; font-weight: 600;
  transition: all var(--bento-trans); font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, system-ui, sans-serif;
  letter-spacing: -0.005em;
  box-shadow: 0 4px 12px -2px var(--bento-primary-glow);
}
.toggle-btn:hover, .action-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 8px 20px -4px var(--bento-primary-glow);
}
.send-btn, .btn-primary {
  width: 100%;
  background: var(--bento-grad-primary); color: #fff;
  border: none; border-radius: var(--bento-radius-sm);
  padding: 12px 20px; font-size: 14px; font-weight: 700;
  cursor: pointer; font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, system-ui, sans-serif;
  letter-spacing: -0.01em;
  transition: all var(--bento-trans);
  box-shadow: 0 4px 14px -2px var(--bento-primary-glow);
}
.send-btn:hover, .btn-primary:hover {
  transform: translateY(-2px);
  box-shadow: 0 12px 28px -6px var(--bento-primary-glow);
}
.send-btn:active, .btn-primary:active { transform: translateY(0); }
.send-btn:disabled, .btn-primary:disabled {
  opacity: 0.5; cursor: not-allowed; transform: none; box-shadow: none;
}

/* ── Badges / Status (modern pill) ───────────── */
.badge, .status-badge, .tag, .chip {
  padding: 4px 12px; border-radius: var(--bento-radius-pill);
  font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; gap: 5px;
  letter-spacing: 0.04em; text-transform: uppercase;
  border: 1px solid;
}
.badge-ok, .badge-success { background: var(--bento-success-light); color: var(--bento-success); border-color: var(--bento-success-border); }
.badge-er, .badge-error   { background: var(--bento-error-light);   color: var(--bento-error);   border-color: var(--bento-error-border); }
.badge-warn, .badge-warning { background: var(--bento-warning-light); color: var(--bento-warning); border-color: var(--bento-warning-border); }
.badge-info { background: var(--bento-info-light); color: var(--bento-info); border-color: var(--bento-info-border); }

.count-badge {
  font-size: 11px; font-weight: 700; padding: 3px 10px;
  border-radius: var(--bento-radius-pill); display: inline-flex; align-items: center;
  font-feature-settings: "tnum" 1;
}
.error-badge { background: var(--bento-error-light); color: var(--bento-error); border: 1px solid var(--bento-error-border); }
.warn-badge  { background: var(--bento-warning-light); color: var(--bento-warning); border: 1px solid var(--bento-warning-border); }
.info-badge  { background: var(--bento-primary-light); color: var(--bento-primary); border: 1px solid var(--bento-border); }
.ok-badge    { background: var(--bento-success-light); color: var(--bento-success); border: 1px solid var(--bento-success-border); }

/* ── Tables (modern) ─────────────────────────── */
table { width: 100%; border-collapse: separate; border-spacing: 0; }
th {
  background: var(--bento-bg-2); color: var(--bento-text-secondary);
  font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em;
  padding: 12px 16px; text-align: left;
  border-bottom: 1px solid var(--bento-border);
}
th:first-child { border-top-left-radius: var(--bento-radius-sm); }
th:last-child  { border-top-right-radius: var(--bento-radius-sm); }
td {
  padding: 14px 16px; border-bottom: 1px solid var(--bento-border);
  color: var(--bento-text); font-size: 13px;
}
tr { transition: background var(--bento-trans-fast); }
tr:hover td { background: var(--bento-primary-light); }
tr:last-child td { border-bottom: 0; }

/* ── Forms / Inputs ──────────────────────────── */
input, select, textarea {
  padding: 10px 14px; border: 1.5px solid var(--bento-border);
  border-radius: var(--bento-radius-xs);
  background: var(--bento-card); color: var(--bento-text);
  font-size: 14px; font-family: "Inter", -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, system-ui, sans-serif;
  transition: all var(--bento-trans); outline: none;
  letter-spacing: -0.005em;
}
input:focus, select:focus, textarea:focus {
  border-color: var(--bento-primary);
  box-shadow: 0 0 0 4px var(--bento-primary-light);
}
input::placeholder, textarea::placeholder { color: var(--bento-text-muted); }

/* ── Code blocks ─────────────────────────────── */
code {
  background: var(--bento-bg-2); padding: 2px 6px;
  border-radius: 4px; font-size: 12px;
  font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, monospace;
  border: 1px solid var(--bento-border);
}
pre {
  background: #1e1e2e; color: #e2e8f0;
  padding: 16px; border-radius: var(--bento-radius-sm);
  font-size: 12.5px; overflow-x: auto; line-height: 1.65;
  white-space: pre-wrap; word-break: break-word;
  font-family: "JetBrains Mono", ui-monospace, monospace;
  box-shadow: var(--bento-shadow-md);
}

/* ── Grid layouts ────────────────────────────── */
.schedule-grid, .send-grid {
  display: grid; grid-template-columns: 1fr 1fr; gap: 12px;
}
.schedule-card, .send-card, .info-card {
  background: var(--bento-bg-2); border: 1px solid var(--bento-border);
  border-radius: var(--bento-radius-sm); padding: 16px;
  transition: all var(--bento-trans);
}
.schedule-card:hover, .send-card:hover, .info-card:hover {
  border-color: var(--bento-primary-light); transform: translateY(-1px);
  box-shadow: var(--bento-shadow-md);
}

/* ── Log entries ─────────────────────────────── */
.log-entry {
  display: flex; flex-wrap: wrap; align-items: flex-start;
  gap: 4px 8px; padding: 10px 12px;
  border-radius: var(--bento-radius-sm); margin-bottom: 6px;
  font-size: 12.5px; min-width: 0; overflow: hidden;
  border: 1px solid transparent; transition: all var(--bento-trans-fast);
}
.error-entry { background: var(--bento-error-light); border-color: var(--bento-error-border); }
.warn-entry  { background: var(--bento-warning-light); border-color: var(--bento-warning-border); }
.log-time { color: var(--bento-text-muted); font-feature-settings: "tnum" 1; flex-shrink: 0; font-family: "JetBrains Mono", monospace; }
.log-domain {
  font-weight: 700; flex-shrink: 1; min-width: 0; max-width: 100%;
  overflow: hidden; text-overflow: ellipsis; word-break: break-all;
}
.error-domain { color: var(--bento-error); }
.warn-domain  { color: var(--bento-warning); }
.log-msg {
  color: var(--bento-text-secondary); flex-basis: 100%;
  word-break: break-word; overflow-wrap: anywhere;
  white-space: pre-wrap; min-width: 0; line-height: 1.55;
}

/* ── Send status ─────────────────────────────── */
.send-status {
  padding: 12px 16px; border-radius: var(--bento-radius-sm);
  margin-top: 14px; font-size: 13px; font-weight: 600;
  text-align: center; letter-spacing: -0.005em;
  border: 1px solid;
}
.send-status.sending { background: var(--bento-primary-light); color: var(--bento-primary); border-color: var(--bento-border); }
.send-status.success { background: var(--bento-success-light); color: var(--bento-success); border-color: var(--bento-success-border); }
.send-status.error   { background: var(--bento-error-light);   color: var(--bento-error);   border-color: var(--bento-error-border); }

/* ── Scrollbar ───────────────────────────────── */
::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--bento-border); border-radius: var(--bento-radius-pill); border: 2px solid transparent; background-clip: content-box; }
::-webkit-scrollbar-thumb:hover { background: var(--bento-text-muted); background-clip: content-box; }

/* ── Animations ──────────────────────────────── */
@keyframes bentoSpin  { to { transform: rotate(360deg); } }
@keyframes bentoPulse { 0%,100% { opacity: 1; } 50% { opacity: .5; } }
@keyframes bentoSlideIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
@keyframes bentoStaggerIn { from { opacity: 0; transform: translateY(12px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }

/* Apply stagger to grids of stat-cards */
.stats-grid > *, .overview-grid > *, .summary-grid > * {
  animation: bentoStaggerIn 0.35s cubic-bezier(0.4, 0, 0.2, 1) both;
}
.stats-grid > *:nth-child(1)  { animation-delay: 0.02s; }
.stats-grid > *:nth-child(2)  { animation-delay: 0.06s; }
.stats-grid > *:nth-child(3)  { animation-delay: 0.10s; }
.stats-grid > *:nth-child(4)  { animation-delay: 0.14s; }
.stats-grid > *:nth-child(5)  { animation-delay: 0.18s; }
.stats-grid > *:nth-child(6)  { animation-delay: 0.22s; }

/* ── Mobile — 768 px ─────────────────────────── */
@media (max-width: 768px) {
  .content { padding: 16px; }
  .header { padding: 16px 16px 0; }
  .tabs { gap: 2px !important; padding: 3px !important; }
  .tab, .tab-button, .tab-btn { padding: 6px 12px !important; font-size: 12px !important; }
  .overview-grid, .stats-grid, .summary-grid, .stat-cards, .kpi-grid, .metrics-grid {
    grid-template-columns: repeat(2, 1fr); gap: 10px;
  }
  .stat-value, .stat-val, .kpi-val, .metric-val { font-size: 22px; }
  .stat-label, .stat-lbl, .kpi-lbl, .metric-lbl { font-size: 10px; }
  .send-grid, .schedule-grid { grid-template-columns: 1fr; }
  .log-entry { flex-wrap: wrap; gap: 2px 6px; padding: 8px 10px; }
  .log-domain { max-width: 60%; font-size: 11.5px; }
  .log-msg { flex-basis: 100%; max-width: 100%; font-size: 11.5px; }
  pre { padding: 12px; font-size: 11.5px; }
  h2 { font-size: 18px; }
  h3 { font-size: 15px; }
  table { font-size: 12.5px; }
  th, td { padding: 10px 12px; }
}
@media (max-width: 480px) {
  .tabs { gap: 1px !important; padding: 2px !important; }
  .tab, .tab-button, .tab-btn { padding: 5px 10px !important; font-size: 11px !important; }
  .overview-grid, .stats-grid, .summary-grid { grid-template-columns: 1fr 1fr; }
  .stat-value, .stat-val, .kpi-val { font-size: 18px; }
}
`;


// Card-local presentation only: current navigation is the sole source of picker options.
// Full re-renders (user, connection or language change) rebuild the shadow
// DOM. Keep what the person was doing: focus and text selection, open
// <details> and the scroll position of inner scroll containers. Elements are
// matched by id, then data-tab/data-tpl, then tag and stable classes + index.
function _viewKey(root, el) {
  if (el.id) return { id: el.id };
  for (const attr of ['data-tab', 'data-tpl']) {
    const value = el.getAttribute(attr);
    if (value != null) {
      const sel = el.tagName.toLowerCase() + '[' + attr + ']';
      return { sel, index: [...root.querySelectorAll(sel)].filter(item => item.getAttribute(attr) === value).indexOf(el), attr, value };
    }
  }
  const sel = el.tagName.toLowerCase() + [...el.classList].filter(c => c !== 'active' && /^[\w-]+$/.test(c)).map(c => '.' + c).join('');
  return { sel, index: [...root.querySelectorAll(sel)].indexOf(el) };
}
function _viewFind(root, key) {
  if (!key) return null;
  if (key.id) return root.getElementById(key.id);
  let list = [...root.querySelectorAll(key.sel)];
  if (key.attr) list = list.filter(item => item.getAttribute(key.attr) === key.value);
  return list[key.index] || null;
}
function _captureViewState(root) {
  if (!root?.querySelector('.card')) return null;
  const state = { focus: null, scroll: [], details: [] };
  const active = root.activeElement;
  if (active && !active.closest('[data-ha-tools-export]')) {
    state.focus = { key: _viewKey(root, active) };
    if (typeof active.selectionStart === 'number' && typeof active.setSelectionRange === 'function') {
      state.focus.selection = [active.selectionStart, active.selectionEnd, active.selectionDirection];
    }
  }
  for (const el of root.querySelectorAll('*')) {
    if (el.closest('[data-ha-tools-export]')) continue;
    if (el.scrollTop || el.scrollLeft) state.scroll.push([_viewKey(root, el), el.scrollTop, el.scrollLeft]);
    if (el.tagName === 'DETAILS') state.details.push([_viewKey(root, el), el.open]);
  }
  return state;
}
function _restoreViewState(root, state, restoreFocus) {
  if (!state) return;
  for (const [key, open] of state.details) {
    const el = _viewFind(root, key);
    if (el && el.tagName === 'DETAILS' && el.open !== open) el.open = open;
  }
  if (restoreFocus && state.focus) {
    const el = _viewFind(root, state.focus.key);
    if (el && typeof el.focus === 'function') {
      el.focus({ preventScroll: true });
      if (state.focus.selection && typeof el.setSelectionRange === 'function') {
        try { el.setSelectionRange(...state.focus.selection); } catch (_) {}
      }
    }
  }
  for (const [key, top, left] of state.scroll) {
    const el = _viewFind(root, key);
    if (el) { el.scrollTop = top; el.scrollLeft = left; }
  }
}
function _rememberTabFocus(card) {
  const active = card.shadowRoot?.activeElement;
  if (active?.id === 'ha-tools-tab-picker') return { picker: true };
  if (active?.closest('.tabs') && active.dataset.tab) return { tab: active.dataset.tab };
  return null;
}
function _bindResponsiveTabs(card, restoreFocus = null) {
  const root = card.shadowRoot;
  const nav = root?.querySelector('.tabs');
  if (!nav) { card._tabResizeObserver?.disconnect(); card._tabResizeObserver = null; card.removeAttribute('data-responsive-tabs-observed'); return; }
  let label = root.querySelector('.ht-tab-picker');
  if (!label) {
    label = card.ownerDocument.createElement('div');
    label.className = 'ht-tab-picker';
    const text = card.ownerDocument.createElement('label'); text.htmlFor = 'ha-tools-tab-picker'; label.append(text);
    const select = card.ownerDocument.createElement('select');
    select.id = 'ha-tools-tab-picker'; label.append(select); nav.before(label);
    select.addEventListener('change', () => {
      const currentNav = root.querySelector('.tabs');
      const button = Array.from(currentNav?.querySelectorAll('button[data-tab]') || [])
        .find(item => item.dataset.tab === select.value && !item.disabled && !item.hidden);
      // Reuse the exact existing navigation/action path, including its guards.
      if (button) button.click();
      _bindResponsiveTabs(card);
    });
  }
  label.classList.toggle('compact-hidden', nav.classList.contains('compact-hidden'));
  label.firstElementChild.textContent = card._lang === 'pl' ? 'Zakładka' : 'Tab';
  const select = label.querySelector('select');
  const buttons = Array.from(nav.querySelectorAll('button[data-tab]')).filter(button => !button.hidden && !button.disabled);
  const options = Array.from(select.options);
  if (options.length !== buttons.length || buttons.some((button, index) => options[index]?.value !== button.dataset.tab)) {
    select.replaceChildren(...buttons.map(button => {
      const option = card.ownerDocument.createElement('option'); option.value = button.dataset.tab; return option;
    }));
  }
  buttons.forEach((button, index) => { select.options[index].textContent = button.getAttribute('aria-label') || button.textContent.trim(); });
  const selected = buttons.find(button => button.classList.contains('active'));
  select.value = selected?.dataset.tab || '';
  const applyWidth = width => {
    const currentNav = root.querySelector('.tabs'), currentLabel = root.querySelector('.ht-tab-picker');
    if (!currentNav || !currentLabel) return;
    const input = currentLabel.querySelector('select');
    const active = root.activeElement;
    const narrow = width < 280;
    const fromTab = currentNav.contains(active), fromPicker = active === input;
    currentNav.hidden = narrow; currentLabel.hidden = !narrow;
    if (narrow && fromTab) input.focus({ preventScroll: true });
    else if (!narrow && fromPicker) currentNav.querySelector('button.active')?.focus({ preventScroll: true });
  };
  if (card._tabContainerWidth == null) {
    const style = getComputedStyle(card);
    card._tabContainerWidth = card.getBoundingClientRect().width
      - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)
      - (parseFloat(style.borderLeftWidth) || 0) - (parseFloat(style.borderRightWidth) || 0);
  }
  // Zero-width detached/test hosts default to tabs until an actual size arrives.
  applyWidth(card._tabContainerWidth > 0 ? card._tabContainerWidth : 900);
  if (typeof ResizeObserver !== 'function') { nav.hidden = false; label.hidden = false; }
  if (!card._tabResizeObserver && typeof ResizeObserver === 'function' && card.isConnected) {
    // While observed, JS toggles visibility after capturing focus. This avoids
    // CSS hiding the focused control before ResizeObserver can transfer it.
    card.setAttribute('data-responsive-tabs-observed', '');
    card._tabResizeObserver = new ResizeObserver(entries => {
      const entry = entries.find(item => item.target === card);
      if (!entry) return;
      card._tabContainerWidth = entry.contentRect.width;
      applyWidth(card._tabContainerWidth);
    });
    card._tabResizeObserver.observe(card);
  }
  if (restoreFocus) {
    const button = buttons.find(item => item.dataset.tab === restoreFocus.tab) || selected;
    if (nav.hidden || restoreFocus.picker && !label.hidden) select.focus({ preventScroll: true });
    else button?.focus({ preventScroll: true });
  }
}
const _RESPONSIVE_CONTROL_CSS = `
/* Host width, including Sections/sidebar placement, determines navigation. */
:host { container-type:inline-size;container-name:ha-tools-card;min-width:0; }
.card { min-width:0;max-width:100%;box-sizing:border-box;overflow-wrap:break-word; }
button,summary,a[href],input:not([type=checkbox]):not([type=radio]),select,textarea {
  box-sizing:border-box;min-height:44px !important;min-width:44px !important;max-width:100%;
}
button,summary,a[href] { white-space:normal;overflow-wrap:break-word; }
a[href] { display:inline-flex;align-items:center; }
input:not([type=checkbox]):not([type=radio]),select,textarea { min-width:44px !important; }
button:focus-visible,summary:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible {
  outline:3px solid var(--primary-color,#1769aa) !important;outline-offset:2px;
}
.tabs { flex-wrap:wrap !important;overflow:visible !important;min-width:0;max-width:100%; }
.tabs button[data-tab] { min-width:44px !important;min-height:44px !important;white-space:normal !important;overflow-wrap:break-word;max-width:100%; }
.ht-tab-picker { display:none;min-width:0;gap:6px;margin:0 0 16px; }
.ht-tab-picker select { width:100%;font:inherit;color:var(--primary-text-color,inherit);background:var(--card-background-color,transparent);padding:8px;border:1px solid var(--divider-color,#aaa);border-radius:8px; }
.tabs[hidden],.ht-tab-picker[hidden] { display:none !important; }
.donate-section[data-source="own-card"] a { min-height:44px;min-width:44px; }
.intro-banner,.tip-banner { padding-right:64px !important; }
@container ha-tools-card (width < 280px) {
  .tabs { display:none !important; }
  .ht-tab-picker:not([hidden]) { display:flex;flex-direction:column; }
}
/* Observed hosts retain their focused navigation until the width callback. */
:host([data-responsive-tabs-observed]) .tabs:not([hidden]) { display:flex !important; }
:host([data-responsive-tabs-observed]) .ht-tab-picker:not([hidden]) { display:flex;flex-direction:column; }
`;

// ===== Tab rows (5.4.1) =====
// When the tabs do not fit on one line (a phone or a narrow Sections column),
// they wrap into even rows instead of leaving one tab alone on the second row:
// five tabs as 3 + 2, four as 2 + 2. Below 280 px the tab picker takes over.
const YC_TAB_ROWS_CSS = `
/* 5.4.1 tab rows */
@container ha-tools-card (280px <= width < 600px) {
  :host .tabs:not([hidden]), :host([data-responsive-tabs-observed]) .tabs:not([hidden]) { display:grid !important; grid-template-columns:repeat(3,minmax(0,1fr)); align-items:stretch; }
  :host .tabs:has(> .tab-btn:nth-child(4):last-child), :host .tabs:has(> .tab-btn:nth-child(2):last-child) { grid-template-columns:repeat(2,minmax(0,1fr)); }
  :host .tabs:has(> .tab-btn:only-child) { grid-template-columns:minmax(0,1fr); }
  :host .tabs > .tab-btn { min-width:0 !important; padding-inline:4px !important; justify-content:center; text-align:center; }
}
/* end 5.4.1 tab rows */`;

// ===== Last file scan (5.4.1) =====
// The full card shows the integration's last scan result (the same summary as
// the small sizes: "No errors · 54 files · checked 03:17") before a new scan
// is run here. Entity states only; nothing without the integration's entities.
function ycLastScanText(hass) {
  if (!hass?.states || ycSummaryData(hass).source !== 'entities' || ycIntegration(hass)) return '';
  const summary = ycSummary(hass);
  if (summary.state === 'idle' && !summary.parts.length) return '';
  return [summary.value, summary.secondary].filter(Boolean).join(' · ');
}
// The scan never opens secrets.yaml, so "No errors" says nothing about whether
// the secrets exist. A count only; no colour and no other verdict for it.
// Newer Home Assistant has no Developer tools panel: its page is Settings → Tools.
// Household members have neither panel, so they read both names.
function ycToolsMenu(hass, pl) {
  const older = pl ? 'Narzędzia deweloperskie' : 'Developer tools', newer = pl ? 'Ustawienia → Narzędzia' : 'Settings → Tools';
  if (!hass?.panels || hass.panels['developer-tools']) return older;
  return hass.user?.is_admin === false ? `${newer} (${pl ? 'starszy HA' : 'older HA'}: ${older})` : newer;
}
function ycSecretsNote(uses, pl, hass) {
  if (!(uses > 0)) return '';
  const menu = ycToolsMenu(hass, pl);
  const check = hass?.user?.is_admin === false
    ? (pl ? 'Może to sprawdzić administrator.' : 'An administrator can check it.')
    : (pl ? `Sprawdź: ${menu} → YAML → Sprawdź konfigurację.` : `Check: ${menu} → YAML → Check configuration.`);
  return pl ? `Nie sprawdzono, czy sekrety istnieją (użycia !secret: ${uses}). ${check}`
    : `Not checked: whether your secrets exist (!secret uses: ${uses}). ${check}`;
}
function ycSecretsLine(hass, language) {
  const note = ycSecretsNote(ycSummaryData(hass).secretUses, language === 'pl', hass);
  return note ? `<div data-yc-secrets>${_esc(note)}</div>` : '';
}
function ycLastScanLine(hass, language) {
  const text = ycLastScanText(hass);
  if (!text) return '';
  const label = language === 'pl' ? 'Ostatni skan plików' : 'Last file scan';
  const state = ycSummary(hass).state;
  return `<div class="yc-last-scan" data-yc-last-scan data-state="${state}" role="status" style="margin:10px 20px 4px;font-size:13px;line-height:1.5;color:var(--secondary-text-color,#64748b);overflow-wrap:anywhere"><strong style="font-weight:600;color:var(--primary-text-color,inherit)">${label}:</strong> <span data-yc-last-scan-text>${_esc(text)}</span>${ycSecretsLine(hass, language)}</div>`;
}

// Above the tabs of the full card: why the integration gives nothing, an entity
// of the card's YAML is missing. The other tabs keep working.
function ycStatusLines(card) {
  const missing = ycMissing(card), state = ycFullState(card._hass), broken = state === 'not_loaded';
  return (state ? `<div class="${broken ? 'error-box' : 'info-box'}" ${broken ? 'data-yc-not-loaded' : `data-yc-state="${state}"`} role="status" style="margin:12px 20px 0">${broken ? '⚠️' : 'ℹ️'} ${_esc(ycStateText(card._hass, state, card._lang === 'pl'))}</div>` : '')
    + (missing ? `<p class="error-box" data-yc-missing role="status" style="margin:12px 20px 0">⚠️ ${_esc(missing.long)}</p>` : '');
}

// ===== Card copy notice (5.4.3) =====
// Shown only to an administrator with the integration installed, and only
// while this card is loaded from a copy outside the integration (the HACS
// Dashboard download under /hacsfiles or /local/community, or a manual
// /local copy). The integration serves its own copy at
// /ha_yaml_checker/ha-yaml-checker.js. Loaded scripts and the browser's
// resource timing entries are read; no request is made. Closing it is kept
// in this browser under a key versioned with the notice, so a closed 5.4.1
// notice does not hide this one.
const YC_CARD_FILE = 'ha-yaml-checker.js';
const YC_OWN_CARD_PATH = `/${YC_DOMAIN}/${YC_CARD_FILE}`;
const YC_COPY_NOTICE_KEY = 'ha-yaml-checker-card-copy-notice-v2-dismissed';
const YC_README_COPY = {
  en: 'https://github.com/MacSiem/ha-yaml-checker#which-copy-of-the-card-loads',
  pl: 'https://github.com/MacSiem/ha-yaml-checker#kt%C3%B3ra-kopia-karty-si%C4%99-%C5%82aduje',
};
function ycOutsideCopy(doc) {
  const urls = [];
  try { for (const script of doc.querySelectorAll('script[src]')) urls.push(script.src); } catch (_) {}
  try { for (const entry of doc.defaultView.performance.getEntriesByType('resource')) urls.push(entry.name); } catch (_) {}
  return urls.some(url => {
    let path = '';
    try { path = decodeURIComponent(new URL(url, doc.baseURI).pathname); } catch (_) { return false; }
    return path.split('/').pop() === YC_CARD_FILE && path !== YC_OWN_CARD_PATH;
  });
}
function ycCopyNoticeDismissed() {
  try { return localStorage.getItem(YC_COPY_NOTICE_KEY) === '1'; } catch (_) { return false; }
}
function ycCopyNotice(card) {
  const hass = card._hass;
  if (hass?.user?.is_admin !== true || hass.user.is_active === false || card._copyNoticeClosed || ycCopyNoticeDismissed()) return '';
  if (!(hass.config?.components || []).includes(YC_DOMAIN)) return '';
  if (!ycOutsideCopy(card.ownerDocument || document)) return '';
  const pl = card._lang === 'pl';
  // A link inside running text: inline, exempt from the 44 px control size.
  const link = `<a class="yc-copy-link" href="${pl ? YC_README_COPY.pl : YC_README_COPY.en}" target="_blank" rel="noopener noreferrer" style="display:inline;min-height:0 !important;min-width:0 !important;color:var(--primary-color,#03a9f4)">${pl ? 'Która kopia karty się ładuje' : 'Which copy of the card loads'}</a>`;
  const text = pl
    ? `Ta karta YAML Checker ładuje się z kopii spoza integracji (na przykład z pobrania HACS Dashboard). Integracja ma własną kopię karty. Zobacz „${link}” w README, żeby zostawić jedną.`
    : `This YAML Checker card is loaded from a copy outside the integration (for example the HACS Dashboard download). The integration brings its own copy of the card. See “${link}” in the README to keep just one.`;
  // The close button sits in the top corner; the text keeps clear of it.
  return `<div class="yc-copy-notice" data-yc-copy-notice role="status" style="position:relative;padding:12px 16px;padding-inline-end:52px;margin:8px;border-radius:8px;background:var(--secondary-background-color,#eee);color:var(--primary-text-color,#222);font-size:13px;line-height:1.5;overflow-wrap:anywhere">${text}<button type="button" class="yc-copy-dismiss" aria-label="${pl ? 'Zamknij informację o kopii karty' : 'Close the card copy notice'}" style="position:absolute;top:2px;inset-inline-end:2px;min-width:44px;min-height:44px;padding:0;border:0;border-radius:50%;background:transparent;color:inherit;font:inherit;font-size:20px;line-height:1;cursor:pointer">×</button></div>`;
}
function ycBindCopyNotice(card) {
  card.shadowRoot.querySelector('.yc-copy-dismiss')?.addEventListener('click', () => {
    card._copyNoticeClosed = true;
    try { localStorage.setItem(YC_COPY_NOTICE_KEY, '1'); } catch (_) {}
    card.shadowRoot.querySelector('[data-yc-copy-notice]')?.remove();
  });
}

// HA_PANEL_TOOLBAR_START
// HA Tools panel toolbar 1.0.0: self-contained, no dependencies; copy as is.
// A sidebar panel registered with panel_custom (embed_iframe: false) receives
// hass, narrow and panel from Home Assistant but no header of its own. On a
// phone (narrow) or with the sidebar hidden, Home Assistant's own panels show
// a toolbar with ha-menu-button and the title; this adds the same toolbar and
// leaves the wide layout untouched. Usage in the panel element:
//   this._toolbar = createPanelToolbar();
//   set panel(v) / set narrow(v) / set hass(v): store the value, then sync;
//   after every render that replaces the shadow root's content: sync again.
//   sync: this._toolbar.sync(this.shadowRoot, { hass, narrow, panel, title })
// Cards (no panel property) never get a toolbar.
const createPanelToolbar = () => {
  const CSS = '.hat-panel-toolbar{display:flex;align-items:center;box-sizing:border-box;' +
    'height:calc(var(--header-height,56px) + var(--safe-area-inset-top,0px));padding:var(--safe-area-inset-top,0px) 12px 0;' +
    'position:sticky;top:0;z-index:4;font-size:20px;font-weight:400;' +
    'background:var(--app-header-background-color,var(--primary-color));color:var(--app-header-text-color,var(--text-primary-color,#fff));' +
    'border-bottom:var(--app-header-border-bottom,none)}' +
    '.hat-panel-toolbar .hat-panel-title{margin-inline-start:24px;flex:1;min-width:0;line-height:20px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}';
  let bar = null, menu = null, heading = null;
  return {
    sync(root, { hass, narrow, panel, title } = {}) {
      const wanted = !!root && !!panel && !!hass && (narrow === true || hass.dockedSidebar === 'always_hidden');
      if (!wanted) { if (bar?.parentNode) bar.remove(); return false; }
      if (!bar) {
        const doc = root.ownerDocument || document;
        bar = doc.createElement('div');
        bar.className = 'hat-panel-toolbar';
        const style = doc.createElement('style');
        style.textContent = CSS;
        menu = doc.createElement('ha-menu-button');
        heading = doc.createElement('div');
        heading.className = 'hat-panel-title';
        bar.append(style, menu, heading);
      }
      menu.hass = hass;
      menu.narrow = narrow === true;
      const text = String(title || panel.title || '');
      if (heading.textContent !== text) heading.textContent = text;
      if (root.firstChild !== bar) root.prepend(bar);
      return true;
    },
  };
};
// HA_PANEL_TOOLBAR_END

// A key that opened a window from a small card must not press Close in it: the
// space bar presses a button when released, a held Enter again and again.
let ycSpaceDown = null;
function ycGuardSpace(target) {
  target.addEventListener('keydown', event => {
    const node = event.composedPath()[0];
    if (event.key === ' ' && !event.repeat) ycSpaceDown = node;
    // A held Enter repeats on whatever has the focus by then.
    if (event.repeat && event.key === 'Enter' && node?.closest?.('button,summary')) event.preventDefault();
  }, true);
  target.addEventListener('keyup', event => {
    if (event.key !== ' ') return;
    const node = event.composedPath()[0];
    // The window and the card in it both check this, so it is kept until the next press.
    if (ycSpaceDown !== node && node?.closest?.('button,summary')) event.preventDefault();
  }, true);
}
class HAYamlChecker extends HTMLElement {
  static getConfigElement() { return document.createElement('ha-yaml-checker-editor'); }
  static getStubConfig() { return { type: 'custom:ha-yaml-checker', title: 'YAML Checker' }; }
  constructor() {
    super();
    this._toolId = this.tagName.toLowerCase().replace('ha-', '');
    this._lang = (navigator.language || '').startsWith('pl') ? 'pl' : 'en';
    this.attachShadow({ mode: 'open' });
    ycGuardSpace(this);
    this._hass = null;
    this._requestEpoch = 0;
    this._yamlReports = createYamlReports();
    this._reportRevision = 0;
    this._reportConnectionEpoch = 0;
    this._exportDialog = null;
    this._reportOffline = event => this._onReportConnectionChange(event);
    this._reportEventConnected = undefined;
    this._reportBrowserOnline = true;
    this._templateCheckSeq = 0;
    this._config = {};
    this._activeTab = 'config-check';
    this._checkResult = null;
    this._checkLoading = false;
    this._scanResult = null;
    this._scanLoading = false;
    this._pasteValue = '';
    this._pasteErrors = [];
    this._pasteSyntax = null;
    this._pasteValidatedValue = null;
    this._pasteCheckSeq = 0;
    this._entityResult = null;
    this._entityLoading = false;
    this._templateValue = '{{ states("sun.sun") }}';
    this._templateResult = null;
    this._templateLoading = false;
    this._firstRender = false;
  }

  // A 5.4 include-graph scan, reduced to what the Files tab shows: rows with
  // config-relative paths, statuses, fixed reason codes and numbers, the
  // includes that could not be followed and the coverage counts.
  static graphResult(result) {
    const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
    const position = value => Number.isSafeInteger(value) && value > 0 ? value : undefined;
    const code = value => typeof value === 'string' && /^[a-z_]{1,40}$/.test(value) ? value : undefined;
    const files = result.files.slice(0, 5000).filter(row => row && typeof row.file === 'string'
      && ['pass', 'fail', 'skipped'].includes(row.status)).map(row => ({
      path: row.file, status: row.status, reason: code(row.reason), line: position(row.line), column: position(row.column),
      unsure: result.list_incomplete === true && row.reason === 'outside_include_graph',
      critical: row.file === 'configuration.yaml', graph: true }));
    const problems = (Array.isArray(result.include_problems) ? result.include_problems : []).slice(0, 500)
      .filter(item => item && typeof item.file === 'string').map(item => ({
        file: item.file, line: position(item.line), column: position(item.column), reason: code(item.reason),
        tag: typeof item.tag === 'string' ? item.tag.slice(0, 40) : '', target: typeof item.target === 'string' ? item.target : null }));
    // Information only: an !include_dir_* folder that does not exist (empty for HA).
    const notes = (Array.isArray(result.include_notes) ? result.include_notes : []).slice(0, 500)
      .filter(item => item && typeof item.file === 'string').map(item => ({
        file: item.file, line: position(item.line), column: position(item.column), reason: code(item.reason),
        tag: typeof item.tag === 'string' ? item.tag.slice(0, 40) : '', target: typeof item.target === 'string' ? item.target : null }));
    const checked = files.filter(row => row.status === 'pass' || row.status === 'fail').length;
    const notCovered = count(result.not_covered?.files);
    return { graph: true, secretUses: count(result.secret_uses) || 0, listIncomplete: result.list_incomplete === true, files, includeProblems: problems, includeNotes: notes,
      includeProblemsTotal: Math.max(problems.length, result.include_problems?.length || 0), includeNotesTotal: Math.max(notes.length, result.include_notes?.length || 0), checkedFiles: checked, filesNotCovered: notCovered,
      outsideGraph: count(result.not_covered?.outside_include_graph), includeReferences: count(result.not_covered?.include_references) };
  }

  static get KEY_FILES() {
    return [
      { path: 'configuration.yaml', desc: 'G\u0142\u00F3wna konfiguracja HA', critical: true },
      { path: 'automations.yaml', desc: 'Automations', critical: false },
      { path: 'scripts.yaml', desc: 'Skrypty', critical: false },
      { path: 'scenes.yaml', desc: 'Sceny', critical: false },
      { path: 'groups.yaml', desc: 'Grupy', critical: false },
      { path: 'customize.yaml', desc: 'Customize', critical: false },
      { path: 'secrets.yaml', desc: 'Sekrety (wra\u017Cliwe dane)', critical: false },
      { path: 'ui-lovelace.yaml', desc: 'Lovelace (YAML mode)', critical: false },
    ];
  }

  // YAML structure heuristic (5.4.3), only for when the HA parser did not run:
  // a parser "valid" hides its findings. `issue` is the first line (counted
  // from 1) whose indentation step differs from the rest of the file, matches
  // no level above, or puts a key deeper under a line with a scalar value; null
  // when consistent. `scalarLines` are the 0-based lines inside a multi-line
  // value (block scalar | or >, single- or double-quoted scalar over several
  // lines, multi-line flow [ ] / { }, plain scalar continuation): never checked
  // as YAML structure. Sequences and mappings keep their own step, so "key:" +
  // "  - item" with the item's keys after the dash and 4-space nesting are both
  // consistent. Tabs are reported separately as errors. When in doubt: no issue.
  static yamlStructure(lines) {
    const KEY = /^(?:"[^"]*"|'[^']*'|[^\s#'"{\[][^#]*?)\s*:(?:\s|$)/;
    const OPENS = /^(?:"[^"]*"|'[^']*'|[^\s#'"{\[][^#]*?)\s*:(?:\s+[&!]\S*)*\s*(?:#.*)?$/;
    const SCALAR = /(?:^|\s)[|>][1-9+-]{0,2}\s*(?:#.*)?$/;
    const balance = text => {
      let depth = 0, quote = '';
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (quote === "'") { if (ch === "'") { if (text[i + 1] === "'") i++; else quote = ''; } continue; }
        if (quote === '"') { if (ch === '\\') i++; else if (ch === '"') quote = ''; continue; }
        if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '#' && (i === 0 || /\s/.test(text[i - 1]))) break;
        else if (ch === '[' || ch === '{') depth++;
        else if (ch === ']' || ch === '}') depth--;
      }
      return depth;
    };
    // Index just after the closing quote, or -1 when the scalar goes on.
    // Single quotes escape as '', double quotes with a backslash.
    const closeQuote = (text, quote, from) => {
      for (let i = from; i < text.length; i++) {
        if (quote === "'") { if (text[i] === "'") { if (text[i + 1] === "'") { i++; continue; } return i + 1; } }
        else if (text[i] === '\\') i++;
        else if (text[i] === '"') return i + 1;
      }
      return -1;
    };
    const scalarLines = new Set();
    const units = { map: null, seq: null };
    let stack = [];
    let previous = null;
    let scalarOwner = -1;
    let flowDepth = 0;
    let quoteOpen = '';
    let issue = null;
    for (let i = 0; i < lines.length; i++) {
      const raw = String(lines[i]).replace(/\r$/, '');
      const body = raw.trim();
      const indent = raw.match(/^ */)[0].length;
      if (scalarOwner >= 0) {
        if (!body || indent > scalarOwner) { scalarLines.add(i); continue; }
        scalarOwner = -1;
      }
      if (quoteOpen) {
        scalarLines.add(i);
        if (closeQuote(raw, quoteOpen, 0) >= 0) quoteOpen = '';
        continue;
      }
      if (flowDepth > 0) { scalarLines.add(i); flowDepth = Math.max(0, flowDepth + balance(body)); continue; }
      if (!body || body.startsWith('#') || /^ *\t/.test(raw)) continue;
      if (/^(?:---|\.\.\.)(?:\s|$)/.test(body)) { stack = []; previous = null; continue; }
      // Columns this line opens: its indent, then the content after each "- ".
      const columns = [indent];
      let rest = raw.slice(indent).replace(/\s+$/, '');
      for (let dash = rest.match(/^-( +)/); dash; dash = rest.match(/^-( +)/)) {
        columns.push(columns[columns.length - 1] + 1 + dash[1].length);
        rest = rest.slice(1 + dash[1].length);
      }
      const isSeq = /^-(?:\s|$)/.test(body);
      if (previous && indent > previous.deepest) {
        if (!previous.opens) {
          // A plain scalar may go on over deeper lines; a "key:" there is invalid YAML.
          if (!issue && KEY.test(body) && previous.plain) issue = { kind: 'parent', line: i + 1 };
          scalarLines.add(i);
          continue;
        }
        const kind = isSeq ? 'seq' : 'map';
        const step = indent - previous.deepest;
        const other = units[kind === 'seq' ? 'map' : 'seq'];
        if (units[kind] === null) {
          if (!issue && other !== null && step % 2 !== other % 2) issue = { kind: 'step', line: i + 1, step, unit: other };
          units[kind] = step;
        } else if (!issue && units[kind] !== step) {
          issue = { kind: 'step', line: i + 1, step, unit: units[kind] };
        }
        stack.push(...columns);
      } else {
        while (stack.length && stack[stack.length - 1] > indent) stack.pop();
        if (!issue && stack.length && stack[stack.length - 1] !== indent) issue = { kind: 'level', line: i + 1, spaces: indent };
        if (stack.length && stack[stack.length - 1] === indent) stack.pop();
        stack.push(...columns);
      }
      const deepest = columns[columns.length - 1];
      const keyMatch = rest.match(KEY);
      const value = (keyMatch ? rest.slice(keyMatch[0].length) : rest).trim();
      const blockScalar = /^[|>]/.test(value) && SCALAR.test(rest);
      const opens = rest === '-' || OPENS.test(rest) || blockScalar;
      previous = { deepest, opens, plain: !opens && value !== '' && !/^["'\[{&*!|>]/.test(value) };
      if (blockScalar) { scalarOwner = deepest; continue; }
      if (/^[\[{]/.test(value)) { flowDepth = Math.max(0, balance(value)); continue; }
      const quote = value[0];
      if ((quote === '"' || quote === "'") && closeQuote(value, quote, 1) < 0) quoteOpen = quote;
    }
    return { issue, scalarLines };
  }

  static indentationIssue(lines) {
    return HAYamlChecker.yamlStructure(lines).issue;
  }

  static get PASTE_MAX_BYTES() { return 65536; }
  // "1 błąd, 5 ostrzeżeń, 2 wskazówki" / "1 error, 5 warnings, 2 hints":
  // plural forms, lower case; hints only when there are any.
  static pasteTally({ errors = 0, warnings = 0, hints = 0 }, lang) {
    const pl = lang === 'pl';
    const parts = [ycPlural(errors, pl, pl ? ['błąd', 'błędy', 'błędów'] : ['error', 'errors']),
      ycPlural(warnings, pl, pl ? ['ostrzeżenie', 'ostrzeżenia', 'ostrzeżeń'] : ['warning', 'warnings'])];
    if (hints > 0) parts.push(ycPlural(hints, pl, pl ? ['wskazówka', 'wskazówki', 'wskazówek'] : ['hint', 'hints']));
    return parts.join(', ');
  }
  // Entity domains for the missing-quotes check: input_* and the platforms
  // whose entity IDs appear in templates.
  static get ENTITY_DOMAINS() {
    if (!HAYamlChecker._entityDomains) HAYamlChecker._entityDomains = new Set(['air_quality', 'alarm_control_panel', 'assist_satellite', 'automation',
      'binary_sensor', 'button', 'calendar', 'camera', 'climate', 'conversation', 'counter', 'cover', 'date', 'datetime',
      'device_tracker', 'event', 'fan', 'group', 'humidifier', 'image', 'input_boolean', 'input_button', 'input_datetime',
      'input_number', 'input_select', 'input_text', 'lawn_mower', 'light', 'lock', 'media_player', 'notify', 'number',
      'person', 'plant', 'remote', 'scene', 'schedule', 'script', 'select', 'sensor', 'siren', 'stt', 'sun', 'switch',
      'text', 'time', 'timer', 'todo', 'tts', 'update', 'vacuum', 'valve', 'wake_word', 'water_heater', 'weather', 'zone']);
    return HAYamlChecker._entityDomains;
  }
  // Variables Home Assistant gives templates; never an entity domain here.
  static get TEMPLATE_VARIABLES() {
    if (!HAYamlChecker._templateVariables) HAYamlChecker._templateVariables = new Set(['trigger', 'this', 'states', 'state_attr', 'repeat', 'wait',
      'context', 'loop', 'value_json', 'value', 'variables', 'namespace', 'ns', 'item', 'entity', 'entity_id']);
    return HAYamlChecker._templateVariables;
  }
  // The same message (for example one best-practice tip on 183 lines) is one
  // entry with a counter and its first line, in the order of first appearance.
  static groupIssues(rows) {
    const groups = new Map();
    for (const row of rows) {
      const key = `${row.severity}\u0000${row.msg}`;
      const group = groups.get(key);
      if (group) { group.count++; if (Number.isInteger(row.line) && row.line > 0 && !(group.line > 0)) group.line = row.line; }
      else groups.set(key, { ...row, count: 1 });
    }
    return [...groups.values()];
  }
  static utf8Length(text) {
    let bytes = 0;
    for (const ch of String(text)) {
      const code = ch.codePointAt(0);
      bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    }
    return bytes;
  }
  static get DEPRECATED_PATTERNS() { return this.deprecatedPatterns('en'); }
  static deprecatedPatterns(lang = 'en') {
    const t = (pl, en) => lang === 'pl' ? pl : en;
    return [
      { pattern: /^\s*initial:\s*(on|off)\s*$/i, msg: t('Dla czytelności użyj jawnego initial: true/false; sprawdź konfigurację walidatorem HA.', 'For clarity, use explicit initial: true/false; check the configuration with the HA validator.'), severity: 'info' },
      { pattern: /data_template:/, msg: t('Jinja2 działa również w data:; wcześniejsze data_template sprawdź walidatorem HA przed zmianą.', 'Jinja2 also works in data:; check earlier data_template with the HA validator before changing it.'), severity: 'info' },
      { pattern: /^\s*entity_namespace:/, msg: t('Starsza opcja entity_namespace — sprawdź obsługę w bieżącej integracji i wersji HA.', 'Legacy entity_namespace option — check support in the current integration and HA version.'), severity: 'warning' },
      { pattern: /^\s*hide_entity:/, msg: t('Starsza opcja hide_entity — sprawdź bieżące ustawienia entity_registry.', 'Legacy hide_entity option — check current entity_registry settings.'), severity: 'warning' },
      { pattern: /^\s*white_value:/, msg: t('Starsza opcja white_value — sprawdź obsługę white i color_mode w bieżącej integracji.', 'Legacy white_value option — check white and color_mode support in the current integration.'), severity: 'warning' },
      { pattern: /for:\s*\d+$/, msg: t('Dla czytelności rozważ for: "HH:MM:SS" lub {seconds: N}.', 'For clarity, consider for: "HH:MM:SS" or {seconds: N}.'), severity: 'info' },
      { pattern: /value_template:/, msg: t('Rozważ bieżącą składnię template sensors; nie zmieniaj działającej konfiguracji bez walidacji HA.', 'Consider current template sensor syntax; validate with HA before changing a working configuration.'), severity: 'info' },
      { pattern: /^\s*platform:\s+mqtt$/, msg: t('Dla konfiguracji encji MQTT sprawdź sekcję mqtt:. Wyzwalacz platform: mqtt nadal jest wspierany.', 'For MQTT entity configuration, check the mqtt: section. The platform: mqtt trigger remains supported.'), severity: 'info' },
      { pattern: /service:\s+homeassistant\.turn/, msg: t('Opcjonalnie użyj akcji właściwej domeny zamiast homeassistant.turn_on/off.', 'Optionally use a domain-specific action instead of homeassistant.turn_on/off.'), severity: 'info' },
      { pattern: /^\s*condition:\s+template$/, msg: t('Opcjonalnie użyj skróconego zapisu warunku template; dotychczasowy zapis jest wspierany.', 'Optionally use a shorthand template condition; the existing form remains supported.'), severity: 'info' },
      { pattern: /^\s*(below|above):\s+['"]/, msg: t('Sprawdź typ wartości below/above dla używanego wyzwalacza.', 'Check the below/above value type for this trigger.'), severity: 'warning' },
      { pattern: /^\s*entity:\s+\w/, msg: t('Sprawdź, czy ta sekcja wymaga entity_id: zamiast entity:.', 'Check whether this section requires entity_id: instead of entity:.'), severity: 'warning' },
      { pattern: /^\s*platform:\s+template\s*$/, msg: t('Sprawdź kontekst: template sensor i wyzwalacz template mają różne schematy.', 'Check the context: template sensors and template triggers use different schemas.'), severity: 'info' },
      { pattern: /count\(\)/, msg: t('Dla zliczania elementów w Jinja2 rozważ filtr | count.', 'For counting Jinja2 items, consider the | count filter.'), severity: 'info' },
    ];
  }
  static get SERVICE_MAPPINGS() { return this.serviceMappings('en'); }
  static serviceMappings(lang = 'en') {
    const t = (pl, en) => lang === 'pl' ? pl : en;
    return {
      'homeassistant.turn_on': { note: t('Opcjonalnie użyj akcji konkretnej domeny, np. light.turn_on lub switch.turn_on.', 'Optionally use a domain-specific action, e.g. light.turn_on or switch.turn_on.'), severity: 'info' },
      'homeassistant.turn_off': { note: t('Opcjonalnie użyj akcji konkretnej domeny, np. light.turn_off lub switch.turn_off.', 'Optionally use a domain-specific action, e.g. light.turn_off or switch.turn_off.'), severity: 'info' },
      'homeassistant.toggle': { note: t('Opcjonalnie użyj akcji konkretnej domeny, np. light.toggle lub switch.toggle.', 'Optionally use a domain-specific action, e.g. light.toggle or switch.toggle.'), severity: 'info' },
      'climate.set_temperature': { note: t('Sprawdź, czy entity_id wskazuje encję climate.*, a nie sensor.*.', 'Check that entity_id targets a climate.* entity rather than sensor.*.'), severity: 'info' },
      'notify.notify': { note: t('Opcjonalnie wybierz konkretną akcję powiadomień, np. notify.mobile_app_*.', 'Optionally select a specific notification action, e.g. notify.mobile_app_*.'), severity: 'info' },
    };
  }
  static get JINJA2_FUNCTIONS() {
    return {
      functions: [
        'states','state_attr','is_state','is_state_attr','has_value','expand','device_attr',
        'area_name','area_id','area_entities','integration_entities','device_entities','device_id',
        'config_entry_id','utcnow','now','as_timestamp','as_datetime','as_timedelta','as_local',
        'strptime','relative_time','timedelta','today_at','max','min','log','sin','cos','tan',
        'sqrt','e','pi','float','int','iif','bool','set','list','dict','namespace','zip',
        'distance','closest','type_debug','slugify','urlencode',
      ],
      filters: [
        'float','int','round','abs','string','bool','list','set','timestamp_custom',
        'timestamp_local','timestamp_utc','as_timestamp','as_datetime','regex_match',
        'regex_replace','regex_findall','regex_findall_index','regex_search','slugify',
        'urlencode','lower','upper','title','capitalize','trim','replace','default',
        'first','last','length','count','sort','unique','join','map','select','reject',
        'selectattr','rejectattr','groupby','min','max','sum','average','median','log',
        'from_json','to_json','is_defined','is_number','has_value','contains',
        'base64_encode','base64_decode','ordinal','bitwise_and','bitwise_or','pack','unpack',
      ],
    };
  }
  static get DEVICE_CLASSES() {
    return {
      sensor: [
        'apparent_power','aqi','atmospheric_pressure','battery','carbon_dioxide','carbon_monoxide',
        'current','data_rate','data_size','date','distance','duration','energy','energy_storage',
        'enum','frequency','gas','humidity','illuminance','irradiance','moisture','monetary',
        'nitrogen_dioxide','nitrogen_monoxide','nitrous_oxide','ozone','ph','pm1','pm10','pm25',
        'power','power_factor','precipitation','precipitation_intensity','pressure','reactive_power',
        'signal_strength','sound_pressure','speed','sulphur_dioxide','temperature',
        'volatile_organic_compounds','volatile_organic_compounds_parts','voltage','volume',
        'volume_flow_rate','volume_storage','water','weight','wind_speed',
      ],
      binary_sensor: [
        'battery','battery_charging','carbon_monoxide','cold','connectivity','door','garage_door',
        'gas','heat','light','lock','moisture','motion','moving','occupancy','opening','plug',
        'power','presence','problem','running','safety','smoke','sound','tamper','update',
        'vibration','window',
      ],
      state_class: ['measurement','total','total_increasing'],
    };
  }
  static get COMMON_ISSUES() { return this.commonIssues('en'); }
  static commonIssues(lang = 'en', hass = null) {
    const t = (pl, en) => lang === 'pl' ? pl : en;
    return [
      { cat: t('Wcięcia', 'Indentation'), items: [
        { title: t('Mieszanie spacji i tabulatorów', 'Mixing spaces and tabs'), desc: t('We wcięciach YAML używaj spacji, nie tabulatorów. Stosuj spójny układ 2 lub 4 spacji.', 'Use spaces rather than tabs for YAML indentation. Keep a consistent 2-space or 4-space layout.'), severity: 'error' },
        { title: t('Głębokość wcięcia', 'Indentation depth'), desc: t('Elementy tej samej listy (-) mają ten sam poziom. Klucze podrzędne mają większe wcięcie niż klucz nadrzędny.', 'Items in the same list (-) share an indentation level. Child keys are indented further than their parent.'), severity: 'warning' },
      ]},
      { cat: t('Tekst', 'Text Strings'), items: [
        { title: t('Cudzysłowy i znaki specjalne', 'Quotes and special characters'), desc: t('Cudzysłowy pomagają jednoznacznie zapisać tekst ze znakami specjalnymi. Przykład: name: "Sensor: Main".', 'Quotes help make text containing special characters unambiguous. Example: name: "Sensor: Main".'), severity: 'warning' },
        { title: t('Cudzysłowy w szablonach', 'Templates with quotes'), desc: t('Użyj różnych cudzysłowów na zewnątrz i wewnątrz szablonu, np. "{{ states(\'sensor.temp\') }}".', 'Use different quotes outside and inside a template, e.g. "{{ states(\'sensor.temp\') }}".'), severity: 'warning' },
        { title: t('Tekst wielowierszowy', 'Multiline text'), desc: t('Zapis | zachowuje podziały wierszy, a > składa wiersze tekstu.\nmessage: |\n  Wiersz 1\n  Wiersz 2', 'Use | to preserve line breaks or > to fold text lines.\nmessage: |\n  Line 1\n  Line 2'), severity: 'info' },
      ]},
      { cat: t('Automatyzacje', 'Automations'), items: [
        { title: t('Pole alias', 'Alias field'), desc: t('Czytelny alias ułatwia rozpoznanie automatyzacji i jej śladu. Brak aliasu sam w sobie nie jest błędem składni YAML.', 'A descriptive alias makes an automation and its trace easier to identify. A missing alias is not itself a YAML syntax error.'), severity: 'info' },
        { title: t('Tryb wykonania', 'Run mode'), desc: t('Domyślny tryb to single. Wybierz właściwy dla automatyzacji: single, parallel, queued lub restart.', 'The default mode is single. Choose the mode appropriate to the automation: single, parallel, queued or restart.'), severity: 'info' },
        { title: t('Powtórzony identyfikator', 'Duplicate ID'), desc: t('Nadaj automatyzacjom odrębne wartości id:. Sprawdź ewentualne konflikty w walidatorze i logach HA.', 'Give automations distinct id: values. Check possible conflicts with the HA validator and logs.'), severity: 'error' },
      ]},
      { cat: t('Pakiety', 'Packages'), items: [
        { title: t('Konflikty między plikami', 'Conflicts between files'), desc: t('Sposób łączenia pakietów zależy od sekcji konfiguracji. Sprawdź wspólne klucze walidatorem HA; nie zakładaj, że późniejszy plik zawsze nadpisze wcześniejszy.', 'Package merging depends on the configuration section. Check shared keys with the HA validator; do not assume that a later file always overwrites an earlier one.'), severity: 'warning' },
        { title: t('Czytelne nazwy encji', 'Descriptive entity names'), desc: t('Dla własnych encji rozważ rozpoznawalny prefiks, np. input_boolean.baby_sleep.', 'For owned entities, consider a recognizable prefix, e.g. input_boolean.baby_sleep.'), severity: 'info' },
      ]},
      { cat: t('Składnia i zgodność', 'Syntax and compatibility'), items: [
        { title: 'data_template:', desc: t('Szablony Jinja2 można umieszczać w data:. Przed zmianą wcześniejszej konfiguracji sprawdź ją walidatorem HA.', 'Jinja2 templates can be used in data:. Check earlier configurations with the HA validator before changing them.'), severity: 'info' },
        { title: 'initial: on/off', desc: t('Jawne true/false ułatwia odczyt wartości logicznych. Sprawdź wymagania konkretnej integracji.', 'Explicit true/false makes boolean values clearer. Check the requirements of the specific integration.'), severity: 'info' },
        { title: t('Starsze opcje konfiguracji', 'Legacy configuration options'), desc: t('Obsługa opcji, np. entity_namespace, zależy od integracji i wersji. Użyj bieżącej dokumentacji i natywnego walidatora HA.', 'Support for options such as entity_namespace depends on the integration and version. Use current documentation and the native HA validator.'), severity: 'warning' },
      ]},
      { cat: t('Encje i szablony', 'Entities & templates'), items: [
        { title: t('Odniesienie do nieistniejącej encji', 'Reference to a non-existent entity'), desc: t(`Nieistniejące entity_id nie musi być błędem YAML, ale może uniemożliwić wykonanie akcji. Sprawdź identyfikator: ${ycToolsMenu(hass, true)} › Stany.`, `A missing entity_id need not be a YAML error, but it may prevent an action from working. Check the identifier in ${ycToolsMenu(hass, false)} › States.`), severity: 'warning' },
        { title: t('Zależności szablonu', 'Template dependencies'), desc: t(`Wynik dla brakującej encji zależy od użytej funkcji. Testuj szablony: ${ycToolsMenu(hass, true)} › Szablon; sprawdź również unknown i unavailable.`, `Results for a missing entity depend on the function used. Test templates in ${ycToolsMenu(hass, false)} › Template and account for unknown and unavailable.`), severity: 'info' },
      ]},
    ];
  }

  set hass(hass) {
    const previousLanguage = this._lang;
    const principal = `${hass?.user?.id || ''}:${hass?.user?.is_admin === true}`;
    const provider = hass?.config?.components?.includes('ha_yaml_checker') === true;
    const boundary = this._principal !== undefined
      && (principal !== this._principal || hass?.connection !== this._connection
        || (hass?.connection?.connected !== false && !!hass) !== this._reportConnected
        || provider !== this._reportProvider);
    if (boundary) this._invalidateRequests();
    this._principal = principal;
    this._reportProvider = provider;
    this._connection = hass?.connection;
    this._reportConnected = hass?.connection?.connected !== false && !!hass;
    if (boundary) this._reportConnectionEpoch++;
    if (this._isSmall()) {
      // Small sizes read entity states only: no theme reads, no connection
      // listeners and no request, except why there are no entities (ycAskEntry).
      if (hass?.language) this._lang = hass.language.startsWith('pl') ? 'pl' : 'en';
      this._hass = hass;
      ycAskEntry(this);
      if (this._fullDialog?.isConnected) this._fullDialog.hass = hass; else this._fullDialog = null;
      if (hass && this.isConnected) this._renderSmall();
      return;
    }
    // Theme luminance reads computed CSS. Only a new HA themes object (or a
    // first connection, see connectedCallback) can change it; ordinary state
    // pushes reuse the same themes reference and must not force style reads.
    if (!this._themeApplied || this._hass?.themes !== hass?.themes) this._applyTheme(hass);

    if (hass?.language) this._lang = hass.language.startsWith('pl') ? 'pl' : 'en';
    this._hass = hass;
    ycAskEntry(this);
    this._listenReportConnection(this.isConnected ? hass?.connection : null);
    if (previousLanguage !== this._lang) { this._yamlReports.cancelPending(); this._reportRevision++; this._exportDialog?.contextChanged(); }
    if (boundary) this._exportDialog?.contextChanged();
    if (!hass) return;
    if (!this._firstRender) {
      this._firstRender = true;
      this._render();
    } else if (boundary || previousLanguage !== this._lang) {
      // Translate the last checked value, not a newer unvalidated draft.
      if (this._pasteValidatedValue !== null) {
        this._pasteErrors = this._parserCheckedFindings(this._validateYAML(this._pasteValidatedValue));
      }
      // _render keeps drafts, focus, selection, open details and inner scroll.
      this._render();
    } else {
      this._updateLastScan();
    }
    this._syncPanelToolbar();
  }

  // Entity state pushes update only the last-scan line, in place; the card is
  // rendered again only when the line appears or disappears.
  _updateLastScan() {
    const root = this.shadowRoot;
    if (!root.querySelector('.card')) return;
    // Loaded again: what an earlier check said about it is no longer true.
    let changed = ycStatusLines(this) !== this._statusLines || ycNeedsIntegration(this._hass) !== this._needsIntegration;
    if (ycLoaded(this._hass)) {
      if (this._scanResult?.notLoaded) { this._scanResult = null; this._invalidateReportSource('files'); changed = true; }
      if (this._pasteSyntax?.reason === 'not_loaded') { this._pasteSyntax = this._pasteErrors = this._pasteValidatedValue = null; this._invalidateReportSource('paste'); changed = true; }
    }
    if (changed) { this._render(); return; }
    const text = ycLastScanText(this._hass);
    const node = root.querySelector('[data-yc-last-scan]');
    if (!text) { node?.remove(); return; }
    if (!node) { this._render(); return; }
    const state = ycSummary(this._hass).state;
    if (node.dataset.state !== state) node.dataset.state = state;
    const secrets = ycSecretsNote(ycSummaryData(this._hass).secretUses, this._lang === 'pl', this._hass);
    if (secrets !== (node.querySelector('[data-yc-secrets]')?.textContent || '')) { this._render(); return; }
    const span = node.querySelector('[data-yc-last-scan-text]');
    if (span && span.textContent !== text) span.textContent = text;
  }

  _applyTheme(hass) {
    this._themeApplied = this.isConnected;
    try {
      const style = this.isConnected ? getComputedStyle(this) : null;
      var _bg = style ? (style.getPropertyValue('--card-background-color') || style.getPropertyValue('--primary-background-color') || '').trim() : '';
      var _d = false;
      if (_bg) {
        var _h, _r, _g, _b, _m;
        if (_bg.charAt(0) === '#') { _h = _bg.slice(1); if (_h.length === 3) _h = _h.replace(/(.)/g, '$1$1'); _r = parseInt(_h.slice(0,2),16); _g = parseInt(_h.slice(2,4),16); _b = parseInt(_h.slice(4,6),16); }
        else { _m = _bg.match(/[\d.]+/g); if (_m) { _r = +_m[0]; _g = +_m[1]; _b = +_m[2]; } }
        if (_r != null) _d = (0.2126*_r + 0.7152*_g + 0.0722*_b) / 255 < 0.5;
      } else if (hass && hass.themes) { _d = !!hass.themes.darkMode; }
      this.classList.toggle('bento-dark', _d);
    } catch (e) {}
  }

  // Built once: checks and renders read it for every row.
  get _t() {
    if (this._texts) return this._texts[this._lang] || this._texts.en;
    const T = this._texts = {
      pl: {
        lineCountLabel: "Liczba linii:",
        exampleSun: "słońce",
        exampleTime: "czas",
        exampleAttribute: "atrybut",
        exampleState: "stan",
        warningLabel: "Ostrzeżenie",
        infoLabel: "Informacja",
        tabsIndentation: "Tabulator zamiast spacji — YAML nie obsługuje tabulatorów we wcięciach",
        unquotedTemplate: "Szablon zaczynający się od {opener} wymaga cudzysłowów (\"{{ … }}\" lub blok > albo |); bez nich YAML czyta go jako mapę, a nie szablon",
        includeFile: "Dołączony plik: {directive} \"{file}\" — Sprawdź ścieżkę względem config/",
        unclosedTemplate: "Niezamknięty szablon Jinja2: {value}",
        endifWithoutIf: "{% endif %} bez otwierającego {% if %}",
        endforWithoutFor: "{% endfor %} bez otwierającego {% for %}",
        unclosedIf: "Niezamknięty {% if %}: {value}...",
        unclosedFor: "Niezamknięty {% for %}: {value}...",
        title: 'Sprawdzanie YAML',
        loading: 'Wczytywanie...',
        noData: 'Brak danych',
        error: 'B\u0142\u0105d',
        check: 'Sprawd\u017A',
        scan: 'Skanuj',
        valid: 'Poprawny',
        invalid: 'Niepoprawny',
        configCheck: 'Sprawdzanie konfiguracji',
        pasteCheck: 'Wklej i sprawd\u017A',
        entityCheck: 'Encja',
        templateCheck: 'Szablon',
        errors: 'B\u0142\u0119dy',
        warnings: 'Ostrze\u017Cenia',
        ok: 'OK',
        configOk: 'Konfiguracja poprawna',
        configError: 'Znaleziono b\u0142\u0119dy',
        allOk: 'Wszystko w porz\u0105dku!',
        areas: 'Obszar\u00F3w',
        components: 'Komponent\u00F3w',
        logErrors: 'B\u0142\u0119d\u00F3w w logu',
        logWarnings: 'Ostrze\u017Ce\u0144 w logu',
        entities: 'Encji',
        devices: "Urządzeń",
        configDirLabel: "Katalog konfiguracji",
        configFilesNote: "Pliki konfiguracji (status nieznany — zawartość plików nie została sprawdzona)",
        trailingWhitespace: "Spacja na końcu linii",
        emptyValue: "Pusta wartość dla klucza \"{key}\" — sprawdź, czy jest zamierzona",
        inconsistentIndent: "Niespójne wcięcia: wcięcie o {step} spacji, a wcześniej w pliku o {unit}. Używaj jednego kroku w całym pliku (zwykle 2 spacje).",
        indentNoLevel: "Niespójne wcięcia: {spaces} spacji nie pasuje do żadnego poziomu wyżej.",
        indentNoParent: "Niespójne wcięcia: linia jest wcięta głębiej niż poprzednia, a poprzednia nie otwiera bloku.",
        duplicateRootKey: "Powtórzony klucz na najwyższym poziomie: \"{key}\" (pierwszy: linia {line})",
        possibleUnquotedColon: "Możliwy problem: wartość zawiera \":\" bez cudzysłowów: {value}",
        automationNoAlias: "Automatyzacja bez pola alias — alias ułatwia rozpoznanie automatyzacji",
        triggerOldFormat: "HA 2024.10+: zalecane \"triggers:\"; wcześniejsze \"trigger:\" nadal działa.",
        conditionOldFormat: "HA 2024.10+: zalecane \"conditions:\"; wcześniejsze \"condition:\" nadal działa.",
        actionOldFormat: "HA 2024.10+: zalecane \"actions:\"; wcześniejsze \"action:\" nadal działa.",
        entityIdConvention: "Konwencja: entity_id małymi literami z podkreśleniami",
        modeSingleDefault: "\"mode: single\" jest domyślne — można je pominąć",
        delayBestPractice: "Dla czytelności zapisz delay jako seconds/milliseconds (np. delay: {seconds: 5})",
        secretWarning: "Możliwy sekret bez !secret — rozważ secrets.yaml",
        serviceRenamed: "Zmieniona nazwa akcji: {old} → {new} (HA {version})",
        brightnessNote: "brightness: {value} (0–255) — rozważ brightness_pct: 0–100",
        oldStateFormat: "Zalecane states(\"domain.entity\") zamiast states.domain.entity; wcześniejszy zapis nadal jest wspierany.",
        missingQuotes: "Brak cudzysłowów w argumencie: {arg}",
        unknownTemplateFunction: "Nieznana funkcja szablonu: \"{name}\"",
        unknownFilter: "Nieznany filtr: \"{name}\"",
        invalidStateClass: "Nieprawidłowy state_class: \"{value}\" — dozwolone: {allowed}",
        unknownDeviceClass: "Nieznany device_class: \"{value}\"",
        availabilityTemplate: "Rozważ availability_template przy value_template",
        jinja2SyntaxError: "Sprawdź składnię {% set %}",
        pasteYamlLabel: "Wklej YAML do sprawdzenia",
        clearBtn: "Wyczyść",
        validateBtn: "Sprawdź YAML",
        checkConfigBtn: "Sprawdź konfigurację HA",
        checkConfigInfo: "Uruchamia natywny walidator HA (homeassistant.check_config). Wykrywa błędy składni YAML i nieprawidłowe klucze konfiguracji.",
        clickToCheck: "Kliknij przycisk, aby sprawdzić konfigurację",
        checkingConfig: "Sprawdzanie konfiguracji HA…",
        pasteHint: "Wklej tutaj zawartość pliku YAML…",
        clientValidation: "proste reguły karty w przeglądarce",
        scanEntitiesBtn: "Skanuj encje",
        scanEntityInfo: "Sprawdza literalne odniesienia do encji w dostępnych konfiguracjach",
        scanEntityHint: "Szukanie potencjalnych problemów…",
        checkTemplateBtn: "Sprawdź szablon",
        templateLabel: "Szablon:",
        scanSystemBtn: "Skanuj system",
        entityCheckInfo: "Skanuje dostępne automatyzacje w poszukiwaniu referencji do nieistniejących encji. Konfiguracje skryptów nie są sprawdzane.",
        analyzingEntities: "Analizowanie encji…",
        clickToScanEntities: "Kliknij przycisk, aby przeskanować encje",
        templateTesterInfo: `Sprawdza szablony Jinja2 przez API HA, tak jak ${ycToolsMenu(this._hass, true)} › Szablon.`,
        jinja2Template: "Szablon Jinja2",
        executingTemplate: "Wykonywanie szablonu…",
        result: "Wynik",
        executeTemplate: "Wykonaj szablon",
        locale: 'pl-PL',
        guideTabLabel: "📖 Poradnik",
        automationsDesc: "Automatyzacje",
        brokenRefsTitle: "Uszkodzone referencje",
        noRefs: "Brak uszkodzonych referencji",
        unavailableTitle: "Encje niedostępne lub o nieznanym stanie",
        noDescTitle: "Automatyzacje bez opisu",
        scanSystemInfo: "Informacje o HA: wersja oraz liczba encji, urządzeń, obszarów i komponentów.",
        clickToScanSystem: "Kliknij przycisk, aby przeskanować system",
        partialError: "Niepełny wynik",
        critical: "ważny",
        moreCount: "…i jeszcze {count}",
        entitiesWithoutFriendlyName: "Encje bez nazwy wyświetlanej",
        entitiesInHA: 'Encji w HA',
        automationsCount: 'Automatyzacji',
        scriptsCount: 'Skryptów',
        brokenRefsCount: 'Błędne odwołania',
        haVersion: 'Wersja HA',
        topDomains: "Najliczniejsze domeny",
      },
      en: {
        lineCountLabel: "Lines:",
        exampleSun: "sun",
        exampleTime: "time",
        exampleAttribute: "attribute",
        exampleState: "state",
        warningLabel: "Warning",
        infoLabel: "Information",
        tabsIndentation: "Tabs cannot be used for YAML indentation; use spaces",
        unquotedTemplate: "A value starting with {opener} needs quotes (\"{{ … }}\") or a > / | block; unquoted, YAML reads it as a mapping, not a template",
        includeFile: "Include: {directive} referenced file \"{file}\" — verify the path relative to config/",
        unclosedTemplate: "Unclosed Jinja2 template: {value}",
        endifWithoutIf: "{% endif %} without an opening {% if %}",
        endforWithoutFor: "{% endfor %} without an opening {% for %}",
        unclosedIf: "Unclosed {% if %}: {value}...",
        unclosedFor: "Unclosed {% for %}: {value}...",
        title: 'YAML Checker',
        loading: 'Loading...',
        noData: 'No data',
        error: 'Error',
        check: 'Check',
        scan: 'Scan',
        valid: 'Valid',
        invalid: 'Invalid',
        configCheck: 'Config check',
        pasteCheck: 'Paste & check',
        entityCheck: 'Entity',
        templateCheck: 'Template',
        errors: 'Errors',
        warnings: 'Warnings',
        ok: 'OK',
        configOk: 'Configuration valid',
        configError: 'Errors found',
        allOk: 'All good!',
        areas: 'Areas',
        components: 'Components',
        logErrors: 'Log errors',
        logWarnings: 'Log warnings',
        entities: 'Entities',
        devices: 'Devices',
        configDirLabel: 'Config directory',
        configFilesNote: 'Config files (status unknown \u2014 HA API does not expose file contents)',
        trailingWhitespace: 'Trailing whitespace',
        emptyValue: 'Empty value for key "{key}" — verify if intentional',
        inconsistentIndent: 'Inconsistent indentation: indented by {step} spaces, earlier in the file by {unit}. Use one step throughout the file (usually 2 spaces).',
        indentNoLevel: 'Inconsistent indentation: {spaces} spaces match no level above.',
        indentNoParent: 'Inconsistent indentation: the line is indented deeper than the previous one, which does not open a block.',
        duplicateRootKey: 'Duplicate root-level key: "{key}" (first: line {line})',
        possibleUnquotedColon: 'Possible issue: value contains ":" without quotes: {value}',
        automationNoAlias: 'Automation without alias field — add alias for better debugging',
        triggerOldFormat: "HA 2024.10+: \"triggers:\" is recommended; the earlier \"trigger:\" still works.",
        conditionOldFormat: "HA 2024.10+: \"conditions:\" is recommended; the earlier \"condition:\" still works.",
        actionOldFormat: "HA 2024.10+: \"actions:\" is recommended; the earlier \"action:\" still works.",
        entityIdConvention: 'Convention: entity_id lowercase_snake_case',
        modeSingleDefault: '"mode: single" is default — can be omitted',
        delayBestPractice: 'Best practice: delay with seconds/milliseconds (e.g., delay: {seconds: 5})',
        secretWarning: 'Security: potential secret without !secret — use secrets.yaml',
        serviceRenamed: 'Service renamed: {old} → {new} (HA {version})',
        brightnessNote: 'brightness: {value} (0-255) — consider brightness_pct: 0-100',
        oldStateFormat: "Prefer states(\"domain.entity\") to states.domain.entity; the earlier form remains supported.",
        missingQuotes: 'Missing quotes in argument: {arg}',
        unknownTemplateFunction: 'Unknown template function: "{name}"',
        unknownFilter: 'Unknown filter: "{name}"',
        invalidStateClass: 'Invalid state_class: "{value}" — allowed: {allowed}',
        unknownDeviceClass: 'Unknown device_class: "{value}"',
        availabilityTemplate: 'Best practice: add availability_template with value_template',
        jinja2SyntaxError: 'Check {% set %} syntax',
        pasteYamlLabel: 'Paste YAML to check',
        clearBtn: 'Clear',
        validateBtn: 'Validate YAML',
        checkConfigBtn: 'Check HA Configuration',
        checkConfigInfo: "Runs HA's built-in validator (homeassistant.check_config). Detects YAML syntax errors and invalid configuration keys.",
        clickToCheck: 'Click the button to check configuration',
        checkingConfig: 'Checking HA configuration...',
        pasteHint: 'Paste YAML file content here...',
        clientValidation: 'simple rules of the card, in the browser',
        scanEntitiesBtn: 'Scan Entities',
        scanEntityInfo: 'Scans entity names, templates, and YAML syntax for common encoding issues',
        scanEntityHint: 'Scanning for potential issues...',
        checkTemplateBtn: 'Check Template',
        templateLabel: 'Template:',
        scanSystemBtn: 'Scan System',
        entityCheckInfo: 'Scans readable automations for possible references to non-existent entities. Script configurations are not checked.',
        analyzingEntities: 'Analyzing entities...',
        clickToScanEntities: 'Click the button to scan entities',
        templateTesterInfo: 'Test Jinja2 templates directly via HA API. Same as Dev Tools › Template, but built into the card.',
        jinja2Template: 'Jinja2 Template',
        executingTemplate: 'Executing template...',
        result: 'Result',
        executeTemplate: 'Execute Template',
        locale: 'en-US',
        guideTabLabel: '📖 Guide',
        automationsDesc: 'Automations',
        brokenRefsTitle: 'Broken References',
        noRefs: 'No broken references!',
        unavailableTitle: 'Unavailable/Unknown Entities',
        noDescTitle: 'Automations without Description',
        scanSystemInfo: 'HA system information: version, entity, device, area, and component counts.',
        clickToScanSystem: 'Click the button to scan system',
        partialError: 'Partial Error',
        critical: 'critical',
        moreCount: '...and {count} more',
        entitiesWithoutFriendlyName: 'Entities without a display name',
        entitiesInHA: 'Entities in HA',
        automationsCount: 'Automations',
        scriptsCount: 'Scripts',
        brokenRefsCount: 'Broken refs',
        haVersion: 'HA version',
        topDomains: 'Top domains',
      },
    };
    return T[this._lang] || T.en;
  }

  setConfig(config) {
    // DB1 keys (variant, tabs, appearance, actions ...) are validated by the
    // shared layout module and may throw; keys read before 5.4 (title,
    // default_tab, compact, show_support) never throw.
    const safeConfig = config && typeof config === 'object' && !Array.isArray(config) ? config : {};
    const layout = YC_LAYOUT_API.normalizeCardLayoutConfig(safeConfig, YC_LAYOUT);
    const wasSmall = this._isSmall();
    this._raw = safeConfig;
    this._layout = layout;
    if (this._isSmall()) {
      // Small sizes read entity states only: the full card's requests,
      // listeners and observers stop, and the summary replaces its markup.
      if (!wasSmall) this._leaveFullCard();
      this._config = safeConfig;
      if (this._hass && this.isConnected) this._renderSmall();
      return;
    }
    if (wasSmall) this._leaveSmallCard();
    if (!wasSmall && JSON.stringify(this._config) === JSON.stringify(safeConfig)) return;
    this._invalidateReportSource();
    this._config = safeConfig;
    const tabs = layout.tabs;
    const requested = tabs.includes(this._config.default_tab) ? this._config.default_tab : layout.default_tab;
    if (this._config.default_tab !== undefined && this._configuredTab !== requested) this._activeTab = requested;
    this._configuredTab = requested;
    if (!tabs.includes(this._activeTab)) this._activeTab = requested;
    if (wasSmall) { this._enterFullCard(); return; }
    if (this._hass) this._render();
  }

  getCardSize() { return YC_LAYOUT_API.cardSize(this._layout || { variant: null }, YC_LAYOUT); }
  getGridOptions() { return YC_LAYOUT_API.cardGridOptions(this._layout || { variant: null }, YC_LAYOUT); }

  _isSmall() { return YC_SMALL_VARIANTS.includes(this._layout?.variant); }
  // 5.3 compact (Config check only) applies only when no size is chosen.
  _legacyCompactView() { return this._config.compact === true && !this._layout?.variant; }
  _visibleTabs() { return this._layout?.tabs || YC_TABS; }
  _guideVisible() { return this._visibleTabs().includes('common-issues') && this._layout?.show_help !== false; }
  // Only adds rules for options introduced in 5.4, so 5.3 configurations render unchanged.
  // 5.4.1: card layout show_title: false (set by the full-card window, whose
  // header carries the title) and the sidebar panel's toolbar on a phone hide
  // only the card's own title; its actions and version stay.
  _optionCss() {
    if (this._layout?.show_header === false) return '\n.card-header .card-title-icon, .card-header h2, .card-header .version-badge { display:none; }';
    return YC_LAYOUT_API.showTitle(this._raw) ? '' : '\n.card-header .card-title-icon, .card-header h2 { display:none; }';
  }

  // Full card -> small summary while connected: the same teardown as a real
  // disconnect (requests fenced, listeners and observers stopped), but hass
  // stays so the summary renders at once.
  _leaveFullCard() {
    if (this.isConnected) this._detachFullCard();
    this._renderedMode = null;
  }

  _leaveSmallCard() {
    this._unbindSmall?.(); this._unbindSmall = null;
    this._lastSmallHtml = null; this._renderedMode = null;
    if (this._fullDialog?.isConnected) this._fullDialog.close();
    this._fullDialog = null;
    this.shadowRoot.replaceChildren();
  }

  // Small summary -> full card: the full card starts as on a first connection.
  _enterFullCard() {
    this._themeApplied = false;
    if (this.isConnected) this.connectedCallback();
  }

  // Administrator only, and only through the integration's ha_yaml_checker.scan action.
  _smallActions() {
    const hass = this._hass;
    if (hass?.user?.is_admin !== true || !hass.services?.[YC_DOMAIN]?.scan) return [];
    const pl = this._lang === 'pl';
    return [{ id: 'check', label: pl ? 'Sprawdź teraz' : 'Check now', icon: 'mdi:file-search-outline', disabled: !!this._smallScanBusy }];
  }

  _smallGesture(which) {
    const descriptor = YC_LAYOUT_API.tapAction(this._layout, which);
    if (descriptor.kind === 'open-full') {
      const title = typeof this._raw?.title === 'string' && this._raw.title.trim() ? this._raw.title : 'YAML Checker';
      this._fullDialog = YC_LAYOUT_API.openFullCardDialog(this, YC_TAG, YC_LAYOUT_API.fullConfigFor(this._raw), { hass: this._hass, title, language: this._lang });
      if (this._guardedDialog !== this._fullDialog) { this._guardedDialog = this._fullDialog; ycGuardSpace(this._fullDialog); }
      return true;
    }
    return YC_LAYOUT_API.fireTapAction(this, descriptor, null);
  }

  _renderSmall() {
    const root = this.shadowRoot;
    if (this._renderedMode !== 'small' || !root.querySelector('[data-yc-small]')) {
      this._unbindSmall?.(); this._unbindSmall = null;
      root.innerHTML = `<style>${YC_LAYOUT_API.layoutCss}${YC_SMALL_CSS}</style><div data-yc-small></div>`;
      this._renderedMode = 'small'; this._lastSmallHtml = null;
    }
    const host = root.querySelector('[data-yc-small]');
    const compact = this._layout.variant === 'compact';
    const missing = ycMissing(this);
    const summary = ycSummaryWithMissing(ycSummary(this._hass, { actions: this._smallActions(), compact }), missing, compact);
    host.toggleAttribute('data-yc-missing', !!missing);
    host.toggleAttribute('data-yc-state', !!summary.stateLine);
    const markup = YC_LAYOUT_API.renderSummary(this._layout, summary, _esc);
    const html = `${markup}\u0000${JSON.stringify([summary.detail, summary.parts, summary.short])}`;
    if (html === this._lastSmallHtml) return;
    const active = root.activeElement;
    const focusAction = active?.dataset?.hatAction || this._smallRefocus || null;
    const focusOpen = active?.hasAttribute?.('data-hat-open');
    this._unbindSmall?.();
    this._lastSmallHtml = html;
    host.innerHTML = markup;
    ycDecorateSmall(host, summary, typeof this._layout?.name === 'string' && this._layout.name ? this._layout.name : '');
    const open = host.querySelector('[data-hat-open]');
    const gesture = which => YC_LAYOUT_API.tapAction(this._layout, which).kind !== 'none' ? () => this._smallGesture(which) : undefined;
    this._unbindSmall = open ? YC_LAYOUT_API.bindCardActions(open, { tap: () => this._smallGesture('tap'), hold: gesture('hold'), doubleTap: gesture('double_tap') }) : null;
    host.querySelectorAll('[data-hat-action]').forEach(button => {
      // A held Enter presses a button again and again.
      button.addEventListener('keydown', event => { if (event.repeat) event.preventDefault(); });
      button.addEventListener('click', event => {
        event.stopPropagation();
        if (button.dataset.hatAction !== 'check') return;
        // A second tap right after the first is the same wish. The gap is
        // between the events themselves: one made while the question or the
        // scan was on screen arrives late but keeps its time.
        const since = event.timeStamp - (this._lastCheckTap ?? -Infinity);
        this._lastCheckTap = event.timeStamp;
        if (since >= 0 && since < 600) return;
        this._runSmallCheck();
      });
    });
    const action = focusAction ? host.querySelector(`[data-hat-action="${focusAction.replace(/[^a-z0-9_]/g, '')}"]`) : null;
    // A busy (disabled) action cannot hold focus; it gets it back when enabled.
    this._smallRefocus = action?.disabled ? focusAction : null;
    const refocus = action && !action.disabled ? action : focusOpen ? open : null;
    refocus?.focus({ preventScroll: true });
  }

  // Check now: asks first, then calls the administrator-only
  // ha_yaml_checker.scan action. The scan only reads the configuration files;
  // the sensors it updates refresh this surface.
  async _runSmallCheck() {
    const hass = this._hass;
    if (this._smallScanBusy || hass?.user?.is_admin !== true || !hass.services?.[YC_DOMAIN]?.scan) return;
    const question = this._lang === 'pl'
      ? 'Sprawdzić teraz składnię plików konfiguracji? Skan tylko czyta pliki (bez secrets.yaml) i aktualizuje sensory YAML Checker.'
      : 'Check the configuration file syntax now? The scan only reads the files (never secrets.yaml) and updates the YAML Checker sensors.';
    if (!this.ownerDocument.defaultView.confirm(question)) return;
    const epoch = this._requestEpoch;
    this._smallScanBusy = true;
    this._renderSmall();
    let failure = null;
    try { await hass.callService(YC_DOMAIN, 'scan', {}); } catch (error) { failure = error || {}; }
    if (this._isNotLoaded(failure)) ycCheckEntry(this);
    // Another user, role or connection now: the answer is not theirs.
    if (epoch !== this._requestEpoch) return;
    this._smallScanBusy = false;
    if (!this.isConnected || !this._isSmall()) return;
    this._renderSmall();
    this.dispatchEvent(new CustomEvent('hass-notification', { bubbles: true, composed: true, detail: {
      message: !failure ? (this._lang === 'pl' ? 'Skan plików zakończony.' : 'File scan finished.') : this._isNotLoaded(failure) ? this._notLoadedMessage()
        : (this._lang === 'pl' ? 'Nie udało się uruchomić skanu.' : 'The scan could not run.') } }));
  }

  _sanitize(s) { try { return decodeURIComponent(escape(s)); } catch(e) { return s; } }

  _esc(s) {
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  _invalidateRequests() {
    this._invalidateReportSource();
    this._requestEpoch++;
    this._pasteCheckSeq++;
    this._templateCheckSeq++;
    this._checkResult = this._entityResult = this._scanResult = null;
    this._pasteSyntax = this._pasteErrors = this._pasteValidatedValue = null;
    this._templateResult = null;
    this._checkLoading = this._entityLoading = this._scanLoading = this._templateLoading = this._smallScanBusy = false;
  }


  // The report store keeps only reviewed measurements from explicit native runs.
  // It never reads YAML/template drafts or writes settings on open/refresh/export.
  _invalidateReportSource(scope) {
    this._yamlReports.invalidate(scope);
    this._reportRevision++;
    this._exportDialog?.contextChanged();
  }

  _beginReport(scope) {
    const token = this._yamlReports.begin(scope);
    this._reportRevision++;
    this._exportDialog?.contextChanged();
    return token;
  }

  _finishReport(token, result) {
    if (!this._yamlReports.finish(token, result)) return;
    this._reportRevision++;
    this._exportDialog?.contextChanged();
  }

  _reportContext() {
    const hass = this._hass;
    return {
      role: hass?.user?.is_admin === true ? 'admin' : 'user',
      userId: hass?.user?.id || (hass?.user ? 'local-session' : 'no-user'),
      connectionId: 'yaml-connection-' + this._reportConnectionEpoch,
      datasetId: 'yaml-check-observations', revision: this._reportRevision,
      connected: this._reportOnline(),
      canExport: !!hass?.user, sourceConfirmed: this._yamlReports.hasObserved(),
    };
  }

  _openYamlReport(opener) {
    if (!this._exportDialog) this._exportDialog = createExportDialog({
      root: this.shadowRoot, getLanguage: () => this._lang,
      getContext: () => this._reportContext(), createUiV3,
      policy: {id:'yaml-observed-checks-v1',
        allowlistedFields:['schema','status','sourceLimit','checks.scope','checks.method','checks.source','checks.timeSource','checks.phase','checks.observedAt','checks.status','checks.metrics.checks','checks.metrics.errors','checks.metrics.warnings','checks.metrics.hints','checks.metrics.skipped','checks.metrics.notChecked','checks.metrics.entities','checks.metrics.automations','checks.metrics.scripts','checks.metrics.checkedReferences','checks.metrics.duplicateIds','checks.metrics.problemStates','checks.metrics.unnamedEntities','checks.metrics.undescribedAutomations','checks.metrics.files','checks.metrics.devices','checks.metrics.areas','checks.metrics.logErrors','checks.metrics.logWarnings','checks.metrics.components','checks.metrics.lines','checks.metrics.syntaxErrors','checks.limitations','checks.timing.durationMs','checks.timing.checkOrdinal','checks.locations.kind','checks.locations.fileSlot','checks.locations.line','checks.locations.column','checks.locationCoverage'],
        neverInclude:['tokens','users','addresses','raw_config','yaml','raw_template','template_output','raw_errors','entity_ids','names','paths']},
      formats:['json','csv','txt'], defaultFormat:'json', defaultFilename:'yaml-check-report.json',
      buildPayload: ({draft}) => this._yamlReports.build({...draft,language:this._lang}),
      performDownload: args => this._downloadYamlReport(args),
    });
    this._exportDialog.open({opener});
  }

  _downloadYamlReport({blob,filename,signal,context}) {
    const current = this._reportContext();
    if (signal.aborted || !current.connected || !current.canExport || !current.sourceConfirmed
      || ['role','userId','connectionId','datasetId','revision'].some(key => current[key] !== context[key])) return {outcome:'unknown'};
    const url = URL.createObjectURL(blob);
    const anchor = this.ownerDocument.createElement('a');
    anchor.href = url; anchor.download = filename;
    // Use the one Blob frozen by W6, without reserializing or repeating a check.
    this.shadowRoot.append(anchor);
    try { anchor.click(); } finally { anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
    return {outcome:'initiated'}; // Browser handoff provides no disk-save confirmation.
  }


  _reportOnline() { return this.isConnected && this._reportTransportAvailable(); }

  _reportTransportAvailable() {
    return !!this._hass && this._hass?.connection?.connected !== false
      && this._reportEventConnected !== false && this._reportBrowserOnline !== false && navigator.onLine !== false;
  }

  _onReportConnectionChange(event) {
    if (event?.type === 'disconnected') this._reportEventConnected = false;
    if (event?.type === 'ready') this._reportEventConnected = true;
    if (event?.type === 'offline') this._reportBrowserOnline = false;
    if (event?.type === 'online') this._reportBrowserOnline = true;
    this._reportConnectionEpoch++;
    this._reportConnected = !!this._hass && this._hass?.connection?.connected !== false;
    this._invalidateRequests();
    this._refreshTab(this._activeTab);
  }

  _listenReportConnection(connection) {
    if (connection === this._reportEventConnection) return;
    if (this._reportEventConnection) for (const event of ['ready','disconnected']) {
      this._reportEventConnection.removeEventListener(event, this._reportOffline);
    }
    this._reportEventConnection = null;
    this._reportEventConnected = undefined;
    if (typeof connection?.addEventListener === 'function' && typeof connection?.removeEventListener === 'function') {
      this._reportEventConnection = connection;
      for (const event of ['ready','disconnected']) connection.addEventListener(event, this._reportOffline);
    }
  }

  connectedCallback() {
    if (this._hass) ycAskEntry(this);
    if (this._isSmall()) {
      if (this._hass) this._renderSmall();
      return;
    }
    if (this._hass) this._applyTheme(this._hass);
    this._listenReportConnection(this._hass?.connection);
    window.addEventListener('offline', this._reportOffline);
    window.addEventListener('online', this._reportOffline);
    // Dashboard editing can reattach this element without assigning hass again.
    // Restore the cleared shell and drafts; checks remain manual and invalidated.
    if (this._hass && !this._firstRender) {
      this._firstRender = true;
      this._render();
    }
  }

  _requestContext() {
    const epoch = this._requestEpoch;
    const source = this._hass;
    const current = () => epoch === this._requestEpoch && this._reportTransportAvailable();
    const guarded = method => async (...args) => {
      if (!current()) throw Error('Request cancelled');
      const result = await source[method](...args);
      if (!current()) throw Error('Request cancelled');
      return result;
    };
    return { current, hass: { ...source, callApi: guarded('callApi'), callWS: guarded('callWS') } };
  }

  // The integration is installed but its entry is not loaded (5.4.4).
  _isNotLoaded(error) {
    return error?.code === 'not_loaded' || (error?.translation_key === 'not_loaded' && error?.translation_domain === YC_DOMAIN);
  }

  _notLoadedMessage() { return ycNeedsIntegration(this._hass) ? ycNeedsText(this._lang === 'pl') : ycStateText(this._hass, ycFullState(this._hass) || 'not_loaded', this._lang === 'pl'); }

  _askEntry() { ycAskEntry(this); }

  // Never sets hass: an answer must not start the next question.
  _entryAnswered() {
    if (this._isSmall()) this._renderSmall();
    else if (this._firstRender) this._updateLastScan();
  }

  // Home Assistant's own words (English, or a template's): only for a labelled detail.
  _errorDetail(error) {
    for (const value of [error?.body?.message, error?.message, error?.error?.message, error]) {
      if (typeof value === 'string' && value.trim()) return value;
    }
    return '';
  }

  // A sentence in the user's language for every failure, never a code or raw text.
  _errorMessage(error) {
    const pl = this._lang === 'pl', status = error?.status_code, code = error?.code;
    if (this._isNotLoaded(error)) return this._notLoadedMessage();
    if (code === 3 || !this._reportTransportAvailable()) return pl ? 'Utracono połączenie z Home Assistant. Spróbuj ponownie, gdy wróci.' : 'The connection to Home Assistant was lost. Try again when it is back.';
    if (status === 401 || status === 403 || code === 'unauthorized') return pl ? 'To sprawdzenie wymaga konta administratora.' : 'This check requires an administrator account.';
    if (status === 404 || code === 'unknown_command') return pl ? 'Home Assistant nie udostępnia tego sprawdzenia.' : 'Home Assistant does not offer this check.';
    return pl ? 'Home Assistant nie wykonał żądania. Spróbuj ponownie za chwilę.' : 'Home Assistant did not complete the request. Try again in a moment.';
  }

  // ── HA Config Check ──────────────────────────────────────────────────────
  // Home Assistant joins its messages with newlines, and one message (a YAML
  // parser error) has several lines: a new one begins only where its own
  // wording begins.
  static checkMessages(raw) {
    const start = /^(Invalid config|Error loading |Integration error: |Component error: |Platform error |Setup of package |File not found: |File configuration\.yaml not found|Error importing config platform |Unexpected error )/;
    const messages = [];
    for (const line of String(raw).split('\n')) {
      if (!line.trim()) continue;
      if (messages.length && !start.test(line)) messages[messages.length - 1] += '\n' + line;
      else messages.push(line);
    }
    return messages;
  }

  async _runConfigCheck() {
    const context = this._requestContext();
    const hass = context.hass;
    if (!this._reportTransportAvailable()) return;
    if (hass?.user?.is_admin !== true || this._checkLoading) return;
    this._checkLoading = true;
    const reportToken = this._beginReport('config');
    this._checkResult = null;
    this._refreshTab('config-check');

    try {
      const result = await hass.callApi('POST', 'config/core/check_config');
      // HA API returns errors/warnings as string or null, not array
      const rawErrors = result.errors;
      const rawWarnings = result.warnings;
      const parseMessages = (raw) => {
        if (!raw) return [];
        if (Array.isArray(raw)) return raw.map(e => typeof e === 'string' ? { message: e } : e);
        if (typeof raw === 'string') {
          // Split multi-line error string into individual messages
          return HAYamlChecker.checkMessages(raw).map(line => {
            // Try to extract component and details
            const match = line.match(/^(?:Invalid config for \[(\w+)\]:?\s*)?([\s\S]+)/i);
            return { message: line, component: match ? match[1] : null, detail: match ? match[2] : line };
          });
        }
        return [{ message: JSON.stringify(raw) }];
      };
      this._checkResult = {
        ok: result.result === 'valid' && !parseMessages(rawErrors).length ? true : result.result === 'invalid' || parseMessages(rawErrors).length ? false : null,
        errors: parseMessages(rawErrors),
        warnings: parseMessages(rawWarnings),
        // The exported report counts messages, not their lines.
        raw: { ...result, errors: parseMessages(rawErrors), warnings: parseMessages(rawWarnings) },
        ts: ycClock(this._hass, Date.now()),
      };
    } catch (e) {
      if (!context.current()) return;
      // Without the REST endpoint the card still runs Home Assistant's own
      // validation, as 4.x did: the core action homeassistant.check_config
      // returns only after checking and fails when the configuration is
      // invalid. Any other failure leaves the result unknown.
      const ts = () => ycClock(this._hass, Date.now());
      let service = null;
      try {
        await hass.callService('homeassistant', 'check_config', {});
        service = { result: 'valid', errors: null };
      } catch (serviceError) {
        const message = this._errorDetail(serviceError);
        const invalid = message.match(/configuration is not valid:\s*([\s\S]*)$/i);
        if (invalid) service = { result: 'invalid', errors: invalid[1].trim() || message };
      }
      if (!context.current()) return;
      this._checkResult = service ? {
        ok: service.result === 'valid',
        errors: service.errors ? HAYamlChecker.checkMessages(service.errors).map(message => ({ message })) : [],
        warnings: [],
        raw: { ...service, errors: service.errors ? HAYamlChecker.checkMessages(service.errors) : null },
        viaService: true,
        ts: ts(),
      } : {
        ok: null,
        errors: [],
        warnings: [],
        ts: ts(),
        note: this._lang === 'pl' ? 'Nie udało się uruchomić natywnej walidacji HA; wynik nieznany.' : 'Home Assistant validation could not run; result unknown.',
        apiError: true,
      };
    }
    this._finishReport(reportToken, this._checkResult);
    this._checkLoading = false;
    this._refreshTab('config-check');
  }

  // ── Entity Validator ─────────────────────────────────────────────────────
  // Extract possible entity references from configuration values, not service names.
  _entityReferences(config) {
    const domains = new Set(['light','switch','sensor','binary_sensor','input_boolean','input_number',
      'input_select','input_datetime','input_text','automation','script','scene','person',
      'device_tracker','media_player','climate','cover','fan','vacuum','camera','lock',
      'alarm_control_panel','weather','sun','zone','group','counter','timer','number',
      'select','button','text','event']);
    const scriptServices = new Set(['turn_on', 'turn_off', 'toggle', 'reload']);
    const refs = new Set();
    const visit = (value, key = '') => {
      if (typeof value === 'string') {
        if (['alias', 'description', 'id'].includes(key)) return;
        if (key === 'service' || key === 'action') {
          // Calling script.example directly does refer to a script entity.
          if (/^script\.[a-z0-9_]+$/.test(value) && !scriptServices.has(value.slice(7))) refs.add(value);
          if (/{{|{%/.test(value)) {
            for (const match of value.matchAll(/\b(?:states|is_state|is_state_attr|state_attr|has_value)\s*\(\s*(['"])([a-z_]+\.[a-z0-9_]+)\1/g)) {
              if (domains.has(match[2].split('.')[0])) refs.add(match[2]);
            }
            for (const match of value.matchAll(/(['"])(script\.[a-z0-9_]+)\1/g)) {
              if (!scriptServices.has(match[2].slice(7))) refs.add(match[2]);
            }
          }
          return;
        }
        if (/{{|{%/.test(value)) {
          // Jinja variables may have methods such as text.split; only static
          // entity literals and HA's states object reveal entity dependencies.
          for (const match of value.matchAll(/\b(?:states|is_state|is_state_attr|state_attr|has_value)\s*\(\s*(['"])([a-z_]+\.[a-z0-9_]+)\1/g)) {
            if (domains.has(match[2].split('.')[0])) refs.add(match[2]);
          }
          for (const match of value.matchAll(/\bstates\.([a-z_]+\.[a-z0-9_]+)\b/g)) {
            if (domains.has(match[1].split('.')[0])) refs.add(match[1]);
          }
          if (!['event_type', 'icon'].includes(key)) {
            for (const match of value.matchAll(/(['"])([a-z_]+\.[a-z0-9_]+)\1/g)) {
              if (domains.has(match[2].split('.')[0])) refs.add(match[2]);
            }
          }
          return;
        }
        // Event names and notification icons can contain domain-like words.
        if (['event_type', 'icon'].includes(key)) return;
        for (const ref of value.match(/[a-z_]+\.[a-z0-9_]+/g) || []) {
          if (domains.has(ref.split('.')[0])) refs.add(ref);
        }
      } else if (Array.isArray(value)) {
        value.forEach(item => visit(item, key));
      } else if (value && typeof value === 'object') {
        Object.entries(value).forEach(([childKey, child]) => {
          if (key === 'entities' && /^[a-z_]+\.[a-z0-9_]+$/.test(childKey)
            && domains.has(childKey.split('.')[0])) refs.add(childKey);
          visit(child, childKey);
        });
      }
    };
    visit(config);
    return refs;
  }

  async _runEntityValidation() {
    const context = this._requestContext();
    const hass = context.hass;
    if (!this._reportTransportAvailable()) return;
    if (this._entityLoading) return;
    this._entityLoading = true;
    const reportToken = this._beginReport('entities');
    this._entityResult = null;
    this._refreshTab('entity-validator');

    try {
      // Fetch all states (all entity IDs)
      const states = hass.states;
      const allEntityIds = new Set(Object.keys(states));

      // The native command is per automation. A failed read must not turn into
      // a green "no broken references" result.
      const automationIds = Object.keys(states).filter(id => id.startsWith('automation.'));
      const automations = [];
      let unreadableAutomations = 0;
      if (hass.user?.is_admin) {
        for (let offset = 0; offset < automationIds.length; offset += 8) {
          const batch = await Promise.all(automationIds.slice(offset, offset + 8).map(async entityId => {
            try {
              const response = await hass.callWS({ type: 'automation/config', entity_id: entityId });
              return response?.config && typeof response.config === 'object' ? response.config : null;
            } catch (_) { return null; }
          }));
          if (!context.current()) return;
          for (const config of batch) config ? automations.push(config) : unreadableAutomations++;
        }
      } else unreadableAutomations = automationIds.length;
      const scripts = [];

      // Count domain stats
      const domainCounts = {};
      for (const id of allEntityIds) {
        const domain = id.split('.')[0];
        domainCounts[domain] = (domainCounts[domain] || 0) + 1;
      }

      // Find broken entity refs in automation triggers/conditions/actions
      const broken = [];
      const checked = [];
      const dupIds = [];

      const seenIds = {};
      const references = automations.map(auto => this._entityReferences(auto));
      for (const [index, auto] of automations.entries()) {
        // Check duplicate automation IDs
        const autoId = auto.id || auto.entity_id || '';
        if (autoId && seenIds[autoId]) {
          dupIds.push({ id: autoId, alias: auto.alias || autoId });
        } else if (autoId) {
          seenIds[autoId] = true;
        }

        for (const ref of references[index]) {
          if (!allEntityIds.has(ref)) {
            broken.push({
              entity: ref,
              in: auto.alias || auto.id || 'automation',
              type: 'automation',
            });
          } else {
            checked.push(ref);
          }
        }
      }

      // Deduplicate broken
      const brokenMap = {};
      for (const b of broken) {
        const key = b.entity + '|' + b.in;
        if (!brokenMap[key]) brokenMap[key] = b;
      }
      const brokenUniq = Object.values(brokenMap);

      // FUNC-1: Check unavailable/unknown entities
      const problemStates = Object.entries(hass.states)
        .filter(([id, s]) => ['unavailable', 'unknown'].includes(s.state))
        .map(([id, s]) => ({ entity: id, state: s.state, name: s.attributes?.friendly_name || id }));

      // FUNC-1: Check entities without friendly_name
      const noFriendlyName = Object.entries(hass.states)
        .filter(([id, s]) => !s.attributes?.friendly_name)
        .map(([id]) => id)
        .slice(0, 50);

      // FUNC-1: Check automations without description
      const autoNoDesc = automations
        .filter(a => !a.description)
        .map(a => ({ id: a.id || a.entity_id || '?', alias: a.alias || null }));

      // Reuse the same references for detail groups so services do not reappear.
      const scriptRefs = [];
      const sceneRefs = [];
      const inputRefs = [];
      for (const [index, auto] of automations.entries()) {
        const label = auto.alias || auto.id || '?';
        for (const ref of references[index]) {
          if (allEntityIds.has(ref)) continue;
          if (ref.startsWith('script.')) scriptRefs.push({ auto: label, script: ref });
          if (ref.startsWith('scene.')) sceneRefs.push({ auto: label, scene: ref });
          if (/^input_(boolean|number|select|text|datetime)\./.test(ref)) inputRefs.push({ auto: label, helper: ref });
        }
      }

      if (!context.current()) return;
      this._entityResult = {
        totalEntities: allEntityIds.size,
        totalAutomations: automationIds.length,
        totalScripts: Object.keys(states).filter(id => id.startsWith('script.')).length,
        unreadableAutomations,
        scriptConfigStatus: 'unsupported',
        domainCounts,
        broken: brokenUniq,
        dupIds,
        problemStates,
        noFriendlyName,
        autoNoDesc,
        scriptRefs,
        sceneRefs,
        inputRefs,
        checkedCount: new Set(checked).size,
        ts: ycClock(this._hass, Date.now()),
      };
    } catch (e) {
      if (!context.current()) return;
      this._entityResult = { error: this._errorMessage(e), cause: e, ts: ycClock(this._hass, Date.now()) };
    }

    this._finishReport(reportToken, this._entityResult);
    this._entityLoading = false;
    this._refreshTab('entity-validator');
  }

  // ── File Scanner ─────────────────────────────────────────────────────────
  async _runFileScan() {
    const context = this._requestContext();
    const hass = context.hass;
    if (!this._reportTransportAvailable()) return;
    if (this._scanLoading) return;
    this._scanLoading = true;
    const reportToken = this._beginReport('files');
    this._scanResult = { files: [], ts: null };
    this._refreshTab('file-scanner');

    try {
      const configInfo = await hass.callApi('GET', 'config');
      const registry = async type => {
        try { const rows = await hass.callWS({ type }); return Array.isArray(rows) ? rows.length : null; }
        catch (_) { return null; }
      };
      const [entityCount, deviceCount, areaCount] = await Promise.all([
        registry('config/entity_registry/list'),
        registry('config/device_registry/list'),
        registry('config/area_registry/list'),
      ]);
      const haVersion = configInfo.version || '?';

      // Error and warning entries from HA's system log (administrators only):
      // structured records, not a download and text search of the whole log file.
      let logErrors = '?';
      let logWarnings = '?';
      try {
        if (hass?.user?.is_admin !== true) throw Error('administrators only');
        const logs = await hass.callWS({ type: 'system_log/list' });
        if (Array.isArray(logs)) {
          logErrors = logs.filter(entry => entry && ['ERROR', 'CRITICAL'].includes(entry.level)).length;
          logWarnings = logs.filter(entry => entry && entry.level === 'WARNING').length;
        }
      } catch(e) { /* no log access */ }

      let scannedFiles = null;
      let includeReferences = null;
      let graph = null;
      let notLoaded = false;
      let syntaxCause = null;
      if (hass?.user?.is_admin && hass?.config?.components?.includes('ha_yaml_checker')) {
        try {
          const result = await hass.callWS({ type: 'ha_yaml_checker/scan_files' });
          if (result?.schema === 'ha-yaml-file-scan-v2' && result.scope === 'include_graph' && Array.isArray(result.files)) {
            // 5.4 integration: every file reached from configuration.yaml through
            // the include graph, with config-relative paths.
            graph = HAYamlChecker.graphResult(result);
          } else if (result?.schema === 'ha-yaml-file-scan-v1' && result.scope === 'top_level_syntax_only'
            && Array.isArray(result.files) && result.files.length <= HAYamlChecker.KEY_FILES.length) {
            scannedFiles = new Map(result.files.filter(row => row && typeof row.file === 'string'
              && ['pass', 'fail', 'skipped'].includes(row.status)).map(row => [row.file, row]));
            const references = result.not_covered?.include_references;
            if (Number.isSafeInteger(references) && references >= 0) includeReferences = references;
          }
        } catch (error) {
          if (!context.current()) return;
          // File syntax stays unknown when the parser cannot run.
          notLoaded = this._isNotLoaded(error);
          if (notLoaded) ycCheckEntry(this);
          if (!notLoaded) syntaxCause = error || {};
        }
      }
      if (!context.current()) return;
      this._scanResult = {
        haVersion,
        entityCount: entityCount ?? '?',
        deviceCount: deviceCount ?? '?',
        areaCount: areaCount ?? '?',
        logErrors,
        logWarnings,
        configDir: configInfo.config_dir || '?',
        components: configInfo.components ? configInfo.components.length : '?',
        unit: configInfo.unit_system ? configInfo.unit_system.length_unit || 'km' : '?',
        ts: ycClock(this._hass, Date.now()),
        fileSyntaxAvailable: scannedFiles !== null || graph !== null,
        notLoaded,
        syntaxCause,
        includeReferences,
        ...(graph || { files: HAYamlChecker.KEY_FILES.map(f => ({ ...f, status: scannedFiles?.get(f.path)?.status || 'unknown',
          reason: scannedFiles?.get(f.path)?.reason, line: scannedFiles?.get(f.path)?.line,
          column: scannedFiles?.get(f.path)?.column })) }),
      };
    } catch (e) {
      if (!context.current()) return;
      this._scanResult = {
        files: HAYamlChecker.KEY_FILES.map(f => ({ ...f, status: 'unknown' })),
        ts: ycClock(this._hass, Date.now()),
        error: this._errorMessage(e),
        cause: e,
      };
    }

    this._finishReport(reportToken, this._scanResult);
    this._scanLoading = false;
    this._refreshTab('file-scanner');
  }

  // ── Template Tester ──────────────────────────────────────────────────────
  async _runTemplateTester() {
    const context = this._requestContext();
    const hass = context.hass;
    const template = this._templateValue;
    if (!template.trim()) return;
    if (!this._reportTransportAvailable()) return;
    // POST /api/template is administrator-only: never send it for anyone else.
    if (hass?.user?.is_admin !== true) return;
    if (this._templateLoading) return;
    const sequence = ++this._templateCheckSeq;
    this._templateLoading = true;
    const reportToken = this._beginReport('template');
    this._templateResult = null;
    this._refreshTab('template-tester');

    try {
      const result = await hass.callApi('POST', 'template', { template });
      if (sequence !== this._templateCheckSeq) return;
      this._templateResult = { ok: true, value: result, ts: ycClock(this._hass, Date.now()) };
    } catch (e) {
      if (!context.current()) return;
      if (sequence !== this._templateCheckSeq) return;
      this._templateResult = { ok: false, error: this._errorMessage(e), cause: e, ts: ycClock(this._hass, Date.now()) };
    }

    this._finishReport(reportToken, this._templateResult);
    this._templateLoading = false;
    this._refreshTab('template-tester');
  }

  // ── Paste & Validate ─────────────────────────────────────────────────────
  async _runPasteValidation(value) {
    const context = this._requestContext();
    const hass = context.hass;
    if (!this._reportTransportAvailable()) return;
    const sequence = ++this._pasteCheckSeq;
    const reportToken = this._beginReport('paste');
    this._pasteValue = value;
    this._pasteValidatedValue = value;
    this._pasteErrors = this._validateYAML(value);
    this._pasteSyntax = { status: 'checking' };
    this._refreshTab('paste-validate');
    const installed = hass?.config?.components?.includes('ha_yaml_checker');
    if (!installed || !hass.user) {
      this._pasteSyntax = { status: 'unsupported' };
      this._finishReport(reportToken, {syntax:this._pasteSyntax,heuristic:this._pasteErrors});
      this._refreshTab('paste-validate');
      return;
    }
    // Same limit as the integration's parser (syntax.py MAX_BYTES): larger text is never sent.
    if (HAYamlChecker.utf8Length(value) > HAYamlChecker.PASTE_MAX_BYTES) {
      this._pasteSyntax = { schema: 'ha-yaml-syntax-v1', status: 'unsupported', reason: 'too_large' };
      this._finishReport(reportToken, {syntax:this._pasteSyntax,heuristic:this._pasteErrors});
      this._refreshTab('paste-validate');
      return;
    }
    try {
      const result = await hass.callWS({ type: 'ha_yaml_checker/check_syntax', yaml: value });
      if (sequence !== this._pasteCheckSeq) return;
      this._pasteSyntax = result?.schema === 'ha-yaml-syntax-v1'
        && ['valid', 'invalid', 'unsupported'].includes(result.status)
        ? result : { status: 'unavailable' };
      this._pasteErrors = this._parserCheckedFindings(this._pasteErrors);
    } catch (error) {
      if (!context.current() || sequence !== this._pasteCheckSeq) return;
      const unsupported = ['unauthorized', 'unknown_command'].includes(error?.code);
      if (this._isNotLoaded(error)) ycCheckEntry(this);
      this._pasteSyntax = this._isNotLoaded(error) ? { status: 'unavailable', reason: 'not_loaded' }
        : unsupported ? { status: 'unsupported', reason: error.code } : { status: 'unavailable', reason: 'no_answer' };
    }
    this._finishReport(reportToken, {syntax:this._pasteSyntax,heuristic:this._pasteErrors});
    this._refreshTab('paste-validate');
  }

  // The HA parser confirmed the syntax: guesses about YAML structure
  // (indentation, an unquoted colon, an empty value) are dropped. Jinja
  // findings stay: the YAML parser does not check templates.
  _parserCheckedFindings(findings) {
    if (this._pasteSyntax?.status !== 'valid' || !findings) return findings;
    const kept = rows => rows.filter(row => !row.parserCovered);
    return { ...findings, errors: kept(findings.errors), warnings: kept(findings.warnings) };
  }

  _validateYAML(text) {
    const errors = [];
    const warnings = [];
    const lines = text.split('\n');
    // Lines inside a multi-line value are text, not YAML structure.
    const structure = HAYamlChecker.yamlStructure(lines);
    const inValue = i => structure.scalarLines.has(i);

    // For each line the next one with content, so a long file is read once.
    const nextLine = new Array(lines.length).fill(null);
    for (let i = lines.length - 1, next = null; i >= 0; i--) {
      nextLine[i] = next;
      const content = lines[i].trim();
      if (content && !content.startsWith('#')) next = lines[i];
    }

    lines.forEach((line, i) => {
      if (/^ *\t/.test(line)) {
        errors.push({ line: i + 1, msg: this._t.tabsIndentation, severity: 'error' });
      }
      // Trailing spaces
      if (/\s+$/.test(line) && line.trim().length > 0) {
        warnings.push({ line: i + 1, msg: this._t.trailingWhitespace, severity: 'info' });
      }
      // Empty value (key with no value)
      const emptyVal = inValue(i) ? null : line.match(/^(\s*)([a-zA-Z_][a-zA-Z0-9_]*):\s*$/);
      const nextValueLine = emptyVal ? nextLine[i] : null;
      // A block mapping/list supplies the value; YAML also allows an indentless sequence.
      const hasBlockValue = nextValueLine != null && (
        nextValueLine.match(/^ */)[0].length > emptyVal[1].length ||
        (nextValueLine.match(/^ */)[0].length === emptyVal[1].length && /^ *-(?:\s|$)/.test(nextValueLine))
      );
      if (emptyVal && !hasBlockValue) {
        warnings.push({ line: i + 1, msg: this._t.emptyValue.replace('{key}', emptyVal[2]), severity: 'info', parserCovered: true });
      }
    });
    const indentIssue = structure.issue;
    if (indentIssue) {
      const msg = indentIssue.kind === 'step'
        ? this._t.inconsistentIndent.replace('{step}', indentIssue.step).replace('{unit}', indentIssue.unit)
        : indentIssue.kind === 'level'
          ? this._t.indentNoLevel.replace('{spaces}', indentIssue.spaces)
          : this._t.indentNoParent;
      // Shown only while the HA parser has not confirmed the syntax.
      warnings.push({ line: indentIssue.line, msg, severity: 'warning', parserCovered: true });
    }

    // Check duplicate root keys
    const rootKeys = {};
    lines.forEach((line, i) => {
      if (inValue(i)) return;
      const match = line.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*:/);
      if (match) {
        const key = match[1];
        if (rootKeys[key] !== undefined) {
          warnings.push({ line: i + 1, msg: this._t.duplicateRootKey.replace('{key}', key).replace('{line}', rootKeys[key] + 1), severity: 'warning' });
        } else {
          rootKeys[key] = i;
        }
      }
    });

    // Check unquoted colons in values. Only ": " (or a final ":") ends a plain
    // value; "mdi:test-tube", "10:00" or a URL are valid YAML.
    lines.forEach((line, i) => {
      if (line.trim().startsWith('#') || inValue(i)) return;
      const valueMatch = line.match(/^[\s-]*[a-zA-Z_][^:]*:\s+(.+)$/);
      if (valueMatch) {
        const val = valueMatch[1].trim();
        if (!val.startsWith('"') && !val.startsWith("'") && !val.startsWith('{') && !val.startsWith('[') && !val.startsWith('|') && !val.startsWith('>')) {
          if (/:(?:\s|$)/.test(val.replace(/\s+#.*$/, ''))) {
            warnings.push({ line: i + 1, msg: this._t.possibleUnquotedColon.replace('{value}', val.substring(0, 60)), severity: 'warning', parserCovered: true });
          }
        }
      }
    });

    // A plain (unquoted) value that starts with "{{" or "{%" is read as a YAML
    // flow mapping, not as a template: Home Assistant rejects or mangles it. The
    // YAML parser may still call it valid, so this is not hidden behind it.
    lines.forEach((line, i) => {
      if (line.trim().startsWith('#') || inValue(i)) return;
      const value = line.match(/^\s*(?:-\s+)?(?:[A-Za-z_][\w.-]*:\s+)?(\{\{|\{%)/);
      if (value) {
        warnings.push({ line: i + 1, msg: this._t.unquotedTemplate.replace('{opener}', value[1]), severity: 'warning' });
      }
    });

    // Check HA automations specific: missing alias
    const hasAutomation = lines.some(l => /^- (id:|alias:)/.test(l.trim()));
    if (hasAutomation) {
      let inBlock = false;
      let hasAlias = false;
      let blockStart = -1;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line.startsWith('- id:') || line.startsWith('- alias:')) {
          if (inBlock && !hasAlias) {
            warnings.push({ line: blockStart + 1, msg: this._t.automationNoAlias, severity: 'warning' });
          }
          inBlock = true;
          hasAlias = line.startsWith('- alias:');
          blockStart = i;
        } else if (inBlock) {
          if (line.startsWith('alias:')) hasAlias = true;
          if (line.startsWith('- ') && !line.startsWith('- id:') && !line.startsWith('- alias:') && !line.startsWith('- trigger') && !line.startsWith('- condition') && !line.startsWith('- action')) {
            // Might be start of another automation
          }
        }
      }
    }

    // Check Jinja2 template syntax (basic)
    lines.forEach((line, i) => {
      const templateMatches = line.match(/\{\{[^}]*\}\}/g) || [];
      for (const tmpl of templateMatches) {
        if ((tmpl.match(/\{\{/g) || []).length !== (tmpl.match(/\}\}/g) || []).length) {
          errors.push({ line: i + 1, msg: this._t.unclosedTemplate.replace('{value}', tmpl.substring(0, 50)), severity: 'error' });
        }
      }
    });

    // ── Check for include directives ──────────────────────────────────
    const includePattern = /(!include(?:_dir)?(?:_merge_)?(?:named|list)?\s+)("[^"]*"|'[^']*'|[^\s#]+)/;
    lines.forEach((line, i) => {
      const match = line.match(includePattern);
      if (match) {
        warnings.push({
          line: i + 1,
          msg: this._t.includeFile.replace('{directive}', match[1].trim()).replace('{file}', match[2].replace(/^(['"])(.*)\1$/, '$2')),
          severity: 'info'
        });
      }
    });

    // Deprecated syntax (F4)
    if (typeof HAYamlChecker !== 'undefined' && HAYamlChecker.DEPRECATED_PATTERNS) {
      HAYamlChecker.deprecatedPatterns(this._lang).forEach(dp => {
        lines.forEach((line, i) => {
          if (line.trim().startsWith('#')) return;
          if (dp.pattern.test(line)) {
            warnings.push({ line: i + 1, msg: dp.msg, severity: dp.severity });
          }
        });
      });
    }
    // Best practice lint (F3)
    lines.forEach((line, i) => {
      const t = line.trim();
      if (/entity_id:\s*\w+\.\w*[A-Z]/.test(t)) warnings.push({ line: i + 1, msg: this._t.entityIdConvention, severity: 'info' });
      if (t === 'mode: single') warnings.push({ line: i + 1, msg: this._t.modeSingleDefault, severity: 'info' });
         if (/delay:\s*['"]\d+['"]/.test(t)) warnings.push({ line: i + 1, msg: this._t.delayBestPractice, severity: 'info' });
         if (/secret|password|api_key|token/i.test(t) && !/!secret/.test(t) && !t.trim().startsWith('#')) warnings.push({ line: i + 1, msg: this._t.secretWarning, severity: 'warning' });
    });

    // ── Check for deprecated/renamed services ──────────────────────────────
    const servicePattern = /service:\s*["']?([a-z_]+\.[a-z_]+)["']?/i;
    lines.forEach((line, i) => {
      if (line.trim().startsWith('#')) return;
      const match = line.match(servicePattern);
      if (match) {
        const service = match[1].toLowerCase();
        const mapping = HAYamlChecker.serviceMappings(this._lang)?.[service];
        if (mapping) {
          if (mapping.replacement) {
            warnings.push({ line: i + 1, msg: this._t.serviceRenamed.replace('{old}', service).replace('{new}', mapping.replacement).replace('{version}', mapping.version), severity: mapping.severity || 'warning' });
          } else if (mapping.note) {
            warnings.push({ line: i + 1, msg: mapping.note, severity: mapping.severity || 'info' });
          }
        }
      }
      if (/brightness:\s*(\d+)/.test(line)) {
        const bm = line.match(/brightness:\s*(\d+)/);
        if (bm && parseInt(bm[1]) > 100) {
          warnings.push({ line: i + 1, msg: this._t.brightnessNote.replace('{value}', bm[1]), severity: 'info' });
        }
      }
    });

    // ── Check Jinja2 functions and filters ────────────────────────────────
    const j2f = HAYamlChecker.JINJA2_FUNCTIONS;
    if (j2f) {
      const allFuncs = new Set(j2f.functions);
      const allFilters = new Set(j2f.filters);
      const builtinJinja = new Set(['range','loop','caller','cycler','joiner','undefined','true','false','none','lipsum']);
      // Names a template defines itself ({% set %}, {% for %}, macro arguments):
      // "x.y" on such a name is an attribute, never an entity ID.
      const defined = new Set();
      for (const match of text.matchAll(/\{%[-+]?\s*(?:set|for)\s+([\w\s,]+?)\s*(?:=|in\b|%\}|[-+]%\})/g)) {
        match[1].split(',').forEach(name => { if (name.trim()) defined.add(name.trim()); });
      }
      for (const match of text.matchAll(/\{%[-+]?\s*macro\s+\w+\s*\(([^)]*)\)/g)) {
        match[1].split(',').forEach(arg => { const name = arg.split('=')[0].trim(); if (name) defined.add(name); });
      }
      lines.forEach((line, i) => {
        if (line.trim().startsWith('#')) return;
        const tplBlocks = line.match(/\{\{[^}]*\}\}/g) || [];
        for (const block of tplBlocks) {
          if (/states\.[a-z_]+\.[a-z0-9_]+/.test(block)) {
            warnings.push({ line: i + 1, msg: this._t.oldStateFormat, severity: 'warning' });
          }
          // Only a bare entity ID of a known domain ("light.kitchen") is a
          // missing-quotes mistake; trigger.entity_id, repeat.item or a
          // {% set %} name are variables and stay as they are.
          for (const ua of block.matchAll(/\b(?:states|is_state|is_state_attr|state_attr|has_value)\(\s*([a-z_]+)\.([a-z0-9_]+)\s*[,)]/g)) {
            const domain = ua[1];
            if (!HAYamlChecker.ENTITY_DOMAINS.has(domain) || HAYamlChecker.TEMPLATE_VARIABLES.has(domain) || defined.has(domain)) continue;
            warnings.push({ line: i + 1, msg: this._t.missingQuotes.replace('{arg}', ua[0].trim()), severity: 'warning' });
          }
          const funcCalls = block.matchAll(/\b([a-z_]\w*)\s*\(/g);
          for (const fc of funcCalls) {
            const name = fc[1];
            if (/\.\s*$/.test(block.slice(0, fc.index))) continue;
            if (!allFuncs.has(name) && !builtinJinja.has(name) && !allFilters.has(name)) {
              if (/^[a-z_]{2,}$/.test(name) && !['not','and','or','in','is','if','else','elif','for','set','end','macro','block','extends','include','import','from','as','with','without'].includes(name)) {
                warnings.push({ line: i + 1, msg: this._t.unknownTemplateFunction.replace('{name}', name), severity: 'warning' });
              }
            }
          }
        }
        const filterMatches = line.match(/\|\s*([a-z_]\w*)/g) || [];
        for (const fm of filterMatches) {
          const filterName = fm.replace(/^\|\s*/, '');
          if (filterName && !allFilters.has(filterName) && !allFuncs.has(filterName) && !builtinJinja.has(filterName)) {
            if (/^[a-z_]{2,}$/.test(filterName) && !['not','and','or','in','is','if','else','elif','for','set','end'].includes(filterName)) {
              warnings.push({ line: i + 1, msg: this._t.unknownFilter.replace('{name}', filterName), severity: 'warning' });
            }
          }
        }
      });
    }

    // ── Sensor/template configuration validation ──────────────────────────
    lines.forEach((line, i) => {
      if (line.trim().startsWith('#')) return;
      const stateClassMatch = line.match(/state_class:\s*["']?(\w+)["']?/);
      if (stateClassMatch) {
        const dc = HAYamlChecker.DEVICE_CLASSES;
        if (dc && dc.state_class && !dc.state_class.includes(stateClassMatch[1].toLowerCase())) {
          warnings.push({ line: i + 1, msg: this._t.invalidStateClass.replace('{value}', stateClassMatch[1]).replace('{allowed}', dc.state_class.join(', ')), severity: 'warning' });
        }
      }
      const devClassMatch = line.match(/device_class:\s*["']?(\w+)["']?/);
      if (devClassMatch) {
        const dc = HAYamlChecker.DEVICE_CLASSES;
        if (dc) {
          const allClasses = [...(dc.sensor || []), ...(dc.binary_sensor || [])];
          if (allClasses.length && !allClasses.includes(devClassMatch[1].toLowerCase())) {
            warnings.push({ line: i + 1, msg: this._t.unknownDeviceClass.replace('{value}', devClassMatch[1]), severity: 'warning' });
          }
        }
      }
      if (/^\s*value_template:/.test(line) && !/^\s*#/.test(line)) {
        const nearby = lines.slice(Math.max(0, i - 5), Math.min(lines.length, i + 15)).join(' ');
        if (!/availability_template:|availability:/.test(nearby)) {
          warnings.push({ line: i + 1, msg: this._t.availabilityTemplate, severity: 'info' });
        }
      }
    });

    // ── Jinja2 control flow validation ────────────────────────────────────
    // Tags are read over the whole text, so "{% endif" and "%}" on two lines of
    // a multi-line value still close the block. YAML comment lines, Jinja
    // comments and {% raw %} blocks are left out. Kept when the HA parser says
    // valid: it does not check Jinja, so an unclosed block fails only at runtime.
    const blank = part => part.replace(/[^\n]/g, ' ');
    const source = lines.map(line => /^\s*#/.test(line) ? '' : line).join('\n')
      .replace(/\{#[\s\S]*?#\}/g, blank)
      .replace(/\{%[-+]?\s*raw\s*[-+]?%\}[\s\S]*?\{%[-+]?\s*endraw\s*[-+]?%\}/g, blank);
    const lineAt = (() => {
      const starts = [0];
      for (let k = 0; k < source.length; k++) if (source[k] === '\n') starts.push(k + 1);
      return index => {
        let lo = 0, hi = starts.length - 1;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= index) lo = mid; else hi = mid - 1; }
        return lo;
      };
    })();
    const ifStack = [];
    const forStack = [];
    const tag = /\{%[-+]?\s*(if|endif|for|endfor|set)\b([\s\S]*?)[-+]?%\}/g;
    for (const match of source.matchAll(tag)) {
      const row = lineAt(match.index);
      const block = { line: row + 1, txt: lines[row].trim().substring(0, 40) };
      const [, name, rest] = match;
      if (name === 'if') ifStack.push(block);
      else if (name === 'for') forStack.push(block);
      else if (name === 'endif') {
        if (ifStack.length === 0) errors.push({ line: row + 1, msg: this._t.endifWithoutIf, severity: 'error' });
        else ifStack.pop();
      } else if (name === 'endfor') {
        if (forStack.length === 0) errors.push({ line: row + 1, msg: this._t.endforWithoutFor, severity: 'error' });
        else forStack.pop();
      } else if (!/^\s+[\w.]+(?:\s*,\s*[\w.]+)*\s*(?:=|$)/.test(rest) && !/^\s+\w+\s*\|/.test(rest)) {
        warnings.push({ line: row + 1, msg: this._t.jinja2SyntaxError, severity: 'warning' });
      }
    }
    ifStack.forEach(b => errors.push({ line: b.line, msg: this._t.unclosedIf.replace('{value}', b.txt), severity: 'error' }));
    forStack.forEach(b => errors.push({ line: b.line, msg: this._t.unclosedFor.replace('{value}', b.txt), severity: 'error' }));
    errors.sort((x, y) => x.line - y.line);

    return { errors, warnings, lineCount: lines.length };
  }

  // ── Render ───────────────────────────────────────────────────────────────
  _render() {
    if (!this._hass) return;
    if (this._isSmall()) { if (this.isConnected) this._renderSmall(); return; }
    const tabFocus = _rememberTabFocus(this);
    const view = _captureViewState(this.shadowRoot);
    this._exportDialog?.cancel();
    this.shadowRoot.innerHTML = `<style>${haToolsBentoCSS}
/* === HA Tools split — premium banners (donate / intro / prereq) === */

/* Donation footer — diamond top */
.donate-section {  margin: 24px 0 4px; padding: 20px 24px; position: relative; overflow: hidden;  background: linear-gradient(135deg, rgba(99,102,241,0.06), rgba(236,72,153,0.06));  border: 1px solid rgba(99,102,241,0.18); border-radius: var(--bento-radius-md, 18px);  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 18px;  font-family: 'Inter', -apple-system, sans-serif;}
.donate-section:not([data-source="own-card"])::before {  content: ''; position: absolute; top: 0; left: 0; right: 0; height: 3px;  background: linear-gradient(90deg, #6366f1, #8b5cf6, #ec4899);}
.donate-section .donate-text { flex: 1; min-width: 240px; }
.donate-section h3 {  margin: 0 0 6px; font-size: 16px; font-weight: 700; letter-spacing: -0.02em;  background: linear-gradient(135deg, #6366f1, #ec4899);  -webkit-background-clip: text; background-clip: text; color: transparent;}
.donate-section p { margin: 0; font-size: 13px; line-height: 1.55; color: var(--bento-text-secondary, #57534e); letter-spacing: -0.005em; }
.donate-buttons { display: flex; gap: 10px; flex-wrap: wrap; }
.donate-btn {  display: inline-flex; align-items: center; gap: 6px; padding: 10px 18px;  border-radius: 12px; font-weight: 700; font-size: 13px; letter-spacing: -0.005em;  text-decoration: none; transition: transform 0.2s cubic-bezier(0.4,0,0.2,1), box-shadow 0.2s, filter 0.2s;  border: 1px solid transparent;}
.donate-btn:hover { transform: translateY(-2px); filter: brightness(1.05); }
.donate-btn.coffee {  background: linear-gradient(135deg, #FFDD00, #FFC700); color: #000;  box-shadow: 0 4px 14px -2px rgba(255, 221, 0, 0.4);}
.donate-btn.coffee:hover { box-shadow: 0 8px 24px -4px rgba(255, 221, 0, 0.55); }
.donate-btn.paypal {  background: linear-gradient(135deg, #0070ba, #005ea6); color: #fff;  box-shadow: 0 4px 14px -2px rgba(0, 112, 186, 0.45);}
.donate-btn.paypal:hover { box-shadow: 0 8px 24px -4px rgba(0, 112, 186, 0.6); }
:host(.bento-dark) .donate-section { background: linear-gradient(135deg, rgba(129,140,248,0.10), rgba(244,114,182,0.10)); border-color: rgba(129,140,248,0.25); }
:host(.bento-dark) .donate-section h3 { background: linear-gradient(135deg, #a5b4fc, #f9a8d4); -webkit-background-clip: text; background-clip: text; color: transparent; }
:host(.bento-dark) .donate-section p { color: #d6d3d1; }
@media (max-width: 600px) {  .donate-section { flex-direction: column; text-align: center; padding: 18px; }  .donate-buttons { justify-content: center; width: 100%; } }

/* Prereq banner — premium */
.prereq-banner {  display: flex; align-items: flex-start; gap: 14px; padding: 16px 20px;  border-radius: var(--bento-radius-sm, 12px); margin: 0 0 16px;  font-size: 13px; line-height: 1.55; border: 1px solid;  font-family: 'Inter', sans-serif; letter-spacing: -0.005em;  position: relative; overflow: hidden;}
.prereq-banner::before {  content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px;}
.prereq-banner.prereq-error { background: rgba(239,68,68,0.06); border-color: rgba(239,68,68,0.25); color: #991b1b; }
.prereq-banner.prereq-error::before { background: linear-gradient(180deg, #ef4444, #f87171); }
.prereq-banner.prereq-info  { background: rgba(99,102,241,0.06); border-color: rgba(99,102,241,0.25); color: #4338ca; }
.prereq-banner.prereq-info::before  { background: linear-gradient(180deg, #6366f1, #8b5cf6); }
.prereq-banner .prereq-icon { font-size: 22px; line-height: 1; padding-top: 2px; flex-shrink: 0; }
.prereq-banner .prereq-text { flex: 1; min-width: 0; }
.prereq-banner .prereq-text strong { font-weight: 700; letter-spacing: -0.01em; }
.prereq-banner code {  background: rgba(0,0,0,0.06); padding: 1px 7px; border-radius: 5px;  font-size: 12px; font-family: 'JetBrains Mono', ui-monospace, monospace;  border: 1px solid rgba(0,0,0,0.08);}
.prereq-banner .prereq-cta {  display: inline-flex; align-items: center; padding: 8px 16px; border-radius: 10px;  background: linear-gradient(135deg, #6366f1, #8b5cf6); color: #fff !important;  text-decoration: none; font-weight: 700; font-size: 12.5px; flex-shrink: 0;  letter-spacing: -0.005em;  box-shadow: 0 4px 14px -2px rgba(99,102,241,0.45);  transition: all 0.2s cubic-bezier(0.4,0,0.2,1);}
.prereq-banner .prereq-cta:hover { transform: translateY(-1px); box-shadow: 0 8px 24px -4px rgba(99,102,241,0.6); }
:host(.bento-dark) .prereq-banner.prereq-error { background: rgba(248,113,113,0.10); border-color: rgba(248,113,113,0.30); color: #fca5a5; }
:host(.bento-dark) .prereq-banner.prereq-info { background: rgba(129,140,248,0.10); border-color: rgba(129,140,248,0.30); color: #c7d2fe; }
:host(.bento-dark) .prereq-banner code { background: rgba(255,255,255,0.06); border-color: rgba(255,255,255,0.10); }
@media (max-width: 600px) {  .prereq-banner { flex-direction: column; align-items: stretch; padding-left: 20px; }  .prereq-banner .prereq-cta { align-self: flex-start; } }

/* First-run intro banner — premium */
.intro-banner {  position: relative; padding: 18px 52px 18px 22px; margin: 0 0 18px;  background: linear-gradient(135deg, rgba(99,102,241,0.08), rgba(236,72,153,0.06));  border: 1px solid rgba(99,102,241,0.20);  border-radius: var(--bento-radius-sm, 12px);  font-size: 13px; line-height: 1.55; overflow: hidden;  font-family: 'Inter', sans-serif; letter-spacing: -0.005em;  animation: bentoSlideIn 0.4s cubic-bezier(0.4, 0, 0.2, 1);}
.intro-banner::before {  content: ''; position: absolute; top: 0; left: 0; right: 0; height: 3px;  background: linear-gradient(90deg, #6366f1, #8b5cf6, #ec4899);}
.intro-banner .intro-headline {  font-weight: 700; font-size: 14.5px; margin-bottom: 10px; letter-spacing: -0.02em;  background: linear-gradient(135deg, #6366f1, #ec4899);  -webkit-background-clip: text; background-clip: text; color: transparent;  display: flex; align-items: center; gap: 8px;}
.intro-banner .intro-steps {  margin: 8px 0 0; padding: 0; list-style: none; counter-reset: introstep;}
.intro-banner .intro-steps li {  margin-bottom: 8px; line-height: 1.55; color: var(--bento-text, #0c0a09);  padding-left: 32px; position: relative; counter-increment: introstep;  font-size: 12.5px;}
.intro-banner .intro-steps li::before {  content: counter(introstep); position: absolute; left: 0; top: -1px;  width: 22px; height: 22px; border-radius: 50%;  background: var(--bento-card, #fff); border: 1px solid rgba(99,102,241,0.25);  display: flex; align-items: center; justify-content: center;  font-size: 11px; font-weight: 800; color: #6366f1;  font-family: 'JetBrains Mono', ui-monospace, monospace;  font-feature-settings: 'tnum' 1;}
.intro-banner .intro-dismiss {  position: absolute; top: 12px; right: 14px;  background: var(--bento-card, transparent); border: 1px solid var(--bento-border, transparent);  cursor: pointer; font-size: 14px; line-height: 1;  color: var(--bento-text-secondary, #64748B);  padding: 4px 8px; border-radius: 999px;  transition: all 0.15s ease;}
.intro-banner .intro-dismiss:hover {  background: var(--bento-bg-2, #e7e5e4); color: var(--bento-text, #0c0a09);  transform: rotate(90deg);}
:host(.bento-dark) .intro-banner { background: linear-gradient(135deg, rgba(129,140,248,0.14), rgba(244,114,182,0.10)); border-color: rgba(129,140,248,0.30); }
:host(.bento-dark) .intro-banner .intro-headline { background: linear-gradient(135deg, #a5b4fc, #f9a8d4); -webkit-background-clip: text; background-clip: text; color: transparent; }
:host(.bento-dark) .intro-banner .intro-steps li { color: #fafaf9; }
:host(.bento-dark) .intro-banner .intro-steps li::before { background: #16161f; border-color: rgba(129,140,248,0.35); color: #a5b4fc; }
:host(.bento-dark) .intro-banner .intro-dismiss { background: #16161f; border-color: #27272f; color: #d6d3d1; }
:host(.bento-dark) .intro-banner .intro-dismiss:hover { background: #27272f; color: #fafaf9; }

${this._css()}
/* Respond to the card width, including narrow desktop Sections columns. */
.card { container-type: inline-size; }
.stats-grid.system-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.stat-card { min-width: 0; }
.stat-label { overflow-wrap: break-word; }
.stat-value { overflow-wrap: anywhere; }
@container (max-width: 420px) {
  .stats-grid, .stats-grid.system-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}


:host(.bento-dark) {
    --bento-bg: var(--primary-background-color, #1a1a2e);
    --bento-card: var(--card-background-color, #16213e);
    --bento-text: var(--primary-text-color, #e2e8f0);
    --bento-text-secondary: var(--secondary-text-color, #94a3b8);
    --bento-border: var(--divider-color, #334155);
    --bento-shadow-sm: 0 1px 3px rgba(0,0,0,0.3);
    --bento-shadow-md: 0 4px 12px rgba(0,0,0,0.4);
  }
/* === DARK MODE ADDED - old comment below === */

        /* === MOBILE FIX === */
        @media (max-width: 768px) {
          .tabs { flex-wrap: nowrap; overflow-x: auto; -webkit-overflow-scrolling: touch; gap: 2px; }
          .tab, .tab-btn, .tab-btn { padding: 6px 10px; font-size: 12px; white-space: nowrap; }
          .card, .card-container { padding: 14px; }
          .stats, .stats-grid, .summary-grid, .stat-cards, .kpi-grid, .metrics-grid { grid-template-columns: repeat(2, 1fr); gap: 8px; }
          .stat-val, .kpi-val, .metric-val { font-size: 18px; }
          .stat-lbl, .kpi-lbl, .metric-lbl { font-size: 10px; }
          .panels, .board { flex-direction: column; }
          .column { min-width: unset; }
          h2 { font-size: 18px; }
          h3 { font-size: 15px; }
        }
        @media (max-width: 480px) {
          .tabs { gap: 1px; }
          .tab, .tab-btn, .tab-btn { padding: 5px 8px; font-size: 11px; }
          .stats, .stats-grid, .summary-grid, .stat-cards, .kpi-grid, .metrics-grid { grid-template-columns: 1fr 1fr; }
          .stat-val, .kpi-val, .metric-val { font-size: 16px; }
        }

${_RESPONSIVE_CONTROL_CSS}
:host .tabs.compact-hidden, :host .ht-tab-picker.compact-hidden { display:none !important; }${this._optionCss()}${YC_TAB_ROWS_CSS}${YC_READABLE_CSS}
</style>${this._html()}`
    this._attachEvents();
    _bindResponsiveTabs(this, tabFocus);
    _restoreViewState(this.shadowRoot, view, !tabFocus);
    this._syncPanelToolbar();
  }

  // Sidebar panel only (Home Assistant sets panel and narrow on a panel_custom
  // element; cards get neither): on a phone or with the sidebar hidden the
  // panel gets Home Assistant's toolbar with the menu button and the title,
  // and the card's own title is hidden under it, so the title shows once.
  _syncPanelToolbar() {
    if (!this._panel && !this._panelToolbar) return;
    if (!this._panelToolbar) this._panelToolbar = createPanelToolbar();
    const own = String(this._panel?.title || '').trim();
    // The tool's name is the same in English and Polish; a sidebar title the user chose themselves is kept.
    const title = own && own.toLowerCase() !== 'yaml checker' ? own : YC_WORDS[this._lang === 'pl' ? 'pl' : 'en'].name;
    const shown = this._panelToolbar.sync(this.shadowRoot, { hass: this._hass, narrow: this._narrow, panel: this._panel, title });
    this._panelToolbarShown = shown;
    const bar = shown ? this.shadowRoot.firstElementChild : null;
    if (bar?.classList.contains('hat-panel-toolbar') && !bar.querySelector('style[data-yc-panel-title]')) {
      const style = this.ownerDocument.createElement('style');
      style.setAttribute('data-yc-panel-title', '');
      style.textContent = '.hat-panel-toolbar ~ .card .card-header .card-title-icon,.hat-panel-toolbar ~ .card .card-header h2{display:none}';
      bar.append(style);
    }
  }
  set panel(panel) { this._panel = panel || null; this._syncPanelToolbar(); }
  get panel() { return this._panel || null; }
  set narrow(narrow) { this._narrow = narrow === true; this._syncPanelToolbar(); }
  get narrow() { return this._narrow === true; }
  _html() {
    return `
      <div class="card">
        <div class="card-header" style="flex-wrap:wrap">
          <span class="card-title-icon">🔍</span>
          <h2>${this._esc(this._config.title || "YAML Checker")}</h2>
          <span class="version-badge">v5.4.4</span>
          <button type="button" id="btn-export-report" ${this._legacyCompactView() ? 'hidden' : ''} class="btn btn-secondary" style="min-width:44px;min-height:44px;max-width:100%;white-space:normal;overflow-wrap:break-word">${this._lang === 'pl' ? 'Eksport raportu' : 'Export report'}</button>
          <button type="button" id="btn-guide" class="btn btn-secondary" ${this._legacyCompactView() || !this._guideVisible() ? 'hidden' : ''} aria-label="${this._lang === 'pl' ? 'Poradnik' : 'Guide'}" title="${this._lang === 'pl' ? 'Poradnik' : 'Guide'}">?</button>
        </div>
        ${ycCopyNotice(this)}${(this._needsIntegration = ycNeedsIntegration(this._hass), this._statusLines = ycStatusLines(this))}${ycLastScanLine(this._hass, this._lang)}
        <div class="tabs ${this._legacyCompactView() ? 'compact-hidden' : ''}" id="tabs" role="tablist">
          ${['config-check','entity-validator','file-scanner','paste-validate','template-tester'].filter(t => this._visibleTabs().includes(t)).map(t => `
            <button class="tab-btn${t===this._activeTab?' active':''}" data-tab="${t}" role="tab" aria-selected="${t===this._activeTab}" aria-label="${{
                'config-check': this._lang === 'pl' ? 'Sprawdzanie konfiguracji' : 'Config Check',
                'entity-validator': this._lang === 'pl' ? 'Walidator encji' : 'Entity Validator',
                'file-scanner': this._lang === 'pl' ? 'Skaner plików' : 'File Scanner',
                'paste-validate': this._lang === 'pl' ? 'Sprawdź wklejony YAML' : 'Paste Validate',
                'template-tester': this._lang === 'pl' ? 'Tester szablonów' : 'Template Tester',
                'common-issues': this._lang === 'pl' ? 'Poradnik' : 'Common Issues Guide',
              }[t]}">
              ${{
                'config-check': this._lang === 'pl' ? '✅ Konfiguracja' : '✅ Config',
                'entity-validator': this._lang === 'pl' ? '🔗 Encje' : '🔗 Entities',
                'file-scanner': this._lang === 'pl' ? '📁 Pliki' : '📁 Files',
                'paste-validate': this._lang === 'pl' ? '📝 Wklej' : '📝 Paste',
                'template-tester': this._lang === 'pl' ? '🧪 Szablon' : '🧪 Template',
                'common-issues': this._t.guideTabLabel,
              }[t]}
            </button>
          `).join('')}
        </div>
        <div id="tab-content">${this._legacyCompactView() ? this._renderConfigCheck() : this._renderTabContent()}</div>
        ${!this._legacyCompactView() && this._hass?.user?.is_admin && this._config?.show_support !== false && !this._supportDismissed() ? `<div class="donate-section" data-source="own-card" style="margin:8px 0 0;padding:4px 0;background:none;border:0;box-shadow:none;min-height:0;display:flex;gap:8px;align-items:center;flex-wrap:wrap;flex-direction:row;justify-content:flex-start;text-align:left"><a href="https://buymeacoffee.com/macsiem" target="_blank" rel="noopener noreferrer" style="font-size:11px;color:var(--secondary-text-color,#64748b);font-weight:400;text-decoration:underline">${this._lang === 'pl' ? 'Opcjonalne wsparcie HA Tools' : 'Optional support for HA Tools'}</a><button type="button" class="support-dismiss" aria-label="${this._lang === 'pl' ? 'Ukryj odnośnik wsparcia' : 'Dismiss support link'}" style="margin-left:auto;padding:2px 6px;min-height:44px;min-width:44px;line-height:1;border:0;background:none;color:var(--secondary-text-color,#64748b);cursor:pointer">×</button></div>` : ''}
      </div>
    `;
  }

  _renderTabContent() {
    switch (this._activeTab) {
      case 'config-check': return this._renderConfigCheck();
      case 'entity-validator': return this._renderEntityValidator();
      case 'file-scanner': return this._renderFileScan();
      case 'paste-validate': return this._renderPasteValidate();
      case 'template-tester': return this._renderTemplateTester();
      case 'common-issues': return this._renderCommonIssues();
      default: return '';
    }
  }

  // A long entity ID or path wraps after "." "_" or "/", not inside a word.
  _breakable(value, at = /[._/]/g) {
    return this._esc(value).replace(at, '$&<wbr>');
  }

  _renderConfigCheck() {
    const r = this._checkResult;
    const admin = this._hass?.user?.is_admin === true;
    const adminHint = this._lang === 'pl' ? 'Sprawdzenie konfiguracji HA wymaga konta administratora.' : 'Checking the Home Assistant configuration requires an administrator account.';
    return `
      <div class="tab-pane active" data-tab="config-check">
        ${this._legacyCompactView() ? '' : `<div class="info-box"><span class="info-icon">ℹ️</span><div>${this._t.checkConfigInfo}</div></div>`}
        ${this._checkLoading ? '<div class="loading-wrap"><div class="spinner"></div> ' + this._t.checkingConfig + '</div>' : ''}
        ${!admin ? '<div class="info-box" role="status">' + adminHint + '</div>' : ''}
        ${admin && !this._checkLoading && !r ? '<div class="empty-hint">' + this._t.clickToCheck + '</div>' : ''}
        ${!this._checkLoading && r ? this._renderCheckResult(r) : ''}
        <div style="margin-top:16px;">
          <button class="btn btn-primary" id="btn-check" ${!admin || this._checkLoading ? 'disabled' : ''} aria-label="${this._t.checkConfigBtn || 'Check configuration'}">✅ ${this._t.checkConfigBtn}</button>
        </div>
      </div>
    `;
  }

  // At most YC_MAX_ROWS rows of a list, then how many more there are: thousands
  // of rows would freeze the browser.
  _rows(list, row, total = list.length) {
    const shown = list.slice(0, YC_MAX_ROWS), left = total - shown.length;
    return shown.map(row).join('') + (left > 0 ? `<div data-more-rows style="padding:8px;color:var(--bento-text-secondary);font-size:12px;">${this._t.moreCount.replace('{count}', left)}</div>` : '');
  }

  _renderCheckResult(r) {
    const cls = r.ok === true ? 'success' : r.ok === false ? 'error' : 'warning';
    const icon = r.ok === true ? '✅' : r.ok === false ? '❌' : '⚠️';
    const label = r.ok === true ? this._t.configOk : r.ok === false ? this._t.configError
      : (this._lang === 'pl' ? 'Wynik walidacji HA nieznany' : 'Home Assistant validation result unknown');
    const note = r.apiError
      ? (this._lang === 'pl' ? 'Nie udało się uruchomić natywnej walidacji HA; wynik nieznany.' : 'Home Assistant validation could not run; result unknown.')
      : r.viaService
        ? (this._lang === 'pl' ? 'Sprawdzono akcją homeassistant.check_config (bez ostrzeżeń)' : 'Checked with the homeassistant.check_config action (no warnings)')
        : r.note;
    return `
      <div class="result-header ${cls}" role="status">
        <span class="result-icon">${icon}</span>
        <div>
          <strong>${label}</strong>
          <small>${this._esc(r.ts)}${note ? ' · ' + this._esc(note) : ''}</small>
        </div>
      </div>
      ${r.errors.length ? `<div class="issue-section"><h3>${this._t.errors} (${r.errors.length})</h3>
        ${this._rows(r.errors, e => `<div class="issue-item error"><span class="issue-icon">\u274C</span><div style="white-space:pre-wrap;overflow-wrap:anywhere">${e.component ? '<strong>[' + this._esc(e.component) + ']</strong> ' : ''}${this._esc(e.detail || e.message || JSON.stringify(e))}</div></div>`)}
      </div>` : ''}
      ${r.warnings.length ? `<div class="issue-section"><h3>${this._t.warnings} (${r.warnings.length})</h3>
        ${this._rows(r.warnings, w => `<div class="issue-item warning"><span class="issue-icon">⚠️</span><div style="white-space:pre-wrap;overflow-wrap:anywhere">${this._esc(w.message || JSON.stringify(w))}</div></div>`)}
      </div>` : ''}
    `;
  }

  _renderEntityValidator() {
    const r = this._entityResult;
    return `
      <div class="tab-pane active" data-tab="entity-validator">
        <div class="info-box">
          <span class="info-icon">🔗</span>
          <div>${this._t.entityCheckInfo}</div>
        </div>
        ${this._entityLoading ? '<div class="loading-wrap"><div class="spinner"></div> ' + this._t.analyzingEntities + '</div>' : ''}
        ${!this._entityLoading && !r ? '<div class="empty-hint">' + this._t.clickToScanEntities + '</div>' : ''}
        ${!this._entityLoading && r && r.error ? `<div class="error-box" role="alert">❌ ${this._esc(r.cause ? this._errorMessage(r.cause) : r.error)}</div>` : ''}
        ${!this._entityLoading && r && !r.error ? this._renderEntityResult(r) : ''}
        <div style="margin-top:16px;">
          <button class="btn btn-primary" id="btn-entity" aria-label="${this._t.scanEntitiesBtn || 'Scan Entities'}">🔗 ${this._t.scanEntitiesBtn || 'Scan Entities'}</button>
        </div>
      </div>
    `;
  }

  _renderEntityResult(r) {
    // No automation configuration was read: there is no count and no all-clear.
    const nothingRead = r.totalAutomations - (r.unreadableAutomations || 0) <= 0;
    const pl = this._lang === 'pl', admin = this._hass?.user?.is_admin === true;
    const topDomains = Object.entries(r.domainCounts)
      .sort((a,b) => b[1]-a[1]).slice(0,6);
    return `
      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-value">${r.totalEntities}</div>
          <div class="stat-label">${this._t.entitiesInHA}</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${r.totalAutomations}</div>
          <div class="stat-label">${this._t.automationsCount}</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">${r.totalScripts}</div>
          <div class="stat-label">${this._t.scriptsCount}</div>
        </div>
        <div class="stat-card ${r.broken.length ? 'stat-error' : ''}">
          <div class="stat-value ${r.broken.length ? 'error-val' : ''}">${nothingRead ? '—' : r.broken.length}</div>
          <div class="stat-label">${this._t.brokenRefsCount}</div>
        </div>
      </div>
      ${r.dupIds.length ? `
        <div class="issue-section">
          <h3>⚠️ ${this._lang === 'pl' ? 'Duplikaty ID automatyzacji' : 'Duplicate automation IDs'} (${r.dupIds.length})</h3>
          ${this._rows(r.dupIds, d => `<div class="issue-item warning"><span class="issue-icon">⚠️</span><div><strong>${this._esc(d.id)}</strong> — ${this._esc(d.alias)}</div></div>`)}
        </div>
      ` : ''}
      ${r.unreadableAutomations ? `<div class="note-box">⚠️ ${this._lang === 'pl' ? 'Nie odczytano konfiguracji' : 'Could not read configuration for'} ${r.unreadableAutomations} ${this._lang === 'pl' ? 'automatyzacji; lista referencji jest niepełna.' : 'automations; reference results are incomplete.'}${admin ? '' : pl ? ' Do ich odczytu potrzebne jest konto administratora.' : ' Reading them requires an administrator account.'}</div>` : ''}
      <div class="note-box">ℹ️ ${this._lang === 'pl' ? 'Konfiguracje skryptów nie są dostępne przez użyty interfejs; referencje skryptów nie zostały zweryfikowane.' : 'Script configuration is unavailable through this interface; script references were not checked.'}</div>
      ${r.broken.length ? `
        <div class="issue-section">
          <h3>❌ ${this._t.brokenRefsTitle} (${r.broken.length})</h3>
          ${this._rows(r.broken, b => `<div class="issue-item error"><span class="issue-icon">❌</span><div><strong>${this._breakable(b.entity)}</strong> <span style="color:var(--text-secondary);font-size:11px;">${this._lang === 'pl' ? 'w automatyzacji' : 'in automation'}: ${this._esc(b.in)}</span></div></div>`)}
        </div>
      ` : nothingRead ? (r.unreadableAutomations ? '' : `<div class="note-box" data-no-automations>ℹ️ ${pl ? 'Nie sprawdzono żadnej automatyzacji: nie ma ich w Home Assistant.' : 'No automation was checked: Home Assistant has none.'}</div>`) : r.unreadableAutomations ? '' : '<div class="all-good">✅ ' + this._t.noRefs + (this._lang === 'pl' ? ' (konfiguracja automatyzacji)</div>' : ' (automation config)</div>')}
      ${r.problemStates?.length ? `
        <div class="issue-section">
          <h3>⚠️ ${this._t.unavailableTitle} (${r.problemStates.length})</h3>
          ${r.problemStates.slice(0, 30).map(p => `<div class="issue-item warning"><span class="issue-icon">⚠️</span><div><strong>${this._breakable(p.entity)}</strong> — ${this._esc(p.name)} <span class="badge ${p.state === 'unavailable' ? 'error' : 'warning'}">${this._esc(this._entityStateLabel(p.state))}</span></div></div>`).join('')}
          ${r.problemStates.length > 30 ? `<div style="padding:8px;color:var(--bento-text-secondary);font-size:12px;">${this._t.moreCount.replace('{count}', r.problemStates.length - 30)}</div>` : ''}
        </div>
      ` : ''}
      ${r.autoNoDesc?.length ? `
        <div class="issue-section">
          <h3>ℹ️ ${this._t.noDescTitle} (${r.autoNoDesc.length})</h3>
          ${r.autoNoDesc.slice(0, 20).map(a => `<div class="issue-item info"><span class="issue-icon">ℹ️</span><div><strong>${this._esc(a.alias || (this._lang === 'pl' ? '(brak aliasu)' : '(no alias)'))}</strong> <span style="color:var(--text-secondary);font-size:11px;">ID: ${this._esc(a.id)}</span></div></div>`).join('')}
          ${r.autoNoDesc.length > 20 ? `<div style="padding:8px;color:var(--bento-text-secondary);font-size:12px;">${this._t.moreCount.replace('{count}', r.autoNoDesc.length - 20)}</div>` : ''}
        </div>
      ` : ''}
      ${r.noFriendlyName?.length ? `
        <div class="issue-section">
          <h3>ℹ️ ${this._t.entitiesWithoutFriendlyName} (${r.noFriendlyName.length})</h3>
          <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px;">
            ${r.noFriendlyName.map(e => `<span class="badge warning" style="font-size:11px;">${this._breakable(e)}</span>`).join('')}
          </div>
        </div>
      ` : ''}
      <div style="margin-top:12px;">
        <div class="file-list-header">${this._t.topDomains}</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;">
          ${topDomains.map(([d,n]) => `<span class="badge info">${d}: ${n}</span>`).join('')}
        </div>
      </div>
    `;
  }

  _renderFileScan() {
    const r = this._scanResult;
    return `
      <div class="tab-pane active" data-tab="file-scanner">
        <div class="info-box">
          <span class="info-icon">📁</span>
          <div>${this._t.scanSystemInfo}</div>
        </div>
        ${this._scanLoading ? '<div class="loading-wrap"><div class="spinner"></div> ' + this._t.checkingConfig + '</div>' : ''}
        ${!this._scanLoading && !r ? '<div class="empty-hint">' + this._t.clickToScanSystem + '</div>' : ''}
        ${!this._scanLoading && r ? this._renderScanResult(r) : ''}
        <div style="margin-top:16px;">
          <button class="btn btn-primary" id="btn-scan" aria-label="${this._lang === 'pl' ? 'Skanuj system' : 'Scan System'}">📁 ${this._lang === 'pl' ? 'Skanuj system' : 'Scan System'}</button>
        </div>
      </div>
    `;
  }

  _fileDescription(file) {
    const descriptions = this._lang === 'pl' ? {
      'configuration.yaml': 'Główna konfiguracja HA',
      'automations.yaml': 'Automatyzacje', 'scripts.yaml': 'Skrypty',
      'scenes.yaml': 'Sceny', 'groups.yaml': 'Grupy',
      'customize.yaml': 'Dostosowanie encji',
      'secrets.yaml': 'Sekrety (wrażliwe dane)',
      'ui-lovelace.yaml': 'Lovelace (tryb YAML)',
    } : {
      'configuration.yaml': 'Main HA configuration',
      'automations.yaml': 'Automations', 'scripts.yaml': 'Scripts',
      'scenes.yaml': 'Scenes', 'groups.yaml': 'Groups',
      'customize.yaml': 'Entity customization',
      'secrets.yaml': 'Secrets (sensitive data)',
      'ui-lovelace.yaml': 'Lovelace (YAML mode)',
    };
    return descriptions[file.path] || file.desc || '';
  }

  _renderScanResult(r) {
    return `
      ${r.error ? `<div class="error-box" role="alert">⚠️ ${this._t.partialError}: ${this._esc(r.cause ? this._errorMessage(r.cause) : r.error)}</div>` : ''}
      ${r.syntaxCause ? `<div class="error-box" data-syntax-error role="status">⚠️ ${this._lang === 'pl' ? 'Nie sprawdzono składni plików.' : 'File syntax was not checked.'} ${this._esc(this._errorMessage(r.syntaxCause))}</div>` : ''}
      ${ycNeedsIntegration(this._hass) ? `<div class="note-box" data-needs-integration role="status">ℹ️ ${this._lang === 'pl' ? 'Nie sprawdzono składni plików.' : 'File syntax was not checked.'} ${ycNeedsText(this._lang === 'pl')}</div>` : r.notLoaded && !ycFullState(this._hass) ? `<div class="error-box" data-not-loaded role="status">⚠️ ${this._esc(this._notLoadedMessage())}</div>` : ''}
      ${!r.graph && !r.fileSyntaxAvailable && r.haVersion && this._hass?.user?.is_admin !== true && !ycNeedsIntegration(this._hass) && !ycFullState(this._hass)
        ? `<div class="note-box" data-admin-syntax role="status">ℹ️ ${this._lang === 'pl' ? 'Nie sprawdzono składni plików: to sprawdzenie wymaga konta administratora.' : 'File syntax was not checked: this check requires an administrator account.'}</div>` : ''}
      ${r.haVersion ? `
        <div class="stats-grid system-stats">
          <div class="stat-card"><div class="stat-value">${this._esc(r.haVersion)}</div><div class="stat-label">${this._t.haVersion}</div></div>
          <div class="stat-card"><div class="stat-value">${this._esc(r.entityCount)}</div><div class="stat-label">${this._t.entities}</div></div>
          <div class="stat-card"><div class="stat-value">${this._esc(r.deviceCount)}</div><div class="stat-label">${this._t.devices}</div></div>
          <div class="stat-card"><div class="stat-value">${this._esc(r.areaCount)}</div><div class="stat-label">${this._t.areas}</div></div>
          <div class="stat-card"><div class="stat-value">${this._esc(r.components)}</div><div class="stat-label">${this._t.components}</div></div>
          <div class="stat-card ${r.logErrors > 0 ? 'stat-error' : ''}">
            <div class="stat-value ${r.logErrors > 0 ? 'error-val' : ''}">${this._esc(r.logErrors)}</div>
            <div class="stat-label">${this._t.logErrors}</div>
          </div>
        </div>
        ${r.configDir ? `<div class="note-box">📁 ${this._t.configDirLabel}: <code>${this._esc(r.configDir)}</code></div>` : ''}
        ${r.logWarnings > 0 ? `<div class="note-box">⚠️ ${this._t.logWarnings}: ${this._esc(r.logWarnings)}</div>` : ''}
      ` : ''}
      <div class="file-list-header" style="margin-top:12px;">${r.graph ? (this._lang === 'pl' ? 'Pliki konfiguracji — błędy YAML od configuration.yaml przez !include' : 'Config files — YAML errors from configuration.yaml through !include') : r.fileSyntaxAvailable ? (this._lang === 'pl' ? 'Pliki konfiguracji — składnia YAML najwyższego poziomu' : 'Config files — top-level YAML syntax') : this._t.configFilesNote}</div>
      ${r.secretUses > 0 && !(ycLastScanText(this._hass) && ycSummaryData(this._hass).secretUses > 0) ? `<div class="note-box" data-secrets-unchecked role="status">ℹ️ ${this._esc(ycSecretsNote(r.secretUses, this._lang === 'pl', this._hass))}</div>` : ''}
      ${r.graph ? this._renderGraphFiles(r) : `<div class="file-list">
        ${r.files.map(f => this._renderFileRow(f)).join('')}
      </div>`}
      ${this._renderNotCovered(r)}
    `;
  }

  _renderFileRow(f) {
    return `
          <div class="file-item">
            <span class="file-icon">📔</span>
            <div class="file-info">
              <div class="file-path">${this._breakable(f.path, /[_/]/g)}${f.critical ? '<span class="badge critical">' + this._t.critical + '</span>' : ''}</div>
              <div class="file-desc">${this._esc(this._fileDescription(f))}</div>
              ${f.reason ? `<div class="file-desc file-reason" data-file-reason="${this._esc(f.reason)}">${this._esc(this._fileStatusReason(f))}</div>` : ''}
            </div>
            <span class="file-status-icon" title="${this._esc(this._fileStatusReason(f))}">${f.status === 'pass' ? '✅' : f.status === 'fail' ? '❌' : f.status === 'skipped' ? '➖' : '❓'} ${this._esc(this._fileStatusLabel(f.status, f.reason))}${f.status === 'fail' && Number.isInteger(f.line) ? ` ${f.line}${Number.isInteger(f.column) ? `:${f.column}` : ''}` : ''}</span>
          </div>
        `;
  }

  // Include-graph result: files with an error or not checked first, then the
  // includes that could not be followed (at their file and line), then the
  // checked files, folded, because a real configuration has dozens of them.
  // Root YAML files no include reaches are not part of the configuration (HA
  // never loads them): a separate, informational list.
  _renderGraphFiles(r) {
    const pl = this._lang === 'pl';
    const attention = r.files.filter(f => f.status !== 'pass' && f.reason !== 'secret_file' && f.reason !== 'outside_include_graph')
      .sort((a, b) => (a.status === 'fail' ? 0 : 1) - (b.status === 'fail' ? 0 : 1));
    const secret = r.files.filter(f => f.reason === 'secret_file');
    const orphans = r.files.filter(f => f.reason === 'outside_include_graph');
    const passed = r.files.filter(f => f.status === 'pass');
    const problems = r.includeProblems || [], notes = r.includeNotes || [];
    const includeRow = (item, icon) => `
          <div class="file-item">
            <span class="file-icon">🔗</span>
            <div class="file-info">
              <div class="file-path">${this._breakable(item.file, /[_/]/g)}${Number.isInteger(item.line) ? ` ${item.line}${Number.isInteger(item.column) ? `:${item.column}` : ''}` : ''}</div>
              <div class="file-desc">${this._breakable([item.tag, item.target].filter(Boolean).join(' '), /\//g)}</div>
            </div>
            <span class="file-status-icon">${icon} ${this._esc(this._fileStatusReason({ reason: item.reason, status: 'skipped' }))}</span>
          </div>`;
    return `
      ${attention.length || secret.length ? `<div class="file-list" data-file-attention>${this._rows([...attention, ...secret], f => this._renderFileRow(f))}</div>` : ''}
      ${problems.length ? `<div class="file-list-header" style="margin-top:12px;">${pl ? 'Odwołania !include, których nie sprawdzono' : 'Includes that were not followed'}</div>
      <div class="file-list" data-include-problems>${this._rows(problems, item => includeRow(item, '⚠️'), r.includeProblemsTotal ?? problems.length)}</div>` : ''}
      ${notes.length ? `<div class="file-list" data-include-notes style="margin-top:12px;">${this._rows(notes, item => includeRow(item, 'ℹ️'), r.includeNotesTotal ?? notes.length)}</div>` : ''}
      ${passed.length ? `<details class="file-list" data-file-passed style="margin-top:12px;"><summary>${pl ? `Bez błędów: ${passed.length}` : `No errors: ${passed.length}`}</summary>${this._rows(passed, f => this._renderFileRow(f))}</details>` : ''}
      ${orphans.length ? `<div class="file-list-header" style="margin-top:12px;">${r.listIncomplete ? (pl ? 'Pliki YAML, o których nie wiadomo, czy HA je wczytuje (nie sprawdzone)' : 'YAML files it is not known whether HA loads (not checked)') : pl ? 'Pliki YAML poza konfiguracją (HA ich nie wczytuje)' : 'YAML files outside the configuration (HA does not load them)'}</div>
      <div class="file-list" data-file-outside>${this._rows(orphans, f => this._renderFileRow(f))}</div>` : ''}
    `;
  }

  // Honest scope: what the file scan does not check, with the include count
  // reported by the integration (a number only, never the referenced paths).
  _renderNotCovered(r) {
    const pl = this._lang === 'pl';
    const few = n => n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14);
    const plFiles = n => n === 1 ? 'plik' : few(n) ? 'pliki' : 'plików';
    const configCheck = pl ? 'Czy Home Assistant przyjmie konfigurację: użyj zakładki Konfiguracja (ten skan sprawdza pliki YAML; nie sprawdza schematów integracji, scalania pakietów ani tego, czy sekrety istnieją).'
      : 'Whether Home Assistant accepts the configuration: use the Config tab (this scan checks the YAML files, not integration schemas, how packages merge or whether secrets exist).';
    let items, heading;
    if (r.graph) {
      // 5.4 integration: the include graph is followed; say what is left.
      const checked = r.checkedFiles, missing = r.filesNotCovered, outside = r.outsideGraph || 0;
      const total = missing === null ? null : checked + missing;
      heading = pl ? 'Zakres skanu' : 'Scan coverage';
      items = [
        r.listIncomplete ? (pl ? `Sprawdzono ${checked} ${plFiles(checked)}. Pełnej listy plików nie udało się ustalić i nie da się jej ustalić, dopóki powyższe błędy nie zostaną poprawione: w pliku lub folderze, którego nie dało się przeczytać, mogą być kolejne pliki.`
          : `${checked} ${checked === 1 ? 'file' : 'files'} checked. The full list of files could not be established and cannot be until the problems above are fixed: a file or folder that could not be read may lead to more files.`)
          : total === null ? (pl ? `Sprawdzono ${checked} ${plFiles(checked)}.` : `${checked} ${checked === 1 ? 'file' : 'files'} checked.`)
          : missing === 0 ? (pl ? `Sprawdzono wszystkie pliki z drzewa !include (${checked}).` : `Every file of the include graph was checked (${checked}).`)
            : (pl ? `Sprawdzono ${checked} z ${total} ${total === 1 ? 'pliku' : 'plików'}.` : `${checked} of ${total} ${total === 1 ? 'file' : 'files'} checked.`),
        ...(outside > 0 && r.listIncomplete ? [pl ? `${outside} ${plFiles(outside)} YAML w katalogu konfiguracji bez sprawdzenia: nie wiadomo, czy HA ${outside === 1 ? 'go' : 'je'} wczytuje.`
          : `${outside} YAML ${outside === 1 ? 'file' : 'files'} in the configuration folder ${outside === 1 ? 'was' : 'were'} not checked: it is not known whether HA loads ${outside === 1 ? 'it' : 'them'}.`]
          : outside > 0 ? [pl ? `${outside} ${plFiles(outside)} YAML w katalogu konfiguracji ${outside === 1 ? 'nie jest dołączany' : few(outside) ? 'nie są dołączane' : 'nie jest dołączanych'} z configuration.yaml. ${outside === 1 ? 'HA go nie wczytuje, więc nie jest częścią' : 'HA ich nie wczytuje, więc nie są częścią'} konfiguracji ani tego wyniku (np. konfiguracje dodatków, kopie).`
          : `${outside} YAML ${outside === 1 ? 'file' : 'files'} in the configuration folder ${outside === 1 ? 'is' : 'are'} not included from configuration.yaml. HA does not load ${outside === 1 ? 'it' : 'them'}, so ${outside === 1 ? 'it is' : 'they are'} not part of the configuration or of this result (for example add-on configs or copies).`] : []),
        pl ? 'Śledzone: !include, !include_dir_named, !include_dir_list, !include_dir_merge_named, !include_dir_merge_list i pulpity w trybie YAML; tylko wewnątrz katalogu konfiguracji, bez dowiązań symbolicznych.'
          : 'Followed: !include, !include_dir_named, !include_dir_list, !include_dir_merge_named, !include_dir_merge_list and YAML-mode dashboards; only inside the configuration folder, never through symbolic links.',
        pl ? 'secrets.yaml nigdy nie jest czytany; !secret nie jest rozwijany.' : 'secrets.yaml is never read; !secret is not resolved.',
        configCheck];
    } else {
      const n = r.includeReferences;
      const includes = Number.isSafeInteger(n)
        ? (n > 0
          ? (pl ? `${n} ${n === 1 ? 'odwołanie' : few(n) ? 'odwołania' : 'odwołań'} !include w sprawdzonych plikach (także pakiety): pliki, na które wskazują, nie są otwierane.`
            : `${n} !include ${n === 1 ? 'reference' : 'references'} in the checked files (packages included): the files they point to are not opened.`)
          : (pl ? 'W sprawdzonych plikach nie ma odwołań !include.' : 'The checked files have no !include references.'))
        : (pl ? 'Pliki dołączane przez !include i pakiety nie są otwierane.' : 'Files reached through !include and packages are not opened.');
      heading = pl ? 'Czego ten skan nie obejmuje' : 'Not covered by this scan';
      items = [includes,
        pl ? 'Inne pliki YAML w katalogu konfiguracji.' : 'Other YAML files in the configuration folder.',
        pl ? 'secrets.yaml nigdy nie jest czytany.' : 'secrets.yaml is never read.',
        pl ? 'Czy Home Assistant przyjmie konfigurację: użyj zakładki Konfiguracja (sprawdzenie HA obejmuje też pliki dołączane).' : 'Whether Home Assistant accepts the configuration: use the Config tab (HA\'s own check also covers included files).'];
    }
    return `<div class="note-box" style="margin-top:12px;" data-not-covered>💡 <strong>${heading}</strong><ul style="margin:6px 0 0;padding-inline-start:20px">${items.map(item => `<li>${this._esc(item)}</li>`).join('')}</ul></div>`;
  }

  // Entity state badge in Home Assistant's own words, not the raw state (5.4.3).
  _entityStateLabel(state) {
    const labels = {unavailable: ['Niedostępna', 'Unavailable'], unknown: ['Nieznany stan', 'Unknown state']};
    return (labels[state] || labels.unknown)[this._lang === 'pl' ? 0 : 1];
  }

  _fileStatusLabel(status, reason) {
    // A reason on an error: it parses, but Home Assistant would not load it.
    if (status === 'fail' && reason && reason !== 'invalid_encoding') return this._lang === 'pl' ? 'błąd' : 'error';
    // The include graph is judged as Home Assistant loads it; a 5.3 integration only parsed.
    const labels = {pass: this._scanResult?.graph ? ['bez błędów', 'no errors'] : ['składnia poprawna', 'syntax valid'], fail: ['błąd składni', 'syntax error'],
      skipped: ['pominięty', 'skipped'], unknown: ['niezweryfikowany', 'not verified']};
    return (labels[status] || labels.unknown)[this._lang === 'pl' ? 0 : 1];
  }

  _fileStatusReason(file) {
    const reasons = {
      secret_file: ['Plik sekretów nie jest czytany', 'Secrets file is never read'],
      env_missing: ['Zmienna z !env_var nie jest ustawiona i nie ma wartości domyślnej', 'The !env_var variable is not set and has no default'],
      unknown_tag: ['Nieznany znacznik YAML', 'Unknown YAML tag'],
      bad_merge: ['Po << musi być mapa albo lista map', '<< needs a mapping or a list of mappings'],
      bad_value: ['Nie da się odczytać wartości (np. nieistniejąca data)', 'A value cannot be read (for example an impossible date)'],
      recursive_anchor: ['Kotwica zawiera samą siebie', 'An anchor contains itself'],
      include_without_name: ['Znacznik !include bez nazwy pliku', 'Include tag without a file name'],
      not_a_mapping: ['Potrzebne są pary „nazwa: wartość”, a nie lista ani pojedyncza wartość', 'name: value pairs are needed here, not a list or a single value'],
      bad_package: ['Home Assistant nie użyje tego pakietu: zły typ', 'Home Assistant cannot use this package: wrong type'],
      secret_alias: ['To secrets.yaml pod inną nazwą — nie jest otwierany', 'This is secrets.yaml under another name — not opened'],
      template: ['Szablon lovelace_gen — nie sprawdzono', 'lovelace_gen template — not checked'],
      include_arguments: ['!include z argumentami — nie da się ustalić pliku', '!include with arguments — the file cannot be told'],
      bad_package_name: ['Zła nazwa pakietu: dozwolone są litery a–z, cyfry i pojedyncze _ między nimi', 'Invalid package name: use a–z, 0–9 and single _ between them'],
      missing: ['Brak pliku', 'File is missing'],
      unreadable_or_symlink: ['Plik niedostępny lub dowiązanie symboliczne', 'Unreadable file or symbolic link'],
      not_regular_file: ['To nie jest zwykły plik', 'Not a regular file'],
      too_large: ['Plik przekracza limit rozmiaru', 'File exceeds the size limit'],
      too_complex: ['Plik przekracza limit złożoności', 'File exceeds the complexity limit'],
      invalid_encoding: ['Nieprawidłowe kodowanie UTF-8', 'Invalid UTF-8 encoding'],
      read_error: ['Nie udało się odczytać pliku', 'Could not read the file'],
      outside_include_graph: ['HA go nie wczytuje — nie sprawdzany', 'Not loaded by HA — not checked'],
      empty_directory: ['Brak folderu — HA traktuje go jako pusty', 'Folder does not exist — HA treats it as empty'],
      outside_config: ['Poza katalogiem konfiguracji — odrzucone', 'Outside the configuration folder — rejected'],
      include_loop: ['Pętla !include', 'Include loop'],
      too_deep: ['Zbyt głębokie zagnieżdżenie !include', 'Includes nested too deeply'],
      scan_limit: ['Osiągnięto limit skanu', 'Scan limit reached'],
      invalid_include: ['Znacznik !include bez poprawnej nazwy pliku', 'Include tag without a valid file name'],
    };
    if (file.unsure) return this._lang === 'pl' ? 'Nie wiadomo, czy HA go wczytuje — nie sprawdzany' : 'Not known whether HA loads it — not checked';
    if (reasons[file.reason]) return reasons[file.reason][this._lang === 'pl' ? 0 : 1];
    if (file.status === 'pass') return file.graph
      ? (this._lang === 'pl' ? 'Składnia YAML poprawna' : 'YAML syntax valid')
      : this._lang === 'pl'
        ? 'Tylko składnia YAML najwyższego poziomu; bez śledzenia !include'
        : 'Top-level YAML syntax only; includes not followed';
    return this._fileStatusLabel(file.status);
  }

  _renderPasteValidate() {
    const { errors = [], warnings = [], lineCount = 0 } = this._pasteErrors || {};
    // Counted by what each row shows: ❌ error, ⚠️ warning, ℹ️ hint.
    const rows = [...errors, ...warnings];
    const tally = { errors: rows.filter(row => row.severity === 'error').length,
      warnings: rows.filter(row => row.severity === 'warning').length };
    tally.hints = rows.length - tally.errors - tally.warnings;
    const syntax = this._pasteSyntax;
    const syntaxLabel = syntax?.status === 'valid' ? (this._lang === 'pl' ? 'Składnia YAML poprawna (parser HA)' : 'YAML syntax valid (HA parser)')
      : syntax?.status === 'invalid' && syntax?.reason === 'invalid_encoding'
        ? (this._lang === 'pl' ? 'Nieprawidłowy tekst Unicode (nie można zakodować jako UTF-8)' : 'Invalid Unicode text (cannot be encoded as UTF-8)')
      : syntax?.status === 'invalid' ? (this._lang === 'pl' ? 'Błąd składni YAML' : 'YAML syntax error')
      : syntax?.status === 'checking' ? (this._lang === 'pl' ? 'Sprawdzanie składni…' : 'Checking syntax…')
      : syntax?.status === 'unsupported' && syntax?.reason === 'too_large'
        ? (this._lang === 'pl' ? 'Składnia YAML niezweryfikowana: tekst ma ponad 64 KB, więc parser HA go nie sprawdził. Sprawdź plik w zakładce Pliki.'
          : 'YAML syntax not verified: the text is over 64 KB, so the HA parser did not check it. Check the file in the Files tab.')
      : syntax?.status === 'unsupported' && syntax?.reason === 'too_complex'
        ? (this._lang === 'pl' ? 'Składnia YAML niezweryfikowana: tekst ma ponad 20 000 elementów YAML, więc parser HA go nie sprawdził. Sprawdź plik w zakładce Pliki.'
          : 'YAML syntax not verified: the text has over 20,000 YAML elements, so the HA parser did not check it. Check the file in the Files tab.')
      : syntax?.reason === 'not_loaded'
        ? `${this._lang === 'pl' ? 'Składnia YAML niezweryfikowana.' : 'YAML syntax not verified.'}${ycFullState(this._hass) ? '' : ` ${this._notLoadedMessage()}`}`
      : ycNeedsIntegration(this._hass) ? `${this._lang === 'pl' ? 'Składnia YAML niezweryfikowana.' : 'YAML syntax not verified.'} ${ycNeedsText(this._lang === 'pl')}`
      : syntax?.reason === 'unauthorized'
        ? (this._lang === 'pl' ? 'Składnia YAML niezweryfikowana: parser HA sprawdza ją tu tylko dla administratorów.' : 'YAML syntax not verified: here the HA parser checks it for administrators only.')
      : syntax?.reason === 'unknown_command'
        ? (this._lang === 'pl' ? 'Składnia YAML niezweryfikowana: ta wersja integracji nie udostępnia tego sprawdzenia.' : 'YAML syntax not verified: this version of the integration does not offer this check.')
      : syntax?.reason === 'no_answer'
        ? (this._lang === 'pl' ? 'Składnia YAML niezweryfikowana: Home Assistant nie odpowiedział. Spróbuj ponownie.' : 'YAML syntax not verified: Home Assistant did not answer. Try again.')
      : (this._lang === 'pl' ? 'Składnia YAML niezweryfikowana' : 'YAML syntax not verified');
    return `
      <div class="tab-pane active" data-tab="paste-validate">
        <div class="paste-wrap">
          <div class="paste-toolbar">
            <span class="paste-label">📝 ${this._t.pasteYamlLabel}</span>
            <button class="btn btn-sm" id="btn-clear-paste">${this._t.clearBtn}</button>
          </div>
          <textarea class="yaml-textarea" id="yaml-input" placeholder="# ${this._t.pasteHint}\nautomation:\n  - alias: Test\n    trigger:\n      - platform: state\n        entity_id: light.salon">${this._esc(this._pasteValue)}</textarea>
          <button class="btn btn-primary" id="btn-validate" aria-label="${this._t.validateBtn || 'Validate YAML'}">🔍 ${this._t.validateBtn}</button>
          <div id="paste-result">
          ${syntax ? `<div class="note-box" role="status">${syntax.status === 'valid' ? '✅' : syntax.status === 'invalid' ? '❌' : 'ℹ️'} ${syntaxLabel}${syntax.status === 'invalid' && Number.isInteger(syntax.line) ? ` — ${this._lang === 'pl' ? 'linia' : 'line'} ${syntax.line}${Number.isInteger(syntax.column) ? `:${syntax.column}` : ''}` : ''}</div>` : ''}
          ${this._pasteErrors && (errors.length || warnings.length) ? `
            <div class="paste-results">
              <div class="result-header ${tally.errors ? 'error' : tally.warnings ? 'warning' : 'info'}">
                <span class="result-icon">${tally.errors ? '❌' : tally.warnings ? '⚠️' : 'ℹ️'}</span>
                <div>
                  <strong>${this._esc(HAYamlChecker.pasteTally(tally, this._lang))}</strong>
                  <small>${this._t.lineCountLabel} ${lineCount} | ${this._t.clientValidation}</small>
                </div>
              </div>
              ${this._rows(HAYamlChecker.groupIssues([...errors, ...warnings]), e => `
                <div class="issue-item ${e.severity}">
                  <span class="issue-icon">${e.severity === 'error' ? '❌' : e.severity === 'warning' ? '⚠️' : 'ℹ️'}</span>
                  <div>${Number.isInteger(e.line) && e.line > 0 ? `<small style="color:var(--text-secondary)">${this._lang === 'pl' ? 'Linia' : 'Line'} ${this._esc(e.line)}:</small> ` : ''}${this._esc(e.msg)}${e.count > 1 ? ` <small style="color:var(--text-secondary)">(${this._esc(e.count)}×)</small>` : ''}</div>
                </div>
              `)}
            </div>
          ` : ''}
          ${this._pasteErrors && !errors.length && !warnings.length && this._pasteValue && syntax?.status !== 'checking' ? (['valid', 'invalid'].includes(syntax?.status)
            ? `<div class="note-box">ℹ️ ${this._lang === 'pl' ? 'Proste reguły karty nie mają więcej uwag.' : 'The simple rules of the card found nothing else.'}</div>`
            : `<div class="note-box" data-nothing-verified>ℹ️ ${this._lang === 'pl' ? 'Nic nie zweryfikowano: składni nie sprawdził parser HA, a własne reguły karty nie mogą potwierdzić, że YAML jest poprawny.' : 'Nothing was verified: the HA parser did not check the syntax, and the card\'s own rules cannot confirm that the YAML is valid.'}</div>`) : ''}
          </div>
        </div>
      </div>
    `;
  }

  _renderTemplateTester() {
    const r = this._templateResult;
    const admin = this._hass?.user?.is_admin === true;
    const adminHint = this._lang === 'pl' ? 'Wykonanie szablonu wymaga konta administratora.' : 'Running a template requires an administrator account.';
    return `
      <div class="tab-pane active" data-tab="template-tester">
        <div class="info-box">
          <span class="info-icon">🧪</span>
          <div>${this._t.templateTesterInfo}</div>
        </div>${!admin ? '\n        <div class="info-box" role="status" data-admin-only>' + adminHint + '</div>' : ''}
        <div style="display:flex;flex-direction:column;gap:12px;">
          <div>
            <div class="paste-label" style="margin-bottom:6px;">${this._t.jinja2Template}</div>
            <textarea class="yaml-textarea" id="template-input" style="min-height:120px;" placeholder="{{ states('sun.sun') }}">${this._esc(this._templateValue)}</textarea>
          </div>
          <div id="template-result">
          ${this._templateLoading ? '<div class="loading-wrap"><div class="spinner"></div> ' + this._t.executingTemplate + '</div>' : ''}
          ${!this._templateLoading && r ? `
            <div class="result-header ${r.ok ? 'success' : 'error'}">
              <span class="result-icon">${r.ok ? '✅' : '❌'}</span>
              <div>
                <strong>${r.ok ? this._t.result : this._t.error}</strong>
                <small>${r.ts}</small>
              </div>
            </div>
            ${r.ok ? `<div style="background:rgba(0,0,0,0.04);border:1px solid var(--border);border-radius:8px;padding:12px;font-family:monospace;font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere;">${this._esc(String(r.value))}</div>` : ''}
            ${!r.ok ? this._renderTemplateError(r) : ''}
          ` : ''}
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <button class="btn btn-primary" id="btn-template"${admin ? '' : ' disabled title="' + this._esc(adminHint) + '"'} aria-label="${this._t.executeTemplate || 'Execute template'}">▶️ ${this._t.executeTemplate}</button>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              ${[
                ['{{ states("sun.sun") }}', '☀️ ' + this._t.exampleSun],
                ['{{ now().strftime("%H:%M") }}', '🕐 ' + this._t.exampleTime],
                ['{{ state_attr("sun.sun","elevation") | round(1) }}', '📐 ' + this._t.exampleAttribute],
                ['{{ is_state("binary_sensor.motion","on") }}', '🔍 ' + this._t.exampleState],
              ].map(([t,l]) => `<button class="btn btn-sm template-example" data-tpl="${t.replace(/"/g,'&quot;')}">${l}</button>`).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // A rejected template: Jinja's own message says what is wrong in it, so it is
  // shown, labelled as Home Assistant's text.
  _renderTemplateError(r) {
    const pl = this._lang === 'pl', cause = r.cause || {}, detail = this._errorDetail(cause);
    const rejected = cause.status_code === undefined ? !!detail && cause.code === undefined : cause.status_code === 400;
    const text = rejected ? (pl ? 'Home Assistant nie mógł wykonać tego szablonu.' : 'Home Assistant could not run this template.') : this._errorMessage(cause);
    return `<div class="error-box" role="alert">${this._esc(text)}${rejected && detail ? ` ${pl ? 'Szczegóły z Home Assistant' : 'Details from Home Assistant'}: <code style="overflow-wrap:anywhere">${this._esc(detail)}</code>` : ''}</div>`;
  }

  _renderCommonIssues() {
    return `
      <div class="tab-pane active" data-tab="common-issues">
        ${HAYamlChecker.commonIssues(this._lang, this._hass).map(cat => `
          <div class="issue-category">
            <h3>${cat.cat}</h3>
            ${cat.items.map(item => `
              <div class="common-item ${item.severity}">
                <div class="common-item-header">
                  <span>${item.severity === 'error' ? '❌' : item.severity === 'warning' ? '⚠️' : 'ℹ️'}</span>
                  <strong>${item.title}</strong>
                  <span class="badge ${item.severity}">${item.severity === 'error' ? this._t.error : item.severity === 'warning' ? this._t.warningLabel : this._t.infoLabel}</span>
                </div>
                <div class="common-item-desc">${item.desc.replace(/\n/g,'<br>')}</div>
              </div>
            `).join('')}
          </div>
        `).join('')}
      </div>
    `;
  }

  _refreshTab(tab) {
    if (this._activeTab === tab || (this._legacyCompactView() && tab === 'config-check')) this._updateTab(tab);
  }

  _updateTab(tab) {
    if (!this.shadowRoot) return;
    const content = this.shadowRoot.getElementById('tab-content');
    if (!content) { this._render(); return; }
    if (!this._visibleTabs().includes(tab) && !this._legacyCompactView()) return;
    this._activeTab = tab;
    // Keep history.state: the full-card dialog keeps its back-button entry there.
    history.replaceState(history.state ?? null, '', location.pathname + '#' + this._toolId + '/' + this._activeTab);
    try { localStorage.setItem('ha-tools-yaml-checker-settings', JSON.stringify({ _activeTab: this._activeTab })); } catch (_) {}
    // Update tab buttons
    this.shadowRoot.querySelectorAll('.tab-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === tab);
      b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    });
    _bindResponsiveTabs(this);
    const active = this.shadowRoot.activeElement;
    const editor = active?.id === 'yaml-input' || active?.id === 'template-input';
    const selection = editor ? {id: active.id, start: active.selectionStart,
      end: active.selectionEnd, direction: active.selectionDirection, scrollTop: active.scrollTop} : null;
    // A pressed button stays focused when the tab is drawn again.
    const pressed = !editor && active?.id && content.contains(active) ? active.id : null;
    const priorHeight = content.getBoundingClientRect().height;
    const refresh = this._activeTab === tab && (this._checkLoading || this._scanLoading || this._entityLoading || this._templateLoading);
    content.innerHTML = this._legacyCompactView() ? this._renderConfigCheck() : this._renderTabContent();
    if (refresh && priorHeight) content.style.minHeight = `${priorHeight}px`;
    else content.style.minHeight = '';
    this._attachEventListeners();
    if (selection) {
      const current = this.shadowRoot.getElementById(selection.id);
      current?.focus({preventScroll: true});
      current?.setSelectionRange(selection.start, selection.end, selection.direction);
      if (current) current.scrollTop = selection.scrollTop;
    }
    if (pressed) this.shadowRoot.getElementById(pressed)?.focus({preventScroll: true});
  }

  _supportDismissed() {
    try { return localStorage.getItem('ha-yaml-checker-support-dismissed') === '1'; } catch (_) { return false; }
  }

  _attachEvents() {
    this.shadowRoot.querySelector('#btn-guide')?.addEventListener('click', () => this._updateTab('common-issues'));
    this.shadowRoot.querySelector('#btn-export-report')?.addEventListener('click', event => this._openYamlReport(event.currentTarget));
    this.shadowRoot.querySelector('.support-dismiss')?.addEventListener('click', () => {
      try { localStorage.setItem('ha-yaml-checker-support-dismissed', '1'); } catch (_) {}
      this.shadowRoot.querySelector('.donate-section[data-source="own-card"]')?.remove();
    });
    this.shadowRoot.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => this._updateTab(btn.dataset.tab));
    });
    ycBindCopyNotice(this);
    this._attachEventListeners();
  }

  _attachEventListeners() {
    const $ = id => this.shadowRoot.getElementById(id);
    const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };

    on('btn-check', 'click', () => this._runConfigCheck());
    on('btn-entity', 'click', () => this._runEntityValidation());
    on('btn-scan', 'click', () => this._runFileScan());
    // It keeps the focus, so a held Enter would start one scan after another.
    on('btn-scan', 'keydown', event => { if (event.repeat) event.preventDefault(); });
    on('btn-validate', 'click', () => {
      const ta = this.shadowRoot.getElementById('yaml-input');
      if (ta) this._runPasteValidation(ta.value);
    });
    on('btn-clear-paste', 'click', () => {
      this._invalidateReportSource('paste');
      this._pasteCheckSeq++;
      this._pasteValue = '';
      this._pasteValidatedValue = null;
      this._pasteErrors = null;
      this._pasteSyntax = null;
      this._updateTab('paste-validate');
    });
    on('btn-template', 'click', () => {
      const ta = this.shadowRoot.getElementById('template-input');
      if (ta) { this._templateValue = ta.value; this._runTemplateTester(); }
    });

    // Template examples
    this.shadowRoot.querySelectorAll('.template-example').forEach(btn => {
      btn.addEventListener('click', () => {
        this._invalidateReportSource('template');
        this._templateCheckSeq++;
        this._templateLoading = false;
        this._templateValue = btn.dataset.tpl;
        this._templateResult = null;
        this._updateTab('template-tester');
      });
    });

    // Live textarea tracking
    const yamlTA = this.shadowRoot.getElementById('yaml-input');
    if (yamlTA) yamlTA.addEventListener('input', e => { this._invalidateReportSource('paste'); this._pasteCheckSeq++; this._pasteValue = e.target.value; this._pasteValidatedValue = this._pasteErrors = this._pasteSyntax = null; this.shadowRoot.getElementById('paste-result')?.replaceChildren(); });
    const tmplTA = this.shadowRoot.getElementById('template-input');
    if (tmplTA) tmplTA.addEventListener('input', e => { this._invalidateReportSource('template'); this._templateCheckSeq++; this._templateLoading = false; this._templateValue = e.target.value; this._templateResult = null; this.shadowRoot.getElementById('template-result')?.replaceChildren(); });
  }

  _css() {
    return `
      
/* ===== BENTO DESIGN SYSTEM (local fallback) ===== */

:host {
  --bento-primary: #3B82F6;
  --bento-primary-hover: #2563EB;
  --bento-primary-light: rgba(59, 130, 246, 0.08);
  --bento-success: #10B981;
  --bento-success-light: rgba(16, 185, 129, 0.08);
  --bento-error: #EF4444;
  --bento-error-light: rgba(239, 68, 68, 0.08);
  --bento-warning: #F59E0B;
  --bento-warning-light: rgba(245, 158, 11, 0.08);
  --bento-bg: var(--primary-background-color, #F8FAFC);
  --bento-card: var(--card-background-color, #FFFFFF);
  --bento-border: var(--divider-color, #E2E8F0);
  --bento-text: var(--primary-text-color, #1E293B);
  --bento-text-secondary: var(--secondary-text-color, #64748B);
  --bento-text-muted: var(--disabled-text-color, #94A3B8);
  --bento-radius-xs: 6px;
  --bento-radius-sm: 10px;
  --bento-radius-md: 16px;
  --bento-shadow-sm: 0 1px 3px rgba(0,0,0,0.04), 0 1px 2px rgba(0,0,0,0.06);
  --bento-shadow-md: 0 4px 12px rgba(0,0,0,0.05), 0 2px 4px rgba(0,0,0,0.04);
  --bento-shadow-lg: 0 8px 25px rgba(0,0,0,0.06), 0 4px 10px rgba(0,0,0,0.04);
  --bento-transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

:host {
        --primary: var(--bento-primary);
        --success: var(--bento-success);
        --warning: var(--bento-warning);
        --error: var(--bento-error);
        /* Text needs 4.5:1 on the light tints; the fills and borders keep the bright colours. */
        --primary-text: #1d4ed8;
        --success-text: #047857;
        --warning-text: #92400e;
        --error-text: #b91c1c;
        --bg: var(--bento-card);
        --text: var(--bento-text);
        --text-secondary: var(--bento-text-secondary);
        --border: var(--bento-border);
        --radius: var(--bento-radius-sm);
        display: block;
      }
      :host(.bento-dark) { --primary-text: #a5b4fc; --success-text: var(--bento-success); --warning-text: var(--bento-warning); --error-text: var(--bento-error); }
      .card { background: var(--bg); border-radius: var(--radius); overflow: visible; font-family: 'Inter', -apple-system, sans-serif; color: var(--text); }
      .card-header { display: flex; align-items: center; gap: 10px; padding: 16px 20px 12px; border-bottom: 1px solid var(--border); }
      .card-title-icon { font-size: 22px; }
      .card-header h2 { margin: 0; font-size: 16px; font-weight: 700; flex: 1 1 8rem; min-width: 0; overflow-wrap: break-word; }
      .version-badge { white-space: nowrap; flex: 0 0 auto; font-size: 11px; background: rgba(59,130,246,0.1); color: var(--primary-text); border: 1px solid rgba(59,130,246,0.3); border-radius: 20px; padding: 2px 8px; font-weight: 600; }
      .tabs { display: flex; gap: 0; border-bottom: 1px solid var(--border); overflow-x: auto; scrollbar-width: none; }
      .tabs::-webkit-scrollbar { display: none; }
      .tab-btn { flex: 1; min-width: fit-content; padding: 10px 10px; border: none; background: none; cursor: pointer; font-size: 11px; font-weight: 600; color: var(--text-secondary); border-bottom: 2px solid transparent; transition: all 0.2s; white-space: nowrap; }
      .tab-btn:hover { color: var(--text); background: rgba(0,0,0,0.03); }
      .tab-btn.active { color: var(--primary-text); border-bottom-color: var(--primary); }
      .tab-pane { padding: 16px 20px; }
      .paste-wrap { display: flex; flex-direction: column; gap: 12px; }
      .paste-toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; }
      .paste-label { min-width: 0; overflow-wrap: break-word; }
      .paste-label { font-size: 13px; font-weight: 600; }
      .yaml-textarea { width: 100%; min-height: 180px; font-family: 'Fira Code','Consolas',monospace; font-size: 12px; padding: 12px; border: 1px solid var(--border); border-radius: 8px; background: rgba(0,0,0,0.02); color: var(--text); resize: vertical; box-sizing: border-box; outline: none; line-height: 1.6; }
      .yaml-textarea:focus { border-color: var(--primary); }
      .loading-wrap { display: flex; align-items: center; gap: 12px; padding: 20px; justify-content: center; color: var(--text-secondary); font-size: 14px; }
      .spinner { width: 20px; height: 20px; border: 2px solid var(--border); border-top-color: var(--primary); border-radius: 50%; animation: spin 0.8s linear infinite; flex-shrink: 0; }
      @keyframes spin { to { transform: rotate(360deg); } }
      .info-box { display: flex; gap: 12px; align-items: flex-start; padding: 14px; background: rgba(59,130,246,0.06); border: 1px solid rgba(59,130,246,0.2); border-radius: 10px; margin-bottom: 14px; font-size: 13px; line-height: 1.5; }
      .info-icon { font-size: 20px; flex-shrink: 0; }
      .info-box code { background: rgba(0,0,0,0.07); padding: 1px 5px; border-radius: 4px; font-size: 11px; }
      .note-box { padding: 10px 14px; background: rgba(59,130,246,0.06); border: 1px solid rgba(59,130,246,0.2); border-radius: 8px; font-size: 12px; color: var(--text-secondary); margin: 8px 0; }
      .btn { padding: 10px 18px; border: none; border-radius: 8px; cursor: pointer; font-size: 13px; font-weight: 600; transition: all 0.2s; display: inline-flex; align-items: center; gap: 6px; }
      .btn-primary { background: #1d4ed8; color: #fff; }
      [hidden] { display:none !important; }
      .btn-secondary { background: transparent; color: var(--primary-text-color,#1e293b); border: 1px solid var(--divider-color,#64748b); }
      .btn-primary:hover:not(:disabled) { opacity: 0.9; }
      .btn-sm { padding: 5px 10px; font-size: 12px; background: rgba(0,0,0,0.05); color: var(--text); border-radius: 6px; border: none; cursor: pointer; }
      .btn-sm:hover { background: rgba(0,0,0,0.1); }
      .result-header { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 12px 16px; border-radius: 10px; margin-bottom: 12px; }
      .result-header.success { background: rgba(16,185,129,0.08); border: 1px solid rgba(16,185,129,0.25); }
      .result-header.error { background: rgba(239,68,68,0.08); border: 1px solid rgba(239,68,68,0.25); }
      .result-header.warning { background: rgba(245,158,11,0.08); border: 1px solid rgba(245,158,11,0.25); }
      .result-header.info { background: color-mix(in srgb, var(--primary-color, #03a9f4) 8%, transparent); border: 1px solid color-mix(in srgb, var(--primary-color, #03a9f4) 25%, transparent); }
      .result-icon { font-size: 22px; }
      .result-header div { flex: 1 1 10rem; min-width: 0; overflow-wrap: break-word; }
      .result-header strong { display: block; font-size: 14px; }
      .result-header small { color: var(--text-secondary); font-size: 12px; }
      .issue-section { margin: 10px 0; }
      .issue-section h3 { font-size: 13px; margin: 0 0 8px 0; color: var(--text-secondary); }
      .issue-item { display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border-radius: 8px; margin-bottom: 6px; font-size: 13px; line-height: 1.5; }
      .issue-item.error { background: rgba(239,68,68,0.06); border-left: 3px solid var(--error); }
      .issue-item.warning { background: rgba(245,158,11,0.06); border-left: 3px solid var(--warning); }
      .issue-item.info { background: rgba(59,130,246,0.06); border-left: 3px solid var(--primary); }
      .issue-icon { flex-shrink: 0; font-size: 14px; margin-top: 1px; }
      .issue-item > div { flex: 1 1 0; min-width: 0; overflow-wrap: break-word; }
      .issue-item strong { overflow-wrap: anywhere; }
      .all-good { text-align: center; padding: 20px; font-size: 15px; color: var(--success-text); font-weight: 600; }
      .error-box { padding: 10px 14px; background: rgba(239,68,68,0.08); border: 1px solid rgba(239,68,68,0.25); border-radius: 8px; font-size: 12px; margin-top: 10px; }
      .stats-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
      .stat-card { background: rgba(59,130,246,0.05); border: 1px solid rgba(59,130,246,0.15); border-radius: 10px; padding: 12px; text-align: center; }
      .stat-card.stat-error { background: rgba(239,68,68,0.05); border-color: rgba(239,68,68,0.25); }
      .stat-value { font-size: 22px; font-weight: 700; color: var(--primary-text); }
      .stat-value.error-val { color: var(--error-text); }
      .stat-label { font-size: 11px; color: var(--text-secondary); margin-top: 2px; }
      .empty-hint { text-align: center; color: var(--text-secondary); font-size: 13px; padding: 20px; }
      .file-list-header { font-size: 12px; font-weight: 600; color: var(--text-secondary); margin-bottom: 8px; text-transform: uppercase; letter-spacing: 0.05em; }
      .file-list { display: flex; flex-direction: column; gap: 6px; }
      .file-item { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 10px 12px; background: rgba(0,0,0,0.02); border: 1px solid var(--border); border-radius: 8px; }
      .file-icon { font-size: 16px; flex-shrink: 0; }
      .file-info { flex: 1 1 10rem; min-width: 0; }
      .file-path { font-size: 13px; font-weight: 600; font-family: monospace; overflow-wrap: anywhere; }
      .file-desc { overflow-wrap: break-word; }
      .file-desc { font-size: 11px; color: var(--text-secondary); margin-top: 2px; }
      .file-status-icon { font-size: 14px; flex: 0 0 auto; white-space: nowrap; }
      .badge { display: inline-block; white-space: nowrap; flex: 0 0 auto; font-size: 10px; font-weight: 700; padding: 1px 6px; border-radius: 10px; margin-left: 6px; vertical-align: middle; }
      .badge.critical,.badge.error { background: rgba(239,68,68,0.15); color: var(--error-text); }
      .badge.warning { background: rgba(245,158,11,0.15); color: var(--warning-text); }
      .badge.info { background: rgba(59,130,246,0.15); color: var(--primary-text); }
      .issue-category { margin-bottom: 20px; }
      .issue-category h3 { font-size: 14px; font-weight: 700; margin: 0 0 10px 0; padding-bottom: 6px; border-bottom: 1px solid var(--border); }
      .common-item { margin-bottom: 10px; border-radius: 10px; overflow: hidden; border: 1px solid var(--border); }
      .common-item.error { border-left: 3px solid var(--error); }
      .common-item.warning { border-left: 3px solid var(--warning); }
      .common-item.info { border-left: 3px solid var(--primary); }
      .common-item-header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 14px 6px; font-size: 13px; }
      .common-item-header strong { flex: 1 1 8rem; min-width: 0; overflow-wrap: break-word; }
      .common-item-desc { overflow-wrap: break-word; padding: 0 14px 10px; font-size: 12px; color: var(--text-secondary); line-height: 1.6; }
      .paste-results { display: flex; flex-direction: column; gap: 6px; }
    `;
  }

  disconnectedCallback() {
    ycForgetCard(this);
    if (this._isSmall()) {
      this._unbindSmall?.(); this._unbindSmall = null;
      this._lastSmallHtml = null; this._renderedMode = null;
      return;
    }
    this._detachFullCard();
  }

  _detachFullCard() {
    this._tabResizeObserver?.disconnect(); this._tabResizeObserver = null; this._tabContainerWidth = null; this.removeAttribute('data-responsive-tabs-observed');
    this._listenReportConnection(null);
    window.removeEventListener('offline', this._reportOffline);
    window.removeEventListener('online', this._reportOffline);
    this._exportDialog?.cancel();
    this._invalidateRequests();
    this._firstRender = false;
    this.shadowRoot.replaceChildren();
  }

  setActiveTab(tabId) {
    if (!this._visibleTabs().includes(tabId)) return;
    this._activeTab = tabId;
    this._render();
  }
}

YC_LAYOUT_API.registerCardOnce(window, 'ha-yaml-checker', HAYamlChecker, { type: 'ha-yaml-checker', name: 'YAML Checker',
  description: 'YAML validator: config check, entities, templates', preview: false,
  documentationURL: 'https://github.com/MacSiem/ha-yaml-checker' });

// Visual editor: Home Assistant's own form with the shared layout schema
// (size, title, tabs, quick action, appearance, interactions) plus the 5.3
// Config-check-only option. The saved YAML stays minimal; keys the form does
// not own are kept.
const YC_FORM_DEFAULTS = ['show_header', 'show_help', 'show_icon', 'show_name', 'show_state', 'appearance', 'accent', 'tabs', 'quick_actions'];
// Keys read before 5.4: the form shows them as the card reads them, and an
// unchanged value keeps the YAML as it was written.
const YC_TOLERANT_KEYS = ['title', 'default_tab', 'show_support', 'compact'];
const ycSameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);
class HaYamlCheckerEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._config = {};
  }
  setConfig(config) {
    this._config = config && typeof config === 'object' && !Array.isArray(config) ? { ...config } : {};
    this._render();
  }
  set hass(hass) {
    this._hass = hass;
    this._render();
  }
  // Editor copy follows Home Assistant's UI language.
  _language() { return String(this._hass?.language || this._hass?.locale?.language || navigator.language || '').startsWith('pl') ? 'pl' : 'en'; }
  _normalized() {
    try { return YC_LAYOUT_API.normalizeCardLayoutConfig(this._config, YC_LAYOUT); } catch (_) { return null; /* invalid YAML keeps its own message */ }
  }
  // The tolerant keys as the card reads them.
  _shown() {
    const normalized = this._normalized() || {};
    const tabs = Array.isArray(normalized.tabs) ? normalized.tabs : YC_TABS;
    const fallback = normalized.default_tab || tabs[0];
    return { tabs, title: typeof this._config.title === 'string' ? this._config.title : undefined,
      default_tab: tabs.includes(this._config.default_tab) ? this._config.default_tab : fallback,
      show_support: this._config.show_support !== false, compact: this._config.compact === true };
  }
  _schema(language) {
    return YC_LAYOUT_API.editorSchema(YC_LAYOUT, { language, config: { ...this._config, tabs: this._shown().tabs } }).map(item => item.name === 'content_group'
      ? { ...item, schema: [...item.schema, { name: 'compact', selector: { boolean: {} } }] } : item);
  }
  // Defaults are shown as values so toggles and lists start in their real state.
  _formData() {
    const normalized = this._normalized() || {};
    const data = { ...this._config, ...this._shown() };
    if (data.title === undefined) delete data.title;
    for (const key of YC_FORM_DEFAULTS) if (data[key] === undefined && normalized[key] !== undefined) data[key] = normalized[key];
    for (const key of ['tap_target', 'hold_action', 'double_tap_action']) if (data[key] === undefined && typeof normalized[key] === 'string') data[key] = normalized[key];
    return data;
  }
  _merge(value) {
    const previous = this._config, shown = this._shown();
    const config = YC_LAYOUT_API.mergeEditorValue(previous, value, YC_LAYOUT);
    // Keys already in the YAML stay when the form did not change them, so
    // choosing a size and clearing it again restores the YAML exactly.
    for (const [key, item] of Object.entries(previous)) {
      const formValue = YC_TOLERANT_KEYS.includes(key) ? shown[key] : item;
      if ((YC_TOLERANT_KEYS.includes(key) || !Object.prototype.hasOwnProperty.call(config, key)) && ycSameValue(value[key], formValue)) config[key] = item;
    }
    // compact: false is the default and is not written.
    if (config.compact === false && !Object.prototype.hasOwnProperty.call(previous, 'compact')) delete config.compact;
    return config;
  }
  _render() {
    const language = this._language();
    let form = this.shadowRoot.querySelector('ha-form');
    if (!form) {
      this.shadowRoot.innerHTML = '<style>:host{display:block}</style>';
      form = document.createElement('ha-form');
      form.addEventListener('value-changed', event => {
        event.stopPropagation();
        const config = this._merge(event.detail?.value || {});
        this._config = config;
        this._render();
        this.dispatchEvent(new CustomEvent('config-changed', { detail: { config: { ...config } }, bubbles: true, composed: true }));
      });
      this.shadowRoot.append(form);
    }
    const labels = { ...YC_LAYOUT_API.editorLabels(language),
      compact: language === 'pl' ? 'Tylko sprawdzanie konfiguracji (tryb kompaktowy z 5.3, gdy rozmiar nie jest wybrany)' : 'Config check only (5.3 compact mode, when no size is chosen)' };
    form.hass = this._hass;
    form.data = this._formData();
    form.schema = this._schema(language);
    form.computeLabel = item => labels[item.name] ?? item.name;
  }
  connectedCallback() { this._render(); }
}
YC_LAYOUT_API.registerCardOnce(window, 'ha-yaml-checker-editor', HaYamlCheckerEditor, null);

})();
