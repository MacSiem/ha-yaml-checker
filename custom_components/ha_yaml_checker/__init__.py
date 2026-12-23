"""YAML Checker: on-demand YAML syntax parsing inside Home Assistant."""

from __future__ import annotations

from dataclasses import dataclass
import logging

from homeassistant.config_entries import SIGNAL_CONFIG_ENTRY_CHANGED, ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.const import Platform
from homeassistant.helpers.typing import ConfigType
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import async_get_platforms
from homeassistant.helpers.event import async_track_time_change
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers import issue_registry as ir
from homeassistant.helpers.storage import Store
import homeassistant.helpers.config_validation as cv

from . import frontend, services, websocket_api
from .confirmed_store import ConfirmedStore
from .coordinator import LAST_SCAN_STORE_KEY, LAST_SCAN_STORE_VERSION, REPAIR_FILES, ScanCoordinator, async_withdraw_repairs
from .notifications import STORE_KEY, STORE_VERSION, ErrorNotifier, async_withdraw
from .const import CONF_DAILY_SCAN, CONF_SHOW_PANEL, DAILY_SCAN_TIME, DEFAULT_DAILY_SCAN, DEFAULT_SHOW_PANEL, DOMAIN

_LOGGER = logging.getLogger(__name__)
# Repair of 5.4.1. The card source is now settled automatically, so it is
# removed on start-up after an update instead of staying in Repairs.
_RETIRED_ISSUES = ("legacy_card_resource",)
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
PLATFORMS = [Platform.BINARY_SENSOR, Platform.SENSOR, Platform.BUTTON]


@dataclass(slots=True)
class RuntimeData:
    coordinator: ScanCoordinator | None = None
    notifier: ErrorNotifier | None = None
    frontend_receipt: dict | None = None

    @property
    def card_registration(self) -> str | None:
        return (self.frontend_receipt or {}).get("result")

    @property
    def panel_registered(self) -> bool:
        return bool((self.frontend_receipt or {}).get("panel"))


type YAMLCheckerConfigEntry = ConfigEntry[RuntimeData]


def _delete_retired_issues(hass: HomeAssistant) -> None:
    for issue_id in _RETIRED_ISSUES:
        ir.async_delete_issue(hass, DOMAIN, issue_id)


@callback
def _async_withdraw(hass: HomeAssistant) -> None:
    """Disabled or removed: nothing scans any more, so nothing stays on screen."""
    async_withdraw(hass)
    async_withdraw_repairs(hass)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    _delete_retired_issues(hass)
    services.async_setup_services(hass)
    websocket_api.async_register(hass)

    @callback
    def _entry_changed(_change, entry: ConfigEntry) -> None:
        # Not in async_unload_entry: Home Assistant does not call it for an
        # entry that failed to load after an earlier run had shown something.
        if entry.domain == DOMAIN and entry.disabled_by is not None:
            _async_withdraw(hass)

    async_dispatcher_connect(hass, SIGNAL_CONFIG_ENTRY_CHANGED, _entry_changed)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: YAMLCheckerConfigEntry) -> bool:
    runtime = RuntimeData()
    entry.runtime_data = runtime
    show_panel = entry.options.get(CONF_SHOW_PANEL, DEFAULT_SHOW_PANEL)
    runtime.notifier = ErrorNotifier(hass, ConfirmedStore(hass, STORE_VERSION, STORE_KEY), entry.options, panel=show_panel)
    runtime.coordinator = ScanCoordinator(hass, ConfirmedStore(hass, LAST_SCAN_STORE_VERSION, LAST_SCAN_STORE_KEY),
                                          runtime.notifier.async_evaluate)
    try:
        await runtime.notifier.async_load()
        hass.data.setdefault(REPAIR_FILES, runtime.notifier.files)
        await runtime.coordinator.async_restore()
        runtime.frontend_receipt = await frontend.async_register(hass, show_panel)
        await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
        # Subscribed last: after a failed setup Home Assistant 2025.2 does not
        # run async_on_unload callbacks, so nothing below may be able to fail.
        if entry.options.get(CONF_DAILY_SCAN, DEFAULT_DAILY_SCAN):
            coordinator = runtime.coordinator

            async def _async_daily_scan(_now) -> None:
                await coordinator.async_scan()

            hour, minute, second = DAILY_SCAN_TIME
            entry.async_on_unload(async_track_time_change(
                hass, _async_daily_scan, hour=hour, minute=minute, second=second))
        entry.async_on_unload(entry.add_update_listener(_async_options_updated))
        # The first scan waits until Home Assistant has started: only then have
        # add-ons registered their YAML tags. After a reload it runs at once.
        first = runtime.coordinator

        @callback
        def _async_first_scan(_hass: HomeAssistant) -> None:
            hass.async_create_task(first.async_scan())

        entry.async_on_unload(async_at_started(hass, _async_first_scan))
    except BaseException:
        # Undo only what this attempt created; stored data stays.
        await runtime.coordinator.async_stop()
        await runtime.notifier.async_stop()
        await _async_unload_forwarded_platforms(hass, entry)
        if runtime.frontend_receipt is not None:
            await frontend.async_discard(hass, runtime.frontend_receipt)
        runtime.frontend_receipt = None
        raise
    return True


async def _async_unload_forwarded_platforms(hass: HomeAssistant, entry: YAMLCheckerConfigEntry) -> None:
    """Unload the platforms this attempt set up, one by one.

    Asking for one that never was set up makes Home Assistant log a warning.
    """
    loaded = {platform.domain for platform in async_get_platforms(hass, DOMAIN)
              if platform.config_entry is not None and platform.config_entry.entry_id == entry.entry_id}
    for platform in PLATFORMS:
        if platform not in loaded:
            continue
        try:
            await hass.config_entries.async_unload_platforms(entry, [platform])
        except ValueError:  # "Config entry was never loaded" on older cores
            _LOGGER.debug("Platform %s was not loaded", platform)
        except Exception:  # noqa: BLE001 - the setup error is the one to report
            _LOGGER.warning("YAML Checker cleanup after a failed setup was incomplete", exc_info=True)


async def _async_options_updated(hass: HomeAssistant, entry: YAMLCheckerConfigEntry) -> None:
    await hass.config_entries.async_reload(entry.entry_id)


async def async_unload_entry(hass: HomeAssistant, entry: YAMLCheckerConfigEntry) -> bool:
    if not await hass.config_entries.async_unload_platforms(entry, PLATFORMS):
        return False
    await entry.runtime_data.coordinator.async_stop()
    await entry.runtime_data.notifier.async_stop()
    await frontend.async_unregister(hass, entry.runtime_data.frontend_receipt)
    entry.runtime_data.frontend_receipt = None
    if entry.disabled_by is not None:
        # Disabled: hand the card back to the Dashboard download (if any), as on removal.
        await _async_hand_back_card(hass)
    return True


async def async_remove_entry(hass: HomeAssistant, entry: YAMLCheckerConfigEntry) -> None:
    _async_withdraw(hass)
    _delete_retired_issues(hass)
    for key, version in ((STORE_KEY, STORE_VERSION), (LAST_SCAN_STORE_KEY, LAST_SCAN_STORE_VERSION)):
        try:
            await Store(hass, version, key).async_remove()
        except Exception:  # noqa: BLE001 - removal must not fail on a storage error
            _LOGGER.warning("YAML Checker could not remove %s", key, exc_info=True)
    await _async_hand_back_card(hass)


async def _async_hand_back_card(hass: HomeAssistant) -> None:
    try:
        # With the Dashboard download on disk its resource takes over in place;
        # otherwise the integration's resource goes, since its path is gone after a restart.
        await frontend.async_remove_card_resources(hass)
    except Exception:  # noqa: BLE001 - removal must not fail on a resource error
        _LOGGER.warning("YAML Checker resource could not be handed back", exc_info=True)
