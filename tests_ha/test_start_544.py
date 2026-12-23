"""The first scan waits for Home Assistant to start, so add-on tags are known."""
from __future__ import annotations

from pathlib import Path

from homeassistant.const import EVENT_HOMEASSISTANT_STARTED
from homeassistant.core import CoreState, HomeAssistant

from custom_components.ha_yaml_checker.const import DOMAIN

try:
    from pytest_homeassistant.common import MockConfigEntry
except ImportError:
    from pytest_homeassistant_custom_component.common import MockConfigEntry


async def test_the_first_scan_waits_for_the_start(hass: HomeAssistant, config_folder: Path) -> None:
    (config_folder / "configuration.yaml").write_text("a: 1\n")
    hass.set_state(CoreState.starting)
    entry = MockConfigEntry(domain=DOMAIN, data={})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.runtime_data.coordinator.last_checked is None
    hass.set_state(CoreState.running)
    hass.bus.async_fire(EVENT_HOMEASSISTANT_STARTED)
    await hass.async_block_till_done(wait_background_tasks=True)
    assert entry.runtime_data.coordinator.last_checked is not None


async def test_after_a_reload_it_scans_at_once(hass: HomeAssistant, config_folder: Path) -> None:
    (config_folder / "configuration.yaml").write_text("a: 1\n")
    entry = MockConfigEntry(domain=DOMAIN, data={})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.runtime_data.coordinator.last_checked is not None
