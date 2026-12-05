"""YAML Checker: on-demand YAML syntax parsing inside Home Assistant."""

from __future__ import annotations

from dataclasses import dataclass

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.const import Platform
from homeassistant.helpers.typing import ConfigType
from homeassistant.helpers.event import async_track_time_change
import homeassistant.helpers.config_validation as cv

from . import frontend, services, websocket_api
from .coordinator import ScanCoordinator
from .const import CONF_DAILY_SCAN, CONF_SHOW_PANEL, DAILY_SCAN_TIME, DEFAULT_DAILY_SCAN, DEFAULT_SHOW_PANEL, DOMAIN

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
DATA_WS = f"{DOMAIN}_ws_registered"


@dataclass(slots=True)
class RuntimeData:
    coordinator: ScanCoordinator | None = None
    panel_registered: bool = False
    card_registration: str | None = None


type YAMLCheckerConfigEntry = ConfigEntry[RuntimeData]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    services.async_setup_services(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: YAMLCheckerConfigEntry) -> bool:
    runtime = RuntimeData()
    entry.runtime_data = runtime
    runtime.coordinator = ScanCoordinator(hass)
    if not hass.data.get(DATA_WS):
        websocket_api.async_register(hass)
        hass.data[DATA_WS] = True
    await frontend.async_register_static(hass)
    runtime.card_registration = await frontend.async_register_card(hass)
    if entry.options.get(CONF_SHOW_PANEL, DEFAULT_SHOW_PANEL):
        runtime.panel_registered = await frontend.async_register_panel(hass)
    await hass.config_entries.async_forward_entry_setups(entry, [Platform.BINARY_SENSOR, Platform.SENSOR, Platform.BUTTON])
    entry.async_on_unload(entry.add_update_listener(_async_options_updated))
    if entry.options.get(CONF_DAILY_SCAN, DEFAULT_DAILY_SCAN):
        coordinator = runtime.coordinator

        async def _async_daily_scan(_now) -> None:
            await coordinator.async_scan()

        hour, minute, second = DAILY_SCAN_TIME
        entry.async_on_unload(async_track_time_change(hass, _async_daily_scan, hour=hour, minute=minute, second=second))
    hass.async_create_task(runtime.coordinator.async_scan())
    return True


async def _async_options_updated(hass: HomeAssistant, entry: YAMLCheckerConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: YAMLCheckerConfigEntry) -> bool:
    if not await hass.config_entries.async_unload_platforms(entry, [Platform.BINARY_SENSOR, Platform.SENSOR, Platform.BUTTON]):
        return False
    entry.runtime_data.coordinator.stop()
    if entry.runtime_data.card_registration == "extra_js_url":
        frontend.async_unregister_extra_js(hass)
    if entry.runtime_data.panel_registered:
        frontend.async_unregister_panel(hass)
        entry.runtime_data.panel_registered = False
    return True


async def async_remove_entry(hass: HomeAssistant, entry: YAMLCheckerConfigEntry) -> None:
    from homeassistant.helpers import issue_registry as ir
    from .coordinator import ISSUE_ID
    ir.async_delete_issue(hass, DOMAIN, ISSUE_ID)
    await frontend.async_unregister_card(hass)
