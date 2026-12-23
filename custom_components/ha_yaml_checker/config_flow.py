"""Single-instance setup and optional sidebar panel setting."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.config_entries import ConfigEntry, ConfigFlow, ConfigFlowResult, OptionsFlow
from homeassistant.core import callback
from homeassistant.helpers.selector import SelectSelector, SelectSelectorConfig

from .const import (CONF_SHOW_PANEL, DEFAULT_SHOW_PANEL, DOMAIN, NAME,
                    CONF_ALLOW_USER_PASTE_CHECK, DEFAULT_ALLOW_USER_PASTE_CHECK,
                    CONF_DAILY_SCAN, DEFAULT_DAILY_SCAN)
from .notifications import (CONF_NOTIFY_ERRORS, CONF_NOTIFY_SERVICES, CONF_SEND_TEST, async_send_test,
                            notification_config, notify_services)


class YAMLCheckerConfigFlow(ConfigFlow, domain=DOMAIN):
    """Zero-input setup."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        await self.async_set_unique_id(DOMAIN)
        self._abort_if_unique_id_configured()
        return self.async_create_entry(title=NAME, data={})

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> OptionsFlow:
        return YAMLCheckerOptionsFlow()


def notification_options(user_input: dict[str, Any], previous: dict[str, Any]) -> dict[str, Any]:
    """Options to store: the form's values without the one-off test request.

    notify services the form did not offer (none available) keep their saved value.
    """
    config = notification_config(previous)
    data = {key: value for key, value in user_input.items() if key != CONF_SEND_TEST}
    data[CONF_NOTIFY_ERRORS] = bool(user_input.get(CONF_NOTIFY_ERRORS, config["enabled"]))
    services = user_input.get(CONF_NOTIFY_SERVICES, config["notify_services"])
    data[CONF_NOTIFY_SERVICES] = notification_config({CONF_NOTIFY_SERVICES: services})["notify_services"]
    return data


class YAMLCheckerOptionsFlow(OptionsFlow):
    """Panel, paste check, daily scan and notification settings."""

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        options = self.config_entry.options
        if user_input is not None:
            data = notification_options(user_input, options)
            if user_input.get(CONF_SEND_TEST):
                # In the background: a phone that does not answer must not hold the dialog.
                self.hass.async_create_background_task(
                    async_send_test(self.hass, notification_config(data)), f"{DOMAIN}_notification_test")
            return self.async_create_entry(data=data)
        config = notification_config(options)
        schema = {
            vol.Required(CONF_SHOW_PANEL, default=options.get(CONF_SHOW_PANEL, DEFAULT_SHOW_PANEL)): bool,
            vol.Required(CONF_ALLOW_USER_PASTE_CHECK, default=options.get(CONF_ALLOW_USER_PASTE_CHECK, DEFAULT_ALLOW_USER_PASTE_CHECK)): bool,
            vol.Required(CONF_DAILY_SCAN, default=options.get(CONF_DAILY_SCAN, DEFAULT_DAILY_SCAN)): bool,
            # 5.4.3: on out of the box.
            vol.Required(CONF_NOTIFY_ERRORS, default=config["enabled"]): bool,
        }
        choices = notify_services(self.hass, config["notify_services"])
        if choices:
            schema[vol.Optional(CONF_NOTIFY_SERVICES, default=config["notify_services"])] = SelectSelector(
                SelectSelectorConfig(options=choices, multiple=True, custom_value=False))
        schema[vol.Optional(CONF_SEND_TEST, default=False)] = bool
        return self.async_show_form(step_id="init", data_schema=vol.Schema(schema))
