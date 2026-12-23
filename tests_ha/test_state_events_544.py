"""5.4.4: the notification, phones, repairs and stored files through restarts,
reloads, failures and removal (docs/state-event-contract.md, A and B)."""

from __future__ import annotations

import asyncio
from datetime import timedelta
import json
import logging
import random

import pytest

from homeassistant.components import persistent_notification
from homeassistant.config_entries import ConfigEntryDisabler, ConfigEntryState
from homeassistant.core import CoreState
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.storage import get_internal_store_manager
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
    for key in (nt.SHOWN, nt.SHARED, yaml_coordinator.REPAIR_FILES):
        hass.data.pop(key, None)
    persistent_notification._async_get_or_create_notifications(hass).clear()
    ir.async_delete_issue(hass, DOMAIN, yaml_coordinator.ISSUE_ID)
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
    assert hass_storage[nt.STORE_KEY]["data"]["dismissed"] == ["automations.yaml", "scripts.yaml"], "stored at once"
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
    scanner.result = _result("scripts.yaml")
    await _scan(hass, entry)
    assert _shown(hass) is None and len(phone) == 2, "the new error is corrected, the rest was closed"
    scanner.result = _result()
    await _scan(hass, entry)
    scanner.result = _result("scripts.yaml")
    await _scan(hass, entry)
    assert _shown(hass) and len(phone) == 3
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


async def _pass_time(hass, entry, *waits):
    """Let the retry timers of the loaded notifier run out, one wait after another."""
    notifier = entry.runtime_data.notifier
    now = notifier._clock()
    for wait in waits:
        now += wait + 5
        notifier._clock = lambda: now
        async_fire_time_changed(hass, dt_util.utc_from_timestamp(now) + timedelta(seconds=1))
        await hass.async_block_till_done()


def _broken_phone(hass, works_after=1000):
    calls = []

    async def phone(call):
        calls.append(call)
        if len(calls) <= works_after:
            raise RuntimeError("delivered, then an error")

    hass.services.async_register("notify", PHONE, phone)
    return calls


async def test_failing_phone_is_tried_again(hass, scanner):
    calls = _broken_phone(hass, works_after=2)
    entry = await _setup(hass, WITH_PHONE)
    assert len(calls) == 1
    await _scan(hass, entry)
    assert len(calls) == 1, "a scan before the time does not send"
    await _pass_time(hass, entry, 300)
    assert len(calls) == 2
    await _pass_time(hass, entry, 900, 3600, 3600)
    assert len(calls) == 3 and entry.runtime_data.notifier._pending == {}


async def test_failing_phone_is_left_alone_after_four_tries(hass, scanner):
    calls = _broken_phone(hass)
    entry = await _setup(hass, WITH_PHONE)
    for wait, expected in ((300, 2), (900, 3), (3600, 4)):
        await _pass_time(hass, entry, wait)
        assert len(calls) == expected
    await _pass_time(hass, entry, *[3600] * 30)
    await _scan(hass, entry)
    await _restart(hass, entry)
    await _pass_time(hass, entry, *[3600] * 5)
    assert len(calls) == 4, "neither time, a scan nor a restart starts it again"
    scanner.result = _result("automations.yaml", "scripts.yaml", "new.yaml")
    await _scan(hass, entry)
    assert len(calls) == 5, "a new error does"


@pytest.mark.parametrize("tries", [1, 4])
async def test_phone_that_went_away_gets_the_message_as_soon_as_it_is_back(hass, scanner, tries):
    calls = _broken_phone(hass)
    entry = await _setup(hass, WITH_PHONE)
    await _pass_time(hass, entry, *[3600] * (tries - 1))
    assert len(calls) == tries
    hass.services.async_remove("notify", PHONE)
    await hass.async_block_till_done()
    phone = async_mock_service(hass, "notify", PHONE)
    await hass.async_block_till_done()
    assert len(phone) == 1 and entry.runtime_data.notifier._pending == {}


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


class SlowPhone:
    """Takes a message only when released."""

    def __init__(self, hass, name=PHONE, error=None):
        self.started, self.release, self.got, self.error = asyncio.Event(), asyncio.Event(), [], error
        hass.services.async_register("notify", name, self.take)

    async def take(self, call):
        self.started.set()
        await self.release.wait()
        self.got.append(call)
        if self.error:
            raise self.error


async def _wait(event):
    async with asyncio.timeout(5):
        await event.wait()


async def _settle(hass, task_done):
    async with asyncio.timeout(5):
        while not task_done():
            await asyncio.sleep(0.01)
    await hass.async_block_till_done()


async def test_unload_while_a_phone_hangs(hass, scanner, hass_storage):
    phone = SlowPhone(hass)
    entry = await _entry(hass, WITH_PHONE)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await _wait(phone.started)
    async with asyncio.timeout(5):
        assert await hass.config_entries.async_remove(entry.entry_id)
    phone.release.set()
    await _settle(hass, lambda: phone.got)
    assert _shown(hass) is None and nt.STORE_KEY not in hass_storage


@pytest.mark.parametrize("released", ["while unloaded", "after the reload"])
@pytest.mark.parametrize("error", [None, RuntimeError("offline")])
async def test_reload_while_a_message_is_on_its_way_does_not_send_it_again(hass, scanner, released, error):
    phone = SlowPhone(hass, error=error)
    entry = await _entry(hass, WITH_PHONE)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await _wait(phone.started)
    async with asyncio.timeout(5):
        assert await hass.config_entries.async_unload(entry.entry_id)
    if released == "while unloaded":
        phone.release.set()
        await _settle(hass, lambda: phone.got)
    await _start(hass, entry)
    await _scan(hass, entry)
    phone.release.set()
    await _settle(hass, lambda: phone.got and not hass.data[nt.SHARED].sending)
    await _scan(hass, entry)
    assert len(phone.got) == 1
    # A failure counts as the first try of the reloaded integration.
    waiting = entry.runtime_data.notifier._pending
    assert waiting == {} if error is None else waiting[PHONE]["failures"] == 1


async def test_restart_while_a_message_is_on_its_way_never_loses_it(hass, scanner):
    phone = SlowPhone(hass)
    entry = await _entry(hass, WITH_PHONE)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await _wait(phone.started)
    phone.started.clear()
    await _restart(hass, entry)
    await _wait(phone.started)
    phone.release.set()
    await _settle(hass, lambda: len(phone.got) == 2)
    assert entry.runtime_data.notifier._pending == {}


async def test_new_error_while_a_message_is_on_its_way_is_sent_after_it(hass, scanner):
    phone = SlowPhone(hass)
    entry = await _entry(hass, WITH_PHONE)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await _wait(phone.started)
    scanner.result = _result("automations.yaml", "scripts.yaml", "new.yaml")
    await _scan(hass, entry)
    phone.release.set()
    await _settle(hass, lambda: len(phone.got) == 2 and not hass.data[nt.SHARED].sending)
    assert [call.data["title"].split()[-2] for call in phone.got] == ["2", "3"]


async def test_silent_phones_hold_up_neither_each_other_nor_the_correction(hass, scanner):
    phones = [SlowPhone(hass, name) for name in ("p0", "p1", "p2")]
    entry = await _entry(hass, {nt.CONF_NOTIFY_SERVICES: ["p0", "p1", "p2"]})
    assert await hass.config_entries.async_setup(entry.entry_id)
    for phone in phones:
        await _wait(phone.started)
    assert _shown(hass)
    scanner.result = _result()
    await _scan(hass, entry)
    assert _shown(hass) is None and not any(phone.got for phone in phones)
    for phone in phones:
        phone.release.set()
    await _settle(hass, lambda: not hass.data[nt.SHARED].sending)
    assert [len(phone.got) for phone in phones] == [1, 1, 1]


async def test_the_test_message_is_sent_to_all_phones_at_once(hass):
    phones = [SlowPhone(hass, name) for name in ("p0", "p1")]
    test = hass.async_create_task(nt.async_send_test(hass, {"notify_services": ["p0", "p1", "gone"]}))
    for phone in phones:
        await _wait(phone.started)
        phone.release.set()
    assert await test == {"delivered": ["persistent_notification", "notify.p0", "notify.p1"], "skipped": ["notify.gone"]}


async def test_options_dialog_does_not_wait_for_the_test_message(hass, scanner):
    phone = SlowPhone(hass)
    entry = await _setup(hass)
    flow = await hass.config_entries.options.async_init(entry.entry_id)
    async with asyncio.timeout(5):
        done = await hass.config_entries.options.async_configure(flow["flow_id"], {
            nt.CONF_NOTIFY_ERRORS: False, nt.CONF_NOTIFY_SERVICES: [PHONE], nt.CONF_SEND_TEST: True})
    assert done["type"] == "create_entry"
    await _wait(phone.started)
    assert phone.got == []
    phone.release.set()
    await _settle(hass, lambda: phone.got)


async def test_phone_added_while_errors_last_waits_for_the_next_error(hass, scanner):
    entry = await _setup(hass)
    phone = async_mock_service(hass, "notify", PHONE)
    hass.config_entries.async_update_entry(entry, options=WITH_PHONE)
    await hass.async_block_till_done()
    assert phone == []
    scanner.result = _result("automations.yaml", "scripts.yaml", "new.yaml")
    await _scan(hass, entry)
    assert len(phone) == 1


UNREAD = {"file": "automations.yaml", "status": "skipped", "reason": "read_error"}
LINKED = {"file": "configuration.yaml", "line": 1, "column": 1, "tag": "!include", "reason": "unreadable_or_symlink",
          "target": "automations.yaml"}
MISSING = {"file": "configuration.yaml", "line": 3, "column": 1, "tag": "!include", "reason": "missing", "target": "x.yaml"}


def _unchecked(how):
    result = _result()
    if how == "skipped":
        result["files"].append(UNREAD)
    elif how == "unreadable include":
        result["include_problems"].append(LINKED)
    elif how == "root broken":
        result["files"] = [{"file": "configuration.yaml", "status": "fail", "line": 1},
                           {"file": "automations.yaml", "status": "skipped", "reason": "outside_include_graph"}]
    elif how == "root unreadable":
        result["files"] = [{"file": "configuration.yaml", "status": "skipped", "reason": "read_error"}]
    return result


@pytest.mark.parametrize("how", ["skipped", "unreadable include", "root unreadable"])
@pytest.mark.parametrize("closed", [True, False])
async def test_a_file_that_cannot_be_checked_is_not_corrected(hass, scanner, how, closed):
    phone = async_mock_service(hass, "notify", PHONE)
    scanner.result = broken = _result("automations.yaml")
    entry = await _setup(hass, WITH_PHONE)
    if closed:
        _close(hass)
        await hass.async_block_till_done()
    for result in (_unchecked(how), _unchecked(how), broken):
        scanner.result = result
        await _scan(hass, entry)
        assert (_shown(hass) is None) is closed and _issue(hass) and len(phone) == 1
    scanner.result = _unchecked(how)
    await _restart(hass, entry)
    assert (_shown(hass) is None) is closed and len(phone) == 1
    assert _issue(hass), "the repair comes back together with the notification"
    scanner.result = _result()
    await _scan(hass, entry)
    assert _shown(hass) is None and _issue(hass) is None
    scanner.result = broken
    await _scan(hass, entry)
    assert _shown(hass) and len(phone) == 2, "after a correction it is a new error"


@pytest.mark.parametrize("closed", [True, False])
async def test_files_behind_a_broken_configuration_are_not_corrected(hass, scanner, closed):
    phone = async_mock_service(hass, "notify", PHONE)
    scanner.result = broken = _result("automations.yaml")
    entry = await _setup(hass, WITH_PHONE)
    if closed:
        _close(hass)
        await hass.async_block_till_done()
    scanner.result = _unchecked("root broken")
    await _scan(hass, entry)
    await _restart(hass, entry)
    assert "2 files" in _shown(hass)["title"] and len(phone) == 2, "configuration.yaml is the new error"
    scanner.result = broken
    await _scan(hass, entry)
    assert (_shown(hass) is None) is closed and len(phone) == 2


@pytest.mark.parametrize("gone", [True, False])
async def test_a_lasting_warning_does_not_keep_the_repair(hass, scanner, gone):
    scanner.result = _result("automations.yaml")
    scanner.result["files"].append({"file": "big.yaml", "status": "skipped", "reason": "too_large"})
    entry = await _setup(hass)
    assert _issue(hass)
    scanner.result = _result()
    if not gone:
        scanner.result["files"].append({"file": "automations.yaml", "status": "pass"})
    scanner.result["files"].append({"file": "big.yaml", "status": "skipped", "reason": "too_large"})
    scanner.result["include_problems"].append(MISSING)
    await _scan(hass, entry)
    assert _issue(hass) is None and _shown(hass) is None


async def test_the_repair_is_kept_over_a_reload_until_the_file_can_be_read(hass, scanner):
    scanner.result = _result("automations.yaml")
    entry = await _setup(hass)
    scanner.result = _unchecked("skipped")
    await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert _issue(hass)
    scanner.result = _result()
    await _scan(hass, entry)
    assert _issue(hass) is None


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


async def _logged_only(self, *_args):
    """What Home Assistant's Store does with a write error: a line in the log, and no exception."""
    self._data = None


async def test_a_write_error_that_home_assistant_only_logs_is_not_a_save(hass, scanner, monkeypatch, caplog):
    entry = await _entry(hass, WITH_PHONE)
    monkeypatch.setattr(integration.ConfirmedStore, "_async_handle_write_data", _logged_only)
    phone = async_mock_service(hass, "notify", PHONE)
    caplog.set_level(logging.WARNING)
    await _start(hass, entry)
    assert _shown(hass) and len(phone) == 1
    assert entry.runtime_data.notifier._saved is None, "not taken for stored"
    assert "memory could not be stored" in caplog.text and "last scan could not be stored" in caplog.text


async def test_a_file_put_back_while_home_assistant_runs_is_read(hass, tmp_path):
    folder = tmp_path / ".storage"
    folder.mkdir()
    hass.config.config_dir = str(tmp_path)
    plain, ours = (kind(hass, 1, nt.STORE_KEY) for kind in (integration.Store, integration.ConfirmedStore))
    await get_internal_store_manager(hass).async_initialize()
    assert await ours.async_load() is None
    data = {"version": 1, "notified": ["a.yaml"], "dismissed": ["a.yaml"]}
    path = folder / nt.STORE_KEY
    path.write_text(json.dumps({"version": 1, "minor_version": 1, "key": nt.STORE_KEY, "data": data}))
    assert await plain.async_load() is None, "Home Assistant knows the folder as it was at its start"
    assert await ours.async_load() == data
    path.write_text("{ damaged")
    with pytest.raises(ValueError):
        await ours.async_load()
    path.write_text(json.dumps({"version": 2, "key": nt.STORE_KEY, "data": data}))
    with pytest.raises(ValueError):
        await ours.async_load()


async def test_a_file_put_back_while_loaded_is_not_replaced_silently(hass, scanner, hass_storage, caplog):
    entry = await _setup(hass)
    caplog.set_level(logging.WARNING)
    scanner.result = _result("automations.yaml")
    await _scan(hass, entry)
    assert "changed outside" not in caplog.text, "our own saves say nothing"
    hass_storage[nt.STORE_KEY]["data"] = {"version": 1, "notified": ["old.yaml"]}
    await _scan(hass, entry)
    assert hass_storage[nt.STORE_KEY]["data"]["notified"] == ["old.yaml"], "nothing new to store"
    scanner.result = _result("automations.yaml", "scenes.yaml")
    await _scan(hass, entry)
    assert "changed outside YAML Checker" in caplog.text
    assert hass_storage[nt.STORE_KEY]["data"]["notified"] == ["automations.yaml", "scenes.yaml"]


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


class Config:
    """A real configuration folder: configuration.yaml → p.yaml → a.yaml, b.yaml, w.yaml and the folder d → d/c.yaml.

    Each file is ok, broken, gone (with its include), missing (include kept) or not readable.
    """

    CHAIN = {"p.yaml": [], "a.yaml": ["p.yaml"], "b.yaml": [], "w.yaml": [], "d/c.yaml": ["d"]}
    STATES = ("ok", "broken", "gone", "missing", "link", "big", "bytes")
    UNREADABLE = ("link", "big", "bytes")

    def __init__(self, root):
        self.root = root
        self.state = {"configuration.yaml": "ok", "d": "ok", **dict.fromkeys(self.CHAIN, "ok")}

    def write(self):
        for path in sorted(self.root.rglob("*"), reverse=True):
            if path.name != ".storage" and ".storage" not in path.parts:
                path.unlink() if path.is_symlink() or not path.is_dir() else path.rmdir()
        folder = self.root / ("real" if self.state["d"] == "link" else "d")
        folder.mkdir()
        if self.state["d"] == "link":
            (self.root / "d").symlink_to("real")
        (self.root / "target.txt").write_text("x: 1")
        text = {"configuration.yaml": "d: !include_dir_named d\n" + "".join(
            f"{name[0]}: !include {name}\n" for name in ("p.yaml", "b.yaml", "w.yaml") if self.state[name] != "gone"),
            "p.yaml": "" if self.state["a.yaml"] == "gone" else "a: !include a.yaml\n"}
        for name in ("configuration.yaml", *self.CHAIN):
            path = folder / "c.yaml" if name == "d/c.yaml" else self.root / name
            state, content = self.state[name], text.get(name, "x: 1\n")
            if state in ("ok", "broken"):
                path.write_text(content + ("z: [1\n" if state == "broken" else ""))
            elif state == "link":
                path.symlink_to(self.root / "target.txt")
            elif state == "big":
                path.write_text("#" * 2_000_100)
            elif state == "bytes":
                path.write_bytes(b"a: \xff")

    def errors(self):
        """(files with an error Home Assistant would read, files about which nothing can be known)."""
        if self.state["configuration.yaml"] == "broken":
            return {"configuration.yaml"}, set(self.CHAIN)
        if self.state["configuration.yaml"] in self.UNREADABLE:
            return set(), {"configuration.yaml", *self.CHAIN}
        failing, unknown = set(), set()
        for name, chain in self.CHAIN.items():
            links = [self.state[link] for link in chain]
            if any(link == "broken" or link in self.UNREADABLE for link in links) or (
                    self.state[name] in self.UNREADABLE and all(link == "ok" for link in links)):
                unknown.add(name)
            elif all(link == "ok" for link in links) and self.state[name] == "broken":
                failing.add(name)
        return failing, unknown


@pytest.mark.parametrize("seed", range(12))
async def test_random_changes_end_in_what_is_really_wrong(hass, tmp_path, seed):
    """Every new error is announced once; the notification and the repair follow the real errors."""
    rng, config = random.Random(seed), Config(tmp_path)
    hass.config.config_dir = str(tmp_path)
    phone = async_mock_service(hass, "notify", PHONE)
    config.write()
    entry = await _setup(hass, WITH_PHONE)
    known, closed, messages, log = set(), set(), 0, []

    async def step(restart=False):
        nonlocal known, closed, messages
        config.write()
        await (_restart if restart else _scan)(hass, entry)
        failing, unknown = config.errors()
        messages += bool(failing - known)
        known = failing | (known & unknown)
        closed &= known
        log.append((dict(config.state), restart))
        assert len(phone) == messages, log
        assert (_shown(hass) is not None) is bool(known - closed), log
        assert (_issue(hass) is not None) is bool(known), log

    for _ in range(30):
        for _ in range(rng.randint(1, 3)):
            name = rng.choice(list(config.state))
            allowed = {"configuration.yaml": ("ok", "ok", "broken", "link", "bytes"), "d": ("ok", "link")}.get(name, Config.STATES)
            config.state[name] = rng.choice(allowed)
        if known - closed and rng.random() < 0.2:
            _close(hass)
            await hass.async_block_till_done()
            closed = set(known)
        await step(restart=rng.random() < 0.2)
    # Nothing in the way any more, but the errors and one lasting warning elsewhere.
    for name, state in config.state.items():
        if name in ("configuration.yaml", "d") or state in Config.UNREADABLE:
            config.state[name] = "ok"
    if config.state["p.yaml"] == "broken":
        config.state["p.yaml"] = "ok"
    config.state["w.yaml"] = "ok"
    await step()
    config.state["w.yaml"] = "big"
    await step()
    assert set(entry.runtime_data.notifier.notified) == known == config.errors()[0]


@pytest.mark.parametrize("closed", [True, False])
@pytest.mark.parametrize("warning", ["link", "big"])
async def test_a_deleted_file_is_over_despite_a_new_warning(hass, tmp_path, warning, closed):
    config = Config(tmp_path)
    hass.config.config_dir = str(tmp_path)
    phone = async_mock_service(hass, "notify", PHONE)
    config.state["b.yaml"] = "broken"
    config.write()
    entry = await _setup(hass, WITH_PHONE)
    if closed:
        _close(hass)
        await hass.async_block_till_done()
    config.state.update({"b.yaml": "gone", "w.yaml": warning})
    config.write()
    await _scan(hass, entry)
    assert _shown(hass) is None and _issue(hass) is None
    config.state["b.yaml"] = "broken"
    config.write()
    await _scan(hass, entry)
    assert _shown(hass) and _issue(hass) and len(phone) == 2
