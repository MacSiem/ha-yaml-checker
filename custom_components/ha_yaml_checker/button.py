"""Check now: forwards to the administrator-only ha_yaml_checker.scan action."""
from homeassistant.components.button import ButtonEntity

from .const import DOMAIN, SERVICE_SCAN
from .entity import YAMLCheckerEntity


async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([CheckButton(entry)])


class CheckButton(YAMLCheckerEntity, ButtonEntity):
    def __init__(self, entry):
        super().__init__(entry, "check")

    async def async_press(self):
        # The press context carries the user who pressed: the action itself
        # rejects anyone who is not an administrator (automations run without a user).
        await self.hass.services.async_call(DOMAIN, SERVICE_SCAN, {}, blocking=True, context=self._context)
