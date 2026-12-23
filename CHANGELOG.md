## 5.4.4 (2026-12-24)

- Privacy: the notification about syntax errors no longer shows file names or line numbers, because household members can read it too. It says how many files have an error; administrators see which ones in YAML Checker → **Files**. The same applies to the message sent to your phone.
- Privacy: the Repairs entry about an `!include` that cannot be followed no longer shows the file and line.
- When the YAML Checker integration is disabled or not loaded, every card size now says which one it is, in English or Polish, without buttons that cannot work: administrators read what to do, household members whom to ask. When it is not set up, the small sizes say so; the full card works without it and only says that the file syntax and pasted YAML checks need the optional integration. While Home Assistant starts, the card says that instead, and the small sizes say when only YAML Checker's entities are disabled. The card returns to normal by itself.
- After a restart the notification about errors that are still there comes back, without a new message on your phone. A notification you closed is shown again only while another file has an error.
- Your phone no longer misses the message when its notify service starts later than YAML Checker or fails for a while: a failed message is tried again after another 5, 15 and 60 minutes, then only when the service comes back or there is a new error. Phones no longer wait for each other, and reloading the integration while a message is being sent does not send it twice.
- A file with an error that cannot be read for a moment, or is behind an error in `configuration.yaml`, no longer counts as corrected: the notification stays, one you closed does not come back, and your phone gets no second message.
- Fixed: the **YAML syntax error** repair stayed after the file was corrected when the configuration had another lasting warning, such as a missing `!include` file.
- Disabling the integration removes its notification and its Repairs entries.
- Fixed: a full disk could stop the notification, and one impossible `!include` path or a very deeply nested `configuration.yaml` could stop the whole file scan.
- File scans read each file's YAML once instead of two or three times.
- If an entity named in the card's own YAML does not exist, the card says which one.
- Errors from Home Assistant are shown as a sentence in your language instead of raw text. The Template tab still shows Home Assistant's own message about a mistake in the template, labelled as such.
- Long result lists show the first 500 rows and how many more there are, so thousands of findings no longer freeze the browser. Checking long pasted YAML is faster.
- Fixed: if YAML Checker failed to start, it could leave its sidebar entry, card or entities behind. It now cleans up, so **Reload** can start it again.
- Saved data is safer: a notification memory or last scan put back from a backup while Home Assistant runs is read when YAML Checker reloads instead of being taken for missing, one changed on disk is not replaced without a line in the log, and a save counts only after it has been read back (Home Assistant itself only logs a full disk).
- Cards you remove from a dashboard, or leave by opening another view, no longer stay in the browser's memory.
- Small card sizes: warning and error cards now have a tinted background, like other HA Tools cards.
- Compact card: it has the same height for every user, and a line that is cut off shows in full when you hover over it.
- Light theme: labels such as "Warning", "Error" and "Info" and the error counts are darker, so they are easy to read. The active tab, notes and the small card sizes are easier to read in both themes.
- Narrow cards: long entity names and the buttons of the Template tab wrap instead of running past the edge.
- Fixed: a scan that did not check everything no longer reads **No errors**. The card says **Not checked** when no file was read, and **Partial check** when some were not (for example a missing `!include` file), with the number of warnings and files next to it.
- The Entities tab shows no "broken references" count and no all-clear when not a single automation could be read. Household members read why file syntax and pasted YAML were not checked (an administrator is needed).
- Fixed: while Home Assistant was starting, the card could say **Not checked yet** instead of **Home Assistant is starting**.
- Fixed: one multi-line configuration error from Home Assistant was counted and listed as several errors.
- The message sent to your phone is plain text, without Markdown marks and link addresses.
- Fixed: the file scan now judges YAML as Home Assistant's own loader does. A tab where Home Assistant accepts one (`a:<tab>1`) is no longer a syntax error; an undefined or repeated anchor, a second document and an unquoted `{{ template }}` now are. Scans are also much faster.
- Fixed: the file scan could read **No errors** although Home Assistant would not start. In the files loaded through `!include` it now reports an `!env_var` without a value or default, an unknown tag, a wrong `<<` merge, an impossible date, an anchor that contains itself, an `!include` without a name, and a list or single value where `configuration.yaml`, `homeassistant:`, `packages:` or a package needs `name: value` pairs. `secrets.yaml` is still never opened, so a missing secret is not found: when files use `!secret`, the full card says so and points to Home Assistant's configuration check. The notification and the Repairs entry say “syntax error” only for syntax errors.
- Fixed: the file scan no longer treats a file that is not `*.yaml` (for example `.yml` or `.inc` used by `!include`) as a member of an `!include_dir_*` folder, and of two files with the same name it judges the one Home Assistant uses. Both could report an error in a correct configuration.
- Fixed: a package name Home Assistant refuses (for example `my-package` or `Kitchen`) is now an error, with its own reason.
- A tag registered by an add-on in Home Assistant's YAML loader is no longer reported as unknown, and `!include` with arguments is accepted when an add-on has replaced it there.
- `secrets.yaml` is not opened under another name either (`Secrets.yaml` on a system that ignores case, or a hard link).
- The small card sizes say **YAML error**, not **syntax error**, and their tooltip says when secrets were not checked. The **Files** tab shows the note about secrets once.
- With an add-on that replaces `!include` (lovelace_gen): the file named first in `!include [file, arguments]` is checked, and a `# lovelace_gen` template is shown as not checked instead of as a syntax error.
- The first scan after a start waits until Home Assistant has started, so add-on tags are known.
- **Scan System** keeps the focus; **Check now** ignores a held Enter and a second tap within 600 ms.
- With the file count and warnings sensors both disabled, the card no longer says that included files were not checked.
- Fixed: one file with impossible content (for example `"\UFFFFFFFF"`) stopped the whole scan and left the previous result on screen, and one folder without read permission stopped the rest of its include folder from being checked.
- Fixed: when a file that could not be read may include further files, the card no longer says that every file was checked or that Home Assistant does not load the other YAML files; it says the list is incomplete.
- Fixed: on phones, small cards show the whole state instead of a cut-off one (the text wraps, and Polish says **Brak integracji**), and a held space bar or Enter on a small card no longer closes the window it opens.
- Fixed: with a 5.3 integration, which checks top-level files only, the card says **Partial check**, not **No errors**.
- Narrow Compact card (140 px and up): shows the short name **YAML**, so it is clear what the result is about.
- A damaged or changed file with the last scan is no longer replaced without a line in the log.
- Fixed: Home Assistant logged three "Ignored unload request" warnings when YAML Checker failed to start.
- Narrow screens: long entity names and paths wrap after `.`, `_` and `/`, labels keep whole words, and nothing hangs or touches the edge. Plainer texts, shorter Repairs titles, and the time of a check uses the same time zone as the last scan line.

## 5.4.3 (2026-12-18)

- The card copy notice is back, but only where it helps: administrators with the integration installed see it while this card is loaded from a copy outside the integration (for example the HACS Dashboard download). It links to *Which copy of the card loads* in the README and closes with the × in its corner; closing it is remembered in that browser. Household members, card-only installs and the integration's own copy never show it.
- Checked again on a 390 px phone: the five tabs sit in two even rows (3 + 2), so "Template" / "Szablon" is never alone on the second row (fixed in 5.4.1, now covered by a test).
- The full card shows the last file scan after a browser reload, also with warnings and partial coverage, for example "1 error · 2 warnings · 52 of 54 files · checked 06:40" (fixed in 5.4.1; after a restart it now shows the previous scan until the start-up scan finishes).
- New YAML syntax errors are announced without an automation. When a file scan (at start-up, from the card, the button, the action or the daily scan) finds a syntax error in a file that had none in the previous scan, one Home Assistant notification lists how many files have an error, the first files and lines and where to look (YAML Checker → Files). It disappears by itself when a scan finds no syntax errors. The same errors are not announced again, also after a restart. Turn it off in the integration options (**Notify me about new YAML syntax errors**, on by default).
- Fixed: when some files are correct again and none has a new error, the notification is rewritten quietly with the files that remain ("syntax error in 2 files"), instead of keeping the old list and count; phones get nothing. This also corrects a notification shown before the integration reloads. A notification you closed is not shown again.
- Optionally the same message goes to notify services (for example your phone) chosen in the integration options. A service that no longer exists is skipped with a warning in the log, and one that fails does not stop the others. **Send a test notification** is in the options and as the administrator-only `ha_yaml_checker.send_test_notification` action.
- Every repair now says what went wrong and what to do, in English and Polish. Two new repairs appear only when you have to fix a file: **YAML Checker cannot read configuration.yaml** and **An !include cannot be followed** (an include loop, or a path outside the configuration folder or through a symbolic link, with the file and line of the first one). Each disappears by itself after a scan finds the problem fixed.
- After a restart the sensors show the last scan (time, files checked, errors and warnings) until the start-up scan finishes, instead of "unknown". Only these counts and the time are stored, never file names.

**Fixed**

- Entities with a problem state show "Unavailable" or "Unknown state" ("Niedostępna" / "Nieznany stan" in Polish) instead of the raw `unavailable` / `unknown`.
- On a 12-hour clock the last scan time reads "checked 8:05 AM", not "08:05 AM".
- A disabled Check button no longer brightens on hover.
- A cut-off card name on the button and tile sizes shows in full on hover.
- Checking pasted YAML no longer makes Home Assistant pause. A large paste could hold up everything else for a moment (over a second on a Raspberry Pi) while it was read; this now happens in the background.
- The YAML Checker sensors and button are no longer polled every 30 seconds. They already update the moment a scan finishes, so the extra work is gone.
- Paste: text over 64 KB now says why its syntax was not checked ("the text is over 64 KB, so the HA parser did not check it") and points to the Files tab, instead of only "YAML syntax not verified". Such text is no longer sent to Home Assistant at all. Text with over 20,000 YAML elements gets the same kind of explanation.
- Paste: standard automations and scripts (a list item `- alias:` with its keys two spaces further in) no longer get a false "Inconsistent indentation: mixed 2-space and 4-space" warning on "Line 0". The warning now appears only for a step that really differs (for example 3 spaces next to 2, or a line that matches no level above), with the line where it starts; a tab in the indentation is still an error on its own line.
- Paste: when Home Assistant's parser says the YAML is valid, the card no longer adds its own guesses about the YAML layout (indentation, an unquoted colon, an empty value). Text inside a value that spans several lines (a quoted Jinja template, also with `''` inside, or plain text) is no longer read as YAML structure, and `{% endif` with `%}` on the next line counts as closed. A `{% if %}` or `{% for %}` that is really left open is still reported, also when the YAML is valid, because the YAML parser does not check templates.
- Paste: values such as `icon: mdi:test-tube`, `at: 10:00` or a URL no longer get "value contains ':' without quotes"; only a colon followed by a space (or at the end) is reported.
- Paste: "Missing quotes in argument" now appears only for a bare entity ID such as `is_state(light.kitchen, 'on')`. Variables like `trigger.entity_id`, `repeat.item`, `this.entity_id` or a name from `{% set %}` / `{% for %}` are no longer reported.
- Paste: the same tip on many lines (for example *Consider current template sensor syntax*) is shown once, with its first line and how many times it occurs.
- Paste: the summary uses proper plural forms in lower case ("1 error, 5 warnings", in Polish "1 błąd, 5 ostrzeżeń") instead of "1 Errors" / "1 Błędy". Hints (ℹ️), such as choosing a specific notify action, are counted on their own ("2 hints") and no longer add to the warnings; with hints only the summary is no longer shown as a warning.
- Paste: the exported report counts errors, warnings and hints the way the summary on screen does. Hints (ℹ️) used to be added to the warnings in the report; they now have their own count (`hints`, and `heuristic_hint` in the locations), and a result with hints only is no longer reported as partial.
- On the tile at 360 and 390 px, "checked 06:10" is no longer cut off: a part that does not fit moves out whole, and each part shows its full text on hover.
- Template tester: for a household member (not an administrator) the **Execute template** button is disabled with the hint "Running a template requires an administrator account" ("Wykonanie szablonu wymaga konta administratora"), the same as Config Check. The card no longer sends the request, so Home Assistant no longer logs an `Unauthorized` error and the browser no longer shows a 401. The file scan does not ask for the administrator-only system log for a household member either.
- Files: a file shown as "skipped" (or with an encoding error) now says why on its row, in English and Polish: invalid UTF-8, over the size or complexity limit, not a regular file, unreadable or a symbolic link, scan limit reached. The reason used to be only in the tooltip.
- Paste: when the HA parser did not check the text (for example a household member with the paste option off, or an over-64 KB text), the card says "Nothing was verified" ("Nic nie zweryfikowano") instead of "No heuristic warnings detected" next to "YAML syntax not verified".
- Paste: an unquoted value that starts with `{{` or `{%` (for example `message: {{ states('sun.sun') }}`) now gets a warning: YAML reads it as a mapping, not a template, and Home Assistant rejects it. Quoted values and `>` / `|` blocks are not reported.
- Paste: the !include hint no longer doubles the quotes around the file name (`referenced file "żółć/ąę"`), and a quoted name with a space is read whole.

## 5.4.2 (2026-12-07)

- Nothing to migrate. A Dashboard (card-only) install from HACS keeps working and keeps getting updates; adding the integration is optional and needs no further steps.
- With both installed, the card loads from exactly one of them: the newer copy, and the integration's copy when both have the same version. The integration no longer keeps its own resource next to the Dashboard one, so the card is not loaded twice. It settles this at start-up and again whenever dashboard resources change, so removing, updating or downloading the Dashboard entry again in HACS needs no restart and no repair. A resource is switched in place (same entry), and only at the integration's own path, `/hacsfiles/ha-yaml-checker/ha-yaml-checker.js` or `/local/community/ha-yaml-checker/ha-yaml-checker.js`; copies at other paths are left as they are.
- With YAML-managed resources nothing is edited; the integration adds the card as a frontend module only when the resources list no copy that can load, also after the Dashboard entry is removed while Home Assistant runs.
- Removing or disabling the integration hands the card back to the Dashboard entry if it is still installed, instead of removing the resource.
- The sidebar panel loads the same card module as the dashboards.
- When the REST validator cannot be reached, Config Check runs Home Assistant's `homeassistant.check_config` action again, as the card-only 4.1 releases did, and shows valid or invalid with the reported errors; any other failure stays unknown.
- Removed: the repair *Switch the YAML Checker resource* (an existing one is removed when Home Assistant starts), the card-only and double-load notices in the card, and the README migration steps, replaced by *Nothing to do when you update*.

## 5.4.1 (2026-12-07)

- Moving from the Dashboard (card-only) install to the integration now works with no downtime. When the old HACS resource is still listed, the integration leaves it in place and opens the **Switch the YAML Checker resource** repair: after you submit it, the same resource entry points to the integration's copy, so dashboards never lose the card, and removing the Dashboard entry in HACS afterwards deletes only its own files. The README has the five steps and a HACS-only variant with a short break.
- The repair changes only a resource at `/hacsfiles/ha-yaml-checker/ha-yaml-checker.js` or `/local/community/ha-yaml-checker/ha-yaml-checker.js`; next to the integration's own resource such a duplicate is removed. Copies at other paths and YAML-managed resources are left to you, and the repair says so.
- The integration's own resource gets the current version on every start, and removing the integration removes every resource on its own path.
- The HACS move notice no longer shows to every administrator. Administrators see it only while the migration is not finished: without the integration a card-only notice links to the README steps; with the integration and a second copy of the card still loading, it names that copy and points to Settings → Repairs. Each notice can be closed. Household members never see either.
- The full card shows the last file scan from the integration's sensors ("No errors · 54 files · checked 03:17") before you run a new scan.
- On narrow cards the tabs wrap into even rows instead of leaving "Template" alone on the second row.
- On a phone, or with the sidebar hidden, the sidebar panel shows Home Assistant's toolbar with the menu button and the title, once.
- Update the shared card layout module to 1.0.3: the full card opened from a small card shows its title once, in the window's header.

## 5.4.0 (2026-12-07)

- Add three small card sizes for dashboards: `variant: button`, `tile` and `compact`. They show the YAML syntax errors from the last file scan, with files that could not be checked as separate warnings, how many files were checked and the time of the scan. They fit next to bubble or Mushroom buttons, and a tap opens the full YAML Checker in a dialog. Without `variant` the card looks and behaves exactly as before.
- Errors and warnings are never added together. The colour is red only for a YAML syntax error, amber when a file could not be checked, green only after a complete check, and neutral before the first scan. On very narrow cards the YAML Checker icon in the state colour sits next to the number.
- Household members see the small sizes from the integration's sensors, without any administrator request. Administrators get a **Check now** button that asks for confirmation, runs the read-only file scan through `ha_yaml_checker.scan` and reports whether it worked.
- The visual card editor now covers every option: card size, style, icon, name, tap, hold and double tap actions, visible tabs, first tab, the quick action, the header, help and support link and the earlier Config-check-only mode. Clearing the size returns the card to its previous layout without losing other settings.
- The file scan now checks your whole configuration, not only a fixed list of top-level files. It starts at `configuration.yaml` and follows `!include` and every `!include_dir_*` tag, packages included, the way Home Assistant loads them, with each error at its file and line. It reads only inside the configuration folder, never through symbolic links, and never opens `secrets.yaml`.
- The summary says how much of your configuration was checked: "54 files", or "52 of 54 files" when an include could not be followed (for example a missing file or a path outside the configuration folder). It turns green when everything was checked without errors; a partial check stays neutral. YAML files in the configuration folder that `configuration.yaml` never includes are not loaded by Home Assistant, so they do not count: the Files tab lists them separately for information. **Files scanned** gains `files_not_covered` and `outside_include_graph` attributes.
- The log tally in the Files tab now reads Home Assistant's system log entries instead of downloading the whole log file and counting the words "ERROR" and "WARNING". A request that was never used is gone.
- Add **Scan warnings** and diagnostic **Files scanned** sensors with long-term statistics; **Issues found** keeps its attributes for existing automations, and every entity has its own icon.
- The **Check** button now runs the scan through the `ha_yaml_checker.scan` action as the person who pressed it, so only administrators can use it.
- Download diagnostics for the integration: version, options and scan counts, without file names, paths or YAML content.
- The browser caches the card and picks up a new version right after an update. Loading the script twice no longer adds a second card picker entry, and the entry links to the documentation.

## 5.3.0 (2026-12-05)

- Add file scan status entities and repairs, with explicit incomplete and unreadable results.
- Improve card navigation and status presentation.
- Run Python regressions and integration tests against the minimum supported Home Assistant, current stable and beta.
- Add the `ha_yaml_checker.scan` action for automations (administrators only). It runs the read-only file scan and can return file, error and warning counts with file and line locations — never file contents or secrets.
- Add an "Issues found" sensor and fire a `ha_yaml_checker_scan_completed` event with counts after every scan, from the card, the button, the action or startup.
- Add an optional daily file scan in the integration options (off by default).
- Long titles, labels and file descriptions now wrap between words on narrow phones; badges and status labels no longer break mid-word.
- Changing user, connection or language keeps the focused control, text selection and scroll position in the card.
- Light/dark detection no longer re-reads the theme on every Home Assistant update.
- The card appears only once in the card picker when the script is loaded twice.
- Add high-resolution integration icon and logo.

## 5.1.2 (2026-12-02)

- Notify administrators in Polish or English that YAML Checker will move from Dashboard to Integration in the default HACS catalog. Keep the existing card and resource until the integration and new card are verified; guidance remains visible when both coexist.

## 5.1.1 (2026-10-30)

- Mark a configuration file as skipped (could not read the file) when it was read only in part or changed while it was read. 5.1.0 could report a valid prefix as a passed syntax check.
- Report pasted text with a lone UTF-16 surrogate as invalid Unicode in Polish and English, in both the card and the integration's installed card, instead of an internal error shown as a generic syntax error. The response never contains the pasted YAML.
- Keep the complete card and integration bundles identical.

## 5.1.0 (2026-10-14)

- Export reviewed results from explicitly run checks as JSON, CSV or TXT, with filename, scope, privacy exclusions and exact file preview before Save.
- Keep incomplete checks, skipped files and unsupported observations explicit; export safe file slots and line/column locations without source excerpts, paths, names, entity IDs, tokens or pasted YAML/template contents.
- Freeze one preview and consume one Save intent, invalidate stale account/connection/role/input results, and report download initiation as Unconfirmed when the browser cannot confirm a filesystem save.
- Use the shared native review dialog with keyboard cancellation, focus return and per-export private fields off by default.
- Make controls easier to use in narrow cards, wrap navigation and switch to the same tab choices in a compact selector below 280 px.
- Restore the card shell and same-instance drafts when Home Assistant reconnects the custom element after dashboard editing without assigning fresh data; discarded check results remain discarded and no checks rerun automatically.
- Test the integration in actual Home Assistant minimum 2025.2.0, stable 2026.10.1 and published beta 2026.10.0b7, retaining the real version assertion.

## 5.0.0 (2026-10-07)
- Display readable HA API error messages, escape entity-check errors as text, and skip named pipes without waiting for a writer during file scans.
- Stop parser/file commands while the integration is unloaded and recheck administrator access after pending scans. Remove only the integration-owned YAML-mode module on unload.
- Discard stale responses after user/connection changes or disconnect, preserve the selected tab during background checks, and retain editor focus and selection.
- Refresh open tabs and retained validation messages after ordinary Home Assistant language updates while retaining YAML/template drafts, editor focus and text selection. Clear validation results when the checked YAML draft changes and avoid repeating backend requests.
- Localize Paste/Template/guide diagnostics per card language; retain drafts and syntax examples, and distinguish supported actions/Jinja methods from unknown functions.
- Exclude event names, Jinja variable methods and notification icons from missing-entity results. Preserve literal template dependencies, `states.sensor.entity` references, event entity targets and scene entity-map keys.
- Localize scan navigation, statistics, file descriptions and support controls in Polish and English, and wrap statistics into two columns when the card itself is narrow.
- Keep scene.apply/create entity-map keys and literal entity dependencies in templated actions/services in reference checks without reporting ordinary service names as missing entities.
- Entity validation no longer treats service/action names or automation descriptions as missing entities; targets, templates and direct custom script calls remain checked.
- File scan headings reflect available top-level syntax results while preserving the unknown fallback without a backend.
- Keep the selected tab exposed to screen readers synchronized with the displayed content during navigation.
- Disable native configuration validation for household or unknown roles with a localized administrator explanation; recheck the role before sending a request, including after a session change.
- Correct empty-value hints for nested mappings and block sequences, including indentless sequences. Truly null values still receive a hint.
- Align the standalone frontend version label with the integration package.
- Respect the configured card title, escape it as text, and wrap long titles within narrow Sections cards.

## 4.1.13 (2026-08-28)

- Isolation: persistence is now card-local, removing `window._haToolsPersistence` load-order coupling while retaining existing localStorage keys.
- Isolation: removed the document-wide sibling-card injector, shared global escape helper, and the remaining runtime discovery dependency.
- Isolation: Bento styling is component-local and no longer depends on or mutates `window.HAToolsBentoCSS` loaded by another card.
- UI: the support footer now renders directly inside YAML Checker's own shadow root and survives normal re-renders without a global loader.
- Security: runtime values are converted to text before local HTML escaping.

## 4.1.12 (2026-07-18)

- Fix (UI): the small accent dot before section titles no longer detaches from the title text (it was pushed to the opposite edge by the header's flex space-between); it is now pinned next to the title.

# Changelog — YAML Checker

## [4.1.9] - 2026-07-12

- Chore: version header consistency — the v4.1.8 tag shipped with a stale `v4.1.7` header in `ha-yaml-checker.js`; the header now matches the release version. No functional changes.

## [4.1.8] - 2026-06-27

- Fix: the "Entities" and "Files" tab labels (and the onboarding hint) were hardcoded in Polish ("Encje" / "Pliki"); they now render in English to match the rest of the card's UI.
- Docs: added a real card screenshot to the README.

## [4.1.7] - 2026-06-15

- Theme: dark/light now follows the active Home Assistant theme (luminance of --card-background-color) instead of OS prefers-color-scheme.


## [4.1.6] - 2026-06-15

- Theme: dark/light now follows the active Home Assistant theme (luminance of --card-background-color) instead of OS prefers-color-scheme.


## [4.1.3] - 2026-05-12

### Fixed
- Removed Google Fonts CDN @import (1 occurrence(s)); now uses system font stack with Inter as the preferred locally-installed face.
- Normalized bare `font-family: "Inter", sans-serif` declarations to a complete cross-platform system stack.
- Privacy section in README: claim now matches behaviour (no CDN dependencies).

All notable changes to **YAML Checker** are documented here.

## [4.0.0] - 2026-05-10

### Major
- **Split from `MacSiem/ha-tools` monorepo** into a dedicated standalone HACS plugin.
- Bundled Bento Design System CSS inline — no shared dependency required.
- Inlined `_haToolsEsc` XSS sanitizer.
- Persistence keys migrated to per-tool namespace `ha-yaml-checker-…` (clean break — old data under `ha-tools-…` is **not** migrated automatically).
- Donation/support footer added to the panel.
- Cross-tool discovery banner removed; each tool stands on its own.

### Compatibility

- Home Assistant ≥ 2024.1.0

## Integration development branch (released in 5.0.0, 2026-10-07)

- Add an optional integration with an administrator panel, bounded in-memory YAML parsing and top-level file syntax checks. The server returns only status and error location, skips symlinks and `secrets.yaml`, and does not follow includes.
- Use real Home Assistant WebSocket registry and per-automation configuration commands; report incomplete reads and unsupported script checks instead of green results. Remove incorrect deprecation warnings for valid `automation:` and `script:` configuration keys.
- Keep native HA configuration validation, server syntax, and client heuristic advice as separate outcomes; escape pasted text and template results in the UI.
