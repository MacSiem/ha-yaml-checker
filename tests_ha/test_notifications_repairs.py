"""5.4.3: notifications about new syntax errors, repairs that say what to do,
and the last scan kept across a restart. Synthetic scan results only."""

from __future__ import annotations

import json
import logging
from pathlib import Path

from homeassistant.components import persistent_notification
from homeassistant.core import HomeAssistant
from homeassistant.helpers import issue_registry as ir
from homeassistant.setup import async_setup_component

try:
    from pytest_homeassistant.common import MockConfigEntry, async_mock_service
except ImportError:
    from pytest_homeassistant_custom_component.common import MockConfigEntry, async_mock_service

import pytest

from custom_components.ha_yaml_checker import coordinator as yaml_coordinator
from custom_components.ha_yaml_checker import notifications as yaml_notifications
from custom_components.ha_yaml_checker.const import DOMAIN

TRANSLATIONS = Path(__file__).parents[1] / "custom_components" / DOMAIN / "translations"
ROOT_OK = {"file": "configuration.yaml", "status": "pass"}


def _result(*rows, problems=()):
    return {"schema": "ha-yaml-file-scan-v2", "scope": "include_graph", "files": [ROOT_OK, *rows],
            "include_problems": list(problems), "include_notes": []}


def _fail(file, line=None):
    row = {"file": file, "status": "fail"}
    if line is not None:
        row["line"] = line
    return row


class Scanner:
    """The next scan result, switched by the test."""

    def __init__(self, result):
        self.result = result

    def __call__(self, _path):
        return self.result


async def _setup(hass: HomeAssistant, scanner, options=None) -> MockConfigEntry:
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "lovelace", {})
    entry = MockConfigEntry(domain=DOMAIN, data={}, unique_id=DOMAIN, options=options or {})
    entry.add_to_hass(hass)
    return await _start(hass, entry, scanner)


async def _start(hass, entry, scanner):
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def _scan(hass, entry):
    await entry.runtime_data.coordinator.async_scan()
    await hass.async_block_till_done()


def _shown(hass):
    return persistent_notification._async_get_or_create_notifications(hass).get(yaml_notifications.NOTIFICATION_ID)


@pytest.fixture
def scanner(monkeypatch):
    current = Scanner(_result(_fail("automations.yaml", 12), _fail("scripts.yaml", 4)))
    monkeypatch.setattr(yaml_coordinator, "scan_files", current)
    return current


async def test_new_errors_notify_once_and_disappear_when_fixed(hass, scanner):
    phone = async_mock_service(hass, "notify", "mobile_app_phone")
    entry = await _setup(hass, scanner, {yaml_notifications.CONF_NOTIFY_SERVICES: ["mobile_app_phone"]})
    shown = _shown(hass)
    assert shown is not None, "on out of the box"
    assert shown["title"] == "YAML Checker: syntax error in 2 files"
    assert "automations.yaml, line 12" in shown["message"] and "scripts.yaml, line 4" in shown["message"]
    assert "[YAML Checker](/yaml-checker)" in shown["message"] and "**Files**" in shown["message"]
    assert len(phone) == 1 and phone[0].data["message"] == shown["message"]

    # The same errors again: nothing new, and a notification the person closed stays closed.
    persistent_notification.async_dismiss(hass, yaml_notifications.NOTIFICATION_ID)
    await _scan(hass, entry)
    assert _shown(hass) is None and len(phone) == 1

    # One file fixed: still nothing new.
    scanner.result = _result(_fail("scripts.yaml", 4))
    await _scan(hass, entry)
    assert _shown(hass) is None and len(phone) == 1

    # A file with a new error: one notification again, with the same id.
    scanner.result = _result(_fail("scripts.yaml", 4), _fail("packages/lights.yaml", 7))
    await _scan(hass, entry)
    assert _shown(hass)["title"] == "YAML Checker: syntax error in 2 files"
    assert len(phone) == 2
    assert [key for key in persistent_notification._async_get_or_create_notifications(hass)
            if key.startswith(DOMAIN)] == [yaml_notifications.NOTIFICATION_ID]

    # Errors gone: the notification disappears by itself.
    scanner.result = _result()
    await _scan(hass, entry)
    assert _shown(hass) is None
    assert entry.runtime_data.notifier.notified == []


THREE = (_fail("automations.yaml", 12), _fail("scripts.yaml", 4), _fail("scenes.yaml", 2))


async def test_fewer_files_rewrite_the_notification_quietly(hass, scanner):
    phone = async_mock_service(hass, "notify", "mobile_app_phone")
    scanner.result = _result(*THREE)
    entry = await _setup(hass, scanner, {yaml_notifications.CONF_NOTIFY_SERVICES: ["mobile_app_phone"]})
    assert _shown(hass)["title"] == "YAML Checker: syntax error in 3 files" and len(phone) == 1
    scanner.result = _result(_fail("automations.yaml", 12), _fail("scripts.yaml", 4))
    await _scan(hass, entry)
    shown = _shown(hass)
    assert shown["title"] == "YAML Checker: syntax error in 2 files"
    assert "scenes.yaml" not in shown["message"] and "scripts.yaml, line 4" in shown["message"]
    assert len(phone) == 1, "fewer errors are not sent to phones"
    # The same files again: the notification is not written again.
    created = shown["created_at"]
    await _scan(hass, entry)
    assert _shown(hass)["created_at"] == created and len(phone) == 1


async def test_a_reload_corrects_the_notification_shown_before(hass, scanner):
    phone = async_mock_service(hass, "notify", "mobile_app_phone")
    scanner.result = _result(*THREE)
    entry = await _setup(hass, scanner, {yaml_notifications.CONF_NOTIFY_SERVICES: ["mobile_app_phone"]})
    announced = dict(_shown(hass))
    # The same files after a reload: nothing sent, the notification is unchanged.
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert _shown(hass) == announced and len(phone) == 1
    # Corrected while the integration reloads: the new run corrects the old notification.
    scanner.result = _result(_fail("automations.yaml", 12))
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert _shown(hass)["title"] == "YAML Checker: syntax error in 1 file" and len(phone) == 1
    # Nothing left after a reload: the notification is removed.
    scanner.result = _result()
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert _shown(hass) is None and len(phone) == 1


async def test_fewer_files_in_polish(hass, scanner):
    hass.config.language = "pl"
    entry = await _setup(hass, scanner)
    scanner.result = _result(_fail("scripts.yaml", 4))
    await _scan(hass, entry)
    assert _shown(hass)["title"] == "YAML Checker: błąd składni w 1 pliku"


async def test_restart_does_not_repeat_the_same_errors(hass, scanner, hass_storage):
    phone = async_mock_service(hass, "notify", "mobile_app_phone")
    entry = await _setup(hass, scanner, {yaml_notifications.CONF_NOTIFY_SERVICES: ["mobile_app_phone"]})
    assert len(phone) == 1
    assert hass_storage[yaml_notifications.STORE_KEY]["data"] == {
        "version": 1, "notified": ["automations.yaml", "scripts.yaml"]}
    persistent_notification.async_dismiss(hass, yaml_notifications.NOTIFICATION_ID)
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    await _start(hass, entry, scanner)
    assert _shown(hass) is None and len(phone) == 1


async def test_unreadable_configuration_neither_announces_nor_clears(hass, scanner):
    entry = await _setup(hass, scanner)
    assert _shown(hass) is not None
    scanner.result = {"files": [{"file": "configuration.yaml", "status": "skipped", "reason": "read_error"}]}
    await _scan(hass, entry)
    assert _shown(hass) is not None, "errors are unknown, not gone"
    assert entry.runtime_data.notifier.notified == ["automations.yaml", "scripts.yaml"]


async def test_option_off_shows_nothing_and_on_announces_current_errors(hass, scanner):
    entry = await _setup(hass, scanner, {yaml_notifications.CONF_NOTIFY_ERRORS: False})
    assert _shown(hass) is None
    hass.config_entries.async_update_entry(entry, options={yaml_notifications.CONF_NOTIFY_ERRORS: True})
    await hass.async_block_till_done()
    assert _shown(hass) is not None


async def test_polish_text_and_long_lists(hass, scanner):
    hass.config.language = "pl"
    scanner.result = _result(*[_fail(f"packages/p{index}.yaml", index) for index in range(1, 8)])
    await _setup(hass, scanner)
    shown = _shown(hass)
    assert shown["title"] == "YAML Checker: błąd składni w 7 plikach"
    assert "packages/p1.yaml, wiersz 1" in shown["message"] and "packages/p6.yaml" not in shown["message"]
    assert "i 2 więcej" in shown["message"] and "**Pliki**" in shown["message"]
    title, _ = yaml_notifications.texts([_fail("a.yaml")], "pl")
    assert title == "YAML Checker: błąd składni w 1 pliku"
    _, message = yaml_notifications.texts([_fail("a.yaml")], "en", panel=False)
    assert "- a.yaml\n" in message and "YAML Checker card" in message


async def test_missing_and_failing_notify_services_are_skipped(hass, scanner, caplog):
    async def broken(call):
        raise RuntimeError("phone offline")

    hass.services.async_register("notify", "mobile_app_broken", broken)
    phone = async_mock_service(hass, "notify", "mobile_app_phone")
    caplog.set_level(logging.WARNING)
    await _setup(hass, scanner, {yaml_notifications.CONF_NOTIFY_SERVICES: [
        "mobile_app_gone", "mobile_app_broken", "mobile_app_phone"]})
    assert _shown(hass) is not None and len(phone) == 1
    assert "notify.mobile_app_gone is not available" in caplog.text
    assert "could not send to notify.mobile_app_broken" in caplog.text


async def test_test_notification_action_is_admin_only(hass, scanner, hass_admin_user, hass_read_only_user):
    import voluptuous as vol
    from homeassistant.core import Context
    from homeassistant.exceptions import Unauthorized, UnknownUser

    phone = async_mock_service(hass, "notify", "mobile_app_phone")
    await _setup(hass, scanner, {yaml_notifications.CONF_NOTIFY_SERVICES: ["mobile_app_phone"]})
    sent_before = len(phone)
    with pytest.raises(Unauthorized):
        await hass.services.async_call(DOMAIN, "send_test_notification", {}, blocking=True,
                                       context=Context(user_id=hass_read_only_user.id))
    with pytest.raises(UnknownUser):
        await hass.services.async_call(DOMAIN, "send_test_notification", {}, blocking=True,
                                       context=Context(user_id="no-such-user"))
    with pytest.raises(vol.Invalid):
        await hass.services.async_call(DOMAIN, "send_test_notification", {"extra": 1}, blocking=True,
                                       context=Context(user_id=hass_admin_user.id))
    assert len(phone) == sent_before, "refused calls send nothing"
    # Automations and scripts run without a user.
    automation = await hass.services.async_call(DOMAIN, "send_test_notification", {}, blocking=True,
                                                return_response=True)
    assert automation == {"delivered": ["persistent_notification", "notify.mobile_app_phone"], "skipped": []}
    response = await hass.services.async_call(DOMAIN, "send_test_notification", {}, blocking=True,
                                              context=Context(user_id=hass_admin_user.id), return_response=True)
    assert response == {"delivered": ["persistent_notification", "notify.mobile_app_phone"], "skipped": []}
    test = persistent_notification._async_get_or_create_notifications(hass)[yaml_notifications.TEST_NOTIFICATION_ID]
    assert test["title"] == "YAML Checker: test notification"
    assert phone[-1].data["title"] == "YAML Checker: test notification"


async def test_options_flow_defaults_services_and_test(hass, scanner):
    from homeassistant.data_entry_flow import FlowResultType

    entry = await _setup(hass, scanner)
    flow = await hass.config_entries.options.async_init(entry.entry_id)
    keys = {str(key): key for key in flow["data_schema"].schema}
    assert keys["notify_errors"].default() is True
    assert "notify_services" not in keys, "no notify service, no empty list"
    assert keys["send_test_notification"].default() is False

    phone = async_mock_service(hass, "notify", "mobile_app_phone")
    async_mock_service(hass, "notify", "persistent_notification")
    flow = await hass.config_entries.options.async_init(entry.entry_id)
    keys = {str(key): key for key in flow["data_schema"].schema}
    assert keys["notify_services"].default() == []
    selector = flow["data_schema"].schema[keys["notify_services"]]
    assert selector.config["options"] == ["mobile_app_phone"]
    result = await hass.config_entries.options.async_configure(flow["flow_id"], {
        "show_panel": True, "allow_user_paste_check": False, "daily_scan": False, "notify_errors": True,
        "notify_services": ["mobile_app_phone"], "send_test_notification": True})
    assert result["type"] is FlowResultType.CREATE_ENTRY
    await hass.async_block_till_done()
    assert "send_test_notification" not in entry.options
    assert entry.options["notify_services"] == ["mobile_app_phone"]
    assert any(call.data["title"] == "YAML Checker: test notification" for call in phone)


async def test_repairs_for_unreadable_configuration_and_refused_includes(hass, scanner):
    registry = ir.async_get(hass)
    scanner.result = {"files": [{"file": "configuration.yaml", "status": "skipped", "reason": "unreadable_or_symlink"}]}
    entry = await _setup(hass, scanner)
    issue = registry.async_get_issue(DOMAIN, yaml_coordinator.ISSUE_CONFIG_UNREADABLE)
    assert issue is not None and issue.severity is ir.IssueSeverity.ERROR
    assert registry.async_get_issue(DOMAIN, yaml_coordinator.ISSUE_ID) is None

    scanner.result = _result(problems=[
        {"file": "configuration.yaml", "line": 9, "column": 9, "tag": "!include", "reason": "outside_config"},
        {"file": "packages/a.yaml", "line": 2, "column": 7, "tag": "!include", "reason": "include_loop", "target": "packages/a.yaml"},
        {"file": "configuration.yaml", "line": 3, "column": 9, "tag": "!include", "reason": "missing", "target": "x.yaml"},
    ])
    await _scan(hass, entry)
    assert registry.async_get_issue(DOMAIN, yaml_coordinator.ISSUE_CONFIG_UNREADABLE) is None
    issue = registry.async_get_issue(DOMAIN, yaml_coordinator.ISSUE_INCLUDE_PROBLEM)
    assert issue.translation_placeholders == {"count": "2", "location": "configuration.yaml:9"}

    # A missing include target is a warning in the card, not something the repair asks for.
    scanner.result = _result(problems=[
        {"file": "configuration.yaml", "line": 3, "column": 9, "tag": "!include", "reason": "missing", "target": "x.yaml"}])
    await _scan(hass, entry)
    assert registry.async_get_issue(DOMAIN, yaml_coordinator.ISSUE_INCLUDE_PROBLEM) is None

    # Removing the integration removes every repair it made.
    scanner.result = {"files": [{"file": "configuration.yaml", "status": "skipped", "reason": "missing"}]}
    await _scan(hass, entry)
    assert registry.async_get_issue(DOMAIN, yaml_coordinator.ISSUE_CONFIG_UNREADABLE)
    assert await hass.config_entries.async_remove(entry.entry_id)
    for issue_id in yaml_coordinator.ISSUE_IDS:
        assert registry.async_get_issue(DOMAIN, issue_id) is None


def test_every_repair_explains_the_cause_and_what_to_do():
    for language, todo in (("en", "What to do:"), ("pl", "Co zrobić:")):
        issues = json.loads((TRANSLATIONS / f"{language}.json").read_text(encoding="utf-8"))["issues"]
        assert set(issues) == set(yaml_coordinator.ISSUE_IDS)
        for issue_id, text in issues.items():
            cause, _, action = text["description"].partition("\n\n")
            assert len(cause) > 80 and action.startswith(todo), (language, issue_id)
            assert "disappears by itself" in action or "zniknie sama" in action, (language, issue_id)
        assert "{count}" in issues["include_problem"]["description"] and "{location}" in issues["include_problem"]["description"]


async def test_last_scan_is_kept_across_a_restart(hass, scanner, hass_storage):
    import asyncio

    hass_storage[yaml_coordinator.LAST_SCAN_STORE_KEY] = {"version": 1, "minor_version": 1, "key": yaml_coordinator.LAST_SCAN_STORE_KEY, "data": {
        "version": 1, "last_checked": "2026-12-07T02:17:00+00:00", "problem": True, "errors": 2, "warnings": 1,
        "files_scanned": 54, "include_references": 0, "files_not_covered": 1, "outside_include_graph": 3}}
    release = asyncio.Event()
    hold = Scanner(_result())

    def slow(path):
        # The start-up scan is still running while the restored result is shown.
        asyncio.run_coroutine_threadsafe(release.wait(), hass.loop).result()
        return hold(path)

    yaml_coordinator.scan_files = slow
    try:
        assert await async_setup_component(hass, "http", {})
        assert await async_setup_component(hass, "lovelace", {})
        entry = MockConfigEntry(domain=DOMAIN, data={}, unique_id=DOMAIN)
        entry.add_to_hass(hass)
        assert await hass.config_entries.async_setup(entry.entry_id)
        await asyncio.sleep(0)
        states = {state.entity_id: state for state in hass.states.async_all() if "yaml_checker" in state.entity_id}
        assert states["sensor.yaml_checker_issues_found"].state == "2"
        assert states["sensor.yaml_checker_files_scanned"].state == "54"
        assert states["sensor.yaml_checker_files_scanned"].attributes["files_not_covered"] == 1
        assert states["sensor.yaml_checker_last_checked"].state == "2026-12-07T02:17:00+00:00"
        assert states["binary_sensor.yaml_checker_configuration_problem"].state == "on"
        release.set()
        await hass.async_block_till_done()
        assert hass.states.get("sensor.yaml_checker_issues_found").state == "0"
        saved = hass_storage[yaml_coordinator.LAST_SCAN_STORE_KEY]["data"]
        assert saved["errors"] == 0 and saved["files_scanned"] == 1 and saved["last_checked"] != "2026-12-07T02:17:00+00:00"
        assert set(saved) == {"version", "last_checked", "problem", "errors", "warnings", "files_scanned",
                              "include_references", "files_not_covered", "outside_include_graph"}
    finally:
        release.set()


async def test_remove_dismisses_the_notification_and_forgets_the_stores(hass, scanner, hass_storage):
    from custom_components.ha_yaml_checker.diagnostics import async_get_config_entry_diagnostics

    entry = await _setup(hass, scanner)
    data = await async_get_config_entry_diagnostics(hass, entry)
    assert data["notifications"] == {"enabled": True, "notify_services": 0, "files_announced": 2}
    assert ".yaml" not in repr(data["notifications"])
    assert yaml_notifications.STORE_KEY in hass_storage and yaml_coordinator.LAST_SCAN_STORE_KEY in hass_storage
    assert await hass.config_entries.async_remove(entry.entry_id)
    await hass.async_block_till_done()
    assert _shown(hass) is None
    assert yaml_notifications.STORE_KEY not in hass_storage
    assert yaml_coordinator.LAST_SCAN_STORE_KEY not in hass_storage
