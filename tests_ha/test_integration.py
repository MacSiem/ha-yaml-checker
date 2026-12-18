"""YAML Checker integration inside Home Assistant Core."""

from __future__ import annotations

import asyncio
import threading

import pytest

from homeassistant.components import frontend
from homeassistant.core import HomeAssistant
from homeassistant.components.lovelace import const as lovelace_const
from homeassistant.setup import async_setup_component

# YAML-managed resources: `resource_mode` since 2025.x, `mode` before.
YAML_MODE_KEY = "resource_mode" if hasattr(lovelace_const, "CONF_RESOURCE_MODE") else "mode"
try:
    from pytest_homeassistant.common import MockConfigEntry
except ImportError:
    from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.ha_yaml_checker import frontend as yaml_frontend
from custom_components.ha_yaml_checker import websocket_api as yaml_ws
from custom_components.ha_yaml_checker.const import DOMAIN, PANEL_URL_PATH


async def _setup(hass: HomeAssistant) -> MockConfigEntry:
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "lovelace", {})
    entry = MockConfigEntry(domain=DOMAIN, data={}, unique_id=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def test_setup_registers_card_resource_and_admin_panel(hass: HomeAssistant) -> None:
    await _setup(hass)
    urls = [item["url"] for item in hass.data["lovelace"].resources.async_items()]
    assert urls == [await yaml_frontend.versioned_card_url(hass)]
    panel = hass.data[frontend.DATA_PANELS][PANEL_URL_PATH]
    assert panel.require_admin is True


async def test_card_url_changes_with_bundled_bytes(hass: HomeAssistant, tmp_path, monkeypatch) -> None:
    www = tmp_path / "www"
    www.mkdir()
    card = www / yaml_frontend.CARD_FILENAME
    monkeypatch.setattr(yaml_frontend, "__file__", str(tmp_path / "frontend.py"))
    card.write_bytes(b"first candidate")
    first = await yaml_frontend.versioned_card_url(hass)
    card.write_bytes(b"second candidate")
    second = await yaml_frontend.versioned_card_url(hass)
    assert first != second


async def test_existing_hacs_card_resource_is_not_duplicated(hass: HomeAssistant) -> None:
    assert await async_setup_component(hass, "lovelace", {})
    resources = hass.data["lovelace"].resources
    await resources.async_load()
    await resources.async_create_item({"res_type": "module", "url": "/hacsfiles/ha-yaml-checker/ha-yaml-checker.js"})
    await _setup(hass)
    assert len(list(resources.async_items())) == 1


async def test_syntax_is_admin_only(hass: HomeAssistant, hass_ws_client, hass_read_only_access_token) -> None:
    await _setup(hass)
    client = await hass_ws_client(hass, hass_read_only_access_token)
    await client.send_json({"id": 1, "type": f"{DOMAIN}/check_syntax", "yaml": "x: yes\n"})
    response = await client.receive_json()
    assert response["success"] is False
    assert response["error"]["code"] == "unauthorized"


async def test_syntax_returns_only_status_and_location(hass: HomeAssistant, hass_ws_client) -> None:
    await _setup(hass)
    client = await hass_ws_client(hass)
    await client.send_json({"id": 1, "type": f"{DOMAIN}/check_syntax", "yaml": "password: PRIVATE-CANARY\nx: [unterminated\n"})
    response = await client.receive_json()
    assert response["success"] is True
    result = response["result"]
    assert result["schema"] == "ha-yaml-syntax-v1"
    assert result["status"] == "invalid"
    assert "PRIVATE-CANARY" not in repr(result)


async def test_file_scan_is_admin_only(hass: HomeAssistant, hass_ws_client, hass_read_only_access_token) -> None:
    await _setup(hass)
    client = await hass_ws_client(hass, hass_read_only_access_token)
    await client.send_json({"id": 1, "type": f"{DOMAIN}/scan_files"})
    response = await client.receive_json()
    assert response["success"] is False
    assert response["error"]["code"] == "unauthorized"


@pytest.mark.parametrize("command", ["check_syntax", "scan_files"])
async def test_commands_reject_unloaded_integration(hass, hass_ws_client, command):
    entry = await _setup(hass)
    client = await hass_ws_client(hass)
    assert await hass.config_entries.async_unload(entry.entry_id)
    request = {"id": 1, "type": f"{DOMAIN}/{command}"}
    if command == "check_syntax":
        request["yaml"] = "name: Synthetic QA\n"
    await client.send_json(request)
    response = await client.receive_json()
    assert response["success"] is False
    assert response["error"]["code"] == "unavailable"


@pytest.mark.parametrize("boundary", ["unload", "admin_loss"])
async def test_pending_file_scan_respects_authority_boundary(
    hass, hass_ws_client, hass_admin_user, monkeypatch, boundary
):
    entry = await _setup(hass)
    started, resume = asyncio.Event(), threading.Event()
    loop = asyncio.get_running_loop()

    def delayed_scan(_path):
        loop.call_soon_threadsafe(started.set)
        assert resume.wait(15)
        return {"schema": "ha-yaml-file-scan-v1", "files": [{"file": "Synthetic pending result"}]}

    monkeypatch.setattr(yaml_ws, "scan_files", delayed_scan)
    client = await hass_ws_client(hass)
    original_groups = hass_admin_user.groups
    try:
        await client.send_json({"id": 1, "type": f"{DOMAIN}/scan_files"})
        await asyncio.wait_for(started.wait(), 10)
        if boundary == "unload":
            assert await hass.config_entries.async_unload(entry.entry_id)
        else:
            hass_admin_user.groups = []
            hass_admin_user.invalidate_cache()
        resume.set()
        response = await client.receive_json()
        assert response["success"] is False
        assert response["error"]["code"] == ("unavailable" if boundary == "unload" else "unauthorized")
        assert "Synthetic pending result" not in repr(response)
    finally:
        resume.set()
        hass_admin_user.groups = original_groups
        hass_admin_user.invalidate_cache()


async def test_yaml_module_unload_preserves_foreign_module_and_reload(hass):
    assert await async_setup_component(hass, "lovelace", {"lovelace": {YAML_MODE_KEY: "yaml", "resources": []}})
    entry = await _setup(hass)
    owned = await yaml_frontend.versioned_card_url(hass)
    frontend.add_extra_js_url(hass, "/local/synthetic-foreign-module.js")

    def ours():
        return [url for url in hass.data[frontend.DATA_EXTRA_MODULE_URL].urls if url.startswith(owned)]

    assert len(ours()) == 1
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert ours() == []
    assert "/local/synthetic-foreign-module.js" in hass.data[frontend.DATA_EXTRA_MODULE_URL].urls
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert len(ours()) == 1


async def test_scan_entities_and_repairs_follow_real_results(hass, monkeypatch):
    from custom_components.ha_yaml_checker import coordinator as yaml_coordinator
    from homeassistant.helpers import issue_registry as ir

    monkeypatch.setattr(yaml_coordinator, "scan_files", lambda _: {"files": [
        {"file": "configuration.yaml", "status": "fail"}]})
    entry = await _setup(hass)
    manager = entry.runtime_data.coordinator
    assert manager.problem is True
    assert manager.last_checked is not None
    assert ir.async_get(hass).async_get_issue(DOMAIN, yaml_coordinator.ISSUE_ID)
    assert any(state.state == "on" for state in hass.states.async_all("binary_sensor") if state.entity_id.startswith("binary_sensor.yaml_checker"))
    await manager.async_scan(lambda _: {"files": [{"file": "configuration.yaml", "status": "skipped", "reason": "read_error"}]})
    assert manager.problem is None
    assert ir.async_get(hass).async_get_issue(DOMAIN, yaml_coordinator.ISSUE_ID)
    await manager.async_scan(lambda _: {"files": [{"file": "configuration.yaml", "status": "pass"}]})
    assert manager.problem is False
    assert not ir.async_get(hass).async_get_issue(DOMAIN, yaml_coordinator.ISSUE_ID)


async def test_scan_state_stays_unknown_before_first_attempt(hass):
    from custom_components.ha_yaml_checker.coordinator import ScanCoordinator
    manager = ScanCoordinator(hass)
    assert manager.problem is None
    assert manager.last_checked is None


async def test_paste_policy_only_grants_pasted_text_and_revokes(hass, hass_ws_client, hass_read_only_access_token):
    from custom_components.ha_yaml_checker.const import CONF_ALLOW_USER_PASTE_CHECK
    entry = await _setup(hass)
    client = await hass_ws_client(hass, hass_read_only_access_token)
    await client.send_json({"id": 1, "type": f"{DOMAIN}/check_syntax", "yaml": "x: yes"})
    assert (await client.receive_json())["error"]["code"] == "unauthorized"
    hass.config_entries.async_update_entry(entry, options={CONF_ALLOW_USER_PASTE_CHECK: True})
    await hass.async_block_till_done()
    await client.send_json({"id": 2, "type": f"{DOMAIN}/check_syntax", "yaml": "x: yes"})
    assert (await client.receive_json())["result"]["status"] == "valid"
    await client.send_json({"id": 3, "type": f"{DOMAIN}/scan_files"})
    assert (await client.receive_json())["error"]["code"] == "unauthorized"
    hass.config_entries.async_update_entry(entry, options={CONF_ALLOW_USER_PASTE_CHECK: False})
    await hass.async_block_till_done()
    await client.send_json({"id": 4, "type": f"{DOMAIN}/check_syntax", "yaml": "x: yes"})
    assert (await client.receive_json())["error"]["code"] == "unauthorized"


async def test_button_context_and_automation(hass, hass_admin_user, hass_read_only_user, monkeypatch):
    from homeassistant.core import Context
    from homeassistant.exceptions import HomeAssistantError
    from custom_components.ha_yaml_checker.button import CheckButton
    from custom_components.ha_yaml_checker import coordinator as yaml_coordinator
    monkeypatch.setattr(yaml_coordinator, "scan_files", lambda _: {"files": [{"file": "configuration.yaml", "status": "pass"}]})
    entry = await _setup(hass)
    button = CheckButton(entry)
    button.hass = hass
    button._context = Context(user_id=hass_read_only_user.id)
    with pytest.raises(HomeAssistantError):
        await button.async_press()
    button._context = Context(user_id=hass_admin_user.id)
    await button.async_press()
    button._context = Context()
    await button.async_press()


async def test_remove_clears_repair_and_reload_starts_fresh(hass, monkeypatch):
    from custom_components.ha_yaml_checker import coordinator as yaml_coordinator
    from homeassistant.helpers import issue_registry as ir
    monkeypatch.setattr(yaml_coordinator, "scan_files", lambda _: {"files": [{"file": "configuration.yaml", "status": "fail"}]})
    entry = await _setup(hass)
    old = entry.runtime_data.coordinator
    assert old.problem is True
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert old.active is False
    monkeypatch.setattr(yaml_coordinator, "scan_files", lambda _: {"files": [{"file": "configuration.yaml", "status": "skipped", "reason": "read_error"}]})
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.runtime_data.coordinator.problem is None
    assert ir.async_get(hass).async_get_issue(DOMAIN, yaml_coordinator.ISSUE_ID)
    assert await hass.config_entries.async_remove(entry.entry_id)
    assert not ir.async_get(hass).async_get_issue(DOMAIN, yaml_coordinator.ISSUE_ID)



def _scan_with_issues(_path):
    return {"schema": "ha-yaml-file-scan-v1", "scope": "top_level_syntax_only", "files": [
        {"file": "configuration.yaml", "status": "pass"},
        {"file": "automations.yaml", "status": "fail", "line": 12, "column": 3},
        {"file": "scripts.yaml", "status": "fail", "line": 4, "column": 1},
        {"file": "scenes.yaml", "status": "skipped", "reason": "too_large"},
        {"file": "groups.yaml", "status": "skipped", "reason": "missing"},
        {"file": "secrets.yaml", "status": "skipped", "reason": "secret_file"},
    ]}


async def test_scan_service_returns_bounded_summary_and_updates_entities(hass, monkeypatch):
    from homeassistant.helpers import entity_registry as er
    from custom_components.ha_yaml_checker import coordinator as yaml_coordinator
    from custom_components.ha_yaml_checker.const import EVENT_SCAN_COMPLETED

    monkeypatch.setattr(yaml_coordinator, "scan_files", lambda _: {"files": [{"file": "configuration.yaml", "status": "pass"}]})
    entry = await _setup(hass)
    registry = er.async_get(hass)
    issues_id = registry.async_get_entity_id("sensor", DOMAIN, f"{entry.entry_id}_issues_found")
    last_id = registry.async_get_entity_id("sensor", DOMAIN, f"{entry.entry_id}_last_checked")
    assert issues_id and last_id
    assert hass.states.get(issues_id).state == "0"
    entity = registry.async_get(issues_id)
    assert entity.translation_key == "issues_found" and entity.device_id

    events = []
    hass.bus.async_listen(EVENT_SCAN_COMPLETED, lambda event: events.append(event.data))
    monkeypatch.setattr(yaml_coordinator, "scan_files", _scan_with_issues)
    response = await hass.services.async_call(DOMAIN, "scan", {"max_issues": 2}, blocking=True, return_response=True)
    await hass.async_block_till_done()
    assert response["files_scanned"] == 3
    assert response["errors"] == 2
    assert response["warnings"] == 1
    assert response["truncated"] is True
    assert response["issues"] == [
        {"file": "automations.yaml", "line": 12, "column": 3, "severity": "error", "message": "YAML syntax error"},
        {"file": "scripts.yaml", "line": 4, "column": 1, "severity": "error", "message": "YAML syntax error"},
    ]
    full = await hass.services.async_call(DOMAIN, "scan", {}, blocking=True, return_response=True)
    assert full["truncated"] is False and full["issues"][-1]["reason"] == "too_large"
    assert not any(issue["file"] in ("groups.yaml", "secrets.yaml") for issue in full["issues"])
    assert "/" not in repr(full)
    state = hass.states.get(issues_id)
    assert state.state == "2"
    assert state.attributes["warnings"] == 1 and state.attributes["files_scanned"] == 3
    assert hass.states.get(last_id).state not in ("unknown", "unavailable")
    assert events and events[-1] == {"files_scanned": 3, "errors": 2, "warnings": 1, "files_not_covered": None}


async def test_scan_service_is_admin_only_and_requires_loaded_entry(hass, hass_admin_user, hass_read_only_user, monkeypatch):
    from homeassistant.core import Context
    from homeassistant.exceptions import ServiceValidationError, Unauthorized
    from custom_components.ha_yaml_checker import coordinator as yaml_coordinator

    monkeypatch.setattr(yaml_coordinator, "scan_files", lambda _: {"files": [{"file": "configuration.yaml", "status": "pass"}]})
    entry = await _setup(hass)
    with pytest.raises(Unauthorized):
        await hass.services.async_call(DOMAIN, "scan", {}, blocking=True, return_response=True,
                                       context=Context(user_id=hass_read_only_user.id))
    response = await hass.services.async_call(DOMAIN, "scan", {}, blocking=True, return_response=True,
                                              context=Context(user_id=hass_admin_user.id))
    assert response["errors"] == 0
    # Fire-and-forget from automations returns no response but still scans.
    assert await hass.services.async_call(DOMAIN, "scan", {}, blocking=True) is None
    assert await hass.config_entries.async_unload(entry.entry_id)
    with pytest.raises(ServiceValidationError):
        await hass.services.async_call(DOMAIN, "scan", {}, blocking=True, return_response=True)


async def test_websocket_scan_updates_issue_sensor_and_fires_counts_only_event(hass, hass_ws_client, monkeypatch):
    from homeassistant.helpers import entity_registry as er
    from custom_components.ha_yaml_checker import coordinator as yaml_coordinator
    from custom_components.ha_yaml_checker.const import EVENT_SCAN_COMPLETED

    monkeypatch.setattr(yaml_coordinator, "scan_files", lambda _: {"files": [{"file": "configuration.yaml", "status": "pass"}]})
    entry = await _setup(hass)
    events = []
    hass.bus.async_listen(EVENT_SCAN_COMPLETED, lambda event: events.append(event.data))
    monkeypatch.setattr(yaml_ws, "scan_files", _scan_with_issues)
    client = await hass_ws_client(hass)
    await client.send_json({"id": 1, "type": f"{DOMAIN}/scan_files"})
    assert (await client.receive_json())["success"] is True
    await hass.async_block_till_done()
    issues_id = er.async_get(hass).async_get_entity_id("sensor", DOMAIN, f"{entry.entry_id}_issues_found")
    assert hass.states.get(issues_id).state == "2"
    assert events == [{"files_scanned": 3, "errors": 2, "warnings": 1, "files_not_covered": None}]


async def test_daily_scan_option_is_off_by_default_and_runs_when_enabled(hass, monkeypatch):
    from datetime import timedelta
    from homeassistant.util import dt as dt_util
    from custom_components.ha_yaml_checker import coordinator as yaml_coordinator
    from custom_components.ha_yaml_checker.const import CONF_DAILY_SCAN
    try:
        from pytest_homeassistant.common import async_fire_time_changed
    except ImportError:
        from pytest_homeassistant_custom_component.common import async_fire_time_changed

    calls = []
    monkeypatch.setattr(yaml_coordinator, "scan_files", lambda _: calls.append(1) or {"files": [{"file": "configuration.yaml", "status": "pass"}]})
    entry = await _setup(hass)
    assert CONF_DAILY_SCAN not in entry.options
    start = len(calls)
    target = dt_util.now().replace(hour=3, minute=17, second=0, microsecond=0) + timedelta(days=1)
    async_fire_time_changed(hass, target)
    await hass.async_block_till_done(wait_background_tasks=True)
    assert len(calls) == start
    hass.config_entries.async_update_entry(entry, options={CONF_DAILY_SCAN: True})
    await hass.async_block_till_done()
    start = len(calls)
    async_fire_time_changed(hass, target + timedelta(days=1))
    # Time-change callbacks run as background tasks; wait for them too.
    await hass.async_block_till_done(wait_background_tasks=True)
    assert len(calls) == start + 1


def _scan_with_includes(_path):
    result = _scan_with_issues(_path)
    result["files"][0]["includes"] = 4
    result["not_covered"] = {"include_references": 4}
    return result


async def test_entities_names_categories_icons_and_counts(hass, monkeypatch):
    from homeassistant.const import EntityCategory
    from homeassistant.helpers import entity_registry as er
    from custom_components.ha_yaml_checker import coordinator as yaml_coordinator

    monkeypatch.setattr(yaml_coordinator, "scan_files", _scan_with_includes)
    entry = await _setup(hass)
    registry = er.async_get(hass)
    expected = {
        ("binary_sensor", "configuration_problem"): None,
        ("sensor", "last_checked"): None,
        ("sensor", "issues_found"): None,
        ("sensor", "warnings"): None,
        ("sensor", "files_scanned"): EntityCategory.DIAGNOSTIC,
        ("button", "check"): None,
    }
    ids = {}
    for (domain, key), category in expected.items():
        entity_id = registry.async_get_entity_id(domain, DOMAIN, f"{entry.entry_id}_{key}")
        assert entity_id, key
        item = registry.async_get(entity_id)
        assert item.translation_key == key and item.has_entity_name and item.entity_category == category
        ids[key] = entity_id
    assert hass.states.get(ids["issues_found"]).state == "2"
    assert hass.states.get(ids["warnings"]).state == "1"
    assert hass.states.get(ids["warnings"]).attributes["state_class"] == "measurement"
    files = hass.states.get(ids["files_scanned"])
    assert files.state == "3" and files.attributes["state_class"] == "measurement"
    assert files.attributes["includes_not_checked"] == 4
    assert files.attributes["files_not_covered"] is None and files.attributes["outside_include_graph"] is None
    assert hass.states.get(ids["configuration_problem"]).state == "on"
    # Counts only: no file names, paths or lines in any attribute.
    for entity_id in ids.values():
        assert ".yaml" not in repr(dict(hass.states.get(entity_id).attributes))


async def test_scan_response_reports_what_is_not_covered(hass, monkeypatch):
    from custom_components.ha_yaml_checker import coordinator as yaml_coordinator

    monkeypatch.setattr(yaml_coordinator, "scan_files", _scan_with_includes)
    await _setup(hass)
    response = await hass.services.async_call(DOMAIN, "scan", {}, blocking=True, return_response=True)
    # A 5.3-shaped result keeps its scope; its coverage is unknown, not complete.
    assert response["scope"] == "top_level_syntax_only"
    assert response["not_covered"] == {"include_references": 4, "files": None, "outside_include_graph": None}
    assert response["files_not_covered"] is None
    monkeypatch.setattr(yaml_coordinator, "scan_files", _scan_with_issues)
    response = await hass.services.async_call(DOMAIN, "scan", {}, blocking=True, return_response=True)
    assert response["not_covered"] == {"include_references": None, "files": None, "outside_include_graph": None}


async def test_button_press_forwards_to_scan_action_with_presser_context(hass, hass_admin_user, monkeypatch):
    from homeassistant.core import Context
    from homeassistant.exceptions import Unauthorized
    from homeassistant.helpers import entity_registry as er
    from custom_components.ha_yaml_checker import coordinator as yaml_coordinator

    monkeypatch.setattr(yaml_coordinator, "scan_files", lambda _: {"files": [{"file": "configuration.yaml", "status": "pass"}]})
    entry = await _setup(hass)
    button = er.async_get(hass).async_get_entity_id("button", DOMAIN, f"{entry.entry_id}_check")
    # A household member may press buttons; the scan action itself refuses non-administrators.
    member = await hass.auth.async_create_user("Member", group_ids=["system-users"])
    registry_class = type(hass.services)
    original = registry_class.async_call
    calls = []

    async def spy(self, domain, service, service_data=None, blocking=False, context=None, *args, **kwargs):
        calls.append((domain, service, context.user_id if context else None))
        return await original(self, domain, service, service_data, blocking, context, *args, **kwargs)

    monkeypatch.setattr(registry_class, "async_call", spy)
    before = entry.runtime_data.coordinator.last_checked
    with pytest.raises(Unauthorized):
        await hass.services.async_call("button", "press", {"entity_id": button}, blocking=True,
                                       context=Context(user_id=member.id))
    assert (DOMAIN, "scan", member.id) in calls
    assert entry.runtime_data.coordinator.last_checked == before
    await hass.services.async_call("button", "press", {"entity_id": button}, blocking=True,
                                   context=Context(user_id=hass_admin_user.id))
    assert calls[-1] == (DOMAIN, "scan", hass_admin_user.id)
    assert entry.runtime_data.coordinator.last_checked != before


async def test_diagnostics_hold_counts_and_codes_only(hass, monkeypatch):
    from custom_components.ha_yaml_checker import coordinator as yaml_coordinator
    from custom_components.ha_yaml_checker.const import VERSION
    from custom_components.ha_yaml_checker.diagnostics import async_get_config_entry_diagnostics

    monkeypatch.setattr(yaml_coordinator, "scan_files", _scan_with_includes)
    entry = await _setup(hass)
    data = await async_get_config_entry_diagnostics(hass, entry)
    assert data["version"] == VERSION
    assert data["options"] == {"show_panel": True, "allow_user_paste_check": False, "daily_scan": False}
    scan = data["last_scan"]
    assert (scan["errors"], scan["warnings"], scan["files_scanned"], scan["include_references_not_checked"]) == (2, 1, 3, 4)
    assert scan["statuses"] == {"pass": 1, "fail": 2, "skipped": 3}
    assert scan["skip_reasons"] == {"too_large": 1, "missing": 1, "secret_file": 1}
    text = repr(data)
    assert ".yaml" not in text and "/" not in text and "line" not in text


async def test_bundled_card_is_served_with_cache_headers(hass, monkeypatch):
    assert await async_setup_component(hass, "http", {})
    seen = []
    original = hass.http.async_register_static_paths

    async def capture(configs):
        seen.extend(configs)
        return await original(configs)

    monkeypatch.setattr(hass.http, "async_register_static_paths", capture)
    await _setup(hass)
    ours = [config for config in seen if config.url_path == "/ha_yaml_checker"]
    assert ours and ours[0].cache_headers is True
    # The resource URL changes with the bundle bytes, so caching never serves a stale card.
    assert "&h=" in (await yaml_frontend.versioned_card_url(hass))


def _write(root, name, text):
    path = root / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def _config_tree(root, outside):
    """A synthetic configuration with packages, nested includes and every problem kind."""
    _write(outside, "private.yaml", "token: PRIVATE-CANARY\n")
    _write(root, "configuration.yaml",
           "homeassistant:\n  packages: !include_dir_named packages\n"
           "api_key: !secret api_key\n"
           "automation: !include automations.yaml\n"
           "script: !include scripts.yaml\n"
           "sensor: !include missing.yaml\n"
           "escape: !include ../outside/private.yaml\n"
           "linked: !include linked.yaml\n")
    _write(root, "secrets.yaml", "api_key: PRIVATE-CANARY\n")
    _write(root, "packages/heating.yaml", "climate: []\n")
    _write(root, "packages/rooms/kitchen.yaml", "light: !include ../../lights/kitchen.yaml\n")
    _write(root, "lights/kitchen.yaml", "- platform: group\n  entities: [broken\n")
    _write(root, "automations.yaml", "- id: one\n")
    _write(root, "scripts.yaml", "loop: !include configuration.yaml\n")
    _write(root, "unused.yaml", "a: 1\n")
    (root / "linked.yaml").symlink_to(outside / "private.yaml")


async def test_scan_follows_the_include_graph_of_a_real_config_tree(hass, tmp_path, monkeypatch):
    import threading
    from homeassistant.helpers import entity_registry as er
    from custom_components.ha_yaml_checker import coordinator as yaml_coordinator
    from custom_components.ha_yaml_checker import syntax as yaml_syntax

    root, outside = tmp_path / "config", tmp_path / "outside"
    _config_tree(root, outside)
    hass.config.config_dir = str(root)
    threads = []
    real_scan = yaml_syntax.scan_files

    def recording_scan(path):
        threads.append(threading.current_thread() is threading.main_thread())
        return real_scan(path)

    monkeypatch.setattr(yaml_coordinator, "scan_files", recording_scan)
    entry = await _setup(hass)
    response = await hass.services.async_call(DOMAIN, "scan", {"max_issues": 50}, blocking=True, return_response=True)
    await hass.async_block_till_done()
    # File I/O never runs on the event loop thread.
    assert threads and not any(threads)
    assert response["scope"] == "include_graph"
    # configuration, two packages, the nested light file, automations and scripts.
    assert response["files_scanned"] == 6
    assert response["errors"] == 1
    # missing.yaml, the ../ escape, the escaping link and the include loop.
    assert response["warnings"] == 4
    # missing.yaml, the ../ escape and the escaping link; unused.yaml is outside
    # the graph, which HA never loads, so it is information only.
    assert response["files_not_covered"] == 3
    assert response["not_covered"] == {"include_references": 4, "files": 3, "outside_include_graph": 1}
    issues = {(issue["file"], issue["line"], issue.get("reason")) for issue in response["issues"]}
    assert issues == {
        ("lights/kitchen.yaml", 3, None),
        ("configuration.yaml", 6, "missing"),
        ("configuration.yaml", 7, "outside_config"),
        ("configuration.yaml", 8, "outside_config"),
        ("scripts.yaml", 1, "include_loop"),
    }
    assert "PRIVATE-CANARY" not in repr(response) and str(tmp_path) not in repr(response)
    registry = er.async_get(hass)
    ids = {key: registry.async_get_entity_id(domain, DOMAIN, f"{entry.entry_id}_{key}") for domain, key in (
        ("sensor", "files_scanned"), ("sensor", "issues_found"), ("sensor", "warnings"), ("binary_sensor", "configuration_problem"))}
    files = hass.states.get(ids["files_scanned"])
    assert files.state == "6"
    assert files.attributes["files_not_covered"] == 3 and files.attributes["outside_include_graph"] == 1
    assert files.attributes["includes_not_checked"] == 4
    assert hass.states.get(ids["issues_found"]).state == "1"
    assert hass.states.get(ids["warnings"]).state == "4"
    assert hass.states.get(ids["configuration_problem"]).state == "on"


async def test_complete_clean_include_graph_reports_full_coverage(hass, tmp_path):
    from homeassistant.helpers import entity_registry as er
    from custom_components.ha_yaml_checker.diagnostics import async_get_config_entry_diagnostics

    root = tmp_path / "config"
    _write(root, "configuration.yaml", "homeassistant:\n  packages: !include_dir_named packages\nautomation: !include automations.yaml\n")
    _write(root, "packages/a.yaml", "input_boolean: {}\n")
    _write(root, "automations.yaml", "[]\n")
    _write(root, "secrets.yaml", "x: PRIVATE-CANARY\n")
    _write(root, "addon-config.yaml", "a: [not loaded by HA\n")
    hass.config.config_dir = str(root)
    entry = await _setup(hass)
    await hass.async_block_till_done()
    registry = er.async_get(hass)
    files = hass.states.get(registry.async_get_entity_id("sensor", DOMAIN, f"{entry.entry_id}_files_scanned"))
    assert files.state == "3" and files.attributes["files_not_covered"] == 0
    problem = registry.async_get_entity_id("binary_sensor", DOMAIN, f"{entry.entry_id}_configuration_problem")
    assert hass.states.get(problem).state == "off"
    scan = (await async_get_config_entry_diagnostics(hass, entry))["last_scan"]
    # A root YAML file HA never loads does not make the coverage partial.
    assert files.attributes["outside_include_graph"] == 1
    assert (scan["scope"], scan["files_scanned"], scan["files_not_covered"], scan["outside_include_graph"]) == ("include_graph", 3, 0, 1)
    assert scan["include_problem_reasons"] == {}
    assert ".yaml" not in repr(scan) and "/" not in repr(scan)


async def test_pasted_yaml_is_parsed_off_the_event_loop(hass, hass_ws_client, monkeypatch):
    """check_syntax is CPU work (up to 64 KB / 20,000 events): never on the loop."""
    await _setup(hass)
    loop_thread = threading.get_ident()
    calls = []
    real = yaml_ws.check_syntax

    def recording_check(source):
        calls.append(threading.get_ident())
        return real(source)

    monkeypatch.setattr(yaml_ws, "check_syntax", recording_check)
    executor_jobs = []
    original_executor = hass.async_add_executor_job

    def recording_executor(target, *args):
        executor_jobs.append(target)
        return original_executor(target, *args)

    monkeypatch.setattr(hass, "async_add_executor_job", recording_executor)
    client = await hass_ws_client(hass)
    await client.send_json({"id": 1, "type": f"{DOMAIN}/check_syntax", "yaml": "x: [unterminated\n"})
    response = await client.receive_json()
    assert response["success"] is True and response["result"]["status"] == "invalid"
    assert executor_jobs.count(recording_check) == 1
    assert len(calls) == 1 and calls[0] != loop_thread


async def test_every_entity_is_pushed_not_polled(hass, monkeypatch):
    """Entities update from the scan dispatcher; Home Assistant must not poll them."""
    from homeassistant.helpers import entity_platform
    from custom_components.ha_yaml_checker import binary_sensor, button, coordinator as yaml_coordinator, sensor
    from custom_components.ha_yaml_checker.entity import YAMLCheckerEntity

    classes = {cls for module in (sensor, binary_sensor, button) for cls in vars(module).values()
               if isinstance(cls, type) and issubclass(cls, YAMLCheckerEntity) and cls is not YAMLCheckerEntity}
    assert len(classes) == 6
    for cls in classes:
        assert object.__new__(cls).should_poll is False, cls.__name__

    monkeypatch.setattr(yaml_coordinator, "scan_files", _scan_with_includes)
    await _setup(hass)
    entities = [entity for platform in entity_platform.async_get_platforms(hass, DOMAIN)
                for entity in platform.entities.values()]
    assert len(entities) == 6
    assert all(entity.should_poll is False for entity in entities)


async def test_pasted_yaml_over_64_kb_reports_too_large(hass, hass_ws_client):
    """The card explains the limit from this reason code; 65,536 bytes are still parsed."""
    await _setup(hass)
    client = await hass_ws_client(hass)
    at_limit = "a: " + "x" * (65536 - 3)
    await client.send_json({"id": 1, "type": f"{DOMAIN}/check_syntax", "yaml": at_limit})
    assert (await client.receive_json())["result"]["status"] == "valid"
    await client.send_json({"id": 2, "type": f"{DOMAIN}/check_syntax", "yaml": at_limit + "x"})
    result = (await client.receive_json())["result"]
    assert result == {"schema": "ha-yaml-syntax-v1", "status": "unsupported", "reason": "too_large"}
