# YAML Checker

![YAML Checker — find YAML problems before a restart](banner.png)

Inspect Home Assistant configuration from a Lovelace card — run HA's own
config check, find possible broken references in readable automations,
review system inventory, lint pasted YAML, and test Jinja2 templates.
The integration adds an optional administrator panel, a real parser for
pasted text, and on-demand YAML syntax checks of every file your
configuration includes.

[![Version](https://img.shields.io/github/v/release/MacSiem/ha-yaml-checker)](https://github.com/MacSiem/ha-yaml-checker/releases) [![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

Current version: **5.4.1**. Requires Home Assistant 2025.2 or later. Version 5.4.1 moves an existing Dashboard (card-only) install to the integration with no downtime: see [Migrating from the Dashboard (card-only) install – no downtime](#migrating-from-the-dashboard-card-only-install--no-downtime). Version 5.4.0 added small card sizes for dashboards (see [Card sizes](#card-sizes)), scan warning and file count sensors, and a file scan that follows `!include` and packages from `configuration.yaml` and says exactly what it covers (see [What the file scan covers](#what-the-file-scan-covers)).

## How it works

**Short version: in the card, nothing runs until you click a button.** Every card check is
on-demand against your live HA instance. The integration additionally runs
the read-only file scan once at startup (see [Entities, services and automations](#entities-services-and-automations)). Card options control the title, size,
tabs, layout and optional support link; they do not change your HA configuration:

1. **Config Check.** Calls HA's built-in validator (`POST
   config/core/check_config`) and shows its result. If the call fails,
   the status is unknown; a service acknowledgement is never treated as PASS.
2. **Entity Validator.** Reads `hass.states` and the native administrator
   `automation/config` WebSocket command per automation, with bounded
   concurrency. It reports candidate references from readable automations;
   unreadable configs and script configs are marked incomplete/unsupported.
   The reference scan is heuristic, not HA's full config validation.
3. **System inventory and file syntax.** Calls `GET config` and native
   WebSocket entity, device and area registry list commands for
   HA version, entity/device/area counts, config directory and component
   count, plus the number of error and warning entries in Home Assistant's
   system log (`system_log/list`, administrators only). It also lists
   the key YAML files (`configuration.yaml`, `automations.yaml`,
   `scripts.yaml`, etc.) by name. With the integration, administrators can
   parse every file Home Assistant loads from `configuration.yaml` through
   `!include` and packages, on the HA server. Each file gets `pass`, `fail`,
   or `skipped` with an error location but no content. `secrets.yaml` is
   never read. This is syntax, not a replacement for HA's aggregate Config
   Check; see [What the file scan covers](#what-the-file-scan-covers).
4. **Paste & Validate.** Client-side heuristic advice is shown separately
   from YAML syntax. Administrators can use the integration settings to allow other signed-in
   users to check pasted YAML. By default, only administrators can use the HA parser; the parser returns only status and an
   error location, without storing or echoing pasted text. The standalone
   dashboard card marks syntax unverified.
5. **Template Tester.** Sends your Jinja2 expression to `POST template` —
   the same rendering engine used by Developer Tools → Template — and shows
   the rendered result or error.
6. **Common Issues.** A static reference/cheatsheet tab (indentation,
   quoting, automations, packages, possible legacy patterns, entity/template
   gotchas) — no HA call, ships with the card.

### What is automatic vs. manual

| Automatic | Manual (button click) |
|---|---|
| Tab shell renders on load; last-used tab is remembered (`localStorage` + URL hash) | Run "Check Configuration" (HA's built-in validator) |
| UI language follows Home Assistant (PL/EN) | Run "Scan Entities" (broken refs, duplicate IDs, unavailable entities) |
| Light/dark theme follows your Home Assistant theme | Run "Scan System" (HA version, entity/device/area counts, system log error and warning entries) |
| Small card sizes read the integration's sensors | "Check now" on a small card (administrators, after confirmation) |
| | Paste and validate arbitrary YAML |
| | Execute a Jinja2 template |

## Reviewed check report

Version 5.1 can export a reviewed report from checks you ran explicitly. Open
**Export report**, choose a filename and JSON, CSV or TXT, and review the exact
content before Save. Opening or refreshing the export does not rerun checks.

The report includes observed check scope, method, status, counts and
safe error locations. Incomplete or unsupported checks stay explicit; locations
are file slots and line/column numbers, without paths or source excerpts.
Pasted YAML, templates, rendered template output, raw errors, names, entity IDs,
user accounts, addresses, tokens and configuration contents are excluded.
Optional measured duration and the local check ordinal start off for every export.

Results belong to the current card and authenticated session. Changing the
account, connection, role or checked input invalidates the previous result.
The native review dialog freezes one preview and consumes one Save intent;
when the browser only starts a download, the result stays **Unconfirmed** rather
than claiming that the file was saved. Review the filesystem before attempting
another export.

## Screenshots

| Light | Dark |
|---|---|
| ![Config Check, light theme](docs/screenshots/card-main-light.jpg) | ![Config Check, dark theme](docs/screenshots/card-main-dark.jpg) |

*Default view with a synthetic successful Config Check result and timestamp.
The card identifies HA's built-in validator. Dark mode follows your Home
Assistant theme.*

These are native Home Assistant screenshots of version 5.1.0 on a synthetic staging configuration. The valid result comes from HA’s configuration check. No household data appears in the images.

## Installation

For the legacy Dashboard-card installation:

1. Open HACS → Custom repositories.
2. Add `https://github.com/MacSiem/ha-yaml-checker` as category **Dashboard**.
3. Install **YAML Checker** and reload your browser.

Version 5.0.0 introduced the **Integration** package; version 5.1.0 also
includes reviewed check reports. To install the integration:

1. Install the files:
   - **HACS:** once the default catalog lists this repository as an
     **Integration**, install **YAML Checker** from HACS → Integrations.
     Until then HACS installs the Dashboard card and does not allow adding
     the same registered repository again as a custom Integration.
   - **Manual:** copy `custom_components/ha_yaml_checker` from the
     [latest release](https://github.com/MacSiem/ha-yaml-checker/releases)
     into your `config/custom_components/` directory.
2. Restart Home Assistant.
3. **Settings → Devices & services → Add integration → YAML Checker.**
4. Open the administrator sidebar at `/yaml-checker` or keep your dashboard
   card. HA 2025.2 or later is required.

If the Dashboard card was installed before, follow
[Migrating from the Dashboard (card-only) install – no downtime](#migrating-from-the-dashboard-card-only-install--no-downtime)
instead, so that only one copy of the card is loaded.

Without an existing card resource, storage mode creates one versioned module.
YAML resource mode loads the bundled module automatically; existing YAML card
definitions remain valid. After any frontend update, reload the browser to use
the new module.

### Migrating from the Dashboard (card-only) install – no downtime

Your cards keep working at every step, and their settings carry over: the card
configuration lives in your dashboards and the card's own preferences (the last
tab and closed hints) in the browser, and neither depends on how the card is
installed. Your dashboard cards are not edited at any step.

1. Back up Home Assistant. Download `ha-yaml-checker-<version>.zip` from the
   latest [GitHub release](https://github.com/MacSiem/ha-yaml-checker/releases/latest)
   and copy the folder `custom_components/ha_yaml_checker` to
   `/config/custom_components/`. Do not touch the Dashboard entry in HACS yet.
2. Restart Home Assistant and add **YAML Checker** in Settings → Devices &
   services → Add integration. Your cards keep working from the old resource: the
   integration leaves it in place, does not add a second copy and opens a repair.
3. Open Settings → System → Repairs, select **Switch the YAML Checker resource**
   and submit it. The same resource entry now points to the integration's copy
   (`/ha_yaml_checker/ha-yaml-checker.js?v=5.4.1…`) in one step, so there is no
   moment without the card. Refresh the browser.
4. Remove the YAML Checker **Dashboard** entry in HACS. It now deletes only its
   own files; the resource stays with the integration.
5. Restart Home Assistant. Once HACS lists YAML Checker as an **Integration**,
   download it there to get updates through HACS.

The repair switches only a resource at
`/hacsfiles/ha-yaml-checker/ha-yaml-checker.js` or
`/local/community/ha-yaml-checker/ha-yaml-checker.js`. A copy at another path
(for example a manual `/local` copy) is left to you: remove that entry on the
Resources screen and add exactly `/ha_yaml_checker/ha-yaml-checker.js?v=5.4.1`
as a **JavaScript module**. For YAML-managed resources, remove the old YAML
Checker entry from `lovelace.resources`, restart Home Assistant and refresh the
browser: in YAML mode the integration loads the card itself, without a resource
entry. Keep all other entries; the integration never changes a resource of
another card. A legacy `panel_custom` entry with
`js_url: /local/community/ha-yaml-checker/ha-yaml-checker.js` stops working when
the Dashboard files are removed; remove it and use the integration's sidebar
panel instead.

**HACS only (with a short break).** Remove the Dashboard entry in HACS, restart,
download YAML Checker as an Integration in HACS, restart and add the integration.
Between removing the Dashboard entry and adding the integration your YAML Checker
cards show an error ("Custom element doesn't exist"); they work again once the
integration is added and the browser is refreshed.

To go back, remove the Integration (this also removes every resource on its own
path, including the switched one), reinstall the Dashboard card in HACS and
refresh the browser.

Administrators see a notice at the top of the full card while the migration is
not finished: without the integration it says that HACS installed only the card
and links here; with the integration and a copy still loading from outside it,
it names that copy and points to Settings → Repairs. The × in its corner hides
it in this browser. Household members (non-admin users) never see it.

### Migracja z instalacji Dashboard (sama karta) – bez przerwy

Karty działają na każdym kroku, a ustawienia przechodzą bez zmian: konfiguracja
karty jest w dashboardach, a preferencje karty (ostatnia zakładka i zamknięte
podpowiedzi) w przeglądarce i żadne z nich nie zależy od sposobu instalacji.
Karty nie są edytowane.

1. Zrób kopię zapasową HA. Pobierz `ha-yaml-checker-<wersja>.zip` z najnowszego
   [wydania na GitHubie](https://github.com/MacSiem/ha-yaml-checker/releases/latest)
   i skopiuj folder `custom_components/ha_yaml_checker` do
   `/config/custom_components/`. Wpisu Dashboard w HACS jeszcze nie ruszaj.
2. Uruchom HA ponownie i dodaj **YAML Checker** w Ustawienia → Urządzenia oraz
   usługi → Dodaj integrację. Karty działają dalej ze starego zasobu: integracja go
   zostawia, nie dodaje drugiej kopii i otwiera naprawę.
3. Otwórz Ustawienia → System → Naprawy, wybierz **Przełącz zasób YAML Checker**
   i zatwierdź. Ten sam wpis zasobu wskazuje teraz kopię integracji
   (`/ha_yaml_checker/ha-yaml-checker.js?v=5.4.1…`) w jednym kroku, więc karta nie
   znika ani na chwilę. Odśwież przeglądarkę.
4. Usuń wpis YAML Checker **Dashboard** w HACS. Usuwa on już tylko własne pliki;
   zasób zostaje przy integracji.
5. Uruchom HA ponownie. Gdy HACS pokaże YAML Checker jako **Integration**, pobierz
   ją tam, żeby dostawać aktualizacje przez HACS.

Naprawa przełącza tylko zasób pod `/hacsfiles/ha-yaml-checker/ha-yaml-checker.js`
albo `/local/community/ha-yaml-checker/ha-yaml-checker.js`. Kopię pod inną ścieżką
(np. ręczną kopię w `/local`) usuń sam na ekranie Zasoby i dodaj jako **moduł
JavaScript** dokładnie `/ha_yaml_checker/ha-yaml-checker.js?v=5.4.1`. Dla zasobów
YAML usuń stary wpis YAML Checker z `lovelace.resources`, uruchom HA ponownie i
odśwież przeglądarkę: w trybie YAML integracja wczytuje kartę sama, bez wpisu w
zasobach. Pozostałe wpisy zostaw; integracja nie zmienia zasobów innych kart. Stary
wpis `panel_custom` z `js_url: /local/community/ha-yaml-checker/ha-yaml-checker.js`
przestaje działać po usunięciu plików Dashboard; usuń go i korzystaj z panelu
bocznego integracji.

**Tylko przez HACS (z krótką przerwą).** Usuń wpis Dashboard w HACS, uruchom HA
ponownie, pobierz YAML Checker w HACS jako Integration, uruchom ponownie i dodaj
integrację. Od usunięcia wpisu Dashboard do dodania integracji karty YAML Checker
pokazują błąd („Custom element doesn't exist”); działają znowu po dodaniu
integracji i odświeżeniu przeglądarki.

Aby wrócić, usuń integrację (usuwa też każdy zasób pod własną ścieżką, także
przełączony), zainstaluj ponownie kartę Dashboard w HACS i odśwież przeglądarkę.

Dopóki migracja nie jest skończona, administratorzy widzą na górze pełnej karty
komunikat: bez integracji, że HACS zainstalował tylko kartę, z odnośnikiem do tej
sekcji; z integracją i kopią karty ładowaną spoza niej – ścieżkę tej kopii i
wskazanie na Ustawienia → Naprawy. Przycisk × w jego rogu ukrywa go w tej
przeglądarce. Domownicy (użytkownicy bez uprawnień administratora) go nie widzą.

### Upgrade and removal

Back up your Home Assistant configuration before upgrading. Update the integration
through its original installation method, restart Home Assistant and reload the
browser. Check the version badge and run a scan; an incomplete or unreadable scan
is not a pass. Existing dashboard cards and unrelated resources are retained.
If a separate Dashboard resource is still listed, the integration opens the
**Switch the YAML Checker resource** repair (see the migration above).

To remove the integration, remove its config entry in Devices & services, then
uninstall it through HACS or remove its manually installed component directory
and restart Home Assistant. The integration removes its own panel and every
resource on its own path `/ha_yaml_checker/…` (also one switched by the repair);
it does not remove a separate Dashboard plugin, its resource, or dashboard cards.
Remove those separately only if you no longer need them. To roll back, reinstall
the previous integration package and matching card, restart and reload the browser.

### Editing a card with a draft

Ordinary tab, language and layout changes retain the current YAML or template
draft. Leaving dashboard edit mode without changing the card also retains it.
Saving a changed card configuration can recreate the card and reset its local
draft; copy an unsaved draft before doing that. Draft text is not persisted as
part of the card configuration or exported report.

## Quick start

```yaml
type: custom:ha-yaml-checker
```

That's it — no options are required.

## Card sizes

Without `variant` the card is the full YAML Checker described above, exactly as before (`compact: true` still shows only the Config Check tab). For a dashboard row of small buttons choose a smaller size; a tap opens the full YAML Checker in a dialog.

| `variant` | Sections grid | Shows |
|---|---|---|
| `button` | 6 × 1 (min 3 columns) | Icon, name and the number of YAML syntax errors; warnings, files and the scan time when there is room; a round **Check now** button for administrators |
| `tile` | 6 × 1 (min 3 columns, up to 2 rows) | Icon, name, the number of errors, warnings, how many files were checked and the time of the scan |
| `compact` | 12 columns, height to fit (min 2 rows) | Name, the number of errors, a summary line and the **Check now** action |
| `full` | 12 columns | The full YAML Checker |

The value is the number of files with a YAML syntax error in the last file scan. Files or includes the scan could not check (too large, unreadable, a missing include target, a path outside the configuration folder) are shown as separate warnings, for example `No errors · 1 warning · 57 of 59 files`, and are never added to the errors. The file count says how much of the configuration was checked: `59 files` when every file of the include graph was checked, `57 of 59 files` when some could not be followed (YAML files in the configuration folder that `configuration.yaml` never includes are not part of the configuration, because Home Assistant does not load them, so they are not in the count). The colour is red only for a syntax error, amber for warnings, green only when the whole include graph was checked without errors or warnings, and neutral otherwise: before the first scan, when part of the configuration was not checked, and with a 5.3 integration, which checked top-level files only (`4 top-level files`). On very narrow cards (3 columns) the YAML Checker icon in the state colour and the number are shown; the full breakdown is always in the tooltip and the screen reader label.

The small sizes read the integration's sensors, so every household member sees them without any administrator request. Without the integration they show **Not set up**; before the first scan **Not checked yet**. **Check now** appears only for administrators. It asks for confirmation, then calls `ha_yaml_checker.scan`, which only reads YAML files inside the configuration folder (never `secrets.yaml`), and shows whether the scan worked.

A small button next to bubble or Mushroom buttons:

```yaml
type: custom:ha-yaml-checker
variant: button
appearance: pill
grid_options:
  columns: 3
  rows: 1
```

A tile that opens the Files tab first:

```yaml
type: custom:ha-yaml-checker
variant: tile
tabs: [config-check, file-scanner]
default_tab: file-scanner
```

Layout options (all optional, also in the visual editor):

| Option | Values | Default |
|---|---|---|
| `variant` | `button`, `tile`, `compact`, `full` | full card |
| `title` | text | YAML Checker |
| `tabs` | list of `config-check`, `entity-validator`, `file-scanner`, `paste-validate`, `template-tester`, `common-issues` | all six (`common-issues` is the Guide button) |
| `default_tab` | one of the visible tabs | `config-check` |
| `compact` | `true`: only the Config Check tab, when no `variant` is set | `false` |
| `show_header` / `show_help` / `show_support` | `true` / `false` | `true` |
| `appearance` | `card`, `flat`, `pill` | `card` |
| `accent` | `state` (green / amber / red / neutral), `theme` | `state` |
| `icon`, `name` | an `mdi:` icon, text | file icon, "YAML Checker" |
| `show_icon` / `show_name` / `show_state` | `true` / `false` | `true` |
| `tap_target` | `full`, `more-info` (with `tap_entity`), `navigate` (with `navigation_path`) | `full` |
| `hold_action` / `double_tap_action` | `none`, `full`, `more-info`, `navigate` | `none` |
| `quick_actions` | `[check]` or `[]` | `[check]` |

With the integration, the full card shows the last file scan from its sensors under the header (for example "Last file scan: No errors · 54 files · checked 03:17") before you run a new scan; household members see it too. Without the integration's sensors the line is not shown.

`show_header: false` hides the title and version in the full card's header and keeps its buttons; `show_help: false` hides the Guide. Small sizes use Home Assistant theme variables; `--ha-tools-card-background`, `--ha-tools-card-radius`, `--ha-tools-accent` and `--ha-tools-pill-height` override them per card or theme. An invalid layout option shows Home Assistant's configuration error for the card; the options that existed before 5.4.0 (`title`, `default_tab`, `compact`, `show_support`) keep falling back to their defaults.

### Optional sidebar panel

The integration's built-in sidebar requires no YAML. Toggle it in the integration
options; it is available only to administrators. On a phone, or with the
sidebar hidden, the panel shows Home Assistant's toolbar with the menu button and
the title. For the standalone Dashboard
plugin, the following legacy manual panel remains supported:

```yaml
panel_custom:
  - name: ha-yaml-checker
    sidebar_title: YAML Checker
    sidebar_icon: mdi:home-assistant
    url_path: ha-yaml-checker
    js_url: /local/community/ha-yaml-checker/ha-yaml-checker.js
    embed_iframe: false
    config: {}
```

After restart, **YAML Checker** appears as a full-page item in the HA
sidebar instead of a dashboard card.

## What the file scan covers

The integration's file scan starts at `configuration.yaml` and follows the
include graph the way Home Assistant loads it: `!include`,
`!include_dir_named`, `!include_dir_list`, `!include_dir_merge_named` and
`!include_dir_merge_list`, recursively inside included files, so packages are
checked too. Folders are read like Home Assistant reads them (`*.yaml`,
hidden names skipped). YAML-mode dashboards named in `configuration.yaml`
(`lovelace: mode: yaml` and `dashboards: … filename:`) are followed as well.
Each file gets a YAML syntax result with the file and line of an error.

- Only paths inside the configuration folder are read. `..` or an absolute
  path that leaves it is rejected, and symbolic links are never followed;
  such an include is reported as a warning at its file and line.
- `secrets.yaml` is never opened, in any folder; `!secret` stays as written.
- A missing include target, an unreadable or too large file (over 2 MB), an
  include loop or more than 20 nested levels is a warning, not an error, and
  makes the coverage partial. An `!include_dir_*` folder that does not exist
  is only noted, because Home Assistant treats it as empty.
- YAML files directly in the configuration folder that `configuration.yaml`
  never includes (for example add-on configurations or old copies) are not
  part of the configuration: Home Assistant does not load them. The Files tab
  lists them separately as information, they are never opened, and they do
  not change the count or the colour.
- The summary says how much of the include graph was checked: `54 files`, or
  `52 of 54 files` when something could not be followed. It is green when the
  whole graph was checked without errors or warnings.
- Whether Home Assistant accepts the configuration (integration schemas,
  entity IDs) is not part of the scan. Use the Config Check tab for that.

## Entities, services and automations

The integration (not the standalone Dashboard card) exposes the read-only
file scan to automations. Entity IDs below are the defaults on an
English installation; check yours under **Settings → Devices & services →
YAML Checker**.

| Entity / action | What it reports |
|---|---|
| `sensor.yaml_checker_issues_found` | Files with a YAML syntax error in the latest scan (attributes `warnings` and `files_scanned` kept for automations written before 5.4); unknown until the first scan |
| `sensor.yaml_checker_scan_warnings` | Files and includes the latest scan could not check (too large, unreadable, changing, a missing include target, a path outside the configuration folder, an include loop) |
| `sensor.yaml_checker_files_scanned` | Diagnostic: files whose syntax was checked. Attributes: `files_not_covered` (files of the include graph that were not checked), `outside_include_graph` (root `*.yaml` files `configuration.yaml` never includes, which Home Assistant does not load; information only) and `includes_not_checked` (includes that could not be followed) |
| `sensor.yaml_checker_last_checked` | Time of the latest scan |
| `binary_sensor.yaml_checker_configuration_problem` | On when a syntax error was found; unknown when the scan was incomplete |
| `button.yaml_checker_check` | Runs a scan through `ha_yaml_checker.scan` as the person who pressed it (administrators only) |
| `ha_yaml_checker.scan` | Action (administrators and automations only) that runs a scan and can return a summary |
| `ha_yaml_checker_scan_completed` | Event fired after every scan with `files_scanned`, `errors`, `warnings` and `files_not_covered` counts only |

The error, warning and file counters have a measurement state class, so Home
Assistant keeps long-term statistics for them. Entities created by 5.3 keep
their entity and unique IDs. The integration's diagnostics download contains
the version, the options, the card and panel registration and the scan counts
by status and reason, without file names, paths, line numbers or YAML content.

All of them update after any scan: at startup, from the card's File Scanner, the
button, the action or the optional daily scan (integration options → **Scan
configuration files daily**, off by default, runs at 03:17 local time).

The `ha_yaml_checker.scan` response contains `scope` (`include_graph`),
`files_scanned`, `errors`, `warnings`, `files_not_covered`, `truncated`,
`not_covered` (`include_references`, `files`, `outside_include_graph`) and up
to `max_issues` (default 20, maximum 50) items with `file` (relative to the
configuration folder), `line`, `column`, `severity` and a fixed `message`. An
include that could not be followed is reported at the file and line of the
`!include`. The response never contains file contents, absolute paths or
secret values; `secrets.yaml` is never read.

Scan nightly and notify when errors are found:

```yaml
alias: Nightly YAML syntax check
triggers:
  - trigger: time
    at: "03:30:00"
actions:
  - action: ha_yaml_checker.scan
    data:
      max_issues: 10
    response_variable: scan
  - if:
      - condition: template
        value_template: "{{ scan.errors > 0 }}"
    then:
      - action: notify.notify
        data:
          title: YAML Checker
          message: >-
            {{ scan.errors }} file(s) with YAML syntax errors:
            {% for issue in scan.issues if issue.severity == 'error' -%}
            {{ issue.file }}:{{ issue.line }}{{ ', ' if not loop.last }}
            {%- endfor %}
```

Replace `notify.notify` with your own notification action.

## FAQ

**Do I have to configure anything?**
No. Add the card and use the tabs — each check runs on demand against your
own HA instance.

**Why does the File Scanner show every config file as "unknown" status?**
The standalone Dashboard card has no file access, so statuses are unknown.
The integration parses the files `configuration.yaml` includes inside HA and
reports only syntax status. It never reads `secrets.yaml`; see
[What the file scan covers](#what-the-file-scan-covers). Use Config Check for
HA's aggregate configuration validation.

**Does the Entity Validator check every entity in Home Assistant?**
It checks candidate references in automation configurations HA permits the
administrator to read against `hass.states`. Missing or unreadable configs
make the result incomplete. Script configurations are not scanned. It does
not parse `scenes.yaml`, `groups.yaml` or Lovelace YAML directly.

**Does this send data anywhere?**
No external telemetry. Calls go only to your own Home Assistant instance
over its existing connection, including `config/core/check_config`, native
registry and system log WebSocket commands, and `template`. The integration's pasted YAML
parser runs in memory and returns no source text. Administrators control
whether other users can parse pasted YAML. Scanning configuration files
requires administrator access. The file scanner returns only fixed filenames and syntax status. There's
no analytics, and no
CDN-hosted fonts or scripts — the Bento CSS design system and the XSS-escape
helper are bundled inline in the single JS file. The only outbound links in
the card are the "Buy Me a Coffee" and "PayPal" support buttons, which only
fire if you click them.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## Support

- [Buy Me a Coffee](https://buymeacoffee.com/macsiem)
- [PayPal](https://www.paypal.com/donate/?hosted_button_id=Y967H4PLRBN8W)

The optional in-card support link is shown only to administrators. Dismiss it in the card or set `show_support: false` in the card configuration.

## License

MIT, see [LICENSE](LICENSE).

## Privacy and data

The card can validate pasted YAML and, with the integration, request allowed server-side configuration checks. YAML may contain credentials and private entity identifiers. Do not paste secrets into public issues; share a small synthetic example. A syntax result does not prove that every dependency or referenced entity is valid.

See [SECURITY.md](SECURITY.md) for safe vulnerability reporting and [NOTICE](NOTICE) for licensing notices.
