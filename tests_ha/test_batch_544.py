"""5.4.4: quiet unload after a failed start, plain text for phones, a replaced
or damaged last scan, and titles that fit the Repairs list on a phone."""

from __future__ import annotations

import json
import logging
from pathlib import Path

from homeassistant.setup import async_setup_component

import custom_components.ha_yaml_checker as integration
from custom_components.ha_yaml_checker import coordinator as yaml_coordinator
from custom_components.ha_yaml_checker import notifications as nt

from .test_state_events_544 import PHONE, WITH_PHONE, _entry, _scan, _setup, _start, async_mock_service, scanner  # noqa: F401


async def test_a_start_that_fails_before_the_platforms_unloads_nothing(hass, scanner, monkeypatch, caplog):  # noqa: F811
    async def broken(*_args):
        raise RuntimeError("card file")

    entry = await _entry(hass)
    # As on a real system, where other integrations have loaded these domains.
    for platform in integration.PLATFORMS:
        assert await async_setup_component(hass, str(platform), {})
    monkeypatch.setattr(integration.frontend, "async_register", broken)
    caplog.set_level(logging.WARNING)
    assert not await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert "Ignored unload request" not in caplog.text


async def test_phones_get_no_markdown(hass, scanner):  # noqa: F811
    phone = async_mock_service(hass, "notify", PHONE)
    entry = await _entry(hass, WITH_PHONE)
    await _start(hass, entry)
    message = phone[0].data["message"]
    assert "YAML Checker" in message and "Files" in message
    assert not any(mark in message for mark in ("**", "](", "["))


async def test_a_damaged_last_scan_is_not_replaced_silently(hass, scanner, tmp_path, caplog):  # noqa: F811
    folder = tmp_path / ".storage"
    folder.mkdir()
    hass.config.config_dir = str(tmp_path)
    store = integration.ConfirmedStore(hass, 1, yaml_coordinator.LAST_SCAN_STORE_KEY)
    coordinator = yaml_coordinator.ScanCoordinator(hass, store)
    path = folder / yaml_coordinator.LAST_SCAN_STORE_KEY
    path.write_text("{ damaged")
    caplog.set_level(logging.WARNING)
    await coordinator.async_scan()
    assert "stored last scan on disk is unreadable" in caplog.text


async def test_a_last_scan_put_back_while_loaded_is_not_replaced_silently(hass, scanner, hass_storage, caplog):  # noqa: F811
    entry = await _setup(hass)
    caplog.set_level(logging.WARNING)
    await _scan(hass, entry)
    assert "changed outside" not in caplog.text, "our own saves say nothing"
    key = yaml_coordinator.LAST_SCAN_STORE_KEY
    hass_storage[key]["data"] = {**hass_storage[key]["data"], "errors": 9}
    await _scan(hass, entry)
    assert "stored last scan on disk was changed outside YAML Checker" in caplog.text
    assert hass_storage[key]["data"]["errors"] == 2


def test_repair_titles_fit_one_line_on_a_phone():
    folder = Path(nt.__file__).parent / "translations"
    for language in ("en", "pl"):
        issues = json.loads((folder / f"{language}.json").read_text(encoding="utf-8"))["issues"]
        for issue_id, issue in issues.items():
            assert len(issue["title"]) <= 30, (language, issue_id, issue["title"])
