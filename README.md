# YAML Checker

![YAML Checker — find YAML problems before a restart](banner.png)

Inspect Home Assistant configuration from a Lovelace card — run HA's own
config check, find possible broken references in readable automations,
review system inventory, lint pasted YAML, and test Jinja2 templates.
The integration adds an optional administrator panel, a real parser for
pasted text, and on-demand top-level file syntax checks.

[![Version](https://img.shields.io/github/v/release/MacSiem/ha-yaml-checker)](https://github.com/MacSiem/ha-yaml-checker/releases) [![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

## How it works

**Short version: in the card, nothing runs until you click a button.** Every card check is
on-demand against your live HA instance. The integration additionally runs
the read-only file scan once at startup (see [Automations](#automations)). Card options control the title and
optional support link; they do not change your HA configuration:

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
   count, plus `GET error_log` for a rough error/warning tally. It also lists
   the key YAML files (`configuration.yaml`, `automations.yaml`,
   `scripts.yaml`, etc.) by name. With the integration, administrators can
   parse only these allowlisted top-level files on the HA server. Each file
   gets `pass`, `fail`, or `skipped` with an error location but no content.
   `secrets.yaml` is never read. Includes are not followed; this is syntax,
   not a replacement for HA's aggregate Config Check.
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
| Light/dark theme follows your Home Assistant theme | Run "Scan System" (HA version, entity/device/area counts, log stats) |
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

The card shows administrators migration guidance, including when the integration is loaded: an existing Dashboard resource can still supply the card.

Keep the working Dashboard plugin, its resource and existing card configuration
while installing the integration manually. First update the standalone card to
the same release as the integration and reload the browser: storage-mode dashboards reuse the existing matching
resource, so that resource must serve the current card. Verify that the integration
is loaded, the card displays the installed release version and pasted YAML has a separate HA parser result
before retiring the old plugin. The public 5.0.0 package remains the rollback
baseline. The default catalog category migration is still under review; a category
change alone is not a verified installation or migration.

Without an existing card resource, storage mode creates one versioned module.
YAML resource mode loads the bundled module automatically; existing YAML card
definitions remain valid. After any frontend update, reload the browser to use
the new module. Removing the integration removes only its owned panel/resource.

### Upgrade and removal

Back up your Home Assistant configuration before upgrading. Update the integration
through its original installation method, restart Home Assistant and reload the
browser. Check the version badge and run a scan; an incomplete or unreadable scan
is not a pass. Existing dashboard cards and unrelated resources are retained.
If a separate Dashboard resource is still installed, update it to the same
release: it takes precedence over the bundled card.

To remove the integration, remove its config entry in Devices & services, then
uninstall it through HACS or remove its manually installed component directory
and restart Home Assistant. The integration removes its own panel and resource;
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

### Optional sidebar panel

The integration's built-in sidebar requires no YAML. Toggle it in the integration
options; it is available only to administrators. For the standalone Dashboard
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

## Automations

The integration (not the standalone Dashboard card) exposes the read-only
top-level file scan to automations. Entity IDs below are the defaults on an
English installation.

| Entity / action | What it reports |
|---|---|
| `sensor.yaml_checker_issues_found` | Files with a YAML syntax error in the latest scan (attributes: `warnings`, `files_scanned`); unknown until the first scan |
| `sensor.yaml_checker_last_checked` | Time of the latest scan |
| `binary_sensor.yaml_checker_configuration_problem` | On when a syntax error was found; unknown when the scan was incomplete |
| `button.yaml_checker_check` | Runs a scan (administrators only) |
| `ha_yaml_checker.scan` | Action (administrators and automations only) that runs a scan and can return a summary |
| `ha_yaml_checker_scan_completed` | Event fired after every scan with `files_scanned`, `errors` and `warnings` counts only |

All of them update after any scan: at startup, from the card's File Scanner, the
button, the action or the optional daily scan (integration options → **Scan
configuration files daily**, off by default, runs at 03:17 local time).

The `ha_yaml_checker.scan` response contains `files_scanned`, `errors`,
`warnings`, `truncated` and up to `max_issues` (default 20, maximum 50) items
with `file`, `line`, `column`, `severity` and a fixed `message`. It never
contains file contents, paths outside the fixed file names, or secret values;
`secrets.yaml` is never read. Warnings are files that could not be checked
(for example too large or unreadable); a missing optional file is not a warning.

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
The integration parses an allowlist of top-level files inside HA and reports
only syntax status. It never reads `secrets.yaml` or follows includes. Use
Config Check for HA's aggregate configuration validation.

**Does the Entity Validator check every entity in Home Assistant?**
It checks candidate references in automation configurations HA permits the
administrator to read against `hass.states`. Missing or unreadable configs
make the result incomplete. Script configurations are not scanned. It does
not parse `scenes.yaml`, `groups.yaml` or Lovelace YAML directly.

**Does this send data anywhere?**
No external telemetry. Calls go only to your own Home Assistant instance
over its existing connection, including `config/core/check_config`, native
registry WebSocket commands, and `template`. The integration's pasted YAML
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
