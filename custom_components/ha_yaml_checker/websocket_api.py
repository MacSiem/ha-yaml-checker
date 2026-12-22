"""Administrator-only YAML syntax parser, with no persistence or echo."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, callback

from .const import CONF_ALLOW_USER_PASTE_CHECK, DOMAIN
from .syntax import check_syntax, scan_files


def _available(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any], *, paste: bool = False) -> bool:
    """Authorize the current user first, then require a loaded entry, on every call."""
    entries = hass.config_entries.async_entries(DOMAIN)
    entry = next((item for item in entries if item.state is ConfigEntryState.LOADED), None)
    # The paste option is kept on the entry also while it is not loaded.
    configured = entry or next(iter(entries), None)
    if not connection.user.is_admin and not (
            paste and configured is not None and configured.options.get(CONF_ALLOW_USER_PASTE_CHECK, False)):
        connection.send_error(msg["id"], "unauthorized", "Administrator access required")
        return False
    if entry is None:
        connection.send_error(msg["id"], "not_loaded", "YAML Checker is not loaded",
                              translation_key="not_loaded", translation_domain=DOMAIN)
        return False
    return True


@callback
def async_register(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_check_syntax)
    websocket_api.async_register_command(hass, ws_scan_files)


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/check_syntax", vol.Required("yaml"): str})
@websocket_api.async_response
async def ws_check_syntax(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Parse pasted YAML in memory; return no content or exception text.

    Parsing up to 64 KB / 20,000 events is CPU work, so it runs in an executor
    and never blocks the event loop.
    """
    if not _available(hass, connection, msg, paste=True):
        return
    result = await hass.async_add_executor_job(check_syntax, msg["yaml"])
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/scan_files"})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_scan_files(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Follow the include graph read-only, in an executor."""
    if not _available(hass, connection, msg):
        return
    entry = next(entry for entry in hass.config_entries.async_entries(DOMAIN) if entry.state is ConfigEntryState.LOADED)
    result = await entry.runtime_data.coordinator.async_scan(scan_files, lambda: connection.user.is_admin and entry.state is ConfigEntryState.LOADED)
    if _available(hass, connection, msg):
        connection.send_result(msg["id"], result)
