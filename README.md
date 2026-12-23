# YAML Checker

![YAML Checker — find YAML problems before a restart](banner.png)


<!-- marketing-gallery -->
<p align="center">
  <a href="docs/screenshots/marketing/showcase-01.jpg"><img src="docs/screenshots/marketing/showcase-01-800.jpg" alt="Check every YAML file" width="400"></a>
  <a href="docs/screenshots/marketing/showcase-02.jpg"><img src="docs/screenshots/marketing/showcase-02-800.jpg" alt="Configuration check" width="400"></a><br>
  <a href="docs/screenshots/marketing/showcase-03.jpg"><img src="docs/screenshots/marketing/showcase-03-800.jpg" alt="Paste and validate" width="400"></a>
  <a href="docs/screenshots/marketing/showcase-04.jpg"><img src="docs/screenshots/marketing/showcase-04-800.jpg" alt="Broken references, found" width="400"></a>
</p>
<!-- /marketing-gallery -->

Inspect Home Assistant configuration from a Lovelace card — run HA's own
config check, find possible broken references in readable automations,
review system inventory, lint pasted YAML, and test Jinja2 templates.
The integration adds an optional administrator panel, a real parser for
pasted text, and on-demand YAML syntax checks of every file your
configuration includes.

[![Version](https://img.shields.io/github/v/release/MacSiem/ha-yaml-checker)](https://github.com/MacSiem/ha-yaml-checker/releases) [![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

Current version: **5.4.4**. Requires Home Assistant 2025.2 or later. Version 5.4.4 keeps file names and line numbers out of notifications and Repairs, which household members can also see. Version 5.4.3 tells you about new YAML syntax errors without an automation (see [Notifications](#notifications)) and every repair says what to do. Version 5.4.2 needs nothing from you when you update: a Dashboard (card-only) install keeps working and updating, and with the integration next to it the card loads from one copy by itself (see [Nothing to do when you update](#nothing-to-do-when-you-update)). Version 5.4.0 added small card sizes for dashboards (see [Card sizes](#card-sizes)), scan warning and file count sensors, and a file scan that follows `!include` and packages from `configuration.yaml` and says exactly what it covers (see [What the file scan covers](#what-the-file-scan-covers)).

## How it works

**Short version: in the card, nothing runs until you click a button.** Every card check is
on-demand against your live HA instance. The integration additionally runs
the read-only file scan once at startup (see [Entities, services and automations](#entities-services-and-automations)). Card options control the title, size,
tabs, layout and optional support link; they do not change your HA configuration:

1. **Config tab.** Calls HA's built-in validator (`POST
   config/core/check_config`) and shows its result. If that call fails, the
   card runs the core action `homeassistant.check_config`, which fails when the
   configuration is invalid, and shows valid or invalid with the reported
   errors (no warnings). If both fail, the status is unknown.
2. **Entities tab.** Reads `hass.states` and the native administrator
   `automation/config` WebSocket command per automation, with bounded
   concurrency. It reports candidate references from readable automations;
   unreadable configs and script configs are marked incomplete/unsupported.
   The reference scan is heuristic, not HA's full config validation.
3. **Files tab.** Calls `GET config` and native
   WebSocket entity, device and area registry list commands for
   HA version, entity/device/area counts, config directory and component
   count, plus the number of error and warning entries in Home Assistant's
   system log (`system_log/list`, administrators only). It also lists
   the key YAML files (`configuration.yaml`, `automations.yaml`,
   `scripts.yaml`, etc.) by name. With the integration, administrators can
   parse every file Home Assistant loads from `configuration.yaml` through
   `!include` and packages, on the HA server. Each file gets `pass`, `fail`,
   or `skipped` with an error location but no content. `secrets.yaml` is
   never read. This checks that the YAML loads; it does not replace HA's
   aggregate Config Check; see [What the file scan covers](#what-the-file-scan-covers).
4. **Paste tab.** Client-side heuristic advice is shown separately
   from YAML syntax. Administrators can use the integration settings to allow other signed-in
   users to check pasted YAML. By default, only administrators can use the HA parser; the parser returns only status and an
   error location, without storing or echoing pasted text. The standalone
   dashboard card marks syntax unverified.
5. **Template tab.** Sends your Jinja2 expression to `POST template` —
   the same rendering engine used by **Settings → Tools → Template** (older
   Home Assistant: **Developer tools → Template**) — and shows
   the rendered result or error.
6. **Guide.** A static cheatsheet of common issues (indentation,
   quoting, automations, packages, possible legacy patterns, entity/template
   gotchas) — no HA call, ships with the card.

### What is automatic vs. manual

| Automatic | Manual (button click) |
|---|---|
| Tab shell renders on load; last-used tab is remembered (`localStorage` + URL hash) | Run "Check HA Configuration" (HA's built-in validator) |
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

*Captured from the 5.4.4 card with example data: a valid result of Home Assistant's
own configuration check. Dark mode follows your Home Assistant theme.*

## Installation

Requires Home Assistant 2025.2 or newer.

**New installation.** In HACS, download **YAML Checker**. When HACS lists it as
an **Integration**, restart Home Assistant and add **YAML Checker** in
Settings → Devices & services. (Where HACS still lists it as a **Dashboard**,
the card is ready after a browser reload and works on its own; the integration
can be added later, see the end of the next section.) The integration adds the
card to your dashboards by itself and an administrator sidebar panel at
`/yaml-checker`: reload the browser and add `custom:ha-yaml-checker`.

Without HACS, download the source archive of the latest
[GitHub release](https://github.com/MacSiem/ha-yaml-checker/releases/latest),
copy the folder `custom_components/ha_yaml_checker` to
`/config/custom_components/`, restart Home Assistant and add the integration.

**The card on its own** (Dashboard install, without the integration) runs every
check of the card: Home Assistant's own configuration check, the entity
validator, the system inventory, local advice for pasted YAML, the template
tester and the common issues. The integration adds the file scan that follows
`!include` from `configuration.yaml`, the YAML syntax check of pasted text with
Home Assistant's parser, the sensors, the small card sizes' results and the
sidebar panel.

### Nothing to do when you update

- **Installed earlier from HACS as a Dashboard (card only)?** Nothing changes.
  That entry keeps working and keeps getting updates in HACS as before.
- **Want the integration's extras** (the file scan, the syntax check with Home
  Assistant's parser, the sensors and the sidebar panel)? Adding the
  integration is optional (how: see the last paragraph of this section). When
  both are installed, the card loads from exactly one of them – the newer copy,
  and the integration's copy when both have the same version – and switches by
  itself when either is updated or removed. You do not edit resources, there is
  no repair to confirm, and your cards and their settings stay as they are. The
  sidebar panel uses the same copy as your dashboards.
- **YAML-managed resources** are never edited. The integration adds the card as
  a frontend module only when your resources do not list a copy that can load.
  To list the integration's copy yourself, use
  `/ha_yaml_checker/ha-yaml-checker.js?v=5.4.4` with `type: module`.
- Removing or disabling the integration hands the card back to the Dashboard
  entry, if it is still installed.

HACS keeps an installed entry in its category. Only if you deliberately want
the Dashboard entry itself to become an Integration entry: remove it in HACS,
restart, download YAML Checker as an Integration, restart again and add the
integration. Your cards keep their settings.

### Which copy of the card loads

With both the Dashboard download and the integration installed, the card loads
from the newer copy, and from the integration's copy when both have the same
version. While the card runs from a copy outside the integration (the HACS
Dashboard download, or a copy you put under `/local`), administrators see a
short notice in the full card. It changes nothing by itself; close it with the
× in its corner (remembered in that browser). To keep only the integration's
copy, remove the YAML Checker **Dashboard** entry in HACS and reload the
browser: the integration takes over the same dashboard resource, and your
cards keep their settings. A copy at another path under `/local` is yours to
remove in Settings → Dashboards → Resources.

## Instalacja

Wymaga Home Assistant 2025.2 lub nowszego.

**Nowa instalacja.** W HACS pobierz **YAML Checker**. Gdy HACS pokazuje go jako
**Integration**, uruchom Home Assistant ponownie i dodaj **YAML Checker** w
menu Ustawienia → Urządzenia oraz usługi. (Tam, gdzie HACS pokazuje go jeszcze jako
**Dashboard**, karta działa samodzielnie po odświeżeniu przeglądarki, a
integrację można dodać później, patrz koniec następnej sekcji.) Integracja sama
dodaje kartę do dashboardów oraz panel boczny administratora pod `/yaml-checker`:
odśwież przeglądarkę i dodaj `custom:ha-yaml-checker`.

Bez HACS pobierz archiwum źródeł najnowszego
[wydania na GitHubie](https://github.com/MacSiem/ha-yaml-checker/releases/latest),
skopiuj folder `custom_components/ha_yaml_checker` do
`/config/custom_components/`, uruchom HA ponownie i dodaj integrację.

**Sama karta** (instalacja Dashboard, bez integracji) wykonuje wszystkie
sprawdzenia karty: kontrolę konfiguracji Home Assistant, walidator encji,
przegląd systemu, lokalne podpowiedzi do wklejonego YAML, tester szablonów i
typowe problemy. Integracja dodaje skan plików od `configuration.yaml` przez
`!include`, sprawdzanie składni wklejonego YAML parserem Home Assistant,
sensory, wyniki małych rozmiarów karty i panel boczny.

### Przy aktualizacji nic nie trzeba robić

- **Instalacja z HACS jako Dashboard (sama karta)?** Nic się nie zmienia. Ten
  wpis działa dalej i jak dotąd dostaje aktualizacje w HACS.
- **Dodatkowe funkcje integracji** (skan plików, sprawdzanie składni parserem
  Home Assistant, sensory i panel boczny) są opcjonalne (jak dodać: ostatni
  akapit tej sekcji). Gdy zainstalowane są obie, karta ładuje się z dokładnie
  jednej – nowszej kopii, a przy tej samej wersji z kopii integracji – i
  przełącza się sama, gdy którąś zaktualizujesz albo usuniesz. Nie edytujesz
  zasobów, nie ma naprawy do zatwierdzenia, a karty i ich ustawienia zostają bez
  zmian. Panel boczny używa tej samej kopii co dashboardy.
- **Zasoby zarządzane w YAML** nie są edytowane. Integracja dodaje kartę jako
  moduł frontendu tylko wtedy, gdy zasoby nie wskazują działającej kopii.
  Kopię integracji możesz wpisać sam:
  `/ha_yaml_checker/ha-yaml-checker.js?v=5.4.4` z `type: module`.
- Usunięcie albo wyłączenie integracji oddaje kartę wpisowi Dashboard, jeśli
  jest zainstalowany.

HACS zostawia zainstalowany wpis w jego kategorii. Tylko jeśli świadomie chcesz
zmienić sam wpis Dashboard na Integration: usuń go w HACS, uruchom HA ponownie,
pobierz YAML Checker jako Integration, uruchom ponownie i dodaj integrację.
Karty zachowują ustawienia.

### Która kopia karty się ładuje

Gdy zainstalowane są pobranie Dashboard i integracja, karta ładuje się z
nowszej kopii, a przy tej samej wersji z kopii integracji. Dopóki karta działa
z kopii spoza integracji (pobranie HACS Dashboard albo kopia, którą umieściłeś
w `/local`), administratorzy widzą w pełnej karcie krótką informację. Sama
niczego nie zmienia; zamknij ją przyciskiem × w rogu (zapamiętane w tej
przeglądarce). Żeby została tylko kopia integracji, usuń w HACS wpis YAML
Checker typu **Dashboard** i odśwież przeglądarkę: integracja przejmie ten sam
zasób dashboardu, a karty zachowają ustawienia. Kopię pod inną ścieżką w
`/local` usuwasz sam w menu Ustawienia → Dashboardy → Zasoby.

### Upgrade and removal

Back up your Home Assistant configuration before upgrading. Update through the
original installation method, restart Home Assistant if the integration changed
and reload the browser. Check the version badge and run a scan; an incomplete or
unreadable scan is not a pass. Existing dashboard cards and unrelated resources
are retained.

To remove the integration, remove its config entry in Devices & services, then
uninstall it through HACS or remove its manually installed component directory
and restart Home Assistant. The integration removes its own panel. Its dashboard
resource goes back to the Dashboard entry when that is still installed;
otherwise it is removed. Resources of other cards and copies at other paths are
never changed. To roll back, reinstall the previous package, restart and reload
the browser.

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

Without `variant` the card is the full YAML Checker described above, exactly as before (`compact: true` still shows only the Config tab). For a dashboard row of small buttons choose a smaller size; a tap opens the full YAML Checker in a dialog.

| `variant` | Sections grid | Shows |
|---|---|---|
| `button` | 6 × 1 (min 3 columns) | Icon, name and the number of files with a YAML error; warnings, files and the scan time when there is room; a round **Check now** button for administrators |
| `tile` | 6 × 1 (min 3 columns, up to 2 rows) | Icon, name, the number of errors, warnings, how many files were checked and the time of the scan |
| `compact` | 12 columns, height to fit (min 2 rows) | Name (shortened to **YAML** on a card about 200 px wide or narrower, unless you set your own; at 140 px the value is the number only), the number of errors, a summary line and the **Check now** action |
| `full` | 12 columns | The full YAML Checker |

The value is the number of files with a YAML error (syntax, or something else Home Assistant would refuse) in the last file scan. Files or includes the scan could not check (too large, unreadable, a missing include target, a path outside the configuration folder) are shown as separate warnings, for example `Partial check · 1 warning · 57 of 59 files`, and are never added to the errors. **No errors** is shown only when the scan has no warnings and nothing was left out; otherwise the card says **Partial check**, or **Not checked** when no file was read. With a 5.3 integration, which checked top-level files only, it always says **Partial check** (`4 top-level files`) instead of **No errors**. When a file or folder that could not be read may include further files (for example a syntax error in `configuration.yaml`), the full list is unknown: the card says `1 file, list incomplete` until the problem is fixed, and the **Files** tab does not claim that HA leaves the other YAML files out. The file count says how much of the configuration was checked: `59 files` when every file of the include graph was checked, `57 of 59 files` when some could not be followed (YAML files in the configuration folder that `configuration.yaml` never includes are not part of the configuration, because Home Assistant does not load them, so they are not in the count). The colour is red only for a file with an error, amber for warnings, green only when the whole include graph was checked without errors or warnings, and neutral otherwise: before the first scan, when part of the configuration was not checked, and with a 5.3 integration. On very narrow cards (3 columns) the YAML Checker icon in the state colour and the number are shown; the full breakdown is always in the tooltip and the screen reader label.

The small sizes read the integration's sensors, so every household member sees them without any administrator request. Without the integration they show **Not set up**; when it is disabled, not loaded or its entities are disabled, they say so and what to do; before the first scan **Not checked yet**; while Home Assistant starts they say that it is starting. When your files use `!secret`, the tooltip and the screen reader label also say that secrets were not checked. **Check now** appears only for administrators. It asks for confirmation, then calls `ha_yaml_checker.scan`, which only reads YAML files inside the configuration folder (never `secrets.yaml`), and shows whether the scan worked.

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
| `compact` | `true`: only the Config tab, when no `variant` is set | `false` |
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
    require_admin: true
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
  An include that leads to it under another name (other letter case, a hard
  link) is not opened either and shows as a warning. This relies on the file
  numbers the file system gives: on a network share that gives none, only the
  name protects it; a hard link to another folder's `secrets.yaml` is looked
  for among the first 20,000 entries of the configuration folder.
- The first scan after a start runs when Home Assistant has started, so that
  add-ons have registered their YAML tags. When an add-on has replaced
  `!include`, a file starting with `# lovelace_gen` is a template and is not
  checked; with arguments, the first item is followed as the file name.
- Besides syntax, a file is an error when Home Assistant would refuse it: an
  `!env_var` that is not set and has no default, an unknown tag, a `<<` merge of
  something that is not a mapping, an impossible date, an anchor that contains
  itself, an `!include` without a name, a list or single value where
  `configuration.yaml`, `homeassistant:`, `packages:` or a package needs
  `name: value` pairs, or a package name Home Assistant refuses (only `a`–`z`,
  digits and single `_` between them). A tag that an add-on has registered in
  the running Home Assistant's YAML loader is not unknown, and `!include`
  may take arguments when an add-on has replaced it there.
- **No errors** means that no such error was found in the files loaded through
  includes. It does not check that your secrets exist (the card says so when
  your files use `!secret`), that packages merge without conflicts (for example
  the same script defined twice), integration schemas or entity IDs. Home Assistant's
  configuration check (**Settings → Tools → YAML → Check configuration**; in
  older Home Assistant **Developer tools → YAML**) does.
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
  entity IDs) is not part of the scan. Use the Config tab for that.

## Entities, services and automations

The integration (not the standalone Dashboard card) exposes the read-only
file scan to automations. Entity IDs below are the defaults on an
English installation; check yours under **Settings → Devices & services →
YAML Checker**.

| Entity / action | What it reports |
|---|---|
| `sensor.yaml_checker_issues_found` | Files with a YAML error (syntax or another one listed above) in the latest scan (attributes `warnings` and `files_scanned` kept for automations written before 5.4); unknown until the first scan |
| `sensor.yaml_checker_scan_warnings` | Files and includes the latest scan could not check (too large, unreadable, changing, a missing include target, a path outside the configuration folder, an include loop) |
| `sensor.yaml_checker_files_scanned` | Diagnostic: files whose syntax was checked. Attributes: `files_not_covered` (files of the include graph that were not checked), `outside_include_graph` (root `*.yaml` files `configuration.yaml` never includes, which Home Assistant does not load; information only) and `includes_not_checked` (includes that could not be followed) |
| `sensor.yaml_checker_last_checked` | Time of the latest scan |
| `binary_sensor.yaml_checker_configuration_problem` | On when a file has an error (syntax or another one listed above); unknown when the scan was incomplete |
| `button.yaml_checker_check` | Runs a scan through `ha_yaml_checker.scan` as the person who pressed it (administrators only) |
| `ha_yaml_checker.scan` | Action (administrators and automations only) that runs a scan and can return a summary |
| `ha_yaml_checker.send_test_notification` | Action (administrators only) that sends one test message to Home Assistant notifications and the notify services chosen in the options |
| `ha_yaml_checker_scan_completed` | Event fired after every scan with `files_scanned`, `errors`, `warnings` and `files_not_covered` counts only |

The error, warning and file counters have a measurement state class, so Home
Assistant keeps long-term statistics for them. Entities created by 5.3 keep
their entity and unique IDs. The integration's diagnostics download contains
the version, the options, the card and panel registration and the scan counts
by status and reason, without file names, paths, line numbers or YAML content.

All of them update after any scan: at startup, from the card's Files tab, the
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
      - action: notify.mobile_app_admin_phone
        data:
          title: YAML Checker
          message: >-
            {{ scan.errors }} file(s) with YAML errors:
            {% for issue in scan.issues if issue.severity == 'error' -%}
            {{ issue.file }}:{{ issue.line }}{{ ', ' if not loop.last }}
            {%- endfor %}
```

Replace `notify.mobile_app_admin_phone` with the notification action of an
administrator's phone: this message contains file names and line numbers, and
`notify.notify` may also reach other members of the household.

### Notifications

Out of the box the integration tells you when a file scan finds a **new** YAML
error, with no automation to write. After any scan (at start-up, from
the card, the **Check** button, the action or the daily scan) it compares the
files with an error with the previous scan. When a file has a new error,
one Home Assistant notification says how many files have an error and where an
administrator sees which ones (YAML Checker → **Files**). There is never
more than one, the same errors are not announced again, and it disappears by
itself when a scan finds no errors. After a restart it comes back while the errors last,
without a new message on your phone; one you closed is shown again only while
another file has an error. A file that cannot be read for a moment does not count as corrected.

In Settings → Devices & services → YAML Checker → **Configure**:

- **Notify me about new YAML errors** – on by default.
- **Also send to these notify services (phones)** – optional; the list shows
  the `notify.*` services you have. A service that is not available
  gets the message when it is back, if the errors are still there. One that fails
  is tried again after another 5, 15 and 60 minutes, then only when it goes away
  and comes back or there is a new error. Phones do not wait for each other. A
  phone you add while errors last gets no message about them, only about the next
  new error.
- **Send a test notification after saving** – sends one test message. The same
  test is the administrator-only action `ha_yaml_checker.send_test_notification`.

Everyone who uses Home Assistant sees its notifications, so the notification
(also the copy sent to notify services) contains only the number of files, never
file names, line numbers or file contents. Phones get it as plain text. The integration stores the
names of the files already announced, whether you closed the notification and
which notify services still wait for a message. A message already sent is not sent
again after a restart; if Home Assistant restarts while a message is on its way,
your phone may get it twice.

### Repairs

Each repair says what went wrong and what to do, and disappears by itself when
a scan finds the problem fixed:

- **YAML load error** – open YAML Checker → Files,
  correct the file at the line shown and scan again.
- **Cannot read configuration.yaml** – the file is missing, a
  symbolic link, too large, not UTF-8 or changed while it was read; nothing else
  can be checked until it can be read.
- **An !include cannot be followed** – an include loop, or a path outside the
  configuration folder or through a symbolic link; Home Assistant skips such an
  include. The Files tab shows the file and line.

A missing include target or a file that is too large is shown as a warning in
the card, not as a repair.

## FAQ

**Do I have to configure anything?**
No. Add the card and use the tabs — each check runs on demand against your
own HA instance.

**Why does the Files tab say the status of every file is unknown?**
The standalone Dashboard card has no file access, so it cannot check them.
The integration parses the files `configuration.yaml` includes inside HA and
reports only whether each file has a syntax or load error. It never reads `secrets.yaml`; see
[What the file scan covers](#what-the-file-scan-covers). Use the Config tab for
HA's aggregate configuration validation.

**Does the Entities tab check every entity in Home Assistant?**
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
requires administrator access. The file scan returns the status of each file, file paths relative to the
configuration folder and line numbers, to administrators only, never file contents. There's
no analytics, and no
CDN-hosted fonts or scripts — the Bento CSS design system and the XSS-escape
helper are bundled inline in the single JS file. The card's outbound links (this
README and the optional support link) open only if you click them.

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

The integration stores two small files under `.storage`: the counts and time of the last scan, and what was already announced (file names, whether you closed the notification, and the notify services still waiting for a message). A damaged or changed copy of the last scan is replaced by the next scan, with a warning in the log. Notifications contain only the number of files with a YAML error (syntax, or something else Home Assistant would refuse to load); they go to Home Assistant notifications and only to the notify services an administrator chose. Removing the integration deletes both files.

See [SECURITY.md](SECURITY.md) for safe vulnerability reporting and [NOTICE](NOTICE) for licensing notices.
