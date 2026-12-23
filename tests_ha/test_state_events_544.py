"""5.4.4: the notification, phones, repairs and stored files through restarts,
reloads, failures and removal (docs/state-event-contract.md, A and B)."""

from __future__ import annotations

import asyncio
from datetime import timedelta
import logging

import pytest

from homeassistant.components import persistent_notification
from homeassistant.config_entries import ConfigEntryDisabler, ConfigEntryState
from homeassistant.core import CoreState
from homeassistant.helpers import issue_registry as ir
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util

try:
    from pytest_homeassistant.common import MockConfigEntry, async_fire_time_changed, async_mock_service
except ImportError:
    from pytest_homeassistant_custom_component.common import (
        MockConfigEntry, async_fire_time_changed, async_mock_service)

import custom_components.ha_yaml_checker as integration
from custom_components.ha_yaml_checker import coordinator as yaml_coordinator
from custom_components.ha_yaml_checker import notifications as nt
from custom_components.ha_yaml_checker.const import DOMAIN
from custom_components.ha_yaml_checker.diagnostics import async_get_config_entry_diagnostics

PHONE = "mobile_app_phone"
WITH_PHONE = {nt.CONF_NOTIFY_SERVICES: [PHONE]}


def _result(*names):
    return {"schema": "ha-yaml-file-scan-v2", "scope": "include_graph", "include_problems": [], "include_notes": [],
            "files": [{"file": "configuration.yaml", "status": "pass"},
                      *({"file": name, "status": "fail", "line": 1} for name in names)]}


class Scanner:
    def __init__(self):
        self.result = _result("automations.yaml", "scripts.yaml")

    def __call__(self, _path):
        return self.result


@pytest.fixture
def scanner(monkeypatch):
    current = Scanner()
    monkeypatch.setattr(yaml_coordinator, "scan_files", current)
    return current


async def _entry(hass, options=None) -> MockConfigEntry:
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "lovelace", {})
    entry = MockConfigEntry(domain=DOMAIN, data={}, unique_id=DOMAIN, options=options or {})
    entry.add_to_hass(hass)
    return entry


async def _start(hass, entry):
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def _setup(hass, options=None):
    return await _start(hass, await _entry(hass, options))


async def _scan(hass, entry):
    await entry.runtime_data.coordinator.async_scan()
    await hass.async_block_till_done()


async def _restart(hass, entry):
    """What a restart leaves: the stored files, but neither hass.data nor notifications."""
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    hass.data.pop(nt.SHOWN, None)
    persistent_notification._async_get_or_create_notifications(hass).clear()
    await _start(hass, entry)


def _shown(hass):
    return persistent_notification._async_get_or_create_notifications(hass).get(nt.NOTIFICATION_ID)


def _close(hass):
    persistent_notification.async_dismiss(hass, nt.NOTIFICATION_ID)


def _issue(hass):
    return ir.async_get(hass).async_get_issue(DOMAIN, yaml_coordinator.ISSUE_ID)


async def test_restart_brings_the_notification_back_without_phones(hass, scanner):
    phone = async_mock_service(hass, "notify", PHONE)
    entry = await _setup(hass, WITH_PHONE)
    before = _shown(hass)["message"]
    await _restart(hass, entry)
    assert _shown(hass)["message"] == before and len(phone) == 1


async def test_closed_by_the_user_stays_closed(hass, scanner, hass_storage):
    phone = async_mock_service(hass, "notify", PHONE)
    entry = await _setup(hass, WITH_PHONE)
    _close(hass)
    await hass.async_block_till_done()
    assert hass_storage[nt.STORE_KEY]["data"]["dismissed"] is True, "stored at once"
    await _scan(hass, entry)
    assert _shown(hass) is None
    await _restart(hass, entry)
    assert _shown(hass) is None
    scanner.result = _result("scripts.yaml")
    await _scan(hass, entry)
    assert _shown(hass) is None and len(phone) == 1
    scanner.result = _result("scripts.yaml", "new.yaml")
    await _scan(hass, entry)
    assert _shown(hass) is not None and len(phone) == 2
    assert "dismissed" not in hass_storage[nt.STORE_KEY]["data"]


async def test_closed_during_a_reload(hass, scanner):
    entry = await _setup(hass)
    assert await hass.config_entries.async_unload(entry.entry_id)
    _close(hass)
    await _start(hass, entry)
    assert _shown(hass) is None


async def test_home_assistant_stopping_is_not_the_user(hass, scanner):
    entry = await _setup(hass)
    state = hass.state
    hass.set_state(CoreState.stopping)
    _close(hass)
    hass.set_state(state)
    await _restart(hass, entry)
    assert _shown(hass) is not None


async def test_language_change_replaces_the_text_quietly(hass, scanner):
    phone = async_mock_service(hass, "notify", PHONE)
    entry = await _setup(hass, WITH_PHONE)
    hass.config.language = "pl"
    await _scan(hass, entry)
    assert _shown(hass)["title"] == "YAML Checker: błąd składni w 2 plikach" and len(phone) == 1


async def test_phone_registered_later_gets_the_message(hass, scanner, caplog):
    other = async_mock_service(hass, "notify", "mobile_app_other")
    entry = await _setup(hass, {nt.CONF_NOTIFY_SERVICES: [PHONE, "mobile_app_other"]})
    assert len(other) == 1
    await _restart(hass, entry)
    phone = async_mock_service(hass, "notify", PHONE)
    await hass.async_block_till_done()
    assert len(phone) == 1 and len(other) == 1
    await _scan(hass, entry)
    assert len(phone) == 1
    assert caplog.text.count(f"notify.{PHONE} is not available") <= 2, "once per run"


async def test_solved_before_the_phone_is_back(hass, scanner):
    entry = await _setup(hass, WITH_PHONE)
    scanner.result = _result()
    await _scan(hass, entry)
    phone = async_mock_service(hass, "notify", PHONE)
    await hass.async_block_till_done()
    assert phone == []


async def test_phone_removed_from_options_is_not_tried_again(hass, scanner):
    entry = await _setup(hass, WITH_PHONE)
    hass.config_entries.async_update_entry(entry, options={})
    await hass.async_block_till_done()
    phone = async_mock_service(hass, "notify", PHONE)
    await _scan(hass, entry)
    assert phone == []


async def test_failing_phone_is_tried_again(hass, scanner):
    calls = []

    async def phone(call):
        calls.append(call)
        if len(calls) < 3:
            raise RuntimeError("offline")

    hass.services.async_register("notify", PHONE, phone)
    entry = await _setup(hass, WITH_PHONE)
    notifier, now = entry.runtime_data.notifier, dt_util.utcnow()
    assert len(calls) == 1
    await _scan(hass, entry)
    assert len(calls) == 1, "a scan before the time does not send"
    passed = 0
    for wait, expected in ((300, 2), (900, 3), (3600, 3)):
        passed += wait + 5
        notifier._clock = lambda: now.timestamp() + passed
        async_fire_time_changed(hass, now + timedelta(seconds=passed))
        await hass.async_block_till_done()
        assert len(calls) == expected
    assert notifier._pending == {}


async def test_hanging_phone_has_a_limit(hass, scanner, monkeypatch):
    monkeypatch.setattr(nt, "SEND_TIMEOUT", 0.01)
    other = async_mock_service(hass, "notify", "mobile_app_z")

    async def phone(_call):
        await asyncio.Event().wait()

    hass.services.async_register("notify", PHONE, phone)
    entry = await _setup(hass, {nt.CONF_NOTIFY_SERVICES: [PHONE, "mobile_app_z"]})
    async with asyncio.timeout(5):
        while not other:
            await asyncio.sleep(0.01)
        await hass.async_block_till_done()
    assert list(entry.runtime_data.notifier._pending) == [PHONE]


async def test_unload_while_a_phone_hangs(hass, scanner, hass_storage):
    started, release = asyncio.Event(), asyncio.Event()

    async def phone(_call):
        started.set()
        await release.wait()

    hass.services.async_register("notify", PHONE, phone)
    entry = await _entry(hass, WITH_PHONE)
    assert await hass.config_entries.async_setup(entry.entry_id)
    async with asyncio.timeout(5):
        await started.wait()
        assert await hass.config_entries.async_remove(entry.entry_id)
    release.set()
    await hass.async_block_till_done()
    assert _shown(hass) is None and nt.STORE_KEY not in hass_storage


async def test_a_late_report_after_removal_shows_and_stores_nothing(hass, scanner, hass_storage):
    entry = await _setup(hass)
    notifier = entry.runtime_data.notifier
    assert await hass.config_entries.async_remove(entry.entry_id)
    assert await notifier.async_evaluate(_result("late.yaml")) is False
    await hass.async_block_till_done()
    assert _shown(hass) is None and nt.STORE_KEY not in hass_storage


async def test_a_late_save_after_removal_does_not_bring_the_file_back(hass, scanner, hass_storage):
    entry = await _setup(hass)
    coordinator = entry.runtime_data.coordinator
    writing, release, real = asyncio.Event(), asyncio.Event(), coordinator._store.async_save

    async def slow(data):
        writing.set()
        await release.wait()
        await real(data)

    coordinator._store.async_save = slow
    scan = hass.async_create_task(coordinator.async_scan())
    await writing.wait()
    removal = hass.async_create_task(hass.config_entries.async_remove(entry.entry_id))
    for _ in range(20):
        await asyncio.sleep(0)
    release.set()
    await asyncio.gather(scan, removal)
    await hass.async_block_till_done()
    assert yaml_coordinator.LAST_SCAN_STORE_KEY not in hass_storage


async def test_disabling_takes_everything_down(hass, scanner):
    phone = async_mock_service(hass, "notify", PHONE)
    entry = await _setup(hass, WITH_PHONE)
    assert _shown(hass) and _issue(hass)
    await hass.config_entries.async_set_disabled_by(entry.entry_id, ConfigEntryDisabler.USER)
    await hass.async_block_till_done()
    assert _shown(hass) is None and _issue(hass) is None
    await hass.config_entries.async_set_disabled_by(entry.entry_id, None)
    await hass.async_block_till_done()
    assert _shown(hass) and _issue(hass) and len(phone) == 1


async def test_disabling_an_entry_that_failed_to_load(hass, scanner, monkeypatch):
    entry = await _setup(hass)

    async def broken(*_args):
        raise RuntimeError("card")

    monkeypatch.setattr(integration.frontend, "async_register", broken)
    await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.SETUP_ERROR
    assert _shown(hass) and _issue(hass), "the errors are still there"
    await hass.config_entries.async_set_disabled_by(entry.entry_id, ConfigEntryDisabler.USER)
    await hass.async_block_till_done()
    assert _shown(hass) is None and _issue(hass) is None


async def test_failed_start_releases_listeners_and_the_next_one_works(hass, scanner, monkeypatch):
    entry, real, notifiers = await _entry(hass, WITH_PHONE), integration.frontend.async_register, []

    async def broken(*_args):
        notifiers.append(entry.runtime_data.notifier)
        assert notifiers[0]._unsubscribe
        raise RuntimeError("card")

    monkeypatch.setattr(integration.frontend, "async_register", broken)
    assert not await hass.config_entries.async_setup(entry.entry_id)
    assert notifiers[0]._unsubscribe == [] and notifiers[0]._active is False
    monkeypatch.setattr(integration.frontend, "async_register", real)
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED and _shown(hass)


async def test_failed_save_does_not_stop_the_messages(hass, scanner, monkeypatch, caplog):
    entry, real = await _entry(hass, WITH_PHONE), integration.Store.async_save

    async def full(self, data):
        if self.key.startswith(DOMAIN):
            raise OSError(28, "No space left on device")
        await real(self, data)

    monkeypatch.setattr(integration.Store, "async_save", full)
    phone = async_mock_service(hass, "notify", PHONE)
    caplog.set_level(logging.WARNING)
    await _start(hass, entry)
    assert _shown(hass) and len(phone) == 1
    assert entry.runtime_data.coordinator.errors == 2
    assert "memory could not be stored" in caplog.text and "last scan could not be stored" in caplog.text


@pytest.mark.parametrize("stored", [
    {"version": 2, "minor_version": 1, "data": {"version": 2, "files": {}}},
    {"version": 1, "minor_version": 1, "data": {"version": 1, "notified": "x", "pending": 7}},
    {"version": 1, "minor_version": 1, "data": ["not", "a", "dict"]},
])
async def test_damaged_or_newer_memory_starts_empty(hass, scanner, hass_storage, stored):
    for key in (nt.STORE_KEY, yaml_coordinator.LAST_SCAN_STORE_KEY):
        hass_storage[key] = {**stored, "key": key}
    entry = await _setup(hass)
    assert _shown(hass)
    assert hass_storage[nt.STORE_KEY]["data"] == {"version": 1, "notified": ["automations.yaml", "scripts.yaml"]}
    assert entry.runtime_data.coordinator.errors == 2


async def test_memory_of_5_4_3_shows_a_lasting_error_without_phones(hass, scanner, hass_storage):
    hass_storage[nt.STORE_KEY] = {"version": 1, "minor_version": 1, "key": nt.STORE_KEY, "data": {
        "version": 1, "notified": ["automations.yaml", "scripts.yaml"]}}
    phone = async_mock_service(hass, "notify", PHONE)
    await _setup(hass, WITH_PHONE)
    assert _shown(hass) and phone == []


async def test_diagnostics_of_an_entry_that_never_loaded(hass):
    entry = await _entry(hass)
    data = await async_get_config_entry_diagnostics(hass, entry)
    assert data["last_scan"]["checked"] is False and data["notifications"]["files_announced"] == 0
    assert data["frontend"] == {"card_registration": None, "panel_registered": False}
