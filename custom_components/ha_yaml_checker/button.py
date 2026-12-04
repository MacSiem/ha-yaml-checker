"""Run an administrator-authorized bounded file scan."""
from homeassistant.components.button import ButtonEntity
from homeassistant.exceptions import HomeAssistantError
from .entity import YAMLCheckerEntity

async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([CheckButton(entry)])

class CheckButton(YAMLCheckerEntity, ButtonEntity):
    def __init__(self, entry):
        super().__init__(entry, "check")

    async def async_press(self):
        user_id = self._context.user_id if self._context else None
        user = await self.hass.auth.async_get_user(user_id) if user_id else None
        if user_id and (not user or not user.is_admin):
            raise HomeAssistantError("Administrator access required")
        await self.coordinator.async_scan(authorized=lambda: not user_id or bool(user and user.is_admin))
