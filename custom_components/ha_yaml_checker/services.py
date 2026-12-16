"""Administrator-only scan action for automations and scripts."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse, callback
from homeassistant.exceptions import ServiceValidationError, Unauthorized, UnknownUser

from .const import ATTR_MAX_ISSUES, DEFAULT_MAX_ISSUES, DOMAIN, MAX_MAX_ISSUES, SERVICE_SCAN, SERVICE_TEST_NOTIFICATION
from .coordinator import summarize
from .notifications import async_send_test

SCAN_SCHEMA = vol.Schema({
    vol.Optional(ATTR_MAX_ISSUES, default=DEFAULT_MAX_ISSUES): vol.All(vol.Coerce(int), vol.Range(min=0, max=MAX_MAX_ISSUES)),
})


async def _admin_or_none(hass: HomeAssistant, call: ServiceCall):
    """Return the calling administrator, or None for automations and scripts.

    Home Assistant 2025.2 (the minimum version) has no ``supports_response`` in
    ``async_register_admin_service``, so actions that return a response check
    the user here, the same way that helper does.
    """
    if not call.context.user_id:
        return None
    user = await hass.auth.async_get_user(call.context.user_id)
    if user is None:
        raise UnknownUser(context=call.context)
    if not user.is_admin:
        raise Unauthorized(context=call.context)
    return user


def _loaded_entry(hass: HomeAssistant):
    return next((entry for entry in hass.config_entries.async_entries(DOMAIN)
                 if entry.state is ConfigEntryState.LOADED), None)


@callback
def async_setup_services(hass: HomeAssistant) -> None:
    """Register the scan action once per Home Assistant instance."""

    async def async_scan(call: ServiceCall) -> ServiceResponse:
        # Automations and scripts run without a user; people must be administrators.
        user = await _admin_or_none(hass, call)
        entry = _loaded_entry(hass)
        if entry is None:
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="not_loaded")

        def authorized() -> bool:
            return entry.state is ConfigEntryState.LOADED and (user is None or user.is_admin)

        result = await entry.runtime_data.coordinator.async_scan(authorized=authorized)
        if entry.state is not ConfigEntryState.LOADED:
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="not_loaded")
        if not authorized():
            raise Unauthorized(context=call.context)
        if not call.return_response:
            return None
        response: dict[str, Any] = summarize(result, call.data[ATTR_MAX_ISSUES])
        return response

    hass.services.async_register(DOMAIN, SERVICE_SCAN, async_scan, schema=SCAN_SCHEMA,
                                 supports_response=SupportsResponse.OPTIONAL)

    async def async_test_notification(call: ServiceCall) -> ServiceResponse:
        # Automations and scripts run without a user; people must be administrators.
        await _admin_or_none(hass, call)
        entry = _loaded_entry(hass)
        if entry is None:
            raise ServiceValidationError(translation_domain=DOMAIN, translation_key="not_loaded")
        result = await async_send_test(hass, entry.runtime_data.notifier.config)
        return result if call.return_response else None

    hass.services.async_register(DOMAIN, SERVICE_TEST_NOTIFICATION, async_test_notification,
                                 schema=vol.Schema({}), supports_response=SupportsResponse.OPTIONAL)
