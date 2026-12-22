"""5.4.4: nothing a household member can read names a file or a line, commands
and actions exist without a loaded entry, and a failed setup cleans up."""

from __future__ import annotations

import json

import pytest

from homeassistant.components import frontend, persistent_notification
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import Context, HomeAssistant
from homeassistant.exceptions import ServiceValidationError, Unauthorized
from homeassistant.helpers import entity_platform, issue_registry as ir
from homeassistant.setup import async_setup_component

try:
    from pytest_homeassistant.common import MockConfigEntry, async_mock_service
except ImportError:
    from pytest_homeassistant_custom_component.common import MockConfigEntry, async_mock_service

import custom_components.ha_yaml_checker as integration
from custom_components.ha_yaml_checker import coordinator as yaml_coordinator
from custom_components.ha_yaml_checker import notifications as yaml_notifications
from custom_components.ha_yaml_checker.const import DOMAIN, EVENT_SCAN_COMPLETED, PANEL_URL_PATH

CANARY = "bedroomsafe"
RESULT = {"schema": "ha-yaml-file-scan-v2", "scope": "include_graph", "include_notes": [],
          "files": [{"file": "configuration.yaml", "status": "pass"},
                    {"file": f"packages/{CANARY}.yaml", "status": "fail", "line": 4711, "column": 3}],
          "include_problems": [{"file": f"{CANARY}/main.yaml", "line": 4712, "column": 9, "tag": "!include",
                                "reason": "outside_config"}]}


async def _base(hass: HomeAssistant, options=None) -> MockConfigEntry:
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "lovelace", {})
    entry = MockConfigEntry(domain=DOMAIN, data={}, unique_id=DOMAIN, options=options or {})
    entry.add_to_hass(hass)
    return entry


async def _start(hass, entry) -> bool:
    result = await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return result


@pytest.mark.parametrize("language", ["en", "pl"])
async def test_household_surfaces_carry_no_file_or_line(hass, monkeypatch, language):
    hass.config.language = language
    monkeypatch.setattr(yaml_coordinator, "scan_files", lambda _path: RESULT)
    phone = async_mock_service(hass, "notify", "mobile_app_phone")
    events = []
    hass.bus.async_listen(EVENT_SCAN_COMPLETED, lambda event: events.append(dict(event.data)))
    entry = await _base(hass, {yaml_notifications.CONF_NOTIFY_SERVICES: ["mobile_app_phone"]})
    assert await _start(hass, entry)

    shown = persistent_notification._async_get_or_create_notifications(hass)[yaml_notifications.NOTIFICATION_ID]
    issues = [dict(issue.translation_placeholders or {}) for (domain, _), issue in ir.async_get(hass).issues.items()
              if domain == DOMAIN]
    states = [(state.state, dict(state.attributes)) for state in hass.states.async_all()]
    assert events and len(phone) == 1 and {"count": "1"} in issues
    seen = repr([shown["title"], shown["message"], dict(phone[0].data), issues, states, events])
    for private in (CANARY, "4711", "4712", "packages/"):
        assert private not in seen
    assert "**Files**" in shown["message"] or "**Pliki**" in shown["message"]
    assert ("Administrators" if language == "en" else "Administrator") in shown["message"]


def test_repair_texts_use_only_the_count():
    from pathlib import Path

    folder = Path(__file__).parents[1] / "custom_components" / DOMAIN / "translations"
    for language in ("en", "pl"):
        text = json.loads((folder / f"{language}.json").read_text(encoding="utf-8"))["issues"]
        assert "{location}" not in repr(text)


async def _ws(client, number, command, **data):
    await client.send_json({"id": number, "type": f"{DOMAIN}/{command}", **data})
    return await client.receive_json()


async def test_commands_and_actions_exist_without_an_entry(
    hass, hass_ws_client, hass_read_only_access_token, hass_read_only_user
):
    assert await async_setup_component(hass, DOMAIN, {})
    admin = await hass_ws_client(hass)
    member = await hass_ws_client(hass, hass_read_only_access_token)
    for number, (command, data) in enumerate((("check_syntax", {"yaml": "a: 1"}), ("scan_files", {})), 1):
        error = (await _ws(admin, number, command, **data))["error"]
        assert error["code"] == "not_loaded"
        assert error["translation_key"] == "not_loaded" and error["translation_domain"] == DOMAIN
        # Permissions first: a member learns nothing about the integration's state.
        assert (await _ws(member, number, command, **data))["error"]["code"] == "unauthorized"
    for action in ("scan", "send_test_notification"):
        with pytest.raises(ServiceValidationError) as raised:
            await hass.services.async_call(DOMAIN, action, {}, blocking=True)
        assert raised.value.translation_key == "not_loaded"
        with pytest.raises(Unauthorized):
            await hass.services.async_call(DOMAIN, action, {}, blocking=True,
                                           context=Context(user_id=hass_read_only_user.id))


async def test_allowed_member_paste_on_an_unloaded_entry_gets_not_loaded(
    hass, hass_ws_client, hass_read_only_access_token
):
    entry = await _base(hass, {"allow_user_paste_check": True})
    assert await _start(hass, entry)
    member = await hass_ws_client(hass, hass_read_only_access_token)
    assert await hass.config_entries.async_unload(entry.entry_id)
    assert (await _ws(member, 1, "check_syntax", yaml="a: 1"))["error"]["code"] == "not_loaded"
    assert (await _ws(member, 2, "scan_files"))["error"]["code"] == "unauthorized"


def _urls(hass):
    return [item["url"] for item in hass.data["lovelace"].resources.async_items()]


def _platforms(hass):
    return [platform for platform in entity_platform.async_get_platforms(hass, DOMAIN) if platform.entities]


def _assert_clean(hass, entry):
    assert entry.state is ConfigEntryState.SETUP_ERROR
    assert PANEL_URL_PATH not in hass.data.get(frontend.DATA_PANELS, {})
    assert not _platforms(hass)
    assert not entry.update_listeners


async def _retry(hass, entry):
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED
    assert PANEL_URL_PATH in hass.data[frontend.DATA_PANELS]
    assert len(_urls(hass)) == 1 and _platforms(hass)


async def test_platform_failure_cleans_up(hass, monkeypatch):
    entry = await _base(hass)
    forward = hass.config_entries.async_forward_entry_setups

    async def broken(*args):
        await forward(*args)
        raise RuntimeError("synthetic platform failure")

    with monkeypatch.context() as patch:
        patch.setattr(hass.config_entries, "async_forward_entry_setups", broken)
        assert not await _start(hass, entry)
    _assert_clean(hass, entry)
    assert _urls(hass) == []
    await _retry(hass, entry)


async def test_timer_failure_cleans_up_and_keeps_what_was_there(hass, monkeypatch, hass_storage):
    entry = await _base(hass, {"daily_scan": True})
    resources = hass.data["lovelace"].resources
    await resources.async_load()
    resources.loaded = True
    await resources.async_create_item({"res_type": "module", "url": "/local/mine.js"})
    await resources.async_create_item({"res_type": "module", "url": "/hacsfiles/ha-yaml-checker/ha-yaml-checker.js"})
    stored = {"version": 1, "notified": ["a.yaml"]}
    hass_storage[yaml_notifications.STORE_KEY] = {
        "version": 1, "minor_version": 1, "key": yaml_notifications.STORE_KEY, "data": dict(stored)}
    ids = [item["id"] for item in resources.async_items()]

    def broken(*_args, **_kwargs):
        raise RuntimeError("synthetic timer failure")

    with monkeypatch.context() as patch:
        patch.setattr(integration, "async_track_time_change", broken)
        assert not await _start(hass, entry)
    _assert_clean(hass, entry)
    assert [item["id"] for item in resources.async_items()] == ids
    assert hass_storage[yaml_notifications.STORE_KEY]["data"] == stored


async def test_panel_failure_removes_the_resource_this_attempt_added(hass, monkeypatch):
    from custom_components.ha_yaml_checker import frontend as yaml_frontend

    entry = await _base(hass)

    async def broken(*_args, **_kwargs):
        raise RuntimeError("synthetic panel failure")

    with monkeypatch.context() as patch:
        patch.setattr(yaml_frontend.panel_custom, "async_register_panel", broken)
        assert not await _start(hass, entry)
    _assert_clean(hass, entry)
    assert _urls(hass) == []
    await _retry(hass, entry)
